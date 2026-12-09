import re
from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StrictBool, field_validator

NoticeType = Literal["정전 점검", "단수", "세대 소독", "승강기 점검", "주차 구역 공사", "시설 이용 중단", "모집", "행사", "홍보", "결과 안내", "기타"]
Topic = Literal["어린이 프로그램", "주민 행사", "운동·건강", "문화·강좌", "생활 점검", "시설·공사", "관리비·회의", "안전·질서", "환경·분리배출", "기타"]
NoticeTemplate = Literal["행사 모집", "공사 점검", "단수 정전", "일반 안내"]


class StructuredModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Target(StructuredModel):
    dong: str = Field(description="동 번호는 103처럼 숫자 문자열, 전체 동은 빈 문자열")
    lines: list[str] = Field(description="라인 번호를 접미사 없는 문자열로 적음. 전체 라인은 빈 배열")

    @field_validator("dong")
    @classmethod
    def normalize_dong(cls, value: str) -> str:
        value = value.strip()
        if value in {"", "전체", "전 동", "전체 동"}:
            return ""
        match = re.fullmatch(r"(\d+)\s*(?:동)?", value)
        if match is None:
            raise ValueError("동 번호는 숫자로 표현해야 합니다.")
        return match[1]

    @field_validator("lines")
    @classmethod
    def normalize_lines(cls, values: list[str]) -> list[str]:
        lines = []
        for item in values:
            match = re.fullmatch(r"\s*(\d+)\s*(?:라인)?\s*", item)
            if match is None:
                raise ValueError("라인 번호는 숫자로 표현해야 합니다.")
            lines.append(match[1])
        return list(dict.fromkeys(lines))


class Schedule(Target):
    start: AwareDatetime
    end: AwareDatetime | None


class Deadline(StructuredModel):
    at: AwareDatetime | None
    firstCome: StrictBool
    note: str | None


class NoticeFields(StructuredModel):
    title: str
    type: NoticeType = Field(description="공지에 적힌 실제 조치나 목적. 집 소독은 세대 소독, 물 공급 중단은 단수.")
    topic: Topic = Field(description="공지 내용의 관심 분야. 세대 소독·정전·단수·승강기 점검은 생활 점검.")
    start: AwareDatetime | None
    end: AwareDatetime | None
    target: Target
    timetable: list[Schedule]
    actionNeeded: StrictBool
    deadline: Deadline = Field(description="신청이나 제출의 명시된 마감. 시각과 선착순 안내가 없으면 at/note는 null, firstCome은 false.")
    place: Literal["G-103-ENT", "G-PARK"] | None
    alternative: str | None

    @field_validator("title")
    @classmethod
    def non_empty_title(cls, title: str) -> str:
        if not title.strip():
            raise ValueError("공지 제목이 비어 있습니다.")
        return title.strip()


class NoticeAnalysis(StructuredModel):
    original: str
    structured: NoticeFields


class InterestMatch(StructuredModel):
    relevance: Literal[1.0, 0.6, 0.2]
    reason: str


class InterestExtraction(StructuredModel):
    field: Topic | None
    topic: str | None


class InquiryMatch(StructuredModel):
    inquiryId: str | None


class NoticeSuggestion(StructuredModel):
    suggestion: str | None
