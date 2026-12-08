from pathlib import PureWindowsPath
from typing import Annotated, Literal

from fastapi import APIRouter, File, Form, Request, Response, UploadFile
from pydantic import AfterValidator, AwareDatetime, BaseModel, ConfigDict, Field, StrictBool, StrictInt

from .agent.ports import NoticeInput
from .services.common import DemoError, as_kst, invalid, not_found, stamp
from .services.demo import DemoState

router = APIRouter()
SOURCE_FORMATS = {"사진": {"image/jpeg", "image/png"}, "PDF": {"application/pdf"}}
MEDIA_SIGNATURES = {"image/jpeg": b"\xff\xd8\xff", "image/png": b"\x89PNG\r\n\x1a\n", "application/pdf": b"%PDF-"}
MAX_UPLOAD_BYTES = 5 * 1024 * 1024


def non_empty(value: str) -> str:
    if not value.strip():
        raise ValueError("비어 있을 수 없습니다.")
    return value.strip()


Text = Annotated[str, AfterValidator(non_empty)]
PositiveInt = Annotated[StrictInt, Field(gt=0)]
NoticeType = Literal["정전 점검", "단수", "세대 소독", "승강기 점검", "주차 구역 공사", "시설 이용 중단", "모집", "행사", "홍보", "결과 안내", "기타"]
Topic = Literal["어린이 프로그램", "주민 행사", "운동·건강", "문화·강좌", "생활 점검", "시설·공사", "관리비·회의", "안전·질서", "환경·분리배출", "기타"]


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


class Publish(Body):
    revision: PositiveInt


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


def demo(request: Request) -> DemoState:
    return request.app.state.demo


