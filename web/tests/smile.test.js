import assert from 'node:assert/strict';
import test from 'node:test';
import { smileRoute } from '../src/smile.js';

test('Смайлик состоит из пяти раздельных штрихов и заканчивается за контуром', () => {
  const route = smileRoute([0, 0, 2]);
  const strokes = [];
  let down = false;
  for (let t = 0; t <= route.duration; t += 0.02) {
    const { draw, name, xy } = route.sample(t);
    if (draw && !down) strokes.push(name);
    down = draw;
    const pos = route.command(t, { pos: [...xy, 3], vel: [0, 0, 0] });
    assert.ok(pos.every(Number.isFinite));
    assert.equal(pos[2], 3);
  }
  assert.deepEqual(strokes, ['Контур', 'Левый глаз', 'Правый глаз', 'Улыбка', 'Последний штрих']);
  assert.ok(!route.sample(0).draw && !route.sample(route.duration).draw);
  assert.ok(route.sample(route.duration).xy[0] > 3.5);
});

test('Команды остаются в пределах допустимых координат у края поля', () => {
  const state = { pos: [20, -20, 2], vel: [1, 0, 0] };
  const route = smileRoute(state.pos);
  for (let t = 0; t < route.duration; t += 0.05) {
    const [x, y] = route.command(t, state);
    assert.ok(Math.abs(x) <= 20 && Math.abs(y) <= 20);
  }
});

test('Обычный смайлик рисует круг, два глаза и улыбку без лишних линий', () => {
  const route = smileRoute([0, 0, 2], false);
  const strokes = [];
  let down = false;
  for (let t = 0; t <= route.duration; t += 0.02) {
    const { draw, name, xy } = route.sample(t);
    if (draw && !down) strokes.push(name);
    if (name === 'Контур') assert.ok(Math.abs(Math.hypot(...xy) - 3) < 1e-6);
    down = draw;
  }
  assert.deepEqual(strokes, ['Контур', 'Левый глаз', 'Правый глаз', 'Улыбка']);
  assert.ok(!route.sample(route.duration).draw);
});
