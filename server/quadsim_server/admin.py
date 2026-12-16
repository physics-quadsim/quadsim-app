"""Закрытая панель управления общим лимитом симуляций."""

import hashlib
import os
import secrets
from pathlib import Path
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from .capacity import Capacity

HEADERS = {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": (
        "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; "
        "connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
    ),
}


class Limit(BaseModel):
    model_config = ConfigDict(extra="forbid")
    limit: int = Field(strict=True, ge=0, le=2_147_483_647)


def panel(capacity: Capacity) -> APIRouter:
    panel_id = os.getenv("QUADSIM_ADMIN_ID")
    digest = os.getenv("QUADSIM_ADMIN_HASH")
    if not panel_id or not digest:
        return APIRouter()
    uid = UUID(panel_id)
    if uid.version != 4 or len(bytes.fromhex(digest)) != 32:
        raise ValueError("Invalid QuadSim admin configuration")
    router = APIRouter(prefix=f"/admin/{uid}", include_in_schema=False)

    def authorize(request: Request):
        key = request.headers.get("X-QuadSim-Key", "")
        if not key or not secrets.compare_digest(hashlib.sha256(key.encode()).hexdigest(), digest):
            raise HTTPException(404)

    @router.get("")
    def page():
        return FileResponse(Path(__file__).with_name("admin.html"), headers=HEADERS)

    @router.get("/sessions", dependencies=[Depends(authorize)])
    def status():
        return JSONResponse(capacity.status(), headers=HEADERS)

    @router.put("/sessions", dependencies=[Depends(authorize)])
    def save(data: Limit):
        return JSONResponse(capacity.status(data.limit), headers=HEADERS)

    return router
