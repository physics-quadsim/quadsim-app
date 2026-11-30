import numpy as np
from fastapi.testclient import TestClient
from quadsim_server import protocol as P
from quadsim_server.main import app
from quadsim_server.mock import MockSession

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


def run(s: MockSession, seconds: float) -> None:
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
