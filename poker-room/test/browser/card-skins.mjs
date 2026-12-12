import { chromium } from 'playwright-core';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { io } = require('socket.io-client');
const B = process.env.BASE || 'http://localhost:3002';
const SH = process.env.SHOTS || '/tmp/shots';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const res = [];
const ok = (n, c, d = '') => { res.push(c); console.log(c ? 'PASS' : 'FAIL', n, d); };
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];
const ALL = ['nlh'];

for (const vp of [{ width: 390, height: 844 }, { width: 1300, height: 900 }]) {
  const tag = String(vp.width);
  const tokA = 'alice-token-skins-' + tag + '-0123456789';
  const r = await fetch(B + '/api/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ variant: 'nlh', seatApproval: false, token: tokA, actionSeconds: 60 }) });
  const { id } = await r.json();
  const ctx = await browser.newContext({ viewport: vp });
  await ctx.addInitScript(([t, seen]) => { localStorage.setItem('felt.token', t); localStorage.setItem('felt.rulesSeen', JSON.stringify(seen)); localStorage.setItem('felt.name', 'Alice'); localStorage.setItem('felt.coach.picker', '1'); }, [tokA, ALL]);
  const mk = async (token, name) => {
    const s = io(B, { transports: ['websocket'] }); const st = { v: null };
    s.on('state', (x) => (st.v = x));
    const emit = (ev, p = {}) => new Promise((rr) => s.emit(ev, p, rr));
    await emit('join', { roomId: id, token, name, rulesSeen: ALL });
    return { s, st, emit };
  };
  const host = await mk(tokA, 'Alice');
  const bob = await mk('bob-token-skins-' + tag + '-0123456', 'Bob');
  await host.emit('requestSeat', { seat: 0, name: 'Alice', buyIn: 200 });
  await bob.emit('requestSeat', { seat: 3, name: 'Bob', buyIn: 200 });
  const A = await ctx.newPage();
  A.on('pageerror', (e) => errors.push(e.message));
  await A.goto(`${B}/r/${id}`);
  await A.waitForSelector('.felt');
  await host.emit('start');
  await sleep(800);
  ok(`${tag}: house back before a pick`, (await A.locator('.card.back:not(.custom)').count()) > 0);

  // Bob picks Sakura on his own device: Alice sees it on Bob's cards without picking anything.
  await bob.emit('setBack', { back: 'sakura' });
  await sleep(300);
  ok(`${tag}: Bob's pick shows on his cards for Alice`, (await A.locator('.felt .card.back.skin-sakura').count()) === 2);

  await A.getByRole('button', { name: 'Settings', exact: true }).click();
  await A.locator('.modal-back button:text-is("Card back")').click();
  await A.waitForSelector('.skin-grid');
  const tiles = await A.locator('.skin-choice').count();
  ok(`${tag}: 23 skins plus house`, tiles === 24, String(tiles));
  ok(`${tag}: no prices shown`, !(/chip|price|\$/i.test(await A.locator('.back-picker').innerText())));
  await A.locator('.skin-choice:has-text("Koi Pond")').click();
  ok(`${tag}: koi selected`, (await A.locator('.skin-choice.on').innerText()).includes('Koi'));
  await A.screenshot({ path: `${SH}/skins-picker-${tag}.png` });
  await A.click('button:has-text("Save card back")');
  await sleep(400);
  ok(`${tag}: saved as skin`, (await A.evaluate(() => localStorage.getItem('felt.cardBack'))) === 'skin:koi');
  ok(`${tag}: Alice's pick reaches the table`, host.st.v.seats.find((x) => x?.index === 0)?.back === 'koi', JSON.stringify(host.st.v.seats.map((x) => x?.back)));
  ok(`${tag}: Bob keeps his own design`, (await A.locator('.felt .card.back.skin-sakura').count()) === 2);
  await bob.emit('setBack', { back: '' });
  await sleep(300);
  ok(`${tag}: player with no design shows Alice's pick`, (await A.locator('.felt .card.back.skin-koi').count()) > 0);
  const loaded = await A.evaluate(async () => {
    const el = document.querySelector('.felt .card.back.skin-koi .back-art');
    const url = getComputedStyle(el).backgroundImage.match(/url\("?(.*?)"?\)/)[1];
    const r = await fetch(url); return r.ok && (r.headers.get('content-type') || '').includes('svg');
  });
  ok(`${tag}: koi image loads`, loaded);
  await A.screenshot({ path: `${SH}/skins-table-${tag}.png` });

  // Holo gets the sheen; house design clears the choice.
  await A.getByRole('button', { name: 'Settings', exact: true }).click();
  await A.locator('.modal-back button:text-is("Card back")').click();
  await A.locator('.skin-choice:has-text("Holo")').click();
  await A.click('button:has-text("Save card back")');
  await sleep(300);
  ok(`${tag}: holo applied`, (await A.locator('.felt .card.back.skin-holo').count()) > 0);
  await A.getByRole('button', { name: 'Settings', exact: true }).click();
  await A.locator('.modal-back button:text-is("Card back")').click();
  await A.locator('.skin-choice:has-text("House")').click();
  await A.click('button:has-text("Save card back")');
  await sleep(300);
  ok(`${tag}: house restored`, (await A.evaluate(() => localStorage.getItem('felt.cardBack'))) === null && (await A.locator('.felt .card.back.skin').count()) === 0 && host.st.v.seats.find((x) => x?.index === 0)?.back === '');
  host.s.close(); bob.s.close();
  await ctx.close();
}
ok('no page errors', errors.length === 0, errors.join(' | '));
await browser.close();
const failed = res.filter((x) => !x).length;
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
