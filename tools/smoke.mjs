// تست دودی کامل: لابی، شروع بازی، منطق ضربه/خوردن/گوز، پایان بازی — بدون خطای کنسول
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
  defaultViewport: { width: 960, height: 540 },
});
const page = await browser.newPage();
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));

const step = (n, dt = 1 / 60) => page.evaluate((n, dt) => {
  const e = window.__game.engine;
  for (let i = 0; i < n; i++) e.update(dt);
}, n, dt);

console.log('→ باز کردن صفحه');
await page.goto(URL, { waitUntil: 'networkidle2', timeout: 30000 });
await new Promise(r => setTimeout(r, 600));

// ── ۱) صفحه عنوان ──
const title = await page.$eval('#screen-title h1', el => el.textContent).catch(() => null);
if (!title?.includes('شیاف')) errors.push('صفحه عنوان رندر نشد');
await page.screenshot({ path: 'tools/shot-title.png' });
console.log('✓ عنوان:', title);

// ── ۲) لابی و کاراکترها ──
await page.click('#btn-solo');
await new Promise(r => setTimeout(r, 400));
const cards = await page.$$eval('.char-card', els => els.length);
if (cards !== 3) errors.push('کارت کاراکتر: ' + cards);
const charEls = await page.$$('.char-card');
await charEls[1].click();               // انتخاب کاوه
await new Promise(r => setTimeout(r, 150));
const selected = await page.$eval('.char-card.sel h4', el => el.textContent).catch(() => '');
if (!selected.includes('کاوه')) errors.push('انتخاب کاراکتر ثبت نشد');
await page.click('#inp-name', { clickCount: 3 });
await page.type('#inp-name', 'تست‌باز');
await page.screenshot({ path: 'tools/shot-lobby.png' });
console.log('✓ لابی:', cards, 'کارت، انتخاب:', selected);

// ── ۳) شروع بازی ──
await page.click('#btn-start-solo');
await new Promise(r => setTimeout(r, 900));
const pre = await page.evaluate(() => {
  const e = window.__game.engine;
  return { running: e.running, phase: e.phase, players: e.players.size, items: e.items.length };
});
console.log('✓ شروع:', JSON.stringify(pre));
if (!pre.running || pre.players !== 4 || pre.items < 8) errors.push('شروع بازی ناقص: ' + JSON.stringify(pre));

// شمارش معکوس کامل
await step(60 * 4);
const phase1 = await page.evaluate(() => window.__game.engine.phase);
if (phase1 !== 'play') errors.push('به مرحله play نرسید: ' + phase1);
console.log('✓ فاز:', phase1);

// ── ۴) حرکت بازیکن ──
const before = await page.evaluate(() => {
  const p = window.__game.engine.local;
  window.__game.engine.keys['w'] = true;
  return { x: p.x, z: p.z };
});
await step(120);
await page.evaluate(() => { window.__game.engine.keys['w'] = false; });
const after = await page.evaluate(() => {
  const p = window.__game.engine.local;
  return { x: p.x, z: p.z };
});
const moved = Math.hypot(after.x - before.x, after.z - before.z);
if (moved < 0.5) errors.push('بازیکن حرکت نکرد: ' + moved.toFixed(2));
console.log('✓ حرکت:', moved.toFixed(2), 'واحد');

// ── ۵) مکانیک ضربه ──
const hitRes = await page.evaluate(() => {
  const e = window.__game.engine;
  const me = e.local;
  const bot = [...e.players.values()].find(p => p.isBot && p.alive);
  // کنار هم بگذار
  me.x = bot.x - 1.2; me.z = bot.z;
  me.yaw = Math.atan2(bot.x - me.x, bot.z - me.z);
  me.charges = 3;
  me.hitCd = 0;
  bot.hp = 100;
  bot.shieldT = 0;
  const hp0 = bot.hp, sc0 = me.score, ch0 = me.charges;
  e.tryHit(me);
  return { hpDelta: hp0 - bot.hp, scDelta: me.score - sc0, chDelta: ch0 - me.charges };
});
if (hitRes.hpDelta <= 0 || hitRes.scDelta !== 1 || hitRes.chDelta !== 1) {
  errors.push('ضربه کار نکرد: ' + JSON.stringify(hitRes));
}
console.log('✓ ضربه:', JSON.stringify(hitRes));

