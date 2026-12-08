import test from 'node:test';
import assert from 'node:assert/strict';
import { Table } from '../server/engine/table.js';

// Seats 0..n-1 with given stacks. Button lands on seat 0 for the first hand.
function table(stacks, cfg = {}) {
  const t = new Table({ minBuyIn: 1, maxBuyIn: 100000, smallBlind: 1, bigBlind: 2, ...cfg });
  stacks.forEach((s, i) => s != null && t.sit(i, `p${i}`, `P${i}`, s));
  return t;
}
const stacksOf = (t) => t.seats.filter(Boolean).map((s) => s.stack);
const total = (t) => t.chipCount();

test('heads-up: SB all-in for less than the big blind, BB has nothing to do', () => {
  const t = table([1, 100]);
  t.startHand(); // button/SB seat 0 posts its only chip
  const h = t.hand;
  assert.ok(h.ended, 'hand should run out with no action');
  assert.equal(h.board.length, 5);
  // BB only risks 1; the other 1 comes back.
  assert.equal(total(t), 101);
  const back = h.results.pots.find((p) => p.label === 'Uncalled bet');
  assert.equal(back.amount, 1);
});

test('heads-up: BB all-in posting the blind, SB may only call or fold', () => {
  const t = table([100, 2]);
  t.startHand();
  const l = t.legalActions(0);
  assert.equal(l.callAmount, 1);
  assert.equal(l.canRaise, false, 'no one left to raise against');
  t.act(0, 'call');
  assert.ok(t.hand.ended);
  assert.equal(total(t), 102);
});

test('BB short (posts 1 of 2): others still owe the full big blind', () => {
  const t = table([100, 100, 1]);
  t.startHand(); // btn 0, sb 1, bb 2 (all-in for 1)
  assert.equal(t.hand.toAct, 0);
  const l = t.legalActions(0);
  assert.equal(l.callAmount, 2);
  assert.equal(l.minRaiseTo, 4);
  t.act(0, 'call');
  t.act(1, 'call');
  // SB and button keep playing; flop dealt, BB all-in.
  assert.equal(t.hand.street, 'flop');
  assert.ok(t.hand.players.get(2).allIn);
  t.act(1, 'check');
  t.act(0, 'check');
  t.act(1, 'check');
  t.act(0, 'check');
  t.act(1, 'check');
  t.act(0, 'check');
  assert.ok(t.hand.ended);
  const main = t.hand.results.pots[0];
  assert.equal(main.amount, 3); // 1 x 3
  assert.equal(t.hand.results.pots[1].amount, 2); // side pot 1 x 2
  assert.equal(total(t), 201);
});

test('all-in for exactly the call amount is a call, not a raise', () => {
  const t = table([100, 100, 100, 30]);
  t.startHand(); // btn0 sb1 bb2 utg3
  t.act(3, 'raise', 10);
  t.act(0, 'raise', 30);
  t.act(1, 'fold');
  t.act(2, 'fold');
  // seat 3 has 20 behind with 10 in: calling 20 is all-in, exactly the call
  const l = t.legalActions(3);
  assert.equal(l.callAmount, 20);
  assert.equal(l.canRaise, false);
  t.act(3, 'allin');
  assert.ok(t.hand.log.includes('P3 calls 20 and is all-in'));
  assert.ok(t.hand.ended);
  assert.equal(total(t), 330);
});

test('incomplete all-in raise: min re-raise is based on the last full raise', () => {
  const t = table([100, 100, 100, 100]);
  t.startHand();
  t.act(3, 'call');
  t.act(0, 'call');
  t.act(1, 'call');
  t.act(2, 'check'); // flop, sb (1) first
  t.seats[2].stack = 14; // make seat 2 short for the spot
  t.act(1, 'raise', 10); // bet 10
  t.act(2, 'allin'); // all in for 14: raise of 4 < 10, incomplete
  assert.equal(t.hand.currentBet, 14);
  const l = t.legalActions(3);
  assert.equal(l.minRaiseTo, 24, 'min raise = 14 + last full raise of 10');
  t.act(3, 'call');
  t.act(0, 'call');
  // seat 1 bet, then faced only an incomplete raise: call or fold only
  const l1 = t.legalActions(1);
  assert.equal(l1.canRaise, false);
  assert.equal(l1.callAmount, 4);
});

