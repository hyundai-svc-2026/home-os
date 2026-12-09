import asyncio
from contextlib import asynccontextmanager, suppress
import logging
from typing import Literal

from fastapi import FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
import psycopg
from pydantic import BaseModel
from starlette.exceptions import HTTPException

from .api import ai_router, iot_router, router
from .persistence.store import PostgresStore
from .request_state import update_state
from .services.common import DemoError
from .services.demo import DemoState
from .services import hardware

logger = logging.getLogger(__name__)


class HealthResponse(BaseModel):
    status: Literal["ok"]


def error_response(error: DemoError, headers: dict | None = None) -> JSONResponse:
    body = {"code": error.code, "message": error.message}
    if error.fields is not None:
        body["fields"] = error.fields
    return JSONResponse({"error": body}, status_code=error.status, headers=headers)


def create_app(demo: DemoState | None = None, store: PostgresStore | None = None) -> FastAPI:
    state = demo if demo is not None else DemoState()
    if store is None and demo is None:
        store = PostgresStore.from_environment()
    lock = asyncio.Lock()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if state.devices.mode == "real" and store is None:
            raise RuntimeError("SmartThings mode requires PostgreSQL for command recovery.")
        if store is not None:
            await run_in_threadpool(store.open, state)

        async def run_clock() -> None:
            while True:
                await asyncio.sleep(1)
                try:
                    async with update_state(app):
                        pass
                except DemoError:
                    logger.warning("Could not checkpoint the demo clock.")

        async def run_hardware() -> None:
            while True:
                try:
                    await asyncio.sleep(0.5)
                    async with app.state.iot_lock:
                        async with update_state(app):
                            work = hardware.claim(state.devices, state.now())
                        if work:
                            result = await run_in_threadpool(hardware.execute, work)
                            async with update_state(app):
                                hardware.record(state.devices, work, result, state.now())
                except DemoError:
                    logger.warning("Could not advance a device command.")

        async def poll_hardware() -> None:
            last_attempt = {}
            while True:
                await asyncio.sleep(1)
                try:
                    async with app.state.iot_lock:
                        async with update_state(app):
                            now = state.now()
                            interval = state.settings["presence"]["pollMinutes"] * 60
                            targets = {
                                household["id"]: [item["id"] for item in household["devices"]]
                                for household in state.households.values()
                                if household["devices"] and household["presence"]["state"] == "외출 중"
                                and (household["id"] not in last_attempt or abs((now - last_attempt[household["id"]]).total_seconds()) >= interval)
                            }
                        for household_id, device_ids in targets.items():
                            readings = await run_in_threadpool(hardware.read_devices, device_ids)
                            async with update_state(app):
                                last_attempt[household_id] = state.now()
                                hardware.apply_readings(state.devices, state.household(household_id), readings, state.now())
                except DemoError:
                    logger.warning("Could not checkpoint SmartThings observations.")

        tasks = [asyncio.create_task(run_clock())]
        if state.devices.mode == "real":
            tasks.extend((asyncio.create_task(run_hardware()), asyncio.create_task(poll_hardware())))
        try:
            yield
        finally:
            for task in tasks:
                task.cancel()
            try:
                for task in tasks:
                    with suppress(asyncio.CancelledError):
                        await task
            finally:
                if store is not None:
                    await run_in_threadpool(store.close)

    app = FastAPI(title="Home OS API", lifespan=lifespan)
    app.state.demo = state
    app.state.demo_generation = 0
    app.state.store = store
    app.state.demo_lock = lock
    app.state.inquiry_lock = asyncio.Lock()
    app.state.iot_lock = asyncio.Lock()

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
        if store is not None:
            async with lock:
                try:
                    await run_in_threadpool(store.check)
                except psycopg.Error:
                    raise DemoError(503, "DATABASE_UNAVAILABLE", "PostgreSQL에 연결할 수 없습니다.") from None
        return HealthResponse(status="ok")

    app.include_router(router)
    app.include_router(ai_router)
    app.include_router(iot_router)
    return app


app = create_app()
