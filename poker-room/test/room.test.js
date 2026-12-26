import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../server/room.js';
import { VARIANTS } from '../server/engine/variants.js';

const ALL = Object.keys(VARIANTS);

function room(actionSeconds = 10) {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const r = new Room({ id: 'x', name: 't', settings: { actionSeconds, timeBank: 0 }, config: { minBuyIn: 1, maxBuyIn: 1000, dealersChoice: false } });
  for (const id of ['a', 'b', 'c']) r.connect(id, id.toUpperCase(), `s-${id}`, ALL);
  // Old-style helper: ask for a seat and have the host approve it.
  r.sit = (id, seat, buyIn) => {
    const res = r.requestSeat(id, { seat, name: id.toUpperCase(), buyIn });
    if (res.pending) r.approveSeat('a', id);
  };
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
  assert.equal(r.table.hand, null, 'after the usual pause the felt is cleared: only one player can play');
  assert.ok(r.viewFor('a').waitingForPlayers);
  assert.throws(() => r.adjustChips('b', loser, 'add', 100), /host/);
  r.adjustChips('a', loser, 'add', 100);
  assert.equal(r.table.seats[loser].sittingOut, false);
  assert.equal(r.table.hand.number, h.number + 1, 'next hand starts');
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

test('seat requests: host approves or declines; host and no-approval rooms sit at once', () => {
  const r = room();
  assert.deepEqual(r.requestSeat('a', { seat: 0, name: 'Host', buyIn: 100 }), { seated: true });
  assert.deepEqual(r.requestSeat('b', { seat: 1, name: 'Bea', buyIn: 100 }), { pending: true });
  assert.equal(r.viewFor('a').requests.length, 1);
  assert.equal(r.viewFor('b').requests.length, 0);
  assert.deepEqual(r.viewFor('b').myRequest, { seat: 1, buyIn: 100 });
  assert.ok(r.viewFor('c').seats[1].requested);
  assert.throws(() => r.approveSeat('b', 'b'), /host/);
  r.denySeat('a', 'b');
  assert.equal(r.table.seats[1], null);
  r.requestSeat('b', { seat: 1, name: 'Bea', buyIn: 100 });
  r.approveSeat('a', 'b');
  assert.equal(r.table.seats[1].name, 'Bea');
  r.updateSettings('a', { seatApproval: false });
  assert.deepEqual(r.requestSeat('c', { seat: 2, name: 'Cy', buyIn: 100 }), { seated: true });
  assert.throws(() => r.requestSeat('c', { seat: 3, name: 'Cy', buyIn: 100 }), /already seated/);
  mock.timers.reset();
});

test('watching needs no name: a viewer is a guest until they ask for a seat', () => {
  const r = room();
  r.connect('z', undefined, 's-z');
  assert.equal(r.viewFor('z').you.name, 'Guest');
  assert.equal(r.viewFor('z').you.seat, -1);
  mock.timers.reset();
});

test("rules pop-up: a new game waits until first-timers close the rules", () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const r = new Room({ id: 'y', name: 't', config: { minBuyIn: 1, maxBuyIn: 1000, dealersChoice: false, variant: 'pineapple' } });
  r.connect('a', 'A', 's-a', ['nlh']);
  r.connect('b', 'B', 's-b', ['nlh', 'pineapple']);
  r.requestSeat('a', { seat: 0, name: 'A', buyIn: 100 });
  r.updateSettings('a', { seatApproval: false });
  r.requestSeat('b', { seat: 1, name: 'B', buyIn: 100 });
  r.start('a');
  assert.equal(r.table.hand, null, 'not dealt yet');
  assert.equal(r.viewFor('a').rulesPrompt, 'pineapple');
  assert.equal(r.viewFor('b').rulesPrompt, null);
  assert.deepEqual(r.viewFor('b').waitingOnRules, ['A']);
  r.markRulesSeen('a', ['pineapple']);
  assert.equal(r.table.hand.variantId, 'pineapple');
  mock.timers.reset();
});

