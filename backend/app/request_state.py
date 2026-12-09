from contextlib import asynccontextmanager

from fastapi import Request


@asynccontextmanager
async def transaction(request: Request):
    async with request.app.state.demo_lock:
        state = request.app.state.demo
        state.tick()
        yield state


async def lock_demo(request: Request):
    async with transaction(request):
        yield
