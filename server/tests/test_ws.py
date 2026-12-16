import numpy as np
import pytest
from fastapi.testclient import TestClient
from quadsim_server import main
from quadsim_server import protocol as P
from quadsim_server.capacity import Capacity
from quadsim_server.main import app
from quadsim_server.mock import MockSession
from quadsim_server.session import Session
from starlette.websockets import WebSocketDisconnect

client = TestClient(app)

STATE_KEYS = {"t", "pos", "vel", "quat", "euler", "omega", "thrust", "health", "force", "torque",
              "wind", "mass", "com", "autopilot", "target", "paused"}  # fmt: skip


def recv_state(ws):
    while True:
        msg = ws.receive_json()
        if msg["type"] == "state":
            return msg


def test_params():
    r = client.get("/api/params")
    assert r.status_code == 200 and r.json()["max_thrust"] > r.json()["hover_thrust"]


def test_session_limit_and_release(monkeypatch, tmp_path):
    monkeypatch.setattr(main, "capacity", Capacity(tmp_path, 1))
    with client.websocket_connect("/ws") as first:
        state = recv_state(first)
        with client.websocket_connect("/ws") as second:
            with pytest.raises(WebSocketDisconnect) as error:
                second.receive_json()
            assert error.value.code == 1013
        assert recv_state(first)["t"] > state["t"]
    with client.websocket_connect("/ws") as replacement:
        assert recv_state(replacement)["type"] == "state"


def test_state_stream_matches_protocol():
    with client.websocket_connect("/ws") as ws:
        first = recv_state(ws)
        assert STATE_KEYS <= first.keys()
        assert len(first["pos"]) == 3 and len(first["quat"]) == 4 and len(first["thrust"]) == 4
        for _ in range(10):
            last = recv_state(ws)
        assert last["t"] > first["t"]


def test_commands_and_validation():
    with client.websocket_connect("/ws") as ws:
        recv_state(ws)
        ws.send_json({"type": "wind", "v": [3, 0, 0], "sigma": 0})
        ws.send_json({"type": "autopilot", "on": False})
        ws.send_json({"type": "nonsense"})
        got_error = False
        for _ in range(30):
            msg = ws.receive_json()
            if msg["type"] == "error":
                got_error = True
            elif not msg["autopilot"] and msg["wind"][0] == 3:
                break
        assert got_error
        assert not msg["autopilot"] and msg["wind"] == [3.0, 0.0, 0.0]


def run(s: MockSession | Session, seconds: float) -> None:
    s.advance(int(seconds / 0.002))


def test_mock_snapshot_matches_protocol():
    snap = MockSession().snapshot()
    assert STATE_KEYS <= snap.keys()
    assert len(snap["quat"]) == 4 and len(snap["thrust"]) == 4


def test_mock_takes_off_and_follows_target():
    s = MockSession()
    run(s, 6)
    assert abs(s.pos[2] - 2.0) < 0.15
    s.handle(P.SetTarget(type="target", pos=[3, -2, 1.5], yaw=1.0))
    run(s, 10)
    assert np.allclose(s.pos, [3, -2, 1.5], atol=0.3)
    assert abs(s.snapshot()["euler"][2] - np.degrees(1.0)) < 3


def test_mock_wind_tilts_drone_and_reset_restores():
    s = MockSession()
    run(s, 6)
    s.handle(P.SetWind(type="wind", v=[5, 0, 0], sigma=0))
    run(s, 2)
    assert s.snapshot()["euler"][1] < -2
    s.handle(P.Reset(type="reset"))
    assert s.t == 0 and np.allclose(s.pos, 0)


def test_mock_motor_failure_crashes():
    s = MockSession()
    run(s, 6)
    s.handle(P.SetMotorHealth(type="motor_health", motor=1, health=0.0))
    run(s, 3)
    assert s.pos[2] == 0.0 and np.isfinite(s.quat).all()


@pytest.mark.parametrize("session", [Session, MockSession])
def test_unbalanced_thrust_stops_at_ground_contact(session):
    s = session()
    run(s, 4)
    s.handle(P.SetAutopilot(type="autopilot", on=False))
    s.handle(P.SetMotors(type="set_motors", thrust=[3.412, 2.471, 2.471, 2.471]))
    run(s, 0.6)
    airborne = s.snapshot()
    assert airborne["pos"][2] > 0 and np.linalg.norm(airborne["omega"]) > 1
    for _ in range(500):
        s.advance(1)
        impact = s.snapshot()
        if impact["pos"][2] == 0:
            break
    assert impact["pos"][2] == 0 and abs(impact["euler"][0]) > 45
    assert impact["vel"] == impact["omega"] == [0, 0, 0]
    run(s, 1)
    for key in ("pos", "quat", "vel", "omega"):
        assert s.snapshot()[key] == impact[key]
    s.handle(P.Reset(type="reset"))
    run(s, 1)
    assert s.snapshot()["pos"][2] > 0


@pytest.mark.parametrize("session", [Session, MockSession])
def test_level_landing_allows_another_takeoff(session):
    s = session()
    run(s, 1)
    s.handle(P.SetAutopilot(type="autopilot", on=False))
    s.handle(P.SetMotors(type="set_motors", thrust=[0] * 4))
    run(s, 2)
    assert s.snapshot()["pos"][2] == 0
    s.handle(P.SetMotors(type="set_motors", thrust=[3] * 4))
    run(s, 0.5)
    assert s.snapshot()["pos"][2] > 0
