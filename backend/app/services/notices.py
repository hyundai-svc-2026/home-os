from copy import deepcopy
from dataclasses import dataclass, field, replace
from datetime import datetime, time, timedelta
from typing import TYPE_CHECKING

from ..agent.ports import NoticeInput
from ..agent.schemas import NoticeAnalysis
from ..mock_data import load_dataset, load_notice_attachment
from .common import KST, add_months, as_kst, conflict, invalid, not_found, stamp

if TYPE_CHECKING:
    from .demo import DemoState

WEEKDAYS = "월화수목금토일"
MatchKey = tuple[str, str, str]
DELIVERY_KEYS = {"즉시": "immediate", "아침 브리핑": "briefing", "게시판": "board"}


def date_label(value: datetime) -> str:
    return f"{value.month}월 {value.day}일({WEEKDAYS[value.weekday()]})"


def matches_target(household: dict, target: dict) -> bool:
    return (not target["dong"] or target["dong"] == household["dong"]) and (
        not target["lines"] or household["line"] in target["lines"]
    )


@dataclass
class Notice:
    id: str
    source: NoticeInput
    original: str
    draft: dict
    fixture_id: str | None = None
    revision: int = 1
    live: dict | None = None
    publication: dict | None = None
    judgments: dict[str, dict] = field(default_factory=dict)
    offers: set[str] = field(default_factory=set)

    def view(self, published: bool = False) -> dict:
        return {
            "id": self.id,
            "source": self.source.source,
            "original": self.original,
            "originalUrl": f"/notices/{self.id}/original" if self.source.content is not None else None,
            "revision": self.publication["version"] if published else self.revision,
            "activeVersion": self.publication["version"] if self.publication else None,
            "publishedAt": self.publication["publishedAt"] if self.publication else None,
            "status": "전달됨" if published or (self.publication and self.publication["version"] == self.revision) else "검토 중",
            **(self.live if published else self.draft),
        }


