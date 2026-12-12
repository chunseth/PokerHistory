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
const until = async (st, fn, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (st.v && fn(st.v)) return true; } catch {} await sleep(50); } return false; };

async function setup(viewport, tag, opts = {}) {
  const tokA = 'alice-token-' + tag + '-0123456789';
  const r = await fetch(B + '/api/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ variant: 'nlh', dealersChoice: true, seatApproval: false, token: tokA, actionSeconds: opts.actionSeconds || 60, timeBank: opts.timeBank ?? 60 }) });
  const { id } = await r.json();
  const ctx = await browser.newContext(viewport.isMobile ? { ...viewport } : { viewport });
  await ctx.addInitScript(([t, seen, coach]) => { localStorage.setItem('felt.token', t); localStorage.setItem('felt.rulesSeen', JSON.stringify(seen)); localStorage.setItem('felt.name', 'Alice'); if (coach) localStorage.setItem('felt.coach.picker', '1'); }, [tokA, ALL, opts.noCoach]);
  const mk = async (token, name) => {
    const s = io(B, { transports: ['websocket'] }); const st = { v: null };
    s.on('state', (x) => (st.v = x));
    const emit = (ev, p = {}) => new Promise((rr) => s.emit(ev, p, rr));
    await emit('join', { roomId: id, token, name, rulesSeen: ALL });
    return { s, st, emit };
  };
  const host = await mk(tokA, 'Alice');
  const bob = await mk('bob-token-' + tag + '-0123456', 'Bob');
  const cat = await mk('cat-token-' + tag + '-0123456', 'Cat');
  await host.emit('requestSeat', { seat: 0, name: 'Alice', buyIn: 200 });
  await bob.emit('requestSeat', { seat: 3, name: 'Bob', buyIn: 200 });
  await cat.emit('requestSeat', { seat: 6, name: 'Cat', buyIn: 200 });
  const A = await ctx.newPage();
  A.on('pageerror', (e) => errors.push(e.message));
  await A.goto(`${B}/r/${id}`);
  await until(host.st, (s) => s.config);
  return { id, A, host, bob, cat, ctx };
}

// ---------- mobile, as Bob (non-host) and Alice (host) ----------
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true };
{
  const { A, host, bob, cat } = await setup(phone, 'm1');
  await A.waitForSelector('.felt');
  await A.screenshot({ path: SH + '/m-waiting.png' });
  await host.emit('start');
  await until(host.st, (s) => s.hand && !s.hand.ended);
  // Make Alice the button: keep dealing until she is.
  for (let i = 0; i < 6 && host.st.v.hand.button !== 0; i++) {
    const P = [host, bob, cat];
    while (!host.st.v.hand.ended) { const w = P.find((p) => p.st.v.you.seat === host.st.v.hand.toAct); if (!w) { await sleep(50); continue; } await w.emit('act', { action: 'fold' }); await sleep(80); }
    await until(host.st, (s) => s.hand && !s.hand.ended, 12000);
  }
  await sleep(600);
  await A.screenshot({ path: SH + '/m-hand.png' });
  const scroll = await A.evaluate(() => ({ sh: document.scrollingElement.scrollHeight, ih: innerHeight, sw: document.scrollingElement.scrollWidth }));
  ok('mobile: no page scroll', scroll.sh <= scroll.ih + 1 && scroll.sw <= 391, JSON.stringify(scroll));
  ok('mobile: side panel hidden', !(await A.locator('.side').isVisible()));
  ok('mobile: coach bubble shows', await A.locator('.coach').isVisible());
  if (host.st.v.hand.button === 0) {
    const d = await A.locator('.seat.me .dealer.in-seat').boundingBox();
    const cards = await A.locator('.seat.me .hole .card').first().boundingBox();
    const overlap = d && cards && !(d.x + d.width <= cards.x || cards.x + cards.width <= d.x || d.y + d.height <= cards.y || cards.y + cards.height <= d.y);
    ok('mobile: dealer button off your cards', d && !overlap, JSON.stringify({ d, cards }));
  } else ok('mobile: alice never got the button', false);
  // action bar fully visible
  const ab = await A.locator('.action-bar').boundingBox();
  ok('mobile: action bar on screen', ab && ab.y + ab.height <= 844, JSON.stringify(ab));
  await A.click('.coach button');
  ok('coach dismissed', !(await A.locator('.coach').isVisible()));
  ok('coach remembered', await A.evaluate(() => localStorage.getItem('felt.coach.picker') === '1'));
  // Host buttons
  for (const t of ['Settings', 'Sit out', 'Leave seat', 'Pause game', 'Stop after this hand']) ok('header has ' + t, await A.getByRole('button', { name: t, exact: true }).isVisible());
  await A.getByRole('button', { name: 'Pause game', exact: true }).click();
  await until(host.st, (s) => s.paused);
  await sleep(300);
  ok('paused notice on felt', (await A.locator('.felt .felt-notice').textContent()).includes('paused'));
  await A.screenshot({ path: SH + '/m-paused.png' });
  await A.getByRole('button', { name: 'Resume', exact: true }).click();
  await until(host.st, (s) => !s.paused);
  // Host chip modal on Bob
  await A.locator('.seat:has-text("Bob") .plate').click();
  await A.waitForSelector('.player-modal');
  await A.screenshot({ path: SH + '/m-player.png' });
  await A.fill('.player-modal input', '50');
  await A.getByRole('button', { name: 'Set to', exact: true }).click();
  await sleep(300);
  const bobSeat = () => host.st.v.seats[3];
  const msg = await A.locator('.player-modal .ok').textContent().catch(() => '');
  ok('set queues during a hand or applies', bobSeat().stack === 50 || (bobSeat().chipOps || []).length === 1 || msg.includes('hand ends'), JSON.stringify({ stack: bobSeat().stack, ops: bobSeat().chipOps, msg }));
  await A.keyboard.press('Escape');
  await A.mouse.click(5, 5);
  // Settings -> card back inside
  await A.getByRole('button', { name: 'Settings', exact: true }).click();
  ok('card back is in settings', await A.getByRole('button', { name: 'Card back', exact: true }).isVisible());
  await A.screenshot({ path: SH + '/m-settings.png' });
  ok('time bank seconds and refill hands in settings', (await A.locator('label:has-text("Time bank") input').inputValue()) === '60' && (await A.locator('label:has-text("Refill bank every") input').inputValue()) === '10');
  // Bob (non-host) cannot adjust
  ok('non-host cannot adjust chips', /host/.test((await bob.emit('adjustChips', { seat: 3, kind: 'add', amount: 10 })).error || ''));
}

