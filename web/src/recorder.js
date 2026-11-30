const COLS = [
  't', 'x', 'y', 'z', 'vx', 'vy', 'vz', 'qw', 'qx', 'qy', 'qz', 'roll_deg', 'pitch_deg', 'yaw_deg',
  'p', 'q', 'r', 'T1', 'T2', 'T3', 'T4', 'h1', 'h2', 'h3', 'h4', 'Fx', 'Fy', 'Fz', 'Mx', 'My', 'Mz',
  'wind_x', 'wind_y', 'wind_z', 'mass', 'com_x', 'com_y', 'com_z', 'autopilot',
  'target_x', 'target_y', 'target_z', 'target_yaw',
];
const MAX_ROWS = 60 * 60 * 30;

export class Recorder {
  constructor() {
    this.rows = [];
  }

  push(s) {
    const last = this.rows[this.rows.length - 1];
    if (last && last[0] === s.t) return;
    if (this.rows.length >= MAX_ROWS) this.rows.shift();
    this.rows.push([
      s.t, ...s.pos, ...s.vel, ...s.quat, ...s.euler, ...s.omega, ...s.thrust, ...s.health,
      ...s.force, ...s.torque, ...s.wind, s.mass, ...s.com, s.autopilot ? 1 : 0,
      ...s.target.pos, s.target.yaw,
    ]);
  }

  clear() {
    this.rows = [];
  }

  download() {
    const fmt = (v) => (typeof v === 'number' ? +v.toPrecision(7) : v);
    const csv = [COLS.join(','), ...this.rows.map((r) => r.map(fmt).join(','))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `quadsim-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }
}
