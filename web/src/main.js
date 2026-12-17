import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

import './style.css';
import { createEnvironment } from './environment.js';
import { createTelemetry } from './telemetry.js';
import { Charts } from './charts.js';
import { setVec, toPhys, vec } from './coords.js';
import { createDrone } from './drone.js';
import { Recorder } from './recorder.js';
import { Socket } from './socket.js';
import { createUI } from './ui.js';

const params = await fetch('/api/params').then((r) => r.json());

const viewport = document.getElementById('viewport');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
viewport.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const { sun, ground, scenery, setTheme } = createEnvironment(scene);
const SUN_OFFSET = new THREE.Vector3(6, 14, 4);
const directions = makeCompass();
scene.add(directions);

const camera = new THREE.PerspectiveCamera(49, 1, 0.02, 500);
const home = new THREE.Vector3(0.44, 0.215, 0.89);
camera.position.copy(home);
const controls = new OrbitControls(camera, renderer.domElement);
controls.minDistance = 0.34;
controls.maxDistance = 110;
controls.maxPolarAngle = Math.PI / 2 - 0.01;
controls.enableDamping = true;

const drone = createDrone(params);
scene.add(drone.group);

const TRAIL_MAX = 6000;
const trailGeom = new LineGeometry();
trailGeom.setPositions(new Float32Array(TRAIL_MAX * 3));
const segments = trailGeom.attributes.instanceStart.data;
const trail = new Line2(trailGeom, new LineMaterial({ color: 0xff8549, linewidth: 3 }));
trail.frustumCulled = false;
scene.add(trail);
const bounds = new THREE.Box3();
const lastTrail = new THREE.Vector3();
const firstTrail = new THREE.Vector3();
const startLabel = document.getElementById('start-label');
const targetLabel = document.getElementById('target-label');
let penDown = false;
let drawingCenter = null;

function updateTrailColor() {
  trail.material.color.set(getComputedStyle(viewport).getPropertyValue('--trail').trim());
}

function clearTrail() {
  trailGeom.instanceCount = 0;
  penDown = false;
  bounds.makeEmpty();
}
clearTrail();

function pushTrail(p) {
  if (bounds.isEmpty()) {
    firstTrail.copy(p);
    startLabel.textContent = p.length() < 0.02 ? 'Старт' : 'Начало следа';
  } else if (penDown) {
    if (p.distanceToSquared(lastTrail) < 0.02 ** 2) return;
    if (trailGeom.instanceCount === TRAIL_MAX - 1) {
      segments.array.copyWithin(0, 6);
      trailGeom.instanceCount--;
      bounds.setFromArray(segments.array);
      firstTrail.fromArray(segments.array);
      startLabel.textContent = 'Начало следа';
    }
    const offset = trailGeom.instanceCount++ * 6;
    lastTrail.toArray(segments.array, offset);
    p.toArray(segments.array, offset + 3);
    segments.needsUpdate = true;
  }
  bounds.expandByPoint(p);
  lastTrail.copy(p);
  penDown = true;
}

const targetMarker = new THREE.Group();
const targetMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85 });
const ring = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.0013, 8, 128), targetMaterial);
ring.rotation.x = Math.PI / 2;
const dot = new THREE.Mesh(new THREE.SphereGeometry(0.012, 12, 8), targetMaterial);
const yaw = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 0.37, 0x72afff, 0.055, 0.035);
targetMarker.add(ring, dot, yaw);
const targetPole = makeDashedPole(0x72afff);
scene.add(targetMarker, targetPole);

const heightPole = makeDashedPole(0xb7c9d6);
scene.add(heightPole);
const windArrow = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 1, 0x62d9ef, 0.15, 0.08);
const windShaft = new THREE.Mesh(
  new THREE.CylinderGeometry(0.003, 0.003, 1, 12).translate(0, 0.5, 0),
  windArrow.cone.material,
);
windArrow.line.visible = false;
windArrow.add(windShaft);
scene.add(windArrow);

const socket = new Socket('/ws');
const charts = new Charts(document.getElementById('charts'), document.getElementById('history-plot'));
const recorder = new Recorder();

const updateTelemetry = createTelemetry(socket, params);
const compass = document.getElementById('compass');
let view = 'follow';
const ui = createUI(socket, params, {
  onTheme(light) {
    setTheme(light);
    charts.updateTheme();
    const style = getComputedStyle(document.documentElement);
    const color = key => new THREE.Color(style.getPropertyValue('--' + key).trim());
    updateTrailColor();
    const goal = color('goal');
    targetMaterial.color.copy(goal);
    yaw.setColor(goal);
    targetPole.material.color.copy(goal);
    heightPole.material.color.set(light ? 0x4c647a : 0xb7c9d6);
    windArrow.setColor(color('wind'));
    drone.setThrustColor(color('lift'));
    directions.children.forEach(s => s.material.color.set(light ? 0x2d4d69 : 0xffffff));
  },
  onView: (mode) => {
    view = mode;
    if (view === 'follow') {
      controls.target.copy(drone.group.position);
      camera.position.copy(home).add(controls.target);
    }
  },
  onTrail: (on) => (trail.visible = on),
  onDrawing(center, redJohn = false) {
    drawingCenter = center ? vec(center) : null;
    viewport.classList.toggle('red-john', redJohn);
    updateTrailColor();
    trail.material.linewidth = center ? 5 : 3;
    penDown = false;
  },
  onClearTrail: clearTrail,
  onCSV: () => recorder.download(),
  onPayload: drone.setPayload,
  onReset: () => {
    clearTrail();
    charts.clear();
    recorder.clear();
  },
});
controls.addEventListener('start', () => {
  if (view === 'fit') ui.setView('free');
});
renderer.domElement.addEventListener('pointerdown', e => {
  if (e.button === 2) ui.setView('free');
});

