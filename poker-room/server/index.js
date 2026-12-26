import express from 'express';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import { Server } from 'socket.io';
import { Room, newRoomId, publicIdFor, variantList } from './room.js';

const PORT = Number(process.env.PORT ?? 3001);
const ROOM_IDLE_MS = 3 * 60 * 60_000;
const MAX_ROOMS = 500;

const app = express();
app.use(express.json({ limit: '20kb' }));

// When the page is hosted elsewhere (Vercel), allow it to call the API.
// Comma-separated; '*' matches any run of characters (for Vercel preview URLs).
const allowedOrigins = (process.env.CORS_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
const originPatterns = allowedOrigins.map(
  (o) => new RegExp('^' + o.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[a-z0-9-]*') + '$', 'i'),
);
const originAllowed = (origin) => originPatterns.some((re) => re.test(origin));
app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (origin && originAllowed(origin)) {
    res.set('Access-Control-Allow-Origin', origin);
    res.set('Vary', 'Origin');
    res.set('Access-Control-Allow-Headers', 'content-type');
    res.set('Access-Control-Allow-Methods', 'GET,POST');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
  }
  next();
});
const server = createServer(app);
const io = new Server(server, {
  cors: allowedOrigins.length ? { origin: (origin, cb) => cb(null, !origin || originAllowed(origin)) } : undefined,
});

const rooms = new Map();

// Push each viewer their own view of the room, batched per tick.
const dirty = new Set();
function scheduleBroadcast(room) {
  if (dirty.has(room.id)) return;
  dirty.add(room.id);
  setImmediate(() => {
    dirty.delete(room.id);
    if (!rooms.has(room.id)) return;
    for (const socket of io.sockets.adapter.rooms.get(room.id) || []) {
      const s = io.sockets.sockets.get(socket);
      if (s?.data.publicId) s.emit('state', room.viewFor(s.data.publicId));
    }
  });
}

function createRoom({ name, config, settings, hostId }) {
  if (rooms.size >= MAX_ROOMS) throw new Error('The server is full. Try again later.');
  let id;
  do id = newRoomId(); while (rooms.has(id));
  const room = new Room({ id, name, config, settings, hostId, onChange: scheduleBroadcast });
  rooms.set(id, room);
  return room;
}

app.get('/api/variants', (_req, res) => res.json(variantList()));

