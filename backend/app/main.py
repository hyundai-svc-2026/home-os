import asyncio
from contextlib import asynccontextmanager, suppress
from typing import Literal

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from starlette.exceptions import HTTPException

from .api import router
from .services.common import DemoError
from .services.demo import DemoState


class HealthResponse(BaseModel):
    status: Literal["ok"]


def error_response(error: DemoError, headers: dict | None = None) -> JSONResponse:
    body = {"code": error.code, "message": error.message}
    if error.fields is not None:
        body["fields"] = error.fields
    return JSONResponse({"error": body}, status_code=error.status, headers=headers)


def create_app(demo: DemoState | None = None) -> FastAPI:
    state = demo if demo is not None else DemoState()
    lock = asyncio.Lock()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        async def run_clock() -> None:
            while True:
                await asyncio.sleep(1)
                async with lock:
                    state.tick()

        task = asyncio.create_task(run_clock())
        try:
            yield
        finally:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task

    app = FastAPI(title="Home OS API", lifespan=lifespan)
    app.state.demo = state

    @app.middleware("http")
    async def synchronize_demo(request: Request, call_next):
        async with lock:
            state.tick()
            return await call_next(request)

    @app.exception_handler(DemoError)
    async def handle_demo_error(request: Request, error: DemoError) -> JSONResponse:
        return error_response(error)

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(request: Request, error: RequestValidationError) -> JSONResponse:
        if any(issue["type"] == "json_invalid" for issue in error.errors()):
            return error_response(DemoError(400, "BAD_REQUEST", "올바른 JSON을 입력해 주세요."))
        fields = [
            {"path": ".".join(str(part) for part in issue["loc"][1:]) or "body", "message": issue["msg"]}
            for issue in error.errors()
        ]
        return error_response(DemoError(422, "VALIDATION_ERROR", "요청 값을 확인해 주세요.", fields))

    @app.exception_handler(HTTPException)
    async def handle_http_error(request: Request, error: HTTPException) -> JSONResponse:
        code, message = {
            400: ("BAD_REQUEST", "요청 형식을 확인해 주세요."),
            404: ("NOT_FOUND", "요청한 경로를 찾을 수 없습니다."),
            405: ("METHOD_NOT_ALLOWED", "지원하지 않는 메서드입니다."),
        }.get(error.status_code, ("HTTP_ERROR", str(error.detail)))
        return error_response(DemoError(error.status_code, code, message), error.headers)

    @app.get("/health", tags=["health"])
    async def health() -> HealthResponse:
        return HealthResponse(status="ok")

    app.include_router(router)
    return app


app = create_app()
