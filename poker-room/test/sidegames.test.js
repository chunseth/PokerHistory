import test from 'node:test';
import assert from 'node:assert/strict';
import { Table } from '../server/engine/table.js';
import { bjTotal, gutsEval } from '../server/engine/sidegames.js';

function table(stacks, cfg = {}) {
  const t = new Table({ minBuyIn: 1, maxBuyIn: 100000, smallBlind: 1, bigBlind: 2, ...cfg });
  stacks.forEach((s, i) => s != null && t.sit(i, `p${i}`, `P${i}`, s));
  return t;
}

test('Sheets: antes, in-between wins, outside loses, post pays double', () => {
  const t = table([100, 100, 100], { variant: 'sheets', ante: 10 });
  // Queue: first player 4h Jc then 8s (between), second 3d Kc then As (outside), third 5c Tc then Th (post)
  t.rig = { queue: ['4h', 'Jc', '3d', 'Kc', '5c', 'Tc', '8s', 'As', 'Th'] };
  t.startHand();
  const h = t.hand;
  assert.equal(h.side.pot, 30);
  assert.equal(t.chipCount(), 300);
  const a = h.toAct;
  assert.deepEqual(h.players.get(a).hole, ['4h', 'Jc']);
  const l = t.legalActions(a);
  assert.equal(l.maxBet, 30);
  assert.equal(l.minBet, 10);
  t.rig = null;
  // Third card comes from the queue after the next player's two cards are drawn? No: drawn right after the bet.
  h.rigQueue = ['8s', '3d', 'Kc', 'As', '5c', 'Tc', 'Th'];
  t.act(a, 'bet', 20); // 8 between 4 and J: wins 20
  assert.equal(t.seats[a].stack, 110);
  assert.equal(h.side.pot, 10);
  assert.equal(h.side.last.outcome, 'win');
  const b = h.toAct;
  t.act(b, 'bet', 10); // A outside 3-K: pays 10
  assert.equal(t.seats[b].stack, 80);
  assert.equal(h.side.pot, 20);
  const c = h.toAct;
  t.act(c, 'bet', 10); // T hits the post: pays 20
  assert.equal(t.seats[c].stack, 70);
  assert.equal(h.side.pot, 40);
  assert.equal(t.chipCount(), 300);
});

test('Sheets: no gap passes automatically and the game ends with the pot split back', () => {
  const t = table([100, 100], { variant: 'sheets', ante: 5 });
  t.startHand();
  let guard = 0;
  while (!t.hand.ended && guard++ < 50) t.act(t.hand.toAct, 'pass');
  assert.ok(t.hand.ended);
  assert.equal(t.seats[0].stack + t.seats[1].stack, 200);
  assert.equal(t.seats[0].stack, 100);
});

test('Blackjack totals', () => {
  assert.equal(bjTotal(['As', 'Kd']).total, 21);
  assert.equal(bjTotal(['As', 'Ad', '9c']).total, 21);
  assert.equal(bjTotal(['Ts', '9d', '5c']).total, 24);
  assert.deepEqual(bjTotal(['As', '6d']), { total: 17, soft: true });
});

test('Blackjack: button banks, bets are capped, wins and losses move between player and dealer', () => {
  const t = table([100, 100, 100], { variant: 'blackjack' });
  t.button = 2; // next hand's button moves to seat 0
  // Deal order: p1, p2, dealer, p1, p2, dealer. Banker is seat 0.
  t.rig = { queue: ['Ts', '9s', '7d', 'Qh', '7c', '9h', /* dealer draws */ '8c'] };
  t.startHand();
  const h = t.hand;
  assert.equal(h.side.banker, 0);
  assert.equal(h.side.cap, 25); // 100 / (2 × 2 players)
  assert.equal(t.legalActions(1).maxBet, 25);
  t.act(1, 'bet', 20);
  t.act(2, 'bet', 10);
  assert.equal(h.side.phase, 'play');
  assert.deepEqual(h.players.get(1).hole, ['Ts', 'Qh']);
  assert.deepEqual(h.side.dealer, ['7d', '9h']);
  t.act(1, 'stand'); // 20
  t.act(2, 'stand'); // 16
  // Dealer 16 draws 8c: 24, bust. Both win.
  assert.ok(h.ended);
  assert.equal(t.seats[1].stack, 120);
  assert.equal(t.seats[2].stack, 110);
  assert.equal(t.seats[0].stack, 70);
});