test('incomplete all-in followed by a full raise reopens action', () => {
  const t = table([100, 100, 100, 100]);
  t.startHand();
  t.act(3, 'call');
  t.act(0, 'call');
  t.act(1, 'call');
  t.act(2, 'check');
  t.seats[2].stack = 14;
  t.act(1, 'raise', 10);
  t.act(2, 'allin'); // 14, incomplete
  t.act(3, 'raise', 30); // full raise
  t.act(0, 'fold');
  const l = t.legalActions(1);
  assert.equal(l.canRaise, true, 'full raise reopens betting for the original bettor');
  assert.equal(l.minRaiseTo, 46);
});

test('two short all-ins that add up to a full raise do not reopen action', () => {
  // Bet 20, all-in 25, all-in 35: each increment < 20.
  const t = table([200, 200, 200, 200, 200]);
  t.startHand(); // btn0 sb1 bb2 utg3 co4
  t.act(3, 'call');
  t.act(4, 'call');
  t.act(0, 'call');
  t.act(1, 'call');
  t.act(2, 'check');
  t.seats[2].stack = 25;
  t.seats[3].stack = 35;
  t.act(1, 'raise', 20);
  t.act(2, 'allin'); // 25
  t.act(3, 'allin'); // 35
  assert.equal(t.hand.currentBet, 35);
  t.act(4, 'call');
  t.act(0, 'call');
  // Real rule (TDA): cumulative raises 15 < 20, so seat 1 can't re-raise.
  assert.equal(t.legalActions(1).canRaise, false);
});

test('raise when every opponent is already all-in is not offered', () => {
  const t = table([300, 50, 300]);
  t.startHand();
  t.act(0, 'raise', 10);
  t.act(1, 'allin'); // 50
  t.act(2, 'fold');
  const l = t.legalActions(0);
  assert.equal(l.canRaise, false);
  assert.equal(l.callAmount, 40);
});

test('big blind option: limps around, BB can raise, then limpers can re-raise', () => {
  const t = table([100, 100, 100]);
  t.startHand();
  t.act(0, 'call');
  t.act(1, 'call');
  const l = t.legalActions(2);
  assert.ok(l.canCheck && l.canRaise);
  assert.equal(l.minRaiseTo, 4);
  t.act(2, 'raise', 8);
  assert.equal(t.legalActions(0).canRaise, true);
  assert.equal(t.legalActions(0).minRaiseTo, 14);
});

test('postflop: bet, raise, re-raise sizes and min bet of one big blind', () => {
  const t = table([500, 500]);
  t.startHand();
  t.act(0, 'call');
  t.act(1, 'check'); // flop, BB acts first heads-up
  const l = t.legalActions(1);
  assert.equal(l.isBet, true);
  assert.equal(l.minRaiseTo, 2);
  assert.throws(() => t.act(1, 'raise', 1));
  t.act(1, 'raise', 7);
  assert.equal(t.legalActions(0).minRaiseTo, 14);
  t.act(0, 'raise', 25);
  assert.equal(t.legalActions(1).minRaiseTo, 43);
});

test('short stack can bet all-in for less than a big blind postflop', () => {
  const t = table([100, 100]);
  t.startHand();
  t.act(0, 'call');
  t.act(1, 'check');
  t.seats[1].stack = 1;
  const l = t.legalActions(1);
  assert.equal(l.minRaiseTo, 1);
  assert.equal(l.maxRaiseTo, 1);
  t.act(1, 'raise', 1);
  // Opponent can call 1 but cannot raise: everyone else is all-in.
  assert.equal(t.legalActions(0).canRaise, false);
  t.act(0, 'call');
  assert.ok(t.hand.ended);
});

test('three-way all-in with three different stacks builds main and two side pots', () => {
  const t = table([30, 60, 100, 200]);
  t.startHand(); // btn0 sb1 bb2 utg3
  t.act(3, 'raise', 200);
  t.act(0, 'allin');
  t.act(1, 'allin');
  t.act(2, 'allin');
  const h = t.hand;
  assert.ok(h.ended);
  const pots = h.results.pots.map((p) => [p.label, p.amount]);
  assert.deepEqual(pots, [
    ['Main pot', 120],
    ['Side pot 1', 90],
    ['Side pot 2', 80],
    ['Uncalled bet', 100],
  ]);
  assert.equal(total(t), 390);
});

