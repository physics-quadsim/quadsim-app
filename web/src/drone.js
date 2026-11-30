import * as THREE from 'three';

import { setVec, vec } from './coords.js';

const PROP_R = 0.115;
const ARROW_MAX = 0.45;
const SPIN_MAX = 45;
const C = {
  frame: 0x2b3038,
  arm: 0x3a414b,
  motor: 0x8a929c,
  front: 0xe04848,
  rear: 0xdfe3e8,
  thrust: 0xffc53d,
  dead: 0xff3b3b,
  com: 0xd946ef,
  payload: 0xc2853d,
};

function mat(color, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.2, ...extra });
}

function shadowed(mesh) {
  mesh.castShadow = true;
  return mesh;
}

function makeProp(color) {
  const prop = new THREE.Group();
  const bladeMat = mat(color, { roughness: 0.4 });
  for (const sign of [1, -1]) {
    const blade = shadowed(new THREE.Mesh(new THREE.BoxGeometry(PROP_R, 0.004, 0.02), bladeMat));
    blade.position.x = (sign * PROP_R) / 2;
    blade.rotation.x = sign * 0.25;
    prop.add(blade);
  }

  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(PROP_R, 32),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }),
  );
  disc.rotation.x = -Math.PI / 2;
  prop.add(disc);
  return { prop, disc };
}

export function createDrone(params) {
  const group = new THREE.Group();
  const d = params.arm / Math.SQRT2;

  const body = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.04, 0.11), mat(C.frame)));
  group.add(body);
  const top = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.02, 0.07), mat(0x1c2026)));
  top.position.y = 0.03;
  group.add(top);

  const nose = shadowed(new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.06, 12), mat(C.front)));
  nose.rotation.z = -Math.PI / 2;
  nose.position.set(0.095, 0, 0);
  group.add(nose);

  const motors = params.motor_layout.map(([lx, ly, spin], i) => {
    const pos = vec([lx * d, ly * d, 0]);
    const len = Math.hypot(pos.x, pos.z);

    const arm = shadowed(new THREE.Mesh(new THREE.BoxGeometry(len, 0.016, 0.022), mat(C.arm)));
    arm.position.set(pos.x / 2, 0, pos.z / 2);
    arm.rotation.y = Math.atan2(-pos.z, pos.x);
    group.add(arm);

    const motorMat = mat(C.motor, { emissive: C.dead, emissiveIntensity: 0 });
    const motor = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.032, 16), motorMat));
    motor.position.set(pos.x, 0.02, pos.z);
    group.add(motor);

    const front = lx > 0;
    const { prop, disc } = makeProp(front ? C.front : C.rear);
    prop.position.set(pos.x, 0.04, pos.z);
    group.add(prop);

    const arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(pos.x, 0.045, pos.z), 0.1, C.thrust, 0.05, 0.03);
    group.add(arrow);

    const label = makeLabel(String(i + 1));
    label.position.set(pos.x * 1.25, 0.08, pos.z * 1.25);
    group.add(label);

    return { spin, prop, disc, arrow, motorMat, angle: Math.random() * Math.PI };
  });

  const com = new THREE.Mesh(
    new THREE.SphereGeometry(0.014, 16, 12),
    new THREE.MeshBasicMaterial({ color: C.com, depthTest: false, transparent: true }),
  );
  com.renderOrder = 10;
  group.add(com);

  const payload = new THREE.Group();
  const box = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.06), mat(C.payload)));
  payload.add(box);
  const stringGeom = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const string = new THREE.Line(stringGeom, new THREE.LineBasicMaterial({ color: 0x222222 }));
  payload.visible = false;
  group.add(payload, string);

  function setPayload(mass, position) {
    payload.visible = string.visible = mass > 0;
    if (!payload.visible) return;
    setVec(box.position, position);
    const s = Math.cbrt(Math.max(mass, 0.05) / 0.3);
    box.scale.setScalar(s);
    box.position.y -= 0.025 * s;
    const p = stringGeom.attributes.position;
    p.setXYZ(0, box.position.x, Math.max(box.position.y + 0.025 * s, -0.02), box.position.z);
    p.setXYZ(1, box.position.x, box.position.y + 0.025 * s, box.position.z);
    p.needsUpdate = true;
  }

  function update(state, dt) {
    const tMax = params.max_thrust;
    motors.forEach((m, i) => {
      const t = state.thrust[i] ?? 0;
      const k = Math.min(t / tMax, 1);
      const h = state.health[i] ?? 1;
      if (!state.paused) m.angle += m.spin * SPIN_MAX * k * dt;
      m.prop.rotation.y = m.angle;
      m.disc.material.opacity = 0.35 * k;
      m.arrow.visible = t > 0.02;
      m.arrow.setLength(0.03 + ARROW_MAX * k, 0.05, 0.03);
      m.arrow.setColor(h < 1 ? C.dead : C.thrust);
      m.motorMat.emissiveIntensity = (1 - h) * 1.5;
    });
    setVec(com.position, state.com);
  }

  return { group, update, setPayload };
}

function makeLabel(text) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(18,22,28,0.8)';
  g.beginPath();
  g.arc(32, 32, 28, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#fff';
  g.font = 'bold 36px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 32, 34);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
  sprite.scale.setScalar(0.06);
  sprite.renderOrder = 11;
  return sprite;
}
