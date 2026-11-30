import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';

const WINDOW = 20;
const REDRAW_HZ = 15;
const XYZ = ['#ff6b6b', '#3ccf8e', '#4da3ff'];
const MOTORS = ['#ff6b6b', '#ffc53d', '#3ccf8e', '#4da3ff'];

const CHARTS = [
  { title: 'Положение, м', labels: ['x', 'y', 'z'], colors: XYZ, get: (s) => s.pos },
  { title: 'Углы, °', labels: ['крен', 'тангаж', 'рыскание'], colors: XYZ, get: (s) => s.euler },
  { title: 'Скорость, м/с', labels: ['vx', 'vy', 'vz'], colors: XYZ, get: (s) => s.vel },
  { title: 'Тяги моторов, Н', labels: ['T1', 'T2', 'T3', 'T4'], colors: MOTORS, get: (s) => s.thrust },
  { title: 'Сила (мир), Н', labels: ['Fx', 'Fy', 'Fz'], colors: XYZ, get: (s) => s.force },
  { title: 'Момент (тело), Н·м', labels: ['Mx', 'My', 'Mz'], colors: XYZ, get: (s) => s.torque },
];

const AXIS = {
  stroke: '#8b95a3',
  grid: { stroke: '#222a33', width: 1 },
  ticks: { stroke: '#222a33', width: 1 },
  font: '11px system-ui, sans-serif',
};

export class Charts {
  constructor(container) {
    this.container = container;
    this.t = [];
    this.plots = CHARTS.map((spec) => {
      const el = document.createElement('div');
      el.className = 'chart';
      container.appendChild(el);
      const data = [this.t, ...spec.labels.map(() => [])];
      const plot = new uPlot(
        {
          title: spec.title,
          width: 300,
          height: 150,
          pxAlign: false,
          cursor: { drag: { x: false, y: false } },
          legend: { live: true },
          scales: {
            x: { time: false, range: (u, min, max) => [Math.max(0, max - WINDOW), Math.max(WINDOW, max)] },
          },
          axes: [{ ...AXIS, size: 28 }, { ...AXIS, size: 44 }],
          series: [
            { label: 't, с', value: (u, v) => (v == null ? '—' : v.toFixed(2)) },
            ...spec.labels.map((label, i) => ({
              label,
              stroke: spec.colors[i],
              width: 1.5,
              value: (u, v) => (v == null ? '—' : v.toFixed(2)),
            })),
          ],
        },
        data,
        el,
      );
      return { spec, el, plot, data };
    });

    this.dirty = false;
    this.timer = setInterval(() => this.redraw(), 1000 / REDRAW_HZ);
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
  }

  push(s) {
    const t = this.t;
    if (t.length && s.t < t[t.length - 1]) this.clear();
    if (t.length && s.t === t[t.length - 1]) return;
    t.push(s.t);
    for (const p of this.plots) {
      const v = p.spec.get(s);
      for (let i = 0; i < v.length; i++) p.data[i + 1].push(v[i]);
    }

    const cut = t.findIndex((x) => x >= s.t - WINDOW - 1);
    if (cut > 60) {
      t.splice(0, cut);
      for (const p of this.plots) for (let i = 1; i < p.data.length; i++) p.data[i].splice(0, cut);
    }
    this.dirty = true;
  }

  clear() {
    this.t.length = 0;
    for (const p of this.plots) for (let i = 1; i < p.data.length; i++) p.data[i].length = 0;
    this.dirty = true;
  }

  redraw() {
    if (!this.dirty || this.container.offsetParent === null) return;
    this.dirty = false;
    const last = this.t.length - 1;
    for (const p of this.plots) {
      p.plot.setData(p.data);

      if (last >= 0 && p.plot.cursor.left < 0) p.plot.setLegend({ idx: last });
    }
  }

  resize() {
    for (const p of this.plots) {
      const { clientWidth: w, clientHeight: h } = p.el;
      if (w > 0 && h > 0) p.plot.setSize({ width: w, height: Math.max(60, h - 46) });
    }
  }
}
