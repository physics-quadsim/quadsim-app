import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';

const WINDOW = 20;
const REDRAW_HZ = 15;
const XYZ = ['#ff8065', '#6ed5b3', '#72afff'];
const MOTORS = ['#ff8065', '#f6c65a', '#6ed5b3', '#72afff'];

const CHARTS = [
  { title: 'Положение, м', labels: ['x', 'y', 'z'], colors: XYZ, get: (s) => s.pos },
  { title: 'Углы, °', labels: ['крен', 'тангаж', 'рыскание'], colors: XYZ, get: (s) => s.euler },
  { title: 'Скорость, м/с', labels: ['vx', 'vy', 'vz'], colors: XYZ, get: (s) => s.vel },
  { title: 'Тяги моторов, Н', labels: ['T1', 'T2', 'T3', 'T4'], colors: MOTORS, get: (s) => s.thrust },
  { title: 'Сила (мир), Н', labels: ['Fx', 'Fy', 'Fz'], colors: XYZ, get: (s) => s.force },
  { title: 'Момент (тело), Н·м', labels: ['Mx', 'My', 'Mz'], colors: XYZ, get: (s) => s.torque },
];

const ALTITUDE = {
  labels: ['Высота', 'Задано'], colors: ['#ff8549', '#72afff'],
  get: (s) => [s.pos[2], s.autopilot ? s.target.pos[2] : null],
};

const AXIS = {
  stroke: '#adb9c4',
  grid: { stroke: '#343c46', width: 1 },
  ticks: { stroke: '#343c46', width: 1 },
  font: '11px system-ui, sans-serif',
};

export class Charts {
  constructor(container, history) {
    this.t = [];
    this.plots = [...CHARTS, ALTITUDE].map((spec) => {
      const compact = spec === ALTITUDE;
      const el = compact ? history : document.createElement('div');
      if (!compact) {
        el.className = 'chart';
        container.appendChild(el);
      }
      const data = [this.t, ...spec.labels.map(() => [])];
      const plot = new uPlot(
        {
          title: spec.title,
          width: 300,
          height: 150,
          pxAlign: false,
          cursor: { drag: { x: false, y: false } },
          legend: { show: !compact, live: true },
          scales: {
            y: compact ? { range: (u, min, max) => [Math.min(0, Math.floor(min)), Math.max(1, Math.ceil(max * 1.05))] } : {},
            x: { time: false, range: (u, min, max) => [Math.max(0, max - WINDOW), Math.max(WINDOW, max)] },
          },
          axes: [
            { ...AXIS, size: 29 },
            { ...AXIS, size: compact ? 31 : 44, space: 23 },
          ],
          series: [
            { label: 't, с', value: (u, v) => (v == null ? '—' : v.toFixed(2)) },
            ...spec.labels.map((label, i) => ({
              label,
              stroke: spec.colors[i],
              width: 1.5,
              dash: compact && i === 1 ? [5, 4] : [],
              value: (u, v) => (v == null ? '—' : v.toFixed(2)),
            })),
          ],
        },
        data,
        el,
      );
      return { spec, el, plot, data };
    });

    this.timer = setInterval(() => this.redraw(), 1000 / REDRAW_HZ);
    const observer = new ResizeObserver(() => this.resize());
    observer.observe(container);
    observer.observe(history);
    this.resize();
  }

  push(s) {
    const t = this.t;
    if (t.length && s.t < t[t.length - 1]) this.clear();
    if (t.length && s.t === t[t.length - 1]) return;
    t.push(s.t);
    for (const p of this.plots) {
      p.dirty = true;
      const v = p.spec.get(s);
      for (let i = 0; i < v.length; i++) p.data[i + 1].push(v[i]);
    }

    const cut = t.findIndex((x) => x >= s.t - WINDOW - 1);
    if (cut > 60) {
      t.splice(0, cut);
      for (const p of this.plots) for (let i = 1; i < p.data.length; i++) p.data[i].splice(0, cut);
    }
  }

  clear() {
    this.t.length = 0;
    for (const p of this.plots) {
      for (let i = 1; i < p.data.length; i++) p.data[i].length = 0;
      p.dirty = true;
    }
  }

  redraw() {
    const last = this.t.length - 1;
    for (const p of this.plots) {
      if (!p.dirty || p.el.offsetParent === null) continue;
      p.dirty = false;
      p.plot.setData(p.data);

      if (p.spec !== ALTITUDE && last >= 0 && p.plot.cursor.left < 0) p.plot.setLegend({ idx: last });
    }
  }

  resize() {
    for (const p of this.plots) {
      const { clientWidth: w, clientHeight: h } = p.el;
      if (w > 0 && h > 0) p.plot.setSize({ width: w, height: p.spec === ALTITUDE ? h : Math.max(60, h - 70) });
    }
  }
}
