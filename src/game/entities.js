// موجودیت‌های سه‌بعدی: بازیکن، شیاف، آیتم‌های قدرت، برچسب نام، ذرات
import * as THREE from 'three';

// ── بافت نرم (هاله) ──
let glowTex = null;
export function getGlowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.35, 'rgba(255,255,255,.45)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

// ── برچسب شناور نام بازیکن ──
export function makeNameTag(name, color = '#ffffff') {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 256, 64);
  g.font = 'bold 30px Vazirmatn, Tahoma, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const w = Math.min(240, g.measureText(name).width + 26);
  g.fillStyle = 'rgba(10,5,25,.72)';
  roundRect(g, 128 - w / 2, 8, w, 46, 14);
  g.fill();
  g.fillStyle = color;
  g.fillText(name, 128, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: true, transparent: true }));
  spr.scale.set(1.9, 0.48, 1);
  spr.center.set(0.5, 0);
  spr.position.y = 2.28;
  return spr;
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

// ── بدن کارتونی بازیکن (بدون جزئیات نامناسب — طنز فانتزی) ──
export function makeCharacterMesh(char, name) {
  const g = new THREE.Group();
  const col = new THREE.Color(char.color);
  const col2 = new THREE.Color(char.color2);
  const skin = new THREE.MeshStandardMaterial({ color: 0xf2c9a0, roughness: 0.75 });
  const cloth = new THREE.MeshStandardMaterial({ color: col, roughness: 0.8 });
  const cloth2 = new THREE.MeshStandardMaterial({ color: col2, roughness: 0.8 });

  // پاها
  const legGeo = new THREE.BoxGeometry(0.24, 0.62, 0.26);
  const legL = new THREE.Mesh(legGeo, new THREE.MeshStandardMaterial({ color: 0x3a3f5c, roughness: 0.9 }));
  legL.position.set(-0.17, 0.31, 0);
  const legR = legL.clone();
  legR.position.x = 0.17;
  // تنه (پیراهن شیاف‌گیری)
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.5, 6, 14), cloth);
  torso.position.y = 1.02;
  // کمربنده رنگی
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.14, 16), cloth2);
  belt.position.y = 0.8;
  // بازوها
  const armGeo = new THREE.CapsuleGeometry(0.11, 0.42, 4, 10);
  const armL = new THREE.Mesh(armGeo, cloth);
  armL.position.set(-0.46, 1.08, 0);
  armL.rotation.z = 0.35;
  const armR = new THREE.Mesh(armGeo, cloth);
  armR.position.set(0.46, 1.08, 0);
  armR.rotation.z = -0.35;
  // سر
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 20, 16), skin);
  head.position.y = 1.62;
  // مو
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.31, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.55),
    new THREE.MeshStandardMaterial({ color: 0x2c2320, roughness: 1 }));
  hair.position.y = 1.66;
  // چشم‌ها
  const eyeGeo = new THREE.SphereGeometry(0.055, 10, 8);
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x14141c, roughness: 0.3 });
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat); eyeL.position.set(-0.11, 1.65, 0.26);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat); eyeR.position.set(0.11, 1.65, 0.26);
  // دهان خندان
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.025, 6, 12, Math.PI),
    new THREE.MeshStandardMaterial({ color: 0x8c3b4a }));
  mouth.position.set(0, 1.53, 0.27);
  mouth.rotation.x = Math.PI;
  // «کون» بزرگ کارتونی در پشت — هدف ضربه! 🍑
  const butt = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 12), cloth2);
  butt.position.set(0, 0.78, -0.26);
  butt.scale.set(1.15, 0.9, 0.85);
  // نشانگر هدف پشت بازیکن (هنگام نزدیک شدن مهاجم)
  const marker = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.3, 4),
    new THREE.MeshStandardMaterial({ color: 0xff5fa2, emissive: 0xff5fa2, emissiveIntensity: 1.4 }));
  marker.rotation.x = Math.PI;
  marker.position.set(0, 1.35, -0.55);
  marker.visible = false;

  g.add(legL, legR, torso, belt, armL, armR, head, hair, eyeL, eyeR, mouth, butt, marker);

  // بافت‌ها سایه بگیرند
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

  // برچسب نام
  const tag = makeNameTag(name, char.color2);
  g.add(tag);

  // دسته‌ای برای انیمیشن
  g.userData = {
    legL, legR, armL, armR, head, torso, marker, tag,
    baseY: 0,
  };
  return g;
}

// انیمیشن راه رفتن / ایستادن / پرش
export function animateCharacter(mesh, dt, speed, airborne, t) {
  const u = mesh.userData;
  const walk = Math.min(1, speed / 4);
  const sw = Math.sin(t * 11) * 0.65 * walk;
  u.legL.rotation.x = sw;
  u.legR.rotation.x = -sw;
  u.armL.rotation.x = -sw * 0.8;
  u.armR.rotation.x = sw * 0.8;
  u.torso.rotation.x = airborne ? -0.18 : walk * 0.08;
  u.head.position.y = 1.62 + Math.abs(Math.sin(t * 11)) * 0.035 * walk;
}

