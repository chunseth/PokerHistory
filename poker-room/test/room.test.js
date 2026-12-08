import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../server/room.js';

function room(actionSeconds = 10) {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const r = new Room({ id: 'x', name: 't', actionSeconds, config: { minBuyIn: 1, maxBuyIn: 1000 } });
  for (const id of ['a', 'b', 'c']) r.connect(id, id.toUpperCase(), `s-${id}`);
  return r;
}

test('time running out: checks when free, folds and sits out when facing a bet', () => {
  const r = room();
  r.sit('a', 0, 100);
  r.sit('b', 1, 100);
  r.start('a');
  const h = r.table.hand;
  assert.equal(h.toAct, 0); // heads-up: button/SB first
  mock.timers.tick(10_000);
  assert.ok(h.ended, 'SB facing the big blind folds on timeout');
  assert.equal(r.table.seats[0].sittingOut, true);
  mock.timers.reset();
});

test('busted player sits out, and adding chips deals them back in', () => {
  const r = room();
  r.sit('a', 0, 100);
  r.sit('b', 1, 100);
  r.start('a');
  // a shoves, b calls
  r.act('a', 'allin');
  r.act('b', 'call');
  const h = r.table.hand;
  assert.ok(h.ended);
  const loser = r.table.seats.findIndex((s) => s && s.stack === 0);
  if (loser === -1) return mock.timers.reset(); // chopped
  assert.equal(r.table.seats[loser].sittingOut, true);
  mock.timers.tick(8000);
  assert.ok(r.table.hand.number === h.number, 'no new hand with one player');
  r.addChips(loser === 0 ? 'a' : 'b', 100);
  assert.equal(r.table.seats[loser].sittingOut, false);
  assert.ok(r.table.hand.number === h.number + 1 || r.timers.nextHand, 'next hand starts');
  mock.timers.reset();
});

test('player sitting down mid-hand is dealt in next hand, not this one', () => {
  const r = room();
  r.sit('a', 0, 100);
  r.sit('b', 1, 100);
  r.start('a');
  r.sit('c', 2, 100);
  assert.equal(r.table.hand.players.has(2), false);
  const view = r.viewFor('c');
  assert.equal(view.legal, null);
  r.act('a', 'fold');
  mock.timers.tick(5000);
  assert.equal(r.table.hand.players.has(2), true);
  mock.timers.reset();
});

test('acting out of turn is rejected', () => {
  const r = room();
  r.sit('a', 0, 100);
  r.sit('b', 1, 100);
  r.start('a');
  assert.throws(() => r.act('b', 'check'), /not your turn/);
  assert.throws(() => r.act('c', 'fold'), /not seated/);
  mock.timers.reset();
});

test('host disconnect hands host to a connected seated player after a minute', () => {
  const r = room();
  r.sit('b', 1, 100);
  r.disconnect('a', 's-a');
  mock.timers.tick(60_000);
  assert.equal(r.hostId, 'b');
  mock.timers.reset();
});

test('viewFor never includes other players\' live hole cards', () => {
  const r = room();
  r.sit('a', 0, 100);
  r.sit('b', 1, 100);
  r.start('a');
  const v = r.viewFor('a');
  assert.ok(v.seats[0].cards.every(Boolean));
  assert.ok(v.seats[1].cards.every((c) => c === null));
  const spec = r.viewFor('c');
  assert.ok(spec.seats[0].cards.every((c) => c === null));
  mock.timers.reset();
});
