from hashlib import sha256
from pathlib import PureWindowsPath
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, File, Form, Header, Request, Response, UploadFile
from fastapi.concurrency import run_in_threadpool
from pydantic import AfterValidator, AwareDatetime, BaseModel, ConfigDict, Field, StrictBool, StrictInt

from .agent.claude import ClaudeError
from .agent.ports import NoticeInput
from .agent.schemas import NoticeSuggestion, NoticeTemplate, NoticeType, Topic
from .request_state import lock_demo, transaction
from .services import hardware
from .services.common import DemoError, as_kst, conflict, invalid, not_found, stamp
from .services.demo import DemoState

router = APIRouter(dependencies=[Depends(lock_demo, scope="function")])
ai_router = APIRouter()
iot_router = APIRouter()
EventKey = Annotated[str | None, Header(alias="Idempotency-Key", min_length=1, max_length=128)]
SOURCE_FORMATS = {"사진": {"image/jpeg", "image/png"}, "PDF": {"application/pdf"}}
MEDIA_SIGNATURES = {"image/jpeg": b"\xff\xd8\xff", "image/png": b"\x89PNG\r\n\x1a\n", "application/pdf": b"%PDF-"}
MAX_UPLOAD_BYTES = 5 * 1024 * 1024


def non_empty(value: str) -> str:
    if not value.strip():
        raise ValueError("비어 있을 수 없습니다.")
    return value.strip()


Text = Annotated[str, AfterValidator(non_empty)]
PositiveInt = Annotated[StrictInt, Field(gt=0)]


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Target(Body):
    dong: str
    lines: list[Text]


class Schedule(Target):
    start: AwareDatetime
    end: AwareDatetime | None


class Deadline(Body):
    at: AwareDatetime | None
    firstCome: StrictBool
    note: Text | None


class NoticePatch(Body):
    title: Text | None = None
    type: NoticeType | None = None
    topic: Topic | None = None
    start: AwareDatetime | None = None
    end: AwareDatetime | None = None
    target: Target | None = None
    timetable: list[Schedule] | None = None
    actionNeeded: StrictBool | None = None
    deadline: Deadline | None = None
    place: Text | None = None
    alternative: Text | None = None

    def changes(self) -> dict:
        data = self.model_dump(mode="json", exclude_unset=True)
        for item in [data, *(data.get("timetable") or [])]:
            for key in ("start", "end"):
                if item.get(key):
                    item[key] = stamp(as_kst(item[key]))
        if data.get("deadline") and data["deadline"]["at"]:
            data["deadline"]["at"] = stamp(as_kst(data["deadline"]["at"]))
        return data


class NoticeContinuation(Body):
    template: NoticeTemplate
    title: str = Field(max_length=200)
    body: str = Field(max_length=10000)


class Publish(Body):
    revision: PositiveInt


class DeliveryPreview(Publish):
    changes: NoticePatch | None = None


class DeliveryCounts(BaseModel):
    immediate: int
    briefing: int
    board: int


class DeliveryEstimate(BaseModel):
    noticeId: str
    revision: int
    breakdown: DeliveryCounts


class BatchItem(Publish):
    noticeId: Text


class BatchPublish(Body):
    notices: Annotated[list[BatchItem], Field(min_length=1)]


class NoticeAction(Body):
    action: Literal["열람", "신청", "관심 없음", "계속 받기"]


class InterestText(Body):
    text: Text


class ClockUpdate(Body):
    now: AwareDatetime


class ParcelInput(Body):
    count: PositiveInt


class PresenceEvent(Body):
    household: Text
    signal: Literal["엘리베이터 호출", "외출 버튼"]


class AccessEvent(Body):
    household: Text
    place: Literal["G-103-ENT"]


class VehicleEvent(Body):
    household: Text
    place: Literal["G-PARK"]
    direction: Literal["입차", "출차"]


class DevicePatch(Body):
    action: Literal["분류", "온보딩 건너뛰기", "귀가 전 켜기"]
    classification: Literal["발열", "상시 가동", "일반", "미분류"] | None = Field(default=None, alias="class")
    enabled: StrictBool | None = None


class SimulatedReading(Body):
    switch: Literal["on", "off"] | None = None
    power: Annotated[float, Field(ge=0, allow_inf_nan=False, strict=True)] | None = None


