// ثابت‌ها، کاراکترها و ابزارهای مشترک بازی «شیاف‌گیران خانه»

export const CONFIG = {
  matchTime: 120,          // ثانیه
  winScore: 15,            // امتیاز برای برد زودهنگام
  maxCharges: 4,           // حداکثر شیاف حمل‌شده
  maxFart: 3,              // حداکشار شارژ گوز
  hpMax: 100,
  hitDamage: 25,
  hitCooldown: 0.65,
  hitRange: 2.3,
  hitArc: 62,              // درجه کُنِ ضربه
  respawnTime: 2.2,
  fartBoostMul: 1.95,
  fartBoostTime: 3.8,
  dashMul: 2.2,
  dashTime: 1.5,
  shieldTime: 4.5,
  magnetRadius: 9,
  magnetTime: 6,
  itemBob: 0.45,           // ارتفاع شناوری شیاف
  playerRadius: 0.45,
  playerHeight: 1.7,
  walkSpeed: 5.3,
  jumpSpeed: 6.2,
  gravity: 16,
  spawnMax: 10,            // تعداد همزمان شیاف روی زمین
  powerupMax: 3,
  countdown: 3.2,
  tickNet: 1 / 20,
  snapshotNet: 1 / 5,
};

// سه کاراکتر با قدرت‌های مختلف
export const CHARACTERS = [
  {
    id: 'tando', name: 'تندرو', role: 'آدم هایی سریع', emoji: '🏃',
    color: '#ff8c42', color2: '#ffd166',
    speed: 1.18, rangeMul: 1.0, dmgMul: 1.0, kbMul: 0.9,
    stats: { speed: 5, power: 2, range: 3 },
    passive: 'سرعت پایه ۱۸٪ بیشتر',
    power: { id: 'dash', name: 'شتاب', icon: '⚡', cd: 10, desc: '۱٫۵ ثانیه سرعت دوبرابر' },
  },
  {
    id: 'kaveh', name: 'کاوه', role: 'کون‌کوب حرفه‌ای', emoji: '💪',
    color: '#4d9de0', color2: '#9bd4ff',
    speed: 0.98, rangeMul: 1.28, dmgMul: 1.35, kbMul: 1.5,
    stats: { speed: 2, power: 5, range: 5 },
    passive: 'بُرد و قدرت ضربه بیشتر',
    power: { id: 'shield', name: 'سپر', icon: '🛡️', cd: 12, desc: '۴٫۵ ثانیه ضدضربه و ضدپس‌زنی' },
  },
  {
    id: 'leyla', name: 'لیلا', role: 'شیاف‌بین ماهر', emoji: '🔮',
    color: '#b17de0', color2: '#e8d5ff',
    speed: 1.06, rangeMul: 1.05, dmgMul: 1.0, kbMul: 1.0,
    stats: { speed: 3, power: 3, range: 4 },
    passive: 'شیاف‌ها را از پشت دیوار می‌بینی',
    power: { id: 'magnet', name: 'جذب', icon: '🧲', cd: 12, desc: 'همه شیاف‌های نزدیک را جمع می‌کند' },
  },
];

export const charById = (id) => CHARACTERS.find(c => c.id === id) || CHARACTERS[0];

export const DIFFS = {
  easy:   { label: 'آروم',    think: 1.15, speed: 0.86, aggro: 9,  err: 0.55, cooldown: 1.7 },
  normal: { label: 'معمولی',  think: 0.75, speed: 0.96, aggro: 13, err: 0.32, cooldown: 1.15 },
  hard:   { label: 'دیوانه',  think: 0.42, speed: 1.06, aggro: 18, err: 0.16, cooldown: 0.75 },
};

export const BOT_NAMES = ['آقاگل', 'شیافی', 'پتیه', 'گازگیر', 'کونی‌گل', 'هایی‌خان', 'بچه‌خونه', 'دکتر شیاف', 'پَنچری', 'بمب‌بو'];

export const POWERUPS = {
  boost:  { id: 'boost',  icon: '⚡', name: 'شارژ',  color: '#ffd166', desc: '۱٫۲ ثانیه سرعت دوبرابر' },
  shield: { id: 'shield', icon: '🛡️', name: 'سپر',  color: '#5ec8ff', desc: '۵ ثانیه ضدضربه' },
  magnet: { id: 'magnet', icon: '🧲', name: 'آهنربا', color: '#ff5fa2', desc: '۶ ثانیه جذب شیاف' },
};

// ── اعداد فارسی ──
const FA = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
export const toFa = (n) => String(n).replace(/\d/g, d => FA[+d]);
export const fmtTime = (s) => {
  s = Math.max(0, Math.ceil(s));
  return toFa(Math.floor(s / 60)) + ':' + toFa(String(s % 60).padStart(2, '0'));
};

// ── تولید عدد تصادفی قابل تکرار (برای هماهنگی میان بازیکنان آنلاین) ──
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const randCode = (len = 6) => {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < len; i++) s += A[Math.floor(Math.random() * A.length)];
  return s;
};

export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const angleLerp = (a, b, t) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
};
export const dist2d = (x1, z1, x2, z2) => Math.hypot(x2 - x1, z2 - z1);
