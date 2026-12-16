import assert from 'node:assert/strict';
import test from 'node:test';
import { ArrowHelper, Box3, Euler, Quaternion, Sprite } from 'three';

import { createDrone } from '../src/drone.js';

test('Контакт с землёй на шасси, на боку, винтами вниз и с грузом', () => {
  const drone = createDrone({
    arm: 0.225, max_thrust: 6,
    motor_layout: [[1, -1, 1], [-1, 1, 1], [1, 1, -1], [-1, -1, -1]],
  }, () => new Sprite());
  const state = {
    pos: [0, 0, 0], thrust: [3.412, 2.471, 2.471, 2.471],
    health: [1, 1, 1, 1], com: [0, 0, 0],
  };
  for (const [roll, pitch, yaw] of [[0, 0, 0], [-49.7, -57.8, -90.8], [90, 0, 0], [180, 0, 0]]) {
    const radians = [roll, pitch, yaw].map(d => d * Math.PI / 180);
    const q = new Quaternion().setFromEuler(new Euler(...radians, 'ZYX'));
    state.quat = [q.w, q.x, q.y, q.z];
    for (const mass of [1, 0]) {
      drone.setPayload(mass, [0.2, 0, -0.3]);
      drone.update(state, 0.016);
      drone.group.updateMatrixWorld(true);
      const bounds = new Box3();
      drone.group.traverseVisible(part => {
        if (part.isSprite) assert.ok(part.matrixWorld.elements[13] >= 0.02);
        if (part.isMesh && !(part.parent instanceof ArrowHelper) && part.material.depthTest) {
          bounds.expandByObject(part, true);
        }
      });
      assert.ok(bounds.min.y >= -1e-6 && bounds.min.y < 0.008, String(bounds.min.y));
    }
  }
  state.pos[2] = 2;
  drone.update(state, 0.016);
  assert.equal(drone.group.position.y, 2);
});
