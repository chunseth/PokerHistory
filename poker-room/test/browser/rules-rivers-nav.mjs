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
const ALL = ['nlh','rivers','plo8'];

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


const shotAt = async (A, name) => { await sleep(500); await A.screenshot({ path: (process.env.SHOTS || '/tmp') + '/v8-' + name + '.png' }); };
async function driveTo(P, ctl, A, pred, actFn, max = 40) {
  for (let g = 0; g < max && !ctl.st.v.hand.ended; g++) {
    if (pred(ctl.st.v)) return true;
    const w = P.find((p) => p.st.v.you.seat === ctl.st.v.hand.toAct);
    if (!w) { await sleep(100); continue; }
    await actFn(w); await sleep(150);
  }
  return pred(ctl.st.v);
}


const H = await (await browser.newContext({ viewport: { width: 1300, height: 800 } })).newPage();
H.on('pageerror', (e) => errors.push(e.message));
await H.goto(B); await sleep(400);
ok('top nav with brand, no tagline', (await H.locator('.home-nav .brand').count()) === 1 && (await H.locator('text=Private poker tables').count()) === 0);
await H.screenshot({ path: (process.env.SHOTS || '/tmp') + '/v8-home.png' });
{
  const { A, ctl, bob, cat } = await setup('rivers', 'alice-token-rivers2-0123456789');
  const P = [ctl, bob, cat];
  await ctl.emit('start');
  await until(ctl.st, (s) => s.hand && !s.hand.ended);
  for (let g = 0; g < 40 && !ctl.st.v.hand.ended; g++) {
    const w = P.find((p) => p.st.v.you.seat === ctl.st.v.hand.toAct);
    if (!w) { await sleep(100); continue; }
    await w.emit('act', { action: w.st.v.legal.canCheck ? 'check' : 'call' }); await sleep(120);
  }
  await until(ctl.st, (s) => s.hand.ended);
  ok('rivers board: 12 cards in rows', ctl.st.v.hand.board.length === 12 && (await A.locator('.rows-board .card').count()) === 12);
  await shotAt(A, 'rivers');
  await A.click('.game-line .text-btn');
  await sleep(300);
  ok('rules modal has the full how-to', (await A.locator('.rules-section h4').count()) >= 4);
  await shotAt(A, 'rules-rivers');
  await A.context().close(); P.forEach((p) => p.s.close());
}
{
  const { A, ctl, bob, cat } = await setup('plo8', 'alice-token-plo8-0123456789');
  await sleep(500);
  await A.click('.game-line .text-btn');
  await sleep(300);
  await shotAt(A, 'rules-plo8');
  await A.context().close(); [ctl, bob, cat].forEach((p) => p.s.close());
}
console.log('page errors', errors);
console.log(`${res.filter(Boolean).length}/${res.length}`);
await browser.close();
process.exit(0);
