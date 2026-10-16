"""Сообщения браузер -> сервер. Полное описание — PROTOCOL.md.

Каждое сообщение — JSON с полем "type". Pydantic проверяет формат,
неправильное сообщение не роняет симуляцию, а возвращает {"type": "error"}.
"""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, Field, TypeAdapter

Vec3 = Annotated[list[float], Field(min_length=3, max_length=3)]
Vec4 = Annotated[list[float], Field(min_length=4, max_length=4)]


class SetMotors(BaseModel):
    """Ручные тяги моторов (Н). Работают, когда автопилот выключен."""

    type: Literal["set_motors"]
    thrust: Vec4


class SetAutopilot(BaseModel):
    type: Literal["autopilot"]
    on: bool


class SetTarget(BaseModel):
    type: Literal["target"]
    pos: Vec3
    yaw: float = 0.0  # рад


class SetWind(BaseModel):
    """Постоянный ветер v (м/с, мир) + турбулентность со СКО sigma (м/с)."""

    type: Literal["wind"]
    v: Vec3
    sigma: float = Field(0.0, ge=0)


class TriggerGust(BaseModel):
    """Порыв «1 − cos», начинается прямо сейчас."""

    type: Literal["gust"]
    amplitude: Vec3
    duration: float = Field(1.5, gt=0)


class SetPayload(BaseModel):
    type: Literal["payload"]
    mass: float = Field(ge=0)  # кг, 0 = без груза
    position: Vec3 = [0.0, 0.0, -0.05]  # оси тела, от центра рамы


class SetComOffset(BaseModel):
    type: Literal["com_offset"]
    r: Vec3


class SetMotorHealth(BaseModel):
    type: Literal["motor_health"]
    motor: int = Field(ge=1, le=4)
    health: float = Field(ge=0, le=1)


class Reset(BaseModel):
    type: Literal["reset"]


class Pause(BaseModel):
    type: Literal["pause"]
    on: bool


ClientMessage = Annotated[
    SetMotors
    | SetAutopilot
    | SetTarget
    | SetWind
    | TriggerGust
    | SetPayload
    | SetComOffset
    | SetMotorHealth
    | Reset
    | Pause,
    Field(discriminator="type"),
]

client_message = TypeAdapter(ClientMessage)
