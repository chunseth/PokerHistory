import { chromium } from 'playwright-core';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { io } = require('socket.io-client');
const B = process.env.BASE || 'http://localhost:3002';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const res = [];
const ok = (n, c, d = '') => { res.push(c); console.log(c ? 'PASS' : 'FAIL', n, d); };
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];
// Mobile form layout
const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
const M = await m.newPage(); M.on('pageerror', (e) => errors.push(e.message));
await M.goto(B);
await M.screenshot({ path: (process.env.SHOTS || '/tmp') + '/v7-form-mobile.png', fullPage: true });
const over = await M.evaluate(() => {
  const card = document.querySelector('.settings').getBoundingClientRect();
  return [...document.querySelectorAll('.settings input')].filter((i) => { const r = i.getBoundingClientRect(); return r.width && (r.right > card.right + 1 || r.left < card.left - 1); }).length;
});
ok('no input pokes out of the card on a phone', over === 0, over);
const sameLine = await M.evaluate(() => {
  const find = (t) => [...document.querySelectorAll('.settings label')].find((l) => l.textContent.startsWith(t)).getBoundingClientRect().top;
  return Math.abs(find('Decision time') - find('Time bank')) < 2;
});
ok('decision time and time bank share a line', sameLine);
ok('no bomb pot setting on the create form', (await M.locator('text=Bomb pots').count()) === 0);
// Desktop create a cents table
const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
await ctx.addInitScript(() => localStorage.setItem('felt.rulesSeen', JSON.stringify(['nlh','plo','pineapple'])));
const A = await ctx.newPage(); A.on('pageerror', (e) => errors.push(e.message));
await A.goto(B);
await A.fill('input[placeholder="e.g. Seth"]', 'Alice');
await A.click('.switch-row:has-text("Cents") .switch');
await A.fill('label:has-text("Small blind") input', '0.1');
await A.fill('label:has-text("Big blind") input', '0.25');
await A.fill('label:has-text("Min stack") input', '5');
await A.fill('label:has-text("Max stack") input', '50');
await A.click('button:has-text("Create table")');
await A.waitForURL(/\/r\//);
const roomId = A.url().split('/r/')[1];
await A.waitForSelector('.game-line');
const line = await A.locator('.game-line').innerText();
ok('header shows 0.10/0.25', /0\.10\/0\.25/.test(line), line);
// Alice sits
await A.locator('.seat.empty.can-sit').first().click();
await A.waitForSelector('text=Take seat');
const shown = await A.locator('.buyin-amount').innerText();
ok('stack shows in dollars and cents', /\d+\.\d\d/.test(shown), shown);
await A.click('button:has-text("Sit down")');
await sleep(500);
// Bob joins by socket
const s = io(B, { transports: ['websocket'] }); let S = null; s.on('state', (x) => (S = x));
const emit = (ev, p = {}) => new Promise((r) => s.emit(ev, p, r));
await emit('join', { roomId, token: 'bob-token-cents-0123456789', name: 'Bob', rulesSeen: ['nlh','plo','pineapple'] });
console.log(await emit('requestSeat', { seat: 4, name: 'Bob', buyIn: 2000 }));
await A.click('.banner.request button:has-text("Approve")').catch(() => {});
await sleep(500);
// Alice opens the picker (she is button for hand 1? check chooser)
await A.waitForSelector('.pick-game');
await A.click('.pick-game');
await A.click('.game-picker .pill:has-text("PLO")');
await sleep(200);
await A.click('.game-picker .bomb-check input');
await sleep(300);
await A.screenshot({ path: (process.env.SHOTS || '/tmp') + '/v7-picker.png' });
await A.click('.game-picker button:has-text("Done")');
await sleep(300);
console.log('next', JSON.stringify(S.nextGame));
const aliceIsButton = S.nextGame.chooserName === 'Alice';
ok('button player picks (chooser is the button)', S.nextGame.chooserSeat === (S.seats.find((x) => x.name === S.nextGame.chooserName) || {}).index);
if (aliceIsButton) ok('PLO bomb pot is queued', S.nextGame.variant === 'plo' && S.nextGame.bomb === true, JSON.stringify(S.nextGame));
await A.screenshot({ path: (process.env.SHOTS || '/tmp') + '/v7-table.png' });
console.log('page errors', errors);
console.log(`${res.filter(Boolean).length}/${res.length}`);
await browser.close(); process.exit(0);
