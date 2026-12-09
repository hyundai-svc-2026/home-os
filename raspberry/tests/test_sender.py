"""라즈베리 파이 송신 코드 시험 (T07·T08 입력 송신). 가짜 수신 서버로 검증한다.
실행: cd raspberry && python3 -m unittest -v
"""

import io
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
PI_DIR = os.path.dirname(HERE)
sys.path.insert(0, PI_DIR)

import sender  # noqa: E402


class FakeReceiver:
    """서버 수신부 대역. statuses 의 응답 코드를 차례로 돌려주고, 다 쓰면 200."""

    def __init__(self, statuses=()):
        self.statuses = list(statuses)
        self.received = []  # (path, headers, body)
        self.delay = 0.0
        fake = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def do_POST(self):
                n = int(self.headers.get("Content-Length") or 0)
                raw = self.rfile.read(n)
                fake.received.append((self.path, dict(self.headers), raw))
                time.sleep(fake.delay)
                code = fake.statuses.pop(0) if fake.statuses else 200
                try:
                    self.send_response(code)
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                except (BrokenPipeError, ConnectionResetError):
                    pass

        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.srv.daemon_threads = True
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.url = "http://127.0.0.1:%d" % self.srv.server_address[1]

    def bodies(self):
        return [(p, json.loads(b.decode("utf-8"))) for p, _, b in self.received]

    def stop(self):
        self.srv.shutdown()
        self.srv.server_close()


EXPECTED = {
    "cardkey": ("/access-events", {"place": "G-103-ENT", "household": "103-804"}),
    "enter": ("/vehicle-events", {"place": "G-PARK", "household": "103-804", "direction": "입차"}),
    "exit": ("/vehicle-events", {"place": "G-PARK", "household": "103-804", "direction": "출차"}),
}


class Base(unittest.TestCase):
    def setUp(self):
        self.rx = FakeReceiver()
        self.cfg = sender.load_config(None)
        self.cfg["server_url"] = self.rx.url
        self.cfg["timeout"] = 1.0
        self.cfg["retry_delay"] = 0.0

    def tearDown(self):
        self.rx.stop()


class TestSpec(Base):
    def test_three_buttons_match_spec(self):
        for kind, (path, body) in EXPECTED.items():
            r = sender.send_event(kind, self.cfg)
            self.assertTrue(r["ok"], r)
            self.assertEqual(r["attempts"], 1)
        self.assertEqual(self.rx.bodies(), list(EXPECTED.values()))
        for _, headers, _ in self.rx.received:
            self.assertEqual(headers["Content-Type"], "application/json")
            self.assertNotIn("Authorization", headers)

    def test_no_time_in_body(self):
        sender.send_event("exit", self.cfg)
        self.assertEqual(set(self.rx.bodies()[0][1]), {"place", "household", "direction"})

    def test_trailing_slash_in_url(self):
        self.cfg["server_url"] = self.rx.url + "/"
        sender.send_event("cardkey", self.cfg)
        self.assertEqual(self.rx.received[0][0], "/access-events")

    def test_unknown_kind(self):
        r = sender.send_event("elevator", self.cfg)
        self.assertFalse(r["ok"])
        self.assertEqual(self.rx.received, [])


class TestRetry(Base):
    def test_retry_once_on_non_2xx(self):
        self.rx.statuses = [500]
        r = sender.send_event("exit", self.cfg)
        self.assertTrue(r["ok"])
        self.assertEqual((r["attempts"], r["status"]), (2, 200))
        self.assertEqual(len(self.rx.received), 2)
        self.assertEqual(self.rx.bodies()[0], self.rx.bodies()[1])
        first = {key.lower(): value for key, value in self.rx.received[0][1].items()}
        second = {key.lower(): value for key, value in self.rx.received[1][1].items()}
        self.assertTrue(first["idempotency-key"])
        self.assertEqual(first["idempotency-key"], second["idempotency-key"])

    def test_only_one_retry(self):
        self.rx.statuses = [503, 404, 500]
        r = sender.send_event("cardkey", self.cfg)
        self.assertFalse(r["ok"])
        self.assertEqual((r["attempts"], r["status"]), (2, 404))
        self.assertEqual(len(self.rx.received), 2)

    def test_2xx_variants_not_retried(self):
        self.rx.statuses = [202]
        r = sender.send_event("enter", self.cfg)
        self.assertTrue(r["ok"])
        self.assertEqual(len(self.rx.received), 1)

    def test_server_down_retried_once(self):
        self.cfg["server_url"] = "http://127.0.0.1:9"
        r = sender.send_event("exit", self.cfg)
        self.assertFalse(r["ok"])
        self.assertEqual(r["attempts"], 2)
        self.assertIsNone(r["status"])

    def test_garbage_response_retried(self):
        import socket
        srv = socket.socket()
        srv.bind(("127.0.0.1", 0))
        srv.listen(5)
        hits = []

        def serve():
            for _ in range(2):
                c, _ = srv.accept()
                c.recv(65536)
                hits.append(1)
                c.sendall(b"garbage\r\n\r\n")
                c.close()
        threading.Thread(target=serve, daemon=True).start()
        self.cfg["server_url"] = "http://127.0.0.1:%d" % srv.getsockname()[1]
        r = sender.send_event("exit", self.cfg)
        srv.close()
        self.assertFalse(r["ok"])
        self.assertEqual(r["attempts"], 2)
        self.assertEqual(len(hits), 2)

    def test_bad_url_no_crash(self):
        self.cfg["server_url"] = "http://[::1"
        r = sender.send_event("exit", self.cfg)
        self.assertEqual((r["ok"], r["attempts"]), (False, 2))

    def test_timeout_retried(self):
        self.cfg["timeout"] = 0.3
        self.rx.delay = 0.6
        r = sender.send_event("exit", self.cfg)
        self.assertFalse(r["ok"])
        self.assertEqual(r["attempts"], 2)


