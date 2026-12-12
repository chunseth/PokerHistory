import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { io as ioc } from 'socket.io-client';
import { VARIANTS } from '../server/engine/variants.js';

process.env.PORT = '0';
const { server, io, rooms } = await import('../server/index.js');
await new Promise((r) => (server.listening ? r() : server.once('listening', r)));
const base = `http://localhost:${server.address().port}`;

const HOST_TOKEN = randomBytes(16).toString('hex');

function client(roomId, name, token) {
  const socket = ioc(base, { transports: ['websocket'], forceNew: true });
  const c = { socket, state: null, name, token: token || randomBytes(16).toString('hex') };
  socket.on('state', (s) => (c.state = s));
  c.emit = (ev, payload = {}) => new Promise((res) => socket.emit(ev, payload, res));
  c.join = () => c.emit('join', { roomId, token: c.token, name, rulesSeen: Object.keys(VARIANTS) });
  return c;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('three players play 40 hands of PLO over sockets without seeing each other\'s cards', async () => {
  const res = await fetch(`${base}/api/rooms`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Test room', variant: 'plo', dealersChoice: false, smallBlind: 1, bigBlind: 2, actionSeconds: 30, token: HOST_TOKEN }),
  });
  const { id } = await res.json();
  assert.ok(id);
  const players = ['Ann', 'Bo', 'Cy'].map((n, i) => client(id, n, i === 0 ? HOST_TOKEN : undefined));
  const watcher = client(id, 'Spec');
  for (const p of [...players, watcher]) assert.ok((await p.join()).ok);
  // Watching needs no name; a seat needs a name and the host's approval.
  assert.equal(watcher.state?.you.seat ?? -1, -1);
  assert.ok((await players[0].emit('requestSeat', { seat: 0, name: 'Ann', buyIn: 200 })).seated, 'host sits straight away');
  for (let i = 1; i < 3; i++) {
    const r = await players[i].emit('requestSeat', { seat: i * 2, name: players[i].name, buyIn: 200 });
    assert.ok(r.pending, 'others wait for approval');
  }
  assert.match((await players[1].emit('approveSeat', { id: 'x' })).error, /host/);
  await wait(50);
  assert.equal(players[0].state.requests.length, 2, 'host sees both requests');
  assert.equal(players[1].state.requests.length, 0, 'non-hosts do not');
  for (const r of players[0].state.requests) assert.ok((await players[0].emit('approveSeat', { id: r.id })).ok);
  // Non-host can't start.
  assert.match((await players[1].emit('start')).error, /host/);
  assert.ok((await players[0].emit('start')).ok);

  const room = rooms.get(id);
  // Skip the pause between hands so the test is quick.
  const origAfter = room.afterTableChange.bind(room);
  room.afterTableChange = function () {
    origAfter();
    if (this.timers.nextHand) {
      clearTimeout(this.timers.nextHand);
      this.timers.nextHand = null;
      this.maybeStartHand();
    }
  };

  let hands = 0;
  let lastHand = 0;
  const deadline = Date.now() + 20000;
  while (hands < 40 && Date.now() < deadline) {
    await wait(5);
    for (const p of players) {
      const s = p.state;
      if (!s?.hand) continue;
      // Never see another live player's hole cards before showdown.
      for (const seat of s.seats) {
        if (seat.empty || seat.index === s.you.seat || !seat.cards) continue;
        if (!s.hand.ended) assert.ok(seat.cards.every((c) => c === null), 'leaked hole cards');
      }
      if (s.hand.number !== lastHand) {
        lastHand = s.hand.number;
        hands++;
      }
      if (s.legal) {
        const l = s.legal;
        const r = Math.random();
        if (l.canRaise && r < 0.25) await p.emit('act', { action: 'raise', amount: l.minRaiseTo });
        else if (r < 0.4 && !l.canCheck) await p.emit('act', { action: 'fold' });
        else await p.emit('act', { action: l.canCheck ? 'check' : 'call' });
      }
    }
    // Top up anyone who busted.
    for (const p of players) {
      const seat = p.state?.seats.find((x) => x.playerId === p.state.you.id);
      if (seat && seat.stack === 0 && !seat.inHand) await players[0].emit('adjustChips', { seat: seat.index, kind: 'add', amount: 100 });
    }
  }
  assert.ok(hands >= 40, `only ${hands} hands played`);
  const w = watcher.state;
  assert.equal(w.you.seat, -1);
  for (const seat of w.seats) if (!seat.empty && seat.cards && !w.hand.ended) assert.ok(seat.cards.every((c) => c === null));

  const hist = await (await fetch(`${base}/api/rooms/${id}/history.txt`)).text();
  assert.match(hist, /Pot-Limit Omaha/);
  for (const p of [...players, watcher]) p.socket.close();
});

test.after(() => {
  io.close();
  server.close();
  for (const r of rooms.values()) r.destroy();
});