let latest = null;
const sample = new THREE.Vector3();
socket.on('state', (s) => {
  if (latest && s.t < latest.t) {
    clearTrail();
    recorder.clear();
  }
  latest = s;
  const draw = ui.tick(s);
  if (draw && (trail.visible || drawingCenter)) pushTrail(setVec(sample, s.pos));
  else penDown = false;
  updateTelemetry(s);
  charts.push(s);
  recorder.push(s);
});

const raycaster = new THREE.Raycaster();
renderer.domElement.addEventListener('dblclick', (e) => {
  const r = renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObject(ground, false)[0];
  if (hit) {
    const [x, y] = toPhys(hit.point);
    ui.setTarget(x, y);
  }
});

const tmp = new THREE.Vector3();
const framing = new THREE.Box3();
const direction = new THREE.Vector3(0.35, 0.6, 1).normalize();
function trackFlight() {
  if (view === 'follow') {
    tmp.subVectors(drone.group.position, controls.target);
    controls.target.add(tmp);
    camera.position.add(tmp);
  } else if (view === 'fit' && drawingCenter) {
    // Вид сверху с севером вверху. Оставляем место под кнопками и над легендой.
    const height = viewport.clientHeight;
    const scale = Math.max(0.55, 1 - 110 / Math.max(1, height));
    const distance = Math.max(4.3 / scale, 4.65 / camera.aspect) / Math.tan(camera.fov * Math.PI / 360);
    controls.target.copy(drawingCenter);
    controls.target.z += 0.42;
    camera.position.copy(controls.target).add(tmp.set(0, distance, 0.001));
  } else if (view === 'fit') {
    framing.copy(bounds).expandByPoint(drone.group.position);
    if (targetMarker.visible) framing.expandByPoint(targetMarker.position);
    framing.getCenter(controls.target);
    const radius = framing.getSize(tmp).length() / 2 + 0.35;
    const halfAngle = Math.atan(Math.tan(camera.fov * Math.PI / 360) * Math.min(camera.aspect, 1));
    camera.position.copy(controls.target).addScaledVector(direction, radius / Math.sin(halfAngle));
  }
}

function placeLabel(label, point, visible) {
  label.hidden = !visible;
  if (!visible) return;
  tmp.copy(point).project(camera);
  label.style.left = (1 + tmp.x) * 50 + '%';
  label.style.top = (1 - tmp.y) * 50 + '%';
}

let lastFrame = performance.now();
function frame() {
  const now = performance.now();
  const dt = Math.min((now - lastFrame) / 1000, 0.1);
  lastFrame = now;
  if (latest) {
    const s = latest;
    drone.update(s, dt);

    setVec(targetMarker.position, s.target.pos);
    targetMarker.rotation.y = s.target.yaw;
    targetMarker.visible = targetPole.visible = s.autopilot && !drawingCenter;
    setPole(targetPole, targetMarker.position);

    heightPole.visible = s.pos[2] > 0;
    if (heightPole.visible) setPole(heightPole, drone.group.position);

    const w = vec(s.wind);
    const wl = w.length();
    windArrow.visible = wl > 0.05;
    if (windArrow.visible) {
      windArrow.position.copy(drone.group.position).add(tmp.set(0, 0.335, 0)).addScaledVector(w, -0.5 * Math.min(0.09 * wl, 0.95) / wl);
      windArrow.setDirection(w.clone().divideScalar(wl));
      windArrow.setLength(Math.min(0.09 * wl, 0.95) + 0.1, 0.08, 0.045);
      windShaft.scale.y = windArrow.line.scale.y;
    }

    trackFlight();
    sun.target.position.copy(drone.group.position);
    sun.position.copy(drone.group.position).add(SUN_OFFSET);
  }
  controls.update();
  // При сносе цель может оказаться прямо перед камерой и перекрыть коптер.
  const depth = -tmp.copy(targetMarker.position).applyMatrix4(camera.matrixWorldInverse).z;
  targetMarker.scale.setScalar(THREE.MathUtils.smoothstep(depth, 0, 1));
  placeLabel(startLabel, firstTrail, view === 'fit' && !drawingCenter && trail.visible && trailGeom.instanceCount > 0);
  placeLabel(targetLabel, targetMarker.position, view === 'fit' && targetMarker.visible);
  compass.style.setProperty('--north', controls.getAzimuthalAngle() + 'rad');
  compass.style.transform = 'rotate(var(--north))';
  scenery.position.set(camera.position.x, 0, camera.position.z);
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
    ctx.fillStyle = 'rgba(240,249,255,0.9)';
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
