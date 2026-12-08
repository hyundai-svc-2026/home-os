from calendar import monthrange
from datetime import datetime, timedelta, timezone

KST = timezone(timedelta(hours=9))


def as_kst(value: str | datetime) -> datetime:
    parsed = datetime.fromisoformat(value) if isinstance(value, str) else value
    return parsed.astimezone(KST)


def stamp(value: datetime) -> str:
    return value.astimezone(KST).isoformat(timespec="seconds")


def add_months(value: datetime, months: int) -> datetime:
    year, month = divmod(value.year * 12 + value.month - 1 + months, 12)
    month += 1
    return value.replace(year=year, month=month, day=min(value.day, monthrange(year, month)[1]))


class DemoError(Exception):
    def __init__(
        self,
        status: int,
        code: str,
        message: str,
        fields: list[dict[str, str]] | None = None,
    ):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.fields = fields


def not_found(message: str) -> DemoError:
    return DemoError(404, "NOT_FOUND", message)


def conflict(message: str) -> DemoError:
    return DemoError(409, "STATE_CONFLICT", message)


def invalid(path: str, message: str) -> DemoError:
    return DemoError(422, "VALIDATION_ERROR", "요청 값을 확인해 주세요.", [{"path": path, "message": message}])
