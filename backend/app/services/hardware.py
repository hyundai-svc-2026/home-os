from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timedelta
from hashlib import sha256
from typing import TYPE_CHECKING

if __package__.startswith("backend."):
    from backend import devices
else:
    import devices

from .common import as_kst, stamp

if TYPE_CHECKING:
    from .devices import DeviceService


@dataclass(frozen=True)
class HardwareWork:
    proposal_id: str
    device_id: str
    command: str
    reconcile: bool


def mapping_signature() -> str:
    binding = (devices._api(), sorted(devices._device_map().items()))
    return sha256(repr(binding).encode()).hexdigest()


def read_devices(device_ids: list[str]) -> list[dict] | None:
    if not device_ids:
        return []
    mapping = devices._device_map()
    physical = [mapping.get(device_id) for device_id in device_ids if mapping.get(device_id) != devices.VIRTUAL]
    if None in physical or len(physical) != len(set(physical)):
        return None
    with ThreadPoolExecutor(max_workers=len(device_ids)) as pool:
        readings = list(pool.map(devices.get_status, device_ids))
    return readings if all(item["ok"] for item in readings) else None


def apply_readings(service: "DeviceService", household: dict, readings: list[dict] | None, now: datetime) -> bool:
    if readings is None:
        service.last_polled.pop(household["id"], None)
        return False
    for item in readings:
        if any(
            proposal["household"] == household["id"] and proposal.get("_running", {}).get("device") == item["id"]
            for proposal in service.proposals.values()
        ):
            continue
        if household["presence"]["state"] == "외출 중":
            service.away_readings.setdefault((household["id"], item["id"]), (item["switch"], item["power"]))
        service.observe_external(household, item["id"], item["switch"], item["power"], now)
    service.last_polled[household["id"]] = now
    return True


def claim(service: "DeviceService", now: datetime) -> HardwareWork | None:
    mapping = mapping_signature()
    for proposal in service.proposals.values():
        if proposal["state"] in {"승인 대기", "승인됨", "예약됨"} and proposal.get("_mapping") != mapping:
            status = "차단 실패" if proposal.get("_running") or proposal["stepResults"] else "실행 안 함"
            service._finish(proposal, status, now, "DEVICE_MAPPING_CHANGED", "기기 연결이 바뀌어 제안을 종료했습니다.")
        if running := proposal.get("_running"):
            return HardwareWork(proposal["id"], running["device"], running["command"], reconcile=True)

    for proposal in service.proposals.values():
        outage = proposal["_outage"]
        if proposal["state"] == "승인됨" and now >= proposal["_execute_at"]:
            if now >= as_kst(proposal["expiresAt"]):
                service._finish(proposal, "실행 안 함", now, "PROPOSAL_EXPIRED", "실행 기한이 지난 제안을 종료했습니다.")
                continue
            command = proposal["steps"][0]["command"]
        elif proposal["state"] == "예약됨" and outage:
            _, _, off, on = outage
            if proposal["_off_done"] and now >= on:
                command = "on"
            elif not proposal["_off_done"] and now >= off:
                cutoff = off + timedelta(minutes=service.state.settings["outage"]["turnOffBeforeStartMinutes"])
                if now >= cutoff:
                    if proposal["stepResults"]:
                        proposal["_off_done"] = service.complete_phase(proposal, "off", now, final=False)
                    else:
                        service._finish(proposal, "실행 안 함", now, "PROPOSAL_EXPIRED", "정전 시작 시각이 지난 차단 예약을 종료했습니다.")
                    continue
                command = "off"
            else:
                continue
        else:
            continue

        targets = service.command_targets(proposal, command, now)
        done = {item["device"] for item in proposal["stepResults"] if item["command"] == command}
        pending = next((device for device in targets if device["id"] not in done), None)
        if pending:
            proposal["actions"] = []
            proposal["_running"] = {"device": pending["id"], "command": command}
            return HardwareWork(proposal["id"], pending["id"], command, reconcile=False)
    return None


def execute(work: HardwareWork) -> dict:
    if work.reconcile:
        reading = devices.get_status(work.device_id)
        confirmed = reading["ok"] and reading["switch"] == work.command
        return {**reading, "confirmed": confirmed, "error": reading["error"] or (None if confirmed else "NOT_CONFIRMED")}

    result = devices.set_switch(work.device_id, work.command)
    result["confirmed"] = result["ok"] and result["confirmed"]
    if result["confirmed"]:
        reading = devices.get_status(work.device_id)
        result["power"] = reading["power"] if reading["ok"] and reading["switch"] == work.command else None
    return result


def record(service: "DeviceService", work: HardwareWork, result: dict, now: datetime) -> None:
    proposal = service.proposals[work.proposal_id]
    household = service.state.household(proposal["household"])
    device = service.get_device(household, work.device_id)
    if result["switch"] in {"on", "off"}:
        power = result.get("power")
        if "power" not in result and result["switch"] == device["switch"]:
            power = device["power"]
        device.update(switch=result["switch"], power=power)
        if household["presence"]["state"] == "외출 중":
            service.away_readings[(household["id"], device["id"])] = (device["switch"], device["power"])

    proposal["stepResults"].append({
        "device": work.device_id, "command": work.command, "confirmed": result["confirmed"],
        "error": result["error"], "at": stamp(now),
    })
    proposal.pop("_running", None)
    done = {item["device"] for item in proposal["stepResults"] if item["command"] == work.command}
    expected = {step["device"] for step in proposal["steps"] if step["command"] == work.command}
    if work.command == "on" and proposal["_outage"]:
        expected &= {item["device"] for item in proposal["stepResults"] if item["command"] == "off" and item["confirmed"]}
    if done >= expected:
        final = work.command == "on" or not proposal["_outage"]
        completed = service.complete_phase(proposal, work.command, now, final)
        if not final:
            proposal["_off_done"] = completed
