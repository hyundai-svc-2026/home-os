from dataclasses import dataclass
from datetime import date
from typing import Protocol

from .schemas import NoticeAnalysis, NoticeTemplate


@dataclass(frozen=True)
class NoticeInput:
    source: str
    text: str | None
    filename: str | None
    media_type: str | None
    content: bytes | None


class AgentPort(Protocol):
    """Integration points for structured notice analysis and interest extraction."""

    def analyze_notice(self, notice: NoticeInput, fixture: dict | None, today: date) -> NoticeAnalysis | None: ...

    def suggest_continuation(self, template: NoticeTemplate, title: str, body: str) -> str | None: ...

    def match_interest(self, notice: dict, interest: dict) -> dict | None: ...

    def extract_interest(self, text: str) -> dict | None: ...

    def match_inquiry(self, question: str, pending: list[dict]) -> str | None: ...
