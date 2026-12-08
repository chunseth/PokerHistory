import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeDeck, shuffle } from '../server/engine/cards.js';
import { bestHigh, bestLow, eval5 } from '../server/engine/evaluator.js';

const require = createRequire(import.meta.url);
const { Hand } = require('pokersolver');

test("Hold'em ranking agrees with pokersolver on 4,000 random showdowns", () => {
  for (let i = 0; i < 4000; i++) {
    const d = shuffle(makeDeck());
    const board = d.slice(0, 5);
    const a = d.slice(5, 7);
    const b = d.slice(7, 9);
    const ea = bestHigh(a, board).score;
    const eb = bestHigh(b, board).score;
    const ha = Hand.solve([...a, ...board]);
    const hb = Hand.solve([...b, ...board]);
    const w = Hand.winners([ha, hb]);
    const ours = ea === eb ? 'tie' : ea > eb ? 'a' : 'b';
    const theirs = w.length === 2 ? 'tie' : w[0] === ha ? 'a' : 'b';
    assert.equal(ours, theirs, `${a} vs ${b} on ${board}: ${ha.descr} / ${hb.descr}`);
  }
});

test('Omaha must use exactly two hole cards', () => {
  // Four spades in hand, one on board: no flush in Omaha.
  const hole = ['As', 'Ks', 'Qs', 'Js'];
  const board = ['2s', '7d', '8c', '9h', '3d'];
  assert.notEqual(bestHigh(hole, board, { family: 'omaha' }).name.startsWith('Flush'), true);
  assert.equal(bestHigh(hole, board, { family: 'holdem' }).name, 'Flush, Ace high');
  // Board quads do not play in Omaha the way they do in Hold'em.
  const h2 = bestHigh(['2c', '3d', '4h', '5s'], ['Ks', 'Kd', 'Kh', 'Kc', 'Qs'], { family: 'omaha' });
  assert.equal(h2.name, 'Three Kings');
});

test('8-or-better low', () => {
  assert.equal(bestLow(['Ac', '2d', 'Kh', 'Ks'], ['3c', '4d', '5h', 'Qc', 'Jd'], { family: 'omaha' }).name, '5-4-3-2-A low');
  assert.equal(bestLow(['Ac', '9d', 'Kh', 'Ks'], ['3c', '4d', '5h', 'Qc', 'Jd'], { family: 'omaha' }), null);
  assert.equal(bestLow(['Ac', '2d'], ['9c', 'Td', 'Jh', 'Qc', 'Kd'], { family: 'omaha' }), null);
  // 6-4 low beats 7-2 low.
  const a = bestLow(['6c', '4d', 'Kh', 'Ks'], ['Ac', '2d', '3h', 'Qc', '8d'], { family: 'omaha' });
  const b = bestLow(['7c', '2s', 'Kh', 'Ks'], ['Ac', '2d', '3h', 'Qc', '8d'], { family: 'omaha' });
  assert.ok(a.score < b.score, `${a.name} should beat ${b.name}`);
});

test('Short deck: flush beats full house, A-6-7-8-9 is a straight', () => {
  const flush = eval5(['As', 'Js', '9s', '7s', '6s'], { shortDeck: true });
  const boat = eval5(['Ac', 'Ad', 'Ah', 'Kc', 'Kd'], { shortDeck: true });
  assert.ok(flush.score > boat.score);
  const wheel = bestHigh(['Ac', '6d'], ['7h', '8s', '9c', 'Kd', 'Qh'], { shortDeck: true });
  assert.equal(wheel.name, 'Straight, Nine high');
});
