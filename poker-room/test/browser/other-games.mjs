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
const ALL = ['nlh','pirate','naked','redriver','sheets','blackjack'];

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


const shotAt = async (A, name) => { await sleep(500); await A.screenshot({ path: (process.env.SHOTS || '/tmp') + '/v4-' + name + '.png' }); };
async function driveTo(P, ctl, A, pred, actFn, max = 40) {
  for (let g = 0; g < max && !ctl.st.v.hand.ended; g++) {
    if (pred(ctl.st.v)) return true;
    const w = P.find((p) => p.st.v.you.seat === ctl.st.v.hand.toAct);
    if (!w) { await sleep(100); continue; }
    await actFn(w); await sleep(150);
  }
  return pred(ctl.st.v);
}
// ---- Sheets
{
  const { A, ctl, bob, cat } = await setup('sheets', 'alice-token-sheets-01234567');
  const P = [ctl, bob, cat];
  await ctl.emit('start'); await sleep(200); for (const p of P) await p.emit('optIn', { join: true });
  ok('sheets started', await until(ctl.st, (s) => s.hand && !s.hand.ended && s.hand.side?.kind === 'sheets'));
  ok('pot holds the antes (3 × 2)', ctl.st.v.hand.side.pot === 6, ctl.st.v.hand.side.pot);
  // Let others bet min until it's Alice's turn
  const reached = await driveTo(P, ctl, A, (s) => s.hand.toAct === 0, (w) => w.emit('act', { action: 'bet', amount: w.st.v.legal.minBet }));
  if (reached) {
    await A.waitForSelector('text=In between?', { timeout: 4000 }).catch(() => {});
    ok('Alice sees the Sheets bet bar', (await A.locator('text=In between?').count()) === 1);
    await shotAt(A, 'sheets-turn');
    await A.click('.act-btn.raise');
    await sleep(500);
    ok('a result shows in the middle', (await A.locator('.side-outcome').count()) === 1);
    await shotAt(A, 'sheets-result');
  } else ok('reached Alice in sheets', ctl.st.v.hand.ended, 'game ended early');
  await driveTo(P, ctl, A, () => false, (w) => w.emit('act', { action: 'pass' }), 60);
  ok('sheets ends and chips add up', await until(ctl.st, (s) => s.hand?.ended) && ctl.st.v.seats.filter((x) => !x.empty).reduce((a, x) => a + x.stack, 0) === 600);
  await shotAt(A, 'sheets-end');
  await A.context().close(); P.forEach((p) => p.s.close());
}
// ---- Blackjack
{
  const { A, ctl, bob, cat } = await setup('blackjack', 'alice-token-blackjack-0123456');
  const P = [ctl, bob, cat];
  await ctl.emit('start'); await sleep(200); for (const p of P) await p.emit('optIn', { join: true });
  ok('blackjack started', await until(ctl.st, (s) => s.hand && !s.hand.ended && s.hand.side?.kind === 'blackjack'));
  const banker = ctl.st.v.hand.side.banker;
  console.log('banker seat', banker);
  // everyone bets min
  await driveTo(P, ctl, A, (s) => s.hand.side.phase === 'play' || s.hand.toAct === 0, (w) => w.emit('act', { action: 'bet', amount: w.st.v.legal.minBet }));
  if (ctl.st.v.hand.toAct === 0 && ctl.st.v.hand.side.phase === 'bet') {
    await A.waitForSelector('text=Place your bet', { timeout: 4000 }).catch(() => {});
    ok('Alice sees the bet bar', (await A.locator('text=Place your bet').count()) === 1);
    await shotAt(A, 'bj-bet');
    await A.click('.act-btn.raise');
    await sleep(400);
  }
  await driveTo(P, ctl, A, (s) => s.hand.side.phase === 'play', (w) => w.emit('act', { action: 'bet', amount: w.st.v.legal.minBet }));
  const dealerCards = bob.st.v.seats[banker].cards;
  ok('dealer hole card hidden while players act', ctl.st.v.hand.ended || (dealerCards[0] && dealerCards[1] === null), JSON.stringify(dealerCards));
  await driveTo(P, ctl, A, (s) => s.hand.toAct === 0, (w) => w.emit('act', { action: 'stand' }));
  if (ctl.st.v.hand.toAct === 0) {
    await A.waitForSelector('.act-btn:has-text("Hit")', { timeout: 4000 }).catch(() => {});
    ok('Alice sees Hit / Stand', (await A.locator('.act-btn:has-text("Stand")').count()) === 1);
    await shotAt(A, 'bj-play');
    await A.click('.act-btn:has-text("Stand")');
  }
  await driveTo(P, ctl, A, () => false, (w) => w.emit('act', { action: 'stand' }));
  ok('round settles, dealer revealed, chips add up', await until(ctl.st, (s) => s.hand?.ended) && ctl.st.v.hand.side.revealed && ctl.st.v.seats.filter((x) => !x.empty).reduce((a, x) => a + x.stack, 0) === 600);
  await shotAt(A, 'bj-end');
  await A.context().close(); P.forEach((p) => p.s.close());
}
console.log('page errors', errors);
console.log(`${res.filter(Boolean).length}/${res.length}`);
await browser.close();
process.exit(0);