class ProposalDecision(Body):
    action: Literal["승인", "그대로 두기", "집에 있어요", "예약 취소"]


class FollowUp(Body):
    device: Text
    kind: Literal["매번 확인", "귀가 전 켜기"]
    accepted: StrictBool


class ChatQuestion(Body):
    question: Text
    noticeId: Text | None = None


class InquiryAnswer(Body):
    answer: Text


class AnswerGround(BaseModel):
    id: str
    kind: str
    excerpt: str
    answeredOn: str | None


class AIAnsweredInquiry(BaseModel):
    id: str
    household: str
    noticeId: str | None
    question: str
    answer: str
    grounds: list[AnswerGround]
    createdAt: str


class AIAnsweredInquiries(BaseModel):
    count: int
    items: list[AIAnsweredInquiry]


def demo(request: Request) -> DemoState:
    return request.app.state.demo


@ai_router.post("/admin/notices/continuation", tags=["공지 관리"], responses={503: {}})
async def suggest_notice_continuation(request: Request, body: NoticeContinuation) -> NoticeSuggestion:
    if not (body.title.strip() or body.body.strip()):
        return NoticeSuggestion(suggestion=None)
    try:
        suggestion = await run_in_threadpool(demo(request).agent.suggest_continuation, body.template, body.title, body.body)
    except ClaudeError:
        raise DemoError(503, "AI_AGENT_UNAVAILABLE", "공지 이어 쓰기 제안을 생성할 수 없습니다.") from None
    return NoticeSuggestion(suggestion=suggestion if suggestion and suggestion.strip() else None)


@ai_router.post("/admin/notices", status_code=201, tags=["공지 관리"], responses={503: {}})
async def create_notice(
    request: Request,
    source: Annotated[Literal["글", "사진", "PDF"], Form()],
    text: Annotated[str | None, Form()] = None,
    file: Annotated[UploadFile | None, File()] = None,
) -> dict:
    if source == "글":
        if file is not None or text is None or not text.strip():
            raise invalid("text", "글 공지에는 비어 있지 않은 원문을 입력해 주세요.")
        input_data = NoticeInput(source, text.strip(), None, None, None)
    else:
        if file is None or not file.filename or text is not None:
            raise invalid("file", "원본 파일 한 개를 첨부해 주세요.")
        media = file.content_type
        if media not in SOURCE_FORMATS[source]:
            raise DemoError(415, "UNSUPPORTED_MEDIA_TYPE", "지원하지 않는 공지 파일 형식입니다.")
        content = await file.read(MAX_UPLOAD_BYTES + 1)
        if len(content) > MAX_UPLOAD_BYTES:
            raise invalid("file", "공지 첨부는 5 MiB 이하여야 합니다.")
        if not content.startswith(MEDIA_SIGNATURES[media]):
            raise DemoError(415, "UNSUPPORTED_MEDIA_TYPE", "첨부 내용이 파일 형식과 일치하지 않습니다.")
        filename = PureWindowsPath(file.filename).name.strip()
        if not filename:
            raise invalid("file", "파일 이름을 입력해 주세요.")
        input_data = NoticeInput(source, None, filename, media, content)
    async with transaction(request) as state:
        today = state.now().date()
    fixture = state.notices.find_fixture(input_data)
    try:
        analyzed = await run_in_threadpool(state.agent.analyze_notice, input_data, fixture, today)
        async with transaction(request):
            return state.notices.register(input_data, fixture, analyzed).view()
    except (ClaudeError, DemoError):
        raise DemoError(503, "NOTICE_PARSE_UNAVAILABLE", "공지 정리 결과를 확인할 수 없습니다.") from None


@router.get("/admin/notices", tags=["공지 관리"])
def list_notices(request: Request, status: Literal["검토 중", "전달됨"] | None = None) -> dict:
    views = [notice.view() for notice in reversed(list(demo(request).notices.records.values()))]
    return {"items": [view for view in views if status is None or view["status"] == status]}


@router.get("/admin/notices/{noticeId}", tags=["공지 관리"])
def read_notice(request: Request, noticeId: str) -> dict:
    notice = demo(request).notices.get(noticeId)
    return {**notice.view(), "deliveries": notice.publication["deliveries"] if notice.publication else []}