@router.post("/admin/notices", status_code=201, tags=["공지 관리"])
def create_notice(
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
        content = file.file.read(MAX_UPLOAD_BYTES + 1)
        if len(content) > MAX_UPLOAD_BYTES:
            raise invalid("file", "공지 첨부는 5 MiB 이하여야 합니다.")
        if not content.startswith(MEDIA_SIGNATURES[media]):
            raise DemoError(415, "UNSUPPORTED_MEDIA_TYPE", "첨부 내용이 파일 형식과 일치하지 않습니다.")
        filename = PureWindowsPath(file.filename).name.strip()
        if not filename:
            raise invalid("file", "파일 이름을 입력해 주세요.")
        input_data = NoticeInput(source, None, filename, media, content)
    return demo(request).notices.register(input_data).view()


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


@router.post("/admin/notices/{noticeId}/publish", tags=["공지 관리"])
def publish_notice(request: Request, noticeId: str, body: Publish) -> dict:
    state = demo(request)
    return state.notices.publish([(noticeId, body.revision)], state.now())[0]


@router.post("/admin/notices/batch-publish", tags=["공지 관리"])
def publish_notices(request: Request, body: BatchPublish) -> dict:
    state = demo(request)
    items = state.notices.publish([(item.noticeId, item.revision) for item in body.notices], state.now())
    return {"items": items, "breakdown": {
        key: sum(item["breakdown"][key] for item in items) for key in ("immediate", "briefing", "board")
    }}


@router.get("/households/{household}/dashboard", tags=["입주민"])
def dashboard(request: Request, household: str) -> dict:
    state = demo(request)
    return state.notices.dashboard(state.household(household), state.now())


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


@router.post("/households/{household}/interests", status_code=201, tags=["AI 연결"], responses={200: {}, 501: {}})
def interest_from_chat(request: Request, response: Response, household: str, body: InterestText) -> dict:
    state = demo(request)
    resident = state.household(household)
    try:
        result = state.agent.extract_interest(body.text)
    except NotImplementedError:
        raise DemoError(501, "AI_AGENT_NOT_CONFIGURED", "자연어 관심사 등록을 준비 중입니다.") from None
    if not result:
        raise invalid("text", "관심사를 찾을 수 없습니다.")
    interest, created = state.notices.add_interest(resident, result["field"], result["topic"], "대화", state.now())
    response.status_code = 201 if created else 200
    return interest


@router.get("/demo/clock", tags=["시연 조작"])
def read_clock(request: Request) -> dict:
    return {"now": stamp(demo(request).now())}


@router.put("/demo/clock", tags=["시연 조작"])
def set_clock(request: Request, body: ClockUpdate) -> dict:
    return {"now": stamp(demo(request).set_clock(body.now))}


@router.delete("/demo/households/{household}/notifications", tags=["시연 조작"])
def clear_notifications(request: Request, household: str) -> dict:
    return {"removed": demo(request).clear_notifications(household)}


@router.post("/demo/households/{household}/parcels", status_code=201, tags=["택배"])
def register_parcel(request: Request, household: str, body: ParcelInput) -> dict:
    return demo(request).register_parcel(household, body.count)


@router.post("/households/{household}/parcels/{parcelId}/pickup", tags=["택배"])
def pick_up_parcel(request: Request, household: str, parcelId: str) -> dict:
    return demo(request).pick_up_parcel(household, parcelId)


@router.post("/presence-events", tags=["시연 조작"])
def presence_event(request: Request, body: PresenceEvent) -> dict:
    state = demo(request)
    household = state.household(body.household)
    proposal = state.devices.depart(household, body.signal, state.now())
    return {"presence": household["presence"], "proposalId": proposal["id"] if proposal else None}


@router.post("/access-events", tags=["IoT 시연 입력"])
def access_event(request: Request, body: AccessEvent) -> dict:
    state = demo(request)
    household = state.household(body.household)
    if state.places[body.place]["dong"] != household["dong"]:
        raise invalid("place", "세대의 공동현관 지점과 일치하지 않습니다.")
    now = state.now()
    state.devices.return_home(household, now)
    state.notices.place_alert(household, body.place, now)
    return {"presence": household["presence"], "proposalId": None}


@router.post("/vehicle-events", tags=["IoT 시연 입력"])
def vehicle_event(request: Request, body: VehicleEvent) -> dict:
    state = demo(request)
    household = state.household(body.household)
    now = state.now()
    if body.direction == "출차":
        proposal = state.devices.depart(household, "출차", now)
    else:
        proposal = state.devices.arrive(household, body.place, now)
    return {"presence": household["presence"], "proposalId": proposal["id"] if proposal else None}


@router.get("/households/{household}/devices", tags=["기기"])
def list_devices(request: Request, household: str) -> dict:
    return {"items": demo(request).household(household)["devices"]}


@router.patch("/households/{household}/devices/{deviceId}", tags=["기기"])
def update_device(request: Request, household: str, deviceId: str, body: DevicePatch) -> dict:
    state = demo(request)
    device = state.devices.get_device(state.household(household), deviceId)
    return state.devices.update_device(device, body.action, body.classification, body.enabled)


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


@router.post("/households/{household}/chat", status_code=201, tags=["RAG 연결"], responses={501: {}})
def ask_chat(request: Request, household: str, body: ChatQuestion) -> dict:
    state = demo(request)
    resident = state.household(household)
    notice = state.notices.get(body.noticeId, published=True).view(published=True) if body.noticeId else None
    try:
        answer = state.rag.answer(resident, body.question, notice)
    except NotImplementedError:
        raise DemoError(501, "RAG_NOT_CONFIGURED", "공지·관리사무소 대화 연결을 준비 중입니다.") from None
    chat = {"id": state.new_id("CH"), "household": household, "noticeId": body.noticeId,
            "question": body.question, **answer, "at": stamp(state.now())}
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
        inquiry for inquiry in demo(request).inquiries.values() if state is None or state == inquiry["state"]
    ]}


@router.put("/admin/inquiries/{inquiryId}/answer", tags=["관리사무소 문의"])
def answer_inquiry(request: Request, inquiryId: str, body: InquiryAnswer) -> dict:
    return demo(request).answer_inquiry(inquiryId, body.answer)
