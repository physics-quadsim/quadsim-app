// 3D-модель дрона. Строится в осях тела по правилам coords.js:
// x — вперёд, y_тела (влево) -> -z_three, z_тела (вверх) -> y_three.
//
// ЗАГЛУШКА: просто коробка.
// TODO(визуализация): корпус, 4 луча и мотора по params.motor_layout, винты (крутятся ∝ тяге,
//   направление по spin), стрелки тяги, «нос», отметка центра масс, груз, подсветка отказа.

import * as THREE from 'three';

export function createDrone(params) {
  const group = new THREE.Group();
  const size = params.arm * 2;
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(size, 0.05, size),
    new THREE.MeshStandardMaterial({ color: 0x2b3038 }),
  );
  box.castShadow = true;
  group.add(box);

  function update(state, dt) {
    // TODO(визуализация): винты, стрелки тяги, ЦМ, груз
  }

  return { group, update };
}
