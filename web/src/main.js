import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

import './style.css';
import { Charts } from './charts.js';
import { setQuat, setVec, toPhys, vec } from './coords.js';
import { createDrone } from './drone.js';
import { Recorder } from './recorder.js';
import { Socket } from './socket.js';
import { createUI } from './ui.js';

const params = await fetch('/api/params').then((r) => r.json());

const viewport = document.getElementById('viewport');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
viewport.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xbcd3e6);
scene.fog = new THREE.Fog(0xbcd3e6, 40, 120);
scene.add(new THREE.HemisphereLight(0xffffff, 0x556644, 2.0));

const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 40 });
sun.shadow.bias = -0.0005;
const SUN_OFFSET = new THREE.Vector3(6, 14, 4);
scene.add(sun, sun.target);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(400, 400),
  new THREE.MeshStandardMaterial({ color: 0x7a9b6a, roughness: 1 }),
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const grid = new THREE.GridHelper(40, 40, 0x4a6040, 0x5f7a52);
grid.position.y = 0.002;
scene.add(grid);
scene.add(makeCompass());

const camera = new THREE.PerspectiveCamera(55, 1, 0.05, 500);
camera.position.set(-1.8, 1.3, 2.0);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.1, 0);
controls.enableDamping = true;

const drone = createDrone(params);
scene.add(drone.group);

const TRAIL_MAX = 6000;
const trailPos = new Float32Array(TRAIL_MAX * 3);
const trailGeom = new THREE.BufferGeometry();
trailGeom.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
trailGeom.setDrawRange(0, 0);
const trail = new THREE.Line(trailGeom, new THREE.LineBasicMaterial({ color: 0xff7a1a }));
trail.frustumCulled = false;
scene.add(trail);
let trailN = 0;
const lastTrail = new THREE.Vector3(Infinity, 0, 0);

function pushTrail(p) {
  if (p.distanceToSquared(lastTrail) < 0.02 * 0.02) return;
  lastTrail.copy(p);
  if (trailN === TRAIL_MAX) {
    trailPos.copyWithin(0, 3);
    trailN--;
  }
  trailPos.set([p.x, p.y, p.z], trailN * 3);
  trailN++;
  trailGeom.setDrawRange(0, trailN);
  trailGeom.attributes.position.needsUpdate = true;
}

function clearTrail() {
  trailN = 0;
  lastTrail.set(Infinity, 0, 0);
  trailGeom.setDrawRange(0, 0);
}

const targetMarker = new THREE.Group();
{
  const m = new THREE.MeshBasicMaterial({ color: 0x00b3ff, transparent: true, opacity: 0.85 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.012, 8, 48), m);
  ring.rotation.x = Math.PI / 2;
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 8), m);
  const yaw = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 0.4, 0x00b3ff, 0.08, 0.05);
  targetMarker.add(ring, dot, yaw);
}
const targetPole = makeDashedPole(0x00b3ff);
scene.add(targetMarker, targetPole);

const heightPole = makeDashedPole(0x333333);
scene.add(heightPole);
const windArrow = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 1, 0x2f6bff, 0.15, 0.08);
scene.add(windArrow);

const socket = new Socket('/ws');
const charts = new Charts(document.getElementById('charts'));
const recorder = new Recorder();

let follow = true;
const ui = createUI(socket, params, {
  onFollow: (on) => (follow = on),
  onTrail: (on) => (trail.visible = on),
  onClearTrail: clearTrail,
  onCharts: (on) => document.body.classList.toggle('no-charts', !on),
  onCSV: () => recorder.download(),
  onPayload: (mass, position) => drone.setPayload(mass, position),
  onReset: () => {
    clearTrail();
    charts.clear();
    recorder.clear();
  },
});

const conn = document.getElementById('conn');
socket.on('open', () => {
  conn.textContent = 'online';
  conn.className = 'conn on';
});
socket.on('close', () => {
  conn.textContent = 'нет связи';
  conn.className = 'conn off';
});
if (params.mock) document.getElementById('mock').hidden = false;

let latest = null;
let prevT = -1;
socket.on('state', (s) => {
  if (s.t < prevT) {
    clearTrail();
    recorder.clear();
  }
  prevT = s.t;
  latest = s;
  ui.sync(s);
  charts.push(s);
  recorder.push(s);
});

