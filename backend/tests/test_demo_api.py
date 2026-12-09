import unittest

from fastapi.testclient import TestClient

from backend.app.agent.service import FixtureAgent
from backend.app.main import create_app
from backend.app.mock_data import load_dataset, load_notice_attachment
from backend.app.rag.service import FixtureRag
from backend.app.services.demo import DemoState

HOME = "103-804"
OTHER = "105-502"
RESIDENT = f"/households/{HOME}"


class DemoApiTests(unittest.TestCase):
    def setUp(self):
        self.demo = DemoState(agent=FixtureAgent(), rag=FixtureRag(), monotonic_clock=lambda: 0.0)
        self.client = self.enterContext(TestClient(create_app(self.demo)))
        self.fixtures = {item["id"]: item for item in load_dataset("notices")["notices"]}

    def clock(self, time: str) -> None:
        self.assertEqual(self.client.put("/demo/clock", json={"now": time}).json(), {"now": time})

    def register(self, notice_id: str) -> dict:
        fixture = self.fixtures[notice_id]
        if fixture["attachment"]:
            attachment = fixture["attachment"]
            response = self.client.post(
                "/admin/notices", data={"source": fixture["source"]},
                files={"file": (attachment["filename"], load_notice_attachment(notice_id), attachment["mediaType"])},
            )
        else:
            response = self.client.post("/admin/notices", data={"source": "글", "text": fixture["original"]})
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def publish(self, notice_id: str, revision: int = 1) -> dict:
        response = self.client.post(f"/admin/notices/{notice_id}/publish", json={"revision": revision})
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def switches(self) -> dict:
        items = self.client.get(f"{RESIDENT}/devices").json()["items"]
        return {item["id"]: item["switch"] for item in items}

    def vehicle(self, direction: str) -> dict:
        response = self.client.post("/vehicle-events", json={"household": HOME, "place": "G-PARK", "direction": direction})
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def select(self, proposal_id: str, action: str = "승인"):
        return self.client.post(f"{RESIDENT}/proposals/{proposal_id}/decision", json={"action": action})

    def proposal(self, proposal_id: str) -> dict:
        return self.client.get(f"{RESIDENT}/proposals/{proposal_id}").json()

    def test_briefing_and_annotated_photo_deliveries(self):
        initial = [f"N-{value:03d}" for value in range(1, 8)]
        for notice_id in initial:
            self.assertEqual(self.register(notice_id)["id"], notice_id)
        requests = [{"noticeId": notice_id, "revision": 1} for notice_id in initial]
        result = self.client.post("/admin/notices/batch-publish", json={"notices": requests})
        self.assertEqual(result.json()["breakdown"], {"immediate": 3, "briefing": 3, "board": 15})
        self.client.delete(f"/demo/households/{HOME}/notifications")
        self.clock("2026-12-09T07:30:00+09:00")
        response = self.client.get(f"{RESIDENT}/dashboard").json()
        self.assertEqual([item["noticeId"] for item in response["briefing"]["items"]], ["N-001", "N-002"])
        self.assertEqual(response["notifications"], [])
        self.assertEqual(len(response["board"]), 7)
        briefing_id = response["briefing"]["id"]
        self.assertEqual(self.client.delete(f"{RESIDENT}/notifications/{briefing_id}").status_code, 200)
        closed = self.client.get(f"{RESIDENT}/dashboard").json()["briefing"]
        self.assertTrue(closed["dismissed"])
        self.assertEqual(closed["items"], response["briefing"]["items"])

        self.clock("2026-12-09T12:30:00+09:00")
        self.assertEqual(self.register("N-009")["id"], "N-009")
        self.assertEqual(self.publish("N-009")["breakdown"], {"immediate": 1, "briefing": 1, "board": 1})
        details = self.client.get(f"{RESIDENT}/notices/N-009").json()
        self.assertEqual(details["judgment"]["score"], 0.8)
        self.assertEqual(len(details["judgment"]["steps"]), 5)
        self.assertEqual(self.client.get("/notices/N-009/original").content, load_notice_attachment("N-009"))

    def test_preview_uses_delivery_rules_without_writing_draft_or_publishing(self):
        self.register("N-009")
        path = "/admin/notices/N-009/delivery-preview"
        preview = self.client.post(path, json={"revision": 1})
        self.assertEqual(preview.status_code, 200, preview.text)
        self.assertEqual(preview.json()["breakdown"], {"immediate": 1, "briefing": 1, "board": 1})
        hypothetical = self.client.post(path, json={"revision": 1, "changes": {"actionNeeded": True}})
        self.assertEqual(hypothetical.json()["breakdown"], {"immediate": 3, "briefing": 0, "board": 0})
        self.assertEqual(self.client.post(path, json={"revision": 2}).status_code, 409)
        review = self.client.get("/admin/notices/N-009").json()
        self.assertEqual((review["deliveries"], review["actionNeeded"]), ([], False))
        self.assertEqual(self.client.get(f"{RESIDENT}/dashboard").json()["notifications"], [])
        self.assertEqual(self.publish("N-009")["breakdown"], preview.json()["breakdown"])
        self.assertEqual(self.client.post(path, json={"revision": 1}).json(), preview.json())

    def test_manual_notice_and_revision_keep_published_version_until_publish(self):
        response = self.client.post("/admin/notices", data={"source": "글", "text": "새로운 시설 안내입니다."})
        self.assertEqual(response.status_code, 201)
        notice_id = response.json()["id"]
        patched = self.client.patch(f"/admin/notices/{notice_id}", json={"title": "휴관 안내", "type": "시설 이용 중단"})
        self.assertEqual(patched.json()["revision"], 1)
        self.publish(notice_id)
        new_draft = self.client.patch(f"/admin/notices/{notice_id}", json={"title": "휴관 일정 변경"})
        self.assertEqual(new_draft.json()["revision"], 2)
        self.assertEqual(self.client.get(f"{RESIDENT}/notices/{notice_id}").json()["title"], "휴관 안내")
        self.assertEqual(self.publish(notice_id, 2), self.publish(notice_id, 2))
        updated = self.client.get(f"{RESIDENT}/notices/{notice_id}").json()
        self.assertEqual((updated["activeVersion"], updated["title"]), (2, "휴관 일정 변경"))
        dashboard = self.client.get(f"{RESIDENT}/dashboard").json()
        changes = [item for item in dashboard["notifications"] if "변경되었습니다" in item["message"]]
        self.assertEqual(len(changes), 1)

    def test_invalid_batch_does_not_publish_part_of_the_batch(self):
        self.register("N-001")
        response = self.client.post("/admin/notices/batch-publish", json={"notices": [
            {"noticeId": "N-001", "revision": 1}, {"noticeId": "N-999", "revision": 1},
        ]})
        self.assertEqual(response.status_code, 404)
        self.assertEqual(self.client.get("/admin/notices/N-001").json()["activeVersion"], None)
        self.assertEqual(self.client.get(f"{RESIDENT}/notices/N-001").status_code, 404)

    def test_feedback_replays_once_and_changes_interest(self):
        self.register("N-009")
        self.publish("N-009")
        path = f"{RESIDENT}/notices/N-009/actions"
        self.assertEqual(self.client.post(path, json={"action": "열람"}).json()["interest"]["strength"], 0.9)
        self.assertFalse(self.client.post(path, json={"action": "열람"}).json()["applied"])
        self.assertEqual(self.client.post(path, json={"action": "신청"}).json()["interest"]["strength"], 1)
        self.assertEqual(self.client.post(path, json={"action": "관심 없음"}).json()["mutedTopics"], ["어린이 프로그램"])
        self.assertEqual(self.client.get(f"{RESIDENT}/interests").json()["items"], [])

    def test_arrival_and_parcel_alerts_are_deduplicated(self):
        self.clock("2026-12-09T09:00:00+09:00")
        self.register("N-008")
        self.publish("N-008")
        self.clock("2026-12-09T14:20:00+09:00")
        created = self.client.post(f"/demo/households/{HOME}/parcels", json={"count": 1})
        parcel_id = created.json()["id"]
        self.assertEqual(created.status_code, 201)
        self.clock("2026-12-09T19:00:00+09:00")
        self.vehicle("입차")
        self.vehicle("입차")
        badge = {"place": "G-103-ENT", "household": HOME}
        self.client.post("/access-events", json=badge)
        self.client.post("/access-events", json=badge)
        events = self.client.get(f"{RESIDENT}/dashboard").json()["notifications"]
        place_events = {item["sourceId"]: item for item in events if item["kind"] == "장소"}
        self.assertCountEqual(place_events, ["N-008", parcel_id])
        self.assertEqual(place_events["N-008"]["place"], "G-PARK")
        self.assertEqual(place_events["N-008"]["placeLabel"], "주차장 입구")
        self.assertEqual(place_events[parcel_id]["place"], "G-103-ENT")

        path = f"{RESIDENT}/parcels/{parcel_id}/pickup"
        self.assertEqual(self.client.post(path).json(), self.client.post(path).json())
        self.assertEqual(self.client.post(f"/households/{OTHER}/parcels/{parcel_id}/pickup").status_code, 404)
        self.clock("2026-12-10T19:05:00+09:00")
        self.client.post("/access-events", json=badge)
        self.assertEqual(self.client.get(f"{RESIDENT}/dashboard").json()["today"]["parcels"], [])
        events = self.client.get(f"{RESIDENT}/dashboard").json()["notifications"]
        self.assertEqual(sum(item["sourceId"] == parcel_id and item["kind"] == "장소" for item in events), 1)

    def test_approval_stops_only_eligible_mock_devices_and_arrival_restores_general(self):
        self.clock("2026-12-09T08:10:00+09:00")
        proposal_id = self.vehicle("출차")["proposalId"]
        self.assertEqual(self.switches(), {"plug-A": "on", "plug-B": "on", "plug-C": "on"})
        self.assertIsNone(self.vehicle("출차")["proposalId"])
        self.assertEqual(self.client.get(f"/households/{OTHER}/proposals/{proposal_id}").status_code, 404)
        self.assertEqual(self.select(proposal_id).status_code, 202)
        self.clock("2026-12-09T08:12:00+09:00")
        self.assertEqual(self.select(proposal_id).status_code, 200)
        self.assertEqual(self.proposal(proposal_id)["state"], "처리 완료")
        self.assertEqual(self.switches(), {"plug-A": "off", "plug-B": "on", "plug-C": "off"})

        self.clock("2026-12-09T19:00:00+09:00")
        arrival = self.vehicle("입차")
        self.assertEqual(arrival["presence"]["state"], "외출 중")
        self.assertIsNone(self.vehicle("입차")["proposalId"])
        self.assertEqual([step["device"] for step in self.proposal(arrival["proposalId"])["steps"]], ["plug-C"])
        self.assertEqual(self.select(arrival["proposalId"]).status_code, 202)
        self.clock("2026-12-09T19:01:00+09:00")
        self.assertEqual(self.switches(), {"plug-A": "off", "plug-B": "on", "plug-C": "on"})

    def test_timed_out_proposal_cannot_execute(self):
        self.clock("2026-12-09T08:10:00+09:00")
        proposal_id = self.vehicle("출차")["proposalId"]
        self.clock("2026-12-09T08:40:00+09:00")
        response = self.select(proposal_id)
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["error"]["code"], "PROPOSAL_EXPIRED")
        self.assertEqual(self.switches(), {"plug-A": "on", "plug-B": "on", "plug-C": "on"})

    def test_mock_confirmation_failure_keeps_the_failed_device_on(self):
        self.demo.devices.failed_devices.add("plug-A")
        self.clock("2026-12-09T08:10:00+09:00")
        proposal_id = self.vehicle("출차")["proposalId"]
        self.assertEqual(self.select(proposal_id).status_code, 202)
        self.clock("2026-12-09T08:12:00+09:00")
        result = self.proposal(proposal_id)
        self.assertEqual((result["state"], result["result"]), ("차단 실패", "NOT_CONFIRMED"))
        self.assertEqual([entry["confirmed"] for entry in result["stepResults"]], [False, True])
        self.assertEqual(self.switches(), {"plug-A": "on", "plug-B": "on", "plug-C": "off"})

    def test_execution_rechecks_profile_after_approval(self):
        self.clock("2026-12-09T08:10:00+09:00")
        proposal_id = self.vehicle("출차")["proposalId"]
        self.assertEqual(self.select(proposal_id).status_code, 202)
        change = self.client.patch(f"{RESIDENT}/devices/plug-C", json={"action": "분류", "class": "상시 가동"})
        self.assertEqual(change.status_code, 200)
        self.clock("2026-12-09T08:12:00+09:00")
        result = self.proposal(proposal_id)
        self.assertEqual((result["state"], result["result"]), ("차단 실패", "RULE_BLOCKED"))
        self.assertEqual(self.switches(), {"plug-A": "on", "plug-B": "on", "plug-C": "on"})

    def test_outage_reschedule_changes_due_steps(self):
        household = self.demo.household(HOME)
        self.demo.devices.get_device(household, "plug-A").update(switch="off", power=0)
        self.demo.devices.get_device(household, "plug-C").update(state="묻지 않음", muteUntil="2027-01-09T08:00:00+09:00")
        self.clock("2026-12-10T09:00:00+09:00")
        self.register("N-010")
        self.publish("N-010")
        self.clock("2026-12-12T08:00:00+09:00")
        self.assertIsNone(self.vehicle("출차")["proposalId"])
        self.clock("2026-12-12T09:30:00+09:00")
        alerts = self.client.get(f"{RESIDENT}/dashboard").json()["notifications"]
        proposal_id = next(item["sourceId"] for item in alerts if item["kind"] == "제안")
        self.assertEqual(self.select(proposal_id).json()["state"], "예약됨")
        self.clock("2026-12-12T09:40:00+09:00")
        self.client.patch("/admin/notices/N-010", json={"timetable": [{
            "dong": "103", "lines": [], "start": "2026-12-12T10:30:00+09:00", "end": "2026-12-12T11:30:00+09:00",
        }]})
        self.publish("N-010", 2)
        self.assertIn("10:20", self.proposal(proposal_id)["message"])
        self.clock("2026-12-12T09:50:00+09:00")
        self.assertEqual(self.switches()["plug-C"], "on")
        self.clock("2026-12-12T10:20:00+09:00")
        self.assertEqual(self.switches()["plug-C"], "off")
        self.clock("2026-12-12T11:40:00+09:00")
        self.assertEqual(self.switches()["plug-C"], "on")
        self.assertEqual(self.proposal(proposal_id)["state"], "처리 완료")

    def test_external_power_change_prevents_absence_proposal(self):
        self.clock("2026-12-09T08:00:00+09:00")
        self.vehicle("출차")
        self.clock("2026-12-09T08:01:00+09:00")
        observation = self.client.patch(f"/demo/households/{HOME}/devices/plug-C", json={"power": 65})
        self.assertEqual(observation.status_code, 200)
        self.clock("2026-12-10T08:00:00+09:00")
        dashboard = self.client.get(f"{RESIDENT}/dashboard").json()
        self.assertEqual(dashboard["presence"]["state"], "집에 있음")
        self.assertNotIn("장기 부재", [proposal["trigger"] for proposal in self.demo.devices.proposals.values()])

    def test_mock_unclassified_high_power_proposal_and_follow_up(self):
        self.clock("2026-12-09T08:10:00+09:00")
        self.client.patch(f"/demo/households/{HOME}/devices/plug-A", json={"switch": "off"})
        self.client.patch(f"{RESIDENT}/devices/plug-C", json={"action": "분류", "class": "미분류"})
        observed = self.client.patch(f"/demo/households/{HOME}/devices/plug-C", json={"power": 600})
        self.assertEqual(observed.status_code, 200)
        proposal_id = self.vehicle("출차")["proposalId"]
        self.assertEqual(self.proposal(proposal_id)["ask"]["device"], "plug-C")
        self.assertEqual(self.select(proposal_id).status_code, 202)
        self.clock("2026-12-09T08:12:00+09:00")
        proposal = self.proposal(proposal_id)
        self.assertEqual(proposal["followUps"][0]["kind"], "매번 확인")
        self.assertEqual(self.client.post(f"{RESIDENT}/proposals/{proposal_id}/follow-ups", json={
            "device": "plug-C", "kind": "매번 확인", "accepted": True,
        }).status_code, 200)

    def test_interest_extraction_upserts_and_unmutes_the_topic(self):
        path = "/households/103-1203/interests"
        payload = {"text": "아이 프로그램 알려줘"}
        registered = self.client.post(path, json=payload)
        self.assertEqual(registered.status_code, 201)
        self.assertEqual((registered.json()["field"], registered.json()["strength"]), ("어린이 프로그램", 0.8))
        repeated = self.client.post(path, json=payload)
        self.assertEqual(repeated.status_code, 200)
        self.assertEqual(registered.json()["id"], repeated.json()["id"])
        self.assertEqual(self.client.get(path).json()["mutedTopics"], [])
        self.assertEqual(self.client.post(path, json={"text": "안녕하세요"}).status_code, 422)

    def test_unmute_allows_future_delivery_and_can_be_repeated(self):
        household = "/households/103-1203"
        path = f"{household}/muted-topics/어린이 프로그램"
        self.assertEqual(self.client.delete(path).json(), {"topic": "어린이 프로그램", "applied": True, "mutedTopics": []})
        self.assertFalse(self.client.delete(path).json()["applied"])
        interests = self.client.get(f"{household}/interests").json()["items"]
        self.assertEqual([(item["field"], item["source"], item["strength"]) for item in interests], [
            ("어린이 프로그램", "계속 받기", 0.6),
        ])
        self.register("N-009")
        self.publish("N-009")
        notice_path = f"{household}/notices/N-009"
        self.assertEqual(self.client.get(notice_path).json()["judgment"]["delivery"], "즉시")
        for _ in range(2):
            self.assertTrue(self.client.post(f"{notice_path}/actions", json={"action": "관심 없음"}).json()["applied"])
            self.assertTrue(self.client.delete(path).json()["applied"])

    def test_individual_notification_dismissal_is_household_scoped(self):
        for _ in range(2):
            self.client.post(f"/demo/households/{HOME}/parcels", json={"count": 1})
        dashboard = f"{RESIDENT}/dashboard"
        before = self.client.get(dashboard).json()
        alert_id = before["notifications"][0]["id"]
        path = f"{RESIDENT}/notifications/{alert_id}"
        self.assertEqual(self.client.delete(f"/households/{OTHER}/notifications/{alert_id}").status_code, 404)
        for _ in range(2):
            self.assertEqual(self.client.delete(path).json(), {"id": alert_id, "dismissed": True})
        after = self.client.get(dashboard).json()
        self.assertEqual([item["id"] for item in after["notifications"]], [before["notifications"][1]["id"]])
        self.assertEqual(after["today"]["parcels"], before["today"]["parcels"])

    def test_ai_answer_count_uses_grounded_chats_and_inquiries_keep_creation_time(self):
        path = f"{RESIDENT}/chat"
        ai_inquiries = "/admin/inquiries/ai-answered"
        self.assertEqual(self.client.get(ai_inquiries).json(), {"count": 0, "items": []})
        self.clock("2026-12-09T07:32:00+09:00")
        faq = self.client.post(path, json={"question": "음식물 쓰레기 언제 버려요?"}).json()
        unknown = {"question": "B2 주차장 조명이 꺼져 있습니다"}
        first = self.client.post(path, json=unknown).json()
        self.clock("2026-12-09T07:40:00+09:00")
        self.assertEqual(self.client.post(path, json=unknown).json()["inquiryId"], first["inquiryId"])
        pending = self.client.get("/admin/inquiries").json()["items"][0]
        self.assertEqual(pending["createdAt"], "2026-12-09T07:32:00+09:00")
        answered = self.client.put(f'/admin/inquiries/{pending["id"]}/answer', json={"answer": "확인하겠습니다."}).json()
        self.assertEqual(answered["createdAt"], pending["createdAt"])
        payload = self.client.get(ai_inquiries).json()
        self.assertEqual(payload["count"], 1)
        self.assertEqual(payload["items"][0]["id"], faq["id"])
        self.assertEqual(payload["items"][0]["createdAt"], faq["createdAt"])

    def test_fixture_notice_and_faq_answers_keep_separate_contexts(self):
        self.register("N-001")
        self.publish("N-001")
        path = f"{RESIDENT}/chat"
        answer = self.client.post(path, json={"noticeId": "N-001", "question": "그 시간에 집에 없어요"})
        self.assertEqual(answer.status_code, 201)
        self.assertIn("12월 11일", answer.json()["answer"])
        self.assertEqual(answer.json()["grounds"][0]["id"], "N-001")

        faq = self.client.post(path, json={"question": "음식물 쓰레기 언제 버려요?"}).json()
        self.assertEqual((faq["grounds"][0]["id"], faq["grounds"][0]["answeredOn"]), ("K-001", "2026-11-03"))
        foreign = self.client.post(path, json={"noticeId": "N-001", "question": "105동 시간에 받아도 되나요?"}).json()
        self.assertEqual(foreign["grounds"], [])
        self.assertIsNotNone(foreign["inquiryId"])
        wrong_context = self.client.post(path, json={"noticeId": "N-001", "question": "음식물 쓰레기 언제 버려요?"}).json()
        self.assertEqual(wrong_context["grounds"], [])
        self.assertEqual(len(self.client.get(path, params={"noticeId": "N-001"}).json()["items"]), 3)
        self.assertEqual(self.client.get(f"/households/{OTHER}/chat").json()["items"], [])

    def test_fixture_similar_inquiries_merge_and_admin_reply_becomes_a_ground(self):
        primary = {"question": "B2 주차장 조명이 꺼져 있습니다"}
        alternate = {"question": "지하 2층 주차장 불이 안 켜져요"}
        first = self.client.post(f"{RESIDENT}/chat", json=primary).json()
        repeated = self.client.post(f"{RESIDENT}/chat", json=primary).json()
        other = self.client.post(f"/households/{OTHER}/chat", json=alternate).json()
        inquiry_id = first["inquiryId"]
        self.assertEqual([repeated["inquiryId"], other["inquiryId"]], [inquiry_id, inquiry_id])
        pending = self.client.get("/admin/inquiries").json()["items"]
        self.assertEqual(len(pending), 1)
        self.assertEqual(pending[0]["count"], 2)
        self.assertEqual(self.client.put(f"/admin/inquiries/{inquiry_id}/answer", json={
            "answer": "관리실에서 확인 후 교체하겠습니다."
        }).status_code, 200)
        resolved = self.client.post(f"/households/{OTHER}/chat", json=alternate).json()
        self.assertEqual(resolved["grounds"][0]["id"], inquiry_id)
        self.assertEqual(resolved["answer"], "관리실에서 확인 후 교체하겠습니다.")

    def test_answer_notifies_each_distinct_household_once(self):
        inquiry = load_dataset("rag")["inquiryCases"][0]["adminAnswer"]["expected"]
        self.demo.inquiries[inquiry["id"]] = {**inquiry, "state": "답변 대기", "answer": None, "answeredAt": None}
        path = f'/admin/inquiries/{inquiry["id"]}/answer'
        answer = {"answer": inquiry["answer"]}
        result = self.client.put(path, json=answer)
        self.assertEqual(result.json()["state"], "답변 완료")
        self.assertEqual(self.client.put(path, json=answer).json(), result.json())
        self.assertEqual(self.client.put(path, json={"answer": "다른 답변"}).status_code, 409)
        for household in (HOME, OTHER):
            notifications = self.client.get(f"/households/{household}/dashboard").json()["notifications"]
            self.assertEqual([item["sourceId"] for item in notifications], [inquiry["id"]])

    def test_validation_returns_documented_error_envelope(self):
        path = f"/demo/households/{HOME}/parcels"
        invalid_count = self.client.post(path, json={"count": 0})
        self.assertEqual(invalid_count.json()["error"]["fields"][0]["path"], "count")
        malformed = self.client.post(path, content=b"{", headers={"content-type": "application/json"})
        self.assertEqual((malformed.status_code, malformed.json()["error"]["code"]), (400, "BAD_REQUEST"))
        fake_image = self.client.post("/admin/notices", data={"source": "사진"}, files={"file": ("fake.png", b"text", "image/png")})
        self.assertEqual(fake_image.status_code, 415)
