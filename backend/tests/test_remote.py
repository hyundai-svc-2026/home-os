"""시험용 웹 화면의 끄기 안전 조건."""

import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import devices  # noqa: E402
import remote_test  # noqa: E402


class TestSafeOff(unittest.TestCase):
    def setUp(self):
        self.env = mock.patch.dict(os.environ, {"DEVICE_MODE": "mock"})
        self.env.start()
        devices.mock_reset()

    def tearDown(self):
        self.env.stop()

    def test_off_is_not_sent_when_shutdown_fails(self):
        with mock.patch.object(remote_test, "shut_down", return_value=False):
            r = remote_test.switch("plug-A", "off", safe_host="pc")
        self.assertFalse(r["confirmed"])
        self.assertEqual(devices.get_status("plug-A")["switch"], "on")

    def test_off_after_shutdown(self):
        with mock.patch.object(remote_test, "shut_down", return_value=True) as down:
            r = remote_test.switch("plug-A", "off", safe_host="pc")
        down.assert_called_once_with("pc")
        self.assertTrue(r["confirmed"])

    def test_shut_down_needs_the_command_and_a_lost_connection(self):
        nosleep = lambda s: None
        self.assertFalse(remote_test.shut_down("pc", ssh=lambda h, c: False, sleep=nosleep))
        self.assertFalse(remote_test.shut_down("pc", ssh=lambda h, c: True, sleep=nosleep))
        self.assertTrue(remote_test.shut_down("pc", ssh=lambda h, c: c != "true", sleep=nosleep))


if __name__ == "__main__":
    unittest.main()
