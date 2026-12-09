"""real 경로 시험. 가짜 SmartThings HTTP 서버를 띄워 검증한다. 실행: cd backend && python3 -m unittest -v"""

import json
import os
import sys
import tempfile
import time
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)

import devices  # noqa: E402
from fake_smartthings import VALID_TOKEN, FakeSmartThings  # noqa: E402

ST_A = "aaaaaaaa-1111-2222-3333-444444444444"
ST_B = "bbbbbbbb-1111-2222-3333-444444444444"
ST_C = "cccccccc-1111-2222-3333-444444444444"
ST_X = "deadbeef-9999-2222-3333-444444444444"  # 대응표에 없는 기기
ST_T = "77777777-0000-2222-3333-444444444444"  # 스위치가 없는 기기(온도계)


class RealBase(unittest.TestCase):
    def setUp(self):
        self.st = FakeSmartThings()
        self.st.add(ST_A, "히터 플러그", "on", 850.0)
        self.st.add(ST_B, "공유기 플러그", "on", 12.0)
        self.st.add(ST_C, "셋톱 플러그", "on", 15.0)
        self.st.add(ST_X, "거실 콘센트 3", "off", 0.0)
        self.st.add(ST_T, "온도계", has_switch=False, has_power=False)
        self.st.start()
        self.env = mock.patch.dict(os.environ, {
            "DEVICE_MODE": "real",
            "SMARTTHINGS_TOKEN": VALID_TOKEN,
            "SMARTTHINGS_API_URL": self.st.url,
            "SMARTTHINGS_DEVICE_MAP": f"plug-A={ST_A},plug-B={ST_B},plug-C={ST_C}",
            "SMARTTHINGS_TIMEOUT": "2",
        })
        self.env.start()
        os.environ.pop("SMARTTHINGS_DEVICE_MAP_FILE", None)
        self.timing = mock.patch.multiple(devices, CONFIRM_TIMEOUT=3.0, POLL_INTERVAL=0.2,
                                          STATUS_TTL=0.0, STATUS_STALE=0.0)  # 기본은 캐시 끔
        self.timing.start()
        devices._status_cache.clear()

    def tearDown(self):
        self.timing.stop()
        self.env.stop()
        self.st.stop()


class TestVirtualDevices(RealBase):
    """실물 플러그는 plug-A 하나, plug-B·plug-C 는 가상(목업) 기기."""

    def setUp(self):
        super().setUp()
        devices._virtual.clear()
        os.environ["SMARTTHINGS_DEVICE_MAP"] = f"plug-A={ST_A},plug-B=virtual,plug-C=virtual"

    def by_id(self):
        return {d["id"]: d for d in devices.list_devices()["devices"] if d["id"].startswith("plug-")}

    def test_list_mixes_real_and_virtual(self):
        r = devices.list_devices()
        self.assertTrue(r["ok"], r)
        self.assertEqual([d["id"] for d in r["devices"]][:3], ["plug-A", "plug-B", "plug-C"])
        by = self.by_id()
        self.assertEqual(by["plug-A"]["power"], 850.0)
        self.assertEqual(by["plug-B"], {"id": "plug-B", "label": "공유기", "switch": "on",
                                        "power": 12.0, "protected": True})
        self.assertEqual(by["plug-C"], {"id": "plug-C", "label": "셋톱박스", "switch": "on",
                                        "power": 15.0, "protected": False})

    def test_virtual_off_and_on_keep_state_without_commands(self):
        r = devices.set_switch("plug-C", "off")
        self.assertEqual((r["ok"], r["confirmed"], r["switch"], r["error"]), (True, True, "off", None))
        self.assertEqual((devices.get_status("plug-C")["switch"], devices.get_status("plug-C")["power"]), ("off", 0.0))
        self.assertEqual(self.by_id()["plug-C"]["switch"], "off")
        r = devices.set_switch("plug-C", "on")
        self.assertEqual((r["confirmed"], r["switch"]), (True, "on"))
        self.assertEqual(devices.get_status("plug-C")["power"], 15.0)
        self.assertEqual(self.st.commands(), [])

    def test_virtual_does_not_touch_real_device(self):
        devices.set_switch("plug-C", "off")
        self.assertEqual(devices.get_status("plug-A")["switch"], "on")
        r = devices.set_switch("plug-A", "off")
        self.assertEqual((r["confirmed"], r["error"]), (True, None))
        self.assertEqual(devices.get_status("plug-C")["switch"], "off")
        self.assertEqual(len(self.st.commands()), 1)

    def test_protected_virtual_off_is_refused(self):
        r = devices.set_switch("plug-B", "off")
        self.assertEqual((r["ok"], r["confirmed"], r["switch"], r["error"]), (False, False, "on", "PROTECTED"))
        self.assertEqual(devices.get_status("plug-B")["switch"], "on")
        self.assertEqual(self.st.commands(), [])

    def test_protected_virtual_on_succeeds(self):
        r = devices.set_switch("plug-B", "on")
        self.assertEqual((r["ok"], r["confirmed"], r["switch"], r["error"]), (True, True, "on", None))

    def test_all_virtual_needs_no_smartthings_for_status(self):
        os.environ["SMARTTHINGS_DEVICE_MAP"] = "plug-A=virtual,plug-B=virtual,plug-C=virtual"
        os.environ.pop("SMARTTHINGS_TOKEN")
        self.assertEqual(devices.get_status("plug-A")["switch"], "on")
        self.assertEqual(devices.set_switch("plug-A", "off")["confirmed"], True)