@router.get(
    "/notices/{noticeId}/original", tags=["공지 관리"], response_class=Response,
    responses={200: {"content": {kind: {"schema": {"type": "string", "format": "binary"}} for kind in MEDIA_SIGNATURES}}},
)
def read_original(request: Request, noticeId: str) -> Response:
    original = demo(request).notices.get(noticeId).source
    if original.content is None:
        raise not_found("첨부 원본을 찾을 수 없습니다.")
    return Response(original.content, media_type=original.media_type)


@router.patch("/admin/notices/{noticeId}", tags=["공지 관리"])
def edit_notice(request: Request, noticeId: str, body: NoticePatch) -> dict:
    notices = demo(request).notices
    return notices.edit(notices.get(noticeId), body.changes())


async def match_delivery_interests(state: DemoState, candidates: dict) -> dict:
    try:
        return {
            key: await run_in_threadpool(state.agent.match_interest, material, interest)
            for key, (material, interest) in candidates.items()
        }
    except ClaudeError:
        raise DemoError(503, "AI_AGENT_UNAVAILABLE", "관심사 매칭을 완료할 수 없습니다.") from None


async def deliver(request: Request, notices: list[tuple[str, int]]) -> list[dict]:
    async with transaction(request) as state:
        drafts, candidates = state.notices.plan_delivery(notices)
    matches = await match_delivery_interests(state, candidates)
    async with transaction(request):
        return state.notices.publish(notices, state.now(), drafts, matches)


@ai_router.post("/admin/notices/{noticeId}/delivery-preview", tags=["공지 관리"], responses={503: {}})
async def preview_notice_delivery(request: Request, noticeId: str, body: DeliveryPreview) -> DeliveryEstimate:
    changes = body.changes.changes() if body.changes else {}
    async with transaction(request) as state:
        preview = state.notices.preview_draft(noticeId, body.revision, changes)
        candidates = {} if preview.publication else state.notices.delivery_candidates(preview)
    matches = await match_delivery_interests(state, candidates)
    async with transaction(request):
        current = state.notices.preview_draft(noticeId, body.revision, changes)
        if current.draft != preview.draft:
            raise conflict("미리보기를 계산하는 중 공지가 변경되었습니다. 다시 시도해 주세요.")
        if current.publication:
            counts = current.publication["breakdown"]
        else:
            if not state.notices.delivery_candidates(current).keys() <= matches.keys():
                raise conflict("미리보기를 계산하는 중 관심사가 변경되었습니다. 다시 시도해 주세요.")
            counts = state.notices.preview_counts(current, state.now(), matches)
        return DeliveryEstimate(noticeId=noticeId, revision=body.revision, breakdown=DeliveryCounts(**counts))


@ai_router.post("/admin/notices/{noticeId}/publish", tags=["공지 관리"], responses={503: {}})
async def publish_notice(request: Request, noticeId: str, body: Publish) -> dict:
    return (await deliver(request, [(noticeId, body.revision)]))[0]


@ai_router.post("/admin/notices/batch-publish", tags=["공지 관리"], responses={503: {}})
async def publish_notices(request: Request, body: BatchPublish) -> dict:
    items = await deliver(request, [(item.noticeId, item.revision) for item in body.notices])
    return {"items": items, "breakdown": {
        key: sum(item["breakdown"][key] for item in items) for key in ("immediate", "briefing", "board")
    }}


@router.get("/households/{household}/dashboard", tags=["입주민"])
def dashboard(request: Request, household: str) -> dict:
    state = demo(request)
    return state.notices.dashboard(state.household(household), state.now())


@router.delete("/households/{household}/notifications/{notificationId}", tags=["입주민"])
def dismiss_notification(request: Request, household: str, notificationId: str) -> dict:
    demo(request).dismiss_notification(household, notificationId)
    return {"id": notificationId, "dismissed": True}


@router.get("/households/{household}/notices/{noticeId}", tags=["입주민"])
def resident_notice(request: Request, household: str, noticeId: str) -> dict:
    state = demo(request)
    resident = state.household(household)
    notice = state.notices.get(noticeId, published=True)
    return {**notice.view(published=True), "judgment": notice.judgments[household],
            "actions": state.notices.available_actions(notice, resident)}


