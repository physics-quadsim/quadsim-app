const $ = id => document.getElementById(id);
const fmt = (v, n = 2) => (Math.abs(v) < 0.5 * 10 ** -n ? 0 : v).toFixed(n).replace('.', ',');
const compass = ['В', 'СВ', 'С', 'СЗ', 'З', 'ЮЗ', 'Ю', 'ЮВ'];

function write(id, text) {
  const el = $(id);
  if (el.textContent !== text) el.textContent = text;
}

export function createTelemetry(socket, params) {
  $('mock').hidden = !params.mock;
  socket.on('open', () => {
    write('conn', 'На связи');
    $('conn').classList.add('on');
    $('capacity').hidden = true;
  });
  socket.on('close', ({ busy }) => {
    $('capacity').hidden = !busy;
    write('conn', busy ? 'Сервер занят' : 'Нет связи');
    $('conn').classList.remove('on');
    write('phase', busy ? 'Ожидание' : 'Нет связи');
    $('phase').classList.add('idle');
  });
  const bars = Array.from({ length: 4 }, (_, i) => {
    const bar = document.createElement('div');
    bar.innerHTML = `<span>М${i + 1}</span><b>—</b><i></i>`;
    $('bars').append(bar);
    return bar;
  });
  return (s) => {
    // Вертикальная составляющая оси тяги даёт косинус общего наклона.
    const [, qx, qy] = s.quat;
    const tipped = s.pos[2] === 0 && 1 - 2 * (qx * qx + qy * qy) < Math.SQRT1_2;
    const phase = tipped ? 'Опрокинулся' : s.pos[2] > 0.01 ? 'В полёте' : 'На земле';
    write('phase', s.paused ? 'Пауза' : phase);
    $('phase').classList.toggle('idle', s.paused || tipped);
    const ticks = Math.round(s.t * 100);
    const pad = n => String(Math.floor(n)).padStart(2, '0');
    write('timer', `${pad(ticks / 6000)}:${pad(ticks / 100 % 60)},${pad(ticks % 100)}`);
    write('mode', s.autopilot ? 'Автопилот' : 'Ручной режим');
    write('height', fmt(s.pos[2]));
    write('velocity', fmt(Math.hypot(...s.vel)));
    write('distance', s.autopilot ? fmt(Math.hypot(...s.pos.map((v, i) => v - s.target.pos[i]))) : '—');
    write('weight', fmt(s.mass, 3));
    write('x', fmt(s.pos[0]) + ' м');
    write('y', fmt(s.pos[1]) + ' м');
    ['roll', 'pitch', 'yaw'].forEach((id, i) => write(id, fmt(s.euler[i], 1) + '°'));
    const [x, y] = s.wind;
    const dir = Math.hypot(x, y) < 0.05 ? '' : ' → ' + compass[Math.round(Math.atan2(y, x) / (Math.PI / 4) + 8) % 8];
    write('air', fmt(Math.hypot(...s.wind), 1) + ' м/с' + dir);
    bars.forEach((bar, i) => {
      bar.classList.toggle('bad', s.health[i] < 1);
      bar.title = `Мотор ${i + 1} · ${fmt(s.thrust[i])} Н · исправность ${fmt(s.health[i] * 100, 0)}%`;
      bar.style.setProperty('--pct', Math.min(100, 100 * s.thrust[i] / params.max_thrust) + '%');
      bar.querySelector('b').textContent = fmt(s.thrust[i]);
    });
  };
}
