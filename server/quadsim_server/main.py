"""FastAPI-сервер.

    uv run uvicorn quadsim_server.main:app --reload

- /ws         — WebSocket симуляции (см. PROTOCOL.md)
- /api/params — параметры дрона по умолчанию (для ползунков в UI)
- /           — собранный фронтенд из web/dist (после `npm run build`)

QUADSIM_MOCK=auto|1|0 — mock-симуляция вместо настоящей (см. mock.py). По умолчанию auto:
mock включается, только пока quadsim_core.step — заглушка (дрон не падает в свободном падении).
"""

from __future__ import annotations

import asyncio
import logging
import os
import time
from pathlib import Path

import numpy as np
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.concurrency import contextmanager_in_threadpool
from fastapi.staticfiles import StaticFiles
from pydantic import ValidationError
from quadsim_core import MOTOR_LAYOUT, DroneParams, State, step

from .admin import panel
from .capacity import Capacity
from .mock import MockSession
from .protocol import client_message
from .session import DT, Session

FPS = 60
MAX_STEPS_PER_FRAME = 50
capacity = Capacity(
    Path(os.getenv("QUADSIM_STATE_DIR", ".quadsim")),
    int(os.getenv("QUADSIM_MAX_SESSIONS", "0")),
)

app = FastAPI(title="quadsim")
app.include_router(panel(capacity))
log = logging.getLogger("uvicorn.error")


def core_is_stub() -> bool:
    """Заглушка quadsim-core не роняет дрон: за 0.1 с свободного падения скорость остаётся 0."""
    s = State(pos=np.array([0.0, 0.0, 10.0]))
    p = DroneParams(ground=False)
    for _ in range(50):
        s = step(s, p, np.zeros(4), np.zeros(3), DT)
    return not s.vel[2] < -0.5


def use_mock() -> bool:
    mode = os.environ.get("QUADSIM_MOCK", "auto").lower()
    return core_is_stub() if mode == "auto" else mode in ("1", "true", "yes", "on")


MOCK = use_mock()
if MOCK:
    log.warning("quadsim: MOCK-режим — состояние считает mock.py, а не quadsim-core/control")


@app.get("/api/params")
def params() -> dict:
    p = DroneParams()
    return {
        "mass": p.mass,
        "arm": p.arm,
        "max_thrust": p.max_thrust,
        "hover_thrust": p.hover_thrust,
        "motor_layout": MOTOR_LAYOUT.tolist(),
        "dt": DT,
        "mock": MOCK,
    }


@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket) -> None:
    await ws.accept()
    async with contextmanager_in_threadpool(capacity.session()) as admitted:
        if not admitted:
            await ws.close(code=1013, reason="All simulation slots are in use")
            return
        await _run_session(ws)


async def _run_session(ws: WebSocket) -> None:
    session = MockSession() if MOCK else Session()
    loops = [
        asyncio.create_task(_receive_loop(ws, session)),
        asyncio.create_task(_sim_loop(ws, session)),
    ]
    try:
        await asyncio.gather(*loops)
    except WebSocketDisconnect:
        pass
    finally:
        # gather сам не отменяет второй цикл при разрыве соединения.
        for task in loops:
            task.cancel()


async def _receive_loop(ws: WebSocket, session: Session | MockSession) -> None:
    """Слушаем браузер и меняем настройки сессии."""
    while True:
        raw = await ws.receive_json()
        try:
            session.handle(client_message.validate_python(raw))
        except ValidationError as e:
            await ws.send_json({"type": "error", "detail": e.errors(include_url=False)})


async def _sim_loop(ws: WebSocket, session: Session | MockSession) -> None:
    """Крутим физику в реальном времени и отправляем состояние ~60 раз в секунду."""
    period = 1.0 / FPS
    last = time.perf_counter()
    debt = 0.0
    while True:
        now = time.perf_counter()
        debt += now - last
        last = now
        n = min(int(debt / DT), MAX_STEPS_PER_FRAME)
        debt = min(debt - n * DT, DT)
        session.advance(n)
        await ws.send_json(session.snapshot())
        await asyncio.sleep(max(0.0, period - (time.perf_counter() - now)))


DIST = Path(__file__).resolve().parents[2] / "web" / "dist"
if DIST.exists():
    app.mount("/", StaticFiles(directory=DIST, html=True), name="web")
