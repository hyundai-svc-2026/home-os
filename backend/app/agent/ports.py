from dataclasses import dataclass


@dataclass(frozen=True)
class NoticeInput:
    source: str
    text: str | None
    filename: str | None
    media_type: str | None
    content: bytes | None


class AgentPort:
    """Integration points for structured notice analysis and interest extraction."""

    def analyze_notice(self, notice: NoticeInput) -> tuple[str, dict] | None:
        return None

    def match_interest(self, notice: dict, interest: dict) -> dict | None:
        return None

    def extract_interest(self, text: str) -> dict:
        raise NotImplementedError
