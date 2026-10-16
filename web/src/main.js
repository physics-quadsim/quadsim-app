// Точка входа: сцена + подключение к серверу.
// TODO(визуализация): след полёта, маркер цели, стрелка ветра, камера за дроном, свет/тени.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

import './style.css';
import { Charts } from './charts.js';
import { setQuat, setVec } from './coords.js';
import { createDrone } from './drone.js';
import { Socket } from './socket.js';
import { createUI } from './ui.js';

const params = await fetch('/api/params').then((r) => r.json());

// ---------- сцена ----------
const viewport = document.getElementById('viewport');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
viewport.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xbcd3e6);
scene.add(new THREE.HemisphereLight(0xffffff, 0x556644, 2.5));
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(200, 200),
  new THREE.MeshStandardMaterial({ color: 0x7a9b6a }),
);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);
const grid = new THREE.GridHelper(40, 40, 0x4a6040, 0x5f7a52);
grid.position.y = 0.002;
scene.add(grid);

const camera = new THREE.PerspectiveCamera(55, 1, 0.05, 500);
camera.position.set(-3, 2.5, 3.5);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.5, 0);

const drone = createDrone(params);
scene.add(drone.group);

// ---------- данные ----------
const socket = new Socket('/ws');
const charts = new Charts(document.getElementById('charts'));
createUI(socket, params);

const conn = document.getElementById('conn');
socket.on('open', () => { conn.textContent = 'online'; conn.className = 'conn on'; });
socket.on('close', () => { conn.textContent = 'нет связи'; conn.className = 'conn off'; });

let latest = null;
socket.on('state', (s) => {
  latest = s;
  charts.push(s);
});

// TODO(визуализация): нормальный HUD — сейчас просто сырые значения
const hud = document.getElementById('hud-body');
const fmt = (a) => a.map((v) => v.toFixed(2)).join(', ');
function updateHud(s) {
  hud.innerHTML = `
    <div><span>t</span><span>${s.t.toFixed(2)} с</span></div>
    <div><span>pos</span><span>${fmt(s.pos)}</span></div>
    <div><span>quat</span><span>${fmt(s.quat)}</span></div>
    <div><span>thrust</span><span>${fmt(s.thrust)}</span></div>
    <div><span>режим</span><span>${s.autopilot ? 'автопилот' : 'ручной'}</span></div>`;
}

// ---------- рендер ----------
let lastFrame = performance.now();
function frame() {
  const now = performance.now();
  const dt = (now - lastFrame) / 1000;
  lastFrame = now;
  if (latest) {
    setVec(drone.group.position, latest.pos);
    setQuat(drone.group.quaternion, latest.quat);
    drone.update(latest, dt);
    updateHud(latest);
  }
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

function resize() {
  const { clientWidth: w, clientHeight: h } = viewport;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();
frame();
