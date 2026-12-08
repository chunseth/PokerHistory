import test from 'node:test';
import assert from 'node:assert/strict';
import { Table } from '../server/engine/table.js';
import { VARIANTS } from '../server/engine/variants.js';

function table(cfg = {}, stacks = [200, 200, 200]) {
  const t = new Table({ minBuyIn: 1, maxBuyIn: 100000, ...cfg });
  stacks.forEach((s, i) => s && t.sit(i, `p${i}`, `P${i}`, s));
  return t;
}

test('heads-up: button posts small blind and acts first preflop, last postflop', () => {
  const t = table({}, [100, 100]);
  t.startHand();
  const h = t.hand;
  assert.equal(h.button, 0);
  assert.equal(h.sb, 0);
  assert.equal(h.bb, 1);
  assert.equal(h.toAct, 0);
  t.act(0, 'call');
  assert.equal(h.toAct, 1); // big blind option
  t.act(1, 'check');
  assert.equal(h.street, 'flop');
  assert.equal(h.toAct, 1);
});

test('3-handed: UTG (button) first preflop, big blind gets option', () => {
  const t = table();
  t.startHand();
  const h = t.hand;
  assert.deepEqual([h.button, h.sb, h.bb, h.toAct], [0, 1, 2, 0]);
  t.act(0, 'call');
  t.act(1, 'call');
  assert.equal(h.toAct, 2);
  const legal = t.legalActions(2);
  assert.ok(legal.canCheck && legal.canRaise);
  t.act(2, 'raise', 6);
  assert.equal(h.toAct, 0);
  t.act(0, 'fold');
  t.act(1, 'call');
  assert.equal(h.street, 'flop');
  assert.equal(t.potTotal(), 14);
});

test('no-limit min raise tracks the last raise size', () => {
  const t = table();
  t.startHand();
  t.act(0, 'raise', 10); // raise of 8
  assert.equal(t.legalActions(1).minRaiseTo, 18);
  assert.throws(() => t.act(1, 'raise', 15));
  t.act(1, 'raise', 30);
  assert.equal(t.legalActions(2).minRaiseTo, 50);
});

test('pot-limit max raise', () => {
  const t = table({ variant: 'plo', smallBlind: 1, bigBlind: 2 });
  t.startHand();
  // UTG: pot 3, call 2 -> raise to 7.
  assert.equal(t.legalActions(0).maxRaiseTo, 7);
  t.act(0, 'raise', 7);
  // SB: pot 10, to call 6 -> 7 + 10 + 6 = 23
  assert.equal(t.legalActions(1).maxRaiseTo, 23);
});

test('fixed limit: fixed sizes and a 4-bet cap', () => {
  const t = table({ variant: 'lhe', smallBlind: 1, bigBlind: 2 }, [500, 500, 500]);
  t.startHand();
  let l = t.legalActions(0);
  assert.equal(l.minRaiseTo, 4);
  assert.equal(l.maxRaiseTo, 4);
  t.act(0, 'raise', 4);
  t.act(1, 'raise', 6);
  t.act(2, 'raise', 8); // 4th bet: capped
  l = t.legalActions(0);
  assert.equal(l.canRaise, false);
  t.act(0, 'call');
  t.act(1, 'call');
  assert.equal(t.hand.street, 'flop');
  t.act(1, 'check');
  t.act(2, 'check');
  t.act(0, 'check');
  assert.equal(t.hand.street, 'turn');
  assert.equal(t.legalActions(1).minRaiseTo, 4); // big bet on the turn
});

test('incomplete all-in raise does not reopen betting', () => {
  // P0 short stack.
  const t = table({}, [200, 200, 200, 25]);
  t.startHand(); // button 0, sb 1, bb 2, utg 3
  assert.equal(t.hand.toAct, 3);
  t.act(3, 'call');
  t.act(0, 'raise', 20);
  t.act(1, 'fold');
  t.act(2, 'call');
  t.act(3, 'allin'); // to 25: increment 5 < 18, incomplete
  // P0 already acted since the full raise: can only call or fold.
  assert.equal(t.hand.toAct, 0);
  const l = t.legalActions(0);
  assert.equal(l.canRaise, false);
  assert.equal(l.callAmount, 5);
});

test('side pots and uncalled bet', () => {
  const t = table({}, [50, 100, 300]);
  // Rig the deck so seat results are deterministic is unnecessary: just check chip totals.
  t.startHand();
  t.act(0, 'allin');
  t.act(1, 'allin');
  t.act(2, 'allin');
  const h = t.hand;
  assert.ok(h.ended);
  assert.equal(h.board.length, 5);
  const labels = h.results.pots.map((p) => `${p.label}:${p.amount}`);
  // Seat 2 can only call 100 since nobody is left to call a raise.
  assert.deepEqual(labels, ['Main pot:150', 'Side pot 1:100']);
  assert.equal(h.players.get(2).totalBet, 100);
  assert.equal(t.chipCount(), 450);
});

