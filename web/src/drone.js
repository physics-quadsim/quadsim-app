import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

import { setQuat, setVec, vec } from './coords.js';

const PROP_R = 0.115;
const ARROW_MAX = 0.32;
const SPIN_MAX = 45;
const C = {
  frame: 0x182338,
  arm: 0x283345,
  motor: 0x465269,
  front: 0xf35422,
  rear: 0xc8d3df,
  thrust: 0xffce54,
  dead: 0xff3b3b,
  com: 0xde64ff,
  payload: 0xff962e,
};

function mat(color, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.2, ...extra });
}

function shadowed(mesh) {
  mesh.castShadow = true;
  return mesh;
}

function block(parent, size, pos, color, radius = 0.003) {
  const part = shadowed(new THREE.Mesh(new RoundedBoxGeometry(...size, 2, radius), mat(color)));
  part.position.set(...pos);
  parent.add(part);
  return part;
}

function makeProp(color) {
  const prop = new THREE.Group();
  const bladeMat = mat(color, { roughness: 0.4 });
  for (const sign of [1, -1]) {
    const blade = shadowed(new THREE.Mesh(new RoundedBoxGeometry(PROP_R, 0.004, 0.018, 2, 0.002), bladeMat));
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
  const rim = new THREE.Mesh(new THREE.RingGeometry(PROP_R - 0.003, PROP_R, 64),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.65, side: THREE.DoubleSide }));
  rim.rotation.x = -Math.PI / 2;
  prop.add(rim);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.012, 0.012, 20), mat(C.frame));
  prop.add(hub);
  return { prop, disc };
}

