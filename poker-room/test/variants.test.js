import test from 'node:test';
import assert from 'node:assert/strict';
import { Table } from '../server/engine/table.js';
import { VARIANTS } from '../server/engine/variants.js';
import { bestHigh } from '../server/engine/evaluator.js';

function table(stacks, cfg = {}) {
  const t = new Table({ minBuyIn: 1, maxBuyIn: 100000, smallBlind: 1, bigBlind: 2, ...cfg });
  stacks.forEach((s, i) => s != null && t.sit(i, `p${i}`, `P${i}`, s));
  return t;
}
const checkDown = (t) => {
  let guard = 0;
  while (!t.hand.ended && guard++ < 100) {
    if (t.hand.phase === 'discard') {
      for (const s of [...t.hand.pendingDiscard]) t.act(s, 'discard', t.hand.players.get(s).hole.slice(-t.hand.curDiscard.count));
      continue;
    }
    const l = t.legalActions(t.hand.toAct);
    if (l.mustExpose) t.act(t.hand.toAct, 'expose', l.hole[0]);
    t.act(t.hand.toAct, l.canCheck ? 'check' : 'call');
  }
};

test('variant list: no limit, pot-limit hold\'em or short deck; NLH is the default', () => {
  for (const gone of ['lhe', 'plhe', 'shortdeck', 'o8', 'nlhe']) assert.equal(VARIANTS[gone], undefined);
  assert.equal(new Table().config.variant, 'nlh');
  assert.equal(new Table().config.maxSeats, 9);
});

test('Pineapple: 3 cards, everyone discards 1 before the flop', () => {
  const t = table([100, 100, 100], { variant: 'pineapple' });
  t.startHand();
  assert.equal(t.hand.players.get(0).hole.length, 3);
  t.act(0, 'call');
  t.act(1, 'call');
  t.act(2, 'check');
  assert.equal(t.hand.phase, 'discard');
  assert.equal(t.hand.board.length, 0, 'no flop until everyone discards');
  const l = t.legalActions(1);
  assert.equal(l.discard, 1);
  assert.throws(() => t.act(1, 'discard', ['Xx']), /Pick 1/);
  for (const s of [0, 1]) t.act(s, 'discard', [t.hand.players.get(s).hole[0]]);
  assert.equal(t.hand.phase, 'discard');
  t.act(2, 'discard', [t.hand.players.get(2).hole[2]]);
  assert.equal(t.hand.phase, 'betting');
  assert.equal(t.hand.board.length, 3);
  for (const p of t.hand.players.values()) assert.equal(p.hole.length, 2);
  checkDown(t);
  assert.equal(t.chipCount(), 300);
});

test('Crazy Pineapple discards after the flop betting; Irish keeps 4 until then and drops 2', () => {
  const t = table([100, 100], { variant: 'crazypineapple' });
  t.startHand();
  t.act(0, 'call');
  t.act(1, 'check');
  assert.equal(t.hand.phase, 'betting');
  assert.equal(t.hand.board.length, 3);
  t.act(1, 'check');
  t.act(0, 'check');
  assert.equal(t.hand.phase, 'discard');
  checkDown(t);

  const i = table([100, 100], { variant: 'irish' });
  i.startHand();
  assert.equal(i.hand.players.get(0).hole.length, 4);
  i.act(0, 'call');
  i.act(1, 'check');
  i.act(1, 'check');
  i.act(0, 'check');
  assert.equal(i.legalActions(0).discard, 2);
  checkDown(i);
  for (const p of i.hand.players.values()) assert.equal(p.hole.length, 2);
});

test('all-in preflop in Crazy Pineapple still stops for the discard, then runs out', () => {
  const t = table([50, 50], { variant: 'crazypineapple' });
  t.startHand();
  t.act(0, 'allin');
  t.act(1, 'call');
  assert.equal(t.hand.phase, 'discard');
  assert.equal(t.hand.board.length, 3);
  checkDown(t);
  assert.equal(t.hand.board.length, 5);
  assert.equal(t.chipCount(), 100);
});

test('sitting out (or leaving) during a discard round folds you and the round finishes', () => {
  const t = table([100, 100, 100], { variant: 'pineapple' });
  t.startHand();
  t.act(0, 'call');
  t.act(1, 'call');
  t.act(2, 'check');
  t.act(0, 'discard', [t.hand.players.get(0).hole[0]]);
  t.act(1, 'discard', [t.hand.players.get(1).hole[0]]);
  t.setSittingOut(2, true);
  assert.ok(t.hand.players.get(2).folded);
  assert.equal(t.hand.phase, 'betting');
  assert.equal(t.hand.board.length, 3);
});