class TestRealList(RealBase):
    def test_list(self):
        r = devices.list_devices()
        self.assertTrue(r["ok"], r)
        self.assertIsNone(r["error"])
        by_id = {d["id"]: d for d in r["devices"]}
        self.assertEqual(by_id["plug-A"], {"id": "plug-A", "label": "전기히터", "switch": "on",
                                           "power": 850.0, "protected": False})
        self.assertTrue(by_id["plug-B"]["protected"])
        self.assertEqual(by_id["plug-C"]["label"], "셋톱박스")
        # 대응표에 없는 기기는 new- + 앞 8자리 (A16 설계용)
        self.assertEqual(by_id["new-deadbeef"], {"id": "new-deadbeef", "label": "거실 콘센트 3",
                                                 "switch": "off", "power": 0.0, "protected": False})
        # 스위치가 없는 기기는 목록에 넣지 않음
        self.assertEqual(set(by_id), {"plug-A", "plug-B", "plug-C", "new-deadbeef"})
        self.assertEqual([d["id"] for d in r["devices"]][:3], ["plug-A", "plug-B", "plug-C"])
        self.assertEqual(self.st.commands(), [])

    def test_list_pagination(self):
        self.st.page_size = 2
        r = devices.list_devices()
        self.assertEqual(len(r["devices"]), 4)

    def test_list_token_expired(self):
        os.environ["SMARTTHINGS_TOKEN"] = "wrong"
        self.assertEqual(devices.list_devices(), {"ok": False, "devices": [], "error": "TOKEN_EXPIRED"})

    def test_list_missing_token(self):
        os.environ.pop("SMARTTHINGS_TOKEN")
        self.assertEqual(devices.list_devices()["error"], "TOKEN_EXPIRED")
        self.assertEqual(self.st.requests, [])

    def test_list_timeout(self):
        os.environ["SMARTTHINGS_TIMEOUT"] = "0.3"
        self.st.list_delay = 1.0
        self.assertEqual(devices.list_devices(), {"ok": False, "devices": [], "error": "NO_RESPONSE"})

    def test_list_server_down(self):
        os.environ["SMARTTHINGS_API_URL"] = "http://127.0.0.1:9/v1"
        self.assertEqual(devices.list_devices()["error"], "NO_RESPONSE")

    def test_list_status_failure(self):
        self.st.fail_status = 500
        self.assertEqual(devices.list_devices()["error"], "NO_RESPONSE")

    def test_mapped_device_missing_from_account(self):
        del self.st.devices[ST_C]
        r = devices.list_devices()
        self.assertTrue(r["ok"])
        self.assertNotIn("plug-C", [d["id"] for d in r["devices"]])

    def test_same_st_device_for_two_ids(self):
        """실기기 시험용 대응: plug-A, plug-B 를 같은 기기에 연결."""
        os.environ["SMARTTHINGS_DEVICE_MAP"] = f"plug-A={ST_A},plug-B={ST_A}"
        ids = [d["id"] for d in devices.list_devices()["devices"]]
        self.assertIn("plug-A", ids)
        self.assertIn("plug-B", ids)
        self.assertNotIn("plug-C", ids)

    def test_new_device_failure_does_not_break_list(self):
        self.st.devices[ST_X]["has_switch"] = True
        self.st.broken_status.add(ST_X)  # 목록에는 switch 가 있지만 상태에 값이 없음
        r = devices.list_devices()
        self.assertTrue(r["ok"], r)
        self.assertNotIn("new-deadbeef", [d["id"] for d in r["devices"]])

    def test_pagination_not_followed_to_other_host(self):
        self.st.page_size = 2
        self.st.next_host = "http://127.0.0.2:9"
        r = devices.list_devices()
        self.assertTrue(r["ok"])
        self.assertEqual(len(r["devices"]), 2)


