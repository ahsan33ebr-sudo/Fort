import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({
  args: [...chromium.args, '--disable-background-timer-throttling', '--use-gl=angle', '--use-angle=swiftshader'],
  executablePath: await chromium.executablePath(), headless: true, defaultViewport: { width: 900, height: 520 },
});
const A = await browser.newPage();
A.on('pageerror', e => console.log('PAGEERROR:', e.message));
A.on('console', m => console.log('CONSOLE', m.type() + ':', m.text().slice(0, 200)));
await A.goto('http://localhost:5173/', { waitUntil: 'networkidle2' });
await A.click('#btn-online');
await new Promise(r => setTimeout(r, 300));
await A.type('#inp-name', 'میزبان');
console.log('server input =', await A.$eval('#inp-server', e => e.value));
await A.click('#btn-host');
await new Promise(r => setTimeout(r, 1500));
console.log('net-status =', await A.$eval('#net-status', e => e.textContent));
console.log('box-room hidden =', await A.$eval('#box-room', e => e.classList.contains('hidden')));
console.log('room-code =', await A.$eval('#room-code', e => e.textContent).catch(() => 'N/A'));
await browser.close();
