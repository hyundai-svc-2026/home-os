"""테스트용 가짜 SmartThings HTTP 서버 (표준 라이브러리만 사용).

devices.py 의 real 경로를 실기기 없이 검증한다. 받은 요청은 모두 self.requests 에 남는다.
"""

import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

VALID_TOKEN = "test-token"


class FakeSmartThings:
    def __init__(self):
        # st_id -> {"label", "switch", "power", "has_power"}
        self.devices = {}
        self.requests = []  # (method, path, body)
        self.rate_limit_status = 0  # 앞으로 N번의 상태 조회에 429 로 응답
        self.rate_limit_command = 0  # 앞으로 N번의 명령에 429 로 응답
        self.status_delay = 0.0   # 상태 조회 응답 지연(초)
        self.command_delay = 0.0  # 명령 응답 지연(초)
        self.list_delay = 0.0
        self.sticky = set()       # 명령을 받아도 상태가 바뀌지 않는 기기
        self.apply_after = 0.0    # 명령 후 상태가 바뀌기까지 걸리는 시간(초)
        self.fail_status = None   # 상태 조회에 돌려줄 HTTP 오류 코드
        self.page_size = 0        # 0 이면 한 페이지
        self.next_host = None     # 다음 페이지 링크의 호스트를 바꿔 넣음 (토큰 유출 시험)
        self.fail_command = None  # 명령에 돌려줄 HTTP 오류 코드
        self.broken_status = set()  # 상태에 switch 값이 없는 기기
        self.garbage_polls = 0    # 명령 뒤 상태 조회에 dict 가 아닌 JSON 을 돌려줄 횟수
        self._pending = []        # (apply_at, st_id, value)
        self._lock = threading.Lock()
        self._server = None

    # 설정
    def add(self, st_id, label, switch="on", power=10.0, has_power=True, has_switch=True):
        self.devices[st_id] = {"label": label, "switch": switch, "power": power,
                               "has_power": has_power, "has_switch": has_switch}

    def commands(self):
        return [r for r in self.requests if r[0] == "POST"]

    @property
    def url(self):
        host, port = self._server.server_address[:2]
        return f"http://{host}:{port}/v1"

    def start(self):
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def _send(self, code, obj):
                data = json.dumps(obj).encode()
                try:
                    self.send_response(code)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Content-Length", str(len(data)))
                    self.end_headers()
                    self.wfile.write(data)
                except ConnectionError:
                    pass

            def _auth_ok(self):
                return self.headers.get("Authorization") == f"Bearer {VALID_TOKEN}"

            def do_GET(self):
                fake.requests.append(("GET", self.path, None))
                if not self._auth_ok():
                    return self._send(401, {"error": {"code": "UnauthorizedError"}})
                fake._apply_pending()
                path = urlparse(self.path).path
                parts = path.strip("/").split("/")  # v1, devices, [id], [status]
                if parts == ["v1", "devices"]:
                    time.sleep(fake.list_delay)
                    return self._send(200, fake._list_page(self.path))
                if len(parts) == 4 and parts[:2] == ["v1", "devices"] and parts[3] == "status":
                    time.sleep(fake.status_delay)
                    if fake.rate_limit_status > 0:
                        fake.rate_limit_status -= 1
                        return self._send(429, {"error": {"code": "TooManyRequestError"}})
                    if fake.fail_status:
                        return self._send(fake.fail_status, {"error": {}})
                    dev = fake.devices.get(parts[2])
                    if dev is None:
                        return self._send(404, {"error": {"code": "NotFound"}})
                    if fake.garbage_polls and fake.commands():
                        fake.garbage_polls -= 1
                        return self._send(200, ["not", "a", "dict"])
                    main = {}
                    if dev["has_switch"] and parts[2] not in fake.broken_status:
                        main["switch"] = {"switch": {"value": dev["switch"]}}
                    if dev["has_power"]:
                        main["powerMeter"] = {"power": {"value": dev["power"], "unit": "W"}}
                    return self._send(200, {"components": {"main": main}})
                return self._send(404, {"error": {"code": "NotFound"}})

            def do_POST(self):
                length = int(self.headers.get("Content-Length") or 0)
                body = json.loads(self.rfile.read(length) or b"{}")
                fake.requests.append(("POST", self.path, body))
                if not self._auth_ok():
                    return self._send(401, {"error": {"code": "UnauthorizedError"}})
                time.sleep(fake.command_delay)
                if fake.rate_limit_command > 0:
                    fake.rate_limit_command -= 1
                    return self._send(429, {"error": {"code": "TooManyRequestError"}})
                if fake.fail_command:
                    return self._send(fake.fail_command, {"error": {}})
                parts = urlparse(self.path).path.strip("/").split("/")
                if len(parts) == 4 and parts[3] == "commands" and parts[2] in fake.devices:
                    for c in body.get("commands", []):
                        if c.get("capability") == "switch" and c.get("command") in ("on", "off"):
                            fake._schedule(parts[2], c["command"])
                    return self._send(200, {"results": [{"status": "ACCEPTED"}]})
                return self._send(404, {"error": {"code": "NotFound"}})

        self._server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self._server.daemon_threads = True
        threading.Thread(target=self._server.serve_forever, daemon=True).start()
        return self

    def stop(self):
        if self._server:
            self._server.shutdown()
            self._server.server_close()

    # 내부
    def _schedule(self, st_id, value):
        if st_id in self.sticky:
            return
        with self._lock:
            self._pending.append((time.monotonic() + self.apply_after, st_id, value))
        self._apply_pending()

    def _apply_pending(self):
        now = time.monotonic()
        with self._lock:
            rest = []
            for at, st_id, value in self._pending:
                if at <= now:
                    dev = self.devices[st_id]
                    dev["switch"] = value
                    if value == "off":
                        dev["power"] = 0.0
                else:
                    rest.append((at, st_id, value))
            self._pending = rest

    def _list_page(self, raw_path):
        items = []
        for st_id, d in self.devices.items():
            caps = [{"id": "switch", "version": 1}] if d["has_switch"] else [{"id": "temperatureMeasurement", "version": 1}]
            if d["has_power"]:
                caps.append({"id": "powerMeter", "version": 1})
            items.append({"deviceId": st_id, "label": d["label"], "name": "c2c-switch",
                          "components": [{"id": "main", "capabilities": caps}]})
        if not self.page_size:
            return {"items": items, "_links": {}}
        query = urlparse(raw_path).query
        page = int(query.split("page=")[1]) if "page=" in query else 0
        chunk = items[page * self.page_size:(page + 1) * self.page_size]
        links = {}
        if (page + 1) * self.page_size < len(items):
            base = (self.next_host + "/v1") if self.next_host else self.url
            links["next"] = {"href": f"{base}/devices?page={page + 1}"}
        return {"items": chunk, "_links": links}
