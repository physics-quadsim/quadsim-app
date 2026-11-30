import GUI from 'lil-gui';

const DEG = Math.PI / 180;

export function createUI(socket, params, hooks = {}) {
  const hover = +params.hover_thrust.toFixed(3);
  const defaults = {
    autopilot: true,
    paused: false,
    follow: true,
    trail: true,
    charts: true,
    tx: 0, ty: 0, tz: 2, tyaw: 0,
    t1: hover, t2: hover, t3: hover, t4: hover, tall: hover,
    wx: 0, wy: 0, wz: 0, sigma: 0,
    gx: 0, gy: 6, gz: 0, gdur: 1.5,
    pm: 0, px: 0, py: 0, pz: -0.05,
    cx: 0, cy: 0, cz: 0,
    h1: 1, h2: 1, h3: 1, h4: 1,
  };
  const c = { ...defaults };
  const gui = new GUI({ title: params.mock ? 'Управление · MOCK' : 'Управление' });

  const send = {
    target: () => socket.send('target', { pos: [c.tx, c.ty, c.tz], yaw: c.tyaw * DEG }),
    motors: () => socket.send('set_motors', { thrust: [c.t1, c.t2, c.t3, c.t4] }),
    wind: () => socket.send('wind', { v: [c.wx, c.wy, c.wz], sigma: c.sigma }),
    gust: () => socket.send('gust', { amplitude: [c.gx, c.gy, c.gz], duration: c.gdur }),
    payload: () => {
      socket.send('payload', { mass: c.pm, position: [c.px, c.py, c.pz] });
      hooks.onPayload?.(c.pm, [c.px, c.py, c.pz]);
    },
    com: () => socket.send('com_offset', { r: [c.cx, c.cy, c.cz] }),
    health: (i) => () => socket.send('motor_health', { motor: i, health: c[`h${i}`] }),
  };

  socket.on('open', () => {
    socket.send('autopilot', { on: c.autopilot });
    socket.send('pause', { on: c.paused });
    Object.entries(send).forEach(([k, fn]) => {
      if (k === 'gust') return;
      if (k === 'health') [1, 2, 3, 4].forEach((i) => fn(i)());
      else fn();
    });
  });

  const fMode = gui.addFolder('Режим');
  const ctlAuto = fMode.add(c, 'autopilot').name('Автостабилизация').onChange((on) => {
    socket.send('autopilot', { on });
    syncManual();
  });
  const ctlPause = fMode.add(c, 'paused').name('Пауза  [Space]').onChange((on) => socket.send('pause', { on }));
  fMode.add({ reset }, 'reset').name('↺ Сброс  [R]');
  fMode.add(c, 'follow').name('Камера за дроном  [C]').onChange((on) => hooks.onFollow?.(on));
  fMode.add(c, 'trail').name('След полёта').onChange((on) => hooks.onTrail?.(on));
  fMode.add({ clear: () => hooks.onClearTrail?.() }, 'clear').name('Стереть след');
  fMode.add(c, 'charts').name('Графики  [G]').onChange((on) => hooks.onCharts?.(on));
  fMode.add({ csv: () => hooks.onCSV?.() }, 'csv').name('⤓ Скачать полёт (CSV)');

  const fTarget = gui.addFolder('Цель автопилота');
  fTarget.add(c, 'tx', -20, 20, 0.1).name('x, м (восток)').onChange(send.target);
  fTarget.add(c, 'ty', -20, 20, 0.1).name('y, м (север)').onChange(send.target);
  fTarget.add(c, 'tz', 0, 15, 0.1).name('z, м (высота)').onChange(send.target);
  fTarget.add(c, 'tyaw', -180, 180, 1).name('рыскание, °').onChange(send.target);
  fTarget.add({ hint: 'двойной клик по земле' }, 'hint').name('или').disable();

  const fManual = gui.addFolder('Ручные тяги, Н').close();
  const ctlMotors = [1, 2, 3, 4].map((i) =>
    fManual.add(c, `t${i}`, 0, params.max_thrust, 0.01).name(`T${i}`).onChange(send.motors),
  );
  const ctlAll = fManual
    .add(c, 'tall', 0, params.max_thrust, 0.01)
    .name('все вместе')
    .onChange((v) => {
      [1, 2, 3, 4].forEach((i) => (c[`t${i}`] = v));
      ctlMotors.forEach((m) => m.updateDisplay());
      send.motors();
    });
  const ctlHover = fManual.add({ hover: () => ctlAll.setValue(hover) }, 'hover').name(`= зависание (${hover} Н)`);
  function syncManual() {
    [...ctlMotors, ctlAll, ctlHover].forEach((m) => m.enable(!c.autopilot));
    if (!c.autopilot) fManual.open();
  }

  const fWind = gui.addFolder('Ветер, м/с');
  fWind.add(c, 'wx', -15, 15, 0.1).name('x (на восток)').onChange(send.wind);
  fWind.add(c, 'wy', -15, 15, 0.1).name('y (на север)').onChange(send.wind);
  fWind.add(c, 'wz', -5, 5, 0.1).name('z (вверх)').onChange(send.wind);
  fWind.add(c, 'sigma', 0, 5, 0.1).name('турбулентность σ').onChange(send.wind);
  const fGust = fWind.addFolder('Порыв «1 − cos»').close();
  fGust.add(c, 'gx', -15, 15, 0.1).name('амплитуда x');
  fGust.add(c, 'gy', -15, 15, 0.1).name('амплитуда y');
  fGust.add(c, 'gz', -5, 5, 0.1).name('амплитуда z');
  fGust.add(c, 'gdur', 0.2, 5, 0.1).name('длительность, с');
  fGust.add({ go: send.gust }, 'go').name('💨 Порыв!');

  const fPayload = gui.addFolder('Груз').close();
  fPayload.add(c, 'pm', 0, 1, 0.01).name('масса, кг').onChange(send.payload);
  fPayload.add(c, 'px', -0.2, 0.2, 0.005).name('x, м (вперёд)').onChange(send.payload);
  fPayload.add(c, 'py', -0.2, 0.2, 0.005).name('y, м (влево)').onChange(send.payload);
  fPayload.add(c, 'pz', -0.3, 0.05, 0.005).name('z, м (вверх)').onChange(send.payload);

  const fCom = gui.addFolder('Смещение центра масс, м').close();
  fCom.add(c, 'cx', -0.08, 0.08, 0.002).name('x (вперёд)').onChange(send.com);
  fCom.add(c, 'cy', -0.08, 0.08, 0.002).name('y (влево)').onChange(send.com);
  fCom.add(c, 'cz', -0.08, 0.08, 0.002).name('z (вверх)').onChange(send.com);

  const fHealth = gui.addFolder('Исправность моторов').close();
  const ctlHealth = [1, 2, 3, 4].map((i) =>
    fHealth.add(c, `h${i}`, 0, 1, 0.01).name(`мотор ${i}`).onChange(send.health(i)),
  );
  fHealth.add({ fix: () => ctlHealth.forEach((h) => h.setValue(1)) }, 'fix').name('все исправны');

  const all = () => gui.controllersRecursive();
  const ctl = (prop) => all().find((x) => x.property === prop);
  const set = (vals) => Object.entries(vals).forEach(([k, v]) => ctl(k).setValue(v));
  const fScen = gui.addFolder('Сценарии').close();
  const scenarios = {
    'Висение на 2 м': () => set({ tx: 0, ty: 0, tz: 2, tyaw: 0 }),
    'Перелёт в (5, 5, 3)': () => set({ tx: 5, ty: 5, tz: 3, tyaw: 45 }),
    'Ветер 5 м/с + турбулентность': () => set({ wx: 5, wy: 0, wz: 0, sigma: 1 }),
    'Боковой порыв 8 м/с': () => {
      set({ gx: 0, gy: 8, gz: 0, gdur: 1.5 });
      send.gust();
    },
    'Груз 300 г, смещён вперёд': () => set({ pm: 0.3, px: 0.08, py: 0, pz: -0.08 }),
    'Мотор 1 ослаб до 60%': () => set({ h1: 0.6 }),
    'Полный отказ мотора 3': () => set({ h3: 0 }),
  };
  Object.keys(scenarios).forEach((name) => fScen.add(scenarios, name));

  function reset() {
    socket.send('reset');
    const keep = { follow: c.follow, trail: c.trail, charts: c.charts };
    Object.assign(c, defaults, keep);
    all().forEach((x) => x.updateDisplay());
    syncManual();
    hooks.onPayload?.(0, [0, 0, 0]);
    hooks.onReset?.();
  }

  function setTarget(x, y) {
    c.tx = +x.toFixed(1);
    c.ty = +y.toFixed(1);
    all().forEach((x) => x.updateDisplay());
    send.target();
  }

  function sync(state) {
    if (state.autopilot !== c.autopilot) {
      c.autopilot = state.autopilot;
      ctlAuto.updateDisplay();
      syncManual();
    }
    if (state.paused !== c.paused) {
      c.paused = state.paused;
      ctlPause.updateDisplay();
    }
  }

  const actions = {
    togglePause: () => ctlPause.setValue(!c.paused),
    reset,
    toggleFollow: () => ctl('follow').setValue(!c.follow),
    toggleCharts: () => ctl('charts').setValue(!c.charts),
  };

  syncManual();
  return { gui, sync, setTarget, actions };
}