class TestConfig(unittest.TestCase):
    def test_example_config_loads(self):
        cfg = sender.load_config(os.path.join(PI_DIR, "config.example.json"))
        self.assertTrue(cfg["server_url"].startswith("http://"))
        self.assertEqual(cfg["household"], "103-804")
        self.assertEqual(set(cfg["pins"]), {"cardkey", "enter", "exit"})

    def test_missing_file_uses_defaults(self):
        cfg = sender.load_config("/nonexistent/config.json")
        self.assertEqual(cfg["household"], "103-804")

    def test_file_overrides(self):
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
            json.dump({"server_url": "http://10.0.0.5:8000", "pins": {"exit": 5}}, f)
        try:
            cfg = sender.load_config(f.name)
            self.assertEqual(cfg["server_url"], "http://10.0.0.5:8000")
            self.assertEqual(cfg["pins"]["exit"], 5)
            self.assertIn("cardkey", cfg["pins"])  # 나머지는 기본값
        finally:
            os.unlink(f.name)


class TestKeyboard(Base):
    def test_keys(self):
        out = io.StringIO()
        sender.run_keyboard(self.cfg, io.StringIO("1\n2\n3\nx\nc\ni\no\nq\n3\n"), out)
        kinds = ["cardkey", "enter", "exit", "cardkey", "enter", "exit"]
        self.assertEqual(self.rx.bodies(), [EXPECTED[k] for k in kinds])
        self.assertIn("알 수 없는 입력", out.getvalue())

    def test_cli_keyboard(self):
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
            json.dump({"server_url": self.rx.url}, f)
        try:
            p = subprocess.run([sys.executable, "-X", "utf8", os.path.join(PI_DIR, "sender.py"), "--keyboard",
                                "--config", f.name], input="3\nq\n", capture_output=True,
                               encoding="utf-8", timeout=30)
        finally:
            os.unlink(f.name)
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertEqual(self.rx.bodies(), [EXPECTED["exit"]])


try:
    from gpiozero import Device
    from gpiozero.pins.mock import MockFactory
except ImportError:  # 개발 PC
    MockFactory = None


@unittest.skipIf(MockFactory is None, "gpiozero 없음")
class TestFakePins(Base):
    """gpiozero 가짜 핀으로 버튼 누름을 재현한다. 실물 버튼은 사람이 눌러 확인해야 한다."""

    def setUp(self):
        super().setUp()
        self.old_factory = Device.pin_factory
        Device.pin_factory = MockFactory()
        self.cfg["bounce_time"] = None

    def tearDown(self):
        self.buttons.close()
        Device.pin_factory.reset()
        Device.pin_factory = self.old_factory
        super().tearDown()

    def _press(self, pin_no):
        pin = Device.pin_factory.pin(pin_no)
        pin.drive_low()   # 풀업 입력: 누르면 LOW
        time.sleep(0.05)
        pin.drive_high()

    def _wait(self, n):
        for _ in range(100):
            if len(self.rx.received) >= n:
                return
            time.sleep(0.05)

    def test_each_pin_sends_its_event(self):
        self.buttons = sender.setup_buttons(self.cfg)
        for n, kind in enumerate(("cardkey", "enter", "exit"), start=1):
            self._press(self.cfg["pins"][kind])
            self._wait(n)
        self.assertEqual(self.rx.bodies(), [EXPECTED[k] for k in ("cardkey", "enter", "exit")])

    def test_one_press_one_request(self):
        self.buttons = sender.setup_buttons(self.cfg)
        self._press(self.cfg["pins"]["exit"])
        self._wait(1)
        time.sleep(0.3)
        self.assertEqual(len(self.rx.received), 1)


if __name__ == "__main__":
    unittest.main()
