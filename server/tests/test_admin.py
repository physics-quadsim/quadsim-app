import hashlib
import multiprocessing
import os
import secrets
from contextlib import ExitStack
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from quadsim_server.admin import panel
from quadsim_server.capacity import Capacity


@pytest.fixture
def admin(monkeypatch, tmp_path):
    uid = str(uuid4())
    key = secrets.token_urlsafe(32)
    monkeypatch.setenv("QUADSIM_ADMIN_ID", uid)
    monkeypatch.setenv("QUADSIM_ADMIN_HASH", hashlib.sha256(key.encode()).hexdigest())
    app = FastAPI()
    app.include_router(panel(Capacity(tmp_path, 5)))
    return TestClient(app), f"/admin/{uid}", {"X-QuadSim-Key": key}


def test_panel_hidden_and_authenticated(admin):
    client, page, headers = admin
    assert "/admin" not in client.get("/openapi.json").text
    assert client.get("/admin/" + str(uuid4())).status_code == 404
    response = client.get(page)
    assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
    assert headers["X-QuadSim-Key"] not in response.text
    for invalid in [{}, {"X-QuadSim-Key": "wrong"}]:
        assert client.get(page + "/sessions", headers=invalid).status_code == 404
        assert client.put(page + "/sessions", headers=invalid, json={"limit": 1}).status_code == 404
    assert client.get(page + "/sessions", headers=headers).json() == {"limit": 5, "active": 0}


def test_disabled_without_credentials(monkeypatch, tmp_path):
    monkeypatch.delenv("QUADSIM_ADMIN_HASH", raising=False)
    assert not panel(Capacity(tmp_path, 5)).routes


def test_change_limit_across_workers(admin, tmp_path):
    client, page, headers = admin
    endpoint = page + "/sessions"
    other = Capacity(tmp_path, 5)

    def update(limit):
        result = client.put(endpoint, headers=headers, json={"limit": limit})
        assert result.status_code == 200
        return result.json()

    for invalid in (-1, 0.1, True, "5", None, 2**31):
        assert client.put(endpoint, headers=headers, json={"limit": invalid}).status_code == 422
    with ExitStack() as stack:
        for _ in range(5):
            assert stack.enter_context(other.session())
        assert not stack.enter_context(other.session())
        assert update(6) == {"active": 5, "limit": 6}
        assert stack.enter_context(other.session())
        assert update(2) == {"active": 6, "limit": 2}
        assert not stack.enter_context(other.session())
        assert update(0) == {"active": 6, "limit": 0}
        assert stack.enter_context(other.session())
        update(5)
    assert Capacity(tmp_path, 10).status() == {"active": 0, "limit": 5}


def _worker(directory, conn):
    capacity = Capacity(directory, 5)
    with ExitStack() as stack:
        conn.send(True)
        conn.recv()
        accepted = sum(stack.enter_context(capacity.session()) for _ in range(5))
        conn.send(accepted)
        conn.recv()
        os._exit(0)  # Без штатного освобождения сессий.


def test_racing_workers_and_abrupt_exit(tmp_path):
    ctx = multiprocessing.get_context("spawn")
    pairs = [ctx.Pipe() for _ in range(2)]
    workers = [ctx.Process(target=_worker, args=(tmp_path, child)) for _, child in pairs]
    for worker in workers:
        worker.start()
    try:
        for parent, _ in pairs:
            assert parent.poll(10) and parent.recv()
        for parent, _ in pairs:
            parent.send("start")
        assert all(parent.poll(10) for parent, _ in pairs)
        assert sum(parent.recv() for parent, _ in pairs) == 5
        assert Capacity(tmp_path, 5).status()["active"] == 5
        for parent, _ in pairs:
            parent.send("stop")
        for worker in workers:
            worker.join(10)
            assert worker.exitcode == 0
        assert Capacity(tmp_path, 5).status()["active"] == 0
    finally:
        for worker in workers:
            if worker.is_alive():
                worker.terminate()
                worker.join()
        for pair in pairs:
            for conn in pair:
                conn.close()