test('Lazy Pineapple and Super Hold\'em use 2 or any of 3 hole cards', () => {
  const board = ['2s', '7s', '9s', 'Kd', 'Qc'];
  const hole = ['As', 'Ks', 'Qs'];
  // 3 spades in hand + 3 on board: Lazy can use only 2 -> A-K-9-7-2 flush either way
  assert.equal(bestHigh(hole, board, { use: [0, 2] }).name, 'Flush, Ace high');
  // Super can use 3: A K Q + 9 7 spades -> still flush, A high. Check a straight that needs 3.
  const b2 = ['Ts', '9d', '2c', '3h', '4d'];
  const h2 = ['Jc', 'Qd', 'Kh'];
  assert.equal(bestHigh(h2, b2, { use: [0, 2] }).name.startsWith('Straight'), false);
  assert.equal(bestHigh(h2, b2, { use: [0, 3] }).name, 'Straight, King high');
});

test('Royal Hold\'em deals from tens to aces and falls back to NLH above 6 players', () => {
  const t = table([100, 100, 100], { variant: 'royal' });
  t.startHand();
  for (const p of t.hand.players.values()) for (const c of p.hole) assert.ok('TJQKA'.includes(c[0]));
  const big = table([100, 100, 100, 100, 100, 100, 100], { variant: 'royal' });
  big.startHand();
  assert.equal(big.hand.variantId, 'nlh');
  assert.match(big.hand.note, /can't deal 7/);
});

test('Courchevel shows one flop card before betting', () => {
  const t = table([100, 100], { variant: 'courchevel' });
  t.startHand();
  assert.equal(t.hand.board.length, 1);
  assert.equal(t.hand.players.get(0).hole.length, 5);
  t.act(0, 'call');
  t.act(1, 'check');
  assert.equal(t.hand.board.length, 3);
  checkDown(t);
  assert.equal(t.hand.board.length, 5);
});

test('double board: half the pot to each board\'s winner', () => {
  const t = table([100, 100], { variant: 'doubleboard' });
  t.rig = { holes: { 0: ['As', 'Ad'], 1: ['Kc', 'Kd'] }, boards: [['2c', '7d', '9h', 'Js', '3s'], ['Kh', '7c', '9d', '4s', '5h']] };
  t.startHand();
  assert.equal(t.hand.boards.length, 2);
  t.act(0, 'raise', 10);
  t.act(1, 'call');
  checkDown(t);
  assert.deepEqual(t.hand.boards[0], ['2c', '7d', '9h', 'Js', '3s']);
  assert.deepEqual(t.hand.boards[1], ['Kh', '7c', '9d', '4s', '5h']);
  const w = t.hand.results.pots[0].winners;
  assert.deepEqual(w.map((x) => [x.board, x.seat, x.amount]), [[0, 0, 10], [1, 1, 10]]);
  assert.equal(t.seats[0].stack, 100);
});

test('run it twice: all-in on the flop deals two turns and rivers', () => {
  const t = table([100, 100], { runItTwice: true });
  t.rig = { holes: { 0: ['As', 'Ad'], 1: ['Kc', 'Kd'] }, boards: [['2c', '7d', '9h', 'Js', '3s'], ['2c', '7d', '9h', 'Kh', '4s']] };
  t.startHand();
  t.act(0, 'call');
  t.act(1, 'check');
  t.act(1, 'allin');
  t.act(0, 'call');
  const h = t.hand;
  assert.equal(h.phase, 'runVote');
  t.voteRunTwice(0, true);
  assert.ok(!h.ended);
  t.voteRunTwice(1, true);
  assert.ok(h.ended && h.results.runItTwice);
  assert.deepEqual(h.boards[0], ['2c', '7d', '9h', 'Js', '3s']);
  assert.deepEqual(h.boards[1], ['2c', '7d', '9h', 'Kh', '4s']);
  // Aces win board 1, kings (set) win board 2: 100 each
  assert.deepEqual(t.seats.slice(0, 2).map((s) => s.stack), [100, 100]);
  assert.equal(t.chipCount(), 200);
});

test('bomb pot: everyone antes, no preflop betting, straight to the flop', () => {
  const t = table([100, 100, 100], { bombPotBB: 5 });
  t.startHand({ bomb: true });
  const h = t.hand;
  assert.equal(h.street, 'flop');
  assert.equal(h.board.length, 3);
  assert.equal(t.potTotal(), 30);
  assert.equal(h.toAct, 1, 'first left of the button acts first on the flop');
  checkDown(t);
  assert.equal(t.chipCount(), 300);
  const d = table([100, 100, 100], { bombPotBB: 2, bombPotDoubleBoard: true });
  d.startHand({ bomb: true });
  assert.equal(d.hand.boards.length, 2);
});

test('straddle: UTG posts 2x, action starts left of them, straddler gets the option', () => {
  const t = table([100, 100, 100, 100], { straddle: true });
  t.seats[3].straddleNext = true;
  t.startHand(); // btn0 sb1 bb2 utg3 straddles 4
  const h = t.hand;
  assert.equal(h.straddle, 3);
  assert.equal(h.currentBet, 4);
  assert.equal(h.toAct, 0);
  assert.equal(t.legalActions(0).minRaiseTo, 8);
  t.act(0, 'call');
  t.act(1, 'call');
  t.act(2, 'call');
  assert.equal(h.toAct, 3, 'straddle option');
  assert.ok(t.legalActions(3).canCheck);
});

test('7-2 bounty: winning with seven-deuce collects from each dealt player', () => {
  const t = table([100, 100, 100], { sevenDeuce: 5 });
  t.rig = { holes: { 0: ['7c', '2d'], 1: ['Kc', 'Kd'], 2: ['Qs', 'Jh'] } };
  t.startHand();
  t.act(0, 'raise', 10);
  t.act(1, 'fold');
  t.act(2, 'fold');
  assert.deepEqual(t.hand.results.bounty, { seat: 0, amount: 10 });
  assert.equal(t.seats[0].stack, 100 + 3 + 10);
  assert.ok(t.hand.results.shown[0], '7-2 is shown to the table');
  assert.equal(t.chipCount(), 300);
});

test('sitting out mid-hand folds your cards', () => {
  const t = table([100, 100, 100]);
  t.startHand();
  t.setSittingOut(1, true);
  assert.ok(t.hand.players.get(1).folded);
});

test('pot-size presets count the call first', () => {
  const t = table([1000, 1000]);
  t.startHand();
  t.act(0, 'call');
  t.act(1, 'check'); // pot 4 on the flop
  t.act(1, 'raise', 2); // bet 2 into 4, pot 6
  const sizes = Object.fromEntries(t.legalActions(0).sizes.map((s) => [s.label, s.to]));
  // call 2 -> pot 8. Pot raise = 2 + 8 = 10; half = 2 + 4 = 6.
  assert.equal(sizes.Pot, 10);
  assert.equal(sizes['½'], 6);
});

test("pot presets follow X% × (2 × bet + pot) + bet, Seth's example: pot 100, bet 50", () => {
  const t = table([10000, 10000], { smallBlind: 25, bigBlind: 50 });
  t.startHand();
  t.act(t.hand.toAct, 'call');
  t.act(t.hand.toAct, 'check'); // 100 in the pot on the flop
  const bettor = t.hand.toAct;
  const opener = Object.fromEntries(t.legalActions(bettor).sizes.map((s) => [s.label, s.to]));
  assert.equal(opener.Pot, 100); // opening bet: pot-size bet is the pot
  assert.equal(opener['½'], 50);
  t.act(bettor, 'raise', 50);
  const sizes = Object.fromEntries(t.legalActions(t.hand.toAct).sizes.map((s) => [s.label, s.to]));
  assert.equal(sizes.Pot, 250); // 3 × 50 + 100
  assert.equal(sizes['½'], 150); // 0.5 × (2 × 50 + 100) + 50
  assert.equal(sizes['¾'], 200);
  assert.equal(sizes['⅓'], 117);
});

test('pot presets preflop: blinds, antes and facing a raise from the big blind', () => {
  let t = table([1000, 1000, 1000]);
  t.startHand();
  let s = Object.fromEntries(t.legalActions(t.hand.toAct).sizes.map((x) => [x.label, x.to]));
  assert.equal(s.Pot, 7); // 3 × 2 + 1
  t.act(t.hand.toAct, 'raise', 6);
  t.act(t.hand.toAct, 'fold'); // small blind folds, 1 stays in
  s = Object.fromEntries(t.legalActions(t.hand.toAct).sizes.map((x) => [x.label, x.to]));
  assert.equal(s.Pot, 19); // BB calls 4 -> pot 13, raise to 6 + 13
  t = table([1000, 1000, 1000], { ante: 1 });
  t.startHand();
  s = Object.fromEntries(t.legalActions(t.hand.toAct).sizes.map((x) => [x.label, x.to]));
  assert.equal(s.Pot, 10); // 3 × 2 + 1 + 3 antes
});

test('Red River: red rivers keep coming until a black card, and they all play', () => {
  const t = table([1000, 1000], { variant: 'redriver' });
  t.startHand();
  // Rivers 9h, 8d (red) then 2c (black): a straight using the extra rivers.
  t.rig = null;
  t.applyRig({ holes: { 0: ['Ts', 'Jc'], 1: ['Ac', 'Ad'] }, board: ['Qs', '3d', '4c', 'Kh', '9h', '8d', '2c'] });
  checkDown(t);
  assert.deepEqual(t.hand.boards[0], ['Qs', '3d', '4c', 'Kh', '9h', '8d', '2c']);
  assert.ok(t.hand.results.pots[0].winners.some((w) => w.seat === 0), 'the straight wins');
  const t2 = table([1000, 1000], { variant: 'redriver' });
  t2.startHand();
  t2.applyRig({ holes: {}, board: ['Qs', '3d', '4c', 'Kh', '9s'] });
  checkDown(t2);
  assert.equal(t2.hand.boards[0].length, 5, 'black river: normal board');
});

test('Pirate Poker: everyone shows one card before acting preflop, others see it', async () => {
  const t = table([1000, 1000, 1000], { variant: 'pirate' });
  t.startHand();
  const first = t.hand.toAct;
  const l = t.legalActions(first);
  assert.ok(l.mustExpose);
  assert.throws(() => t.act(first, 'call'), /Show one card/);
  const card = t.hand.players.get(first).hole[1];
  t.act(first, 'expose', card);
  assert.equal(t.hand.toAct, first, 'still their turn after showing');
  assert.equal(t.hand.players.get(first).exposed, 1);
  assert.ok(!t.legalActions(first).mustExpose);
  t.act(first, 'call');
  // folding without showing is allowed
  t.act(t.hand.toAct, 'fold');
  // BB times out: shows a card and checks
  const bb = t.hand.toAct;
  t.autoAct(bb);
  assert.equal(t.hand.players.get(bb).exposed, 0);
  assert.equal(t.hand.street, 'flop');
  assert.ok(!t.legalActions(t.hand.toAct).mustExpose, 'no showing after the flop');
  const { Room } = await import('../server/room.js');
  assert.ok(Room);
});

test("Naked Hold'em: burn cards are recorded", () => {
  const t = table([1000, 1000], { variant: 'naked' });
  t.startHand();
  checkDown(t);
  assert.equal(t.hand.burns.length, 3);
});

test('Rivers: three flops, two turns, one river; play one flop + one turn + the river', () => {
  const t = table([1000, 1000], { variant: 'rivers' });
  t.startHand();
  // flops: [2c 7d 9h] [Ks Qs 3d] [4c 4d 8s]; turns: Js 5h; river: Ts
  // Seat 0 (As 2h): flop 2 (Ks Qs) + Js + Ts + As = royal flush. Seat 1 (4h 4s): flop 3 = quads.
  t.applyRig({ holes: { 0: ['As', '2h'], 1: ['4h', '4s'] }, board: ['2c', '7d', '9h', 'Ks', 'Qs', '3d', '4c', '4d', '8s', 'Js', '5h', 'Ts'] });
  t.act(t.hand.toAct, 'call');
  t.act(t.hand.toAct, 'check');
  assert.equal(t.hand.board.length, 9, 'three flops at once');
  t.act(t.hand.toAct, 'check');
  t.act(t.hand.toAct, 'check');
  assert.equal(t.hand.board.length, 11, 'two turns');
  checkDown(t);
  assert.equal(t.hand.board.length, 12);
  assert.deepEqual(t.hand.results.pots[0].winners.map((w) => w.seat), [0], 'royal flush from flop 2 + first turn + river beats quads from flop 3');
  assert.match(t.hand.results.shown[0].hi, /Royal|Straight Flush/i);
  assert.match(t.hand.results.shown[1].hi, /Four/i);
});

test('Tic Tac Toe: rows come out 3 at a time; hands are 2 hole cards plus a line', () => {
  const t = table([1000, 1000], { variant: 'tictactoe' });
  t.startHand();
  // deal order: top row, bottom row, middle row
  // grid:  Ah Kd 2c / 7s Qs 3d / 8c Js 4h ; seat 0 holds Ts 9s: column 2 (Kd Qs Js) + T9 = straight K-high
  t.applyRig({ holes: { 0: ['Ts', '9s'], 1: ['Ac', 'Ad'] }, board: ['Ah', 'Kd', '2c', '8c', 'Js', '4h', '7s', 'Qs', '3d'] });
  t.act(t.hand.toAct, 'call');
  t.act(t.hand.toAct, 'check');
  assert.equal(t.hand.board.length, 3);
  t.act(t.hand.toAct, 'check');
  t.act(t.hand.toAct, 'check');
  assert.equal(t.hand.board.length, 6);
  checkDown(t);
  assert.equal(t.hand.board.length, 9);
  const w = t.hand.results.pots[0].winners;
  assert.deepEqual(w.map((x) => x.seat), [0], 'the straight down the middle column beats trip aces');
});

test('Watermelon: 4 cards, discard 1 after the flop and 1 after the turn', () => {
  const t = table([1000, 1000, 1000], { variant: 'watermelon' });
  t.startHand();
  for (const p of t.hand.players.values()) assert.equal(p.hole.length, 4);
  while (t.hand.street === 'preflop') t.act(t.hand.toAct, t.legalActions(t.hand.toAct).canCheck ? 'check' : 'call');
  while (t.hand.phase !== 'discard') t.act(t.hand.toAct, 'check');
  assert.equal(t.hand.street, 'flop');
  assert.equal(t.legalActions(0).discard, 1);
  for (const s of [...t.hand.pendingDiscard]) t.act(s, 'discard', [t.hand.players.get(s).hole[0]]);
  assert.equal(t.hand.street, 'turn');
  for (const p of t.hand.players.values()) assert.equal(p.hole.length, 3);
  while (t.hand.phase !== 'discard') t.act(t.hand.toAct, 'check');
  assert.equal(t.hand.street, 'turn');
  for (const s of [...t.hand.pendingDiscard]) t.act(s, 'discard', [t.hand.players.get(s).hole[0]]);
  assert.equal(t.hand.street, 'river');
  for (const p of t.hand.players.values()) assert.equal(p.hole.length, 2);
  checkDown(t);
  assert.ok(t.hand.results.showdown);
});

test('Watermelon: all in preflop still runs both discards', () => {
  const t = table([50, 50], { variant: 'watermelon', runItTwice: true });
  t.startHand();
  t.act(t.hand.toAct, 'allin');
  t.act(t.hand.toAct, 'call');
  assert.equal(t.hand.phase, 'discard');
  checkDown(t);
  for (const p of t.hand.players.values()) assert.equal(p.hole.length, 2);
  assert.equal(t.chipCount(), 100);
});

test('fuzz: every variant with run it twice, bomb pots, straddles and bounties keeps chips constant', () => {
  let rng = 99;
  const rand = (n) => {
    rng = (rng * 1103515245 + 12345) % 2147483648;
    return rng % n;
  };
  for (const variant of Object.keys(VARIANTS).filter((k) => !VARIANTS[k].kind)) {
    const t = new Table({ variant, smallBlind: 1, bigBlind: 2, ante: 1, minBuyIn: 1, maxBuyIn: 1000, runItTwice: true, straddle: true, sevenDeuce: 3, bombPotDoubleBoard: rand(2) === 1 });
    for (let i = 0; i < 6; i++) t.sit(i, `p${i}`, `P${i}`, 20 + rand(200));
    for (let hand = 0; hand < 150; hand++) {
      for (let i = 0; i < 6; i++) {
        if (t.seats[i].stack === 0) t.addChips(i, 100);
        t.seats[i].straddleNext = rand(3) === 0;
      }
      const expected = t.chipCount();
      assert.ok(t.startHand({ bomb: rand(8) === 0 }));
      let guard = 0;
      while (!t.hand.ended) {
        assert.ok(guard++ < 500, `${variant}: hand did not end`);
        if (t.hand.phase === 'runVote') {
          t.voteRunTwice([...t.hand.pendingVotes][0], rand(4) !== 0);
          continue;
        }
        if (t.hand.phase === 'discard') {
          const s = [...t.hand.pendingDiscard][0];
          if (rand(10) === 0) t.setSittingOut(s, true);
          else t.act(s, 'discard', t.hand.players.get(s).hole.slice(0, t.hand.curDiscard.count));
          continue;
        }
        const s = t.hand.toAct;
        const l = t.legalActions(s);
        assert.ok(l, `${variant}: no legal actions for seat ${s}`);
        if (l.mustExpose) {
          t.act(s, 'expose', l.hole[rand(2)]);
          continue;
        }
        const r = rand(10);
        if (r < 2 && !l.canCheck) t.act(s, 'fold');
        else if (r < 6 || !l.canRaise) t.act(s, l.canCheck ? 'check' : 'call');
        else t.act(s, 'raise', l.sizes[rand(l.sizes.length)].to);
      }
      assert.equal(t.chipCount(), expected, `${variant}: chips not conserved`);
      for (let i = 0; i < 6; i++) t.seats[i].sittingOut = false;
    }
  }
});
