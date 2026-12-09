from datetime import datetime, timedelta
import os
from time import monotonic
from typing import Callable

from ..agent.claude import ClaudeClient
from ..agent.ports import AgentPort
from ..agent.service import ClaudeAgent, FixtureAgent, utterance_key
from ..mock_data import load_dataset
from ..rag.ports import Evidence, RagPort
from ..rag.service import ClaudeRag, EvidenceIndex, FixtureRag
from .common import KST, as_kst, conflict, not_found, stamp
from .devices import DeviceService
from .notices import NoticeService


class DemoState:
    """One in-memory demo session shared by the backend endpoints."""

    def __init__(
        self, agent: AgentPort | None = None, rag: RagPort | None = None,
        monotonic_clock: Callable[[], float] = monotonic,
    ):
        api_key = os.getenv("ANTHROPIC_API_KEY", "").strip()
        client = ClaudeClient(api_key) if api_key else None
        self.agent = agent if agent is not None else ClaudeAgent(client) if client else FixtureAgent()
        self.rag = rag if rag is not None else ClaudeRag(client) if client else FixtureRag()
        self.evidence = EvidenceIndex()
        self._monotonic_clock = monotonic_clock
        self._load_seed()

    def reset(self) -> None:
        if self.devices.mode != "mock":
            raise conflict("시연 초기화는 가짜 기기 모드에서만 가능합니다.")
        self._load_seed()

    def _load_seed(self) -> None:
        seed = load_dataset("seed")
        self.settings = seed["settings"]
        self.households = {item["id"]: item for item in seed["households"]}
        self.places = {item["id"]: item for item in seed["places"]}
        self.notifications = seed["notifications"]
        self.chats = seed["chats"]
        self.inquiries = {item["id"]: item for item in seed["inquiries"]}
        self.inquiry_contexts: dict[str, str | None] = {}
        self.inquiry_questions: dict[str, list[str]] = {}
        self.event_receipts: dict[str, dict] = {}
        self._ids: dict[str, int] = {}
        self._base_clock = as_kst(seed["clock"]["now"])
        self._base_wall = datetime.now(KST)
        self._base_monotonic = self._monotonic_clock()
        self._last_tick = self._base_clock
        self.notices = NoticeService(self)
        self.devices = DeviceService(self)

    def new_id(self, prefix: str) -> str:
        self._ids[prefix] = self._ids.get(prefix, 0) + 1
        return f"{prefix}-{self._ids[prefix]:03d}"

    def now(self) -> datetime:
        return self._base_clock + timedelta(seconds=int(self._monotonic_clock() - self._base_monotonic))

    def tick(self) -> datetime:
        current = self.now()
        if current >= self._last_tick:
            self.notices.tick(current)
            self.devices.tick(current)
        self._last_tick = current
        return current

    def set_clock(self, now: datetime) -> datetime:
        self.tick()
        self._base_clock = as_kst(now)
        self._base_wall = datetime.now(KST)
        self._base_monotonic = self._monotonic_clock()
        return self.tick()

    def restore_clock(self, at: datetime, wall_at: datetime) -> None:
        self._base_wall = datetime.now(KST)
        elapsed = max(timedelta(0), self._base_wall - wall_at)
        self._base_clock = at + timedelta(seconds=int(elapsed.total_seconds()))
        self._base_monotonic = self._monotonic_clock()
        self._last_tick = self._base_clock

    def household(self, household_id: str) -> dict:
        if household_id not in self.households:
            raise not_found("세대를 찾을 수 없습니다.")
        return self.households[household_id]

    def notify(
        self,
        household: str,
        source_id: str,
        kind: str,
        message: str,
        at: datetime,
        source_ids: list[str] | None = None,
        *,
        place: str | None = None,
    ) -> None:
        notification = {
            "id": self.new_id("AL"),
            "household": household,
            "sourceId": source_id,
            "kind": kind,
            "at": stamp(at),
            "message": message,
            "shown": False,
            "place": place,
        }
        if source_ids is not None:
            notification["sourceIds"] = source_ids
        self.notifications.append(notification)

    def notifications_for(self, household_id: str) -> list[dict]:
        notifications = []
        for item in self.notifications:
            if item["household"] == household_id and not item.get("dismissed"):
                place = item.get("place")
                location = self.places.get(place)
                notifications.append({**item, "place": place, "placeLabel": location["label"] if location else None})
                item["shown"] = True
        return sorted(notifications, key=lambda item: item["at"], reverse=True)

    def dismiss_notification(self, household_id: str, notification_id: str) -> None:
        self.household(household_id)
        if notification_id.startswith("briefing-"):
            self.notices.dismiss_briefing(household_id, notification_id.removeprefix("briefing-"))
            return
        for item in self.notifications:
            if item["household"] == household_id and item["id"] == notification_id:
                item["dismissed"] = True
                return
        raise not_found("해당 세대에서 알림을 찾을 수 없습니다.")

    def clear_notifications(self, household_id: str) -> int:
        self.household(household_id)
        previous_count = len(self.notifications)
        self.notifications = [item for item in self.notifications if item["household"] != household_id]
        return previous_count - len(self.notifications)

    def register_parcel(self, household_id: str, count: int) -> dict:
        household = self.household(household_id)
        now = self.now()
        parcel = {
            "id": self.new_id("PC"), "household": household_id,
            "count": count, "storedAt": stamp(now), "pickedUp": False,
        }
        household["parcels"].append(parcel)
        self.notify(household_id, parcel["id"], "즉시", f"경비실에 택배 {count}건이 보관되어 있습니다.", now)
        return parcel

    def pick_up_parcel(self, household_id: str, parcel_id: str) -> dict:
        household = self.household(household_id)
        for parcel in household["parcels"]:
            if parcel["id"] == parcel_id:
                parcel["pickedUp"] = True
                return parcel
        raise not_found("해당 세대에서 택배를 찾을 수 없습니다.")

    def answer_inquiry(self, inquiry_id: str, answer: str) -> dict:
        if inquiry_id not in self.inquiries:
            raise not_found("문의를 찾을 수 없습니다.")
        inquiry = self.inquiries[inquiry_id]
        if inquiry["state"] == "답변 완료":
            if inquiry["answer"] != answer:
                raise conflict("이미 다른 답변이 등록된 문의입니다.")
            return inquiry

        now = self.now()
        inquiry.update(state="답변 완료", answer=answer, answeredAt=stamp(now))
        for household_id in dict.fromkeys(inquiry["households"]):
            self.notify(household_id, inquiry_id, "즉시", "관리사무소에서 문의에 답변했습니다.", now)
        return inquiry

    def answered_evidence(self) -> list[Evidence]:
        return [
            Evidence(
                inquiry_id, inquiry_id, "관리사무소 답변", inquiry["answer"], inquiry["answeredAt"][:10],
                tuple(self.inquiry_questions.get(inquiry_id, [inquiry["question"]])),
            )
            for inquiry_id, inquiry in reversed(list(self.inquiries.items())) if inquiry["state"] == "답변 완료"
        ]

    def pending_inquiries(self, notice_id: str | None) -> list[dict]:
        return [
            {"id": inquiry_id, "question": inquiry["question"]}
            for inquiry_id, inquiry in self.inquiries.items()
            if inquiry["state"] == "답변 대기" and self.inquiry_contexts.get(inquiry_id) == notice_id
        ]

    def same_pending_inquiry(self, question: str, notice_id: str | None) -> str | None:
        key = utterance_key(question)
        if not key:
            return None
        for inquiry in self.pending_inquiries(notice_id):
            questions = self.inquiry_questions.get(inquiry["id"], [inquiry["question"]])
            if key in {utterance_key(item) for item in questions}:
                return inquiry["id"]
        return None

    def queue_inquiry(
        self, household_id: str, notice_id: str | None, question: str, similar_id: str | None, created_at: str,
    ) -> str:
        inquiry_id = self.same_pending_inquiry(question, notice_id)
        if inquiry_id is None and similar_id in {item["id"] for item in self.pending_inquiries(notice_id)}:
            inquiry_id = similar_id
        if inquiry_id is None:
            inquiry_id = self.new_id("Q")
            while inquiry_id in self.inquiries:
                inquiry_id = self.new_id("Q")
            self.inquiries[inquiry_id] = {
                "id": inquiry_id, "question": question, "households": [], "count": 0,
                "state": "답변 대기", "answer": None, "answeredAt": None, "createdAt": created_at,
            }
            self.inquiry_contexts[inquiry_id] = notice_id
        inquiry = self.inquiries[inquiry_id]
        if inquiry.get("createdAt") and as_kst(created_at) < as_kst(inquiry["createdAt"]):
            inquiry["createdAt"] = created_at
        if household_id not in inquiry["households"]:
            inquiry["households"].append(household_id)
            inquiry["count"] = len(inquiry["households"])
        recorded = self.inquiry_questions.setdefault(inquiry_id, [inquiry["question"]])
        if question not in recorded:
            recorded.append(question)
        return inquiry_id
