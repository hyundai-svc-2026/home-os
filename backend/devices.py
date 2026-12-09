"""기기 연동부 (A01, A07, A08, A17, A18).

서버는 `from devices import list_devices, get_status, set_switch` 로 호출한다.
Python 3.10 이상, 표준 라이브러리만 사용한다. 모든 함수는 예외를 던지지 않고 dict 를 반환한다.
형식과 오류 코드는 docs/API_SPECIFICATION_IOT.md 를 따른다.

환경 변수 (호출할 때마다 읽는다)
- DEVICE_MODE: mock(기본) | real
- DEVICE_MOCK_FAIL: mock 에서 NOT_CONFIRMED 로 실패시킬 기기 번호 (쉼표로 여러 개)
- SMARTTHINGS_TOKEN: real 에서 필요. 코드와 저장소에 넣지 않는다
- SMARTTHINGS_DEVICE_MAP: 대응표. "plug-A=<스마트싱스 기기 번호>,plug-B=...". 없으면 아래 파일
  값에 virtual 을 쓰면 플러그 없이 상태만 메모리에 두는 가상(목업) 기기가 된다 (예: plug-C=virtual).
  가상 기기는 가짜 모드와 같은 시작 상태(켜짐, 시작 전력)에서 출발하며, 켜고 끄면 메모리의 상태만 바뀐다
- SMARTTHINGS_DEVICE_MAP_FILE: 대응표 JSON 파일. 기본값 backend/device_map.json (git 제외)
- SMARTTHINGS_COMMAND_ALLOW: 선택. 명령을 보내도 되는 스마트싱스 기기 번호 (쉼표). 있으면 그 밖의 기기는 PROTECTED
- SMARTTHINGS_API_URL: 기본값 https://api.smartthings.com/v1 (시험용 가짜 서버 지정)
- SMARTTHINGS_TIMEOUT: 요청 1건의 제한 시간(초). 기본값 5
"""

import copy
import http.client
import json
import math
import os
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime
from urllib.parse import quote

__all__ = ["list_devices", "get_status", "set_switch", "mock_set", "mock_reset"]

ERROR_CODES = ("TOKEN_EXPIRED", "NO_RESPONSE", "NOT_CONFIRMED", "PROTECTED",
               "UNKNOWN_DEVICE", "BAD_COMMAND", "MOCK_ONLY")

# 기기 번호, 표시 이름, 보호 기기 여부, 가짜 모드 시작 상태
DEVICES = {
    "plug-A": {"label": "전기히터", "protected": False, "start": ("on", 850.0)},
    "plug-B": {"label": "공유기", "protected": True, "start": ("on", 12.0)},
    "plug-C": {"label": "셋톱박스", "protected": False, "start": ("on", 15.0)},
}

CONFIRM_TIMEOUT = 20.0  # 명령 후 상태 확인을 기다리는 최대 시간(초)
POLL_INTERVAL = 2.0     # 상태 재조회 간격(초)
VIRTUAL = "virtual"     # 대응표에서 플러그 없이 상태만 메모리에 두는 가상 기기를 나타내는 값
DEFAULT_API_URL = "https://api.smartthings.com/v1"
DEFAULT_MAP_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "device_map.json")

_lock = threading.Lock()
_mock = {}


class _DeviceError(Exception):
    def __init__(self, code, maybe_sent=False, rate_limited=False):
        super().__init__(code)
        self.code = code
        self.rate_limited = rate_limited  # SmartThings 호출 한도(429). 잠시 뒤 다시 시도할 수 있음
        self.maybe_sent = maybe_sent  # 응답을 못 받았을 뿐 요청은 도착했을 수 있음 (시간 초과·연결 끊김)


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


_opener = urllib.request.build_opener(_NoRedirect())


# ---------------------------------------------------------------- 공통

def _mode():
    return os.environ.get("DEVICE_MODE", "mock").strip().lower() or "mock"


def _now_iso():
    return datetime.now().astimezone().isoformat(timespec="seconds")


def _known(device_id):
    return isinstance(device_id, str) and device_id in DEVICES


