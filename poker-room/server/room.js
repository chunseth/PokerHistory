import { createHash, randomBytes } from 'node:crypto';
import { Table } from './engine/table.js';
import { VARIANTS, maxSeatsFor } from './engine/variants.js';

const NEXT_HAND_DELAY_MS = 4000;
const SHOWDOWN_DELAY_MS = 7000;
const HOST_HANDOFF_MS = 60_000;
const IDLE_SEAT_MS = 10 * 60_000;

export const publicIdFor = (token) => createHash('sha256').update(String(token)).digest('hex').slice(0, 12);
export const newRoomId = () => randomBytes(6).toString('base64url');

const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * A room: one table plus the people watching it. Owns the action clock and
 * the pause between hands, and builds the per-viewer view of the table so
 * nobody is ever sent another player's hole cards.
 */
export class Room {
  constructor({ id, name, config, actionSeconds = 30, onChange, now = Date.now }) {
    this.id = id;
    this.name = clean(name, 40) || 'Poker room';
    this.table = new Table(config);
    this.actionSeconds = actionSeconds;
    this.onChange = onChange || (() => {});
    this.now = now;
    this.people = new Map(); // publicId -> { name, sockets:Set, lastSeen }
    this.hostId = null;
    this.running = false;
    this.chat = [];
    this.history = []; // finished hand logs, newest last
    this.timers = { action: null, nextHand: null, host: null };
    this.actionDeadline = null;
    this.lastActivity = this.now();
  }

  // ------------------------------------------------------------ people

  connect(publicId, name, socketId) {
    let person = this.people.get(publicId);
    if (!person) {
      person = { name: clean(name, 20) || 'Player', sockets: new Set(), lastSeen: this.now() };
      this.people.set(publicId, person);
    } else if (name) {
      person.name = clean(name, 20) || person.name;
    }
    person.sockets.add(socketId);
    person.lastSeen = this.now();
    if (!this.hostId) this.hostId = publicId;
    if (publicId === this.hostId) clearTimeout(this.timers.host);
    const seat = this.table.seatOf(publicId);
    if (seat !== -1) this.table.seats[seat].name = person.name;
    this.touch();
  }

  disconnect(publicId, socketId) {
    const person = this.people.get(publicId);
    if (!person) return;
    person.sockets.delete(socketId);
    person.lastSeen = this.now();
    if (person.sockets.size === 0 && publicId === this.hostId) {
      clearTimeout(this.timers.host);
      this.timers.host = setTimeout(() => this.handOffHost(), HOST_HANDOFF_MS);
    }
    this.touch();
  }

  isConnected(publicId) {
    return (this.people.get(publicId)?.sockets.size || 0) > 0;
  }

  handOffHost() {
    if (this.isConnected(this.hostId)) return;
    const seated = this.table.seats.filter(Boolean).map((s) => s.playerId).find((id) => this.isConnected(id));
    const anyone = [...this.people.keys()].find((id) => this.isConnected(id));
    const next = seated || anyone;
    if (next) {
      this.hostId = next;
      this.system(`${this.people.get(next).name} is now the host`);
      this.touch();
    }
  }

  connectionCount() {
    let n = 0;
    for (const p of this.people.values()) n += p.sockets.size;
    return n;
  }

  // Drop seats of people who have been gone a long time and aren't in a hand.
  sweep() {
    const now = this.now();
    let changed = false;
    this.table.seats.forEach((s, i) => {
      if (!s || this.isConnected(s.playerId)) return;
      const person = this.people.get(s.playerId);
      if (person && now - person.lastSeen > IDLE_SEAT_MS && !this.table.inHand(i)) {
        this.table.stand(i);
        changed = true;
      }
    });
    if (changed) this.touch();
  }

  // ------------------------------------------------------------ actions

  assertHost(publicId) {
    if (publicId !== this.hostId) throw new Error('Only the host can do that');
  }

  setName(publicId, name) {
    const person = this.people.get(publicId);
    person.name = clean(name, 20) || person.name;
    const seat = this.table.seatOf(publicId);
    if (seat !== -1) this.table.seats[seat].name = person.name;
    this.touch();
  }

  sit(publicId, seat, buyIn) {
    const person = this.people.get(publicId);
    this.table.sit(Number(seat), publicId, person.name, Number(buyIn));
    this.system(`${person.name} sits in seat ${Number(seat) + 1} with ${Math.floor(buyIn)}`);
    this.maybeStartHand();
    this.touch();
  }