// Create a table. The creator's player token makes them the host.
app.post('/api/rooms', (req, res) => {
  try {
    const b = req.body || {};
    const bb = Math.floor(Number(b.bigBlind ?? 2));
    const config = {
      variant: b.variant ?? 'nlh',
      dealersChoice: b.dealersChoice ?? true,
      smallBlind: b.smallBlind ?? 1,
      bigBlind: bb,
      ante: b.ante ?? 0,
      straddle: b.straddle ?? false,
      maxSeats: b.maxSeats ?? 9,
      minBuyIn: b.minBuyIn ?? bb * 20,
      maxBuyIn: b.maxBuyIn ?? bb * 200,
      runItTwice: b.runItTwice ?? false,
      bombPotEvery: b.bombPotEvery ?? 0,
      bombPotBB: b.bombPotBB ?? 2,
      bombPotDoubleBoard: b.bombPotDoubleBoard ?? false,
      sevenDeuce: b.sevenDeuce ?? 0,
      cents: b.cents ?? false,
    };
    const settings = {
      actionSeconds: b.actionSeconds ?? 30,
      timeBank: b.timeBank ?? 60,
      timeBankHands: b.timeBankHands ?? 10,
      seatApproval: b.seatApproval ?? true,
      spectatorChat: b.spectatorChat ?? true,
    };
    const hostId = typeof b.token === 'string' && b.token.length >= 16 ? publicIdFor(b.token) : null;
    const room = createRoom({ name: b.name, config, settings, hostId });
    res.json({ id: room.id });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.get('/api/rooms/:id', (req, res) => {
  const room = rooms.get(req.params.id);
  if (!room) return res.status(404).json({ error: 'Room not found' });
  res.json({ id: room.id, name: room.name, variant: room.table.config.variant });
});

// Plain-text hand histories for everything played in the room.
app.get('/api/rooms/:id/history.txt', (req, res) => {
  const room = rooms.get(req.params.id);
  if (!room) return res.status(404).send('Room not found');
  res.type('text/plain').send(room.history.map((h) => h.log.join('\n')).join('\n\n'));
});

app.get('/healthz', (_req, res) => res.json({ ok: true, rooms: rooms.size }));

// Serve the built client in production.
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

io.on('connection', (socket) => {
  // Every handler replies through an ack: { ok } or { error }.
  const on = (event, fn) =>
    socket.on(event, (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try {
        const room = event === 'join' ? null : rooms.get(socket.data.roomId);
        if (event !== 'join' && !room) throw new Error('Join a room first');
        const result = fn(payload || {}, room);
        reply({ ok: true, ...(result || {}) });
      } catch (e) {
        reply({ error: e.message || 'Something went wrong' });
      }
    });

  on('join', ({ roomId, token, name, rulesSeen, back, savedGame }) => {
    const room = rooms.get(String(roomId));
    if (!room) throw new Error('This room does not exist or has closed');
    if (typeof token !== 'string' || token.length < 16 || token.length > 100) throw new Error('Bad player token');
    if (socket.data.roomId) {
      rooms.get(socket.data.roomId)?.disconnect(socket.data.publicId, socket.id);
      socket.leave(socket.data.roomId);
    }
    const publicId = publicIdFor(token);
    socket.data.roomId = room.id;
    socket.data.publicId = publicId;
    socket.join(room.id);
    room.connect(publicId, name, socket.id, Array.isArray(rulesSeen) ? rulesSeen.slice(0, 50) : [], typeof back === 'string' ? back : undefined, savedGame);
    return { publicId };
  });

  const me = () => socket.data.publicId;
  on('setName', ({ name }, room) => room.setName(me(), name));
  on('setBack', ({ back } = {}, room) => room.setBack(me(), String(back ?? '')));
  on('requestSeat', ({ seat, name, buyIn }, room) => room.requestSeat(me(), { seat, name, buyIn }));
  on('cancelRequest', (_p, room) => room.cancelRequest(me()));
  on('approveSeat', ({ id }, room) => room.approveSeat(me(), String(id)));
  on('denySeat', ({ id }, room) => room.denySeat(me(), String(id)));
  on('rulesSeen', ({ variants }, room) => room.markRulesSeen(me(), Array.isArray(variants) ? variants.slice(0, 50) : []));
  on('chooseGame', ({ variant, bomb }, room) => room.chooseGame(me(), variant, bomb));
  on('straddle', ({ value }, room) => room.setStraddle(me(), value));
  on('stand', (_p, room) => room.stand(me()));
  on('sitOut', ({ value }, room) => room.sitOut(me(), value));
  on('addChips', ({ amount }, room) => room.addChips(me(), amount));
  on('act', ({ action, amount }, room) => room.act(me(), action, amount));
  on('chat', ({ text }, room) => room.sendChat(me(), text));
  on('runVote', ({ number, yes }, room) => room.voteRunTwice(me(), number, yes));
  on('optIn', ({ join }, room) => room.answerOptIn(me(), Boolean(join)));
  on('start', (_p, room) => room.start(me()));
  on('pause', ({ value } = {}, room) => room.pause(me(), value));
  on('stop', ({ value } = {}, room) => room.stopAfterHand(me(), value ?? true));
  on('adjustChips', ({ seat, kind, amount }, room) => room.adjustChips(me(), seat, kind, amount));
  on('settings', (patch, room) => room.updateSettings(me(), patch));
  on('kick', ({ seat }, room) => room.kick(me(), seat));
  on('transferHost', ({ to }, room) => room.transferHost(me(), to));

  // Test-only: stack the next hand's cards. Never enabled in production.
  if (process.env.FELT_TEST_HOOKS === '1') {
    on('testRig', (rig, room) => {
      room.table.rig = rig;
    });
  }

  socket.on('disconnect', () => {
    rooms.get(socket.data.roomId)?.disconnect(socket.data.publicId, socket.id);
  });
});

// Close rooms nobody has touched in a while.
setInterval(() => {
  const now = Date.now();
  for (const [id, room] of rooms) {
    room.sweep();
    if (room.connectionCount() === 0 && now - room.lastActivity > ROOM_IDLE_MS) {
      room.destroy();
      rooms.delete(id);
    }
  }
}, 60_000).unref();

server.listen(PORT, () => console.log(`Poker room server on http://localhost:${PORT}`));

export { app, server, io, rooms };
