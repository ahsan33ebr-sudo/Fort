// تولید آیکون‌ها و اسپلش‌های اندروید به‌صورت برنامه‌ای — بدون وابستگی خارجی
// node tools/gen-icons.mjs
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

// ── رمزگذار PNG دستی ──
function crc32(buf) {
  let c, table = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (const b of buf) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePNG(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const BG = [27, 16, 48];        // #1b1030
const PINK = [255, 95, 162];
const WHITE = [255, 246, 250];
const VIOLET = [167, 139, 250];

function distSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

// آیکون: خانه بنفش + شیاف سفید-صورتی
function drawIcon(size) {
  const img = Buffer.alloc(size * size * 4);
  const put = (x, y, c, a = 255) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const i = (y * size + x) * 4;
    img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = a;
  };
  // گوشه‌های گرد
  const R = size * 0.2;
  const inRound = (x, y) => {
    const cx = x < R ? R : x > size - R ? size - R : x;
    const cy = y < R ? R : y > size - R ? size - R : y;
    return Math.hypot(x - cx, y - cy) <= R;
  };
  const S = size / 512;
  // سقف مثلثی خانه
  const roof = (x, y) => {
    const X = x / S, Y = y / S;
    if (Y < 116 || Y > 250) return false;
    const t = (Y - 116) / (250 - 116);
    const half = 160 * t;
    return Math.abs(X - 256) <= half;
  };
  // بدنه خانه
  const body = (x, y) => {
    const X = x / S, Y = y / S;
    return X >= 96 && X <= 416 && Y >= 246 && Y <= 452;
  };
  // شیاف: کپسول مورب
  const pill = (x, y) => {
    const X = x / S, Y = y / S;
    // چرخش -24 درجه حول مرکز
    const a = (-24 * Math.PI) / 180;
    const cx = 256, cy = 250;
    const dx = X - cx, dy = Y - cy;
    const rx = dx * Math.cos(-a) - dy * Math.sin(-a) + cx;
    const ry = dx * Math.sin(-a) + dy * Math.cos(-a) + cy;
    // کپسول افقی از (176,250) تا (344,250) با شعاع 30
    return distSeg(rx, ry, 206, 250, 334, 250) <= 30;
  };
  const stripe = (x, y) => {
    const X = x / S, Y = y / S;
    const a = (-24 * Math.PI) / 180;
    const cx = 256, cy = 250;
    const dx = X - cx, dy = Y - cy;
    const rx = dx * Math.cos(-a) - dy * Math.sin(-a) + cx;
    const ry = dx * Math.sin(-a) + dy * Math.cos(-a) + cy;
    return distSeg(rx, ry, 252, 250, 276, 250) <= 30 && distSeg(rx, ry, 206, 250, 334, 250) <= 31;
  };
  // نوک مخروطی
  const tip = (x, y) => {
    const X = x / S, Y = y / S;
    const a = (-24 * Math.PI) / 180;
    const cx = 256, cy = 250;
    const dx = X - cx, dy = Y - cy;
    const rx = dx * Math.cos(-a) - dy * Math.sin(-a) + cx;
    const ry = dx * Math.sin(-a) + dy * Math.cos(-a) + cy;
    return rx > 334 && rx < 376 && Math.abs(ry - 250) < (376 - rx) * 0.75;
  };
  // حباب‌های گوز
  const bub = (x, y) => {
    const X = x / S, Y = y / S;
    for (const [bx, by, br] of [[150, 392, 16], [196, 424, 11], [118, 428, 9]]) {
      if (Math.hypot(X - bx, Y - by) <= br) return true;
    }
    return false;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!inRound(x, y)) continue; // شفاف بیرون
      let c = BG;
      if (roof(x, y)) c = [56, 38, 92];
      else if (body(x, y)) c = [42, 27, 71];
      if (tip(x, y)) c = [255, 196, 221];
      else if (pill(x, y)) c = stripe(x, y) ? PINK : WHITE;
      if (bub(x, y)) c = [125, 255, 154];
      put(x, y, c);
    }
  }
  return encodePNG(size, size, img);
}

// اسپلش: رنگ خالص با نوار پایین
function drawSplash(w, h) {
  const img = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const t = y / h;
      // گرادیان عمودی بنفش تیره
      img[i] = Math.round(27 + t * 20);
      img[i + 1] = Math.round(16 + t * 8);
      img[i + 2] = Math.round(48 + t * 30);
      img[i + 3] = 255;
    }
  }
  // کپسول وسط
  const cx = w / 2, cy = h / 2;
  const r = Math.min(w, h) * 0.09;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = distSeg(x, y, cx - r * 2.2, cy, cx + r * 1.4, cy);
      const i = (y * w + x) * 4;
      if (d <= r) {
        const mid = Math.abs(x - cx) < r * 0.45;
        const c = mid ? PINK : WHITE;
        img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2];
      }
    }
  }
  return encodePNG(w, h, img);
}

const base = 'android/app/src/main/res/';
const sizes = { 'mipmap-mdpi': 48, 'mipmap-hdpi': 72, 'mipmap-xhdpi': 96, 'mipmap-xxhdpi': 144, 'mipmap-xxxhdpi': 192 };
for (const [dir, s] of Object.entries(sizes)) {
  mkdirSync(base + dir, { recursive: true });
  const png = drawIcon(s);
  writeFileSync(`${base}${dir}/ic_launcher.png`, png);
  writeFileSync(`${base}${dir}/ic_launcher_round.png`, png);
}
for (const [dir, w, h] of [
  ['drawable-port-mdpi', 320, 480], ['drawable-port-hdpi', 480, 800],
  ['drawable-port-xhdpi', 720, 1280], ['drawable-land-mdpi', 480, 320],
  ['drawable-land-hdpi', 800, 480], ['drawable-land-xhdpi', 1280, 720],
]) {
  mkdirSync(base + dir, { recursive: true });
  writeFileSync(`${base}${dir}/splash.png`, drawSplash(w, h));
}
// adaptive icon foreground (مربع ساده با کپسول)
for (const [dir, s] of Object.entries(sizes)) {
  writeFileSync(`${base}${dir}/ic_launcher_foreground.png`, drawIcon(s));
}
console.log('✅ آیکون‌ها و اسپلش‌ها تولید شدند');