test("dealer's choice: the player on the button picks, default NLH, pick persists across orbits", () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const r = new Room({ id: 'z', name: 't', settings: { seatApproval: false }, config: { minBuyIn: 1, maxBuyIn: 1000 } });
  for (const id of ['a', 'b', 'c']) r.connect(id, id, `s-${id}`, ALL);
  r.requestSeat('a', { seat: 0, name: 'A', buyIn: 100 });
  r.requestSeat('b', { seat: 1, name: 'B', buyIn: 100 });
  r.requestSeat('c', { seat: 2, name: 'C', buyIn: 100 });
  // Hand 1: button 0, sb 1, bb 2 -> seat 0 (the button) chooses.
  assert.equal(r.viewFor('a').nextGame.chooserSeat, 0);
  r.chooseGame('a', 'plo');
  assert.equal(r.viewFor('c').nextGame.variant, 'plo');
  r.start('a');
  assert.equal(r.table.hand.variantId, 'plo');
  assert.equal(r.table.seats[0].choice, 'plo');
  // Seat 1 picks ahead of time for when it's their turn; next chooser is seat 1.
  r.chooseGame('b', 'pineapple');
  r.act('a', 'fold');
  r.act('b', 'fold');
  assert.equal(r.viewFor('a').nextGame.chooserSeat, 1);
  mock.timers.tick(5000);
  assert.equal(r.table.hand.variantId, 'pineapple');
  r.act('b', 'fold'); // utg this time
  r.act('c', 'fold');
  // Seat 2 never picked: NLH.
  mock.timers.tick(5000);
  assert.equal(r.table.hand.variantId, 'nlh');
  r.act('c', 'fold');
  r.act('a', 'fold');
  mock.timers.tick(5000);
  assert.equal(r.table.hand.variantId, 'plo');
  r.chooseGame('a', 'nlh');
  assert.equal(r.table.seats[0].choice, 'nlh');
  mock.timers.reset();
});

test('bomb pots: the button calls one for NLH or Omaha games only, then it resets', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const r = new Room({ id: 'bp', name: 't', settings: { seatApproval: false }, config: { minBuyIn: 1, maxBuyIn: 1000 } });
  for (const id of ['a', 'b', 'c']) r.connect(id, id, `s-${id}`, ALL);
  for (const [i, id] of ['a', 'b', 'c'].entries()) r.requestSeat(id, { seat: i, name: id.toUpperCase(), buyIn: 100 });
  r.chooseGame('a', 'plo', true);
  assert.equal(r.viewFor('b').nextGame.bomb, true);
  r.start('a');
  // Everyone gets 5 seconds to opt in; nothing is dealt yet.
  assert.equal(r.table.hand, null);
  assert.equal(r.viewFor('b').optIn.asked, true);
  assert.equal(r.viewFor('b').optIn.cost, 4);
  r.answerOptIn('a', true);
  r.answerOptIn('b', true);
  r.answerOptIn('c', true);
  assert.ok(r.table.hand.bomb);
  assert.equal(r.table.hand.street, 'flop');
  assert.equal(r.table.seats[0].bomb, false, 'bomb used up');
  // Next button (seat 1) asks for a bomb pot in Pineapple: not allowed, normal hand.
  r.chooseGame('b', 'pineapple', true);
  assert.equal(r.nextHandPlan().chooser, 1);
  assert.equal(r.nextHandPlan().bomb, false);
  mock.timers.reset();
});

test('one-game table: the button can still call a bomb pot; cents tables log money with decimals', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const r = new Room({ id: 'og', name: 't', settings: { seatApproval: false }, config: { dealersChoice: false, variant: 'nlh', cents: true, smallBlind: 10, bigBlind: 25, minBuyIn: 100, maxBuyIn: 10000 } });
  for (const id of ['a', 'b']) r.connect(id, id, `s-${id}`, ALL);
  r.requestSeat('a', { seat: 0, name: 'A', buyIn: 2000 });
  r.requestSeat('b', { seat: 1, name: 'B', buyIn: 2000 });
  assert.throws(() => r.chooseGame('a', 'plo'), /dealer's choice/);
  r.chooseGame('a', undefined, true);
  r.start('a');
  r.answerOptIn('a', true);
  r.answerOptIn('b', true);
  assert.ok(r.table.hand.bomb);
  assert.match(r.table.hand.log[0], /0\.10\/0\.25/);
  assert.ok(r.table.hand.log.some((l) => /posts bomb pot 0\.50/.test(l)));
  mock.timers.reset();
});

