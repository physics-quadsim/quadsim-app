"""FastAPI-сервер.

    uv run uvicorn quadsim_server.main:app --reload

- /ws         — WebSocket симуляции (см. PROTOCOL.md)
- /api/params — параметры дрона по умолчанию (для ползунков в UI)
- /           — собранный фронтенд из web/dist (после `npm run build`)
"""

from __future__ import annotations

import asyncio
import time
from pathlib import Path

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles
from pydantic import ValidationError
from quadsim_core import MOTOR_LAYOUT, DroneParams

from .protocol import client_message
from .session import DT, Session

FPS = 60  # сколько раз в секунду шлём состояние в браузер
MAX_STEPS_PER_FRAME = 50  # если сервер не успевает — замедляем время, а не копим долг

app = FastAPI(title="quadsim")


@app.get("/api/params")
def params() -> dict:
    p = DroneParams()
    return {
        "mass": p.mass,
        "arm": p.arm,
        "max_thrust": p.max_thrust,
        "hover_thrust": p.hover_thrust,
        "motor_layout": MOTOR_LAYOUT.tolist(),  # x, y (в ед. плеча/√2), направление вращения
        "dt": DT,
    }


@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket) -> None:
    await ws.accept()
    session = Session()
    try:
        await asyncio.gather(_receive_loop(ws, session), _sim_loop(ws, session))
    except WebSocketDisconnect:
        pass


async def _receive_loop(ws: WebSocket, session: Session) -> None:
    """Слушаем браузер и меняем настройки сессии."""
    while True:
        raw = await ws.receive_json()
        try:
            session.handle(client_message.validate_python(raw))
        except ValidationError as e:
            await ws.send_json({"type": "error", "detail": e.errors(include_url=False)})


async def _sim_loop(ws: WebSocket, session: Session) -> None:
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