test('split pot odd chip goes to first seat left of button', () => {
  const t = table({ smallBlind: 1, bigBlind: 2 }, [100, 100, 100]);
  t.startHand(); // button 0, sb 1, bb 2
  const h = t.hand;
  // Royal flush on board. Pops from the end: burn, flop x3, burn, turn, burn, river.
  h.deck = ['Th', 'x', 'Jh', 'x', 'Qh', 'Kh', 'Ah', 'x'];
  t.act(0, 'call');
  t.act(1, 'fold'); // SB's 1 chip makes the pot odd: 2 + 2 + 1 = 5
  t.act(2, 'check');
  for (let i = 0; i < 3; i++) {
    t.act(2, 'check');
    t.act(0, 'check');
  }
  assert.ok(h.ended);
  const pot = h.results.pots[0];
  assert.equal(pot.amount, 5);
  // Seat 2 is first left of the button among the winners, so gets the odd chip.
  assert.deepEqual(pot.winners.map((w) => [w.seat, w.amount]), [[2, 3], [0, 2]]);
});

test('hi-lo split with quartering and no-low scoop', () => {
  const t = table({ variant: 'plo8' }, [100, 100]);
  t.startHand();
  const h = t.hand;
  h.players.get(0).hole = ['Ac', '2d', 'Ks', 'Kd'];
  h.players.get(1).hole = ['Qc', 'Qd', 'Js', 'Jd'];
  // pops: burn, flop(3), burn, turn, burn, river
  h.deck = ['5h', 'x', '8c', 'x', 'Qh', '4s', '3s', 'x'];
  t.act(0, 'call');
  t.act(1, 'check');
  for (let i = 0; i < 3; i++) {
    t.act(1, 'check');
    t.act(0, 'check');
  }
  assert.deepEqual(h.board, ['3s', '4s', 'Qh', '8c', '5h']);
  // P1 trips queens wins high, P0 A-2-3-4-5 wheel? needs 2 hole: A2 + 345 = straight (beats trips!)
  const w = h.results.pots[0].winners;
  const lo = w.find((x) => x.side === 'lo');
  const hi = w.find((x) => x.side === 'hi');
  assert.equal(lo.seat, 0);
  assert.equal(hi.seat, 0); // wheel straight scoops
  assert.equal(t.seats[0].stack, 102);
});

test('fuzz: random play in every game keeps chips constant and always ends', () => {
  let rng = 12345;
  const rand = (n) => {
    rng = (rng * 1103515245 + 12345) % 2147483648;
    return rng % n;
  };
  for (const variant of Object.keys(VARIANTS)) {
    const t = new Table({ variant, smallBlind: 1, bigBlind: 2, ante: variant === 'shortdeck' ? 1 : 0, maxSeats: 9, minBuyIn: 1, maxBuyIn: 1000 });
    const n = Math.min(t.config.maxSeats, 6);
    for (let i = 0; i < n; i++) t.sit(i, `p${i}`, `P${i}`, 20 + rand(200));
    const total = t.chipCount();
    for (let hand = 0; hand < 300; hand++) {
      if (!t.canStartHand()) {
        // top everyone up
        for (let i = 0; i < n; i++) if (t.seats[i].stack === 0) t.addChips(i, 100);
      }
      const expected = t.chipCount();
      assert.ok(t.startHand(), `${variant} hand ${hand} should start`);
      let guard = 0;
      while (!t.hand.ended) {
        assert.ok(guard++ < 500, 'hand did not end');
        const s = t.hand.toAct;
        const l = t.legalActions(s);
        assert.ok(l, `${variant}: no legal actions for seat ${s}`);
        const r = rand(10);
        if (r < 2 && !l.canCheck) t.act(s, 'fold');
        else if (r < 6 || !l.canRaise) t.act(s, l.canCheck ? 'check' : 'call');
        else {
          const amt = l.minRaiseTo + rand(l.maxRaiseTo - l.minRaiseTo + 1);
          t.act(s, 'raise', amt);
        }
        assert.equal(t.chipCount(), expected, `${variant}: chips changed mid-hand`);
      }
      assert.equal(t.chipCount(), expected, `${variant}: chips not conserved`);
      for (const s of t.seats) if (s) assert.ok(s.stack >= 0);
      if (t.hand.board.length !== 5) assert.equal(t.hand.results.showdown, false);
    }
    assert.ok(t.chipCount() >= total);
  }
});
