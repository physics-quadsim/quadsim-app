// Единственное место, где физические оси переводятся в оси Three.js.
//
// Физика (quadsim-core): x — восток, y — север, z — ВВЕРХ; кватернион (w, x, y, z).
// Three.js:              x — вправо,  y — ВВЕРХ,  z — к зрителю; Quaternion(x, y, z, w).
//
// Отображение: (x, y, z)_физ -> (x, z, -y)_three. Это поворот (det = +1), поэтому
// векторная часть кватерниона переводится так же, как обычный вектор.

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