  stand(publicId) {
    const seat = this.table.seatOf(publicId);
    if (seat === -1) return;
    this.table.stand(seat);
    this.system(`${this.people.get(publicId)?.name || 'A player'} leaves the table`);
    this.afterTableChange();
  }

  sitOut(publicId, value) {
    const seat = this.table.seatOf(publicId);
    if (seat === -1) throw new Error('You are not seated');
    this.table.setSittingOut(seat, value);
    if (!value) this.maybeStartHand();
    this.touch();
  }

  addChips(publicId, amount) {
    const seat = this.table.seatOf(publicId);
    if (seat === -1) throw new Error('You are not seated');
    this.table.addChips(seat, Number(amount));
    if (this.table.seats[seat].sittingOut && this.table.seats[seat].stack > 0 && this.table.seats[seat].bustedOut) {
      this.table.seats[seat].sittingOut = false;
      this.table.seats[seat].bustedOut = false;
    }
    this.system(`${this.people.get(publicId).name} adds ${Math.floor(amount)} chips`);
    this.maybeStartHand();
    this.touch();
  }

  act(publicId, action, amount) {
    const seat = this.table.seatOf(publicId);
    if (seat === -1) throw new Error('You are not seated');
    this.table.act(seat, String(action), amount);
    this.afterTableChange();
  }

  sendChat(publicId, text) {
    const t = clean(text, 300);
    if (!t) return;
    this.chat.push({ from: this.people.get(publicId)?.name || '?', fromId: publicId, text: t, at: this.now() });
    if (this.chat.length > 100) this.chat.shift();
    this.touch();
  }

  system(text) {
    this.chat.push({ system: true, text, at: this.now() });
    if (this.chat.length > 100) this.chat.shift();
  }

  start(publicId) {
    this.assertHost(publicId);
    this.running = true;
    this.system('The host started the game');
    this.maybeStartHand();
    this.touch();
  }

  pause(publicId) {
    this.assertHost(publicId);
    this.running = false;
    clearTimeout(this.timers.nextHand);
    this.timers.nextHand = null;
    this.system('The host paused the game. It stops after this hand.');
    this.touch();
  }

  updateSettings(publicId, patch) {
    this.assertHost(publicId);
    const { actionSeconds, roomName, ...config } = patch || {};
    if (this.table.hand && !this.table.hand.ended) {
      // Settings apply to the next hand; the engine snapshots config per hand.
    }
    this.table.updateConfig(config);
    if (actionSeconds !== undefined) {
      const s = Math.floor(Number(actionSeconds));
      if (!(s >= 5 && s <= 300)) throw new Error('Action time must be 5 to 300 seconds');
      this.actionSeconds = s;
    }
    if (roomName !== undefined) this.name = clean(roomName, 40) || this.name;
    const v = VARIANTS[this.table.config.variant];
    this.system(`Next hand: ${v.name} ${this.table.config.smallBlind}/${this.table.config.bigBlind}`);
    this.touch();
  }

  kick(publicId, seat) {
    this.assertHost(publicId);
    const s = this.table.seats[Number(seat)];
    if (!s) return;
    this.table.stand(Number(seat));
    this.system(`The host removed ${s.name} from the table`);
    this.afterTableChange();
  }

  transferHost(publicId, toId) {
    this.assertHost(publicId);
    if (!this.people.has(toId)) throw new Error('No such player');
    this.hostId = toId;
    this.system(`${this.people.get(toId).name} is now the host`);
    this.touch();
  }

  // ------------------------------------------------------------ flow

  maybeStartHand() {
    const t = this.table;
    if (!this.running || this.timers.nextHand) return;
    if (t.hand && !t.hand.ended) return;
    if (!t.canStartHand()) return;
    t.startHand();
    this.afterTableChange();
  }

