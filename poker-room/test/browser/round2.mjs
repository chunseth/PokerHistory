// Two-browser check of seat approval, rules modal, dealer's choice, pot sizes, sit out and discards.
// Run the server with FELT_TEST_HOOKS=1 PORT=3002 and a built client, then: node test/browser/round2.mjs
import { chromium } from 'playwright-core';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { io } = require('socket.io-client');
const B = process.env.BASE || 'http://localhost:3002';
const OUT = process.env.SHOTS || '/tmp';
const results = [];
const ok = (name, cond, detail = '') => { results.push([cond ? 'PASS' : 'FAIL', name]); console.log(cond ? 'PASS' : 'FAIL', name, detail); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];
async function mk(w = 1300, h = 900) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('dialog', (d) => d.dismiss());
  return p;
}
const shot = (p, n) => p.screenshot({ path: `${OUT}/v2-${n}.png` });

// 1. Create the table through the new settings form
const A = await mk();
await A.goto(B);
await A.fill('input[placeholder="e.g. Seth"]', 'Alice');
await shot(A, 'create-top');
await A.click('.switch-row:has-text("Ante") .switch');
ok('ante toggle reveals the amount field', (await A.locator('label:has-text("Ante amount") input').count()) === 1);
await A.fill('label:has-text("Ante amount") input', '1');
await A.click('.switch-row:has-text("Straddle") .switch');
await A.click('.switch-row:has-text("7-2 bounty") .switch');
await A.fill('label:has-text("Bounty per player") input', '5');
await A.fill('label:has-text("Decision time") input', '20');
await A.fill('label:has-text("Time bank") input', '10');
const seatsVal = await A.locator('label:has-text("Seats") input').inputValue();
ok('seats default to 9', seatsVal === '9', seatsVal);
await A.screenshot({ path: `${OUT}/v2-create-full.png`, fullPage: true });
await A.click('button:has-text("Create table")');
await A.waitForURL(/\/r\//);
const url = A.url();
const roomId = url.split('/r/')[1];

const dir = io(B, { transports: ['websocket'] });
let S = null;
dir.on('state', (s) => (S = s));
const demit = (ev, p = {}) => new Promise((r) => dir.emit(ev, p, r));
await demit('join', { roomId, token: 'director-token-0123456789', name: 'Director', rulesSeen: [] });
const until = async (fn, ms = 8000, label = '') => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { try { if (S && fn(S)) return true; } catch {} await sleep(50); }
  console.log('  (timeout waiting for', label + ')'); return false;
};
await until((s) => s.config, 5000, 'director state');
ok('table created with ante 1, straddle, 7-2 bounty 5, 9 seats, dealer\'s choice',
  S.config.ante === 1 && S.config.straddle && S.config.sevenDeuce === 5 && S.config.maxSeats === 9 && S.config.dealersChoice && S.settings.timeBank === 10);

// 2. Alice (host) sits straight away
await A.waitForSelector('.seat.empty.can-sit');
ok('host is watching with no name prompt', (await A.locator('text=You\'re watching').count()) === 1);
await A.click('.seat.empty.can-sit >> nth=0');
await A.click('.modal-back button:has-text("Sit down")');
await until((s) => s.seats.some((x) => x.name === 'Alice'), 3000, 'alice seated');
ok('host sits without approval', S.seats.some((x) => x.name === 'Alice'));

// 3. Bob opens the link: watches without signing in, asks for a seat
const Bp = await mk(390, 844);
await Bp.goto(url);
await Bp.waitForSelector('.seat', { timeout: 8000 });
ok('guest sees the table without entering a name', (await Bp.locator('input[maxlength="20"]').count()) === 0);
await Bp.click('.seat.empty.can-sit >> nth=2');
await Bp.fill('.modal-back input[maxlength="20"]', 'Bob');
await shot(Bp, 'seat-request');
await Bp.click('.modal-back button:has-text("Ask to sit")');
await Bp.waitForSelector('text=Waiting for the host to approve');
ok('guest sees "waiting for approval"', true);
await A.waitForSelector('.banner.request');
await shot(A, 'approve');
ok('host sees the request with name and stack', /Bob.*wants seat/.test(await A.locator('.banner.request').textContent()));
await A.click('.banner.request button:has-text("Approve")');
await until((s) => s.seats.some((x) => x.name === 'Bob'), 3000, 'bob seated');
ok('approved player is seated', S.seats.some((x) => x.name === 'Bob'));

