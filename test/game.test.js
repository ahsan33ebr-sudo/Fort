// تست‌های دودی بازی — بدون نیاز به مرورگر/WebGL
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG, CHARACTERS, charById, toFa, fmtTime, mulberry32, clamp } from '../src/game/state.js';
import { buildHouse, resolveCollisions, ITEM_SPOTS, POWER_SPOTS, PLAYER_SPAWNS } from '../src/game/world.js';
import * as THREE from 'three';

test('کاراکترها سه تا هستند و قدرت‌های متفاوت دارند', () => {
  assert.equal(CHARACTERS.length, 3);
  const powers = new Set(CHARACTERS.map(c => c.power.id));
  assert.equal(powers.size, 3);
  for (const c of CHARACTERS) {
    assert.ok(c.name && c.passive && c.power.desc);
    assert.ok(c.stats.speed >= 1 && c.stats.speed <= 5);
  }
  assert.equal(charById('nonsense').id, CHARACTERS[0].id);
});

test('اعداد فارسی و زمان', () => {
  assert.equal(toFa(123), '۱۲۳');
  assert.equal(fmtTime(125), '۲:۰۵');
  assert.equal(fmtTime(0), '۰:۰۰');
  assert.equal(clamp(5, 0, 3), 3);
});

test(' RNG قابل تکرار است', () => {
  const a = mulberry32(42), b = mulberry32(42);
  for (let i = 0; i < 20; i++) assert.equal(a(), b());
});

test('خانه ساخته می‌شود: دیوارها، برخورددهنده‌ها و نقاط تولد', () => {
  const scene = new THREE.Scene();
  const { colliders } = buildHouse(scene);
  assert.ok(colliders.length > 30, 'برخورددهنده کافی');
  assert.ok(scene.children.length > 40, 'اشیای صحنه کافی');
  // نقاط تولد داخل خانه باشند
  for (const [x, z] of [...ITEM_SPOTS, ...POWER_SPOTS, ...PLAYER_SPAWNS]) {
    assert.ok(x > -16 && x < 16 && z > -12 && z < 12, `نقطه خارج از خانه: ${x},${z}`);
    // و داخل برخورددهنده نباشد
    for (const c of colliders) {
      const inside = x > c.x1 && x < c.x2 && z > c.z1 && z < c.z2;
      assert.ok(!inside, `نقطه تولد داخل دیوار/مبلمان: ${x},${z}`);
    }
  }
});

test('برخورد بازیکن از دیوار رد نمی‌شود', () => {
  const scene = new THREE.Scene();
  const { colliders } = buildHouse(scene);
  // دیوار شمالی: z=-12 — بازیکن نباید رد شود
  let [x, z] = resolveCollisions(0, -11.0, 0.45, colliders);
  for (let i = 0; i < 60; i++) {
    [x, z] = resolveCollisions(x, z - 0.2, 0.45, colliders);
  }
  assert.ok(z > -12 + 0.4, `بازیکن از دیوار رد شد: z=${z}`);
  // داخل خانه بماند
  [x, z] = resolveCollisions(999, 999, 0.45, colliders);
  assert.ok(x <= 15.5 && z <= 11.5);
});

test('ربات در شبیه‌سازی حرکت می‌کند و تصمیم می‌گیرد', async () => {
  const { Bot } = await import('../src/game/bots.js');
  // بازی ساختگی کوچک
  const fake = {
    phase: 'play',
    time: 60,
    colliders: [],
    items: [{ id: 'i0', x: 3, z: 3, active: true }],
    players: new Map(),
    nearestEnemy: () => null,
    nearestItem: (x, z) => ({ x: 3, z: 3 }),
    itemsNear: () => 1,
    randomSpawnPoint: () => [0, 0],
  };
  const p = {
    x: 0, z: 0, hp: 100, alive: true, charges: 2, fart: 1,
    seed: 1, range: 2.3, power: 'dash', powerCd: 0, stunT: 0,
    seeThroughWalls: false,
  };
  fake.players.set('a', p);
  const bot = new Bot(p, 'normal');
  let moved = false;
  for (let i = 0; i < 120; i++) {
    const out = bot.update(1 / 60, fake);
    assert.equal(typeof out.mx, 'number');
    assert.equal(typeof out.mz, 'number');
    if (Math.abs(out.mx) + Math.abs(out.mz) > 0.01) moved = true;
  }
  assert.ok(moved, 'باید حداقل یک بار به سمت هدف حرکت کند');
});

test('پیکربندی مسابقه منطقی است', () => {
  assert.ok(CONFIG.matchTime >= 60);
  assert.ok(CONFIG.maxCharges >= 3);
  assert.ok(CONFIG.winScore > 5);
  assert.ok(CONFIG.fartBoostMul > 1.3);
});