test('folded chips stay in the pot they were put into', () => {
  const t = table([100, 100, 20]);
  t.startHand(); // btn0 sb1 bb2(20)
  t.act(0, 'raise', 40);
  t.act(1, 'call');
  t.act(2, 'allin'); // calls 20 all-in
  // flop: sb first
  t.act(1, 'raise', 30);
  t.act(0, 'fold');
  const h = t.hand;
  assert.ok(h.ended);
  // Contributions: seat0 40 (folded), seat1 70, seat2 20 (all-in).
  // Uncalled: seat1's 30 over seat0's 40. Main: 20 x 3 = 60 (seats 1, 2).
  // Side pot: 20 from seat0 + 20 from seat1 = 40, seat1 wins it uncontested.
  const labels = h.results.pots.map((p) => [p.label, p.amount]);
  assert.deepEqual(labels, [
    ['Main pot', 60],
    ['Side pot 1', 40],
    ['Uncalled bet', 30],
  ]);
  assert.equal(total(t), 220);
});

test('player who leaves mid-hand is folded and removed after the hand', () => {
  const t = table([100, 100, 100]);
  t.startHand();
  t.stand(2); // not their turn
  assert.ok(t.hand.players.get(2).folded);
  assert.ok(t.seats[2], 'seat kept until hand ends');
  t.act(0, 'call');
  t.act(1, 'fold');
  assert.ok(t.hand.ended);
  assert.equal(t.seats[2], null);
});

test('last opponent leaving ends the hand for the remaining player', () => {
  const t = table([100, 100]);
  t.startHand();
  t.stand(1);
  assert.ok(t.hand.ended);
  assert.equal(t.seats[0].stack, 102);
});

test('the player to act leaving moves the action on', () => {
  const t = table([100, 100, 100]);
  t.startHand();
  assert.equal(t.hand.toAct, 0);
  t.stand(0);
  assert.equal(t.hand.toAct, 1);
});

test('button skips busted and sitting-out seats; heads-up after a bust', () => {
  const t = table([100, 100, 100]);
  t.startHand();
  // seat 1 busts: force by folding around and zeroing stack between hands
  t.act(0, 'fold');
  t.act(1, 'fold');
  t.seats[1].stack = 0;
  t.startHand();
  const h = t.hand;
  // Next button after 0 among eligible {0,2} is seat 2; heads-up: button is SB
  assert.equal(h.button, 2);
  assert.equal(h.sb, 2);
  assert.equal(h.bb, 0);
  assert.equal(h.toAct, 2);
});

test('chips added mid-hand land after the hand', () => {
  const t = table([50, 100], { maxBuyIn: 200 });
  t.startHand();
  t.addChips(0, 100);
  assert.equal(t.seats[0].pendingChips, 100);
  t.act(0, 'fold');
  assert.equal(t.seats[0].stack, 149);
});

test('pot-limit: pot-size re-raise after a bet postflop', () => {
  const t = table([1000, 1000], { variant: 'plo' });
  t.startHand();
  t.act(0, 'call');
  t.act(1, 'check'); // pot 4
  assert.equal(t.legalActions(1).maxRaiseTo, 4);
  t.act(1, 'raise', 4); // pot now 8
  // call 4 -> pot 12, raise 12 -> to 16
  assert.equal(t.legalActions(0).maxRaiseTo, 16);
  t.act(0, 'raise', 16);
  // pot 24; call 12 -> 36, raise 36 -> to 52
  assert.equal(t.legalActions(1).maxRaiseTo, 52);
});

test('limit: capped after bet + 3 raises, cap does not stop calling', () => {
  const t = table([500, 500, 500], { variant: 'o8' });
  t.startHand();
  t.act(0, 'call');
  t.act(1, 'call');
  t.act(2, 'check');
  t.act(1, 'raise', 2);
  t.act(2, 'raise', 4);
  t.act(0, 'raise', 6);
  t.act(1, 'raise', 8);
  const l = t.legalActions(2);
  assert.equal(l.canRaise, false);
  assert.equal(l.callAmount, 4);
});

test('everyone all-in preflop: board runs out, stacks sum unchanged', () => {
  for (let k = 0; k < 200; k++) {
    const t = table([10 + k, 50, 80, 5]);
    const before = total(t);
    t.startHand();
    while (!t.hand.ended) t.act(t.hand.toAct, 'allin');
    assert.equal(t.hand.board.length, 5);
    assert.equal(total(t), before);
  }
});

test('rigged deal gives exactly the requested cards', () => {
  const t = table([100, 100]);
  t.rig = { holes: { 0: ['As', 'Ad'], 1: ['Kc', 'Kd'] }, board: ['2c', '7d', '9h', 'Js', '3s'] };
  t.startHand();
  t.act(0, 'allin');
  t.act(1, 'call');
  assert.deepEqual(t.hand.board, ['2c', '7d', '9h', 'Js', '3s']);
  assert.equal(t.seats[0].stack, 200);
});
