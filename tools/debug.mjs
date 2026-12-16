import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({
  args: [...chromium.args, '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--use-gl=angle', '--use-angle=swiftshader'],
  executablePath: await chromium.executablePath(),
  headless: true,
  defaultViewport: { width: 1100, height: 600 },
});
const page = await browser.newPage();
page.on('pageerror', e => console.log('PAGEERROR:', e.message));
page.on('console', m => { if (m.type() === 'error') console.log('CONSOLE-ERR:', m.text()); });
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle2' });
await page.click('#btn-solo');
await new Promise(r => setTimeout(r, 300));
await page.click('#btn-start-solo');
await new Promise(r => setTimeout(r, 2500));
const st = await page.evaluate(() => {
  const e = window.__game?.engine;
  return e ? { running: e.running, paused: e.paused, phase: e.phase, clock: +e.clock.toFixed(2), countLeft: +e.countLeft?.toFixed(2), time: +e.time.toFixed(2), raf: !!e._raf, players: e.players.size } : 'no engine';
});
console.log(JSON.stringify(st, null, 1));
// چند فریم بعد
await new Promise(r => setTimeout(r, 2000));
const st2 = await page.evaluate(() => {
  const e = window.__game?.engine;
  return { phase: e.phase, clock: +e.clock.toFixed(2), time: +e.time.toFixed(2), countLeft: +e.countLeft?.toFixed(2) };
});
console.log(JSON.stringify(st2, null, 1));
await browser.close();
