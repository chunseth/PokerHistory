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


const shotAt = async (A, name) => { await sleep(500); await A.screenshot({ path: (process.env.SHOTS || '/tmp') + '/v9-' + name + '.png' }); };
async function driveTo(P, ctl, A, pred, actFn, max = 40) {
  for (let g = 0; g < max && !ctl.st.v.hand.ended; g++) {
    if (pred(ctl.st.v)) return true;
    const w = P.find((p) => p.st.v.you.seat === ctl.st.v.hand.toAct);
    if (!w) { await sleep(100); continue; }
    await actFn(w); await sleep(150);
  }
  return pred(ctl.st.v);
}


{
  const { A, ctl, bob, cat } = await setup('sheets', 'alice-token-optin-0123456789');
  const P = [ctl, bob, cat];
  await ctl.emit('start');
  await A.waitForSelector('.optin', { timeout: 4000 }).catch(() => {});
  ok('opt-in prompt shows with a countdown', (await A.locator('.optin button:has-text("I\'m in")').count()) === 1);
  await shotAt(A, 'optin');
  await A.click('.optin button:has-text("I\'m in")');
  await bob.emit('optIn', { join: true });
  // Cat says nothing: after 5s the game starts without Cat
  ok('sheets starts after 5s without Cat', await until(ctl.st, (s) => s.hand && !s.hand.ended, 7000) && !ctl.st.v.seats[6].inHand && ctl.st.v.seats[0].inHand && ctl.st.v.seats[3].inHand);
  ok('Cat keeps her chips', ctl.st.v.seats[6].stack === 200);
  await shotAt(A, 'optin-after');
  await A.context().close(); P.forEach((p) => p.s.close());
}
console.log('page errors', errors);
console.log(`${res.filter(Boolean).length}/${res.length}`);
await browser.close();
process.exit(0);
