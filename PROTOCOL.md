# Протокол WebSocket `/ws`

Все сообщения — JSON с полем `type`. Единицы СИ, углы в радианах (кроме `euler` в ответе).
Оси физики: z — вверх (см. README в quadsim-core). Изменения этого файла ревьюят все трое.

## Браузер → сервер

| type | поля | что делает |
|---|---|---|
| `set_motors` | `thrust: [T1, T2, T3, T4]`, Н | ручные тяги (работают при выключенном автопилоте) |
| `autopilot` | `on: bool` | включить/выключить автостабилизацию |
| `target` | `pos: [x, y, z]`, `yaw` (рад) | цель автопилота |
| `wind` | `v: [x, y, z]`, `sigma` | постоянный ветер + турбулентность (СКО, м/с) |
| `gust` | `amplitude: [x, y, z]`, `duration` | порыв 1−cos, начинается сразу |
| `payload` | `mass`, `position: [x, y, z]` (оси тела) | груз; `mass: 0` — снять |
| `com_offset` | `r: [x, y, z]` (оси тела) | смещение центра масс |
| `motor_health` | `motor: 1..4`, `health: 0..1` | отказ мотора (0 — полностью) |
| `pause` | `on: bool` | пауза |
| `reset` | — | сброс всего к начальному состоянию |

Неверное сообщение не ломает симуляцию: сервер отвечает `{"type": "error", "detail": [...]}`.

## Сервер → браузер (~60 раз в секунду)

```json
{
  "type": "state",
  "t": 3.214,
  "pos": [x, y, z], "vel": [vx, vy, vz],
  "quat": [w, x, y, z],
  "euler": [крен, тангаж, рыскание],
  "omega": [p, q, r],
  "thrust": [T1, T2, T3, T4],
  "health": [1, 1, 1, 1],
  "force": [Fx, Fy, Fz],
  "torque": [Mx, My, Mz],
  "wind": [wx, wy, wz],
  "mass": 1.0, "com": [x, y, z],
  "autopilot": true,
  "target": {"pos": [x, y, z], "yaw": 0.0},
  "paused": false
}
```

Пояснения к полям:
- `quat` — тело → мир
- `euler` — в градусах, ZYX
- `omega` — рад/с, оси тела
- `thrust` — что моторы реально выдают (с учётом ограничения и отказа)
- `force` — мир, полная сила (Н)
- `torque` — тело, относительно ЦМ (Н·м)

`GET /api/params` отдаёт параметры дрона по умолчанию: `mass`, `arm`, `max_thrust`, `hover_thrust`, `motor_layout`, `dt`,
а также `mock: bool`, то есть состояние считает `mock.py`, а не quadsim-core/control (см. README).
