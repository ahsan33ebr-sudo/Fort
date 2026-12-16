import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({
  args: [...chromium.args, '--disable-background-timer-throttling', '--use-gl=angle', '--use-angle=swiftshader'],
  executablePath: await chromium.executablePath(), headless: true, defaultViewport: { width: 960, height: 540 },
});
const page = await browser.newPage();
page.on('pageerror', e => console.log('PAGEERROR:', e.message));
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle2' });
await page.click('#btn-solo');
await new Promise(r => setTimeout(r, 300));
await page.click('#btn-start-solo');
await new Promise(r => setTimeout(r, 600));
// پیش‌رانی تا play و چیدن صحنه
await page.evaluate(() => {
  const e = window.__game.engine;
  for (let i = 0; i < 60 * 5; i++) e.update(1 / 60);
  const me = e.local;
  const bots = [...e.players.values()].filter(q => q.isBot);
  // وسط پذیرایی، دو ربات نزدیک، شیاف پخش
  me.x = 1.5; me.z = -6.0; me.yaw = Math.PI; me.charges = 3; me.fart = 2;
  const [b1, b2] = bots;
  if (b1) { b1.x = -0.8; b1.z = -7.6; b1.yaw = 0.7; b1.charges = 2; }
  if (b2) { b2.x = 3.2; b2.z = -8.6; b2.yaw = -2.2; }
  e.camYaw = Math.PI + 0.45; e.camPitch = -0.22;
  // چند شیاف نزدیک
  const spots = [[0.4, -5.2], [-2.2, -6.8], [2.6, -4.6]];
  e.items.forEach((it, i) => { if (spots[i]) { it.x = spots[i][0]; it.z = spots[i][1]; it.mesh.position.x = it.x; it.mesh.position.z = it.z; } });
  e.updateCamera(1 / 60);
  e.renderer.render(e.scene, e.camera);
});
await new Promise(r => setTimeout(r, 1500));
await page.screenshot({ path: 'tools/shot-game.png' });
// نمای اول‌شخص
await page.evaluate(() => {
  const e = window.__game.engine;
  e.firstPerson = true;
  const me = e.local;
  me.yaw = Math.PI; e.camYaw = Math.PI; e.camPitch = -0.05;
  e.updateCamera(1 / 60);
  e.renderer.render(e.scene, e.camera);
});
await new Promise(r => setTimeout(r, 1200));
await page.screenshot({ path: 'tools/shot-fp.png' });
console.log('done');
await browser.close();
