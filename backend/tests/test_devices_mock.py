"""가짜 기기 모드(A18)와 공통 규칙(A01, A07, A08, A17) 시험. 실행: cd backend && python3 -m unittest -v"""

import os
import subprocess
import sys
import time
import unittest
from unittest import mock

BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND)

import devices  # noqa: E402

SET_KEYS = {"ok", "id", "command", "confirmed", "switch", "tookSeconds", "error"}
STATUS_KEYS = {"ok", "id", "switch", "power", "readAt", "error"}


class MockBase(unittest.TestCase):
    def setUp(self):
        self.env = mock.patch.dict(os.environ, {"DEVICE_MODE": "mock"})
        self.env.start()
        os.environ.pop("DEVICE_MOCK_FAIL", None)
        devices.mock_reset()

    def tearDown(self):
        devices.mock_reset()
        self.env.stop()


class TestListDevices(MockBase):
    def test_three_plugs_start_state(self):
        r = devices.list_devices()
        self.assertEqual(r, {
            "ok": True,
            "devices": [
                {"id": "plug-A", "label": "전기히터", "switch": "on", "power": 850.0, "protected": False},
                {"id": "plug-B", "label": "공유기", "switch": "on", "power": 12.0, "protected": True},
                {"id": "plug-C", "label": "셋톱박스", "switch": "on", "power": 15.0, "protected": False},
            ],
            "error": None,
        })

    def test_default_mode_is_mock(self):
        os.environ.pop("DEVICE_MODE")
        self.assertEqual(len(devices.list_devices()["devices"]), 3)

    def test_returned_data_is_a_copy(self):
        devices.list_devices()["devices"][0]["switch"] = "off"
        self.assertEqual(devices.get_status("plug-A")["switch"], "on")


