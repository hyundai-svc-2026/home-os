from concurrent.futures import ThreadPoolExecutor
from threading import Event
import json
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.app.agent.claude import ClaudeClient, ClaudeError
from backend.app.agent.service import ClaudeAgent, FixtureAgent
from backend.app.main import create_app
from backend.app.mock_data import load_dataset, load_notice_attachment
from backend.app.rag.service import ClaudeRag, FixtureRag
from backend.app.services.demo import DemoState


def result(payload: dict) -> dict:
    return {"stop_reason": "end_turn", "content": [{"type": "text", "text": json.dumps(payload)}]}


class ClaudeRagTests(unittest.TestCase):
    def setUp(self):
        self.provider = ClaudeClient("test-key")
        self.fixture_agent = FixtureAgent()

    def client(self, agent=None, rag=None):
        state = DemoState(agent=agent or self.fixture_agent, rag=rag or FixtureRag(), monotonic_clock=lambda: 0.0)
        return self.enterContext(TestClient(create_app(state)))

    @staticmethod
    def upload_disinfection(client):
        return client.post("/admin/notices", data={"source": "사진"}, files={
            "file": ("N-001-disinfection.png", load_notice_attachment("N-001"), "image/png")
        })

    def test_both_workflows_use_the_shared_claude_client(self):
        client = self.client(ClaudeAgent(self.provider), ClaudeRag(self.provider))
        replies = [
            result({"field": "어린이 프로그램", "topic": "아이 프로그램"}),
            result({"quotes": [{"id": "K-001", "quote": "매일 오전 6시부터 밤 10시까지"}]}),
        ]
        with patch.object(self.provider, "_request", side_effect=replies) as call:
            interest = client.post("/households/103-1203/interests", json={"text": "아이 프로그램 알려줘"})
            faq = client.post("/households/103-804/chat", json={"question": "음식물 쓰레기 언제 버려요?"})
        self.assertEqual((interest.status_code, faq.status_code), (201, 201))
        self.assertEqual(faq.json()["grounds"][0]["id"], "K-001")
        self.assertEqual(call.call_count, 2)
        self.assertTrue(all(item.args[0]["model"] == self.provider.model for item in call.call_args_list))

    def test_notice_continuation_keeps_editor_text_and_uses_structured_claude_output(self):
        client = self.client(agent=ClaudeAgent(self.provider))
        path = "/admin/notices/continuation"
        draft = {"template": "공사 점검", "title": "지하 주차장 보수 공사", "body": "내일 오전에 공사를 진행합니다."}
        suggestion = " 작업 구역 주변은 통행에 주의해 주세요."
        with patch.object(self.provider, "_request", return_value=result({"suggestion": suggestion})) as call:
            self.assertEqual(client.post(path, json={**draft, "title": "", "body": " "}).json(), {"suggestion": None})
            self.assertEqual(client.post(path, json=draft).json(), {"suggestion": suggestion})
        call.assert_called_once()
        sent = call.call_args.args[0]["messages"][0]["content"][0]["text"]
        self.assertEqual(json.loads(sent), draft)
        self.assertEqual(client.get("/admin/notices").json()["items"], [])
        with patch.object(self.provider, "_request", side_effect=ClaudeError("provider unavailable")):
            self.assertEqual(client.post(path, json=draft).status_code, 503)

    def test_pending_ai_answer_cannot_write_chat_after_reset(self):
        started, release = Event(), Event()

        class SlowRag(FixtureRag):
            def answer(self, question, evidence):
                started.set()
                if not release.wait(timeout=5):
                    raise AssertionError("Concurrent test did not release the RAG call")
                return super().answer(question, evidence)

        client = self.client(rag=SlowRag())
        path = "/households/103-804/chat"
        with ThreadPoolExecutor(max_workers=1) as worker:
            response = worker.submit(client.post, path, json={"question": "음식물 쓰레기 언제 버려요?"})
            try:
                self.assertTrue(started.wait(timeout=5))
                self.assertEqual(client.post("/demo/reset").status_code, 200)
            finally:
                release.set()
            self.assertEqual(response.result(timeout=5).status_code, 409)
        self.assertEqual(client.get(path).json()["items"], [])

    def test_agent_validates_and_retries_malformed_notice_analysis(self):
        fixture = next(item for item in load_dataset("notices")["notices"] if item["id"] == "N-001")
        good = {"original": fixture["original"], "structured": {
            key: value for key, value in fixture["structured"].items() if key != "revision"
        }}
        good["structured"]["timetable"][0]["dong"] = "103동"
        bad = {**good, "structured": {key: value for key, value in good["structured"].items() if key != "topic"}}
        client = self.client(ClaudeAgent(self.provider))
        with patch.object(self.provider, "_request", side_effect=[result(bad), result(good)]) as call:
            response = self.upload_disinfection(client)
        self.assertEqual(response.status_code, 201, response.text)
        self.assertEqual(response.json()["timetable"][0]["dong"], "103")
        self.assertEqual(call.call_count, 2)
        self.assertEqual(call.call_args.args[0]["messages"][0]["content"][1]["type"], "image")

    def test_two_invalid_outputs_do_not_create_a_draft(self):
        client = self.client(ClaudeAgent(self.provider))
        with patch.object(self.provider, "_request", return_value=result({"structured": {}})) as call:
            response = self.upload_disinfection(client)
        self.assertEqual((response.status_code, response.json()["error"]["code"]), (503, "NOTICE_PARSE_UNAVAILABLE"))
        self.assertEqual(call.call_count, 2)
        self.assertEqual(client.get("/admin/notices").json()["items"], [])

    def test_out_of_scope_and_invented_quotes_create_an_inquiry(self):
        client = self.client(rag=ClaudeRag(self.provider))
        self.assertEqual(self.upload_disinfection(client).status_code, 201)
        self.assertEqual(client.post("/admin/notices/N-001/publish", json={"revision": 1}).status_code, 200)
        for fake_quote in [
            {"id": "N-999", "quote": "14:30–16:00"},
            {"id": "N-001:schedule:1", "quote": "추가 방문은 무료입니다."},
        ]:
            with patch.object(self.provider, "_request", return_value=result({"quotes": [fake_quote]})) as call:
                response = client.post("/households/103-804/chat", json={"noticeId": "N-001", "question": "비용은 얼마예요?"})
            self.assertEqual(response.status_code, 201)
            self.assertEqual(response.json()["grounds"], [])
            self.assertIsNotNone(response.json()["inquiryId"])
            sent = call.call_args.args[0]["messages"][0]["content"][0]["text"]
            self.assertNotIn("105동", sent)
            self.assertNotIn("14:30–16:00", sent)

    def test_claude_failure_does_not_create_chat_or_inquiry(self):
        client = self.client(rag=ClaudeRag(self.provider))
        with patch.object(self.provider, "_request", side_effect=ClaudeError("provider unavailable")):
            response = client.post("/households/103-804/chat", json={"question": "음식물 쓰레기 언제 버려요?"})
        self.assertEqual((response.status_code, response.json()["error"]["code"]), (503, "RAG_UNAVAILABLE"))
        self.assertEqual(client.get("/households/103-804/chat").json()["items"], [])
        self.assertEqual(client.get("/admin/inquiries").json()["items"], [])

    def test_notice_edit_during_claude_call_does_not_block_or_publish_stale_draft(self):
        started, release = Event(), Event()

        class SlowAgent(FixtureAgent):
            def match_interest(self, notice, interest):
                started.set()
                if not release.wait(timeout=5):
                    raise AssertionError("Concurrent test did not release the matching call")
                return super().match_interest(notice, interest)

        client = self.client(agent=SlowAgent())
        uploaded = client.post("/admin/notices", data={"source": "사진"}, files={
            "file": ("N-009-science-class.png", load_notice_attachment("N-009"), "image/png")
        })
        self.assertEqual(uploaded.status_code, 201)
        with ThreadPoolExecutor(max_workers=1) as worker:
            publisher = worker.submit(client.post, "/admin/notices/N-009/publish", json={"revision": 1})
            try:
                self.assertTrue(started.wait(timeout=5))
                edit = client.patch("/admin/notices/N-009", json={"title": "변경된 과학 교실"})
                self.assertEqual(edit.status_code, 200)
            finally:
                release.set()
            self.assertEqual(publisher.result(timeout=5).status_code, 409)
        self.assertIsNone(client.get("/admin/notices/N-009").json()["activeVersion"])