class TestRealStatus(RealBase):
    def test_status(self):
        r = devices.get_status("plug-A")
        self.assertEqual((r["ok"], r["id"], r["switch"], r["power"], r["error"]),
                         (True, "plug-A", "on", 850.0, None))
        self.assertIsNotNone(r["readAt"])

    def test_power_null_when_unsupported(self):
        self.st.devices[ST_C]["has_power"] = False
        self.assertIsNone(devices.get_status("plug-C")["power"])

    def test_errors(self):
        self.assertEqual(devices.get_status("plug-Z")["error"], "UNKNOWN_DEVICE")
        self.assertEqual(devices.get_status("new-deadbeef")["error"], "UNKNOWN_DEVICE")
        os.environ["SMARTTHINGS_DEVICE_MAP"] = f"plug-A={ST_A}"
        self.assertEqual(devices.get_status("plug-C")["error"], "UNKNOWN_DEVICE")
        os.environ["SMARTTHINGS_TOKEN"] = "wrong"
        r = devices.get_status("plug-A")
        self.assertEqual((r["ok"], r["id"], r["error"]), (False, "plug-A", "TOKEN_EXPIRED"))

    def test_timeout(self):
        os.environ["SMARTTHINGS_TIMEOUT"] = "0.3"
        self.st.status_delay = 1.0
        t = time.monotonic()
        self.assertEqual(devices.get_status("plug-A")["error"], "NO_RESPONSE")
        self.assertLess(time.monotonic() - t, 1.0)

    def test_404_device(self):
        del self.st.devices[ST_A]
        self.assertEqual(devices.get_status("plug-A")["error"], "NO_RESPONSE")

    def test_map_file(self):
        os.environ.pop("SMARTTHINGS_DEVICE_MAP")
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
            json.dump({"plug-A": ST_A}, f)
        try:
            os.environ["SMARTTHINGS_DEVICE_MAP_FILE"] = f.name
            self.assertEqual(devices.get_status("plug-A")["switch"], "on")
            self.assertEqual(devices.get_status("plug-B")["error"], "UNKNOWN_DEVICE")
        finally:
            os.unlink(f.name)

    def test_broken_map_file(self):
        os.environ.pop("SMARTTHINGS_DEVICE_MAP")
        os.environ["SMARTTHINGS_DEVICE_MAP_FILE"] = "/nonexistent/map.json"
        r = devices.get_status("plug-A")
        self.assertFalse(r["ok"])
        self.assertEqual(r["error"], "UNKNOWN_DEVICE")