@router.post("/households/{household}/notices/{noticeId}/actions", tags=["입주민"])
def notice_action(request: Request, household: str, noticeId: str, body: NoticeAction) -> dict:
    state = demo(request)
    resident = state.household(household)
    notice = state.notices.get(noticeId)
    if notice.live is None:
        raise DemoError(409, "STATE_CONFLICT", "전달된 공지에만 피드백을 등록할 수 있습니다.")
    return state.notices.save_action(notice, resident, body.action, state.now())


@router.get("/households/{household}/interests", tags=["입주민"])
def list_interests(request: Request, household: str) -> dict:
    resident = demo(request).household(household)
    return {"items": resident["interests"], "mutedTopics": resident["mutedTopics"]}


@router.delete("/households/{household}/muted-topics/{topic}", tags=["관심사"])
def unmute_topic(request: Request, household: str, topic: Topic) -> dict:
    state = demo(request)
    resident = state.household(household)
    applied = state.notices.unmute_topic(resident, topic, state.now())
    return {"topic": topic, "applied": applied, "mutedTopics": resident["mutedTopics"]}


@ai_router.post("/households/{household}/interests", status_code=201, tags=["관심사"], responses={200: {}, 503: {}})
async def interest_from_chat(request: Request, response: Response, household: str, body: InterestText) -> dict:
    async with transaction(request) as state:
        state.household(household)
    try:
        result = await run_in_threadpool(state.agent.extract_interest, body.text)
    except ClaudeError:
        raise DemoError(503, "AI_AGENT_UNAVAILABLE", "관심사를 추출할 수 없습니다.") from None
    if not result:
        raise invalid("text", "관심사를 찾을 수 없습니다.")
    async with transaction(request):
        interest, created = state.notices.add_interest(
            state.household(household), result["field"], result["topic"], "대화", state.now(),
        )
        interest = interest.copy()
    response.status_code = 201 if created else 200
    return interest


@router.get("/demo/clock", tags=["시연 조작"])
def read_clock(request: Request) -> dict:
    return {"now": stamp(demo(request).now())}


@router.put("/demo/clock", tags=["시연 조작"])
def set_clock(request: Request, body: ClockUpdate) -> dict:
    return {"now": stamp(demo(request).set_clock(body.now))}


@iot_router.post("/demo/reset", tags=["시연 조작"])
async def reset_demo(request: Request) -> dict:
    async with request.app.state.iot_lock:
        async with transaction(request) as state:
            state.reset()
            now = stamp(state.now())
        request.app.state.demo_generation += 1
    return {"reset": True, "now": now}


@router.delete("/demo/households/{household}/notifications", tags=["시연 조작"])
def clear_notifications(request: Request, household: str) -> dict:
    return {"removed": demo(request).clear_notifications(household)}


@router.post("/demo/households/{household}/parcels", status_code=201, tags=["택배"])
def register_parcel(request: Request, household: str, body: ParcelInput) -> dict:
    return demo(request).register_parcel(household, body.count)


@router.post("/households/{household}/parcels/{parcelId}/pickup", tags=["택배"])
def pick_up_parcel(request: Request, household: str, parcelId: str) -> dict:
    return demo(request).pick_up_parcel(household, parcelId)


async def accept_event(
    request: Request, household_id: str, signal: str, place: str | None = None, key: str | None = None,
) -> dict:
    fingerprint = sha256(repr((household_id, signal, place)).encode()).hexdigest()
    async with request.app.state.iot_lock:
        async with transaction(request) as state:
            household = state.household(household_id)
            if key and key in state.event_receipts:
                receipt = state.event_receipts[key]
                if receipt["fingerprint"] != fingerprint:
                    raise conflict("이미 다른 입력에서 사용한 재전송 키입니다.")
                return receipt["response"]
            if signal == "카드키" and state.places[place]["dong"] != household["dong"]:
                raise invalid("place", "세대의 공동현관 지점과 일치하지 않습니다.")
            needs_reading = signal != "카드키" and (
                (signal == "입차") == (household["presence"]["state"] == "외출 중")
            )
            should_read = state.devices.mode == "real" and needs_reading
            device_ids = [item["id"] for item in household["devices"]]
        readings = await run_in_threadpool(hardware.read_devices, device_ids) if should_read else None
        async with transaction(request) as state:
            now = state.now()
            household = state.household(household_id)
            ready = not should_read or hardware.apply_readings(state.devices, household, readings, now)
            proposal = None
            if signal == "카드키":
                state.devices.return_home(household, now)
                state.notices.place_alert(household, place, now)
            elif signal == "입차":
                proposal = state.devices.arrive(household, place, now, ready=ready)
            else:
                proposal = state.devices.depart(household, signal, now, ready=ready)
            response = {"presence": household["presence"].copy(), "proposalId": proposal["id"] if proposal else None}
            if key:
                state.new_id("IO")
                state.event_receipts[key] = {"fingerprint": fingerprint, "response": response, "sequence": state._ids["IO"]}
                if len(state.event_receipts) > 512:
                    oldest = min(state.event_receipts, key=lambda item: state.event_receipts[item]["sequence"])
                    del state.event_receipts[oldest]
            return response


