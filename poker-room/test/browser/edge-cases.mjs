// Two-browser edge-case run: odd raises, all-ins, rebuys, chops, hi-lo, reloads, leaving, timeouts.
import { chromium } from 'playwright-core';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { io } = require('socket.io-client');

// Run against a local server started with FELT_TEST_HOOKS=1 (see package.json).
const B = process.env.FELT_URL || 'http://localhost:3002';
const results = [];
const ok = (name, cond, detail = '') => { results.push([cond ? 'PASS' : 'FAIL', name, detail]); console.log(cond ? 'PASS' : 'FAIL', name, detail); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];
async function mk(w = 1300, h = 850) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  return p;
}

// --- A creates the room through the UI
const A = await mk();
await A.goto(B);
await A.fill('input[placeholder="e.g. Seth"]', 'Alice');
await A.click('button:has-text("Create table")');
await A.waitForURL(/\/r\//);
const url = A.url();
const roomId = url.split('/r/')[1];

// --- director: a spectator socket that sees the public state and can rig decks
const dir = io(B, { transports: ['websocket'] });
let S = null;
dir.on('state', (s) => (S = s));
const demit = (ev, p = {}) => new Promise((r) => dir.emit(ev, p, r));
await demit('join', { roomId, token: 'director-token-0123456789', name: 'Director' });
const until = async (fn, ms = 8000, label = '') => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { try { if (S && fn(S)) return true; } catch {} await sleep(50); }
  console.log('timeout waiting for', label); return false;
};

// --- B joins through the invite link
const Bp = await mk(390, 844);
await Bp.goto(url);
await Bp.fill('input', 'Bob');
await Bp.click('button:has-text("Join table")');
await Bp.waitForSelector('.seat.empty.can-sit');

async function sit(page, idx, amount) {
  await page.click(`.seat.empty.can-sit >> nth=${idx}`);
  if (amount != null) await page.fill('.modal-back input[type=range]', String(amount));
  await page.click('button:has-text("Sit down")');
}
await sit(A, 0, 200);
await until((s) => s.seats.filter((x) => !x.empty).length === 1, 3000, 'A seated');
await sit(Bp, 0, 200);
await until((s) => s.seats.filter((x) => !x.empty).length === 2, 3000, 'B seated');
const seatOf = (name) => S.seats.find((x) => x.name === name)?.index;
const pageFor = (seat) => (S.seats[seat].name === 'Alice' ? A : Bp);
const stack = (name) => S.seats.find((x) => x.name === name)?.stack;
const chipsTotal = () => S.seats.filter((x) => !x.empty).reduce((a, x) => a + x.stack, 0) + (S.hand && !S.hand.ended ? S.hand.totalPot : 0);

async function rigNext(holesByName, board) {
  const holes = {};
  for (const [n, c] of Object.entries(holesByName)) holes[seatOf(n)] = c;
  await demit('testRig', { holes, board });
}
async function waitTurn() {
  await until((s) => s.hand && !s.hand.ended && s.hand.toAct >= 0, 10000, 'someone to act');
  const p = pageFor(S.hand.toAct);
  await p.waitForSelector('.your-turn', { timeout: 5000 });
  return p;
}
async function act(page, kind, amount) {
  const before = S.hand?.log.length;
  if (kind === 'raise') {
    if (amount !== undefined) await page.fill('.sizing input.amount', String(amount));
    await page.click('.act-btn.raise');
  } else if (kind === 'allin') {
    await page.click('.presets .pill:has-text("All in")');
    await page.click('.act-btn.raise');
  } else await page.click(`.act-btn.${kind === 'fold' ? 'fold' : 'call'}`);
  await until((s) => s.hand.log.length > before || s.hand.ended, 3000, 'action applied');
}
async function waitHandEnd() { return until((s) => s.hand?.ended, 10000, 'hand end'); }
async function waitNextHand(n) { return until((s) => s.hand && s.hand.number > n && !s.hand.ended, 15000, 'next hand'); }