const hud = document.getElementById('hud-body');
const f = (v, n = 2) => (Math.abs(v) < 0.5 * 10 ** -n ? 0 : v).toFixed(n);
const norm = (a) => Math.hypot(...a);
const compass = (v) => {
  if (Math.hypot(v[0], v[1]) < 0.05) return '';
  const names = ['В', 'СВ', 'С', 'СЗ', 'З', 'ЮЗ', 'Ю', 'ЮВ'];
  return '→ ' + names[Math.round(Math.atan2(v[1], v[0]) / (Math.PI / 4) + 8) % 8];
};
function updateHud(s) {
  const bars = s.thrust
    .map((t, i) => {
      const h = s.health[i];
      const pct = Math.min(100, (t / params.max_thrust) * 100);
      return `<div class="bar ${h < 1 ? 'bad' : ''}" title="мотор ${i + 1}: ${f(t)} Н, исправность ${f(h * 100, 0)}%">
        <i style="height:${pct}%"></i><b>${i + 1}</b></div>`;
    })
    .join('');
  hud.innerHTML = `
    <div><span>время</span><span>${f(s.t)} с${s.paused ? ' <em>пауза</em>' : ''}</span></div>
    <div><span>режим</span><span>${s.autopilot ? 'автопилот' : 'ручной'}</span></div>
    <div><span>высота</span><span>${f(s.pos[2])} м</span></div>
    <div><span>x, y</span><span>${f(s.pos[0])}, ${f(s.pos[1])} м</span></div>
    <div><span>скорость</span><span>${f(norm(s.vel))} м/с</span></div>
    <div><span>крен / тангаж</span><span>${f(s.euler[0], 1)}° / ${f(s.euler[1], 1)}°</span></div>
    <div><span>рыскание</span><span>${f(s.euler[2], 1)}°</span></div>
    <div><span>ветер</span><span>${f(norm(s.wind), 1)} м/с ${compass(s.wind)}</span></div>
    <div><span>масса</span><span>${f(s.mass, 3)} кг</span></div>
    <div class="bars">${bars}</div>`;
}

const raycaster = new THREE.Raycaster();
renderer.domElement.addEventListener('dblclick', (e) => {
  const r = renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObject(ground)[0];
  if (hit) {
    const [x, y] = toPhys(hit.point);
    ui.setTarget(x, y);
  }
});

window.addEventListener('keydown', (e) => {
  if (e.target.closest?.('.lil-gui') || e.metaKey || e.ctrlKey) return;
  const act = { Space: 'togglePause', KeyR: 'reset', KeyC: 'toggleFollow', KeyG: 'toggleCharts' }[e.code];
  if (act) {
    e.preventDefault();
    ui.actions[act]();
  }
});

const tmp = new THREE.Vector3();
const prevDrone = new THREE.Vector3();
let lastFrame = performance.now();
function frame() {
  const now = performance.now();
  const dt = Math.min((now - lastFrame) / 1000, 0.1);
  lastFrame = now;
  if (latest) {
    const s = latest;
    prevDrone.copy(drone.group.position);
    setVec(drone.group.position, s.pos);
    setQuat(drone.group.quaternion, s.quat);
    drone.update(s, dt);
    if (trail.visible) pushTrail(drone.group.position);

    setVec(targetMarker.position, s.target.pos);
    targetMarker.rotation.y = s.target.yaw;
    targetMarker.visible = targetPole.visible = s.autopilot;
    setPole(targetPole, targetMarker.position);

    setPole(heightPole, drone.group.position);

    const w = vec(s.wind);
    const wl = w.length();
    windArrow.visible = wl > 0.05;
    if (windArrow.visible) {
      windArrow.position.copy(drone.group.position).add(tmp.set(0, 0.6, 0)).addScaledVector(w, -0.5 * Math.min(0.12 * wl, 1.5) / wl);
      windArrow.setDirection(w.clone().divideScalar(wl));
      windArrow.setLength(Math.min(0.12 * wl, 1.5) + 0.15, 0.15, 0.08);
    }

    if (follow) {
      tmp.subVectors(drone.group.position, controls.target);
      controls.target.add(tmp);
      camera.position.add(tmp);
    }

    sun.target.position.copy(drone.group.position);
    sun.position.copy(drone.group.position).add(SUN_OFFSET);

    updateHud(s);
  }
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

function resize() {
  const { clientWidth: w, clientHeight: h } = viewport;
  if (!w || !h) return;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(viewport);
resize();
frame();

function makeDashedPole(color) {
  const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 1, 0)]);
  const line = new THREE.Line(g, new THREE.LineDashedMaterial({ color, dashSize: 0.08, gapSize: 0.06, transparent: true, opacity: 0.6 }));
  line.frustumCulled = false;
  return line;
}

function setPole(line, top) {
  const p = line.geometry.attributes.position;
  p.setXYZ(0, top.x, 0, top.z);
  p.setXYZ(1, top.x, top.y, top.z);
  p.needsUpdate = true;
  line.computeLineDistances();
}

function makeCompass() {
  const g = new THREE.Group();
  for (const [text, p] of [['В +x', [21, 0, 0]], ['С +y', [0, 21, 0]], ['З', [-21, 0, 0]], ['Ю', [0, -21, 0]]]) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 96;
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'rgba(30,40,30,0.75)';
    ctx.font = 'bold 64px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 50);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c) }));
    s.scale.set(2.4, 0.9, 1);
    setVec(s.position, p).y = 0.6;
    g.add(s);
  }
  return g;
}
