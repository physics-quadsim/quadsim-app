"""Одна симуляция на одно подключение браузера.

Динамика полёта — quadsim_core.step, регулятор и воздействия — quadsim_control.
Сессия дополнительно моделирует остановку при контакте с землёй.
"""

from __future__ import annotations

import numpy as np
from quadsim_control import Autopilot, Gust, Target, Turbulence, add_payload, shift_com
from quadsim_core import DroneParams, State, effective_thrust, step, total_wrench
from quadsim_core import quaternion as Q

from . import protocol as P

DT = 0.002
START = np.array([0.0, 0.0, 0.0])


class Session:
    def __init__(self) -> None:
        self.nominal = DroneParams()
        self.payload: tuple[float, np.ndarray] = (0.0, np.zeros(3))
        self.com_offset = np.zeros(3)
        self.health = np.ones(4)
        self.reset()

    def reset(self) -> None:
        self.t = 0.0
        self.state = State(pos=START.copy())
        self.paused = False
        self.autopilot_on = True
        self.autopilot = Autopilot(self.nominal)
        self.target = Target(pos=np.array([0.0, 0.0, 2.0]))
        self.manual_thrust = np.full(4, self.nominal.hover_thrust)
        self.wind_mean = np.zeros(3)
        self.turbulence: Turbulence | None = None
        self.gust: Gust | None = None
        self.payload = (0.0, np.zeros(3))
        self.com_offset = np.zeros(3)
        self.health = np.ones(4)
        self._rebuild_params()
        self.last_thrust = np.zeros(4)
        self.last_wind = np.zeros(3)

    def _rebuild_params(self) -> None:
        p = DroneParams(motor_health=self.health.copy())
        if self.payload[0] > 0:
            p = add_payload(p, self.payload[0], self.payload[1])
        if np.any(self.com_offset):
            p = shift_com(p, p.com_offset + self.com_offset)
        self.params = p

    def handle(self, msg: P.ClientMessage) -> None:
        match msg:
            case P.SetMotors(thrust=thr):
                self.manual_thrust = np.array(thr)
            case P.SetAutopilot(on=on):
                if on and not self.autopilot_on:
                    self.autopilot.reset()
                self.autopilot_on = on
            case P.SetTarget(pos=pos, yaw=yaw):
                self.target = Target(pos=np.array(pos), yaw=yaw)
            case P.SetWind(v=v, sigma=sigma):
                self.wind_mean = np.array(v)
                self.turbulence = Turbulence(sigma=sigma, seed=None) if sigma > 0 else None
            case P.TriggerGust(amplitude=a, duration=d):
                self.gust = Gust(amplitude=np.array(a), t_start=self.t, duration=d)
            case P.SetPayload(mass=m, position=pos):
                self.payload = (m, np.array(pos))
                self._rebuild_params()
            case P.SetComOffset(r=r):
                self.com_offset = np.array(r)
                self._rebuild_params()
            case P.SetMotorHealth(motor=i, health=h):
                self.health[i - 1] = h
                self._rebuild_params()
            case P.Reset():
                self.reset()
            case P.Pause(on=on):
                self.paused = on

    def wind(self, t: float) -> np.ndarray:
        w = self.wind_mean.copy()
        if self.turbulence:
            w += self.turbulence(t)
        if self.gust:
            w += self.gust(t)
            if t > self.gust.t_start + self.gust.duration:
                self.gust = None
        return w

    def advance(self, n_steps: int) -> None:
        if self.paused:
            return
        for _ in range(n_steps):
            w = self.wind(self.t)
            if self.autopilot_on:
                thrust = self.autopilot(self.state, self.target, DT)
            else:
                thrust = self.manual_thrust
            self.last_thrust = thrust
            self.last_wind = w
            previous = self.state
            self.state = step(previous, self.params, thrust, w, DT)
            # Ядро ограничивает только высоту и вертикальную скорость.
            # При контакте без проскальзывания сохраняем позу первого касания.
            if self.params.ground and self.state.pos[2] == 0 and self.state.vel[2] <= 0:
                self.state.vel.fill(0)
                self.state.omega.fill(0)
                if previous.pos[2] == 0:
                    self.state.pos[:] = previous.pos
                    self.state.quat[:] = previous.quat
            self.t += DT

    def snapshot(self) -> dict:
        s, p = self.state, self.params
        wind = self.last_wind
        force, torque = total_wrench(s, p, self.last_thrust, wind)
        return {
            "type": "state",
            "t": round(self.t, 4),
            "pos": s.pos.tolist(),
            "vel": s.vel.tolist(),
            "quat": s.quat.tolist(),
            "euler": np.degrees(Q.to_euler(s.quat)).tolist(),
            "omega": s.omega.tolist(),
            "thrust": effective_thrust(p, self.last_thrust).tolist(),
            "health": p.motor_health.tolist(),
            "force": force.tolist(),
            "torque": torque.tolist(),
            "wind": wind.tolist(),
            "mass": p.mass,
            "com": p.com_offset.tolist(),
            "autopilot": self.autopilot_on,
            "target": {"pos": self.target.pos.tolist(), "yaw": self.target.yaw},
            "paused": self.paused,
        }