def _set_result(device_id, command, ok, confirmed, switch, started, error):
    return {"ok": ok, "id": device_id, "command": command, "confirmed": confirmed,
            "switch": switch, "tookSeconds": round(time.monotonic() - started, 1), "error": error}


def _status_fail(device_id, error):
    return {"ok": False, "id": device_id, "switch": None, "power": None, "readAt": None, "error": error}


# ---------------------------------------------------------------- 가짜 모드 (A18)

def _mock_init():
    _mock.clear()
    for dev_id, d in DEVICES.items():
        _mock[dev_id] = {"switch": d["start"][0], "power": d["start"][1]}


_mock_init()


def _mock_fail_ids():
    return {s.strip() for s in os.environ.get("DEVICE_MOCK_FAIL", "").split(",") if s.strip()}


def _mock_list():
    with _lock:
        return {"ok": True, "error": None, "devices": [
            {"id": dev_id, "label": d["label"], "switch": _mock[dev_id]["switch"],
             "power": _mock[dev_id]["power"], "protected": d["protected"]}
            for dev_id, d in DEVICES.items()]}


def _mock_status(device_id):
    with _lock:
        s = copy.deepcopy(_mock[device_id])
    return {"ok": True, "id": device_id, "switch": s["switch"], "power": s["power"],
            "readAt": _now_iso(), "error": None}


def _mock_set_switch(device_id, command, started):
    with _lock:
        current = _mock[device_id]["switch"]
        if current == command:
            return _set_result(device_id, command, True, True, current, started, None)
        if device_id in _mock_fail_ids():
            return _set_result(device_id, command, True, False, current, started, "NOT_CONFIRMED")
        _mock[device_id]["switch"] = command
        _mock[device_id]["power"] = DEVICES[device_id]["start"][1] if command == "on" else 0.0
    return _set_result(device_id, command, True, True, command, started, None)


def mock_set(device_id, switch=None, power=None):
    """가짜 기기의 상태를 바꾼다. 지정한 값만 바꾸며, power 없이 off 로 바꾸면 0W 가 된다."""
    try:
        if _mode() != "mock":
            return {"ok": False, "error": "MOCK_ONLY"}
        if not _known(device_id):
            return {"ok": False, "id": device_id, "error": "UNKNOWN_DEVICE"}
        if switch is not None and switch not in ("on", "off"):
            return {"ok": False, "id": device_id, "error": "BAD_COMMAND"}
        if power is not None:
            if (isinstance(power, bool) or not isinstance(power, (int, float))
                    or not math.isfinite(power) or power < 0):
                return {"ok": False, "id": device_id, "error": "BAD_COMMAND"}
            power = float(power)
        with _lock:
            s = _mock[device_id]
            if switch is not None:
                s["switch"] = switch
                if power is None and switch == "off":
                    s["power"] = 0.0
            if power is not None:
                s["power"] = power
            return {"ok": True, "id": device_id, "switch": s["switch"], "power": s["power"], "error": None}
    except Exception:
        return {"ok": False, "id": device_id, "error": "NO_RESPONSE"}


def mock_reset():
    """가짜 기기를 시작 상태로 되돌린다."""
    try:
        if _mode() != "mock":
            return {"ok": False, "error": "MOCK_ONLY"}
        with _lock:
            _mock_init()
        return {"ok": True, "error": None}
    except Exception:
        return {"ok": False, "error": "NO_RESPONSE"}


# ---------------------------------------------------------------- 실기기 (SmartThings)

def _device_map():
    """기기 번호 -> 스마트싱스 기기 번호. 읽지 못하면 빈 대응표."""
    raw = os.environ.get("SMARTTHINGS_DEVICE_MAP", "").strip()
    pairs = {}
    if raw:
        for item in raw.split(","):
            if "=" in item:
                k, v = item.split("=", 1)
                pairs[k.strip()] = v.strip()
    else:
        path = os.environ.get("SMARTTHINGS_DEVICE_MAP_FILE", DEFAULT_MAP_FILE)
        try:
            with open(path, encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, dict):
                pairs = {str(k): str(v) for k, v in data.items() if isinstance(v, str)}
        except (OSError, ValueError):
            pairs = {}
    return {k: v for k, v in pairs.items() if k in DEVICES and v}


