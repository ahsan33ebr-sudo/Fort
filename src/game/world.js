// ساخت خانه سه‌بعدی: دیوارها، اتاق‌ها، مبلمان، نقاط تولد شیاف و آیتم‌ها
import * as THREE from 'three';

export const HOUSE = {
  minX: -16, maxX: 16, minZ: -12, maxZ: 12,
  wallH: 3.0, wallT: 0.3,
};

// ── نقاط تولد شیاف (روی زمین) ──
export const ITEM_SPOTS = [
  // آشپزخانه
  [-14.2, -10.4], [-11.5, -7.6], [-7.4, -9.8], [-13.6, -4.2], [-8.4, -3.0],
  // حمام
  [-13.2, 5.6], [-12.4, 8.6], [-9.6, 3.2], [-10.2, 10.6],
  // پذیرایی
  [-4.6, -10.6], [4.4, -10.2], [-3.4, -5.2], [4.9, -4.6], [0, -3.4],
  [-4.4, 4.8], [4.6, 6.4], [0, 9.6], [-3.6, 10.8],
  // اتاق خواب
  [9.4, -10.4], [13.8, -8.6], [9.0, -4.4], [14.2, -2.2],
  // کتابخانه
  [9.2, 3.0], [13.6, 4.2], [9.8, 10.4], [13.4, 9.6],
];

// ── نقاط تولد آیتم‌های قدرت ──
export const POWER_SPOTS = [
  [-11.5, -1.2], [0, 0], [11.5, -1.0], [-12.0, 6.0], [0, -10.8], [11.8, 7.4],
];

// ── نقاط تولد بازیکنان ──
export const PLAYER_SPAWNS = [
  [0, 8.5], [0, -8.0], [-11.5, -4.2], [11.5, -6.5], [-11.5, 5.5], [11.5, 5.5],
  [-3.8, 2.0], [3.8, -2.0],
];

const C = {
  floor: 0x8a6f52, floorAlt: 0x7d6449, wall: 0xe8dcc8, wallIn: 0xd9cbb4,
  wood: 0x9c6b3f, woodDark: 0x7a5230, fabric: 0x4a6fa5, fabric2: 0x58a17a,
  white: 0xf2f2f2, dark: 0x3a3a44, tile: 0xbfd8d8, accent: 0xff5fa2,
  green: 0x6fae72, bed: 0x8e7cc3, metal: 0xb8bcc8,
};

function box(scene, colliders, x, y, z, w, h, d, color, opts = {}) {
  const mat = new THREE.MeshStandardMaterial({
    color, roughness: opts.rough ?? 0.85, metalness: opts.metal ?? 0.05,
    emissive: opts.emissive ?? 0x000000, emissiveIntensity: opts.emi ?? 0,
  });
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y + h / 2, z);
  m.castShadow = opts.shadow !== false;
  m.receiveShadow = true;
  scene.add(m);
  if (opts.collide !== false) {
    colliders.push({ x1: x - w / 2, z1: z - d / 2, x2: x + w / 2, z2: z + d / 2, h: y + h });
  }
  return m;
}

// دیوار بین دو نقطه (فقط محوری)
function wall(scene, colliders, x1, z1, x2, z2, h = HOUSE.wallH, t = HOUSE.wallT, color = C.wall) {
  const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
  const w = Math.abs(x2 - x1) + t, d = Math.abs(z2 - z1) + t;
  return box(scene, colliders, cx, 0, cz, Math.max(w, t), h, Math.max(d, t), color, { rough: 0.95 });
}

// پنجره تزئینی روی دیوار
function windowPane(scene, x, y, z, w, h, rotY = 0) {
  const g = new THREE.Group();
  const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.16, h + 0.16, 0.1),
    new THREE.MeshStandardMaterial({ color: 0x6b5138, roughness: 0.8 }));
  const glass = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.12),
    new THREE.MeshStandardMaterial({ color: 0x9fdcff, emissive: 0x7ec8ff, emissiveIntensity: 0.7, roughness: 0.2 }));
  g.add(frame, glass);
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  scene.add(g);
}

// تابلوی دیواری
function picture(scene, x, y, z, w, h, color, rotY = 0) {
  const g = new THREE.Group();
  const fr = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, h + 0.1, 0.06),
    new THREE.MeshStandardMaterial({ color: 0x513a24, roughness: 0.9 }));
  const cv = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.07),
    new THREE.MeshStandardMaterial({ color, roughness: 0.7 }));
  g.add(fr, cv);
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  scene.add(g);
}

