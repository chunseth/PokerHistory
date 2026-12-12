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
const ALL = ['nlh','pirate','naked','redriver','sheets','blackjack','guts','rivers','tictactoe','doubleboardplo5','doubleboardplo6'];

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


const shotAt = async (A, name) => { await sleep(500); await A.screenshot({ path: (process.env.SHOTS || '/tmp') + '/v5-' + name + '.png' }); };
async function driveTo(P, ctl, A, pred, actFn, max = 40) {
  for (let g = 0; g < max && !ctl.st.v.hand.ended; g++) {
    if (pred(ctl.st.v)) return true;
    const w = P.find((p) => p.st.v.you.seat === ctl.st.v.hand.toAct);
    if (!w) { await sleep(100); continue; }
    await actFn(w); await sleep(150);
  }
  return pred(ctl.st.v);
}

// ---- Guts
{
  const { A, ctl, bob, cat } = await setup('guts', 'alice-token-guts-0123456789');
  const P = [ctl, bob, cat];
  await ctl.emit('start'); await sleep(200); for (const p of P) await p.emit('optIn', { join: true });
  ok('guts started', await until(ctl.st, (s) => s.hand && !s.hand.ended && s.hand.side?.kind === 'guts'));
  await until(bob.st, (s) => s.seats[0].cards?.length === 3);
  const other = bob.st.v.seats[0].cards;
  ok("others' guts cards are hidden", other.length === 3 && other.every((c) => c === null), JSON.stringify(other));
  const reached = await driveTo(P, ctl, A, (s) => s.hand.toAct === 0, (w) => w.emit('act', { action: 'in' }));
  if (reached) {
    await A.waitForSelector('text=in or out?', { timeout: 4000 }).catch(() => {});
    ok('Alice sees In / Out', (await A.locator('.act-btn:has-text("In")').count()) >= 1);
    await shotAt(A, 'guts-turn');
    await A.click('.act-btn.raise');
    await sleep(600);
    ok('reveal shows in the middle', (await A.locator('.guts-row').count()) >= 1);
    await shotAt(A, 'guts-reveal');
  }
  await driveTo(P, ctl, A, () => false, (w) => w.emit('act', { action: 'out' }), 60);
  ok('guts ends and chips add up', await until(ctl.st, (s) => s.hand?.ended) && ctl.st.v.seats.filter((x) => !x.empty).reduce((a, x) => a + x.stack, 0) === 600);
  await A.context().close(); P.forEach((p) => p.s.close());
}
// ---- Tic Tac Toe and Rivers and DB PLO6
for (const v of ['tictactoe', 'rivers', 'doubleboardplo6']) {
  const { A, ctl, bob, cat } = await setup(v, 'alice-token-' + v + '-0123456789');
  const P = [ctl, bob, cat];
  await ctl.emit('start'); await sleep(200); for (const p of P) await p.emit('optIn', { join: true });
  ok(v + ' started', await until(ctl.st, (s) => s.hand && !s.hand.ended && s.hand.variant === v));
  let lastShot = false;
  for (let g = 0; g < 40 && !ctl.st.v.hand.ended; g++) {
    if (!lastShot && ctl.st.v.hand.street === 'river') { await shotAt(A, v + '-river'); lastShot = true; }
    const w = P.find((p) => p.st.v.you.seat === ctl.st.v.hand.toAct);
    if (!w) { await sleep(100); continue; }
    await w.emit('act', { action: w.st.v.legal.canCheck ? 'check' : 'call' }); await sleep(150);
  }
  await until(ctl.st, (s) => s.hand.ended);
  const h = ctl.st.v.hand;
  if (v === 'tictactoe') ok('grid has 9 cards and draws as a grid', h.board.length === 9 && (await A.locator('.grid-board .card').count()) === 9);
  if (v === 'rivers') ok('rivers: 3 flops, 2 turns, 1 river (12 cards)', h.board.length === 12);
  if (v === 'doubleboardplo6') ok('two boards of 5, 6 cards each', h.boards.length === 2 && h.boards.every((b) => b.length === 5) && Object.values(h.results.shown).every((x) => x.hole.length === 6));
  await shotAt(A, v + '-end');
  await A.context().close(); P.forEach((p) => p.s.close());
}
console.log('page errors', errors);
console.log(`${res.filter(Boolean).length}/${res.length}`);
await browser.close();
process.exit(0);
