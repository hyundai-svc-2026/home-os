import json
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from pydantic import BaseModel, ValidationError

DEFAULT_MODEL = "claude-haiku-4-5-20251001"


class ClaudeError(Exception):
    """Claude could not return a usable result."""


def text_block(text: str) -> dict[str, str]:
    return {"type": "text", "text": text}


def json_block(data: object) -> dict[str, str]:
    return text_block(json.dumps(data, ensure_ascii=False))


def _schema_type(schema: object) -> object:
    if isinstance(schema, dict):
        return {key: _schema_type(value) for key, value in schema.items() if key != "format"}
    if isinstance(schema, list):
        return [_schema_type(item) for item in schema]
    return schema


class ClaudeClient:
    def __init__(self, api_key: str, model: str = DEFAULT_MODEL):
        self._api_key = api_key
        self.model = model

    def complete[Result: BaseModel](
        self,
        instruction: str,
        content: list[dict],
        schema: type[Result],
        *,
        max_tokens: int = 1024,
    ) -> Result:
        options = {
            "model": self.model,
            "system": instruction,
            "max_tokens": max_tokens,
            "temperature": 0,
            "messages": [{"role": "user", "content": content}],
            "output_config": {"format": {"type": "json_schema", "schema": _schema_type(schema.model_json_schema())}},
        }
        for attempt in range(2):
            if attempt:
                options["system"] = instruction + " 이전 응답이 유효하지 않았습니다. 출력 스키마와 필수 필드를 다시 확인하세요."
            response = self._request(options)
            if response.get("stop_reason") not in {"end_turn", "stop_sequence"}:
                continue
            blocks = response.get("content")
            if not isinstance(blocks, list):
                continue
            text = "".join(
                item["text"] for item in blocks
                if isinstance(item, dict) and item.get("type") == "text" and isinstance(item.get("text"), str)
            )
            try:
                return schema.model_validate_json(text)
            except ValidationError:
                continue
        raise ClaudeError("Claude returned invalid structured output.")

    def _request(self, body: dict) -> dict:
        request = Request(
            "https://api.anthropic.com/v1/messages", data=json.dumps(body).encode(), method="POST",
            headers={"x-api-key": self._api_key, "anthropic-version": "2023-06-01", "content-type": "application/json"},
        )
        try:
            with urlopen(request, timeout=15) as response:
                value = json.load(response)
        except HTTPError as error:
            raise ClaudeError(f"Claude returned HTTP {error.code}.") from None
        except (URLError, TimeoutError, ValueError):
            raise ClaudeError("Claude could not be reached or returned invalid JSON.") from None
        if not isinstance(value, dict):
            raise ClaudeError("Claude returned an invalid message envelope.")
        return value