test('opt-in: players who decline or say nothing in 5 seconds sit the bomb pot out; too few means a normal hand', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const r = new Room({ id: 'oi', name: 't', settings: { seatApproval: false }, config: { minBuyIn: 1, maxBuyIn: 1000 } });
  for (const id of ['a', 'b', 'c']) r.connect(id, id, `s-${id}`, ALL);
  for (const [i, id] of ['a', 'b', 'c'].entries()) r.requestSeat(id, { seat: i, name: id.toUpperCase(), buyIn: 100 });
  r.chooseGame('a', 'nlh', true);
  r.start('a');
  r.answerOptIn('a', true);
  r.answerOptIn('b', true);
  assert.equal(r.table.hand, null, 'still waiting on C');
  mock.timers.tick(5000); // C never answers
  assert.ok(r.table.hand.bomb);
  assert.deepEqual([...r.table.hand.players.keys()].sort(), [0, 1], 'C sits it out');
  assert.equal(r.table.seats[2].stack, 100);
  // Next button (B) calls a bomb pot; only B says yes: a normal hand for everyone.
  r.table.hand.players.forEach(() => {});
  while (!r.table.hand.ended) r.act(r.table.seats[r.table.hand.toAct].playerId, 'fold');
  r.chooseGame('b', 'nlh', true);
  mock.timers.tick(8000);
  r.answerOptIn('b', true);
  r.answerOptIn('a', false);
  r.answerOptIn('c', false);
  assert.ok(r.table.hand && !r.table.hand.bomb);
  assert.equal(r.table.hand.players.size, 3);
  mock.timers.reset();
});

test('time bank kicks in after the decision clock and is charged for what was used', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const r = new Room({ id: 'tb', name: 't', settings: { seatApproval: false, actionSeconds: 10, timeBank: 20 }, config: { minBuyIn: 1, maxBuyIn: 1000, dealersChoice: false } });
  for (const id of ['a', 'b']) r.connect(id, id, `s-${id}`, ALL);
  r.requestSeat('a', { seat: 0, name: 'A', buyIn: 100 });
  r.requestSeat('b', { seat: 1, name: 'B', buyIn: 100 });
  r.start('a');
  mock.timers.tick(10_000);
  assert.ok(!r.table.hand.ended, 'time bank running');
  assert.ok(r.viewFor('b').hand.usingTimeBank);
  mock.timers.tick(5_000);
  r.act('a', 'call');
  assert.equal(r.table.seats[0].timeBank, 15);
  mock.timers.reset();
});

test('sitting out folds right away; after the hand the felt clears if only one player is left', () => {
  const r = room();
  r.sit('a', 0, 100);
  r.sit('b', 1, 100);
  r.start('a');
  const h = r.table.hand;
  r.sitOut('b', true);
  assert.ok(h.ended, 'b folded, hand over');
  mock.timers.tick(4000);
  assert.equal(r.table.hand, null);
  mock.timers.reset();
});

test('host chip tools: set and remove, queued during a hand', () => {
  const r = room();
  r.sit('a', 0, 100);
  r.sit('b', 1, 100);
  r.start('a');
  r.adjustChips('a', 1, 'set', 500);
  assert.equal(r.table.seats[1].stack <= 100, true, 'queued while in a hand');
  r.act('a', 'fold');
  assert.equal(r.table.seats[1].stack, 500);
  mock.timers.tick(8000);
  r.act(r.table.hand.toAct === 0 ? 'a' : 'b', 'fold');
  const before = r.table.seats[0].stack;
  r.adjustChips('a', 0, 'remove', 10);
  assert.equal(r.table.seats[0].stack, before - 10);
  r.adjustChips('a', 0, 'remove', 100000);
  assert.equal(r.table.seats[0].stack, 0);
  mock.timers.reset();
});

test('pause stops actions and stop-after-hand ends the game', () => {
  const r = room();
  r.sit('a', 0, 100);
  r.sit('b', 1, 100);
  r.start('a');
  assert.throws(() => r.pause('b', true), /host/);
  r.pause('a', true);
  assert.ok(r.viewFor('b').paused);
  const who = r.table.hand.toAct === 0 ? 'a' : 'b';
  assert.throws(() => r.act(who, 'fold'), /paused/);
  mock.timers.tick(60_000);
  assert.equal(r.table.hand.ended, false, 'no timeouts while paused');
  r.pause('a', false);
  r.stopAfterHand('a', true);
  r.act(who, 'fold');
  mock.timers.tick(10_000);
  assert.equal(r.running, false);
  mock.timers.reset();
});