class TestGetStatus(MockBase):
    def test_ok(self):
        r = devices.get_status("plug-A")
        self.assertEqual(set(r), STATUS_KEYS)
        self.assertEqual((r["ok"], r["id"], r["switch"], r["power"], r["error"]),
                         (True, "plug-A", "on", 850.0, None))
        self.assertRegex(r["readAt"], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$")

    def test_unknown_device(self):
        for bad in ("plug-Z", "", None, 3, "PLUG-A"):
            r = devices.get_status(bad)
            self.assertFalse(r["ok"])
            self.assertEqual(r["error"], "UNKNOWN_DEVICE")
            self.assertEqual(set(r), STATUS_KEYS)


class TestSetSwitch(MockBase):
    def test_off_confirmed(self):
        r = devices.set_switch("plug-A", "off")
        self.assertEqual(set(r), SET_KEYS)
        self.assertEqual((r["ok"], r["confirmed"], r["switch"], r["error"], r["command"]),
                         (True, True, "off", None, "off"))
        self.assertLess(r["tookSeconds"], 1.0)
        self.assertEqual(devices.get_status("plug-A")["power"], 0.0)

    def test_on_restores_start_power(self):
        devices.set_switch("plug-C", "off")
        r = devices.set_switch("plug-C", "on")
        self.assertTrue(r["ok"] and r["confirmed"])
        s = devices.get_status("plug-C")
        self.assertEqual((s["switch"], s["power"]), ("on", 15.0))

    def test_same_state_is_success(self):
        r = devices.set_switch("plug-A", "on")
        self.assertEqual((r["ok"], r["confirmed"], r["switch"], r["error"]), (True, True, "on", None))

    def test_protected_off(self):
        r = devices.set_switch("plug-B", "off")
        self.assertEqual(r, {"ok": False, "id": "plug-B", "command": "off", "confirmed": False,
                             "switch": "on", "tookSeconds": 0.0, "error": "PROTECTED"})
        self.assertEqual(devices.get_status("plug-B")["switch"], "on")

    def test_protected_on_allowed(self):
        devices.mock_set("plug-B", "off")
        r = devices.set_switch("plug-B", "on")
        self.assertTrue(r["ok"] and r["confirmed"])

    def test_bad_command(self):
        for bad in ("OFF", "toggle", "", None, 1):
            r = devices.set_switch("plug-A", bad)
            self.assertEqual((r["ok"], r["error"], r["confirmed"]), (False, "BAD_COMMAND", False))
            self.assertEqual(set(r), SET_KEYS)
        self.assertEqual(devices.get_status("plug-A")["switch"], "on")

    def test_unknown_device(self):
        r = devices.set_switch("plug-Z", "off")
        self.assertEqual((r["ok"], r["error"]), (False, "UNKNOWN_DEVICE"))
        self.assertEqual(set(r), SET_KEYS)

    def test_mock_fail_not_confirmed(self):
        os.environ["DEVICE_MOCK_FAIL"] = "plug-A"
        r = devices.set_switch("plug-A", "off")
        self.assertEqual((r["ok"], r["confirmed"], r["switch"], r["error"]),
                         (True, False, "on", "NOT_CONFIRMED"))
        self.assertEqual(devices.get_status("plug-A")["switch"], "on")
        # 다른 기기는 정상
        self.assertTrue(devices.set_switch("plug-C", "off")["confirmed"])

    def test_mock_fail_multiple(self):
        os.environ["DEVICE_MOCK_FAIL"] = "plug-A, plug-C"
        self.assertEqual(devices.set_switch("plug-C", "off")["error"], "NOT_CONFIRMED")

    def test_scene2_offs(self):
        """장면 2: A, C 끄기, B 는 보호."""
        for dev in ("plug-A", "plug-C"):
            self.assertTrue(devices.set_switch(dev, "off")["confirmed"])
        self.assertEqual(devices.set_switch("plug-B", "off")["error"], "PROTECTED")
        states = {d["id"]: d["switch"] for d in devices.list_devices()["devices"]}
        self.assertEqual(states, {"plug-A": "off", "plug-B": "on", "plug-C": "off"})


class TestMockSet(MockBase):
    def test_set_switch_and_power(self):
        r = devices.mock_set("plug-A", "on", 1200.0)
        self.assertTrue(r["ok"])
        self.assertIsNone(r["error"])
        s = devices.get_status("plug-A")
        self.assertEqual((s["switch"], s["power"]), ("on", 1200.0))

    def test_power_only(self):
        devices.mock_set("plug-C", power=600)
        s = devices.get_status("plug-C")
        self.assertEqual((s["switch"], s["power"]), ("on", 600.0))

    def test_off_without_power_sets_zero(self):
        devices.mock_set("plug-A", "off")
        s = devices.get_status("plug-A")
        self.assertEqual((s["switch"], s["power"]), ("off", 0.0))
        self.assertTrue(devices.set_switch("plug-A", "off")["confirmed"])

    def test_errors(self):
        self.assertEqual(devices.mock_set("plug-Z", "on")["error"], "UNKNOWN_DEVICE")
        self.assertEqual(devices.mock_set("plug-A", "toggle")["error"], "BAD_COMMAND")
        self.assertEqual(devices.mock_set("plug-A", power=-1)["error"], "BAD_COMMAND")
        self.assertEqual(devices.mock_set("plug-A", power="x")["error"], "BAD_COMMAND")
        self.assertEqual(devices.mock_set("plug-A", power=float("nan"))["error"], "BAD_COMMAND")
        self.assertEqual(devices.mock_set("plug-A", power=float("inf"))["error"], "BAD_COMMAND")

    def test_reset(self):
        devices.mock_set("plug-A", "off")
        devices.mock_set("plug-C", "on", 1500)
        r = devices.mock_reset()
        self.assertEqual((r["ok"], r["error"]), (True, None))
        self.assertEqual(devices.get_status("plug-A")["power"], 850.0)
        self.assertEqual(devices.get_status("plug-C")["power"], 15.0)

    def test_mock_only_in_real(self):
        os.environ["DEVICE_MODE"] = "real"
        self.assertEqual(devices.mock_set("plug-A", "off"), {"ok": False, "error": "MOCK_ONLY"})
        self.assertEqual(devices.mock_reset(), {"ok": False, "error": "MOCK_ONLY"})


class TestNoExceptions(MockBase):
    def test_bad_mode(self):
        os.environ["DEVICE_MODE"] = "weird"
        r = devices.list_devices()
        self.assertFalse(r["ok"])
        self.assertIn(r["error"], devices.ERROR_CODES)

    def test_threaded_calls(self):
        import threading
        results = []
        ts = [threading.Thread(target=lambda: results.append(devices.set_switch("plug-A", "off")))
              for _ in range(10)]
        for t in ts:
            t.start()
        for t in ts:
            t.join()
        self.assertTrue(all(r["ok"] and r["confirmed"] for r in results))


class TestAcceptance1(unittest.TestCase):
    """인수 기준 1: python -c "from devices import *; print(list_devices())" 가 세 기기를 반환."""

    def test_cli(self):
        env = {k: v for k, v in os.environ.items() if k not in ("DEVICE_MODE", "DEVICE_MOCK_FAIL")}
        out = subprocess.run([sys.executable, "-X", "utf8", "-c", "from devices import *; print(list_devices())"],
                             cwd=BACKEND, env=env, capture_output=True, encoding="utf-8", timeout=30)
        self.assertEqual(out.returncode, 0, out.stderr)
        for dev in ("plug-A", "plug-B", "plug-C"):
            self.assertIn(dev, out.stdout)
        self.assertIn("'ok': True", out.stdout)


if __name__ == "__main__":
    unittest.main()
