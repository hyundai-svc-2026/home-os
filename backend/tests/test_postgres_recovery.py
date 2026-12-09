import os
import time
import unittest
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient
import psycopg
from psycopg import sql
from psycopg.conninfo import make_conninfo

from backend.app.agent.service import FixtureAgent
from backend.app.main import create_app
from backend.app.mock_data import load_dataset, load_notice_attachment
from backend.app.persistence.store import PostgresStore
from backend.app.rag.service import FixtureRag
from backend.app.services import hardware
from backend.app.services.common import as_kst
from backend.app.services.demo import DemoState
from fake_smartthings import FakeSmartThings, VALID_TOKEN

DSN = os.getenv("HOME_OS_TEST_DSN")
HOUSEHOLD = "103-804"
RESIDENT = f"/households/{HOUSEHOLD}"
DEPART = {"household": HOUSEHOLD, "place": "G-PARK", "direction": "출차"}
ARRIVE = {**DEPART, "direction": "입차"}


@unittest.skipUnless(DSN, "HOME_OS_TEST_DSN must point to a test PostgreSQL database")
class PostgresRecoveryTests(unittest.TestCase):
    def setUp(self):
        self.schema = "test_home_" + uuid4().hex
        self.admin = self.enterContext(psycopg.connect(DSN, autocommit=True))
        self.admin.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(self.schema)))
        self.addCleanup(self.admin.execute, sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(self.schema)))
        self.dsn = make_conninfo(DSN, options=f"-c search_path={self.schema}")
        self.enterContext(patch.dict(os.environ, {"DEVICE_MODE": "mock", "DEVICE_MOCK_FAIL": ""}))

    @staticmethod
    def demo():
        return DemoState(agent=FixtureAgent(), rag=FixtureRag(), monotonic_clock=lambda: 0.0)

    def session(self, state=None):
        return TestClient(create_app(self.demo() if state is None else state, PostgresStore(self.dsn)))

    def clock(self, client, at):
        response = client.put("/demo/clock", json={"now": at})
        self.assertEqual(response.status_code, 200, response.text)

    def upload(self, client, notice_id):
        notice = next(item for item in load_dataset("notices")["notices"] if item["id"] == notice_id)
        if notice["attachment"]:
            media = notice["attachment"]
            result = client.post("/admin/notices", data={"source": notice["source"]}, files={
                "file": (media["filename"], load_notice_attachment(notice_id), media["mediaType"]),
            })
        else:
            result = client.post("/admin/notices", data={"source": "글", "text": notice["original"]})
        self.assertEqual(result.status_code, 201, result.text)
        delivery = client.post(f"/admin/notices/{notice_id}/publish", json={"revision": 1})
        self.assertEqual(delivery.status_code, 200, delivery.text)

    def approval(self, client, proposal_id):
        return client.post(f"{RESIDENT}/proposals/{proposal_id}/decision", json={"action": "승인"})

    def switches(self, client):
        response = client.get(f"{RESIDENT}/devices")
        self.assertEqual(response.status_code, 200, response.text)
        return {item["id"]: item["switch"] for item in response.json()["items"]}

    def test_notices_attachments_inquiries_parcels_and_receipts_survive_restart(self):
        with self.session() as client:
            self.upload(client, "N-001")
            self.clock(client, "2026-12-09T08:10:00+09:00")
            chat = client.post(f"{RESIDENT}/chat", json={"noticeId": "N-001", "question": "소독 비용은 얼마예요?"}).json()
            inquiry_id = chat["inquiryId"]
            self.assertEqual(client.put(f"/admin/inquiries/{inquiry_id}/answer", json={"answer": "비용은 없습니다."}).status_code, 200)
            parcel = client.post(f"/demo/households/{HOUSEHOLD}/parcels", json={"count": 1}).json()
            event = client.post("/vehicle-events", json=DEPART, headers={"Idempotency-Key": "trip-1"}).json()
            proposal_id = event["proposalId"]
            self.assertEqual(self.approval(client, proposal_id).status_code, 202)

        with self.session() as client:
            self.assertEqual(client.get("/notices/N-001/original").content, load_notice_attachment("N-001"))
            self.assertEqual(client.get("/admin/inquiries").json()["items"][0]["answer"], "비용은 없습니다.")
            self.assertEqual(client.get(f"{RESIDENT}/chat").json()["items"][0]["id"], chat["id"])
            self.assertEqual(client.get(f"{RESIDENT}/dashboard").json()["today"]["parcels"][0]["id"], parcel["id"])
            self.assertEqual(client.post("/vehicle-events", json=DEPART, headers={"Idempotency-Key": "trip-1"}).json(), event)
            self.assertEqual(client.post("/vehicle-events", json=ARRIVE, headers={"Idempotency-Key": "trip-1"}).status_code, 409)
            self.clock(client, "2026-12-09T08:12:00+09:00")
            self.assertEqual(self.switches(client), {"plug-A": "off", "plug-B": "on", "plug-C": "off"})
            result = client.get(f"{RESIDENT}/proposals/{proposal_id}").json()
            self.assertEqual(result["state"], "처리 완료")
            self.assertEqual(len(result["stepResults"]), 2)

    def test_reserved_off_and_restore_resume_in_separate_server_lifetimes(self):
        state = self.demo()
        configured = state.household(HOUSEHOLD)
        state.devices.get_device(configured, "plug-A").update(switch="off", power=0.0)
        state.devices.get_device(configured, "plug-C").update(state="묻지 않음", muteUntil="2027-01-09T08:00:00+09:00")
        with self.session(state) as client:
            self.clock(client, "2026-12-10T09:00:00+09:00")
            self.upload(client, "N-010")
            self.clock(client, "2026-12-12T08:00:00+09:00")
            self.assertIsNone(client.post("/vehicle-events", json=DEPART).json()["proposalId"])
            self.clock(client, "2026-12-12T09:30:00+09:00")
            alerts = client.get(f"{RESIDENT}/dashboard").json()["notifications"]
            proposal_id = next(item["sourceId"] for item in alerts if item["kind"] == "제안")
            self.assertEqual(self.approval(client, proposal_id).json()["state"], "예약됨")

        with self.session() as client:
            self.clock(client, "2026-12-12T09:50:00+09:00")
            self.assertEqual(self.switches(client)["plug-C"], "off")
            self.assertEqual(client.get(f"{RESIDENT}/proposals/{proposal_id}").json()["state"], "예약됨")

        with self.session() as client:
            self.clock(client, "2026-12-12T11:10:00+09:00")
            self.assertEqual(self.switches(client)["plug-C"], "on")
            proposal = client.get(f"{RESIDENT}/proposals/{proposal_id}").json()
            self.assertEqual(proposal["state"], "처리 완료")
            self.assertEqual([step["command"] for step in proposal["stepResults"]], ["off", "on"])
            self.clock(client, "2026-12-12T09:49:00+09:00")
            self.clock(client, "2026-12-12T11:10:00+09:00")
            self.assertEqual(client.get(f"{RESIDENT}/proposals/{proposal_id}").json(), proposal)

    def test_feedback_state_and_demo_reset_survive_restarts(self):
        dashboard = f"{RESIDENT}/dashboard"
        interests = "/households/103-1203/interests"
        key = {"Idempotency-Key": "test-reset-trip"}
        with self.session() as client:
            self.upload(client, "N-001")
            self.clock(client, "2026-12-09T08:10:00+09:00")
            self.assertEqual(client.post(f"{RESIDENT}/chat", json={"question": "음식물 쓰레기 언제 버려요?"}).status_code, 201)
            self.assertEqual(client.post(f"{RESIDENT}/chat", json={"question": "소독 비용은 얼마예요?", "noticeId": "N-001"}).status_code, 201)
            self.assertEqual(client.delete("/households/103-1203/muted-topics/어린이 프로그램").status_code, 200)
            initial = client.get(dashboard).json()
            notification_id = initial["notifications"][0]["id"]
            self.assertEqual(client.delete(f"{RESIDENT}/notifications/{notification_id}").status_code, 200)
            self.assertEqual(client.delete(f'{RESIDENT}/notifications/{initial["briefing"]["id"]}').status_code, 200)
            client.post("/vehicle-events", json=DEPART, headers=key)

        with self.session() as client:
            restored = client.get(dashboard).json()
            self.assertNotIn(notification_id, [item["id"] for item in restored["notifications"]])
            self.assertTrue(restored["briefing"]["dismissed"])
            self.assertEqual(client.get(interests).json()["mutedTopics"], [])
            self.assertEqual(client.get("/admin/inquiries/ai-answered").json()["count"], 1)
            self.assertEqual(client.get("/admin/inquiries").json()["items"][0]["createdAt"], "2026-12-09T08:10:00+09:00")
            reset = client.post("/demo/reset")
            self.assertEqual(reset.json(), {"reset": True, "now": "2026-12-08T20:00:00+09:00"})

        with self.session() as client:
            reset_dashboard = client.get(dashboard).json()
            self.assertEqual(reset_dashboard["notifications"], [])
            self.assertEqual(reset_dashboard["board"], [])
            self.assertEqual(reset_dashboard["briefing"]["items"], [])
            self.assertFalse(reset_dashboard["briefing"]["dismissed"])
            self.assertEqual(client.get(f"{RESIDENT}/chat").json()["items"], [])
            self.assertEqual(client.get("/admin/inquiries").json()["items"], [])
            self.assertEqual(client.get(interests).json()["mutedTopics"], ["어린이 프로그램"])
            self.assertEqual(client.post("/vehicle-events", json=ARRIVE, headers=key).status_code, 200)

    def test_failed_commit_reports_failure_and_discards_uncommitted_changes(self):
        state = self.demo()
        store = PostgresStore(self.dsn)
        save = store.save

        def fail_after_mutation(current):
            if current.household(HOUSEHOLD)["parcels"]:
                raise psycopg.OperationalError("simulated write failure")
            save(current)

        with TestClient(create_app(state, store)) as client:
            with patch.object(store, "save", side_effect=fail_after_mutation):
                result = client.post(f"/demo/households/{HOUSEHOLD}/parcels", json={"count": 1})
            self.assertEqual((result.status_code, result.json()["error"]["code"]), (503, "DATABASE_UNAVAILABLE"))
            self.assertEqual(client.get(f"{RESIDENT}/dashboard").json()["today"]["parcels"], [])
            self.assertEqual(client.post(f"/demo/households/{HOUSEHOLD}/parcels", json={"count": 1}).json()["id"], "PC-001")

    def real_gateway(self):
        simulated = FakeSmartThings().start()
        self.addCleanup(simulated.stop)
        for device_id, power in [("test-a", 850), ("test-b", 12), ("test-c", 15)]:
            simulated.add(device_id, device_id, power=power)
        self.enterContext(patch.dict(os.environ, {
            "DEVICE_MODE": "real", "SMARTTHINGS_TOKEN": VALID_TOKEN,
            "SMARTTHINGS_API_URL": simulated.url, "SMARTTHINGS_TIMEOUT": "1",
            "SMARTTHINGS_DEVICE_MAP": "plug-A=test-a,plug-B=test-b,plug-C=test-c",
        }))
        self.enterContext(patch.object(hardware.devices, "POLL_INTERVAL", 0.01))
        return simulated

    def wait_done(self, client, proposal_id):
        end = time.monotonic() + 5
        while time.monotonic() < end:
            result = client.get(f"{RESIDENT}/proposals/{proposal_id}").json()
            if result["state"] in {"처리 완료", "차단 실패", "실행 안 함"}:
                return result
            time.sleep(0.05)
        self.fail("Hardware worker did not complete the proposal")

    def test_real_gateway_confirms_approved_actions_and_preserves_protected_devices(self):
        simulated = self.real_gateway()
        with self.session() as client:
            self.clock(client, "2026-12-09T08:10:00+09:00")
            proposal_id = client.post("/vehicle-events", json=DEPART).json()["proposalId"]
            self.assertEqual(simulated.commands(), [])
            self.assertEqual(self.approval(client, proposal_id).status_code, 202)
            self.clock(client, "2026-12-09T08:12:00+09:00")
            self.assertEqual(self.wait_done(client, proposal_id)["state"], "처리 완료")
            self.assertEqual(self.switches(client), {"plug-A": "off", "plug-B": "on", "plug-C": "off"})
            self.clock(client, "2026-12-09T19:00:00+09:00")
            arrival = client.post("/vehicle-events", json=ARRIVE).json()["proposalId"]
            self.assertEqual(self.approval(client, arrival).status_code, 202)
            self.clock(client, "2026-12-09T19:01:00+09:00")
            self.assertEqual(self.wait_done(client, arrival)["state"], "처리 완료")
            self.assertEqual(self.switches(client), {"plug-A": "off", "plug-B": "on", "plug-C": "on"})
            self.assertEqual(
                [(path.split("/")[3], body["commands"][0]["command"]) for _, path, body in simulated.commands()],
                [("test-a", "off"), ("test-c", "off"), ("test-c", "on")],
            )

    def test_command_already_sent_is_confirmed_on_restart_without_sending_it_again(self):
        simulated = self.real_gateway()
        state = self.demo()
        store = PostgresStore(self.dsn)
        store.open(state)
        try:
            state.set_clock(as_kst("2026-12-09T08:10:00+09:00"))
            proposal = state.devices.depart(state.household(HOUSEHOLD), "출차", state.now())
            state.devices.decide(proposal, "승인", state.now())
            state.set_clock(as_kst("2026-12-09T08:12:00+09:00"))
            work = hardware.claim(state.devices, state.now())
            store.save(state)
            result = hardware.execute(work)
            self.assertTrue(result["confirmed"])
            self.assertEqual(len(simulated.commands()), 1)
        finally:
            store.close()

        with self.session() as client:
            result = self.wait_done(client, proposal["id"])
            self.assertEqual(result["state"], "처리 완료")
            self.assertEqual(len(simulated.commands()), 2)
            self.assertEqual(sum("/test-a/commands" in step[1] for step in simulated.commands()), 1)

    def test_approval_does_not_apply_to_a_different_device_mapping(self):
        simulated = self.real_gateway()
        simulated.add("test-new", "replacement", power=15)
        with self.session() as client:
            self.clock(client, "2026-12-09T08:10:00+09:00")
            proposal_id = client.post("/vehicle-events", json=DEPART).json()["proposalId"]
            self.assertEqual(self.approval(client, proposal_id).status_code, 202)
            with patch.dict(os.environ, {"SMARTTHINGS_DEVICE_MAP": "plug-A=test-a,plug-B=test-b,plug-C=test-new"}):
                self.clock(client, "2026-12-09T08:12:00+09:00")
                result = self.wait_done(client, proposal_id)
            self.assertEqual((result["state"], result["result"]), ("실행 안 함", "DEVICE_MAPPING_CHANGED"))
            self.assertEqual(simulated.commands(), [])

    def test_real_path_restores_only_the_confirmed_outage_device_after_restart(self):
        simulated = self.real_gateway()
        simulated.devices["test-a"].update(switch="off", power=0.0)
        state = self.demo()
        device = state.devices.get_device(state.household(HOUSEHOLD), "plug-C")
        device.update(state="묻지 않음", muteUntil="2027-01-09T08:00:00+09:00")

        with self.session(state) as client:
            self.clock(client, "2026-12-10T09:00:00+09:00")
            self.upload(client, "N-010")
            self.clock(client, "2026-12-12T09:29:30+09:00")
            self.assertIsNone(client.post("/vehicle-events", json=DEPART).json()["proposalId"])
            self.clock(client, "2026-12-12T09:30:00+09:00")
            alerts = client.get(f"{RESIDENT}/dashboard").json()["notifications"]
            proposal_id = next(item["sourceId"] for item in alerts if item["kind"] == "제안")
            self.assertEqual(self.approval(client, proposal_id).json()["state"], "예약됨")
            self.clock(client, "2026-12-12T09:50:00+09:00")
            deadline = time.monotonic() + 5
            while time.monotonic() < deadline:
                if client.get(f"{RESIDENT}/proposals/{proposal_id}").json()["stepResults"]:
                    break
                time.sleep(0.05)
            self.assertEqual(self.switches(client)["plug-C"], "off")
            self.assertEqual(len(simulated.commands()), 1)

        with self.session() as client:
            self.clock(client, "2026-12-12T11:10:00+09:00")
            self.assertEqual(self.wait_done(client, proposal_id)["state"], "처리 완료")
            self.assertEqual(self.switches(client)["plug-C"], "on")
            self.assertEqual(
                [(path.split("/")[3], body["commands"][0]["command"]) for _, path, body in simulated.commands()],
                [("test-c", "off"), ("test-c", "on")],
            )