def _command_allowed(st_id):
    raw = os.environ.get("SMARTTHINGS_COMMAND_ALLOW", "").strip()
    if not raw:
        return True
    return st_id in {s.strip() for s in raw.split(",") if s.strip()}


def _timeout():
    try:
        return max(0.1, float(os.environ.get("SMARTTHINGS_TIMEOUT", "5")))
    except ValueError:
        return 5.0


def _request(method, url, body=None, timeout=None):
    token = os.environ.get("SMARTTHINGS_TOKEN", "").strip()
    if not token:
        raise _DeviceError("TOKEN_EXPIRED")
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={
        "Authorization": f"Bearer {token}", "Accept": "application/json",
        **({"Content-Type": "application/json"} if data is not None else {})})
    try:
        with _opener.open(req, timeout=timeout or _timeout()) as resp:
            raw = resp.read()
    except urllib.error.HTTPError as e:
        raise _DeviceError("TOKEN_EXPIRED" if e.code in (401, 403) else "NO_RESPONSE",
                           rate_limited=e.code == 429)
    except urllib.error.URLError as e:
        # 연결 자체를 못 한 경우는 요청이 도착하지 않았다. 시간 초과는 도착했을 수 있다
        raise _DeviceError("NO_RESPONSE", maybe_sent=isinstance(e.reason, TimeoutError))
    except (TimeoutError, OSError, http.client.HTTPException):
        raise _DeviceError("NO_RESPONSE", maybe_sent=True)
    except ValueError:
        raise _DeviceError("NO_RESPONSE")
    try:
        data = json.loads(raw) if raw else {}
    except ValueError:
        raise _DeviceError("NO_RESPONSE")
    if not isinstance(data, dict):
        raise _DeviceError("NO_RESPONSE")
    return data


def _obj(value):
    return value if isinstance(value, dict) else {}


def _api():
    return os.environ.get("SMARTTHINGS_API_URL", DEFAULT_API_URL).rstrip("/")


def _st_status(st_id, timeout=None):
    """(switch, power). switch 값을 읽지 못하면 NO_RESPONSE."""
    data = _request("GET", f"{_api()}/devices/{quote(st_id, safe='')}/status", timeout=timeout)
    main = _obj(_obj(data.get("components")).get("main"))
    switch = _obj(_obj(main.get("switch")).get("switch")).get("value")
    power = _obj(_obj(main.get("powerMeter")).get("power")).get("value")
    if switch not in ("on", "off"):
        raise _DeviceError("NO_RESPONSE")
    try:
        power = float(power) if power is not None and not isinstance(power, bool) else None
    except (TypeError, ValueError):
        power = None
    if power is not None and (not math.isfinite(power) or power < 0):
        power = None
    return switch, power


STATUS_TTL = 10.0    # 조회 결과를 재사용하는 시간(초). SmartThings 호출 한도(429) 방지
STATUS_STALE = 30.0  # 조회가 실패하면 이 시간 안의 마지막 값을 대신 쓴다
_status_cache = {}   # SmartThings 기기 번호 -> (읽은 시각, (switch, power))


def _st_status_cached(st_id):
    """get_status 전용. 화면이 자주 조회해도 SmartThings 에는 STATUS_TTL 마다 한 번만 묻는다."""
    now = time.monotonic()
    with _lock:
        hit = _status_cache.get(st_id)
    if hit and now - hit[0] < STATUS_TTL:
        return hit[1]
    try:
        value = _st_status(st_id)
    except _DeviceError as e:
        if e.code == "NO_RESPONSE" and hit and now - hit[0] < STATUS_STALE:
            return hit[1]
        raise
    with _lock:
        _status_cache[st_id] = (time.monotonic(), value)
    return value


def _st_list():
    items, url = [], f"{_api()}/devices"
    for _ in range(50):  # 페이지 수 상한
        data = _request("GET", url)
        items.extend(it for it in data.get("items") or [] if isinstance(it, dict))
        url = _obj(_obj(data.get("_links")).get("next")).get("href")
        # 토큰을 다른 주소로 보내지 않는다
        if not isinstance(url, str) or not url.startswith(_api() + "/"):
            break
    return items


