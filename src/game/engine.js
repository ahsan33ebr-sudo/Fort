// موتور بازی «شیاف‌گیران خانه» — سه‌بعدی، اول‌شخص/سوم‌شخص، آفلاین و آنلاین
import * as THREE from 'three';
import { CONFIG, CHARACTERS, charById, POWERUPS, mulberry32, clamp, angleLerp, dist2d } from './state.js';
import { buildHouse, resolveCollisions, lineBlocked, PLAYER_SPAWNS, ITEM_SPOTS, POWER_SPOTS, HOUSE } from './world.js';
import { makeCharacterMesh, animateCharacter, makeSuppository, makePowerup, Particles, floatText } from './entities.js';
import { Sfx } from './audio.js';
import { Bot } from './bots.js';

const TAU = Math.PI * 2;

export class GameEngine {
  constructor(opts) {
    this.canvas = opts.canvas;
    this.hooks = opts.hooks || {};
    this.mode = opts.mode || 'solo';          // 'solo' | 'online'
    this.isHost = opts.isHost !== false;
    this.net = opts.net || null;
    this.myId = opts.myId || 'p1';
    this.myName = opts.myName || 'بازیکن';
    this.myChar = opts.myChar || 'tando';
    this.botCount = opts.botCount ?? 3;
    this.diff = opts.diff || 'normal';
    this.settings = opts.settings || { sens: 1, sound: true, firstPerson: false };
    this.sfx = new Sfx();
    this.sfx.setEnabled(this.settings.sound);

    // ── سه‌بعدی ──
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x2b1b4e);
    this.scene.fog = new THREE.Fog(0x2b1b4e, 55, 95);
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.1, 200);
    this.camYaw = Math.PI; this.camPitch = -0.12;
    this.firstPerson = !!this.settings.firstPerson;
    this.shake = 0;
    this.particles = new Particles(this.scene);

    const built = buildHouse(this.scene);
    this.colliders = built.colliders;

    // ── وضعیت بازی ──
    this.players = new Map();
    this.bots = [];
    this.items = [];        // شیاف‌ها (میزبان)
    this.pups = [];         // آیتم‌های قدرت
    this.phase = 'idle';    // idle | countdown | play | ended
    this.time = 0;          // زمان مسابقه (باقی‌مانده)
    this.clock = 0;         // ساعت کلی
    this.countLeft = 0;
    this.winner = null;
    this.paused = false;
    this.running = false;
    this.rng = Math.random;
    this.seed = 1;
    this.netAccPos = 0;
    this.netAccSnap = 0;
    this.hudAcc = 0;
    this.stuckItems = new Map(); // magnet pulls (host)
    this.magnetUntil = new Map();// تا چه زمانی مغناطیس بازیکن فعال است (میزبان)

    this._bindInput();
    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
    window.addEventListener('orientationchange', this._onResize);
    this.resize();

    this._last = performance.now();
    this._raf = () => this._loop();
    requestAnimationFrame(this._raf);
  }

  // ══════════════════════ ساخت بازیکنان ══════════════════════
  makePlayer({ id, name, charId, isLocal = false, isBot = false }) {
    const char = charById(charId);
    const spawn = PLAYER_SPAWNS[Math.floor(Math.random() * PLAYER_SPAWNS.length)];
    const p = {
      id, name: String(name || 'بازیکن').slice(0, 16), charId: char.id, char,
      isLocal, isBot,
      x: spawn[0], z: spawn[1], y: 0, vy: 0,
      yaw: Math.random() * TAU, tx: spawn[0], tz: spawn[1], tyaw: 0,
      vx: 0, vz: 0,                       // پس‌زنی
      hp: CONFIG.hpMax, alive: true, respawnT: 0,
      score: 0, charges: 0, fart: 0,
      dashT: 0, shieldT: 0, magnetT: 0, stunT: 0, hitCd: 0,
      fartBuff: 0, boostT: 0,
      powerCd: 0, power: char.power.id,
      moving: false, animT: Math.random() * 10, airborne: false,
      seed: Math.random() * 100, seeThroughWalls: char.id === 'leyla',
      buffLabel: '',
    };
    const mesh = makeCharacterMesh(char, p.name);
    mesh.position.set(p.x, 0, p.z);
    this.scene.add(mesh);
    p.mesh = mesh;
    this.players.set(id, p);
    if (isLocal) this.local = p;
    if (isBot) {
      const b = new Bot(p, this.diff);
      this.bots.push(b);
      p.bot = b;
    }
    return p;
  }

  startMatch(msg = {}) {
    const roster = msg.roster || [{ id: this.myId, name: this.myName, charId: this.myChar }];
    // پاک‌سازی بازیکنان قبلی
    for (const p of this.players.values()) this.scene.remove(p.mesh);
    this.players.clear();
    this.bots = [];
    this.clearItems();

    this.seed = msg.seed ?? ((Math.random() * 1e9) | 0);
    this.matchId = (this.matchId || 0) + 1;
    this.rng = mulberry32(this.seed);
    for (const r of roster) {
      this.makePlayer({ id: r.id, name: r.name, charId: r.charId, isLocal: r.id === this.myId, isBot: !!r.isBot });
    }
    if (!this.local) {
      // اگر میزبان من نیستم و خودم در roster نیستم (نادر) — خودم را اضافه کن
      this.makePlayer({ id: this.myId, name: this.myName, charId: this.myChar, isLocal: true });
    }

    // آیتم‌ها: میزبان تولید می‌کند، دیگران از پیام start می‌گیرند
    if (msg.items) this.buildItemsFrom(msg.items, msg.pups);
    else if (this.isHost) this.generateItems();

    this.time = CONFIG.matchTime;
    this.winner = null;
    this.phase = 'countdown';
    this.countLeft = CONFIG.countdown;
    this._lastCountBeep = 99;
    this.paused = false;
    this.running = true;
    this.applyCameraToPlayer(true);
    this.hooks.toast?.('💊 بگرد، شیاف جمع کن، بزن!');
  }

  // تولید تصادفی شیاف‌ها (میزبان)
  generateItems() {
    const spots = [...ITEM_SPOTS];
    shuffle(spots, this.rng);
    const n = Math.min(CONFIG.spawnMax, spots.length);
    for (let i = 0; i < n; i++) this.spawnItem(spots[i][0], spots[i][1], 'i' + i);
    const ps = [...POWER_SPOTS];
    shuffle(ps, this.rng);
    const pn = Math.min(CONFIG.powerupMax, ps.length);
    const kinds = ['boost', 'shield', 'magnet'];
    for (let i = 0; i < pn; i++) this.spawnPup(ps[i][0], ps[i][1], 'p' + i, kinds[i % kinds.length]);
    // شیاف‌های اضافی برای respawn
    this._itemSpots = spots;
    this._itemIdx = n;
  }
  spawnItem(x, z, id) {
    const mesh = makeSuppository();
    mesh.position.set(x, CONFIG.itemBob, z);
    // لیلا از پشت دیوار ببیند
    if (this.local?.seeThroughWalls) {
      mesh.traverse(o => { if (o.material && 'depthTest' in o.material) { o.material.depthTest = false; o.renderOrder = 5; } });
    }
    this.scene.add(mesh);
    const it = { id, x, z, active: true, mesh, t: Math.random() * 10 };
    this.items.push(it);
    return it;
  }
  spawnPup(x, z, id, kind) {
    const mesh = makePowerup(POWERUPS[kind]);
    mesh.position.set(x, 0.7, z);
    this.scene.add(mesh);
    const it = { id, x, z, kind, active: true, mesh, t: Math.random() * 10 };
    this.pups.push(it);
    return it;
  }
  buildItemsFrom(items, pups) {
    for (const i of items || []) {
      const it = this.spawnItem(i.x, i.z, i.id);
      it.active = i.a !== false;
      it.mesh.visible = it.active;
    }
    for (const i of pups || []) {
      const it = this.spawnPup(i.x, i.z, i.id, i.k);
      it.active = i.a !== false;
      it.mesh.visible = it.active;
    }
    this._itemSpots = ITEM_SPOTS.map(p => [...p]);
    this._itemIdx = this.items.length;
  }
  clearItems() {
    for (const it of [...this.items, ...this.pups]) this.scene.remove(it.mesh);
    this.items = []; this.pups = [];
    this.stuckItems.clear(); this.magnetUntil.clear();
  }
  serializeItems() {
    return {
      items: this.items.map(i => ({ id: i.id, x: i.x, z: i.z, a: i.active })),
      pups: this.pups.map(i => ({ id: i.id, x: i.x, z: i.z, k: i.kind, a: i.active })),
    };
  }
  serializeRoster() {
    return [...this.players.values()].map(p => ({ id: p.id, name: p.name, charId: p.charId, isBot: p.isBot }));
  }

  // ══════════════════════ ورودی ══════════════════════
  _bindInput() {
    this.keys = {};
    this.touchMove = { x: 0, y: 0 };
    this.lookDelta = { x: 0, y: 0 };
    this.actionQueued = { hit: false, eat: false, fart: false, power: false, jump: false };

    this._kd = (e) => {
      if (!this.running) return;
      const k = e.key.toLowerCase();
      this.keys[k] = true;
      if (k === 'f') this.actionQueued.hit = true;
      if (k === 'e') this.actionQueued.eat = true;
      if (k === 'g') this.actionQueued.fart = true;
      if (k === 'q') this.actionQueued.power = true;
      if (k === ' ') { this.actionQueued.jump = true; e.preventDefault(); }
      if (k === 'c') this.toggleCamera();
      if (k === 'tab') { this.showBoard = true; e.preventDefault(); }
      if (k === 'escape') this.hooks.esc?.();
    };
    this._ku = (e) => {
      const k = e.key.toLowerCase();
      this.keys[k] = false;
      if (k === 'tab') this.showBoard = false;
    };
    window.addEventListener('keydown', this._kd);
    window.addEventListener('keyup', this._ku);

    // ماوس (نگاه)
    this._mm = (e) => {
      if (document.pointerLockElement !== this.canvas || this.paused) return;
      const s = 0.0022 * this.settings.sens;
      this.camYaw -= e.movementX * s;
      this.camPitch = clamp(this.camPitch - e.movementY * s, -1.25, 1.35);
    };
    document.addEventListener('mousemove', this._mm);

    this.canvas.addEventListener('click', () => {
      if (this.running && !this.paused && !this.isTouch) this.requestPointerLock();
    });

    this._plc = () => {
      if (!document.pointerLockElement && this.running && !this.paused && !this.isTouch) {
        this.hooks.esc?.();
      }
    };
    document.addEventListener('pointerlockchange', this._plc);

    this.isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    if (this.isTouch) this._bindTouch();
  }

  _bindTouch() {
    const joy = document.getElementById('joystick');
    const knob = document.getElementById('joystick-knob');
    const look = document.getElementById('look-zone');
    let joyId = null, joyCx = 0, joyCy = 0;
    const R = 44;

    const joyStart = (e) => {
      const t = e.changedTouches ? e.changedTouches[0] : e;
      joyId = t.identifier ?? 'mouse';
      const r = joy.getBoundingClientRect();
      joyCx = r.left + r.width / 2; joyCy = r.top + r.height / 2;
      joyMove(e);
      e.preventDefault();
    };
    const joyMove = (e) => {
      const touches = e.changedTouches || [e];
      for (const t of touches) {
        if ((t.identifier ?? 'mouse') !== joyId) continue;
        let dx = t.clientX - joyCx, dy = t.clientY - joyCy;
        const d = Math.hypot(dx, dy);
        if (d > R) { dx = dx / d * R; dy = dy / d * R; }
        knob.style.transform = `translate(${dx}px,${dy}px)`;
        this.touchMove.x = dx / R;
        this.touchMove.y = -dy / R;
      }
      e.preventDefault();
    };
    const joyEnd = (e) => {
      const touches = e.changedTouches || [e];
      for (const t of touches) {
        if ((t.identifier ?? 'mouse') !== joyId) continue;
        joyId = null;
        knob.style.transform = '';
        this.touchMove.x = 0; this.touchMove.y = 0;
      }
      e.preventDefault();
    };
    joy.addEventListener('touchstart', joyStart, { passive: false });
    joy.addEventListener('touchmove', joyMove, { passive: false });
    joy.addEventListener('touchend', joyEnd, { passive: false });
    joy.addEventListener('touchcancel', joyEnd, { passive: false });

    let lookId = null, lx = 0, ly = 0;
    const lookStart = (e) => {
      const t = e.changedTouches[0];
      lookId = t.identifier; lx = t.clientX; ly = t.clientY;
    };
    const lookMove = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier !== lookId) continue;
        const s = 0.005 * this.settings.sens;
        this.camYaw -= (t.clientX - lx) * s;
        this.camPitch = clamp(this.camPitch - (t.clientY - ly) * s, -1.25, 1.35);
        lx = t.clientX; ly = t.clientY;
      }
      e.preventDefault();
    };
    const lookEnd = (e) => {
      for (const t of e.changedTouches) if (t.identifier === lookId) lookId = null;
    };
    look.addEventListener('touchstart', lookStart, { passive: true });
    look.addEventListener('touchmove', lookMove, { passive: false });
    look.addEventListener('touchend', lookEnd);
    look.addEventListener('touchcancel', lookEnd);

    const btn = (id, act) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('touchstart', (e) => { e.preventDefault(); this.actionQueued[act] = true; this.sfx.resume(); }, { passive: false });
      el.addEventListener('click', (e) => { e.preventDefault(); });
    };
    btn('tb-hit', 'hit'); btn('tb-eat', 'eat'); btn('tb-fart', 'fart');
    btn('tb-power', 'power'); btn('tb-jump', 'jump');
    document.getElementById('tb-cam')?.addEventListener('touchstart', (e) => {
      e.preventDefault(); this.toggleCamera();
    }, { passive: false });
  }

  requestPointerLock() {
    try { this.canvas.requestPointerLock?.(); } catch {}
    this.sfx.resume();
  }

  toggleCamera() {
    this.firstPerson = !this.firstPerson;
    this.sfx.click();
    this.hooks.toast?.(this.firstPerson ? '👁 دوربین اول‌شخص' : '🎥 دوربین سوم‌شخص');
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ══════════════════════ حلقه اصلی ══════════════════════
  _loop() {
    requestAnimationFrame(this._raf);
    const now = performance.now();
    let dt = (now - this._last) / 1000;
    this._last = now;
    dt = Math.min(dt, 0.05);
    this.clock += dt;

    if (this.running && !this.paused) this.update(dt);
    this.updateCamera(dt);
    this.particles.update(dt);
    for (const it of this.items) this.animateItem(it, dt);
    for (const it of this.pups) this.animateItem(it, dt);
    this.renderer.render(this.scene, this.camera);
  }

  animateItem(it, dt) {
    if (!it.active) return;
    it.t += dt;
    it.mesh.position.y = (it.mesh.userData.halo ? CONFIG.itemBob + 0.15 : 0.7) + Math.sin(it.t * 2.4) * 0.12;
    it.mesh.rotation.y += dt * 2.1;
    const halo = it.mesh.userData.halo || it.mesh.userData.core;
    if (halo) halo.scale.setScalar((halo.scale.x || 1)); // پایدار
  }

  update(dt) {
    // ── شمارش معکوس ──
    if (this.phase === 'countdown') {
      this.countLeft -= dt;
      const n = Math.ceil(this.countLeft);
      if (n !== this._lastCountBeep) {
        this._lastCountBeep = n;
        if (n > 0) this.sfx.beep(n === 1);
        this.hooks.countdown?.(n);
      }
      if (this.countLeft <= 0) {
        this.phase = 'play';
        this.hooks.countdown?.(0);
        this.sfx.go();
        this.hooks.toast?.('🚀 برو بزن!');
      }
    } else if (this.phase === 'play') {
      // ── زمان ──
      if (this.isHost) {
        this.time -= dt;
        let over = this.time <= 0;
        if (!over) for (const p of this.players.values()) if (p.score >= CONFIG.winScore) { over = true; break; }
        if (over) { this.time = Math.max(0, this.time); this.endMatch(); }
      } else {
        this.time = Math.max(0, this.time); // از snapshot میزبان پر می‌شود
      }

      // ── بازیکن محلی ──
      if (this.local) this.updateLocalPlayer(dt);

      // ── ربات‌ها (فقط میزبان/تک‌نفره) ──
      if (this.isHost) for (const b of this.bots) this.updateBot(b, dt);

      // ── بازیکنان راه دور ──
      for (const p of this.players.values()) {
        if (p.isLocal || p.isBot) continue;
        const k = 1 - Math.pow(0.0001, dt);
        p.x += (p.tx - p.x) * k;
        p.z += (p.tz - p.z) * k;
        p.yaw = angleLerp(p.yaw, p.tyaw, k);
        this.moveMesh(p, dt, Math.hypot(p.tx - p.x, p.tz - p.z) / Math.max(dt, 0.001));
      }

      // ── respawn توسط میزبان ──
      if (this.isHost) for (const p of this.players.values()) this.hostRespawn(p, dt);

      // ── آیتم‌ها: فقط میزبان برخورد را چک می‌کند ──
      if (this.isHost) this.hostItems(dt);

      // ── مغناطیس میزبانی ──
      if (this.isHost) this.hostMagnets(dt);

      // ── برخورد دوربین/افکت‌ها ──
      this.shake = Math.max(0, this.shake - dt * 2.2);

      // ── شبکه ──
      if (this.mode === 'online' && this.net?.connected) this.netUpdate(dt);

      // ── HUD ──
      this.hudAcc += dt;
      if (this.hudAcc > 0.1) { this.hudAcc = 0; this.pushHud(); }
    }

    // صف اکشن‌ها حتی در شمارش معکوس پاک شود
    if (this.phase !== 'play') this.actionQueued = { hit: false, eat: false, fart: false, power: false, jump: false };
  }

  // ── حرکت بازیکن محلی ──
  updateLocalPlayer(dt) {
    const p = this.local;
    if (!p) return;
    this.tickBuffs(p, dt);
    if (!p.alive) { this.moveMesh(p, dt, 0); return; }
    if (p.respawnT > 0) { this.moveMesh(p, dt, 0); return; }

    // ورودی
    let mx = 0, mz = 0;
    if (this.keys['w'] || this.keys['arrowup']) mz += 1;
    if (this.keys['s'] || this.keys['arrowdown']) mz -= 1;
    if (this.keys['a'] || this.keys['arrowleft']) mx -= 1;
    if (this.keys['d'] || this.keys['arrowright']) mx += 1;
    mx += this.touchMove.x; mz += this.touchMove.y;
    const mag = Math.hypot(mx, mz);
    if (mag > 1) { mx /= mag; mz /= mag; }

    const stunned = p.stunT > 0;
    if (stunned) { mx = 0; mz = 0; p.stunT -= dt; }

    let speed = CONFIG.walkSpeed * p.char.speed;
    if (p.dashT > 0) speed *= CONFIG.dashMul;
    if (p.fartBuff > 0) speed *= CONFIG.fartBoostMul;

    const yaw = this.camYaw;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const rx = -Math.cos(yaw), rz = Math.sin(yaw);
    let dx = fx * mz + rx * mx;
    let dz = fz * mz + rz * mx;
    const moving = Math.hypot(dx, dz) > 0.05;

    // شتاب
    const targetVx = dx * speed, targetVz = dz * speed;
    const accel = moving ? 14 : 10;
    p.vx += (targetVx - p.vx) * Math.min(1, accel * dt);
    p.vz += (targetVz - p.vz) * Math.min(1, accel * dt);

    let nx = p.x + p.vx * dt;
    let nz = p.z + p.vz * dt;
    [nx, nz] = resolveCollisions(nx, nz, CONFIG.playerRadius, this.colliders);
    p.x = nx; p.z = nz;
    if (moving) p.yaw = Math.atan2(dx, dz);

    // پرش و گرانش
    if (this.actionQueued.jump && p.y <= 0.001) { p.vy = CONFIG.jumpSpeed; this.sfx.click(); }
    p.vy -= CONFIG.gravity * dt;
    p.y += p.vy * dt;
    if (p.y <= 0) { p.y = 0; p.vy = 0; p.airborne = false; }
    else p.airborne = true;

    // اکشن‌ها
    if (this.actionQueued.hit) this.tryHit(p);
    if (this.actionQueued.eat) this.tryEat(p);
    if (this.actionQueued.fart) this.tryFart(p);
    if (this.actionQueued.power) this.tryPower(p);
    this.actionQueued = { hit: false, eat: false, fart: false, power: false, jump: false };

    // ضربه‌خوردن؟ نشانگر هدف
    this.updateTargetMarker(p);

    // ذرات گوز
    if (p.fartBuff > 0) {
      p._fartAcc = (p._fartAcc || 0) + dt;
      if (p._fartAcc > 0.07) {
        p._fartAcc = 0;
        const bx = p.x - Math.sin(p.yaw) * 0.5, bz = p.z - Math.cos(p.yaw) * 0.5;
        this.particles.burst(bx, 0.35, bz, { color: 0x9dff6a, n: 3, speed: 1.2, size: 1.6, life: 0.9, up: 0.8 });
      }
    }
    this.moveMesh(p, dt, Math.hypot(p.vx, p.vz));
  }

  tickBuffs(p, dt) {
    p.hitCd = Math.max(0, p.hitCd - dt);
    p.powerCd = Math.max(0, p.powerCd - dt);
    p.dashT = Math.max(0, (p.dashT || 0) - dt);
    p.shieldT = Math.max(0, (p.shieldT || 0) - dt);
    p.magnetT = Math.max(0, (p.magnetT || 0) - dt);
    p.fartBuff = Math.max(0, (p.fartBuff || 0) - dt);
    p.boostT = Math.max(0, (p.boostT || 0) - dt);
    // بازیابی جان کند
    if (p.alive && p.hp > 0 && p.hp < CONFIG.hpMax) p.hp = Math.min(CONFIG.hpMax, p.hp + dt * 1.5);
    // تغییر برچسب بافر
    p.buffLabel = p.shieldT > 0 ? '🛡️' : (p.fartBuff > 0 || p.boostT > 0 ? '💨' : (p.magnetT > 0 ? '🧲' : ''));
    // حلقه سپر
    if (p.mesh) {
      const vis = p.shieldT > 0;
      if (vis && !p._shieldRing) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.75, 0.05, 8, 28),
          new THREE.MeshBasicMaterial({ color: 0x5ec8ff, transparent: true, opacity: 0.85 }),
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 1.0;
        p.mesh.add(ring);
        p._shieldRing = ring;
      }
      if (p._shieldRing) {
        p._shieldRing.visible = vis;
        if (vis) { p._shieldRing.rotation.z += dt * 4; p._shieldRing.scale.setScalar(1 + Math.sin(this.clock * 8) * 0.06); }
      }
    }
  }

  // ── ضربه به کون! ──
  tryHit(p) {
    if (!p.alive || p.hitCd > 0 || p.charges <= 0 || p.stunT > 0) {
      if (p.charges <= 0 && p.isLocal) this.hooks.toast?.('❌ اول شیاف جمع کن!');
      return;
    }
    const range = CONFIG.hitRange * p.char.rangeMul;
    let best = null, bestD = 1e9;
    for (const q of this.players.values()) {
      if (q === p || !q.alive) continue;
      const d = dist2d(p.x, p.z, q.x, q.z);
      if (d > range + 0.45) continue;
      const ang = Math.atan2(q.x - p.x, q.z - p.z);
      let diff = Math.abs(normAng(ang - p.yaw));
      if (diff > (CONFIG.hitArc * Math.PI / 180) / 2 + 0.35) continue;
      if (d < bestD) { bestD = d; best = q; }
    }
    p.hitCd = CONFIG.hitCooldown;
    if (!best) {
      // ضربه هوا!
      if (p.isLocal) { this.sfx.whoosh(); this.particles.burst(p.x + Math.sin(p.yaw), 1.1, p.z + Math.cos(p.yaw), { color: 0xffffff, n: 3, speed: 1.5, size: 0.5, life: 0.3, up: 0.6 }); }
      return;
    }

    // اعمال ضربه
    p.charges--;
    p.score++;
    const dmg = Math.round(CONFIG.hitDamage * p.char.dmgMul);
    const kb = 6.5 * p.char.kbMul;
    const kx = Math.sin(p.yaw), kz = Math.cos(p.yaw);
    const kill = best.hp - dmg <= 0;
    this.applyHit({ by: p.id, to: best.id, dmg, kx, kz, kb, kill });

    // رویداد شبکه
    if (this.mode === 'online') {
      this.net.send({ t: 'ev', kind: 'hit', by: p.id, to: best.id, dmg, kx, kz, kb, kill });
    }

    if (p.isLocal) {
      this.sfx.hit();
      this.hooks.hitmarker?.();
      floatText(document.getElementById('float-layer'), '+۱ 👊', 'good');
      this.shake = Math.min(1, this.shake + 0.35);
      if (best.isLocal) { /* خودمان خوردیم — در applyHit */ }
    }
    if (best.isLocal && !kill) {
      this.sfx.hurt();
      this.shake = 1;
      document.getElementById('screen-game')?.classList.add('hurt');
      setTimeout(() => document.getElementById('screen-game')?.classList.remove('hurt'), 320);
    }
  }

  // اعمال ضربه (محلی/شبکه — مشترک)
  applyHit({ by, to, dmg, kx, kz, kb, kill }) {
    const victim = this.players.get(to);
    const attacker = this.players.get(by);
    if (!victim || !victim.alive) return;
    if (victim.shieldT > 0) {
      // سپر: فقط کمی تکان
      victim.vx += kx * kb * 0.25; victim.vz += kz * kb * 0.25;
      if (victim.isLocal) { this.sfx.shield(); this.hooks.toast?.('🛡️ سپر ضربه را گرفت!'); }
      this.particles.burst(victim.x, 1.1, victim.z, { color: 0x5ec8ff, n: 8, speed: 3, size: 0.8, life: 0.5 });
      return;
    }
    victim.hp -= dmg;
    victim.vx += kx * kb; victim.vz += kz * kb;
    victim.stunT = 0.28;
    // افکت ضربه
    this.particles.burst(victim.x, 1.0, victim.z, { color: 0xff5fa2, n: 12, speed: 4, size: 1.1, life: 0.6, dir: { x: kx, z: kz } });
    this.particles.burst(victim.x, 0.8, victim.z, { color: 0x9dff6a, n: 6, speed: 2.5, size: 1.3, life: 0.7 });
    if (attacker && attacker.isLocal) {
      this.particles.burst(victim.x, 1.2, victim.z, { color: 0xffd166, n: 5, speed: 3, size: 0.7, life: 0.4 });
    }
    if (victim.hp <= 0) {
      victim.hp = 0;
      if (victim.isLocal) {
        this.sfx.death();
        this.hooks.toast?.('💀 پخش شدی! ۲ ثانیه دیگر برمی‌گردی…');
      }
      if (this.isHost) {
        victim.alive = false;
        victim.respawnT = CONFIG.respawnTime;
        this.particles.burst(victim.x, 1.0, victim.z, { color: 0xffffff, n: 22, speed: 6, size: 1.4, life: 1.0, up: 3 });
      }
      if (attacker?.isLocal) floatText(document.getElementById('float-layer'), '💀 +۱', 'good');
    }
  }

  // ── خوردن شیاف ──
  tryEat(p) {
    if (!p.alive || p.charges <= 0) {
      if (p.isLocal) this.hooks.toast?.(p.charges <= 0 ? '❌ شیاف نداری بخوری!' : '❌ الان نمی‌توانی');
      return;
    }
    if (p.fart >= CONFIG.maxFart) {
      if (p.isLocal) this.hooks.toast?.('💨 گازت پر است!');
      return;
    }
    p.charges--;
    p.fart++;
    this.sfx.eat();
    this.particles.burst(p.x, 1.5, p.z, { color: 0xffc4dd, n: 8, speed: 2, size: 0.8, life: 0.5, up: 1.5 });
    if (p.isLocal) {
      this.hooks.toast?.('🍽 خوردی! 💨×' + p.fart + ' آماده اگزوز');
      floatText(document.getElementById('float-layer'), '🍽 +💨', 'good');
    }
    if (this.mode === 'online') this.net.send({ t: 'ev', kind: 'eat', by: p.id });
  }

  // ── گوز! ──
  tryFart(p) {
    if (!p.alive || p.fart <= 0) {
      if (p.isLocal) this.hooks.toast?.(p.fart <= 0 ? '❌ اول شیاف بخور تا گاز بگیری!' : '❌ الان نمی‌توانی');
      return;
    }
    p.fart--;
    p.fartBuff = CONFIG.fartBoostTime;
    this.sfx.fart();
    const bx = p.x - Math.sin(p.yaw) * 0.6, bz = p.z - Math.cos(p.yaw) * 0.6;
    this.particles.burst(bx, 0.4, bz, { color: 0x9dff6a, n: 20, speed: 5, size: 1.9, life: 1.1, up: 1.2, dir: { x: -Math.sin(p.yaw), z: -Math.cos(p.yaw) } });
    this.particles.burst(bx, 0.3, bz, { color: 0xf4ff9a, n: 10, speed: 3, size: 1.4, life: 0.9 });
    if (p.isLocal) {
      this.hooks.toast?.('💨 فرار با گاز! سرعت دوبرابر');
      floatText(document.getElementById('float-layer'), '💨💨💨', 'good');
      this.shake = Math.min(1, this.shake + 0.3);
      if (navigator.vibrate) navigator.vibrate(60);
    }
    if (this.mode === 'online') this.net.send({ t: 'ev', kind: 'fart', by: p.id });
  }

  // ── قدرت ویژه کاراکتر ──
  tryPower(p) {
    if (!p.alive || p.powerCd > 0) {
      if (p.isLocal && p.powerCd > 0) this.hooks.toast?.('⏳ قدرت هنوز آماده نیست');
      return;
    }
    const pw = p.char.power;
    p.powerCd = pw.cd;
    if (pw.id === 'dash') {
      p.dashT = CONFIG.dashTime;
      this.sfx.dash();
      this.particles.burst(p.x, 0.6, p.z, { color: 0xffd166, n: 14, speed: 4, size: 0.9, life: 0.5 });
      if (p.isLocal) this.hooks.toast?.('⚡ شتاب!');
    } else if (pw.id === 'shield') {
      p.shieldT = CONFIG.shieldTime;
      this.sfx.shield();
      this.particles.burst(p.x, 1.0, p.z, { color: 0x5ec8ff, n: 16, speed: 3.5, size: 1, life: 0.7 });
      if (p.isLocal) this.hooks.toast?.('🛡️ سپر فعال شد!');
    } else if (pw.id === 'magnet') {
      p.magnetT = CONFIG.magnetTime;
      this.sfx.magnet();
      this.particles.burst(p.x, 1.0, p.z, { color: 0xff5fa2, n: 16, speed: 4, size: 0.9, life: 0.6 });
      if (p.isLocal) this.hooks.toast?.('🧲 جذب فعال شد!');
      if (this.mode === 'online' && this.isHost) this.magnetUntil.set(p.id, this.clock + CONFIG.magnetTime);
      if (this.mode === 'online' && !this.isHost) this.net.send({ t: 'ev', kind: 'power', by: p.id, pw: 'magnet', dur: CONFIG.magnetTime });
    }
    if (navigator.vibrate && p.isLocal) navigator.vibrate(30);
    if (this.mode === 'online') this.net.send({ t: 'ev', kind: 'power', by: p.id, pw: pw.id });
  }

  // ── آیتم زمینی (برداشتن توسط میزبان تشخیص داده می‌شود) ──
  hostItems(dt) {
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      // میزبان: خودش و ربات‌ها — مهمان: فقط خودش (بقیه را میزبان یا خودشان چک می‌کنند)
      if (this.isHost) {
        if (!p.isLocal && !p.isBot) continue;
      } else if (!p.isLocal) continue;
      // شیاف
      for (const it of this.items) {
        if (!it.active) continue;
        if (dist2d(p.x, p.z, it.x, it.z) < 0.95) this.collectItem(it, p);
      }
      // آیتم قدرت
      for (const it of this.pups) {
        if (!it.active) continue;
        if (dist2d(p.x, p.z, it.x, it.z) < 1.0) this.collectPup(it, p);
      }
    }
  }
  collectItem(it, p) {
    if (p.charges >= CONFIG.maxCharges) return; // ظرفیت پر — شیاف بماند
    it.active = false;
    it.mesh.visible = false;
    p.charges = Math.min(CONFIG.maxCharges, p.charges + 1);
    this.sfx.pickup();
    this.particles.burst(it.x, it.z ? 0.5 : 0.5, it.z, { color: 0xff5fa2, n: 10, speed: 3, size: 1, life: 0.5, up: 1.5 });
    if (p.isLocal) {
      this.hooks.toast?.('💊 شیاف گرفتی! (' + p.charges + ' از ' + CONFIG.maxCharges + ')');
      floatText(document.getElementById('float-layer'), '💊 +۱', 'good');
    }
    // respawn بعدی فقط توسط میزبان زمان‌بندی می‌شود
    if (this.isHost) this.scheduleRespawn(it, 'item');
    if (this.mode === 'online') this.net.send({ t: 'ev', kind: 'pick', by: p.id, id: it.id });
  }
  collectPup(it, p) {
    it.active = false;
    it.mesh.visible = false;
    const def = POWERUPS[it.kind];
    if (it.kind === 'boost') { p.boostT = 1.2; p.dashT = Math.max(p.dashT, 1.2); }
    if (it.kind === 'shield') p.shieldT = 5;
    if (it.kind === 'magnet') {
      p.magnetT = CONFIG.magnetTime;
      if (this.isHost) this.magnetUntil.set(p.id, this.clock + CONFIG.magnetTime);
      if (!this.isHost && this.mode === 'online') this.net.send({ t: 'ev', kind: 'power', by: p.id, pw: 'magnet', dur: CONFIG.magnetTime });
    }
    this.sfx.powerup();
    this.particles.burst(it.x, 0.7, it.z, { color: new THREE.Color(def.color).getHex(), n: 14, speed: 3.5, size: 1, life: 0.6, up: 1.6 });
    if (p.isLocal) {
      this.hooks.toast?.(def.icon + ' ' + def.name + ': ' + def.desc);
      floatText(document.getElementById('float-layer'), def.icon + ' ' + def.name, 'good');
    }
    if (this.isHost) this.scheduleRespawn(it, 'pup');
    if (this.mode === 'online') this.net.send({ t: 'ev', kind: 'pick', by: p.id, id: it.id });
  }
  scheduleRespawn(it, type) {
    const delay = type === 'item' ? 3.5 + this.rng() * 4 : 9 + this.rng() * 7;
    const mid = this.matchId;
    setTimeout(() => {
      if (!this.running || this.phase === 'idle' || mid !== this.matchId) return;
      // مکان تازه
      const spots = type === 'item' ? ITEM_SPOTS : POWER_SPOTS;
      const s = spots[Math.floor(this.rng() * spots.length)];
      it.x = s[0]; it.z = s[1];
      it.active = true;
      it.mesh.visible = true;
      it.mesh.position.set(it.x, it.mesh.position.y, it.z);
      if (this.mode === 'online' && this.isHost) this.net.send({ t: 'ev', kind: 'respawn', id: it.id, x: it.x, z: it.z, ty: type });
    }, delay * 1000);
  }

  hostMagnets(dt) {
    for (const p of this.players.values()) {
      const until = this.magnetUntil.get(p.id) || 0;
      const active = p.magnetT > 0 || until > this.clock;
      if (!active || !p.alive) continue;
      for (const it of this.items) {
        if (!it.active) continue;
        const d = dist2d(p.x, p.z, it.x, it.z);
        if (d < CONFIG.magnetRadius && d > 0.05) {
          const k = Math.min(1, dt * 5);
          it.x += (p.x - it.x) * k;
          it.z += (p.z - it.z) * k;
          it.mesh.position.x = it.x;
          it.mesh.position.z = it.z;
        }
      }
    }
  }

  // ── ربات ──
  updateBot(b, dt) {
    const p = b.p;
    this.tickBuffs(p, dt);
    if (!p.alive) return;
    const out = b.update(dt, this);
    let sp = CONFIG.walkSpeed * p.char.speed * b.diff.speed;
    if (p.dashT > 0) sp *= CONFIG.dashMul;
    if (p.fartBuff > 0) sp *= CONFIG.fartBoostMul;

    const yaw = this.camYaw; // نه — ربات جهت خودش را دارد
    // جهت حرکت نسبت به جهت نگاه خود ربات؟ ربات‌ها world-relative حرکت می‌کنند (ساده‌تر)
    const dxo = out.mx, dzo = out.mz;
    const mag = Math.hypot(dxo, dzo);
    let dx = 0, dz = 0;
    if (mag > 0.05) { dx = dxo / Math.max(1, mag); dz = dzo / Math.max(1, mag); }
    void yaw;

    const accel = mag > 0.05 ? 10 : 8;
    p.vx += (dx * sp - p.vx) * Math.min(1, accel * dt);
    p.vz += (dz * sp - p.vz) * Math.min(1, accel * dt);
    let nx = p.x + p.vx * dt, nz = p.z + p.vz * dt;
    [nx, nz] = resolveCollisions(nx, nz, CONFIG.playerRadius, this.colliders);
    p.x = nx; p.z = nz;
    if (mag > 0.05) p.yaw = Math.atan2(dx, dz);
    else if (out.lookYaw !== undefined) p.yaw = angleLerp(p.yaw, out.lookYaw, Math.min(1, dt * 6));

    // پرش گاهی
    if (p.y <= 0 && Math.random() < dt * 0.3) p.vy = CONFIG.jumpSpeed;
    p.vy -= CONFIG.gravity * dt;
    p.y += p.vy * dt;
    if (p.y <= 0) { p.y = 0; p.vy = 0; }

    if (out.wantHit) this.tryHit(p);
    if (out.wantEat) this.tryEat(p);
    if (out.wantFart) this.tryFart(p);
    if (out.wantPower) this.tryPower(p);

    if (p.fartBuff > 0) {
      p._fartAcc = (p._fartAcc || 0) + dt;
      if (p._fartAcc > 0.08) {
        p._fartAcc = 0;
        this.particles.burst(p.x - Math.sin(p.yaw) * 0.5, 0.35, p.z - Math.cos(p.yaw) * 0.5,
          { color: 0x9dff6a, n: 3, speed: 1.2, size: 1.6, life: 0.9, up: 0.8 });
      }
    }
    this.moveMesh(p, dt, Math.hypot(p.vx, p.vz));
  }

  hostRespawn(p, dt) {
    if (p.alive) return;
    p.respawnT -= dt;
    p.mesh.visible = false;
    if (p.respawnT <= 0) {
      const s = PLAYER_SPAWNS[Math.floor(this.rng() * PLAYER_SPAWNS.length)];
      p.x = s[0]; p.z = s[1]; p.tx = s[0]; p.tz = s[1];
      p.hp = CONFIG.hpMax;
      p.alive = true;
      p.vx = 0; p.vz = 0; p.stunT = 0;
      p.mesh.visible = true;
      this.particles.burst(p.x, 1, p.z, { color: 0x7dff9a, n: 16, speed: 3, size: 1, life: 0.7 });
      if (this.mode === 'online') this.net.send({ t: 'ev', kind: 'respawnP', id: p.id, x: p.x, z: p.z });
      if (p.isLocal) this.hooks.toast?.('✨ برگشتی! حالا بزن');
    }
  }

  // ── حرکت مِش ──
  moveMesh(p, dt, speed) {
    if (!p.mesh) return;
    if (!p.alive && this.isHost) { p.mesh.visible = false; return; }
    p.mesh.visible = p.alive;
    p.mesh.position.set(p.x, p.y, p.z);
    p.mesh.rotation.y = p.yaw;
    const sp = speed ?? Math.hypot(p.vx, p.vz);
    p.animT += dt;
    animateCharacter(p.mesh, dt, sp, p.y > 0.05, p.animT);
    // مقاوم در برابر پس‌زنی
    p.vx *= Math.pow(0.02, dt);
    p.vz *= Math.pow(0.02, dt);
  }

  // ── نشانگر هدف (کونِ رو به ماست؟) ──
  updateTargetMarker(p) {
    const range = CONFIG.hitRange * p.char.rangeMul;
    let found = false;
    for (const q of this.players.values()) {
      const show = q !== p && q.alive && q.mesh && q.mesh.userData.marker;
      if (!show) continue;
      const d = dist2d(p.x, p.z, q.x, q.z);
      let inArc = false;
      if (d <= range + 0.45 && p.charges > 0 && p.hitCd <= 0) {
        const ang = Math.atan2(q.x - p.x, q.z - p.z);
        inArc = Math.abs(normAng(ang - p.yaw)) < (CONFIG.hitArc * Math.PI / 180) / 2 + 0.35;
      }
      q.mesh.userData.marker.visible = inArc;
      if (inArc && d < 4) found = true;
    }
    const cross = document.getElementById('crosshair');
    if (cross) cross.classList.toggle('target', found && p.charges > 0);
  }

  // ══════════════════════ دوربین ══════════════════════
  updateCamera(dt) {
    const p = this.local;
    if (!p) {
      this.camera.position.set(0, 10, 20);
      this.camera.lookAt(0, 0, 0);
      return;
    }
    const headY = p.y + (this.firstPerson ? 1.58 : 1.35);
    const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw);
    // نگاه عمودی برای جهت جلو
    const pitch = this.camPitch;

    let camX, camY, camZ;
    if (this.firstPerson) {
      camX = p.x; camY = headY + 0.1; camZ = p.z;
      const dir = new THREE.Vector3(
        Math.sin(this.camYaw) * Math.cos(pitch),
        Math.sin(pitch),
        Math.cos(this.camYaw) * Math.cos(pitch),
      );
      this.camera.position.set(camX, camY, camZ);
      this.camera.lookAt(camX + dir.x, camY + dir.y, camZ + dir.z);
      if (p.mesh) p.mesh.visible = false;
    } else {
      // سوم‌شخص با برخورد دوربین
      const dist = 5.2;
      let d = dist;
      const step = 0.35;
      while (d > 1.2) {
        const tx = p.x - fx * d, tz = p.z - fz * d;
        if (!this.pointInWall(tx, tz)) break;
        d -= step;
      }
      camX = p.x - fx * d;
      camZ = p.z - fz * d;
      camY = headY + 0.9 + Math.max(0, -pitch) * 1.4;
      if (p.mesh) p.mesh.visible = p.alive;
      const look = new THREE.Vector3(
        Math.sin(this.camYaw) * Math.cos(pitch * 0.6),
        Math.sin(pitch * 0.6),
        Math.cos(this.camYaw) * Math.cos(pitch * 0.6),
      );
      this.camera.position.set(camX, camY, camZ);
      this.camera.lookAt(p.x + look.x * 3, headY + look.y * 3 + 0.2, p.z + look.z * 3);
    }

    // لرزش دوربین
    if (this.shake > 0.01) {
      const s = this.shake * 0.14;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
      this.camera.position.z += (Math.random() - 0.5) * s;
    }
  }
  pointInWall(x, z) {
    for (const c of this.colliders) {
      if (x > c.x1 - 0.3 && x < c.x2 + 0.3 && z > c.z1 - 0.3 && z < c.z2 + 0.3 && c.h > 0.8) return true;
    }
    return false;
  }
  applyCameraToPlayer(snap = false) {
    if (!this.local) return;
    if (snap) {
      this.camYaw = this.local.yaw;
      this.camPitch = -0.1;
    }
  }

  // ══════════════════════ پایان بازی ══════════════════════
  endMatch() {
    if (this.phase === 'ended') return;
    this.phase = 'ended';
    const rows = [...this.players.values()]
      .map(p => ({ id: p.id, name: p.name, score: p.score, me: p.id === this.myId, charId: p.charId }))
      .sort((a, b) => b.score - a.score);
    const top = rows[0];
    const tie = rows.length > 1 && rows[1].score === top.score && top.score > 0;
    this.winner = tie ? null : top;
    if (top && top.me && !tie) this.sfx.win();
    else this.sfx.lose();
    // اعلام پایان به مهمان‌ها
    if (this.isHost && this.mode === 'online' && this.net?.connected) {
      this.net.send({ t: 'snap', time: Math.max(0, this.time), ended: true, players: this.serializeState(), ...this.serializeItems() });
    }
    document.exitPointerLock?.();
    this.hooks.end?.({ rows, winner: this.winner, tie });
  }

  // ══════════════════════ شبکه ══════════════════════
  netUpdate(dt) {
    // ارسال موقعیت
    this.netAccPos += dt;
    if (this.netAccPos >= CONFIG.tickNet) {
      this.netAccPos = 0;
      const p = this.local;
      if (p) this.net.send({ t: 'pos', x: +p.x.toFixed(3), z: +p.z.toFixed(3), y: +p.y.toFixed(3), yaw: +p.yaw.toFixed(3), moving: !!p.moving });
      // موقعیت ربات‌ها (میزبان)
      if (this.isHost) {
        for (const b of this.bots) {
          const bp = b.p;
          this.net.send({ t: 'pos', id: bp.id, x: +bp.x.toFixed(3), z: +bp.z.toFixed(3), y: +bp.y.toFixed(3), yaw: +bp.yaw.toFixed(3), moving: Math.hypot(bp.vx, bp.vz) > 0.5 });
        }
      }
    }
    // اسنپ‌شات میزبان
    if (this.isHost) {
      this.netAccSnap += dt;
      if (this.netAccSnap >= CONFIG.snapshotNet) {
        this.netAccSnap = 0;
        this.net.send({ t: 'snap', time: this.time, ended: this.phase === 'ended', players: this.serializeState(), ...this.serializeItems() });
      }
    }
  }
  serializeState() {
    const o = {};
    for (const p of this.players.values()) {
      o[p.id] = { s: p.score, h: Math.round(p.hp), a: p.alive, x: +p.x.toFixed(2), z: +p.z.toFixed(2) };
    }
    return o;
  }

  // رویدادهای دریافتی از شبکه (توسط main.js فراخوانی می‌شود)
  onNet(msg) {
    switch (msg.t) {
      case 'start': {
        this.startMatch({ roster: msg.roster, seed: msg.seed, items: msg.items, pups: msg.pups });
        break;
      }
      case 'pos': {
        // برای ربات‌ها id مستقیم می‌آید، برای انسان‌ها از from
        const id = msg.id || msg.from;
        const p = this.players.get(id);
        if (p && !p.isLocal) {
          p.tx = msg.x; p.tz = msg.z; p.tyaw = msg.yaw;
        }
        break;
      }
      case 'snap': {
        this.time = msg.time;
        for (const [id, st] of Object.entries(msg.players || {})) {
          const p = this.players.get(id);
          if (!p) continue;
          p.score = st.s;
          const wasAlive = p.alive;
          p.hp = st.h;
          if (p.isLocal) {
            if (!wasAlive && st.a) {
              // respawn شدم
              p.x = st.x; p.z = st.z;
              p.mesh.visible = true;
              this.particles.burst(p.x, 1, p.z, { color: 0x7dff9a, n: 16, speed: 3, size: 1, life: 0.7 });
              this.hooks.toast?.('✨ برگشتی!');
            }
            p.alive = st.a;
          } else {
            p.alive = st.a;
            if (!wasAlive && st.a) { p.x = st.x; p.z = st.z; p.tx = st.x; p.tz = st.z; }
          }
        }
        // آیتم‌ها
        if (msg.items) for (const si of msg.items) {
          const it = this.items.find(i => i.id === si.id);
          if (it) {
            it.active = si.a;
            it.mesh.visible = si.a;
            if (it.x !== si.x || it.z !== si.z) { it.x = si.x; it.z = si.z; it.mesh.position.x = si.x; it.mesh.position.z = si.z; }
          }
        }
        if (msg.pups) for (const si of msg.pups) {
          const it = this.pups.find(i => i.id === si.id);
          if (it) { it.active = si.a; it.mesh.visible = si.a; }
        }
        if (msg.ended && this.phase !== 'ended') this.endMatch();
        break;
      }
      case 'ev': this.onRemoteEv(msg); break;
      case 'lobby': break;
    }
  }

  onRemoteEv(msg) {
    switch (msg.kind) {
      case 'hit': {
        // اگر فرستنده خودم هستم قبلاً اعمال کرده‌ام
        if (msg.by === this.myId) return;
        const atk = this.players.get(msg.by);
        // میزبان: امتیاز مهاجم را به‌صورت مرجع ثبت می‌کند
        if (this.isHost && atk) atk.score += 1;
        this.applyHit(msg);
        const victim = this.players.get(msg.to);
        const attacker = this.players.get(msg.by);
        if (attacker?.isLocal) { /* ناممکن */ }
        if (victim?.isLocal) {
          this.sfx.hurt();
          this.shake = 1;
          document.getElementById('screen-game')?.classList.add('hurt');
          setTimeout(() => document.getElementById('screen-game')?.classList.remove('hurt'), 320);
        }
        if (attacker && !attacker.isLocal) this.hooks.toast?.('👊 ' + attacker.name + ' به ' + (victim?.name || '') + ' زد!');
        break;
      }
      case 'pick': {
        const isItem = this.items.some(i => i.id === msg.id);
        const it = this.items.find(i => i.id === msg.id) || this.pups.find(i => i.id === msg.id);
        if (it) {
          it.active = false;
          it.mesh.visible = false;
          this.particles.burst(it.x, 0.5, it.z, { color: 0xff5fa2, n: 8, speed: 3, size: 1, life: 0.5, up: 1.5 });
          // میزبانِ اتاق زمان بازگشت آیتم را تعیین می‌کند
          if (this.isHost && this.mode === 'online') this.scheduleRespawn(it, isItem ? 'item' : 'pup');
        }
        break;
      }
      case 'respawn': {
        const it = this.items.find(i => i.id === msg.id) || this.pups.find(i => i.id === msg.id);
        if (it) {
          it.x = msg.x; it.z = msg.z;
          it.active = true;
          it.mesh.visible = true;
          it.mesh.position.set(msg.x, it.mesh.position.y, msg.z);
        }
        break;
      }
      case 'respawnP': {
        const p = this.players.get(msg.id);
        if (p && !p.isLocal) {
          const was = p.alive;
          p.alive = true; p.hp = CONFIG.hpMax;
          p.x = msg.x; p.z = msg.z; p.tx = msg.x; p.tz = msg.z;
          if (!was) this.particles.burst(p.x, 1, p.z, { color: 0x7dff9a, n: 14, speed: 3, size: 1, life: 0.7 });
        }
        break;
      }
      case 'eat': {
        const p = this.players.get(msg.by);
        if (p && !p.isLocal) {
          this.sfx.eat();
          this.particles.burst(p.x, 1.5, p.z, { color: 0xffc4dd, n: 7, speed: 2, size: 0.8, life: 0.5, up: 1.5 });
        }
        break;
      }
      case 'fart': {
        const p = this.players.get(msg.by);
        if (p && !p.isLocal) {
          this.sfx.fart();
          const bx = p.x - Math.sin(p.yaw) * 0.6, bz = p.z - Math.cos(p.yaw) * 0.6;
          this.particles.burst(bx, 0.4, bz, { color: 0x9dff6a, n: 16, speed: 4, size: 1.8, life: 1, up: 1.2 });
        }
        break;
      }
      case 'power': {
        const p = this.players.get(msg.by);
        if (!p) break;
        if (msg.pw === 'magnet') {
          if (this.isHost) this.magnetUntil.set(msg.by, this.clock + (msg.dur || CONFIG.magnetTime));
          p.magnetT = msg.dur || CONFIG.magnetTime;
        }
        if (p.isLocal) break;
        this.particles.burst(p.x, 1, p.z, { color: 0xffd166, n: 10, speed: 3, size: 0.9, life: 0.5 });
        break;
      }
    }
  }

  // ══════════════════════ HUD ══════════════════════
  pushHud() {
    const p = this.local;
    if (!p) return;
    const all = [...this.players.values()].sort((a, b) => b.score - a.score);
    const myRank = all.findIndex(x => x.id === p.id) + 1;
    const leader = all[0];
    this.hooks.hud?.({
      time: this.time,
      hp: Math.max(0, Math.round(p.hp)),
      charges: p.charges,
      fart: p.fart,
      score: p.score,
      rank: myRank,
      leader: leader ? leader.score : 0,
      leaderName: leader ? leader.name : '',
      powerIcon: p.char.power.icon,
      powerCd: p.powerCd,
      powerMax: p.char.power.cd,
      phase: this.phase,
      board: all.slice(0, 6).map(x => ({ name: x.name, score: x.score, me: x.id === p.id })),
      showBoard: !!this.showBoard || this.phase === 'countdown',
      firstPerson: this.firstPerson,
    });
  }

  // ══════════════════════ ترکیب/کمک ══════════════════════
  nearestEnemy(p, maxD) {
    let best = null, bd = maxD;
    for (const q of this.players.values()) {
      if (q === p || !q.alive) continue;
      const d = dist2d(p.x, p.z, q.x, q.z);
      if (d < bd) { bd = d; best = q; }
    }
    return best;
  }
  nearestItem(x, z, maxD) {
    let best = null, bd = maxD;
    for (const it of this.items) {
      if (!it.active) continue;
      const d = dist2d(x, z, it.x, it.z);
      if (d < bd) { bd = d; best = it; }
    }
    return best;
  }
  itemsNear(x, z, r) {
    let n = 0;
    for (const it of this.items) if (it.active && dist2d(x, z, it.x, it.z) < r) n++;
    return n;
  }
  randomSpawnPoint() {
    return PLAYER_SPAWNS[Math.floor(Math.random() * PLAYER_SPAWNS.length)];
  }

  pause(on = true) {
    this.paused = on;
    if (on) document.exitPointerLock?.();
    else if (!this.isTouch) this.requestPointerLock();
  }

  quit() {
    this.running = false;
    this.phase = 'idle';
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('orientationchange', this._onResize);
    window.removeEventListener('keydown', this._kd);
    window.removeEventListener('keyup', this._ku);
    document.removeEventListener('mousemove', this._mm);
    document.removeEventListener('pointerlockchange', this._plc);
    document.exitPointerLock?.();
    try { this.renderer.dispose(); } catch {}
  }
}

function normAng(a) {
  a %= TAU;
  if (a > Math.PI) a -= TAU;
  if (a < -Math.PI) a += TAU;
  return a;
}
function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