  // Call after anything that can move the hand forward.
  afterTableChange() {
    const t = this.table;
    const h = t.hand;
    clearTimeout(this.timers.action);
    this.timers.action = null;
    this.actionDeadline = null;

    if (h && !h.ended && h.toAct !== -1) {
      const seat = h.toAct;
      const handNo = h.number;
      const ms = this.actionSeconds * 1000;
      this.actionDeadline = this.now() + ms;
      this.timers.action = setTimeout(() => this.onTimeout(seat, handNo), ms);
    } else if (h && h.ended && !h.archived) {
      h.archived = true;
      this.history.push({ number: h.number, log: h.log.slice(), endedAt: h.endedAt });
      if (this.history.length > 200) this.history.shift();
      // Players who ran out of chips sit out until they add more.
      t.seats.forEach((s) => {
        if (s && s.stack === 0) {
          s.sittingOut = true;
          s.bustedOut = true;
        }
      });
      if (this.running) {
        const delay = h.results.showdown ? SHOWDOWN_DELAY_MS : NEXT_HAND_DELAY_MS;
        this.timers.nextHand = setTimeout(() => {
          this.timers.nextHand = null;
          this.maybeStartHand();
          this.touch();
        }, delay);
      }
    }
    this.touch();
  }

  onTimeout(seat, handNo) {
    const h = this.table.hand;
    if (!h || h.ended || h.number !== handNo || h.toAct !== seat) return;
    const legal = this.table.legalActions(seat);
    this.table.autoAct(seat);
    if (!legal.canCheck) {
      const s = this.table.seats[seat];
      if (s) {
        s.sittingOut = true;
        this.system(`${s.name} ran out of time and is sitting out`);
      }
    }
    this.afterTableChange();
  }

  touch() {
    this.lastActivity = this.now();
    this.onChange(this);
  }

  destroy() {
    for (const t of Object.values(this.timers)) clearTimeout(t);
  }

  // ------------------------------------------------------------ views

  viewFor(publicId) {
    const t = this.table;
    const h = t.hand;
    const live = h && !h.ended;
    const mySeat = t.seatOf(publicId);
    const seats = [];
    for (let i = 0; i < t.config.maxSeats; i++) {
      const s = t.seats[i];
      if (!s) {
        seats.push({ index: i, empty: true });
        continue;
      }
      const hp = h?.players.get(i);
      let cards = null;
      if (hp) {
        const shown = h.ended && h.results?.shown[i];
        if (i === mySeat || shown) cards = hp.hole;
        else if (!hp.folded) cards = hp.hole.map(() => null); // face down
      }
      seats.push({
        index: i,
        playerId: s.playerId,
        name: s.name,
        stack: s.stack,
        pendingChips: s.pendingChips,
        sittingOut: s.sittingOut,
        connected: this.isConnected(s.playerId),
        isHost: s.playerId === this.hostId,
        inHand: Boolean(hp),
        folded: Boolean(hp?.folded),
        allIn: Boolean(hp?.allIn),
        bet: live ? hp?.streetBet || 0 : 0,
        lastAction: live ? hp?.lastAction || null : null,
        cards,
      });
    }

    let hand = null;
    if (h) {
      let streetBets = 0;
      if (live) for (const p of h.players.values()) streetBets += p.streetBet;
      hand = {
        number: h.number,
        variant: h.variantId,
        street: h.street,
        board: h.board,
        button: h.button,
        sb: h.sb,
        bb: h.bb,
        pot: live ? t.potTotal() - streetBets : 0,
        totalPot: live ? t.potTotal() : 0,
        toAct: live ? h.toAct : -1,
        actionDeadline: live ? this.actionDeadline : null,
        currentBet: live ? h.currentBet : 0,
        ended: h.ended,
        results: h.ended ? h.results : null,
        log: h.log,
        smallBlind: h.cfg.smallBlind,
        bigBlind: h.cfg.bigBlind,
      };
    }

    const me = this.people.get(publicId);
    return {
      id: this.id,
      name: this.name,
      you: { id: publicId, name: me?.name, seat: mySeat, isHost: publicId === this.hostId },
      hostId: this.hostId,
      running: this.running,
      waitingForPlayers: this.running && (!h || h.ended) && !this.timers.nextHand && !t.canStartHand(),
      config: t.config,
      actionSeconds: this.actionSeconds,
      serverNow: this.now(),
      seats,
      hand,
      legal: mySeat !== -1 ? t.legalActions(mySeat) : null,
      chat: this.chat.slice(-50),
      spectators: [...this.people.entries()]
        .filter(([id, p]) => p.sockets.size && t.seatOf(id) === -1)
        .map(([id, p]) => ({ id, name: p.name })),
      handCount: this.history.length,
    };
  }
}

export function variantList() {
  return Object.entries(VARIANTS).map(([id, v]) => ({ id, ...v, maxSeats: maxSeatsFor(id) }));
}
