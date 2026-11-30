import * as THREE from 'three';

export function vec(p) {
  return new THREE.Vector3(p[0], p[2], -p[1]);
}

export function setVec(target, p) {
  return target.set(p[0], p[2], -p[1]);
}

export function setQuat(target, q) {
  const [w, x, y, z] = q;
  return target.set(x, z, -y, w);
}

export function toPhys(v) {
  return [v.x, -v.z, v.y];
}
