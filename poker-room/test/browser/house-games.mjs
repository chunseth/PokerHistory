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
const ALL = ['nlh','pirate','naked','redriver'];

async function setup(variant, tokA) {
  const r = await fetch(B + '/api/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ variant, dealersChoice: false, seatApproval: false, token: tokA, actionSeconds: 60 }) });
  const { id } = await r.json();
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  await ctx.addInitScript(([t, seen]) => { localStorage.setItem('felt.token', t); localStorage.setItem('felt.rulesSeen', JSON.stringify(seen)); localStorage.setItem('felt.name', 'Alice'); }, [tokA, ALL]);
  const A = await ctx.newPage();
  A.on('pageerror', (e) => errors.push(e.message));
  await A.goto(`${B}/r/${id}`);
  const mkSock = async (token, name) => {
    const s = io(B, { transports: ['websocket'] }); const st = { v: null };
    s.on('state', (x) => (st.v = x));
    const emit = (ev, p = {}) => new Promise((rr) => s.emit(ev, p, rr));
    await emit('join', { roomId: id, token, name, rulesSeen: ALL });
    return { s, st, emit };
  };
  const ctl = await mkSock(tokA, 'Alice');
  const bob = await mkSock('bob-token-' + variant + '-0123456', 'Bob');
  const cat = await mkSock('cat-token-' + variant + '-0123456', 'Cat');
  console.log('seat A', await ctl.emit('requestSeat', { seat: 0, name: 'Alice', buyIn: 200 }));
  await bob.emit('requestSeat', { seat: 3, name: 'Bob', buyIn: 200 });
  await cat.emit('requestSeat', { seat: 6, name: 'Cat', buyIn: 200 });
  return { id, A, ctl, bob, cat };
}
const until = async (st, fn, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (st.v && fn(st.v)) return true; } catch {} await sleep(50); } return false; };
const seatOf = (st) => st.v.you.seat;
// act for whoever is to act via their socket
async function actAs(players, action, amount) {
  const st = players[0].st.v; const who = players.find((p) => p.st.v.you.seat === st.hand.toAct);
  return who.emit('act', { action, amount });
}

// ---- Pirate
{
  const { A, ctl, bob, cat } = await setup('pirate', 'alice-token-pirate-0123456');
  const P = [ctl, bob, cat];
  await ctl.emit('start');
  ok('pirate hand dealt', await until(ctl.st, (s) => s.hand && !s.hand.ended));
  await sleep(300);
  const toAct = ctl.st.v.hand.toAct;
  const who = P.find((p) => p.st.v.you.seat === toAct);
  ok('first to act must show a card', who.st.v.legal?.mustExpose === true);
  const r1 = await who.emit('act', { action: 'call' });
  ok('cannot call before showing', !!r1?.error, JSON.stringify(r1));
  const card = who.st.v.legal.hole[1];
  await who.emit('act', { action: 'expose', amount: card });
  await sleep(200);
  const other = P.find((p) => p !== who);
  const seen = other.st.v.seats[toAct].cards;
  ok('others see exactly the shown card', seen[1] === card && seen[0] === null, JSON.stringify(seen));
  await who.emit('act', { action: 'call' });
  await sleep(300);
  // if Alice is next, screenshot her expose bar
  for (let i = 0; i < 3 && ctl.st.v.hand.toAct !== 0; i++) {
    const w = P.find((p) => p.st.v.you.seat === ctl.st.v.hand.toAct);
    if (w.st.v.legal.mustExpose) await w.emit('act', { action: 'expose', amount: w.st.v.legal.hole[0] });
    await w.emit('act', { action: w.st.v.legal.canCheck ? 'check' : 'call' }); await sleep(250);
  }
  if (ctl.st.v.hand.toAct === 0 && ctl.st.v.legal?.mustExpose) {
    await A.waitForSelector('text=Show one card to the table', { timeout: 4000 }).catch(() => {});
    ok('Alice sees the show-a-card bar', (await A.locator('text=Show one card to the table').count()) === 1);
    await A.screenshot({ path: (process.env.SHOTS || '/tmp') + '/v3-pirate-expose.png' });
    await A.locator('.discard-card').first().click();
    await sleep(400);
    ok('after showing, normal buttons appear', (await A.locator('.act-btn.call').count()) === 1);
  }
  await A.screenshot({ path: (process.env.SHOTS || '/tmp') + '/v3-pirate.png' });
  await A.context().close(); P.forEach((p) => p.s.close());
}
// ---- Naked
{
  const { A, ctl, bob, cat } = await setup('naked', 'alice-token-naked-01234567');
  const P = [ctl, bob, cat];
  await ctl.emit('start');
  await until(ctl.st, (s) => s.hand && !s.hand.ended);
  await sleep(200);
  const folder = ctl.st.v.hand.toAct;
  await actAs(P, 'fold'); await sleep(200);
  const viewer = P.find((p) => p.st.v.you.seat !== folder);
  const fc = viewer.st.v.seats[folder].cards;
  ok('folded hand is face up for everyone', fc && fc.length === 2 && fc.every(Boolean), JSON.stringify(fc));
  await actAs(P, 'call'); await sleep(150); await actAs(P, 'check'); await sleep(300);
  const burns = ctl.st.v.hand.burns;
  ok('burn card shown on the flop', burns?.length === 1, JSON.stringify(burns));
  await A.screenshot({ path: (process.env.SHOTS || '/tmp') + '/v3-naked.png' });
  await A.context().close(); P.forEach((p) => p.s.close());
}
// ---- Red river
{
  const { A, ctl, bob, cat } = await setup('redriver', 'alice-token-redriver-012345');
  const P = [ctl, bob, cat];
  await ctl.emit('testRig', { board: ['Qs', '3c', '4c', 'Kh', '9h', '8d', '2c'] });
  await ctl.emit('start');
  await until(ctl.st, (s) => s.hand && !s.hand.ended);
  for (let g = 0; g < 30 && !ctl.st.v.hand.ended; g++) {
    const w = P.find((p) => p.st.v.you.seat === ctl.st.v.hand.toAct);
    if (!w) { await sleep(100); continue; }
    await w.emit('act', { action: w.st.v.legal.canCheck ? 'check' : 'call' }); await sleep(150);
  }
  await until(ctl.st, (s) => s.hand.ended);
  ok('red river board has 7 cards', ctl.st.v.hand.boards[0].length === 7, ctl.st.v.hand.boards[0].join(' '));
  await sleep(300);
  await A.screenshot({ path: (process.env.SHOTS || '/tmp') + '/v3-redriver.png' });
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await A.context().close(); P.forEach((p) => p.s.close());
}
console.log('page errors', errors);
console.log(`${res.filter(Boolean).length}/${res.length}`);
await browser.close();
process.exit(0);
