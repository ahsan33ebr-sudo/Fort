import { ITEM_SPOTS, POWER_SPOTS, PLAYER_SPAWNS, buildHouse } from '../src/game/world.js';
import * as THREE from 'three';
const { colliders } = buildHouse(new THREE.Scene());
const check = (list, name) => list.forEach(([x, z], i) => {
  for (const c of colliders) {
    if (x > c.x1 && x < c.x2 && z > c.z1 && z < c.z2) {
      console.log(`${name}[${i}] = [${x}, ${z}] داخل [${c.x1.toFixed(1)},${c.z1.toFixed(1)}]-[${c.x2.toFixed(1)},${c.z2.toFixed(1)}]`);
      break;
    }
  }
});
check(ITEM_SPOTS, 'ITEM');
check(POWER_SPOTS, 'POWER');
check(PLAYER_SPAWNS, 'SPAWN');
console.log('done');