// ---------- time bank red bar ----------
{
  const { A, host, bob, cat } = await setup({ width: 1300, height: 900 }, 'tb', { actionSeconds: 5, timeBank: 60, noCoach: true });
  await host.emit('start');
  await until(host.st, (s) => s.hand && !s.hand.ended);
  await until(host.st, (s) => s.hand.usingTimeBank, 9000);
  await sleep(1200);
  const bars = await A.locator('.seat.turn .timer').count();
  ok('two bars while the bank runs', bars === 2, String(bars));
  ok('bank bar is red', (await A.locator('.seat.turn .timer.bank .timer-fill').evaluate((e) => getComputedStyle(e).backgroundColor)) === 'rgb(229, 72, 77)');
  ok('no seconds shown', !(await A.locator('text=/⏱/').count()));
  await A.screenshot({ path: SH + '/d-bank.png' });
  // waiting notice: everyone but Alice sits out
  await bob.emit('sitOut', { value: true });
  await cat.emit('sitOut', { value: true });
  await until(host.st, (s) => s.waitingForPlayers, 15000);
  await sleep(300);
  ok('waiting notice on the felt', (await A.locator('.felt .felt-notice').textContent()).includes('Waiting for at least two'));
  await A.screenshot({ path: SH + '/d-waiting.png' });
  await bob.emit('sitOut', { value: false });
  await until(host.st, (s) => s.hand && !s.hand.ended, 8000);
  await A.getByRole('button', { name: 'Stop after this hand', exact: true }).click();
  await until(host.st, (s) => s.stopping);
  const P = [host, bob, cat];
  while (!host.st.v.hand.ended) { const w = P.find((p) => p.st.v.you.seat === host.st.v.hand.toAct); if (!w) { await sleep(50); continue; } await w.emit('act', { action: 'fold' }); await sleep(80); }
  await until(host.st, (s) => !s.running, 12000);
  ok('stop after hand ends the game', !host.st.v.running);
}
ok('no page errors', errors.length === 0, errors.join(' | '));
await browser.close();
console.log(res.filter(Boolean).length + '/' + res.length);
process.exit(0);