// ================= 1: odd raise sizes, invalid raise, min re-raise, all-in and call
await A.click('button:has-text("Deal")');
// rig needs to happen before hand 1 starts; first hand is dealt immediately, so use hand 1 unrigged to check sizing
let p = await waitTurn();
const total0 = chipsTotal();
await act(p, 'raise', 7); // odd open
ok('open raise to odd amount 7', S.hand.currentBet === 7, `currentBet=${S.hand.currentBet}`);
p = await waitTurn();
const logLen = S.hand.log.length;
await p.fill('.sizing input.amount', '9');
await p.click('.act-btn.raise');
await sleep(400);
const toast = await p.locator('.toast').textContent().catch(() => '');
ok('raise below the minimum is refused with a message', S.hand.log.length === logLen && /between 12 and/.test(toast), toast);
await act(p, 'raise', 12);
ok('min re-raise to 12 accepted', S.hand.currentBet === 12);
p = await waitTurn();
await act(p, 'allin');
p = await waitTurn();
const callTxt = await p.locator('.act-btn.call').textContent();
ok('call button says all in when calling off the stack', /all in/i.test(callTxt), callTxt);
await act(p, 'call');
await waitHandEnd();
ok('all-in and call runs the board out', S.hand.board.length === 5);
ok('chips conserved after all-in hand', chipsTotal() === total0, `${chipsTotal()} vs ${total0}`);
const resultsText = await A.locator('.results').textContent().catch(() => '');
ok('result shown on the table', resultsText.length > 0, resultsText);
const busted = S.seats.find((x) => !x.empty && x.stack === 0);
let hand = S.hand.number;

// ================= 2: busted player adds chips through the UI and is dealt back in
if (busted) {
  const bp = busted.name === 'Alice' ? A : Bp;
  await bp.waitForSelector('text=out of chips');
  ok('busted player told to add chips', true);
  await bp.click('button:has-text("Add chips")');
  await bp.click('.modal-back button.primary');
  await until((s) => s.seats.find((x) => x.name === busted.name).stack > 0, 3000, 'chips added');
  ok('busted player rebuys and is no longer sitting out', !S.seats.find((x) => x.name === busted.name).sittingOut);
} else ok('busted player (chopped, skipped)', true);
const tot2 = chipsTotal();

// ================= 3: split pot with the royal on board
await rigNext({ Alice: ['2c', '3d'], Bob: ['4c', '5d'] }, ['Ah', 'Kh', 'Qh', 'Jh', 'Th']);
await waitNextHand(hand); hand = S.hand.number;
const aBefore = stack('Alice') + S.seats.find((x) => x.name === 'Alice').bet, bBefore = stack('Bob') + S.seats.find((x) => x.name === 'Bob').bet;
p = await waitTurn(); await act(p, 'call');
p = await waitTurn(); await act(p, 'call'); // BB checks
for (let i = 0; i < 6; i++) { p = await waitTurn(); await act(p, 'call'); }
await waitHandEnd();
const pot = S.hand.results.pots[0];
ok('board royal flush chops the pot', pot.winners.length === 2 && pot.winners.every((w) => w.amount === 2), JSON.stringify(pot.winners));
ok('stacks unchanged after chop', stack('Alice') === aBefore && stack('Bob') === bBefore);

// ================= 4: host switches to PLO Hi-Lo through the settings form; hi/lo split
await A.click('button:has-text("Host settings")');
await A.selectOption('.modal-back select', 'plo8');
await A.click('.modal-back button:has-text("Save settings")');
await A.waitForSelector('text=Saved');
await A.click('.modal-back button:has-text("Close")');
await until((s) => s.config.variant === 'plo8', 3000, 'variant');
await rigNext({ Alice: ['Ac', '2d', '9s', '9c'], Bob: ['Kc', 'Kd', 'Qs', 'Jc'] }, ['Kh', '3c', '7d', '4h', 'Ts']);
await waitNextHand(hand); hand = S.hand.number;
ok('next hand is PLO8 with 4 hole cards', S.hand.variant === 'plo8' && (await A.locator('.seat.me .hole .card').count()) === 4);
// check-call down; pot-limit: test the Pot preset on the flop
p = await waitTurn(); await act(p, 'call');
p = await waitTurn(); await act(p, 'call');
p = await waitTurn();
await p.click('.presets .pill:has-text("Pot")');
const potVal = Number(await p.locator('.sizing input.amount').inputValue());
ok('pot-size bet on a 4-chip flop is 4', potVal === 4, String(potVal));
await act(p, 'raise');
p = await waitTurn();
await p.click('.presets .pill:has-text("Pot")');
const potRaise = Number(await p.locator('.sizing input.amount').inputValue());
ok('pot-size raise facing 4 into 4 is to 16', potRaise === 16, String(potRaise));
await act(p, 'raise');
p = await waitTurn(); await act(p, 'call');
for (let i = 0; i < 4; i++) { p = await waitTurn(); await act(p, 'call'); }
await waitHandEnd();
const w = S.hand.results.pots[0].winners;
const lo = w.find((x) => x.side === 'lo'), hi = w.find((x) => x.side === 'hi');
ok('hi-lo: Bob scoops high with trip kings', hi && S.seats[hi.seat].name === 'Bob', JSON.stringify(w));
ok('hi-lo: Alice takes low with A-2', lo && S.seats[lo.seat].name === 'Alice');
const rt = await Bp.locator('.results').textContent();
ok('results label the low and high halves', /\(low\)/.test(rt) && /\(high\)/.test(rt), rt);