def _has_switch(item):
    for comp in item.get("components") or []:
        if isinstance(comp, dict) and comp.get("id") == "main":
            return any(isinstance(c, dict) and c.get("id") == "switch"
                       for c in comp.get("capabilities") or [])
    return False


def _real_list():
    dmap = _device_map()
    items = {it.get("deviceId"): it for it in _st_list() if it.get("deviceId")}
    out = []
    for dev_id, d in DEVICES.items():  # 대응표 기기 (plug-A, B, C 순)
        st_id = dmap.get(dev_id)
        if st_id == VIRTUAL:
            v = _virtual_state(dev_id)
            out.append({"id": dev_id, "label": d["label"], "switch": v["switch"], "power": v["power"],
                        "protected": d["protected"]})
        elif st_id in items:
            switch, power = _st_status(st_id)
            out.append({"id": dev_id, "label": d["label"], "switch": switch, "power": power,
                        "protected": d["protected"]})
    mapped = set(dmap.values())
    for st_id, it in items.items():  # 대응표에 없는 기기 (A16 설계용)
        if st_id in mapped or not isinstance(st_id, str) or not _has_switch(it):
            continue
        try:
            switch, power = _st_status(st_id)
        except _DeviceError:
            continue  # 대응표 밖 기기 하나 때문에 목록 전체가 실패하지 않게 한다
        out.append({"id": "new-" + st_id[:8], "label": it.get("label") or it.get("name") or "",
                    "switch": switch, "power": power, "protected": False})
    return {"ok": True, "devices": out, "error": None}


_virtual = {}  # 가상 기기 상태 (프로세스 메모리)


def _virtual_state(device_id):
    with _lock:
        if device_id not in _virtual:
            switch, power = DEVICES[device_id]["start"]
            _virtual[device_id] = {"switch": switch, "power": power}
        return dict(_virtual[device_id])


def _virtual_set(device_id, command):
    with _lock:
        start = DEVICES[device_id]["start"]
        _virtual[device_id] = {"switch": command, "power": start[1] if command == "on" else 0.0}


_st_locks = {}


def _st_lock(st_id):
    with _lock:
        return _st_locks.setdefault(st_id, threading.Lock())


def _real_set_switch(device_id, command, st_id, started):
    # 같은 기기에 대한 명령은 한 번에 하나씩 (다른 명령의 결과를 확인으로 착각하지 않게)
    with _st_lock(st_id):
        return _real_set_switch_locked(device_id, command, st_id, started)


def _real_set_switch_locked(device_id, command, st_id, started):
    deadline = started + CONFIRM_TIMEOUT  # 전체 처리 시간 상한 (명세: 최대 20초)

    def budget():
        return max(0.1, min(_timeout(), deadline - time.monotonic()))

    try:
        current, _ = _st_status(st_id, timeout=budget())
    except _DeviceError as e:
        if not e.rate_limited:
            return _set_result(device_id, command, False, False, None, started, e.code)
        current = None  # 호출 한도에 걸려 현재 상태를 모른다. 명령은 같은 결과가 되므로 그대로 보낸다
    if current == command:
        return _set_result(device_id, command, True, True, current, started, None)
    body = {"commands": [{"component": "main", "capability": "switch", "command": command}]}
    send_error = None
    while True:
        try:
            _request("POST", f"{_api()}/devices/{quote(st_id, safe='')}/commands", body, timeout=budget())
            break
        except _DeviceError as e:
            if e.rate_limited and deadline - time.monotonic() > POLL_INTERVAL:
                time.sleep(POLL_INTERVAL)  # 호출 한도: 잠시 뒤 다시 보낸다
                continue
            if not e.maybe_sent:
                return _set_result(device_id, command, False, False, current, started, e.code)
            send_error = e.code  # 응답만 못 받았을 수 있으므로 상태를 확인해 본다
            break
    last = current
    while True:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            break
        time.sleep(min(POLL_INTERVAL, remaining))
        if deadline - time.monotonic() <= 0:
            break
        try:
            last, _ = _st_status(st_id, timeout=budget())
        except Exception:
            continue
        if last == command:
            return _set_result(device_id, command, True, True, last, started, None)
    if send_error:
        return _set_result(device_id, command, False, False, last, started, send_error)
    return _set_result(device_id, command, True, False, last, started, "NOT_CONFIRMED")