@iot_router.post("/presence-events", tags=["시연 조작"])
async def presence_event(request: Request, body: PresenceEvent) -> dict:
    return await accept_event(request, body.household, body.signal)


@iot_router.post("/access-events", tags=["IoT 시연 입력"])
async def access_event(request: Request, body: AccessEvent, key: EventKey = None) -> dict:
    return await accept_event(request, body.household, "카드키", body.place, key)


@iot_router.post("/vehicle-events", tags=["IoT 시연 입력"])
async def vehicle_event(request: Request, body: VehicleEvent, key: EventKey = None) -> dict:
    return await accept_event(request, body.household, body.direction, body.place, key)


@iot_router.get("/households/{household}/devices", tags=["기기"], responses={503: {}})
async def list_devices(request: Request, household: str) -> dict:
    async with request.app.state.iot_lock:
        async with transaction(request) as state:
            resident = state.household(household)
            if state.devices.mode == "mock":
                return {"items": resident["devices"]}
            device_ids = [item["id"] for item in resident["devices"]]
        readings = await run_in_threadpool(hardware.read_devices, device_ids)
        async with transaction(request) as state:
            resident = state.household(household)
            ready = hardware.apply_readings(state.devices, resident, readings, state.now())
            items = [item.copy() for item in resident["devices"]]
        if not ready:
            raise DemoError(503, "DEVICE_STATUS_UNAVAILABLE", "실기기 상태를 조회할 수 없습니다.")
        return {"items": items}


@router.patch("/households/{household}/devices/{deviceId}", tags=["기기"])
def update_device(request: Request, household: str, deviceId: str, body: DevicePatch) -> dict:
    state = demo(request)
    device = state.devices.get_device(state.household(household), deviceId)
    return state.devices.update_device(device, body.action, body.classification, body.enabled)


@router.patch("/demo/households/{household}/devices/{deviceId}", tags=["시연 조작"])
def simulate_device_reading(request: Request, household: str, deviceId: str, body: SimulatedReading) -> dict:
    state = demo(request)
    resident = state.household(household)
    device = state.devices.get_device(resident, deviceId)
    if state.devices.mode != "mock":
        raise DemoError(409, "MOCK_ONLY", "가짜 기기 모드에서만 관측값을 변경할 수 있습니다.")
    if body.switch is None and body.power is None:
        raise invalid("body", "전원 상태나 전력값을 입력해 주세요.")
    switch = body.switch if body.switch is not None else device["switch"]
    power = body.power if body.power is not None else (0.0 if body.switch == "off" else device["power"])
    state.devices.observe_external(resident, deviceId, switch, power, state.now())
    return device


@router.get("/households/{household}/proposals/{proposalId}", tags=["기기"])
def read_proposal(request: Request, household: str, proposalId: str) -> dict:
    devices = demo(request).devices
    return devices.view(devices.get_proposal(household, proposalId))


@router.post("/households/{household}/proposals/{proposalId}/decision", tags=["기기"], responses={202: {}})
def decide_proposal(request: Request, response: Response, household: str, proposalId: str, body: ProposalDecision) -> dict:
    state = demo(request)
    proposal = state.devices.get_proposal(household, proposalId)
    response.status_code = state.devices.decide(proposal, body.action, state.now())
    return state.devices.view(proposal)


