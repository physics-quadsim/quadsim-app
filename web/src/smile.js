// Горизонтальная плоскость XY, север сверху. Между штрихами дрон
// продолжает лететь, но эти участки не попадают в след.
const lerp = (a, b, u) => a + (b - a) * u;
const ease = u => u * u * (3 - 2 * u);
const move = (a, b) => u => a.map((v, i) => lerp(v, b[i], ease(u)));

function outline(u) {
  const turn = Math.min(1, u / 0.88);
  const angle = -1.19 - 6.57 * ease(turn);
  const r = 3.08 + 0.1 * Math.sin(3 * angle) + 0.05 * Math.sin(5 * angle) - 0.24 * turn;
  const drop = ease(Math.max(0, (u - 0.88) / 0.12));
  return [r * Math.cos(angle) - 0.025 * drop, 1.035 * r * Math.sin(angle) - 1.08 * drop];
}

function eye(x, y, length) {
  return u => {
    const angle = -1.7 + 6.36 * ease(Math.min(1, u / 0.57));
    const drop = ease(Math.max(0, (u - 0.57) / 0.43));
    return [x + 0.15 * Math.cos(angle) - 0.05 * drop,
      y + 0.22 * Math.sin(angle) - length * drop];
  };
}

function smile(u) {
  const v = 2 * ease(u) - 1;
  return [1.94 * v, -1.68 + 1.26 * v * v + 0.12 * v + 0.04 * Math.sin(5 * v)];
}

const classicStrokes = [
  ['Контур', 11, u => {
    const angle = 2 * Math.PI * ease(u);
    return [3 * Math.cos(angle), 3 * Math.sin(angle)];
  }],
  ['Левый глаз', 1.6, move([-1.55, 0.65], [-0.65, 1.05])],
  ['Правый глаз', 1.6, move([0.65, 1.05], [1.55, 0.65])],
  ['Улыбка', 4, u => {
    const v = 2 * ease(u) - 1;
    return [1.65 * v, -1.65 + 0.9 * v * v];
  }],
];

const redJohnStrokes = [
  ['Контур', 13, outline],
  ['Левый глаз', 3.6, eye(-1.06, 1.06, 1.08)],
  ['Правый глаз', 3.6, eye(0.94, 1.15, 0.83)],
  ['Улыбка', 4.5, smile],
  ['Последний штрих', 1.6, move([-0.78, -1.48], [-0.8, -2.68])],
];

export function smileRoute(pos, redJohn = true) {
  const strokes = redJohn ? redJohnStrokes : classicStrokes;
  const center = pos.slice(0, 2).map(v => Math.max(-13, Math.min(13, Math.round(v))));
  const altitude = 3;
  const parts = [];
  let duration = 0;
  function add(name, seconds, curve, draw) {
    parts.push({ start: duration, seconds, name, curve, draw });
    duration += seconds;
  }
  let previous = pos.slice(0, 2).map((v, i) => v - center[i]);
  for (const [name, seconds, curve] of strokes) {
    add('Перелёт', parts.length ? 2.6 : 3.5, move(previous, curve(0)), false);
    add(name, seconds, curve, true);
    previous = curve(1);
  }
  add('Выход из рисунка', 3.2, move(previous, [3.65, -1.65]), false);

  function sample(t) {
    const part = parts.find(p => t < p.start + p.seconds) ?? parts.at(-1);
    const u = Math.max(0, Math.min(1, (t - part.start) / part.seconds));
    const xy = part.curve(u).map((v, i) => v + center[i]);
    return { xy, draw: t >= 0 && t < duration && part.draw, name: part.name };
  }

  function command(t, state) {
    // Цель с упреждением компенсирует запаздывание позиционного регулятора.
    // Фактическую траекторию по-прежнему рассчитывает сервер.
    const dt = 0.12;
    const before = sample(t - dt).xy, now = sample(t).xy, after = sample(t + dt).xy;
    const aim = now.map((v, i) => {
      const speed = (after[i] - before[i]) / (2 * dt);
      const accel = (after[i] + before[i] - 2 * v) / (dt * dt);
      const correction = 1.2 * (v - state.pos[i]) + 0.45 * (speed - state.vel[i]);
      const target = v + 1.77 * speed + 0.67 * accel + correction;
      return Math.max(-20, Math.min(20, target));
    });
    return [...aim, altitude];
  }
  return { center: [...center, altitude], sample, command, duration };
}