test('Blackjack: double, bust and blackjack 3:2', () => {
  const t = table([200, 100, 100], { variant: 'blackjack' });
  t.button = 2;
  // p1: As Kd (blackjack). p2: 5c 6c, doubles, gets Tc = 21. dealer: 9h 8h = 17 stands.
  t.rig = { queue: ['As', '5c', '9h', 'Kd', '6c', '8h', 'Tc'] };
  t.startHand();
  t.act(1, 'bet', 10);
  t.act(2, 'bet', 20);
  assert.equal(t.hand.toAct, 2, 'blackjack needs no decision');
  assert.ok(t.legalActions(2).canDouble);
  t.act(2, 'double');
  assert.ok(t.hand.ended);
  assert.equal(t.seats[1].stack, 115); // 3:2 on 10
  assert.equal(t.seats[2].stack, 140); // won 40 doubled
  assert.equal(t.seats[0].stack, 145);
});

test('Side games: random play conserves chips over many rounds', () => {
  let seed = 7;
  const rand = (n) => {
    seed = (seed * 16807) % 2147483647;
    return seed % n;
  };
  for (const variant of ['sheets', 'blackjack', 'guts']) {
    const t = table([150, 80, 300, 40], { variant, ante: variant === 'sheets' ? 3 : 0 });
    const total = t.chipCount();
    for (let n = 0; n < 200; n++) {
      if (!t.canStartHand()) for (let i = 0; i < 4; i++) if (t.seats[i].stack === 0) t.addChips(i, 100);
      const before = t.chipCount();
      assert.ok(t.startHand());
      let guard = 0;
      while (!t.hand.ended) {
        assert.ok(guard++ < 200, 'game did not end');
        const s = t.hand.toAct;
        const l = t.legalActions(s);
        assert.ok(l, `${variant}: no legal actions`);
        if (rand(8) === 0) t.stand !== undefined && t.setSittingOut(s, false);
        if (l.guts) t.act(s, rand(2) ? 'in' : 'out');
        else if (l.sheets) t.act(s, rand(3) ? 'bet' : 'pass', l.sizes[rand(l.sizes.length)].to);
        else if (l.phase === 'bet') t.act(s, rand(4) ? 'bet' : 'pass', l.sizes[rand(3)].to);
        else t.act(s, ['hit', 'stand', l.canDouble ? 'double' : 'hit'][rand(3)]);
        assert.equal(t.chipCount(), before, `${variant}: chips changed mid-game`);
      }
      assert.equal(t.chipCount(), before);
      for (const s of t.seats) if (s) assert.ok(s.stack >= 0);
    }
    assert.ok(t.chipCount() >= total);
  }
});

test('Guts: hand ranks (trips > straight flush > straight > flush > pair)', () => {
  const r = (c) => gutsEval(c).score;
  assert.ok(r(['2c', '2d', '2h']) > r(['Qs', 'Ks', 'As']));
  assert.ok(r(['Qs', 'Ks', 'As']) > r(['Qd', 'Ks', 'As']));
  assert.ok(r(['Ad', '2s', '3c']) > r(['As', 'Ks', '9s']));
  assert.ok(r(['As', 'Ks', '9s']) > r(['Ac', 'Ad', 'Kh']));
  assert.ok(r(['Ac', 'Ad', 'Kh']) > r(['Kc', 'Kd', 'Ah']));
  assert.ok(r(['Kc', 'Kd', '2h']) > r(['Ac', 'Qd', 'Jh']));
  assert.equal(gutsEval(['Ad', '2s', '3c']).name, 'Straight');
});

test('Guts: the lone player in takes the pot; losers match the pot and it re-deals', () => {
  const t = table([100, 100, 100], { variant: 'guts', ante: 5 });
  t.startHand();
  const h = t.hand;
  assert.equal(h.side.pot, 15);
  const [a, b, c] = h.side.inDeal;
  // a and b in, c out
  h.players.get(a).hole = ['Ac', 'Ad', 'Ah'];
  h.players.get(b).hole = ['2c', '7d', '9h'];
  t.act(a, 'in');
  t.act(b, 'in');
  t.act(c, 'out');
  assert.equal(t.seats[a].stack, 110);
  assert.equal(t.seats[b].stack, 80); // paid 15
  assert.equal(h.side.pot, 15);
  assert.equal(h.side.deal, 2);
  assert.equal(t.chipCount(), 300);
  // deal 2: only b goes in
  t.act(h.toAct, h.toAct === b ? 'in' : 'out');
  t.act(h.toAct, h.toAct === b ? 'in' : 'out');
  t.act(h.toAct, h.toAct === b ? 'in' : 'out');
  assert.ok(h.ended);
  assert.equal(t.seats[b].stack, 95);
  assert.equal(t.chipCount(), 300);
});