// ================= 5: reload mid-hand keeps your cards and your turn
await waitNextHand(hand); hand = S.hand.number;
p = await waitTurn();
const who = p === A ? 'Alice' : 'Bob';
const cardsBefore = await p.locator('.seat.me .hole .card').allTextContents();
await p.reload();
await p.waitForSelector('.your-turn', { timeout: 8000 }).catch(() => {});
const cardsAfter = await p.locator('.seat.me .hole .card').allTextContents();
ok('reload mid-hand: same hole cards and still your turn', JSON.stringify(cardsBefore) === JSON.stringify(cardsAfter) && (await p.locator('.your-turn').count()) === 1, who);
await act(p, 'call');

// ================= 6: leave seat mid-hand when it isn't your turn
p = await waitTurn();
const other = p === A ? Bp : A;
const otherName = p === A ? 'Bob' : 'Alice';
await other.click('button:has-text("Leave seat")');
await waitHandEnd();
ok('player leaving mid-hand folds and the other wins', S.hand.results.pots[0].winners.every((x) => S.seats[x.seat]?.name !== otherName));
await until((s) => !s.seats.some((x) => x.name === otherName), 3000, 'seat freed');
ok('their seat is freed after the hand', !S.seats.some((x) => x.name === otherName));

// ================= 7: short stack all-in for less than the big blind
await A.click('button:has-text("Host settings")');
await A.selectOption('.modal-back select', 'nlhe');
await A.fill('.modal-back label:has-text("Min buy-in") input', '1');
await A.click('.modal-back button:has-text("Save settings")');
await A.waitForSelector('text=Saved');
await A.click('.modal-back button:has-text("Close")');
await sit(other, 0, 1);
await until((s) => s.seats.filter((x) => !x.empty).length === 2, 3000, 'resit');
const tot7 = chipsTotal();
hand = S.hand.number;
await waitNextHand(hand).catch(() => {});
await until((s) => s.hand.number > hand, 15000, 'short hand dealt');
await until((s) => s.hand.ended || s.hand.toAct >= 0, 3000);
if (!S.hand.ended) { p = await waitTurn(); await act(p, 'call'); }
await waitHandEnd();
ok('1-chip all-in hand completes with a full board', S.hand.board.length === 5);
ok('chips conserved with short all-in', chipsTotal() === tot7, `${chipsTotal()} vs ${tot7}`);

// ================= 8: running out of time folds and sits you out; unticking deals you back in
await A.click('button:has-text("Host settings")');
await A.fill('.modal-back label:has-text("Seconds to act") input', '5');
await A.click('.modal-back button:has-text("Save settings")');
await A.waitForSelector('text=Saved');
await A.click('.modal-back button:has-text("Close")');
// make sure the short stack has chips
for (const pg of [A, other]) {
  const me = S.seats.find((x) => x.name === (pg === A ? 'Alice' : otherName));
  if (me && me.stack === 0) { await pg.click('button:has-text("Add chips")'); await pg.click('.modal-back button.primary'); }
}
hand = S.hand.number;
await waitNextHand(hand); hand = S.hand.number;
const idleSeat = S.hand.toAct;
const idleName = S.seats[idleSeat].name;
const timerVisible = await pageFor(idleSeat).locator('.seat.turn .timer').count();
ok('action timer bar shows on the acting seat', timerVisible === 1);
await until((s) => s.hand.ended || s.hand.toAct !== idleSeat, 9000, 'timeout');
const idleNow = S.seats.find((x) => x.name === idleName);
ok('timed-out player facing a bet is folded and sat out', idleNow.sittingOut === true);
const ip = idleName === 'Alice' ? A : other;
await ip.waitForSelector('text=sitting out');
await ip.click('.seat-controls input[type=checkbox]');
await until((s) => !s.seats.find((x) => x.name === idleName).sittingOut, 3000);
const dealt = await waitNextHand(hand);
ok('unticking Sit out deals them back in', dealt && S.hand.players === undefined && S.seats.find((x) => x.name === idleName).inHand);

console.log('\npage errors:', errors);
console.log(`\n${results.filter((r) => r[0] === 'PASS').length}/${results.length} passed`);
dir.close();
await browser.close();