test('time bank refills after the set number of hands', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const r = new Room({ id: 'y', name: 't', settings: { actionSeconds: 10, timeBank: 30, timeBankHands: 2 }, config: { minBuyIn: 1, maxBuyIn: 1000, dealersChoice: false } });
  for (const id of ['a', 'b']) r.connect(id, id.toUpperCase(), `s-${id}`, ALL);
  r.requestSeat('a', { seat: 0, name: 'A', buyIn: 100 });
  r.requestSeat('b', { seat: 1, name: 'B', buyIn: 100 });
  r.approveSeat('a', 'b');
  r.start('a');
  const first = r.table.hand.toAct;
  mock.timers.tick(10_000); // normal clock runs out
  mock.timers.tick(5_000); // then 5s of bank
  r.act(first === 0 ? 'a' : 'b', 'fold');
  assert.equal(r.table.seats[first].timeBank, 25, 'bank spent');
  mock.timers.tick(10_000);
  const p = r.table.hand.toAct;
  r.act(p === 0 ? 'a' : 'b', 'fold');
  assert.equal(r.table.seats[first].timeBank, 30, 'full again after 2 hands');
  assert.throws(() => r.updateSettings('a', { timeBankHands: 0 }), /1 to 100/);
  mock.timers.reset();
});

test('card backs: a player\'s chosen design is shown to the whole table, and unknown ones are dropped', () => {
  const r = room();
  r.sit('a', 0, 100);
  r.sit('b', 1, 100);
  r.setBack('b', 'koi');
  assert.equal(r.viewFor('a').seats[1].back, 'koi');
  assert.equal(r.viewFor('c').seats[1].back, 'koi');
  assert.equal(r.viewFor('a').seats[0].back, '');
  r.setBack('b', 'data:image/png;base64,xyz');
  assert.equal(r.viewFor('a').seats[1].back, '');
  r.connect('a', 'A', 's-a2', [], 'holo');
  assert.equal(r.viewFor('b').seats[0].back, 'holo');
  r.connect('a', 'A', 's-a3', []);
  assert.equal(r.viewFor('b').seats[0].back, 'holo', 'a rejoin without a design keeps the old one');
  mock.timers.reset();
});

for (const result of ['unanimous', 'no', 'timeout']) {
  test('run it twice vote: ' + result, (ctx) => {
    const r = room();
    ctx.after(() => mock.timers.reset());
    r.table.config.runItTwice = true;
    r.sit('a', 0, 100);
    r.sit('b', 1, 100);
    r.sit('c', 2, 100);
    r.start('a');
    r.act('a', 'fold');
    r.act('b', 'allin');
    r.act('c', 'call');
    const h = r.table.hand;
    assert.equal(r.viewFor('a').runVote, null);
    assert.equal(r.viewFor('spectator').runVote, null);
    assert.equal(r.viewFor('b').runVote.deadline, Date.now() + 5000);
    r.voteRunTwice('a', h.number, false);
    r.voteRunTwice('c', h.number - 1, false);
    mock.timers.tick(3000);
    r.voteRunTwice('b', h.number, true);
    r.voteRunTwice('b', h.number, false);
    assert.equal(r.viewFor('b').runVote, null);
    assert.ok(r.viewFor('c').runVote);
    mock.timers.tick(1999);
    assert.ok(!h.ended);
    if (result === 'timeout') mock.timers.tick(1);
    else r.voteRunTwice('c', h.number, result === 'unanimous');
    assert.ok(h.ended);
    assert.equal(h.boards.length, result === 'unanimous' ? 2 : 1);
    assert.equal(r.table.chipCount(), 300);
  });
}

test('saved games are validated and survive leaving a seat', (ctx) => {
  const r = new Room({ id: 'saved', name: 'test', settings: { seatApproval: false } });
  ctx.after(() => r.destroy());
  r.connect('a', 'Alice', 'socket-a', ALL, '', 'plo');
  r.connect('b', 'Bob', 'socket-b', ALL, '', 'unknown');
  const sit = (name, seat) => r.requestSeat(name, { name, seat, buyIn: 100 });
  sit('a', 0);
  sit('b', 1);
  assert.equal(r.table.seats[0].choice, 'plo');
  assert.equal(r.table.seats[1].choice, null);
  r.chooseGame('a', 'pineapple');
  r.stand('a');
  sit('a', 2);
  assert.equal(r.table.seats[2].choice, 'pineapple');
});