// فرش
function rug(scene, x, z, w, d, color) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.04, d),
    new THREE.MeshStandardMaterial({ color, roughness: 1 }));
  m.position.set(x, 0.02, z);
  m.receiveShadow = true;
  scene.add(m);
}

// گلدان
function plant(scene, colliders, x, z, s = 1) {
  box(scene, colliders, x, 0, z, 0.5 * s, 0.45 * s, 0.5 * s, 0xa5613f);
  const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.42 * s, 10, 8),
    new THREE.MeshStandardMaterial({ color: C.green, roughness: 0.9 }));
  leaf.position.set(x, 0.45 * s + 0.35 * s, z);
  leaf.scale.y = 1.25;
  leaf.castShadow = true;
  scene.add(leaf);
}

export function buildHouse(scene) {
  const colliders = [];
  const H = HOUSE.wallH, T = HOUSE.wallT;
  const { minX, maxX, minZ, maxZ } = HOUSE;

  // ── نورپردازی ──
  scene.add(new THREE.HemisphereLight(0xfff3e0, 0x5a4a6a, 1.0));
  const sun = new THREE.DirectionalLight(0xffe8c4, 1.25);
  sun.position.set(14, 22, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -24; sun.shadow.camera.right = 24;
  sun.shadow.camera.top = 20; sun.shadow.camera.bottom = -20;
  sun.shadow.camera.far = 60;
  sun.shadow.bias = -0.0015;
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xbfd4ff, 0.35);
  fill.position.set(-12, 14, -8);
  scene.add(fill);

  // ── کف ──
  const floor = new THREE.Mesh(
    new THREE.BoxGeometry(maxX - minX + T, 0.3, maxZ - minZ + T),
    new THREE.MeshStandardMaterial({ color: C.floor, roughness: 0.92 }),
  );
  floor.position.set(0, -0.15, 0);
  floor.receiveShadow = true;
  scene.add(floor);
  // کاشی حمام
  const bathFloor = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.02, 11.6),
    new THREE.MeshStandardMaterial({ color: C.tile, roughness: 0.55 }));
  bathFloor.position.set(-10.9, 0.011, 5.9);
  bathFloor.receiveShadow = true;
  scene.add(bathFloor);
  // چمن بیرون (حیاط)
  const yard = new THREE.Mesh(new THREE.PlaneGeometry(140, 140),
    new THREE.MeshStandardMaterial({ color: 0x3f5e3a, roughness: 1 }));
  yard.rotation.x = -Math.PI / 2;
  yard.position.y = -0.31;
  yard.receiveShadow = true;
  scene.add(yard);

  // ── دیوارهای بیرونی (درِ ورودی جنوبی) ──
  wall(scene, colliders, minX, minZ, maxX, minZ);              // شمال
  wall(scene, colliders, minX, minZ, minX, maxZ);              // غرب
  wall(scene, colliders, maxX, minZ, maxX, maxZ);              // شرق
  wall(scene, colliders, minX, maxZ, -1.7, maxZ);              // جنوب چپ
  wall(scene, colliders, 1.7, maxZ, maxX, maxZ);               // جنوب راست
  // سردر در
  box(scene, colliders, 0, H - 0.55, maxZ, 3.4 + T, 0.55, T, C.wall, { collide: false });

  // ── دیوارهای داخلی ──
  // چپ: آشپزخانه (بالا) / حمام (پایین) — جداره x=-6 با دو در
  wall(scene, colliders, -6, minZ, -6, -6);
  wall(scene, colliders, -6, -4, -6, 4);
  wall(scene, colliders, -6, 6, -6, maxZ);
  // جداره افقی چپ با در
  wall(scene, colliders, minX, 0, -11, 0);
  wall(scene, colliders, -9, 0, -6, 0);
  // راست: اتاق خواب (بالا) / کتابخانه (پایین)
  wall(scene, colliders, 6, minZ, 6, -6);
  wall(scene, colliders, 6, -4, 6, 4);
  wall(scene, colliders, 6, 6, 6, maxZ);
  wall(scene, colliders, 6, 0, 9, 0);
  wall(scene, colliders, 11, 0, maxX, 0);

  // ── آشپزخانه ──
  box(scene, colliders, -13.6, 0, -11.2, 4.6, 1.0, 0.85, C.white);        // کانتر
  box(scene, colliders, -9.6, 0, -11.2, 2.6, 1.0, 0.85, C.white);
  box(scene, colliders, -14.9, 0, -9.4, 1.2, 2.0, 1.1, 0xdfe6ea);         // یخچال
  box(scene, colliders, -11.6, 0, -6.6, 2.6, 0.78, 1.5, C.wood);          // میز ناهارخوری
  box(scene, colliders, -13.4, 0, -6.6, 0.55, 0.5, 0.55, C.woodDark, { collide: true }); // صندلی
  box(scene, colliders, -9.8, 0, -6.6, 0.55, 0.5, 0.55, C.woodDark, { collide: true });
  box(scene, colliders, -11.6, 0, -5.4, 0.55, 0.5, 0.55, C.woodDark, { collide: true });
  box(scene, colliders, -15.2, 0, -5.0, 0.7, 1.6, 1.6, 0x88a4c9);         // اجاق/کابینت
  picture(scene, -12, 1.9, -11.9, 1.4, 1.0, 0xffd166, 0);
  windowPane(scene, -16.1, 1.7, -6.5, 1.8, 1.3, Math.PI / 2);
  windowPane(scene, -16.1, 1.7, -2.0, 1.8, 1.3, Math.PI / 2);
  plant(scene, colliders, -7.0, -10.8, 1.1);

  // ── حمام ──
  box(scene, colliders, -14.6, 0, 3.4, 1.7, 0.75, 2.8, 0xe8f4f4);         // وان
  box(scene, colliders, -13.4, 0, 10.7, 0.9, 0.8, 1.0, C.white);          // توالت
  box(scene, colliders, -10.2, 0, 11.2, 1.5, 0.9, 0.7, C.white);          // روشویی
  box(scene, colliders, -15.2, 0, 8.0, 0.6, 2.0, 3.2, 0xcfe3e8);          // کمد حوله
  picture(scene, -10.9, 1.8, 11.85, 1.2, 0.9, 0x9fdcff, Math.PI);
  windowPane(scene, -16.1, 1.7, 7.5, 1.6, 1.2, Math.PI / 2);
  rug(scene, -11.4, 7.4, 2.4, 1.8, 0x7fd0d0);

  // ── پذیرایی ──
  rug(scene, 0, -7.4, 6.4, 4.2, 0xb85a7a);
  box(scene, colliders, 0, 0, -9.8, 3.6, 0.8, 1.3, C.fabric);              // مبل
  box(scene, colliders, 0, 0.8, -10.35, 3.6, 0.6, 0.25, C.fabric, { collide: false }); // پشتی
  box(scene, colliders, -4.6, 0, -7.6, 1.2, 0.8, 3.0, C.fabric2);         // مبل کناری
  box(scene, colliders, 0, 0, -7.3, 1.8, 0.45, 1.0, C.woodDark);          // میز جلو
  box(scene, colliders, 0, 0, -11.3, 2.6, 0.6, 0.5, C.woodDark);          // زیر تلویزیون
  const tv = box(scene, colliders, 0, 0.6, -11.55, 2.2, 1.3, 0.12, 0x111118, { collide: false, emissive: 0x2244aa, emi: 0.5 });
  tv.castShadow = false;
  picture(scene, 5.9, 1.9, -8.5, 1.5, 1.1, 0xff8c42, -Math.PI / 2);
  windowPane(scene, 0, 1.8, -12.1, 2.4, 1.4, 0);
  windowPane(scene, -6.1, 1.8, -9.5, 1.8, 1.3, Math.PI / 2);
  plant(scene, colliders, 4.9, -10.9, 1.3);
  plant(scene, colliders, -5.2, 9.8, 1.1);
  box(scene, colliders, 0, 0, 5.6, 2.6, 0.9, 1.2, 0xc98d4e);              // کنسول
  // آویزهای سقف
  for (const [lx, lz] of [[0, -7], [-11.5, -6], [11.5, -6], [0, 7]]) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0xfff2c9, emissive: 0xffe9a8, emissiveIntensity: 1.4 }));
    lamp.position.set(lx, H - 0.45, lz);
    scene.add(lamp);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.7),
      new THREE.MeshStandardMaterial({ color: 0x333 }));
    rod.position.set(lx, H - 0.05, lz);
    scene.add(rod);
  }

  // ── اتاق خواب ──
  box(scene, colliders, 11.8, 0, -8.6, 2.4, 0.7, 3.2, C.bed);             // تخت
  box(scene, colliders, 11.8, 0, -10.25, 2.4, 1.1, 0.25, C.woodDark, { collide: false }); // تکیه‌گاه
  box(scene, colliders, 11.8, 0.7, -8.0, 2.3, 0.18, 1.9, 0xf0e6f7, { collide: false }); // رختخواب
  box(scene, colliders, 10.1, 0, -10.3, 0.7, 0.55, 0.7, C.woodDark);      // عسلی
  box(scene, colliders, 13.5, 0, -10.3, 0.7, 0.55, 0.7, C.woodDark);
  box(scene, colliders, 15.2, 0, -3.4, 1.0, 2.2, 2.8, C.wood);            // کمد
  box(scene, colliders, 8.2, 0, -2.0, 1.6, 0.75, 1.0, 0xc98d4e);          // میز آرایش
  picture(scene, 11.8, 2.0, -11.85, 1.6, 1.1, 0xb17de0, 0);
  windowPane(scene, 16.1, 1.7, -7.0, 1.8, 1.3, -Math.PI / 2);
  windowPane(scene, 16.1, 1.7, -2.5, 1.8, 1.3, -Math.PI / 2);
  rug(scene, 8.6, -5.6, 2.6, 2.0, 0x9b8ec9);

  // ── کتابخانه / مطالعه ──
  box(scene, colliders, 8.2, 0, 11.2, 2.6, 2.0, 0.7, C.wood);             // قفسه
  box(scene, colliders, 12.6, 0, 11.2, 2.6, 2.0, 0.7, C.wood);
  box(scene, colliders, 14.9, 0, 6.4, 1.1, 0.8, 2.6, C.woodDark);         // میز مطالعه
  box(scene, colliders, 13.6, 0, 6.4, 0.6, 0.5, 0.6, C.woodDark);         // صندلی
  box(scene, colliders, 8.0, 0, 3.0, 1.4, 1.9, 0.7, C.wood);              // قفسه کناری
  box(scene, colliders, 15.2, 0, 9.8, 0.8, 1.4, 0.8, 0x88a4c9);
  picture(scene, 10.5, 1.9, 11.85, 1.4, 1.0, 0x7dff9a, Math.PI);
  windowPane(scene, 16.1, 1.7, 4.5, 1.8, 1.3, -Math.PI / 2);
  rug(scene, 11.6, 8.4, 3.2, 2.4, 0x6fae72);
  plant(scene, colliders, 7.0, 9.9, 1.2);

  // درِ ورودی: آستانه
  const sill = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.06, 0.6),
    new THREE.MeshStandardMaterial({ color: 0x6b5138 }));
  sill.position.set(0, 0.03, 11.9);
  scene.add(sill);

  return { colliders, sun };
}

