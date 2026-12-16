"""Mock-симуляция: чтобы фронт было на чём делать, пока quadsim-core и quadsim-control заглушки.

ЭТО НЕ ФИЗИКА ПРОЕКТА. Это упрощённая модель «на коленке»: твёрдое тело, кватернион,
тяги в точках моторов, сопротивление воздуха, грубый каскадный PD-автопилот. Её задача —
давать правдоподобное состояние по тому же протоколу (PROTOCOL.md) и реагировать на те же
команды, что и Session. Ни в эксперименты, ни в отчёт её цифры не идут.

Режим выбирается переменной окружения QUADSIM_MOCK (см. main.py):
    auto (по умолчанию) — mock, только если quadsim_core.step ещё заглушка;
    1 — всегда mock;  0 — всегда настоящая Session.
"""

from __future__ import annotations

import numpy as np
from quadsim_core import MOTOR_LAYOUT, DroneParams

from . import protocol as P

DT = 0.002
START = np.array([0.0, 0.0, 0.0])


def _qmul(p: np.ndarray, q: np.ndarray) -> np.ndarray:
    w1, x1, y1, z1 = p
    w2, x2, y2, z2 = q
    return np.array(
        [
            w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2,
            w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2,
            w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2,
            w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2,
        ]
    )


def _qmat(q: np.ndarray) -> np.ndarray:
    w, x, y, z = q
    return np.array(
        [
            [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
            [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
            [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
        ]
    )


def _euler(q: np.ndarray) -> np.ndarray:
    """-> (крен, тангаж, рыскание), рад, ZYX."""
    w, x, y, z = q
    roll = np.arctan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y))
    pitch = np.arcsin(np.clip(2 * (w * y - z * x), -1.0, 1.0))
    yaw = np.arctan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z))
    return np.array([roll, pitch, yaw])


def _wrap(a: float) -> float:
    return (a + np.pi) % (2 * np.pi) - np.pi


KP_POS, KD_POS, KI_POS = (
    np.array([1.2, 1.2, 3.0]),
    np.array([1.9, 1.9, 3.2]),
    np.array([0.4, 0.4, 2.0]),
)
I_LIMIT, I_ZONE = np.array([3.0, 3.0, 6.0]), np.array([0.8, 0.8, 0.8])
KI_ATT, I_ATT_LIMIT = np.array([120.0, 120.0, 10.0]), 60.0
A_XY_MAX, A_UP_MAX, A_DOWN_MAX = 5.0, 6.0, 4.0
TILT_MAX = np.radians(35)
KP_ATT, KD_ATT = np.array([160.0, 160.0, 25.0]), np.array([22.0, 22.0, 8.0])


