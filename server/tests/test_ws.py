from fastapi.testclient import TestClient
from quadsim_server.main import app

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
        assert last["t"] > first["t"]  # время идёт


def test_commands_and_validation():
    with client.websocket_connect("/ws") as ws:
        recv_state(ws)
        ws.send_json({"type": "wind", "v": [3, 0, 0], "sigma": 0.5})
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