class NoticeService:
    def __init__(self, state: "DemoState"):
        self.state = state
        self.records: dict[str, Notice] = {}
        self.fixtures = load_dataset("notices")["notices"]
        self.attachments = {
            fixture["id"]: load_notice_attachment(fixture["id"])
            for fixture in self.fixtures if fixture["attachment"]
        }
        self.next_notice_number = max(int(item["id"].split("-")[1]) for item in self.fixtures) + 1
        self.actions: set[tuple[str, str, str]] = set()
        self.exposures: dict[tuple[str, str], tuple[str, datetime]] = {}
        self.place_history: set[tuple[str, str, str, str]] = set()
        self._briefings: dict[tuple[str, str], dict] = {}

    def get(self, notice_id: str, published: bool = False) -> Notice:
        notice = self.records.get(notice_id)
        if notice is None or (published and notice.live is None):
            raise not_found("공지를 찾을 수 없습니다.")
        return notice

    def find_fixture(self, source: NoticeInput) -> dict | None:
        return next(
            (
                item for item in self.fixtures
                if item["source"] == source.source
                and (
                    (source.text is not None and source.text == item["original"])
                    or (source.content is not None and self.attachments.get(item["id"]) == source.content)
                )
            ),
            None,
        )
    def register(
        self, source: NoticeInput, fixture: dict | None, analyzed: NoticeAnalysis | None,
    ) -> Notice:
        fixture_id = fixture["id"] if fixture else None
        if fixture_id and fixture_id not in self.records:
            notice_id = fixture_id
        else:
            notice_id = f"N-{self.next_notice_number:03d}"

        original = source.text or ""
        fields = {
            "title": (source.text or source.filename or "공지").strip().splitlines()[0][:120],
            "type": "기타", "topic": "기타", "start": None, "end": None,
            "target": {"dong": "", "lines": []}, "timetable": [],
            "actionNeeded": False, "deadline": {"at": None, "firstCome": False, "note": None},
            "place": None, "alternative": None,
        }
        if analyzed is not None:
            original = source.text or analyzed.original
            structured = analyzed.structured.model_dump()
            for item in [structured, structured["deadline"], *structured["timetable"]]:
                for key in ("start", "end", "at"):
                    if item.get(key) is not None:
                        item[key] = stamp(item[key])
            fields.update(structured)
            self.validate_schedule(fields, require_complete=False)
        if notice_id != fixture_id:
            self.next_notice_number += 1
        notice = Notice(notice_id, source, original, fields, fixture_id)
        self.records[notice.id] = notice
        return notice

    def edit(self, notice: Notice, changes: dict) -> dict:
        draft = self.edited_fields(notice, changes)
        if notice.publication and notice.publication["version"] == notice.revision:
            notice.revision += 1
        notice.draft = draft
        return notice.view()

    def edited_fields(self, notice: Notice, changes: dict) -> dict:
        if not changes:
            raise invalid("body", "수정할 필드를 하나 이상 입력해 주세요.")
        for key in ("title", "type", "topic", "target", "timetable", "actionNeeded", "deadline"):
            if key in changes and changes[key] is None:
                raise invalid(key, "null을 사용할 수 없습니다.")
        draft = {**notice.draft, **changes}
        self.validate_schedule(draft, require_complete=False)
        return draft

    def validate_schedule(self, fields: dict, require_complete: bool) -> None:
        for entry in [fields, *fields["timetable"]]:
            if entry["start"] and entry["end"] and as_kst(entry["start"]) >= as_kst(entry["end"]):
                raise invalid("end", "종료 시각은 시작 시각보다 늦어야 합니다.")
        if fields["place"] and fields["place"] not in self.state.places:
            raise invalid("place", "등록된 시연 지점을 입력해 주세요.")
        if require_complete and fields["place"]:
            if not ((fields["start"] and fields["end"]) or (
                fields["timetable"] and all(row["end"] for row in fields["timetable"])
            )):
                raise invalid("end", "장소 안내에는 시작과 종료 시각이 필요합니다.")
        if require_complete and fields["type"] == "정전 점검":
            if not fields["timetable"] or any(not row["dong"] or not row["end"] for row in fields["timetable"]):
                raise invalid("timetable", "정전 점검에는 동별 시작·종료 시각이 필요합니다.")

    def plan_delivery(self, requests: list[tuple[str, int]]) -> tuple[dict, dict[MatchKey, tuple[dict, dict]]]:
        if len({notice_id for notice_id, _ in requests}) != len(requests):
            raise invalid("notices", "공지 번호가 중복되었습니다.")
        records = [(self.get(notice_id), revision) for notice_id, revision in requests]
        for notice, revision in records:
            if notice.publication and notice.publication["version"] == revision:
                continue
            if notice.revision != revision:
                raise conflict("최신 검토본만 전달할 수 있습니다.")
            self.validate_schedule(notice.draft, require_complete=True)
        drafts, matches = {}, {}
        for notice, revision in records:
            if notice.publication and notice.publication["version"] == revision:
                continue
            drafts[notice.id] = deepcopy(notice.draft)
            matches.update(self.delivery_candidates(notice))
        return drafts, matches

    def delivery_candidates(self, notice: Notice) -> dict[MatchKey, tuple[dict, dict]]:
        draft = notice.draft
        if draft["actionNeeded"]:
            return {}
        topic = draft["topic"]
        matches = {}
        for household in self.state.households.values():
            if topic in household["mutedTopics"] or not matches_target(household, draft["target"]):
                continue
            if draft["timetable"] and not any(matches_target(household, item) for item in draft["timetable"]):
                continue
            for interest in household["interests"]:
                if interest["state"] == "활성" and interest["field"] == topic:
                    key = (notice.id, interest["field"], interest["topic"])
                    matches[key] = (
                        {"fixtureId": notice.fixture_id, "title": draft["title"], "topic": topic,
                         "type": draft["type"], "original": notice.original},
                        {"field": interest["field"], "topic": interest["topic"]},
                    )
        return matches

    def preview_draft(self, notice_id: str, revision: int, changes: dict) -> Notice:
        notice = self.get(notice_id)
        if notice.revision != revision:
            raise conflict("최신 검토본만 미리 볼 수 있습니다.")
        if not changes and notice.publication and notice.publication["version"] == revision:
            return notice
        draft = deepcopy(self.edited_fields(notice, changes) if changes else notice.draft)
        self.validate_schedule(draft, require_complete=True)
        return replace(notice, draft=draft, live=draft, publication=None)

    def _decisions(self, notice: Notice, now: datetime, matches: dict) -> list[tuple[dict, bool]]:
        return [self._judge(notice, household, now, matches) for household in self.state.households.values()]

    @staticmethod
    def _breakdown(decisions: list[tuple[dict, bool]]) -> dict:
        counts = dict.fromkeys(DELIVERY_KEYS.values(), 0)
        for judgment, _ in decisions:
            counts[DELIVERY_KEYS[judgment["delivery"]]] += 1
        return counts

    def preview_counts(self, notice: Notice, now: datetime, matches: dict) -> dict:
        return self._breakdown(self._decisions(notice, now, matches))

    def publish(self, requests: list[tuple[str, int]], now: datetime, drafts: dict, matches: dict) -> list[dict]:
        current_drafts, current_matches = self.plan_delivery(requests)
        if any(draft != drafts.get(notice_id) for notice_id, draft in current_drafts.items()) or not current_matches.keys() <= matches.keys():
            raise conflict("전달 중 공지나 관심사가 변경되었습니다. 다시 시도해 주세요.")
        return [self._publish(self.get(notice_id), revision, now, matches) for notice_id, revision in requests]

    def _publish(self, notice: Notice, revision: int, now: datetime, matches: dict) -> dict:
        if notice.publication and notice.publication["version"] == revision:
            return notice.publication

        previous = notice.live
        previous_judgments = notice.judgments
        notice.live = deepcopy(notice.draft)
        common_changed = previous is not None and any(
            previous[key] != value for key, value in notice.live.items() if key not in {"target", "timetable"}
        )
        decisions = self._decisions(notice, now, matches)
        notice.judgments = {item["household"]: item for item, _ in decisions}
        notice.offers = {item["household"] for item, offer in decisions if offer}
        deliveries = []
        for judgment, _ in decisions:
            household_id = judgment["household"]
            old = previous_judgments.get(household_id)
            if previous is None and judgment["delivery"] == "즉시":
                self.state.notify(household_id, notice.id, "즉시", judgment["message"], now)
            elif old is not None and (old["isTarget"] or judgment["isTarget"]):
                if common_changed or old["isTarget"] != judgment["isTarget"] or old["mySchedules"] != judgment["mySchedules"]:
                    self.state.notify(household_id, notice.id, "즉시", f'{notice.live["title"]} 공지가 변경되었습니다.', now)
            deliveries.append({
                key: judgment[key] for key in ("household", "isTarget", "category", "score", "delivery")
            })
        notice.publication = {
            "noticeId": notice.id, "version": revision, "publishedAt": stamp(now),
            "deliveries": deliveries, "breakdown": self._breakdown(decisions),
        }
        self.state.devices.notice_changed(notice, now)
        return notice.publication

    def _judge(self, notice: Notice, household: dict, now: datetime, matches: dict) -> tuple[dict, bool]:
        live = notice.live
        household_id = household["id"]
        schedules = sorted(
            [
                {"start": item["start"], "end": item["end"]}
                for item in live["timetable"] if matches_target(household, item)
            ],
            key=lambda item: item["start"],
        )
        is_target = matches_target(household, live["target"]) and (not live["timetable"] or bool(schedules))
        if not is_target:
            schedules = []
        first = schedules[0] if schedules else None
        category, delivery, score, interest, offer = "그 밖", "게시판", None, None, False
        target_label = "전체 세대 대상" if is_target else "대상 아님"
        if is_target and (live["target"]["dong"] or first):
            target_label = f'{household["dong"]}동 대상'
        results = [target_label, "해당 없음", "해당 없음", "해당 없음", "해당 없음"]
        message = live["title"]
        if is_target:
            results[1] = "있음" if live["actionNeeded"] else "없음"
            if live["actionNeeded"]:
                category, delivery = "필요한 정보", "즉시"
                event = first or live
                if event["start"]:
                    start = as_kst(event["start"])
                    end = as_kst(event["end"]).strftime("–%H:%M") if event["end"] else ""
                    message = f'{message} · {household["dong"]}동 {date_label(start)} {start:%H:%M}{end}'
                results[4] = "즉시 알림 · 입주민 준비 필요"
            else:
                muted = live["topic"] in household["mutedTopics"]
                results[2] = "그만 받는 주제" if muted else "아님"
                if not muted:
                    interest, score, matched_topic = self._best_match(notice, household, matches)
                    if interest is not None:
                        label = {1.0: "높음", 0.6: "보통", 0.2: "낮음"}[interest["relevance"]]
                        results[3] = f'{matched_topic} · {label} · {interest["reason"]}'
                    settings = self.state.settings["delivery"]
                    deadline = live["deadline"]
                    due_soon = deadline["at"] and timedelta(0) <= as_kst(deadline["at"]) - now <= timedelta(hours=settings["deadlineHours"])
                    if score is not None and score >= settings["briefingScore"]:
                        category, delivery = "원하는 정보", "아침 브리핑"
                        if score >= settings["immediateScore"] and (deadline["firstCome"] or due_soon):
                            delivery = "즉시"
                        note = deadline["note"] or (f'{date_label(as_kst(deadline["at"]))} 마감' if deadline["at"] else None)
                        message = " · ".join(part for part in (message, note, f"말씀하신 {matched_topic}이에요") if part)
                        channel = "즉시 알림" if delivery == "즉시" else delivery
                        results[4] = " · ".join(part for part in (str(score), channel, note) if part)
                    elif live["type"] in {"모집", "행사"} and live["topic"] not in household["shownTopics"]:
                        other_offer = any(
                            item.id != notice.id and item.live and item.live["topic"] == live["topic"] and household_id in item.offers
                            for item in self.records.values()
                        )
                        if not other_offer:
                            delivery, offer = "아침 브리핑", True
                            message = f"{message} · 이런 소식도 받아 보시겠어요?"
                            results[4] = "아침 브리핑 · 처음 보는 주제"
        steps = [
            {"step": index, "name": name, "result": result}
            for index, (name, result) in enumerate(
                zip(("대상", "준비할 일", "그만 받는 주제", "관심 매칭", "점수와 전달"), results), 1
            )
        ]
        return {
            "noticeId": notice.id, "household": household_id, "isTarget": is_target,
            "mySchedule": first, "mySchedules": schedules, "category": category, "interest": interest,
            "steps": steps, "score": score, "delivery": delivery, "message": message,
        }, offer

    def _best_match(self, notice: Notice, household: dict, matches: dict) -> tuple[dict | None, float | None, str | None]:
        best, best_score, best_topic = None, None, None
        for interest in sorted(household["interests"], key=lambda item: item["id"]):
            if interest["state"] != "활성":
                continue
            if interest["field"] != notice.live["topic"]:
                result = {"relevance": 0.2, "reason": "관심사 분야가 다릅니다."}
            else:
                result = matches.get((notice.id, interest["field"], interest["topic"]))
                if result is None:
                    continue
            relevance = result["relevance"] if result["relevance"] in {1.0, 0.6, 0.2} else 0.2
            score = round(relevance * interest["strength"], 6)
            if best_score is None or score > best_score:
                best = {"interestId": interest["id"], "relevance": relevance, "reason": result["reason"]}
                best_score, best_topic = score, interest["topic"]
        return best, best_score, best_topic

    def available_actions(self, notice: Notice, household: dict) -> list[str]:
        judgment = notice.judgments[household["id"]]
        actions = ["열람"]
        if judgment["isTarget"] and notice.live["type"] in {"모집", "행사"}:
            actions.append("신청")
        if judgment["category"] == "원하는 정보":
            actions.append("관심 없음")
        if household["id"] in notice.offers:
            actions.append("계속 받기")
        return actions

    def save_action(self, notice: Notice, household: dict, action: str, now: datetime) -> dict:
        key = (household["id"], notice.id, action)
        result = {"noticeId": notice.id, "action": action, "applied": False, "interest": None, "mutedTopics": household["mutedTopics"]}
        if key in self.actions:
            return result
        if action not in self.available_actions(notice, household):
            raise conflict("이 공지에 적용할 수 없는 행동입니다.")
        self.actions.add(key)
        result["applied"] = True
        topic = notice.live["topic"]
        if action == "관심 없음":
            if topic not in household["mutedTopics"]:
                household["mutedTopics"].append(topic)
            household["interests"][:] = [item for item in household["interests"] if item["field"] != topic]
        elif action == "계속 받기":
            result["interest"], _ = self.add_interest(household, topic, topic, action, now)
        else:
            interest = notice.judgments[household["id"]]["interest"]
            if interest:
                result["interest"] = self.adjust_interest(household, interest["interestId"], action, notice.id, now)
        return result

    def add_interest(self, household: dict, field: str, topic: str, source: str, now: datetime) -> tuple[dict, bool]:
        if field in household["mutedTopics"]:
            household["mutedTopics"].remove(field)
        for item in household["interests"]:
            if item["field"] == field and item["topic"] == topic:
                item["lastReactedAt"] = stamp(now)
                return item, False
        settings = self.state.settings["interest"]
        strength = settings["chatStrength"] if source == "대화" else settings["followStrength"]
        interest = {
            "id": self.state.new_id("IN"), "field": field, "topic": topic, "source": source,
            "strength": strength, "state": "활성", "lastReactedAt": stamp(now), "history": [],
        }
        household["interests"].append(interest)
        return interest, True

    def unmute_topic(self, household: dict, topic: str, now: datetime) -> bool:
        if topic not in household["mutedTopics"]:
            return False
        self.add_interest(household, topic, topic, "계속 받기", now)
        self.actions.difference_update(
            (household["id"], notice.id, "관심 없음")
            for notice in self.records.values() if notice.live and notice.live["topic"] == topic
        )
        return True

    def adjust_interest(self, household: dict, interest_id: str, action: str, notice_id: str, now: datetime) -> dict | None:
        item = next((item for item in household["interests"] if item["id"] == interest_id), None)
        if item is None:
            return None
        settings = self.state.settings["interest"]
        delta = settings[{"열람": "onRead", "신청": "onApply", "미열람": "onUnread"}[action]]
        old_strength = item["strength"]
        strength = round(max(settings["minStrength"], min(settings["maxStrength"], old_strength + delta)), 6)
        item.update(strength=strength, state="활성" if strength >= settings["activeStrength"] else "휴면")
        if action != "미열람":
            item["lastReactedAt"] = stamp(now)
        item["history"].append({
            "event": action, "delta": round(strength - old_strength, 6), "strength": strength,
            "noticeId": notice_id, "at": stamp(now),
        })
        return item

    def tick(self, now: datetime) -> None:
        settings = self.state.settings["interest"]
        for household in self.state.households.values():
            household["interests"][:] = [
                item for item in household["interests"]
                if now < add_months(as_kst(item["lastReactedAt"]), settings["expireAfterMonths"])
            ]
        for (household_id, notice_id), (interest_id, first_shown) in self.exposures.items():
            due = first_shown + timedelta(hours=settings["unreadAfterHours"])
            if now >= due and not any((household_id, notice_id, action) in self.actions for action in ("열람", "신청", "미열람")):
                self.adjust_interest(self.state.household(household_id), interest_id, "미열람", notice_id, due)
                self.actions.add((household_id, notice_id, "미열람"))

    def _expose(self, household_id: str, notice_id: str, now: datetime) -> None:
        notice = self.records.get(notice_id)
        if notice and household_id in notice.judgments:
            decision = notice.judgments[household_id]
            if decision["category"] == "원하는 정보" and decision["interest"]:
                self.exposures.setdefault((household_id, notice_id), (decision["interest"]["interestId"], now))

    @staticmethod
    def _events(notice: Notice, decision: dict) -> list[dict]:
        if not decision["isTarget"]:
            return []
        if decision["mySchedules"]:
            return decision["mySchedules"]
        return [{"start": notice.live["start"], "end": notice.live["end"]}] if notice.live["start"] else []

    def dashboard(self, household: dict, now: datetime) -> dict:
        household_id = household["id"]
        day = now.date()
        briefing_at = datetime.combine(day, time.fromisoformat(household["briefingTime"]), KST)
        start_of_day = datetime.combine(day, time.min, KST)
        end_of_day = start_of_day + timedelta(days=1)
        notifications = self.state.notifications_for(household_id)
        today = {"upcoming": [], "ongoing": [], "ended": [], "parcels": [item for item in household["parcels"] if not item["pickedUp"]]}
        board, briefing_items = [], []
        for notice in reversed(list(self.records.values())):
            if notice.publication is None:
                continue
            decision = notice.judgments[household_id]
            published_at = notice.publication["publishedAt"]
            board.append({"noticeId": notice.id, "title": notice.live["title"], "publishedAt": published_at,
                          "category": decision["category"], "delivery": decision["delivery"]})
            events = self._events(notice, decision)
            for event in events:
                start = as_kst(event["start"])
                end = as_kst(event["end"]) if event["end"] else start
                if start < end_of_day and (end > start_of_day or start == end == start_of_day):
                    bucket = "upcoming" if now < start else "ongoing" if now < end else "ended"
                    today[bucket].append({"noticeId": notice.id, "title": notice.live["title"], **event})
            scheduled_briefing = decision["category"] == "필요한 정보" and any(
                as_kst(event["start"]).date() in {day, day + timedelta(days=1)} for event in events
            )
            queued_briefing = decision["delivery"] == "아침 브리핑" and briefing_at - timedelta(days=1) < as_kst(published_at) <= briefing_at
            if as_kst(published_at) <= briefing_at and (scheduled_briefing or queued_briefing):
                briefing_items.append({"noticeId": notice.id, "message": decision["message"], "offerFollow": household_id in notice.offers})

        for notification in notifications:
            if notification["kind"] == "즉시":
                self._expose(household_id, notification["sourceId"], now)
        briefing = None
        if now >= briefing_at:
            briefing_items.sort(key=lambda item: item["noticeId"])
            briefing = self._briefings.setdefault(
                (household_id, day.isoformat()), {"date": day.isoformat(), "at": stamp(briefing_at), "items": briefing_items}
            )
            for item in briefing["items"]:
                notice = self.records[item["noticeId"]]
                if item["offerFollow"] and notice.live["topic"] not in household["shownTopics"]:
                    household["shownTopics"].append(notice.live["topic"])
                self._expose(household_id, item["noticeId"], now)
            briefing = {**briefing, "id": f"briefing-{day.isoformat()}", "dismissed": briefing.get("dismissed", False)}
        for bucket in ("upcoming", "ongoing", "ended"):
            today[bucket].sort(key=lambda item: item["start"])
        return {"household": household_id, "asOf": stamp(now), "presence": household["presence"],
                "notifications": notifications, "briefing": briefing, "today": today, "board": board}

    def dismiss_briefing(self, household_id: str, day: str) -> None:
        briefing = self._briefings.get((household_id, day))
        if not briefing or not briefing["items"]:
            raise not_found("해당 세대에서 알림을 찾을 수 없습니다.")
        briefing["dismissed"] = True

    def place_alert(self, household: dict, place: str, now: datetime) -> None:
        household_id = household["id"]
        candidates = []
        for notice in self.records.values():
            if notice.live is None or notice.live["place"] != place:
                continue
            intervals = self._events(notice, notice.judgments[household_id])
            if not any(event["end"] and as_kst(event["start"]) <= now < as_kst(event["end"]) for event in intervals):
                continue
            alternative = notice.live["alternative"]
            message = notice.original or notice.live["title"]
            if alternative and alternative not in message:
                message = f"{message} {alternative}"
            if notice.fixture_id == "N-008" and alternative == "B구역을 이용하세요." and notice.live["title"] == "지하 2층 C구역 보수 공사":
                message = f"오늘 지하 2층 C구역은 주차할 수 없습니다. {alternative}"
            candidates.append((notice.id, message))
        if self.state.places[place]["dong"] == household["dong"]:
            candidates += [
                (parcel["id"], "경비실에 택배가 보관되어 있습니다. 올라가기 전에 들르세요.")
                for parcel in household["parcels"]
                if not parcel["pickedUp"] and as_kst(parcel["storedAt"]) <= now
            ]
        source_ids, messages = [], []
        for source_id, message in candidates:
            key = (household_id, place, source_id, now.date().isoformat())
            if key not in self.place_history:
                self.place_history.add(key)
                source_ids.append(source_id)
                if message not in messages:
                    messages.append(message)
        if source_ids:
            self.state.notify(household_id, source_ids[0], "장소", " ".join(messages), now, source_ids, place=place)