@router.post("/households/{household}/proposals/{proposalId}/follow-ups", tags=["기기"])
def follow_up(request: Request, household: str, proposalId: str, body: FollowUp) -> dict:
    devices = demo(request).devices
    return devices.follow_up(devices.get_proposal(household, proposalId), body.device, body.kind, body.accepted)


@ai_router.post("/households/{household}/chat", status_code=201, tags=["대화"], responses={503: {}})
async def ask_chat(request: Request, household: str, body: ChatQuestion) -> dict:
    notice_id = body.noticeId
    async with transaction(request) as state:
        created_at = stamp(state.now())
        resident = state.household(household)
        notice_version = None
        if notice_id:
            notice = state.notices.get(notice_id, published=True)
            notice_version = notice.publication["version"]
            evidence = state.evidence.notice(
                notice.view(published=True), resident, notice.judgments[household], notice.fixture_id, body.question,
            )
        else:
            evidence = state.evidence.general(body.question, state.answered_evidence())
    try:
        answer = await run_in_threadpool(state.rag.answer, body.question, evidence)
    except ClaudeError:
        raise DemoError(503, "RAG_UNAVAILABLE", "근거 답변을 생성할 수 없습니다.") from None

    if answer is not None:
        return await record_chat(request, household, body, notice_version, answer, created_at)

    async with request.app.state.inquiry_lock:
        async with transaction(request):
            similar_id = state.same_pending_inquiry(body.question, notice_id)
            pending = state.pending_inquiries(notice_id) if similar_id is None else []
        if pending:
            try:
                similar_id = await run_in_threadpool(state.agent.match_inquiry, body.question, pending)
            except ClaudeError:
                raise DemoError(503, "AI_AGENT_UNAVAILABLE", "기존 문의와 비교할 수 없습니다.") from None
        return await record_chat(request, household, body, notice_version, None, created_at, similar_id)


async def record_chat(
    request: Request, household: str, body: ChatQuestion, notice_version: int | None,
    answer: dict | None, created_at: str, similar_id: str | None = None,
) -> dict:
    notice_id = body.noticeId
    async with transaction(request) as state:
        if notice_id and state.notices.get(notice_id, published=True).publication["version"] != notice_version:
            raise conflict("답변을 생성하는 중 공지가 변경되었습니다. 다시 질문해 주세요.")
        inquiry_id = None
        if answer is None:
            inquiry_id = state.queue_inquiry(household, notice_id, body.question, similar_id, created_at)
            answer = {"answer": "관리사무소에 문의를 전달했습니다", "grounds": []}
        chat = {
            "id": state.new_id("CH"), "household": household, "noticeId": notice_id,
            "question": body.question, "answer": answer["answer"], "grounds": answer["grounds"],
            "inquiryId": inquiry_id, "createdAt": created_at, "at": stamp(state.now()),
        }
        state.chats.append(chat)
        return chat


@router.get("/households/{household}/chat", tags=["대화"])
def list_chats(request: Request, household: str, noticeId: str | None = None) -> dict:
    state = demo(request)
    state.household(household)
    if noticeId is not None:
        state.notices.get(noticeId, published=True)
    return {"items": [
        chat for chat in reversed(state.chats)
        if chat["household"] == household and (noticeId is None or chat["noticeId"] == noticeId)
    ]}


@router.get("/admin/inquiries", tags=["관리사무소 문의"])
def list_inquiries(request: Request, state: Literal["답변 대기", "답변 완료"] | None = None) -> dict:
    return {"items": [
        {"createdAt": None, **inquiry} for inquiry in demo(request).inquiries.values()
        if state is None or state == inquiry["state"]
    ]}


@router.get("/admin/inquiries/ai-answered", tags=["관리사무소 문의"])
def list_ai_answered_inquiries(request: Request) -> AIAnsweredInquiries:
    answered = [
        AIAnsweredInquiry.model_validate({"createdAt": chat["at"], **chat})
        for chat in reversed(demo(request).chats) if chat["inquiryId"] is None and chat["grounds"]
    ]
    return AIAnsweredInquiries(count=len(answered), items=answered)


@router.put("/admin/inquiries/{inquiryId}/answer", tags=["관리사무소 문의"])
def answer_inquiry(request: Request, inquiryId: str, body: InquiryAnswer) -> dict:
    return {"createdAt": None, **demo(request).answer_inquiry(inquiryId, body.answer)}