// برخورد دایره‌ای بازیکن با جعبه‌ها (حلقه‌ای push-out)
export function resolveCollisions(px, pz, r, colliders) {
  let x = px, z = pz;
  for (let iter = 0; iter < 2; iter++) {
    for (const c of colliders) {
      const cx = Math.max(c.x1, Math.min(x, c.x2));
      const cz = Math.max(c.z1, Math.min(z, c.z2));
      const dx = x - cx, dz = z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < r * r) {
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          x = cx + (dx / d) * r;
          z = cz + (dz / d) * r;
        } else {
          // مرکز داخل جعبه: کمترین محور خروج
          const left = x - c.x1, right = c.x2 - x, top = z - c.z1, bot = c.z2 - z;
          const m = Math.min(left, right, top, bot);
          if (m === left) x = c.x1 - r;
          else if (m === right) x = c.x2 + r;
          else if (m === top) z = c.z1 - r;
          else z = c.z2 + r;
        }
      }
    }
  }
  // مرز خانه
  const { minX, maxX, minZ, maxZ } = HOUSE;
  x = Math.max(minX + 0.5, Math.min(maxX - 0.5, x));
  z = Math.max(minZ + 0.5, Math.min(maxZ - 0.5, z));
  return [x, z];
}

// آیا نقطه در مسیر دید (ساده) — برای ربات‌ها
export function lineBlocked(x1, z1, x2, z2, colliders) {
  const steps = Math.ceil(Math.hypot(x2 - x1, z2 - z1) / 0.5);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = x1 + (x2 - x1) * t, z = z1 + (z2 - z1) * t;
    for (const c of colliders) {
      if (x > c.x1 && x < c.x2 && z > c.z1 && z < c.z2) return true;
    }
  }
  return false;
}