// 4. Rules gate before the first NLH hand
await A.click('button:has-text("Deal")');
await A.waitForSelector('.rules >> text=No-Limit Hold');
await Bp.waitForSelector('.rules');
await sleep(300);
ok('first hand waits while the rules are open', !S.hand);
await A.click('.rules button.primary');
await sleep(300);
ok('still waiting on the other player', !S.hand && S.waitingOnRules.includes('Bob'));
await shot(A, 'waiting-rules');
await Bp.click('.rules button.primary');
await until((s) => s.hand && !s.hand.ended, 5000, 'hand dealt');
ok('hand deals once everyone has read the rules', S.hand?.variant === 'nlh');
ok('ante posted', S.hand.log.some((l) => /posts ante 1/.test(l)));

// 5. Pot-size presets
const turnPage = () => (S.seats[S.hand.toAct]?.name === 'Alice' ? A : Bp);
let p = turnPage();
await p.waitForSelector('.your-turn');
// heads-up preflop: button SB to act, pot = 2 antes + 1 + 2 = 5, call 1 -> 6; pot raise to 2 + 6 = 8, half 2 + 3 = 5
const pills = Object.fromEntries(await p.locator('.presets .pill').evaluateAll((els) => els.map((e) => [e.textContent, 0])));
await p.click('.presets .pill:has-text("Pot")');
const potTo = Number(await p.locator('.sizing input.amount').inputValue());
await p.click('.presets .pill:has-text("½")');
const halfTo = Number(await p.locator('.sizing input.amount').inputValue());
ok('preflop pot raise counts the call: 8 with antes', potTo === 8, `pot=${potTo}`);
ok('preflop half-pot raise is 5 (clamped to min 4 if smaller)', halfTo === 5, `half=${halfTo}`);
await p.click('.act-btn.call');
await until((s) => s.hand.toAct !== -1 && S.seats[s.hand.toAct].name !== (p === A ? 'Alice' : 'Bob'), 3000);
p = turnPage();
await p.click('.act-btn.call'); // check
await until((s) => s.hand.street === 'flop', 3000, 'flop');
p = turnPage();
await p.waitForSelector('.your-turn');
await p.click('.presets .pill:has-text("Pot")');
const flopPot = Number(await p.locator('.sizing input.amount').inputValue());
ok('flop pot bet equals the pot (6)', flopPot === S.hand.totalPot, `bet=${flopPot} pot=${S.hand.totalPot}`);
await p.click('.presets .pill:has-text("Pot")');
await p.click('.act-btn.raise');
await sleep(200);
p = turnPage();
await p.click('.presets .pill:has-text("Pot")');
const reraise = Number(await p.locator('.sizing input.amount').inputValue());
ok('pot re-raise = bet + (pot + bet + call): 6 + 6+6+6 = 24', reraise === 24, String(reraise));

// 6. Sitting out folds immediately; table clears after the hand
const folder = p === A ? Bp : A; // the one not to act
const folderName = folder === A ? 'Alice' : 'Bob';
await folder.click('.seat-controls input[type=checkbox] >> nth=0');
await until((s) => s.hand.ended, 3000, 'hand ended by sit out');
ok('sitting out folds your hand right away', S.hand.ended && S.seats.find((x) => x.name === folderName).sittingOut);
await until((s) => !s.hand, 8000, 'table clears');
ok('after the usual pause the felt clears and waits for players', !S.hand && S.waitingForPlayers);
await shot(A, 'cleared');
await folder.click('.seat-controls input[type=checkbox] >> nth=0');

