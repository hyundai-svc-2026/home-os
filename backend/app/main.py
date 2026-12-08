from typing import Literal

from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI(title="Home OS API")


class HealthResponse(BaseModel):
    status: Literal["ok"]


@app.get("/health", tags=["health"])
async def health() -> HealthResponse:
    return HealthResponse(status="ok")
