from datetime import datetime, timedelta
from time import monotonic
from typing import Callable

from ..agent.ports import AgentPort
from ..mock_data import load_dataset
from ..rag.ports import RagPort
from .common import as_kst, conflict, not_found, stamp
from .devices import DeviceService
from .notices import NoticeService


class DemoState:
    """One in-memory demo session shared by the backend endpoints."""

    def __init__(
        self, agent: AgentPort | None = None, rag: RagPort | None = None,
        monotonic_clock: Callable[[], float] = monotonic,
    ):
        seed = load_dataset("seed")
        self.settings = seed["settings"]
        self.households = {item["id"]: item for item in seed["households"]}
        self.places = {item["id"]: item for item in seed["places"]}
        self.notifications = seed["notifications"]
        self.chats = seed["chats"]
        self.inquiries = {item["id"]: item for item in seed["inquiries"]}
        self.agent = agent if agent is not None else AgentPort()
        self.rag = rag if rag is not None else RagPort()
        self._monotonic_clock = monotonic_clock
        self._ids: dict[str, int] = {}
        self._base_clock = as_kst(seed["clock"]["now"])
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
        self._base_monotonic = self._monotonic_clock()
        return self.tick()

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
    ) -> None:
        notification = {
            "id": self.new_id("AL"),
            "household": household,
            "sourceId": source_id,
            "kind": kind,
            "at": stamp(at),
            "message": message,
            "shown": False,
        }
        if source_ids is not None:
            notification["sourceIds"] = source_ids
        self.notifications.append(notification)

    def notifications_for(self, household_id: str) -> list[dict]:
        notifications = []
        for item in self.notifications:
            if item["household"] == household_id:
                notifications.append(item.copy())
                item["shown"] = True
        return sorted(notifications, key=lambda item: item["at"], reverse=True)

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