// 7. Dealer's choice: chooser picks Pineapple, rules gate again, discard round
await until((s) => s.hand && !s.hand.ended, 8000, 'hand 2');
// next hand's chooser is decided at the end of this hand. Fold quickly to the end
const finishHand = async () => {
  for (let i = 0; i < 20 && !S.hand.ended; i++) {
    const pg = turnPage();
    await pg.waitForSelector('.your-turn', { timeout: 4000 }).catch(() => {});
    if (await pg.locator('.act-btn.fold').count()) await pg.click('.act-btn.fold');
    await sleep(150);
  }
};
await finishHand();
await until((s) => s.hand?.ended && s.nextGame, 3000);
const chooserName = S.nextGame.chooserName;
const CP = chooserName === 'Alice' ? A : Bp;
await CP.click('.pick-game');
await CP.click('.game-picker .pill:has-text("Pineapple") >> nth=0');
await shot(CP, 'picker');
await CP.click('.game-picker button:has-text("Done")');
await until((s) => s.nextGame?.variant === 'pineapple', 3000, 'pick registered');
ok('the player left of the big blind picks the next game', S.nextGame.variant === 'pineapple' && S.nextGame.chooserName === chooserName, chooserName);
const tag = await A.locator('.chooser-tag').textContent().catch(() => '');
ok('everyone sees who picks and what', /Pine/.test(tag), tag);
await A.waitForSelector('.rules >> text=Pineapple', { timeout: 10000 });
ok('first Pineapple hand shows its rules and waits', !S.hand || S.hand.ended);
await shot(A, 'rules-pineapple');
await A.click('.rules button.primary');
await Bp.click('.rules button.primary');
await until((s) => s.hand && !s.hand.ended && s.hand.variant === 'pineapple', 5000, 'pineapple hand');
ok('Pineapple deals 3 cards', (await A.locator('.seat.me .hole .card').count()) === 3);
ok('pick resets to NLH once played', S.seats.find((x) => x.name === chooserName).choice === null);
// preflop: call, check
p = turnPage(); await p.click('.act-btn.call'); await sleep(200);
p = turnPage(); await p.click('.act-btn.call');
await until((s) => s.hand.phase === 'discard', 3000, 'discard');
await A.waitForSelector('.discard-bar');
await shot(A, 'discard');
ok('discard bar appears for everyone', (await Bp.locator('.discard-bar').count()) === 1);
await A.click('.discard-card >> nth=0');
await A.click('.discard-bar .act-btn.raise');
await sleep(200);
ok('flop waits until everyone has discarded', S.hand.board.length === 0);
await Bp.click('.discard-card >> nth=2');
await Bp.click('.discard-bar .act-btn.raise');
await until((s) => s.hand.board.length === 3, 3000, 'flop after discard');
ok('after discards: flop out, everyone holds 2', S.hand.board.length === 3 && (await A.locator('.seat.me .hole .card').count()) === 2);
await finishHand();

// 8. 7-2 bounty
await until((s) => s.hand?.ended, 5000);
const aSeat = S.seats.find((x) => x.name === 'Alice').index;
const bSeat = S.seats.find((x) => x.name === 'Bob').index;
await demit('testRig', { holes: { [aSeat]: ['7c', '2d'], [bSeat]: ['Kc', 'Kd'] } });
// make sure next game is NLH (chooser no pick) -- if it's not hold'em 2-card skip
await until((s) => s.hand && !s.hand.ended && s.hand.number > 0 && s.hand.log.length > 2, 12000, 'next hand');
if (S.hand.variant === 'nlh') {
  for (let i = 0; i < 10 && !S.hand.ended; i++) {
    const pg = turnPage();
    await pg.waitForSelector('.your-turn', { timeout: 4000 }).catch(() => {});
    if (pg === A) await A.click(A.locator('.act-btn.raise').count() ? '.act-btn.raise' : '.act-btn.call').catch(() => A.click('.act-btn.call'));
    else await Bp.click('.act-btn.fold');
    await sleep(200);
  }
  await until((s) => s.hand.ended, 3000);
  ok('7-2 bounty paid to the winner with seven-deuce', S.hand.results.bounty?.seat === aSeat, JSON.stringify(S.hand.results.bounty));
  await shot(A, 'bounty');
} else ok('7-2 bounty (skipped, non-NLH hand)', true);

console.log('\npage errors:', errors);
console.log(`${results.filter((r) => r[0] === 'PASS').length}/${results.length} passed`);
dir.close();
await browser.close();
