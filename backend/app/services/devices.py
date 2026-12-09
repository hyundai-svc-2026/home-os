from datetime import datetime, timedelta
import os
from typing import TYPE_CHECKING

from .hardware import mapping_signature
from .common import DemoError, add_months, as_kst, conflict, invalid, not_found, stamp

if TYPE_CHECKING:
    from .demo import DemoState
    from .notices import Notice


def particle(text: str, with_final: str, without_final: str) -> str:
    last = ord(text[-1])
    return with_final if 0xAC00 <= last <= 0xD7A3 and (last - 0xAC00) % 28 else without_final


def device_names(devices: list[dict]) -> str:
    names = [item["label"] for item in devices]
    if len(names) == 1:
        return names[0]
    return f"{', '.join(names[:-1])}{particle(names[-2], '과', '와')} {names[-1]}"


class DeviceService:
    def __init__(self, state: "DemoState"):
        self.state = state
        self.mode = os.getenv("DEVICE_MODE", "mock").strip().lower() or "mock"
        if self.mode not in {"mock", "real"}:
            raise ValueError("DEVICE_MODE must be mock or real.")
        self.proposals: dict[str, dict] = {}
        self.failed_devices: set[str] = set()
        self.outage_checks: set[tuple[str, str, int, str]] = set()
        self.arrival_checked: set[tuple[str, int]] = set()
        self.absence_checked: set[tuple[str, int]] = set()
        self.trips: dict[str, int] = {}
        self.away_readings: dict[tuple[str, str], tuple[str, float | None]] = {}
        self.last_polled: dict[str, datetime] = {}

    def get_device(self, household: dict, device_id: str) -> dict:
        device = next((device for device in household["devices"] if device["id"] == device_id), None)
        if device is None:
            raise not_found("해당 세대에서 기기를 찾을 수 없습니다.")
        return device

    def update_device(self, device: dict, action: str, classification: str | None, enabled: bool | None) -> dict:
        if any(item.get("_running", {}).get("device") == device["id"] for item in self.proposals.values()):
            raise conflict("기기 명령을 확인하는 중입니다.")
        if action == "분류":
            if classification is None or enabled is not None:
                raise invalid("class", "기기 분류를 선택해 주세요.")
            if classification != device["class"]:
                device["state"] = {"발열": "매번 확인", "상시 가동": "건드리지 않음"}.get(classification, "모름")
                device["muteUntil"] = None
            device.update({"class": classification, "lastPower": device["power"], "onboardingPending": False})
            if classification != "일반":
                device["onReturn"] = False
        elif action == "온보딩 건너뛰기":
            if classification is not None or enabled is not None:
                raise invalid("action", "건너뛰기에는 추가 값이 필요하지 않습니다.")
            device["onboardingPending"] = False
        else:
            if enabled is None or classification is not None or (enabled and device["class"] != "일반"):
                raise invalid("enabled", "귀가 전 켜기는 일반 기기에서만 설정할 수 있습니다.")
            device["onReturn"] = enabled
        return device

    def _safe(self, device: dict, command: str) -> bool:
        if device["protected"] or device["class"] == "상시 가동" or device["state"] == "건드리지 않음":
            return False
        return command == "off" or (device["class"] == "일반" and not (self.mode == "real" and device["id"] == "plug-A"))

    def _new_proposal(
        self, household: dict, trigger: str, targets: list[dict], excluded: list[dict],
        now: datetime, *, command: str = "off", ask: dict | None = None,
        outage: tuple[str, int, datetime, datetime] | None = None,
    ) -> dict:
        names = device_names(targets)
        subject = names + particle(names, "이", "가")
        object_name = names + particle(names, "을", "를")
        message = f"{subject} 켜져 있습니다. 꺼 드릴까요?"
        if trigger == "귀가 준비":
            message = f"곧 도착하시네요. {object_name} 다시 켜 둘까요?"
        elif trigger == "장기 부재":
            hours = self.state.settings["presence"]["absenceHours"]
            message = f"집을 비우신 지 {hours}시간이 지났습니다. {object_name} 꺼 둘까요?"
        elif ask:
            message += " 어떤 기기인가요?"

        notice_id = None
        expires_at = now + timedelta(minutes=self.state.settings["proposal"]["decisionMinutes"])
        steps = [{"device": device["id"], "command": command} for device in targets]
        actions = ["승인", "그대로 두기"]
        if trigger != "귀가 준비":
            actions.append("집에 있어요")
        if outage:
            notice_id, _, off_at, on_at = outage
            expires_at = off_at
            message = self._outage_message(names, off_at, on_at)
            for step in steps:
                step["at"] = stamp(off_at)
            steps.extend({"device": item["id"], "command": "on", "at": stamp(on_at)} for item in targets)

        proposal = {
            "id": self.state.new_id("PR"), "household": household["id"], "trigger": trigger,
            "noticeId": notice_id, "message": message, "reason": {
                "귀가 준비": "외출 중 입차, 귀가 전 켜기 기기 꺼짐", "장기 부재": "24시간 이상 외출",
                "정전 점검": "외출 중 정전 점검",
            }.get(trigger, "외출, 매번 확인 또는 높은 전력 기기 켜짐"),
            "state": "승인 대기", "expiresAt": stamp(expires_at), "steps": steps,
            "excluded": excluded, "ask": ask, "actions": actions, "followUps": [],
            "result": None, "resultAt": None, "stepResults": [],
            "_selected": None, "_warning": False, "_off_done": False, "_expired": False,
            "_outage": outage, "_execute_at": None,
            "_mode": self.mode,
            "_mapping": mapping_signature() if self.mode == "real" else None,
        }
        self.proposals[proposal["id"]] = proposal
        self.state.notify(household["id"], proposal["id"], "제안", message, now)
        return proposal

    def depart(self, household: dict, trigger: str, now: datetime, *, ready: bool = True) -> dict | None:
        if household["presence"]["state"] == "외출 중":
            return None
        household["presence"] = {"state": "외출 중", "since": stamp(now)}
        self.trips[household["id"]] = self.trips.get(household["id"], 0) + 1
        if not ready:
            for device in household["devices"]:
                self.away_readings.pop((household["id"], device["id"]), None)
            return None
        targets, excluded, unknown = [], [], []
        threshold = self.state.settings["proposal"]["highPowerWatts"]
        for device in household["devices"]:
            self.away_readings[(household["id"], device["id"])] = (device["switch"], device["power"])
            if device["switch"] != "on":
                continue
            if not self._safe(device, "off"):
                excluded.append({"device": device["id"], "reason": "상시 가동 또는 건드리지 않음"})
            elif device["state"] == "묻지 않음":
                excluded.append({"device": device["id"], "reason": "묻지 않음 기한 중"})
            elif device["state"] == "매번 확인":
                targets.append(device)
            elif device["state"] == "모름" and (device["power"] or 0) >= threshold:
                unknown.append(device)
        ask = None
        if unknown:
            device = max(unknown, key=lambda item: item["power"])
            targets.append(device)
            if device["class"] == "미분류":
                ask = {"device": device["id"], "message": "어떤 기기인가요?"}
        return self._new_proposal(household, trigger, targets, excluded, now, ask=ask) if targets else None

    def return_home(self, household: dict, now: datetime) -> None:
        if household["presence"]["state"] != "집에 있음":
            household["presence"] = {"state": "집에 있음", "since": stamp(now)}
        for proposal in self.proposals.values():
            if (proposal["household"] == household["id"] and proposal["state"] == "승인 대기"
                    and proposal["trigger"] == "귀가 준비"):
                self._finish(proposal, "실행 안 함", now)

    def arrive(self, household: dict, place: str, now: datetime, *, ready: bool = True) -> dict | None:
        self.state.notices.place_alert(household, place, now)
        key = (household["id"], self.trips.get(household["id"], 0))
        if not ready or household["presence"]["state"] != "외출 중" or key in self.arrival_checked:
            return None
        targets, excluded = [], []
        for device in household["devices"]:
            if device["switch"] != "off":
                continue
            if device["onReturn"] and self._safe(device, "on"):
                targets.append(device)
            elif device["class"] == "발열":
                excluded.append({"device": device["id"], "reason": "발열 기기는 원격으로 켜지 않음"})
        if targets:
            self.arrival_checked.add(key)
            return self._new_proposal(household, "귀가 준비", targets, excluded, now, command="on")
        return None

    def observe_external(self, household: dict, device_id: str, switch: str, power: float | None, now: datetime) -> None:
        device = self.get_device(household, device_id)
        threshold = self.state.settings["presence"]["powerChangeWatts"]
        baseline_switch, baseline_power = self.away_readings.get(
            (household["id"], device_id), (device["switch"], device["power"])
        )
        changed = baseline_switch != switch or (
            power is not None and baseline_power is not None and abs(power - baseline_power) >= threshold
        )
        device.update(switch=switch, power=power)
        if changed and household["presence"]["state"] == "외출 중":
            self.return_home(household, now)

    def get_proposal(self, household_id: str, proposal_id: str) -> dict:
        self.state.household(household_id)
        proposal = self.proposals.get(proposal_id)
        if proposal is None or proposal["household"] != household_id:
            raise not_found("해당 세대에서 제안을 찾을 수 없습니다.")
        return proposal

    @staticmethod
    def view(proposal: dict) -> dict:
        result = {key: value for key, value in proposal.items() if not key.startswith("_")}
        result["followUps"] = [
            {key: value for key, value in offer.items() if not key.startswith("_")}
            for offer in proposal["followUps"]
        ]
        return result

    def _mute(self, proposal: dict, now: datetime) -> None:
        if proposal["trigger"] in {"귀가 준비", "정전 점검", "장기 부재"}:
            return
        household = self.state.household(proposal["household"])
        until = add_months(now, self.state.settings["proposal"]["muteForMonths"])
        for step in proposal["steps"]:
            device = self.get_device(household, step["device"])
            if self._safe(device, "off"):
                device.update(state="묻지 않음", muteUntil=stamp(until))

    def decide(self, proposal: dict, action: str, now: datetime) -> int:
        if proposal["_selected"] == action:
            return 202 if action == "승인" and proposal["state"] == "승인됨" else 200
        if proposal["_expired"]:
            raise DemoError(409, "PROPOSAL_EXPIRED", "제안 응답 기한이 지났습니다.")
        if action not in proposal["actions"]:
            raise conflict("현재 제안에서 선택할 수 없는 행동입니다.")
        proposal["_selected"] = action
        if action == "승인":
            if proposal["_outage"]:
                proposal.update(state="예약됨", actions=["예약 취소"])
                return 200
            proposal.update(state="승인됨", actions=[], _execute_at=now + timedelta(seconds=1))
            return 202
        if action == "그대로 두기":
            self._mute(proposal, now)
        if action == "집에 있어요":
            self.return_home(self.state.household(proposal["household"]), now)
        self._finish(proposal, "실행 안 함", now)
        return 200

    def follow_up(self, proposal: dict, device_id: str, kind: str, accepted: bool) -> dict:
        offer = next((item for item in proposal["followUps"] if item["device"] == device_id and item["kind"] == kind), None)
        if not offer or (offer["answered"] and offer["_accepted"] != accepted):
            raise conflict("답할 수 없는 설정 질문입니다.")
        if offer["answered"]:
            return self.view(proposal)
        device = self.get_device(self.state.household(proposal["household"]), device_id)
        if accepted and (not self._safe(device, "off") or (kind == "귀가 전 켜기" and device["class"] != "일반")):
            raise conflict("현재 기기 분류에 적용할 수 없는 설정입니다.")
        if accepted and kind == "매번 확인":
            device.update(state="매번 확인", muteUntil=None)
        elif accepted:
            device["onReturn"] = True
        offer["answered"] = True
        offer["_accepted"] = accepted
        return self.view(proposal)

    def _finish(self, proposal: dict, status: str, now: datetime, error: str | None = None, message: str | None = None) -> None:
        proposal.update(state=status, actions=[], result=error, resultAt=stamp(now))
        proposal.pop("_running", None)
        if message:
            self.state.notify(proposal["household"], proposal["id"], "결과", message, now)

    def command_targets(self, proposal: dict, command: str, now: datetime) -> list[dict]:
        household = self.state.household(proposal["household"])
        allowed = {"off", "on"} if proposal["_outage"] else {"on"} if proposal["trigger"] == "귀가 준비" else {"off"}
        failure_status = "다시 켜기 실패" if proposal["_outage"] and command == "on" else "차단 실패"
        if proposal["_selected"] != "승인" or command not in allowed:
            self._finish(proposal, failure_status, now, "RULE_BLOCKED", "기기 안전 규칙에 따라 명령을 실행하지 않았습니다.")
            return []

        steps = [item for item in proposal["steps"] if item["command"] == command]
        if proposal["_outage"] and command == "on":
            confirmed_off = {item["device"] for item in proposal["stepResults"] if item["command"] == "off" and item["confirmed"]}
            steps = [item for item in steps if item["device"] in confirmed_off]
        devices = [self.get_device(household, step["device"]) for step in steps]
        if not devices or any(not self._safe(device, command) for device in devices):
            self._finish(proposal, failure_status, now, "RULE_BLOCKED", "기기 안전 규칙에 따라 명령을 실행하지 않았습니다.")
            return []
        return devices

    def _execute(self, proposal: dict, command: str, now: datetime, final: bool) -> bool:
        household = self.state.household(proposal["household"])
        devices = self.command_targets(proposal, command, now)
        if not devices:
            return False
        mocked_failures = {item.strip() for item in os.getenv("DEVICE_MOCK_FAIL", "").split(",")}
        for device in devices:
            failed = device["switch"] != command and device["id"] in (self.failed_devices | mocked_failures)
            if not failed:
                if device["switch"] != command:
                    power = 0.0 if command == "off" else (device["lastPower"] or 0.0)
                    device.update(switch=command, power=power)
                if household["presence"]["state"] == "외출 중":
                    self.away_readings[(household["id"], device["id"])] = (device["switch"], device["power"])
            proposal["stepResults"].append({
                "device": device["id"], "command": command, "confirmed": not failed,
                "error": "NOT_CONFIRMED" if failed else None, "at": stamp(now),
            })
        return self.complete_phase(proposal, command, now, final)

    def complete_phase(self, proposal: dict, command: str, now: datetime, final: bool) -> bool:
        household = self.state.household(proposal["household"])
        successful, failed = [], []
        phase_results = [entry for entry in proposal["stepResults"] if entry["command"] == command]
        for entry in phase_results:
            device = self.get_device(household, entry["device"])
            (successful if entry["confirmed"] else failed).append(device)
        if failed:
            failure_message = f"{device_names(failed)} 상태를 확인하지 못했습니다."
            if successful:
                failure_message += f" {device_names(successful)} 상태는 확인했습니다."
            failure_status = "다시 켜기 실패" if proposal["_outage"] and command == "on" else "차단 실패"
            error = next(entry["error"] for entry in phase_results if not entry["confirmed"])
            self._finish(proposal, failure_status, now, error, failure_message)
            return False
        if final:
            names = device_names(successful)
            message = f"{names}{particle(names, '을', '를')} {'켰습니다' if command == 'on' else '껐습니다'} · {now:%H:%M}"
            self._finish(proposal, "처리 완료", now, message=message)
            if command == "off" and proposal["trigger"] not in {"장기 부재", "정전 점검"}:
                for item in successful:
                    kind = (
                        "매번 확인" if proposal["ask"] and proposal["ask"]["device"] == item["id"]
                        else "귀가 전 켜기" if item["class"] == "일반" and not item["onReturn"]
                        else None
                    )
                    if kind:
                        question = "앞으로 외출하실 때마다 확인해 드릴까요?" if kind == "매번 확인" else "귀가하실 때 다시 켜 드릴까요?"
                        proposal["followUps"].append({"device": item["id"], "kind": kind, "message": question, "answered": False})
        return True

    def _outage_times(self, schedule: dict) -> tuple[datetime, datetime, datetime]:
        settings = self.state.settings["outage"]
        start, end = as_kst(schedule["start"]), as_kst(schedule["end"])
        return (
            start - timedelta(minutes=settings["proposeBeforeStartMinutes"]),
            start - timedelta(minutes=settings["turnOffBeforeStartMinutes"]),
            end + timedelta(minutes=settings["turnOnAfterEndMinutes"]),
        )

    def _outage_message(self, names: str, off: datetime, on: datetime) -> str:
        starts = off + timedelta(minutes=self.state.settings["outage"]["turnOffBeforeStartMinutes"])
        object_name = names + particle(names, "을", "를")
        return f"{starts:%H:%M} 정전 점검이 있습니다. {object_name} {off:%H:%M}에 끄고, 점검이 끝나면 {on:%H:%M}에 다시 켜 드릴까요?"

    def notice_changed(self, notice: "Notice", now: datetime) -> None:
        for proposal in self.proposals.values():
            if proposal["noticeId"] != notice.id or proposal["state"] not in {"승인 대기", "예약됨"}:
                continue
            _, index, original_off, _ = proposal["_outage"]
            started = proposal["_off_done"] or bool(proposal["stepResults"]) or bool(proposal.get("_running"))
            schedules = notice.judgments[proposal["household"]]["mySchedules"]
            if notice.live["type"] != "정전 점검" or index >= len(schedules):
                if not started:
                    self._finish(proposal, "실행 안 함", now)
                continue
            _, off, on = self._outage_times(schedules[index])
            if off <= now and not started:
                self._finish(proposal, "실행 안 함", now)
                continue
            if started:
                off = original_off
            else:
                proposal["expiresAt"] = stamp(off)
                proposal["_warning"] = False
            proposal["_outage"] = (notice.id, index, off, on)
            household = self.state.household(proposal["household"])
            names = device_names([
                self.get_device(household, step["device"])
                for step in proposal["steps"] if step["command"] == "off"
            ])
            proposal["message"] = self._outage_message(names, off, on)
            for step in proposal["steps"]:
                step["at"] = stamp(off if step["command"] == "off" else on)

    def _schedule_checks(self, household: dict, now: datetime) -> None:
        if household["presence"]["state"] != "외출 중":
            return
        if self.mode == "real":
            last = self.last_polled.get(household["id"])
            if last is None or abs(now - last) > timedelta(minutes=self.state.settings["presence"]["pollMinutes"]):
                return
        since = as_kst(household["presence"]["since"])
        targets = [item for item in household["devices"] if item["switch"] == "on" and self._safe(item, "on")]
        key = (household["id"], self.trips.get(household["id"], 0))
        absence_at = since + timedelta(hours=self.state.settings["presence"]["absenceHours"])
        if targets and now >= absence_at and key not in self.absence_checked:
            self.absence_checked.add(key)
            self._new_proposal(household, "장기 부재", targets, [], absence_at)
        for notice in self.state.notices.records.values():
            if not notice.live or notice.live["type"] != "정전 점검":
                continue
            for index, schedule in enumerate(notice.judgments[household["id"]]["mySchedules"]):
                due, off, on = self._outage_times(schedule)
                key = (household["id"], notice.id, index, schedule["start"])
                existing = any(
                    proposal["household"] == household["id"] and proposal["_outage"] and proposal["_outage"][:2] == (notice.id, index)
                    for proposal in self.proposals.values()
                )
                if now < due or key in self.outage_checks:
                    continue
                self.outage_checks.add(key)
                if targets and not existing and since <= due and as_kst(notice.publication["publishedAt"]) <= due < off and now < off:
                    self._new_proposal(household, "정전 점검", targets, [], due, outage=(notice.id, index, off, on))

    def tick(self, now: datetime) -> None:
        for household in self.state.households.values():
            for device in household["devices"]:
                if device["muteUntil"] and now >= as_kst(device["muteUntil"]):
                    device.update(state="모름", muteUntil=None)
            self._schedule_checks(household, now)
        for proposal in self.proposals.values():
            expires = as_kst(proposal["expiresAt"])
            if proposal["state"] in {"승인 대기", "승인됨", "예약됨"} and proposal.get("_mode", "mock") != self.mode:
                self._finish(proposal, "실행 안 함", now, "DEVICE_MODE_CHANGED", "기기 모드 변경으로 제안을 종료했습니다.")
            elif proposal["state"] == "승인 대기" and now >= expires:
                self._mute(proposal, expires)
                proposal["_expired"] = True
                self._finish(proposal, "실행 안 함", expires)
            elif self.mode == "mock" and proposal["state"] == "승인됨" and now >= proposal["_execute_at"]:
                self._execute(proposal, proposal["steps"][0]["command"], now, final=True)
            elif proposal["state"] == "예약됨":
                _, _, off, on = proposal["_outage"]
                warn = off - timedelta(minutes=self.state.settings["outage"]["warnBeforeOffMinutes"])
                if now >= warn and not proposal["_warning"] and not proposal["_off_done"]:
                    names = device_names([
                        self.get_device(self.state.household(proposal["household"]), step["device"])
                        for step in proposal["steps"] if step["command"] == "off"
                    ])
                    self.state.notify(
                        proposal["household"], proposal["id"], "제안",
                        f"곧 {names}{particle(names, '을', '를')} 끕니다.", warn,
                    )
                    proposal["_warning"] = True
                if self.mode == "mock" and now >= off and not proposal["_off_done"]:
                    proposal["actions"] = []
                    proposal["_off_done"] = self._execute(proposal, "off", off, final=False)
                if self.mode == "mock" and now >= on and proposal["state"] == "예약됨" and proposal["_off_done"]:
                    self._execute(proposal, "on", on, final=True)
