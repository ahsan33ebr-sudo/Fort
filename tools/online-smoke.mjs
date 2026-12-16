// تست چندنفره: میزبان + مهمان + شروع + ضربه + همگام‌سازی اسنپ‌شات
import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';

const URL = process.env.SMOKE_URL || 'http://localhost:5173/';
const errors = [];

const browser = await puppeteer.launch({
  args: [
    ...chromium.args,
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', '--use-gl=angle', '--use-angle=swiftshader',
  ],
  executablePath: await chromium.executablePath(),
  headless: true,
  defaultViewport: { width: 900, height: 520 },
});
const mkPage = async (label) => {
  const p = await browser.newPage();
  p.on('console', m => { if (m.type() === 'error') errors.push(`[${label}] ${m.text()}`); });
  p.on('pageerror', e => errors.push(`[${label}] PAGEERROR: ${e.message}`));
  return p;
};
const step = (page, n) => page.evaluate(n => {
  const e = window.__game?.engine;
  if (e) for (let i = 0; i < n; i++) e.update(1 / 60);
}, n);
const state = (page) => page.evaluate(() => {
  const e = window.__game?.engine;
  return e ? {
    phase: e.phase, players: e.players.size, isHost: e.isHost,
    hp: e.local?.hp, score: e.local?.score, time: +e.time.toFixed(1),
    items: e.items.length,
    board: [...e.players.values()].map(p => ({ id: p.id, name: p.name, s: p.score })),
    inGame: !document.getElementById('screen-game').classList.contains('hidden'),
  } : null;
});

console.log('→ صفحه میزبان');
const A = await mkPage('میزبان');
await A.goto(URL, { waitUntil: 'networkidle2' });
await A.click('#btn-online');
await new Promise(r => setTimeout(r, 300));
await A.type('#inp-name', 'میزبان');
await A.click('#btn-host');
await A.waitForSelector('#box-room:not(.hidden)', { timeout: 8000 });
const code = await A.$eval('#room-code', el => el.textContent);
console.log('✓ کد اتاق:', code);
if (!/^[A-Z0-9]{6}$/.test(code)) errors.push('کد اتاق نامعتبر: ' + code);

console.log('→ صفحه مهمان');
const B = await mkPage('مهمان');
await B.goto(URL, { waitUntil: 'networkidle2' });
await B.click('#btn-online');
await new Promise(r => setTimeout(r, 300));
await B.type('#inp-name', 'مهمان');
await B.click('[data-on="join"]');
await new Promise(r => setTimeout(r, 200));
await B.type('#inp-code', code);
await B.click('#btn-join');
await new Promise(r => setTimeout(r, 800));

// لیست بازیکنان
const listA = await A.$$eval('#player-list li', els => els.map(e => e.textContent.trim()));
const listB = await B.$$eval('#player-list li', els => els.map(e => e.textContent.trim()));
console.log('✓ لیست میزبان:', JSON.stringify(listA));
console.log('✓ لیست مهمان:', JSON.stringify(listB));
if (listA.length !== 2 || listB.length !== 2) errors.push('لیست بازیکنان همگام نشد');
const startVisible = await A.$eval('#btn-start-online', el => !el.classList.contains('hidden'));
const startHiddenB = await B.$eval('#btn-start-online', el => el.classList.contains('hidden'));
if (!startVisible) errors.push('دکمه شروع برای میزبان دیده نمی‌شود');
if (!startHiddenB) errors.push('دکمه شروع نباید برای مهمان دیده شود');

console.log('→ شروع بازی توسط میزبان');
await A.click('#btn-start-online');
await new Promise(r => setTimeout(r, 1000));

const stA0 = await state(A);
const stB0 = await state(B);
console.log('✓ میزبان:', JSON.stringify({ phase: stA0?.phase, players: stA0?.players, items: stA0?.items }));
console.log('✓ مهمان:', JSON.stringify({ phase: stB0?.phase, players: stB0?.players, items: stB0?.items, inGame: stB0?.inGame }));
if (!stA0 || stA0.players !== 2 || stA0.items < 5) errors.push('میزبان: شروع کامل نشد');
if (!stB0 || !stB0.inGame || stB0.players !== 2) errors.push('مهمان: وارد بازی نشد');

// پیش‌رانی هر دو تا play
await step(A, 260);
await step(B, 260);
// تبادل موقعیت چند فریم
for (let i = 0; i < 5; i++) { await step(A, 10); await step(B, 10); }

const ph = [(await state(A)).phase, (await state(B)).phase];
console.log('✓ فازها:', ph.join(' / '));
if (ph.some(p => p !== 'play')) errors.push('به play نرسیدند: ' + ph);

// ── ضربه میزبان به مهمان ──
const hitInfo = await A.evaluate(() => {
  const e = window.__game.engine;
  const me = e.local;
  const other = [...e.players.values()].find(p => !p.isLocal && !p.isBot);
  me.x = other.x - 1.1; me.z = other.z;
  me.yaw = Math.atan2(other.x - me.x, other.z - me.z);
  me.charges = 3; me.hitCd = 0;
  other.shieldT = 0; other.hp = 100;
  const targetId = other.id;
  const attackerId = me.id;
  e.tryHit(me);
  return { targetId, attackerId, myScore: me.score, charges: me.charges };
});
console.log('✓ ضربه زده شد:', JSON.stringify(hitInfo));

// ارسال ev + چند اسنپ‌شات
for (let i = 0; i < 4; i++) { await step(A, 8); await step(B, 8); }
await new Promise(r => setTimeout(r, 400));
for (let i = 0; i < 4; i++) { await step(A, 8); await step(B, 8); }

const after = await B.evaluate((aid) => {
  const e = window.__game.engine;
  const attacker = e.players.get(aid);
  return {
    myHp: e.local.hp,
    attackerScore: attacker?.score,
    myScore: e.local.score,
    time: +e.time.toFixed(1),
  };
}, hitInfo.attackerId);
console.log('✓ دید مهمان پس از ضربه:', JSON.stringify(after));
if (!(after.myHp < 100)) errors.push('جان مهمان کم نشد: ' + after.myHp);
if (!(after.attackerScore >= 1)) errors.push('امتیاز مهاجم روی مهمان ثبت نشد: ' + after.attackerScore);

const timeA = (await state(A)).time;
if (Math.abs(after.time - timeA) > 3) errors.push(`زمان همگام نشد: A=${timeA} B=${after.time}`);
console.log('✓ زمان:', timeA, 'vs', after.time);

// ── پایان بازی توسط میزبان ──
await A.evaluate(() => { const e = window.__game.engine; e.time = -1; e.update(1 / 60); });
for (let i = 0; i < 3; i++) { await step(A, 6); await step(B, 6); }
await new Promise(r => setTimeout(r, 400));
const endB = await B.evaluate(() => !document.getElementById('end-overlay').classList.contains('hidden'));
const endA = await A.evaluate(() => !document.getElementById('end-overlay').classList.contains('hidden'));
console.log('✓ پایان — میزبان:', endA, 'مهمان:', endB);
if (!endA || !endB) errors.push('پایان بازی به‌موقع نمایش داده نشد');

const fatal = errors.filter(e => !e.includes('favicon') && !e.includes('404') && !e.includes('net::ERR'));
console.log('\n--- نتیجه ---');
console.log(fatal.length ? '❌ خطاها:\n' + fatal.join('\n') : '✅ چندنفره پاس شد');
await browser.close();
process.exit(fatal.length ? 1 : 0);