# ---------------------------------------------------------------- 공개 함수

def list_devices():
    """연결된 기기 전체의 목록과 현재 상태 (A01)."""
    try:
        mode = _mode()
        if mode == "mock":
            return _mock_list()
        if mode != "real":
            return {"ok": False, "devices": [], "error": "NO_RESPONSE"}
        return _real_list()
    except _DeviceError as e:
        return {"ok": False, "devices": [], "error": e.code}
    except Exception:
        return {"ok": False, "devices": [], "error": "NO_RESPONSE"}


def get_status(device_id):
    """기기 한 대의 전원 상태와 사용 전력 (A01)."""
    try:
        if not _known(device_id):
            return _status_fail(device_id, "UNKNOWN_DEVICE")
        mode = _mode()
        if mode == "mock":
            return _mock_status(device_id)
        if mode != "real":
            return _status_fail(device_id, "NO_RESPONSE")
        st_id = _device_map().get(device_id)
        if not st_id:
            return _status_fail(device_id, "UNKNOWN_DEVICE")
        if st_id == VIRTUAL:
            v = _virtual_state(device_id)
            switch, power = v["switch"], v["power"]
        else:
            switch, power = _st_status_cached(st_id)
        return {"ok": True, "id": device_id, "switch": switch, "power": power,
                "readAt": _now_iso(), "error": None}
    except _DeviceError as e:
        return _status_fail(device_id, e.code)
    except Exception:
        return _status_fail(device_id, "NO_RESPONSE")


def set_switch(device_id, command):
    """명령을 전송하고 상태가 바뀐 것을 확인한 뒤 반환 (A07, A08, A17). 최대 약 20초."""
    started = time.monotonic()
    try:
        if command not in ("on", "off"):
            return _set_result(device_id, command, False, False, None, started, "BAD_COMMAND")
        if not _known(device_id):
            return _set_result(device_id, command, False, False, None, started, "UNKNOWN_DEVICE")
        mode = _mode()
        protected = DEVICES[device_id]["protected"] and command == "off"
        if mode == "mock":
            if protected:
                with _lock:
                    current = _mock[device_id]["switch"]
                return _set_result(device_id, command, False, False, current, started, "PROTECTED")
            return _mock_set_switch(device_id, command, started)
        if mode != "real":
            return _set_result(device_id, command, False, False, None, started, "NO_RESPONSE")
        dmap = _device_map()
        st_id = dmap.get(device_id)
        # 보호 기기: 스마트싱스에 아무 요청도 보내지 않는다 (A17). 대응표 실수로 다른 기기 번호가
        # 보호 기기와 같은 실제 기기를 가리켜도 끄지 않는다
        protected_st = {v for k, v in dmap.items() if DEVICES[k]["protected"] and v != VIRTUAL}
        if protected or (command == "off" and st_id in protected_st):
            current = _virtual_state(device_id)["switch"] if st_id == VIRTUAL else None
            return _set_result(device_id, command, False, False, current, started, "PROTECTED")
        if st_id == VIRTUAL:  # 가상 기기: 메모리 상태만 바꾼다 (보호 기기의 끄기는 위에서 이미 거절)
            _virtual_set(device_id, command)
            return _set_result(device_id, command, True, True, command, started, None)
        if not st_id:
            return _set_result(device_id, command, False, False, None, started, "UNKNOWN_DEVICE")
        if not _command_allowed(st_id):
            return _set_result(device_id, command, False, False, None, started, "PROTECTED")
        try:
            return _real_set_switch(device_id, command, st_id, started)
        finally:
            with _lock:
                _status_cache.pop(st_id, None)  # 명령 뒤에는 새로 읽는다
    except Exception:
        return _set_result(device_id, command, False, False, None, started, "NO_RESPONSE")
