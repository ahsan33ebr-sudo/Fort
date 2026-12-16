// هوش مصنوعی ربات‌ها: شیاف جمع می‌کنند، تعقیب می‌کنند، می‌زنند، گوز می‌زنند!
import { CONFIG, DIFFS, clamp } from './state.js';
import { resolveCollisions, lineBlocked } from './world.js';

export class Bot {
  constructor(player, difficulty = 'normal') {
    this.p = player;
    this.diff = DIFFS[difficulty] || DIFFS.normal;
    this.state = 'seek';           // seek | hunt | flee | wander
    this.think = Math.random() * this.diff.think;
    this.targetX = 0; this.targetZ = 0;
    this.wanderT = 0;
    this.stuck = 0;
    this.lastX = player.x; this.lastZ = player.z;
    this.err = 0;
    this.hasTargetItem = false;
  }

  // فراخوانی هر فریم — خروجی: {mx, mz, look:{x,z}, wantHit, wantEat, wantFart, wantPower}
  update(dt, game) {
    const p = this.p;
    const d = this.diff;
    const out = { mx: 0, mz: 0, wantHit: false, wantEat: false, wantFart: false, wantPower: false };
    if (!p.alive || game.phase !== 'play') return out;

    this.think -= dt;
    this.wanderT -= dt;

    // ── تصمیم‌گیری دوره‌ای ──
    if (this.think <= 0) {
      this.think = d.think * (0.75 + Math.random() * 0.5);
      this.decide(game, d);
    }

    // ── جهت حرکت به سمت هدف ──
    let tx = this.targetX, tz = this.targetZ;
    if (this.state === 'hunt') {
      const t = game.nearestEnemy(p, d.aggro);
      if (t) { tx = t.x; tz = t.z; this.targetX = tx; this.targetZ = tz; }
      else this.state = 'seek';
    }
    if (this.state === 'flee') {
      const t = game.nearestEnemy(p, 30);
      if (t) { tx = p.x * 2 - t.x; tz = p.z * 2 - t.z; }
    }

    let dx = tx - p.x, dz = tz - p.z;
    let dist = Math.hypot(dx, dz) || 1;
    dx /= dist; dz /= dist;

    // خطا/لرزش انسان‌گونه
    this.err = (this.err || 0) * Math.pow(0.2, dt);
    const wob = Math.sin(game.time * 3.1 + p.seed) * d.err * 0.45;
    const ca = Math.cos(wob), sa = Math.sin(wob);
    const rx = dx * ca - dz * sa, rz = dx * sa + dz * ca;
    dx = rx; dz = rz;

    // اجتناب از دیوار: چند پرتو
    if (dist > 1.2 && lineBlocked(p.x, p.z, tx, tz, game.colliders)) {
      let found = false;
      for (const off of [0.7, -0.7, 1.35, -1.35, 2.1, -2.1]) {
        const a = Math.atan2(dz, dx) + off;
        const ax = Math.cos(a), az = Math.sin(a);
        if (!lineBlocked(p.x, p.z, p.x + ax * 2.2, p.z + az * 2.2, game.colliders)) {
          dx = ax; dz = az; found = true; break;
        }
      }
      if (!found) { dx = -dz; dz = dx; } // لیز خوردن موازی دیوار
    }

    // گیر کردن؟
    const moved = Math.hypot(p.x - this.lastX, p.z - this.lastZ);
    this.lastX = p.x; this.lastZ = p.z;
    if (moved < 0.02 && dist > 1.5) {
      this.stuck += dt;
      if (this.stuck > 0.7) {
        const a = Math.random() * Math.PI * 2;
        dx = Math.cos(a); dz = Math.sin(a);
        this.targetX = p.x + dx * 3; this.targetZ = p.z + dz * 3;
        this.stuck = 0;
      }
    } else this.stuck = Math.max(0, this.stuck - dt);

    out.mx = clamp(dx, -1, 1);
    out.mz = clamp(dz, -1, 1);
    // نگاه: به هدف
    const wantYaw = Math.atan2(dx, dz);
    out.lookYaw = wantYaw;

    // ── اکشن‌ها ──
    if (this.state === 'hunt' && dist < p.range * 0.92) {
      // فقط وقتی کُنِ حریف رو به ماست بزن
      const victim = game.nearestEnemy(p, p.range + 0.6);
      if (victim) {
        const vx = victim.x - p.x, vz = victim.z - p.z;
        const vd = Math.hypot(vx, vz) || 1;
        const dot = (dx * vx + dz * vz) / vd;
        if (dot > 0.45) out.wantHit = true;
      }
    }
    if (p.charges >= 2 && p.fart < CONFIG.maxFart && Math.random() < dt * 0.6) out.wantEat = true;
    if (p.fart > 0) {
      const fleeing = this.state === 'flee';
      const hunting = this.state === 'hunt' && dist > 4;
      if ((fleeing || hunting) && Math.random() < dt * (fleeing ? 2.2 : 0.8)) out.wantFart = true;
    }
    if (p.powerCd <= 0 && p.power) {
      if (p.power === 'dash' && (this.state === 'hunt' || this.state === 'flee') && Math.random() < dt * 0.7) out.wantPower = true;
      if (p.power === 'shield' && this.state === 'hunt' && dist < 5 && Math.random() < dt * 1.2) out.wantPower = true;
      if (p.power === 'magnet' && p.charges < 2 && game.itemsNear(p.x, p.z, 9) > 0 && Math.random() < dt * 1.2) out.wantPower = true;
    }
    return out;
  }

  decide(game, d) {
    const p = this.p;
    // جان کم؟ فرار
    if (p.hp < 34 && game.nearestEnemy(p, 7)) { this.state = 'flee'; return; }
    // شیاف زیاد دارد؟ بزن!
    if (p.charges > 0) {
      const enemy = game.nearestEnemy(p, d.aggro);
      if (enemy && !lineBlocked(p.x, p.z, enemy.x, enemy.z, game.colliders)) {
        this.state = 'hunt';
        return;
      }
    }
    // نزدیک‌ترین شیاف
    const item = game.nearestItem(p.x, p.z, p.seeThroughWalls ? 999 : 60);
    if (item) {
      this.state = 'seek';
      this.targetX = item.x; this.targetZ = item.z;
      return;
    }
    // ولگردی
    this.state = 'wander';
    if (this.wanderT <= 0) {
      this.wanderT = 1.5 + Math.random() * 2;
      const s = game.randomSpawnPoint();
      this.targetX = s[0]; this.targetZ = s[1];
    }
  }
}
