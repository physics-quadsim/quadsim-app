import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const url = 'http://127.0.0.1:8000';
const near = (a, b) => Math.abs(a - b) < 1e-6;

test('QuadSim в браузере', { timeout: 120_000 }, async (t) => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(8000);
  const errors = [];
  const sent = {};
  let state;
  page.on('pageerror', error => errors.push(error.message));
  page.on('websocket', ws => {
    if (!ws.url().endsWith('/ws')) return;
    ws.on('framesent', ({ payload }) => {
      const command = JSON.parse(payload);
      sent[command.type] = command;
    });
    ws.on('framereceived', ({ payload }) => {
      const msg = JSON.parse(payload);
      if (msg.type === 'state') state = msg;
      if (msg.type === 'error') errors.push(msg.detail);
    });
  });
  async function until(predicate) {
    for (let i = 0; i < 160; i++) {
      if (state && predicate(state)) return;
      await delay(50);
    }
    assert.fail(`Нет ожидаемого ответа для ${predicate}. Последнее состояние ${JSON.stringify(state)}`);
  }
  const click = id => page.locator('#' + id).click();
  const open = label => page.locator('summary').filter({ hasText: label }).click();
  const preset = label => page.selectOption('#scenario', { label });
  const selected = async id => assert.equal(await page.getAttribute('#' + id, 'aria-pressed'), 'true');
  async function change(id, value) {
    const field = page.locator('.field').filter({ has: page.locator('#' + id) });
    const input = field.locator('input[type=number]');
    await input.fill(String(value));
    await input.press('Enter');
    assert.equal(Number(await page.inputValue('#' + id)), value);
  }

  await page.goto(url);
  const params = await (await page.request.get(url + '/api/params')).json();
  t.diagnostic(params.mock ? 'MOCK' : 'quadsim-core + quadsim-control');
  await until(s => s.autopilot && s.pos[2] > 1);
  await page.keyboard.press('Space');
  await until(s => s.paused);
  const pausedAt = state.t;

  await t.test('Смена темы сохраняет паузу, данные и выбор графика', async () => {
    const theme = () => page.getAttribute('html', 'data-theme');
    assert.equal(await theme(), 'dark');
    await click('graphs');
    const color = () => page.locator('.chart').first().locator('.u-marker').nth(1)
      .evaluate(el => el.style.borderColor);
    const dark = await color();
    await click('theme');
    assert.equal(await theme(), 'light');
    assert.notEqual(await color(), dark);
    assert.equal(await page.getAttribute('#theme', 'aria-label'), 'Включить тёмную тему');
    await selected('graphs');
    assert.equal(state.t, pausedAt);
    assert.equal(state.paused, true);
    await click('overview');
  });

  await t.test('Груз, положение и дополнительное смещение центра масс', async () => {
    await preset('Груз 200 г по центру');
    await until(s => near(s.mass, params.mass + 0.2));
    assert.deepEqual(sent.payload.position, [0, 0, -0.05]);
    await preset('Груз 200 г на 8 см вперёд');
    await until(s => near(s.mass, params.mass + 0.2) && near(s.com[0], 0.2 * 0.08 / s.mass));
    assert.deepEqual(sent.payload.position, [0.08, 0, -0.05]);
    await open('Положение груза');
    await change('grams', 250);
    await change('px', 0.02);
    await change('py', -0.01);
    await change('pz', -0.06);
    await until(s => near(s.mass, params.mass + 0.25) && s.com[1] < 0);
    assert.deepEqual(sent.payload.position, [0.02, -0.01, -0.06]);
    await open('Смещение центра масс');
    await change('cx', 0.01);
    await change('cy', 0.02);
    await change('cz', -0.02);
    await until(s => s.com[0] > 0.01 && s.com[1] > 0 && s.com[2] < -0.02);
    assert.deepEqual(sent.com_offset.r, [0.01, 0.02, -0.02]);
    assert.equal(state.t, pausedAt);
  });

  await t.test('Ручные тяги, зависание и подготовка цели до включения автопилота', async () => {
    await click('autopilot');
    await until(s => !s.autopilot);
    await change('tall', 2);
    for (let i = 1; i <= 4; i++) await change('t' + i, 2 + i / 10);
    await until(() => sent.set_motors.thrust[3] === 2.4);
    assert.deepEqual(sent.set_motors.thrust, [2.1, 2.2, 2.3, 2.4]);
    await open('Координаты и курс');
    await change('tx', -3);
    await change('ty', 2);
    await change('tz', 4);
    await change('tyaw', 90);
    await until(s => near(s.target.yaw, Math.PI / 2));
    assert.deepEqual(state.target.pos, [-3, 2, 4]);
    await click('pause');
    await until(s => s.thrust.every((v, i) => near(v, 2.1 + i / 10)));
    await click('hover');
    await until(s => s.thrust.every(v => Math.abs(v - params.hover_thrust) < 0.001));
    await click('autopilot');
    await until(s => s.autopilot && s.target.pos[0] === -3);
  });

  await t.test('Постоянный ветер по трём осям, порывы и турбулентность', async () => {
    await click('reset');
    await until(s => s.mass === params.mass && s.target.pos[0] === 0);
    await change('speed', 5);
    await page.selectOption('#direction', '90');
    await until(s => near(s.wind[0], 0) && near(s.wind[1], 5));
    await open('Порывы и турбулентность');
    await open('Компоненты ветра');
    await change('wx', -3);
    await change('wy', 4);
    await change('wz', -1);
    await until(s => s.wind.join() === '-3,4,-1');
    assert.equal(await page.inputValue('#speed'), '5');
    await change('gx', 2);
    await change('gy', 3);
    await change('gz', 1);
    await change('gdur', 1);
    await click('gust');
    await until(s => s.wind[0] > -2 && s.wind[1] > 5 && s.wind[2] > -0.5);
    assert.deepEqual(sent.gust, { type: 'gust', amplitude: [2, 3, 1], duration: 1 });
    await until(s => s.wind.join() === '-3,4,-1');
    await preset('Боковой порыв 8 м/с');
    await until(s => s.wind[1] > 10);
    await preset('Ветер 5 м/с с турбулентностью');
    await until(s => sent.wind.sigma === 1 && s.wind[0] !== 5);
    assert.deepEqual(sent.wind.v, [5, 0, 0]);
    await preset('Постоянный ветер 5 м/с');
    await until(s => sent.wind.sigma === 0 && s.wind.join() === '5,0,0');
  });

  await t.test('Деградация, отказ и восстановление всех моторов', async () => {
    await click('reset');
    await preset('Мотор 1 ослаб до 60%');
    await until(s => s.health[0] === 0.6);
    await preset('Отказ мотора 3');
    await until(s => s.health[2] === 0 && s.thrust[2] === 0);
    await open('Исправность моторов');
    await change('h2', 75);
    await change('h4', 50);
    await until(s => s.health.join() === '0.6,0.75,0,0.5');
    await page.waitForSelector('#bars .bad:nth-child(4)');
    await click('repair');
    await until(s => s.health.every(h => h === 1));
  });

  await t.test('Цель, камера, след, графики и горячие клавиши', async () => {
    await click('reset');
    await preset('Перелёт к точке (5, 5, 3) м');
    await until(s => s.target.pos.join() === '5,5,3' && near(s.target.yaw, Math.PI / 4));
    await click('fit');
    await page.waitForSelector('#start-label');
    await page.waitForSelector('#target-label');
    await click('erase');
    await preset('Висение на 2 м');
    await until(s => s.target.pos.join() === '0,0,2');
    await click('follow');
    const canvas = page.locator('#viewport canvas');
    const { width, height } = await canvas.boundingBox();
    await canvas.dblclick({ position: { x: width * 0.65, y: height * 0.75 } });
    await until(s => Math.hypot(s.target.pos[0], s.target.pos[1]) > 0);
    await page.keyboard.press('c');
    await selected('free');
    await page.keyboard.press('g');
    await selected('graphs');
    assert.equal(await page.locator('.chart canvas:visible').count(), 6);
    assert.ok(await page.isVisible('#height'));
    await click('trail');
    assert.equal(await page.isVisible('#path-key'), false);
    await page.keyboard.press('r');
    await until(s => s.target.pos.join() === '0,0,2' && s.autopilot && !s.paused);
    await selected('free');
    await selected('graphs');
    assert.equal(await page.isChecked('#trail'), false);
    await click('trail');
    await click('overview');
    await selected('overview');
    assert.ok(await page.isVisible('#history-plot canvas'));
    assert.ok(await page.isHidden('#charts'));
    await click('graphs');
    await selected('graphs');
    await page.keyboard.press('g');
    await selected('overview');
    await click('expand');
    await page.keyboard.press('Escape');
    assert.equal(await page.getAttribute('#expand', 'aria-pressed'), 'false');
    await click('help');
    assert.ok(await page.isVisible('#guide'));
    await page.keyboard.press('Escape');
  });

  await t.test('CSV содержит запись полёта с заданным грузом', async () => {
    await preset('Груз 200 г по центру');
    await until(s => near(s.mass, params.mass + 0.2));
    await page.waitForFunction(mass =>
      document.getElementById('weight').textContent === mass.toFixed(3).replace('.', ','), params.mass + 0.2);
    const pending = page.waitForEvent('download');
    await click('export');
    const file = await pending;
    const rows = (await readFile(await file.path(), 'utf8')).trim().split('\n');
    const columns = rows[0].split(',');
    assert.ok(rows.length > 2);
    assert.equal(columns.length, 43);
    assert.equal(Number(rows.at(-1).split(',')[columns.indexOf('mass')]), params.mass + 0.2);
  });
  await t.test('Мобильная вёрстка и управление ветром', async () => {
    await page.setViewportSize({ width: 360, height: 800 });
    await change('speed', 3);
    await until(s => near(s.wind[0], 3));
    assert.ok(await page.locator('#viewport canvas').isVisible());
    await click('graphs');
    assert.ok(await page.isVisible('#height'));
    assert.ok(await page.isVisible('#charts'));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.setViewportSize({ width: 1280, height: 800 });
  });
  await t.test('Рисование следом, пауза, остановка, смена цели и сброс', async () => {
    await click('reset');
    await until(s => s.autopilot && s.pos[2] > 1 && s.wind[0] === 0);
    await click('pause');
    await until(s => s.paused);
    await click('trail');
    await click('autopilot');
    const smiles = await page.locator('#scenario option').filter({ hasText: 'Смайлик' }).allTextContents();
    assert.deepEqual(smiles, ['Смайлик Red John']);
    const draw = () => preset('Смайлик Red John');
    const trailColor = () => page.locator('#path-key i').evaluate(el => getComputedStyle(el).backgroundColor);
    const orange = await trailColor();
    await click('theme');
    const otherOrange = await trailColor();
    assert.notEqual(orange, otherOrange);
    await draw();
    assert.equal(await trailColor(), otherOrange);
    await click('theme');
    assert.equal(await trailColor(), orange);
    await selected('fit');
    assert.ok(await page.isChecked('#trail'));
    await until(s => s.autopilot && s.paused);
    assert.equal(await page.locator('#drawing-progress').evaluate(el => el.value), 0);
    await click('pause');
    await until(s => !s.paused && s.target.pos[2] === 3);
    await page.waitForFunction(() => document.getElementById('drawing-stage').textContent === 'Контур');
    await click('pause');
    await until(s => s.paused);
    const t = state.t;
    await click('drawing-stop');
    assert.equal(await trailColor(), orange);
    assert.ok(await page.isHidden('#drawing'));
    assert.equal(state.t, t);
    await draw();
    await preset('Висение на 2 м');
    assert.equal(await trailColor(), orange);
    await until(s => s.target.pos.join() === '0,0,2');
    assert.ok(await page.isHidden('#drawing'));
    await draw();
    await click('reset');
    assert.equal(await trailColor(), orange);
    await until(s => !s.paused && s.autopilot && s.target.pos.join() === '0,0,2');
    assert.ok(await page.isHidden('#drawing'));
    assert.ok(await page.isEnabled('#tz'));
  });
  await t.test('После переподключения восстанавливаются настройки и пауза', async () => {
    let connection;
    await page.routeWebSocket('**/ws', ws => {
      connection = ws;
      ws.connectToServer();
    });
    await page.reload();
    await page.waitForSelector('#conn.on');
    assert.equal(await page.getAttribute('html', 'data-theme'), 'light');
    await click('theme');
    assert.equal(await page.getAttribute('html', 'data-theme'), 'dark');
    await click('pause');
    await preset('Груз 200 г по центру');
    await preset('Перелёт к точке (5, 5, 3) м');
    await preset('Мотор 1 ослаб до 60%');
    await change('speed', 4);
    await click('autopilot');
    await change('tall', 2);
    const previous = connection;
    await previous.close();
    await page.waitForSelector('#conn:not(.on)');
    await page.waitForSelector('#conn.on');
    assert.notEqual(connection, previous);
    await until(s => s.paused && !s.autopilot && near(s.mass, params.mass + 0.2)
      && s.target.pos.join() === '5,5,3' && s.health[0] === 0.6);
    await click('pause');
    await until(s => s.wind[0] === 4 && near(s.thrust[0], 1.2) && s.thrust[1] === 2);
  });
  assert.deepEqual(errors, []);
});