class TestStatusCache(RealBase):
    """화면이 자주 조회해도 SmartThings 호출 한도(429)에 걸리지 않게 한다."""

    def setUp(self):
        super().setUp()
        self.cache = mock.patch.multiple(devices, STATUS_TTL=5.0, STATUS_STALE=30.0)
        self.cache.start()

    def tearDown(self):
        self.cache.stop()
        super().tearDown()

    def gets(self):
        return [r for r in self.st.requests if r[0] == "GET" and r[1].endswith("/status")]

    def test_repeated_reads_hit_smartthings_once(self):
        for _ in range(5):
            self.assertEqual(devices.get_status("plug-A")["switch"], "on")
        self.assertEqual(len(self.gets()), 1)

    def test_command_invalidates_cache(self):
        self.assertEqual(devices.get_status("plug-A")["switch"], "on")
        self.assertTrue(devices.set_switch("plug-A", "off")["confirmed"])
        self.assertEqual(devices.get_status("plug-A")["switch"], "off")

    def test_failure_falls_back_to_last_value(self):
        self.assertEqual(devices.get_status("plug-A")["switch"], "on")
        devices._status_cache[ST_A] = (time.monotonic() - 10, devices._status_cache[ST_A][1])  # 만료
        del self.st.devices[ST_A]  # 이후 조회 실패
        r = devices.get_status("plug-A")
        self.assertEqual((r["ok"], r["switch"]), (True, "on"))

    def test_token_error_is_not_hidden(self):
        self.assertTrue(devices.get_status("plug-A")["ok"])
        devices._status_cache[ST_A] = (time.monotonic() - 10, devices._status_cache[ST_A][1])
        os.environ["SMARTTHINGS_TOKEN"] = "wrong"
        self.assertEqual(devices.get_status("plug-A")["error"], "TOKEN_EXPIRED")


class TestRateLimit(RealBase):
    """SmartThings 호출 한도(429)에 걸려도 끄기 명령은 전달된다."""

    def test_off_when_status_read_is_rate_limited(self):
        self.st.rate_limit_status = 1  # 명령 전 상태 조회가 429
        r = devices.set_switch("plug-A", "off")
        self.assertEqual((r["ok"], r["confirmed"], r["error"]), (True, True, None))
        self.assertEqual(len(self.st.commands()), 1)

    def test_off_when_command_is_rate_limited_once(self):
        self.st.rate_limit_command = 1
        r = devices.set_switch("plug-A", "off")
        self.assertEqual((r["ok"], r["confirmed"], r["error"]), (True, True, None))
        self.assertEqual(len(self.st.commands()), 2)

    def test_gives_up_when_always_rate_limited(self):
        self.st.rate_limit_command = 1000
        r = devices.set_switch("plug-A", "off")
        self.assertFalse(r["ok"])
        self.assertEqual(r["error"], "NO_RESPONSE")