// ── ۶) خوردن و گوز ──
const eatRes = await page.evaluate(() => {
  const e = window.__game.engine;
  const me = e.local;
  me.charges = 2; me.fart = 0;
  e.tryEat(me);
  const afterEat = { charges: me.charges, fart: me.fart };
  e.tryFart(me);
  return { afterEat, afterFart: { charges: me.charges, fart: me.fart, buff: me.fartBuff } };
});
if (eatRes.afterEat.charges !== 1 || eatRes.afterEat.fart !== 1) errors.push('خوردن کار نکرد');
if (eatRes.afterFart.fart !== 0 || eatRes.afterFart.buff <= 0) errors.push('گوز کار نکرد');
console.log('✓ خوردن/گوز:', JSON.stringify(eatRes));

// ── ۷) قدرت کاراکتر (کاوه = سپر) ──
const pwRes = await page.evaluate(() => {
  const e = window.__game.engine;
  const me = e.local;
  me.powerCd = 0;
  e.tryPower(me);
  return { shield: me.shieldT, cd: me.powerCd };
});
if (pwRes.shield <= 0 || pwRes.cd <= 0) errors.push('قدرت کاراکتر کار نکرد');
console.log('✓ قدرت:', JSON.stringify(pwRes));

// ── ۸) برداشتن شیاف توسط ربات/شبیه‌سازی ──
const itemRes = await page.evaluate(() => {
  const e = window.__game.engine;
  const me = e.local;
  const it = e.items.find(i => i.active);
  me.charges = 0;
  me.x = it.x; me.z = it.z;
  e.hostItems(1 / 60);
  return { active: it.active, charges: me.charges };
});
if (itemRes.active || itemRes.charges !== 1) errors.push('برداشتن شیاف کار نکرد: ' + JSON.stringify(itemRes));
console.log('✓ شیاف:', JSON.stringify(itemRes));

// ── ۹) پایان بازی ──
const endRes = await page.evaluate(() => {
  const e = window.__game.engine;
  e.local.score = 7;
  e.time = -1;
  e.update(1 / 60);
  return { phase: e.phase, overlay: !document.getElementById('end-overlay').classList.contains('hidden') };
});
if (endRes.phase !== 'ended' || !endRes.overlay) errors.push('پایان بازی رندر نشد');
await new Promise(r => setTimeout(r, 300));
await page.screenshot({ path: 'tools/shot-end.png' });
console.log('✓ پایان:', JSON.stringify(endRes));

// ── ۱۰) بازی دوباره ──
await page.click('#btn-rematch');
await new Promise(r => setTimeout(r, 400));
const re = await page.evaluate(() => {
  const e = window.__game.engine;
  return { phase: e.phase, hidden: document.getElementById('end-overlay').classList.contains('hidden') };
});
if (re.phase !== 'countdown' || !re.hidden) errors.push('بازی دوباره کار نکرد');
console.log('✓ rematch:', JSON.stringify(re));

// ── ۱۱) خروج به لابی ──
await page.keyboard.press('Escape');
await new Promise(r => setTimeout(r, 300));
await page.click('#btn-quit').catch(() => {});
await new Promise(r => setTimeout(r, 400));
const back = await page.$eval('#screen-lobby', el => !el.classList.contains('hidden')).catch(() => false);
if (!back) errors.push('بازگشت به لابی کار نکرد');
console.log('✓ بازگشت به لابی:', back);

// ── ۱۲) اسکرین‌شات بازی (برای بازبینی بصری) ──
await page.click('#btn-start-solo');
await new Promise(r => setTimeout(r, 600));
await page.evaluate(() => {
  const e = window.__game.engine;
  for (let i = 0; i < 60 * 5; i++) e.update(1 / 60);
  // نمای سوم‌شخص با کمی چرخش
  e.camYaw = 2.4; e.camPitch = -0.25;
  const p = e.local;
  const bot = [...e.players.values()].find(q => q.isBot);
  if (bot) { p.x = bot.x + 2.5; p.z = bot.z + 2.5; p.yaw = Math.atan2(bot.x - p.x, bot.z - p.z); p.charges = 3; }
  e.updateCamera(1 / 60);
  e.renderer.render(e.scene, e.camera);
});
await new Promise(r => setTimeout(r, 1200));
await page.screenshot({ path: 'tools/shot-game.png' });
console.log('✓ اسکرین‌شات بازی');

const fatal = errors.filter(e =>
  !e.includes('favicon') && !e.includes('404') && !e.includes('net::ERR'));
console.log('\n--- نتیجه ---');
console.log(fatal.length ? '❌ خطاها:\n' + fatal.join('\n') : '✅ همه تست‌ها پاس شدند');
await browser.close();
process.exit(fatal.length ? 1 : 0);
