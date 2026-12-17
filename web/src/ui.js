import {
  createIcons, createElement, CircleHelp, Download, ChevronDown, Wind, ArrowUp,
  Maximize, Minimize, Pause, Play, RotateCcw, Eraser, X, Sun, Moon,
} from 'lucide';
import { smileRoute } from './smile.js';

const $ = (id) => document.getElementById(id);
const DEG = Math.PI / 180;
const motors = [1, 2, 3, 4];
const directions = ['На восток', 'На северо-восток', 'На север', 'На северо-запад',
  'На запад', 'На юго-запад', 'На юг', 'На юго-восток'];

export function createUI(socket, params, hooks) {
  createIcons({ icons: { CircleHelp, Download, ChevronDown, Wind, ArrowUp, Maximize, Pause, RotateCcw, Eraser, X } });
  const theme = $('theme');
  function applyTheme(light) {
    document.documentElement.dataset.theme = light ? 'light' : 'dark';
    theme.title = light ? 'Включить тёмную тему' : 'Включить светлую тему';
    theme.setAttribute('aria-label', theme.title);
    theme.replaceChildren(createElement(light ? Moon : Sun));
    hooks.onTheme(light);
  }
  applyTheme(document.documentElement.dataset.theme === 'light');
  theme.onclick = () => {
    applyTheme(document.documentElement.dataset.theme !== 'light');
    try {
      localStorage.setItem('quadsim.theme', document.documentElement.dataset.theme);
    } catch { /* В приватном режиме выбор действует до перезагрузки. */ }
  };
  const hover = +params.hover_thrust.toFixed(3);
  const defaults = {
    autopilot: true, paused: false,
    tx: 0, ty: 0, tz: 2, tyaw: 0,
    t1: hover, t2: hover, t3: hover, t4: hover, tall: hover,
    wx: 0, wy: 0, wz: 0, sigma: 0, angle: 0, speed: 0,
    gx: 0, gy: 6, gz: 0, gdur: 1.5,
    grams: 0, px: 0, py: 0, pz: -0.05,
    cx: 0, cy: 0, cz: 0,
    h1: 100, h2: 100, h3: 100, h4: 100,
  };
  const c = { ...defaults };
  let noticeTimeout;
  function notify(message) {
    $('notice').textContent = message;
    $('notice').hidden = false;
    clearTimeout(noticeTimeout);
    noticeTimeout = setTimeout(() => $('notice').hidden = true, 2800);
  }

  const send = {
    target: () => {
      leaveDrawing();
      socket.send('target', { pos: [c.tx, c.ty, c.tz], yaw: c.tyaw * DEG });
    },
    motors: () => socket.send('set_motors', { thrust: motors.map(i => c['t' + i]) }),
    wind: () => socket.send('wind', { v: [c.wx, c.wy, c.wz], sigma: c.sigma }),
    payload: () => {
      const position = [c.px, c.py, c.pz];
      socket.send('payload', { mass: c.grams / 1000, position });
      hooks.onPayload(c.grams / 1000, position);
    },
    com: () => socket.send('com_offset', { r: [c.cx, c.cy, c.cz] }),
    health: (motor) => socket.send('motor_health', { motor, health: c['h' + motor] / 100 }),
    autopilot: () => socket.send('autopilot', { on: c.autopilot }),
    pause: () => socket.send('pause', { on: c.paused }),
  };
  socket.on('open', () => {
    send.pause();
    send.motors();
    send.target();
    send.wind();
    send.payload();
    send.com();
    motors.forEach(send.health);
    send.autopilot();
    $('gust').disabled = false;
  });
  socket.on('close', () => {
    $('gust').disabled = true;
    leaveDrawing();
    latest = null;
  });
  $('gust').disabled = true;
  function gust() {
    if ($('gust').disabled) return notify('Для порыва нужна связь с сервером');
    socket.send('gust', { amplitude: [c.gx, c.gy, c.gz], duration: c.gdur });
    notify(c.paused ? 'Порыв начнётся после паузы' : 'Порыв ветра · ' + c.gdur + ' с');
  }

  // Ползунок и поле ввода используют одно значение и одни ограничения.
  const fields = {};
  function field(parent, key, title, min, max, step, unit, change, endpoints = false) {
    const el = document.createElement('div');
    el.className = 'field';
    el.innerHTML = `
      <div class="row"><label for="${key}">${title}</label>
        <span class="value"><input type="number" aria-label="${title}, ${unit}"/>${unit}</span>
      </div>
      <input type="range" id="${key}" aria-label="${title}, ${unit}"/>
      ${endpoints ? `<div class="row limits"><span>${min}</span><span>${max} ${unit}</span></div>` : ''}`;
    $(parent).append(el);
    const [number, range] = el.querySelectorAll('input');
    for (const input of [range, number]) Object.assign(input, { min, max, step });
    fields[key] = () => {
      number.value = range.value = c[key];
      range.style.setProperty('--fill', (100 * (range.valueAsNumber - min) / (range.max - min)) + '%');
    };
    range.oninput = () => {
      c[key] = range.valueAsNumber;
      fields[key]();
      change?.();
    };
    number.onchange = () => {
      if (!Number.isFinite(number.valueAsNumber)) return fields[key]();
      range.value = number.value;
      range.oninput();
    };
    number.onblur = fields[key];
    return { number, range };
  }

  field('mass', 'grams', 'Масса груза', 0, 1000, 10, 'г', send.payload, true);
  field('position', 'px', 'Вперёд (X)', -0.2, 0.2, 0.005, 'м', send.payload);
  field('position', 'py', 'Влево (Y)', -0.2, 0.2, 0.005, 'м', send.payload);
  field('position', 'pz', 'Вверх (Z)', -0.3, 0.05, 0.005, 'м', send.payload);

  const direction = $('direction');
  directions.forEach((name, i) => direction.add(new Option(name, i * 45)));
  const custom = new Option('По осям', 'custom');
  custom.disabled = true;
  direction.add(custom);
  function showWind() {
    direction.value = c.angle % 45 === 0 ? String(c.angle) : 'custom';
    $('wind-direction').style.transform = `rotate(${90 - c.angle}deg)`;
    // При вводе по осям модуль может превысить 15 м/с.
    const limit = Math.max(15, c.speed);
    speed.range.max = speed.number.max = limit;
    $('wind-speed').querySelector('.limits span:last-child').textContent = limit + ' м/с';
    fields.speed();
    fields.wx();
    fields.wy();
  }
  function fromDirection() {
    const a = c.angle * DEG;
    c.wx = +(c.speed * Math.cos(a)).toFixed(3);
    c.wy = +(c.speed * Math.sin(a)).toFixed(3);
    showWind();
    send.wind();
  }
  function fromAxes() {
    c.speed = +Math.hypot(c.wx, c.wy).toFixed(1);
    if (c.speed) c.angle = (Math.atan2(c.wy, c.wx) / DEG + 360) % 360;
    showWind();
    send.wind();
  }
  direction.onchange = () => {
    c.angle = +direction.value;
    c.speed = Math.min(15, c.speed);
    fromDirection();
  };
  const speed = field('wind-speed', 'speed', 'Скорость ветра', 0, 15, 0.1, 'м/с', fromDirection, true);
  field('wind-extra', 'sigma', 'Турбулентность σ', 0, 5, 0.1, 'м/с', send.wind);
  field('axes', 'wx', 'На восток (X)', -15, 15, 0.001, 'м/с', fromAxes);
  field('axes', 'wy', 'На север (Y)', -15, 15, 0.001, 'м/с', fromAxes);
  field('axes', 'wz', 'Вверх (Z)', -5, 5, 0.1, 'м/с', send.wind);
  field('gust-fields', 'gx', 'На восток (X)', -15, 15, 0.1, 'м/с');
  field('gust-fields', 'gy', 'На север (Y)', -15, 15, 0.1, 'м/с');
  field('gust-fields', 'gz', 'Вверх (Z)', -5, 5, 0.1, 'м/с');
  field('gust-fields', 'gdur', 'Длительность', 0.2, 5, 0.1, 'с');
  $('gust').onclick = gust;

  field('altitude', 'tz', 'Высота', 0, 15, 0.1, 'м', send.target, true);
  field('coordinates', 'tx', 'На восток (X)', -20, 20, 0.1, 'м', send.target);
  field('coordinates', 'ty', 'На север (Y)', -20, 20, 0.1, 'м', send.target);
  field('coordinates', 'tyaw', 'Рыскание', -180, 180, 1, '°', send.target);
  field('com', 'cx', 'Вперёд (X)', -0.08, 0.08, 0.002, 'м', send.com);
  field('com', 'cy', 'Влево (Y)', -0.08, 0.08, 0.002, 'м', send.com);
  field('com', 'cz', 'Вверх (Z)', -0.08, 0.08, 0.002, 'м', send.com);
  function allThrust() {
    motors.forEach(i => {
      c['t' + i] = c.tall;
      fields['t' + i]();
    });
    fields.tall();
    send.motors();
  }
  field('thrust', 'tall', 'Все моторы', 0, params.max_thrust, 0.001, 'Н', allThrust);
  motors.forEach(i => {
    field('thrust', 't' + i, 'Тяга мотора ' + i, 0, params.max_thrust, 0.001, 'Н', send.motors);
    field('health', 'h' + i, 'Мотор ' + i, 0, 100, 1, '%', () => send.health(i));
  });
  $('hover').textContent = `Зависание без груза · ${hover} Н на мотор`;
  $('hover').onclick = () => {
    c.tall = hover;
    allThrust();
  };
  $('repair').onclick = () => motors.forEach(i => {
    c['h' + i] = 100;
    fields['h' + i]();
    send.health(i);
  });

  function showMode() {
    $('autopilot').checked = c.autopilot;
    $('manual').open = !c.autopilot;
    $('manual-hint').hidden = $('manual').hidden = c.autopilot;
    $('goal-key').hidden = !c.autopilot || !!drawing;
    $('setpoint-key').hidden = !c.autopilot;
    $('pause').firstElementChild.replaceWith(createElement(c.paused ? Play : Pause));
    const action = c.paused ? 'Продолжить' : 'Пауза';
    $('pause').lastElementChild.textContent = action;
    $('pause').setAttribute('aria-label', action);
  }
  $('autopilot').onchange = () => {
    c.autopilot = $('autopilot').checked;
    leaveDrawing(true);
    showMode();
    send.autopilot();
    if (!c.autopilot) $('manual').scrollIntoView({ block: 'nearest' });
  };
  $('trail').onchange = () => {
    $('path-key').hidden = !$('trail').checked;
    hooks.onTrail($('trail').checked);
  };

  function refresh() {
    Object.values(fields).forEach(update => update());
    showWind();
    showMode();
  }

  let latest = null, drawing = null;
  function startDrawing({ redJohn }) {
    if (!latest) return notify('Дождитесь подключения к серверу');
    const [, qx, qy] = latest.quat;
    if (latest.pos[2] === 0 && 1 - 2 * (qx * qx + qy * qy) < Math.SQRT1_2) {
      return notify('Перед полётом нажмите «Сброс»');
    }
    const route = smileRoute(latest.pos, redJohn);
    drawing = { route, start: latest.t, next: 0, done: false };
    c.tz = route.center[2];
    c.tyaw = 0;
    fields.tz();
    fields.tyaw();
    c.autopilot = true;
    send.autopilot();
    $('trail').checked = true;
    $('trail').onchange();
    hooks.onClearTrail();
    hooks.onDrawing(route.center, redJohn);
    setView('fit');
    $('drawing-name').textContent = redJohn ? 'Red John' : 'Смайлик';
    $('drawing').hidden = false;
    $('drawing-stage').textContent = 'Подготовка';
    $('drawing-progress').value = 0;
    $('drawing-stop').textContent = 'Остановить';
    $('target-fields').disabled = true;
    showMode();
    if (c.paused) notify('Нажмите «Продолжить» для старта');
  }
  function hold(pos) {
    const [x, y, z] = pos.map(v => +v.toFixed(1));
    c.tx = Math.max(-20, Math.min(20, x));
    c.ty = Math.max(-20, Math.min(20, y));
    c.tz = Math.max(0, Math.min(15, z));
    c.tyaw = 0;
    socket.send('target', { pos: [c.tx, c.ty, c.tz], yaw: 0 });
    refresh();
  }
  function leaveDrawing(stop = false) {
    if (!drawing) return;
    if (stop && !drawing.done && latest) hold(latest.pos);
    drawing = null;
    hooks.onDrawing(null);
    $('drawing').hidden = true;
    $('target-fields').disabled = false;
    showMode();
  }
  $('drawing-stop').onclick = () => leaveDrawing(true);
  // Движение идёт по времени симулятора, включая паузы и медленные кадры.
  function tick(s) {
    latest = s;
    if (!drawing) return true;
    if (drawing.done) return false;
    const { route, start } = drawing;
    const t = s.t - start;
    if (t < 0 || (t > 1 && s.pos[2] === 0)) {
      leaveDrawing(true);
      notify('Полёт прерван. Нажмите «Сброс» для нового старта');
      return false;
    }
    if (s.paused || c.paused) return false;
    if (t >= route.duration) {
      drawing.done = true;
      hold([...route.sample(t).xy, route.center[2]]);
      $('drawing-progress').value = 1;
      $('drawing-stage').textContent = 'Готово';
      $('drawing-stop').textContent = 'Завершить просмотр';
      $('target-fields').disabled = false;
      return false;
    }
    const { name, draw } = route.sample(t);
    if ($('drawing-stage').textContent !== name) $('drawing-stage').textContent = name;
    $('drawing-progress').value = t / route.duration;
    if (t >= drawing.next) {
      const pos = route.command(t, s);
      socket.send('target', { pos, yaw: 0 });
      c.tx = +pos[0].toFixed(1);
      c.ty = +pos[1].toFixed(1);
      fields.tx();
      fields.ty();
      drawing.next = t + 0.05;
    }
    return draw;
  }
  const cargo = { grams: 200, px: 0, py: 0, pz: -0.05 };
  const scenarios = [
    ['Висение на 2 м', { tx: 0, ty: 0, tz: 2, tyaw: 0 }, send.target],
    ['Груз 200 г по центру', cargo, send.payload],
    ['Груз 200 г на 8 см вперёд', { ...cargo, px: 0.08 }, send.payload],
    ['Смайлик', { redJohn: false }, startDrawing],
    ['Перелёт к точке (5, 5, 3) м', { tx: 5, ty: 5, tz: 3, tyaw: 45 }, send.target],
    ['Постоянный ветер 5 м/с', { wx: 5, wy: 0, wz: 0, sigma: 0 }, fromAxes],
    ['Ветер 5 м/с с турбулентностью', { wx: 5, wy: 0, wz: 0, sigma: 1 }, fromAxes],
    ['Боковой порыв 8 м/с', { gx: 0, gy: 8, gz: 0, gdur: 1.5 }, gust],
    ['Мотор 1 ослаб до 60%', { h1: 60 }, () => send.health(1)],
    ['Отказ мотора 3', { h3: 0 }, () => send.health(3)],
    ['Смайлик Red John', { redJohn: true }, startDrawing],
  ];
  scenarios.forEach(([label], i) => $('scenario').add(new Option(label, i)));
  $('scenario').onchange = () => {
    const [label, values, apply] = scenarios[$('scenario').value];
    $('scenario').value = '';
    if (apply === startDrawing) return startDrawing(values);
    leaveDrawing(true);
    Object.assign(c, values);
    apply();
    refresh();
    if (apply !== gust) notify(label);
  };
  function setTarget(x, y) {
    const clamp = v => Math.max(-20, Math.min(20, +v.toFixed(1)));
    c.tx = clamp(x);
    c.ty = clamp(y);
    fields.tx();
    fields.ty();
    send.target();
    notify(`Цель · X ${c.tx} м · Y ${c.ty} м · Z ${c.tz} м`);
  }

  function setView(view) {
    for (const name of ['follow', 'free', 'fit']) $(name).setAttribute('aria-pressed', view === name);
    hooks.onView(view);
  }
  function expand() {
    const on = document.body.classList.toggle('expanded');
    $('expand').setAttribute('aria-pressed', on);
    $('expand').title = on ? 'Свернуть сцену (Esc)' : 'Развернуть сцену';
    $('expand').setAttribute('aria-label', $('expand').title);
    $('expand').replaceChildren(createElement(on ? Minimize : Maximize));
  }
  const actions = {
    togglePause() {
      c.paused = !c.paused;
      showMode();
      send.pause();
    },
    reset() {
      leaveDrawing();
      Object.assign(c, defaults);
      socket.send('reset');
      hooks.onPayload(0, [0, 0, 0]);
      hooks.onReset();
      refresh();
      notify('Условия полёта сброшены');
    },
    toggleFollow: () => setView($('follow').ariaPressed === 'true' ? 'free' : 'follow'),
    toggleCharts(on = $('charts').hidden) {
      $('graphs').setAttribute('aria-pressed', on);
      $('overview').setAttribute('aria-pressed', !on);
      $('charts').hidden = !on;
      $('charts').parentElement.classList.toggle('with-charts', on);
    },
  };
  $('pause').onclick = actions.togglePause;
  $('reset').onclick = actions.reset;
  $('follow').onclick = actions.toggleFollow;
  $('free').onclick = () => setView('free');
  $('fit').onclick = () => setView('fit');
  $('expand').onclick = expand;
  $('graphs').onclick = () => actions.toggleCharts(true);
  $('overview').onclick = () => actions.toggleCharts(false);
  $('erase').onclick = () => {
    leaveDrawing(true);
    hooks.onClearTrail();
  };
  $('export').onclick = hooks.onCSV;
  $('help').onclick = () => $('guide').showModal();
  window.addEventListener('keydown', (e) => {
    if ($('guide').open || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    if (e.code === 'Escape' && document.body.classList.contains('expanded')) return expand();
    if (e.target.closest?.('input:not([type=checkbox]), select') || (e.code === 'Space' && e.target.closest?.('button, summary, input[type=checkbox]'))) return;
    const act = { Space: 'togglePause', KeyR: 'reset', KeyC: 'toggleFollow', KeyG: 'toggleCharts' }[e.code];
    if (act) {
      e.preventDefault();
      actions[act]();
    }
  });
  refresh();
  return { setTarget, setView, tick };
}