class TestRealSetSwitch(RealBase):
    def test_off_confirmed(self):
        self.st.apply_after = 0.5
        r = devices.set_switch("plug-A", "off")
        self.assertEqual((r["ok"], r["confirmed"], r["switch"], r["error"]), (True, True, "off", None))
        self.assertGreaterEqual(r["tookSeconds"], 0.4)
        cmds = self.st.commands()
        self.assertEqual(len(cmds), 1)
        self.assertEqual(cmds[0][1], f"/v1/devices/{ST_A}/commands")
        self.assertEqual(cmds[0][2], {"commands": [{"component": "main", "capability": "switch",
                                                    "command": "off"}]})

    def test_on_confirmed(self):
        self.st.devices[ST_C]["switch"] = "off"
        r = devices.set_switch("plug-C", "on")
        self.assertTrue(r["ok"] and r["confirmed"])
        self.assertEqual(self.st.devices[ST_C]["switch"], "on")

    def test_same_state_sends_nothing(self):
        r = devices.set_switch("plug-A", "on")
        self.assertEqual((r["ok"], r["confirmed"], r["switch"], r["error"]), (True, True, "on", None))
        self.assertEqual(self.st.commands(), [])

    def test_protected_sends_nothing(self):
        r = devices.set_switch("plug-B", "off")
        self.assertEqual((r["ok"], r["confirmed"], r["error"]), (False, False, "PROTECTED"))
        self.assertEqual(self.st.commands(), [])
        self.assertEqual(self.st.devices[ST_B]["switch"], "on")

    def test_protected_even_if_token_bad(self):
        os.environ["SMARTTHINGS_TOKEN"] = "wrong"
        r = devices.set_switch("plug-B", "off")
        self.assertEqual(r["error"], "PROTECTED")
        self.assertIsNone(r["switch"])
        self.assertEqual(self.st.commands(), [])

    def test_protected_on_allowed(self):
        self.st.devices[ST_B]["switch"] = "off"
        r = devices.set_switch("plug-B", "on")
        self.assertTrue(r["confirmed"])

    def test_not_confirmed(self):
        self.st.sticky.add(ST_A)
        t = time.monotonic()
        r = devices.set_switch("plug-A", "off")
        took = time.monotonic() - t
        self.assertEqual((r["ok"], r["confirmed"], r["switch"], r["error"]),
                         (True, False, "on", "NOT_CONFIRMED"))
        self.assertGreaterEqual(took, 3.0)
        self.assertLess(took, 4.5)
        self.assertEqual(len(self.st.commands()), 1)

    def test_token_expired(self):
        os.environ["SMARTTHINGS_TOKEN"] = "wrong"
        r = devices.set_switch("plug-A", "off")
        self.assertEqual((r["ok"], r["confirmed"], r["switch"], r["error"]),
                         (False, False, None, "TOKEN_EXPIRED"))

    def test_command_timeout_but_applied(self):
        """명령 응답이 시간 초과여도 기기가 실제로 바뀌었으면 확인 성공."""
        os.environ["SMARTTHINGS_TIMEOUT"] = "0.3"
        self.st.command_delay = 1.0
        r = devices.set_switch("plug-A", "off")
        self.assertEqual((r["ok"], r["confirmed"], r["switch"], r["error"]), (True, True, "off", None))

    def test_command_timeout_not_applied(self):
        os.environ["SMARTTHINGS_TIMEOUT"] = "0.3"
        self.st.command_delay = 1.0
        self.st.sticky.add(ST_A)
        r = devices.set_switch("plug-A", "off")
        self.assertEqual((r["ok"], r["confirmed"], r["switch"], r["error"]), (False, False, "on", "NO_RESPONSE"))

    def test_command_http_error_no_poll(self):
        self.st.fail_command = 500
        r = devices.set_switch("plug-A", "off")
        self.assertEqual((r["ok"], r["error"]), (False, "NO_RESPONSE"))
        self.assertLess(r["tookSeconds"], 1.0)

    def test_garbage_during_poll_keeps_polling(self):
        self.st.apply_after = 1.0
        self.st.garbage_polls = 2  # 명령 뒤 상태 조회 2번은 dict 가 아닌 JSON
        r = devices.set_switch("plug-A", "off")
        self.assertEqual((r["ok"], r["confirmed"], r["error"]), (True, True, None))

    def test_total_time_bounded(self):
        """명령 전 조회와 명령이 느려도 전체 시간은 CONFIRM_TIMEOUT 근처로 제한."""
        os.environ["SMARTTHINGS_TIMEOUT"] = "1"
        self.st.status_delay = 0.9
        self.st.command_delay = 0.9
        self.st.sticky.add(ST_A)
        t = time.monotonic()
        r = devices.set_switch("plug-A", "off")
        self.assertEqual(r["error"], "NOT_CONFIRMED")
        self.assertLess(time.monotonic() - t, devices.CONFIRM_TIMEOUT + 1.2)

    def test_mapping_mistake_cannot_turn_off_protected(self):
        """대응표 실수로 plug-A 가 공유기 실물을 가리켜도 끄지 않는다 (A17)."""
        os.environ["SMARTTHINGS_DEVICE_MAP"] = f"plug-A={ST_B},plug-B={ST_B}"
        r = devices.set_switch("plug-A", "off")
        self.assertEqual((r["ok"], r["error"]), (False, "PROTECTED"))
        self.assertEqual(self.st.commands(), [])
        self.assertEqual(self.st.devices[ST_B]["switch"], "on")

    def test_unmapped_protected_off(self):
        os.environ["SMARTTHINGS_DEVICE_MAP"] = f"plug-A={ST_A}"
        self.assertEqual(devices.set_switch("plug-B", "off")["error"], "PROTECTED")
        self.assertEqual(devices.set_switch("plug-B", "on")["error"], "UNKNOWN_DEVICE")

    def test_status_timeout_before_command(self):
        os.environ["SMARTTHINGS_TIMEOUT"] = "0.3"
        self.st.status_delay = 1.0
        r = devices.set_switch("plug-A", "off")
        self.assertEqual((r["ok"], r["error"], r["switch"]), (False, "NO_RESPONSE", None))
        self.assertEqual(self.st.commands(), [])

    def test_errors(self):
        self.assertEqual(devices.set_switch("plug-A", "toggle")["error"], "BAD_COMMAND")
        self.assertEqual(devices.set_switch("plug-Z", "off")["error"], "UNKNOWN_DEVICE")
        self.assertEqual(devices.set_switch("new-deadbeef", "off")["error"], "UNKNOWN_DEVICE")
        self.assertEqual(self.st.commands(), [])
        self.assertEqual(self.st.devices[ST_X]["switch"], "off")

    def test_command_allowlist(self):
        """SMARTTHINGS_COMMAND_ALLOW 가 있으면 그 기기에만 명령을 보낸다 (실기기 시험 안전장치)."""
        os.environ["SMARTTHINGS_COMMAND_ALLOW"] = ST_C
        r = devices.set_switch("plug-A", "off")
        self.assertEqual((r["ok"], r["confirmed"], r["error"]), (False, False, "PROTECTED"))
        self.assertEqual(self.st.commands(), [])
        self.assertEqual(self.st.devices[ST_A]["switch"], "on")
        self.assertTrue(devices.set_switch("plug-C", "off")["confirmed"])
        self.assertEqual(len(self.st.commands()), 1)

    def test_mock_fail_ignored_in_real(self):
        os.environ["DEVICE_MOCK_FAIL"] = "plug-A"
        self.assertTrue(devices.set_switch("plug-A", "off")["confirmed"])

    def test_mock_state_untouched(self):
        devices.set_switch("plug-A", "off")
        os.environ["DEVICE_MODE"] = "mock"
        self.assertEqual(devices.get_status("plug-A")["switch"], "on")