class MockSession:
    mock = True

    def __init__(self) -> None:
        self.nominal = DroneParams()
        self.d = self.nominal.arm / np.sqrt(2)
        self.reset()

    def reset(self) -> None:
        self.t = 0.0
        self.pos, self.vel = START.copy(), np.zeros(3)
        self.quat, self.omega = np.array([1.0, 0.0, 0.0, 0.0]), np.zeros(3)
        self.paused = False
        self.autopilot_on = True
        self.target_pos, self.target_yaw = np.array([0.0, 0.0, 2.0]), 0.0
        self.manual_thrust = np.full(4, self.nominal.hover_thrust)
        self.wind_mean, self.sigma, self.turb = np.zeros(3), 0.0, np.zeros(3)
        self.gust: tuple[np.ndarray, float, float] | None = None
        self.payload = (0.0, np.zeros(3))
        self.com_shift = np.zeros(3)
        self.health = np.ones(4)
        self.i_pos, self.i_att = np.zeros(3), np.zeros(3)
        self.grounded = True
        self.rng = np.random.default_rng()
        self.last_thrust, self.last_wind = np.zeros(4), np.zeros(3)
        self.last_force, self.last_torque = np.zeros(3), np.zeros(3)
        self._rebuild()

    def _rebuild(self) -> None:
        """Реальные масса, ЦМ и инерция с учётом груза и смещения ЦМ (автопилот их не знает)."""
        m0, (mp, rp) = self.nominal.mass, self.payload
        self.mass = m0 + mp
        self.com = (m0 * self.com_shift + mp * rp) / self.mass
        inertia = self.nominal.inertia.copy()
        for m, r in ((m0, self.com_shift - self.com), (mp, rp - self.com)):
            inertia += m * (r @ r * np.eye(3) - np.outer(r, r))
        self.inertia = inertia

    def handle(self, msg: P.ClientMessage) -> None:
        match msg:
            case P.SetMotors(thrust=thr):
                self.manual_thrust = np.array(thr, dtype=float)
            case P.SetAutopilot(on=on):
                if on and not self.autopilot_on:
                    self.i_pos[:], self.i_att[:] = 0, 0
                self.autopilot_on = on
            case P.SetTarget(pos=pos, yaw=yaw):
                self.target_pos, self.target_yaw = np.array(pos, dtype=float), yaw
            case P.SetWind(v=v, sigma=sigma):
                self.wind_mean, self.sigma = np.array(v, dtype=float), sigma
            case P.TriggerGust(amplitude=a, duration=d):
                self.gust = (np.array(a, dtype=float), self.t, d)
            case P.SetPayload(mass=m, position=pos):
                self.payload = (m, np.array(pos, dtype=float))
                self._rebuild()
            case P.SetComOffset(r=r):
                self.com_shift = np.array(r, dtype=float)
                self._rebuild()
            case P.SetMotorHealth(motor=i, health=h):
                self.health[i - 1] = h
            case P.Reset():
                self.reset()
            case P.Pause(on=on):
                self.paused = on

    def _wind(self, dt: float) -> np.ndarray:
        tau = 1.0
        self.turb += -self.turb / tau * dt + self.sigma * np.sqrt(2 * dt / tau) * self.rng.normal(
            size=3
        )
        if self.sigma == 0:
            self.turb[:] = 0
        w = self.wind_mean + self.turb
        if self.gust:
            a, t0, dur = self.gust
            s = self.t - t0
            if s > dur:
                self.gust = None
            else:
                w = w + a * 0.5 * (1 - np.cos(2 * np.pi * s / dur))
        return w

    def _autopilot(self, dt: float) -> np.ndarray:
        n = self.nominal
        err = self.target_pos - self.pos
        near = ((np.abs(err) < I_ZONE) | (np.abs(self.vel) < 0.3)) & (not self.grounded)
        self.i_pos = np.clip(self.i_pos + near * KI_POS * err * dt, -I_LIMIT, I_LIMIT)
        a = KP_POS * err - KD_POS * self.vel + self.i_pos
        a_xy = np.hypot(a[0], a[1])
        if a_xy > A_XY_MAX:
            a[:2] *= A_XY_MAX / a_xy
        a[2] = np.clip(a[2], -A_DOWN_MAX, A_UP_MAX)

        f = a + np.array([0.0, 0.0, n.g])
        roll, pitch, yaw = _euler(self.quat)
        c, s = np.cos(yaw), np.sin(yaw)
        fx, fy = c * f[0] + s * f[1], -s * f[0] + c * f[1]
        pitch_d = np.clip(np.arctan2(fx, f[2]), -TILT_MAX, TILT_MAX)
        roll_d = np.clip(np.arctan2(-fy, np.hypot(fx, f[2])), -TILT_MAX, TILT_MAX)
        z_body = _qmat(self.quat)[:, 2]
        total = n.mass * max(f @ z_body, 0.0)

        e = np.array([roll_d - roll, pitch_d - pitch, _wrap(self.target_yaw - yaw)])
        if not self.grounded:
            self.i_att = np.clip(self.i_att + KI_ATT * e * dt, -I_ATT_LIMIT, I_ATT_LIMIT)
        tau = np.diag(n.inertia) * (KP_ATT * e - KD_ATT * self.omega) + self.i_att * np.diag(
            n.inertia
        )
        return self._mix(total, tau)

    def _mix(self, total: float, tau: np.ndarray) -> np.ndarray:
        """[T, τx, τy, τz] -> T1..T4 для схемы X (обратная к матрице распределения)."""
        x, y, spin = MOTOR_LAYOUT.T
        k = self.nominal.k_torque
        return (
            total / 4
            + tau[0] * y / (4 * self.d)
            - tau[1] * x / (4 * self.d)
            - tau[2] * spin / (4 * k)
        )

    def _step(self, dt: float) -> None:
        n = self.nominal
        wind = self._wind(dt)
        cmd = self._autopilot(dt) if self.autopilot_on else self.manual_thrust
        thrust = np.clip(cmd, 0.0, n.max_thrust) * self.health

        x, y, spin = MOTOR_LAYOUT.T
        arm_x, arm_y = x * self.d - self.com[0], y * self.d - self.com[1]
        torque = np.array([arm_y @ thrust, -(arm_x @ thrust), -n.k_torque * (spin @ thrust)])
        torque -= n.drag_rot * self.omega + np.cross(self.omega, self.inertia @ self.omega)

        R = _qmat(self.quat)
        force = R[:, 2] * thrust.sum() + n.drag_lin * (wind - self.vel)
        force[2] -= self.mass * n.g

        self.grounded = self.pos[2] <= 0.0 and force[2] <= 0.0
        if self.grounded:
            self.vel[:], self.omega[:] = 0.0, 0.0
        else:
            self.omega = self.omega + np.linalg.solve(self.inertia, torque) * dt
            self.quat = self.quat + 0.5 * _qmul(self.quat, np.r_[0.0, self.omega]) * dt
            self.quat /= np.linalg.norm(self.quat)
            self.vel = self.vel + force / self.mass * dt
            self.pos = self.pos + self.vel * dt
            if self.pos[2] <= 0.0:
                self.pos[2] = 0.0
                if self.vel[2] < 0:
                    self.vel[:] = 0.0
                    self.omega[:] = 0.0
                    self.grounded = True

        self.last_thrust, self.last_wind = thrust, wind
        self.last_force, self.last_torque = force, torque
        self.t += dt

    def advance(self, n_steps: int) -> None:
        if self.paused:
            return
        for _ in range(n_steps):
            self._step(DT)

    def snapshot(self) -> dict:
        return {
            "type": "state",
            "t": round(self.t, 4),
            "pos": self.pos.tolist(),
            "vel": self.vel.tolist(),
            "quat": self.quat.tolist(),
            "euler": np.degrees(_euler(self.quat)).tolist(),
            "omega": self.omega.tolist(),
            "thrust": self.last_thrust.tolist(),
            "health": self.health.tolist(),
            "force": self.last_force.tolist(),
            "torque": self.last_torque.tolist(),
            "wind": self.last_wind.tolist(),
            "mass": self.mass,
            "com": self.com.tolist(),
            "autopilot": self.autopilot_on,
            "target": {"pos": self.target_pos.tolist(), "yaw": self.target_yaw},
            "paused": self.paused,
        }
