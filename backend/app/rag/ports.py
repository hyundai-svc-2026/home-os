from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class Evidence:
    key: str
    source_id: str
    kind: str
    text: str
    answered_on: str | None = None
    questions: tuple[str, ...] = ()

    def ground(self, excerpt: str) -> dict:
        return {"id": self.source_id, "kind": self.kind, "excerpt": excerpt, "answeredOn": self.answered_on}


class RagPort(Protocol):
    def answer(self, question: str, evidence: list[Evidence]) -> dict | None: ...