export function createDrone(params, labelFactory = makeLabel) {
  const group = new THREE.Group();
  const frame = new THREE.Group();
  group.add(frame);
  let thrustColor = C.thrust;
  const d = params.arm / Math.SQRT2;

  block(frame, [0.19, 0.056, 0.12], [0, 0, 0], C.frame, 0.018);
  block(frame, [0.18, 0.038, 0.116], [0, 0.028, 0], 0xebf4ff, 0.017);
  block(frame, [0.083, 0.01, 0.054], [-0.015, 0.047, 0], C.arm);
  block(frame, [0.026, 0.008, 0.096], [0.058, 0.045, 0], C.front);
  block(frame, [0.014, 0.018, 0.074], [0.093, 0.009, 0], C.front);
  for (const sign of [-1, 1]) {
    const z = sign * 0.061;
    block(frame, [0.14, 0.009, 0.012], [0, -0.068, z], C.frame);
    for (const x of [-0.048, 0.048]) {
      const leg = block(frame, [0.012, 0.057, 0.009], [x, -0.043, z * 0.82], C.arm);
      leg.rotation.x = -sign * 0.42;
    }
    const led = block(frame, [0.05, 0.005, 0.003], [-0.024, 0.002, z], 0xfff4cd);
    led.material.emissive.setHex(0x998440);
  }
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.017, 0.021, 24), mat(0x12223c));
  lens.rotation.z = Math.PI / 2;
  lens.position.set(0.093, -0.018, 0);
  frame.add(lens);

  const motors = params.motor_layout.map(([lx, ly, spin], i) => {
    const pos = vec([lx * d, ly * d, 0]);
    const len = Math.hypot(pos.x, pos.z);

    const arm = shadowed(new THREE.Mesh(new RoundedBoxGeometry(len, 0.022, 0.03, 2, 0.004), mat(C.arm)));
    arm.position.set(pos.x / 2, 0, pos.z / 2);
    arm.rotation.y = Math.atan2(-pos.z, pos.x);
    frame.add(arm);

    const motorMat = mat(C.motor, { emissive: C.dead, emissiveIntensity: 0 });
    const motor = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.023, 0.048, 24), motorMat));
    motor.position.set(pos.x, 0.012, pos.z);
    frame.add(motor);

    const front = lx > 0;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.007, 24),
      new THREE.MeshBasicMaterial({ color: front ? C.front : 0xd3dce2 }));
    band.position.set(pos.x, 0.019, pos.z);
    frame.add(band);
    const { prop, disc } = makeProp(front ? C.front : C.rear);
    prop.position.set(pos.x, 0.04, pos.z);
    group.add(prop);

    const arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(pos.x, 0.045, pos.z), 0.1, C.thrust, 0.05, 0.03);
    group.add(arrow);

    const label = labelFactory(String(i + 1));
    group.add(label);

    return { spin, prop, disc, arrow, label, motorMat, angle: Math.random() * Math.PI };
  });

  const com = new THREE.Mesh(
    new THREE.SphereGeometry(0.009, 16, 12),
    new THREE.MeshBasicMaterial({ color: C.com, depthTest: false, transparent: true }),
  );
  com.renderOrder = 10;
  group.add(com);

  const payload = new THREE.Group();
  const box = block(payload, [0.082, 0.062, 0.074], [0, 0, 0], C.payload);
  block(box, [0.015, 0.063, 0.075], [0, 0, 0], 0xffdd94, 0.001);
  block(box, [0.083, 0.063, 0.013], [0, 0, 0], 0xffdd94, 0.001);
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
    box.position.y -= 0.031 * s;
    const p = stringGeom.attributes.position;
    p.setXYZ(0, 0, 0, 0);
    p.setXYZ(1, box.position.x, box.position.y + 0.031 * s, box.position.z);
    p.needsUpdate = true;
  }

  const bounds = new THREE.Box3();
  const up = new THREE.Vector3();
  const inverse = new THREE.Quaternion();

  function placeOnGround() {
    // Высота симуляции равна нулю при касании. В сцене опираемся на
    // нижнюю точку модели, исключая стрелки, подписи и метку центра масс.
    group.updateWorldMatrix(true, false);
    bounds.setFromObject(frame, true);
    if (payload.visible) bounds.expandByObject(payload, true);
    up.set(0, 1, 0).applyQuaternion(inverse.copy(group.quaternion).invert());
    // Огибающая вращающихся лопастей не зависит от фазы вращения.
    const extent = Math.hypot(up.x, up.z) * (PROP_R + 0.001) + Math.abs(up.y) * 0.006;
    let bottom = bounds.min.y;
    for (const { prop } of motors) {
      bottom = Math.min(bottom, group.position.y + up.dot(prop.position) - extent);
    }
    group.position.y -= Math.min(0, bottom);
    for (const { label } of motors) {
      const height = group.position.y + up.dot(label.position);
      if (height < 0.025) label.position.addScaledVector(up, 0.025 - height);
    }
  }

  function update(state, dt) {
    setVec(group.position, state.pos);
    setQuat(group.quaternion, state.quat);
    const tMax = params.max_thrust;
    motors.forEach((m, i) => {
      const t = state.thrust[i] ?? 0;
      const k = Math.min(t / tMax, 1);
      const h = state.health[i] ?? 1;
      if (!state.paused) m.angle += m.spin * SPIN_MAX * k * dt;
      m.prop.rotation.y = m.angle;
      m.label.position.set(m.prop.position.x, 0.115, m.prop.position.z);
      m.disc.material.opacity = 0.64 * k;
      m.arrow.visible = t > 0.02;
      m.arrow.setLength(0.04 + ARROW_MAX * k, 0.038, 0.025);
      m.arrow.setColor(h < 1 ? C.dead : thrustColor);
      m.motorMat.emissiveIntensity = (1 - h) * 1.5;
    });
    setVec(com.position, state.com);
    const reach = payload.visible ? box.position.length() + 0.07 * box.scale.x : 0;
    if (group.position.y < Math.max(params.arm + PROP_R + 0.05, reach)) placeOnGround();
  }

  function setThrustColor(color) {
    thrustColor = color;
  }

  return { group, update, setPayload, setThrustColor };
}

function makeLabel(text) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(12,24,36,0.94)';
  g.beginPath();
  g.arc(32, 32, 28, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#fff';
  g.font = 'bold 36px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 32, 34);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
  sprite.scale.setScalar(0.043);
  sprite.renderOrder = 11;
  return sprite;
}
