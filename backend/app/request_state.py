from contextlib import asynccontextmanager

from fastapi import Request
from fastapi.concurrency import run_in_threadpool
import psycopg

from .services.common import DemoError, conflict


@asynccontextmanager
async def update_state(app, request: Request | None = None):
    async with app.state.demo_lock:
        if request is not None:
            generation = app.state.demo_generation
            if getattr(request.state, "demo_generation", generation) != generation:
                raise conflict("시연이 초기화되었습니다. 다시 시도해 주세요.")
            request.state.demo_generation = generation
        state, store = app.state.demo, app.state.store
        try:
            state.tick()
            if store is not None:
                await run_in_threadpool(store.save, state)
            yield state
            if store is not None:
                await run_in_threadpool(store.save, state)
        except BaseException as error:
            if store is not None:
                store.rollback(state)
            if isinstance(error, psycopg.Error):
                raise DemoError(503, "DATABASE_UNAVAILABLE", "시연 데이터를 저장할 수 없습니다.") from None
            raise


def transaction(request: Request):
    return update_state(request.app, request)


async def lock_demo(request: Request):
    async with transaction(request):
        yield