class TestRealDefaultTiming(RealBase):
    """명세 그대로의 시간(2초 간격, 20초)으로 상태 미변경을 확인한다. 약 20초 걸린다."""

    def test_defaults_match_spec(self):
        self.timing.stop()
        self.assertEqual((devices.CONFIRM_TIMEOUT, devices.POLL_INTERVAL), (20.0, 2.0))
        self.timing.start()

    def test_not_confirmed_20s(self):
        self.timing.stop()
        self.timing = mock.patch.multiple(devices, CONFIRM_TIMEOUT=20.0, POLL_INTERVAL=2.0)  # 명세 값
        self.timing.start()
        self.st.sticky.add(ST_A)
        t = time.monotonic()
        r = devices.set_switch("plug-A", "off")
        took = time.monotonic() - t
        self.assertEqual(r["error"], "NOT_CONFIRMED")
        self.assertGreaterEqual(took, 20.0)
        self.assertLess(took, 23.0)
        self.assertGreaterEqual(r["tookSeconds"], 20.0)
        polls = [q for q in self.st.requests if q[0] == "GET" and q[1].endswith("/status")]
        # 명령 전 1회 + 2초 간격 약 10회
        self.assertGreaterEqual(len(polls), 9)
        self.assertLessEqual(len(polls), 12)

    def test_confirm_after_4s(self):
        self.timing.stop()
        self.timing = mock.patch.multiple(devices, CONFIRM_TIMEOUT=20.0, POLL_INTERVAL=2.0)
        self.timing.start()
        self.st.apply_after = 3.0
        r = devices.set_switch("plug-A", "off")
        self.assertTrue(r["confirmed"])
        self.assertGreaterEqual(r["tookSeconds"], 3.0)
        self.assertLess(r["tookSeconds"], 6.5)


if __name__ == "__main__":
    unittest.main()