// ── شیاف (کپسول درخشان چرخان) ──
export function makeSuppository() {
  const g = new THREE.Group();
  // بدنه سفید براق
  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.13, 0.34, 6, 16),
    new THREE.MeshStandardMaterial({ color: 0xfff6fa, roughness: 0.18, metalness: 0.05, emissive: 0xff5fa2, emissiveIntensity: 0.18 }),
  );
  body.rotation.z = Math.PI / 2;
  // نوار صورتی
  const stripe = new THREE.Mesh(
    new THREE.CylinderGeometry(0.135, 0.135, 0.12, 16),
    new THREE.MeshStandardMaterial({ color: 0xff5fa2, roughness: 0.3, emissive: 0xff5fa2, emissiveIntensity: 0.5 }),
  );
  stripe.rotation.z = Math.PI / 2;
  // نوک مخروطی
  const tip = new THREE.Mesh(
    new THREE.ConeGeometry(0.128, 0.2, 16),
    new THREE.MeshStandardMaterial({ color: 0xffc4dd, roughness: 0.25, emissive: 0xff5fa2, emissiveIntensity: 0.3 }),
  );
  tip.rotation.z = -Math.PI / 2;
  tip.position.x = 0.32;
  // هاله نورانی
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: getGlowTexture(), color: 0xff5fa2, transparent: true, opacity: 0.55,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  halo.scale.set(1.3, 1.3, 1);
  g.add(body, stripe, tip, halo);
  g.scale.setScalar(1.35);          // درشت‌تر و خوانا‌تر
  g.userData.halo = halo;
  return g;
}

// ── آیتم قدرت ──
export function makePowerup(def) {
  const g = new THREE.Group();
  const core = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.3, 0),
    new THREE.MeshStandardMaterial({ color: def.color, emissive: def.color, emissiveIntensity: 0.7, roughness: 0.3, flatShading: true }),
  );
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: getGlowTexture(), color: new THREE.Color(def.color), transparent: true, opacity: 0.5,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  halo.scale.set(1.5, 1.5, 1);
  // آیکون روی آیتم
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.font = '74px serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(def.icon, 64, 70);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const icon = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  icon.scale.set(0.62, 0.62, 1);
  icon.position.y = 0.01;
  g.add(core, halo, icon);
  g.userData.core = core;
  return g;
}

// ── سیستم ذرات ساده (گوز، برخورد، جرقه) ──
export class Particles {
  constructor(scene, max = 220) {
    this.scene = scene;
    this.pool = [];
    this.active = [];
    const geo = new THREE.SphereGeometry(0.12, 6, 5);
    for (let i = 0; i < max; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, depthWrite: false });
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      scene.add(m);
      this.pool.push(m);
    }
  }
  burst(x, y, z, { color = 0x7dff9a, n = 10, speed = 3, size = 1, life = 0.7, up = 1.4, dir = null } = {}) {
    for (let i = 0; i < n; i++) {
      const m = this.pool.pop();
      if (!m) return;
      m.visible = true;
      m.material.color.setHex(color);
      m.material.opacity = 1;
      m.position.set(x + (Math.random() - 0.5) * 0.3, y + (Math.random() - 0.5) * 0.3, z + (Math.random() - 0.5) * 0.3);
      const s = size * (0.6 + Math.random() * 0.9);
      m.scale.setScalar(s);
      const a = Math.random() * Math.PI * 2;
      let vx = Math.cos(a) * speed * (0.4 + Math.random() * 0.8);
      let vz = Math.sin(a) * speed * (0.4 + Math.random() * 0.8);
      if (dir) { vx = dir.x * speed + vx * 0.4; vz = dir.z * speed + vz * 0.4; }
      this.active.push({
        m, vx, vy: up * (0.5 + Math.random()), vz,
        life, max: life, g: 2.2,
      });
    }
  }
  update(dt) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const p = this.active[i];
      p.life -= dt;
      if (p.life <= 0) {
        p.m.visible = false;
        this.active.splice(i, 1);
        this.pool.push(p.m);
        continue;
      }
      p.vy -= p.g * dt;
      p.m.position.x += p.vx * dt;
      p.m.position.y += p.vy * dt;
      p.m.position.z += p.vz * dt;
      p.m.material.opacity = Math.max(0, p.life / p.max);
      const s = p.m.scale.x + dt * 0.8;
      p.m.scale.setScalar(s);
    }
  }
}

// ── افکت متن شناور روی صحنه (HTML روی HUD) ──
export function floatText(layer, text, cls = '') {
  if (!layer) return;
  const el = document.createElement('div');
  el.className = 'float-txt ' + cls;
  el.textContent = text;
  el.style.left = (38 + Math.random() * 24) + '%';
  el.style.top = (34 + Math.random() * 16) + '%';
  layer.appendChild(el);
  setTimeout(() => el.remove(), 1050);
}
