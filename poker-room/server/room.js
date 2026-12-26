import { bjTotal as bjTotalRaw } from './engine/sidegames.js';
import { createHash, randomBytes } from 'node:crypto';
import { Table } from './engine/table.js';
import { VARIANTS, DEFAULT_VARIANT, maxPlayersFor } from './engine/variants.js';

const RUN_VOTE_MS = 5000;
const NEXT_HAND_DELAY_MS = 4000;
const SHOWDOWN_DELAY_MS = 7000;
const OPT_IN_MS = 5000; // bomb pots, Sheets, Guts: 5 seconds to say you're in
const OPT_IN_KINDS = new Set(['sheets', 'guts']);
const HOST_HANDOFF_MS = 60_000;
const IDLE_SEAT_MS = 10 * 60_000;
const RULES_WAIT_MS = 60_000;

export const publicIdFor = (token) => createHash('sha256').update(String(token)).digest('hex').slice(0, 12);
export const newRoomId = () => randomBytes(6).toString('base64url');

// Card Room designs a player can show on their face-down cards (client/public/backs).
export const CARD_SKIN_IDS = new Set(['red', 'blue', 'green', 'plaid', 'camo', 'denim', 'wreath', 'stained', 'botanical', 'circuit', 'mosaic', 'checker', 'marble', 'orange', 'night', 'knit', 'koi', 'gold', 'sakura', 'meadow', 'iris', 'garden', 'holo']);
const skinOrNone = (id) => (CARD_SKIN_IDS.has(id) ? id : '');
const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export const ROOM_DEFAULTS = {
  actionSeconds: 30,
  timeBank: 60, // extra seconds per player, used once the normal clock runs out
  timeBankHands: 10, // the bank fills back up after this many hands dealt in
  seatApproval: true, // host approves anyone who asks for a seat
  spectatorChat: true,
};

/**
 * A room: one table plus the people watching it. Owns the action clock, the
 * pause between hands, seat requests, dealer's choice and the rules pop-up
 * gate, and builds each viewer's view so nobody is sent another player's
 * hole cards.
 */
export class Room {
  constructor({ id, name, config = {}, settings = {}, hostId = null, onChange, now = Date.now }) {
    this.id = id;
    this.name = clean(name, 40) || 'Poker table';
    this.table = new Table(config);
    this.settings = { ...ROOM_DEFAULTS };
    this.applySettings(settings);
    this.onChange = onChange || (() => {});
    this.now = now;
    this.people = new Map(); // publicId -> { name, sockets:Set, lastSeen, rulesSeen:Set }
    this.hostId = hostId;
    this.running = false;
    this.chat = [];
    this.history = []; // finished hand logs, newest last
    this.requests = new Map(); // publicId -> { seat, name, buyIn, at }
    this.rulesGate = null; // { variant, waiting:Set }
    this.optIn = null; // { key, variant, bomb, waiting:Set<playerId>, yes:Set<seat>, deadline, done }
    this.timers = { action: null, nextHand: null, host: null, rules: null, optIn: null };
    this.actionDeadline = null;
    this.bankInUse = null; // { seat, start, bank }
    this.lastActivity = this.now();
  }

  applySettings(s = {}) {
    if (s.actionSeconds !== undefined) {
      const v = Math.floor(Number(s.actionSeconds));
      if (!(v >= 5 && v <= 300)) throw new Error('Decision time must be 5 to 300 seconds');
      this.settings.actionSeconds = v;
    }
    if (s.timeBank !== undefined) {
      const v = Math.floor(Number(s.timeBank));
      if (!(v >= 0 && v <= 600)) throw new Error('Time bank must be 5 to 600 seconds');
      const was = this.settings.timeBank;
      this.settings.timeBank = v;
      // A new bank size applies to everyone right away, as a fresh bank.
      if (this.table && was !== v) {
        for (const seat of this.table.seats) if (seat) {
          seat.timeBank = v;
          seat.bankHands = 0;
        }
      }
    }
    if (s.timeBankHands !== undefined) {
      const v = Math.floor(Number(s.timeBankHands));
      if (!(v >= 1 && v <= 100)) throw new Error('Time bank refill must be every 1 to 100 hands');
      this.settings.timeBankHands = v;
    }
    if (s.seatApproval !== undefined) this.settings.seatApproval = Boolean(s.seatApproval);
    if (s.spectatorChat !== undefined) this.settings.spectatorChat = Boolean(s.spectatorChat);
  }

  // ------------------------------------------------------------ people

  person(publicId) {
    return this.people.get(publicId);
  }

  connect(publicId, name, socketId, rulesSeen = [], back, savedGame) {
    let person = this.people.get(publicId);
    if (!person) {
      person = { name: clean(name, 20) || 'Guest', sockets: new Set(), lastSeen: this.now(), rulesSeen: new Set(), back: '' };
      if (typeof savedGame === 'string' && Object.hasOwn(VARIANTS, savedGame)) person.game = savedGame;
      this.people.set(publicId, person);
    } else if (name) {
      person.name = clean(name, 20) || person.name;
    }
    for (const v of rulesSeen || []) if (VARIANTS[v]) person.rulesSeen.add(v);
    if (back !== undefined) person.back = skinOrNone(back);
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
    if (person.sockets.size === 0) {
      if (publicId === this.hostId) {
        clearTimeout(this.timers.host);
        this.timers.host = setTimeout(() => this.handOffHost(), HOST_HANDOFF_MS);
      }
      // Don't hold a hand for someone who left before reading the rules.
      if (this.rulesGate?.waiting.delete(publicId)) this.checkRulesGate();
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

  // ------------------------------------------------------------ seats

  assertHost(publicId) {
    if (publicId !== this.hostId) throw new Error('Only the host can do that');
  }

  // The design everyone at the table sees on this player's face-down cards.
  setBack(publicId, id) {
    const person = this.people.get(publicId);
    person.back = skinOrNone(id);
    this.touch();
  }

  setName(publicId, name) {
    const person = this.people.get(publicId);
    person.name = clean(name, 20) || person.name;
    const seat = this.table.seatOf(publicId);
    if (seat !== -1) this.table.seats[seat].name = person.name;
    this.touch();
  }

  /**
   * Ask for a seat with a name and stack. The host (or a room without
   * approval) sits straight away; everyone else waits for the host.
   */
  requestSeat(publicId, { seat, name, buyIn }) {
    const t = this.table;
    seat = Number(seat);
    buyIn = Math.floor(Number(buyIn));
    name = clean(name, 20);
    if (!name) throw new Error('Pick a name');
    if (!(seat >= 0 && seat < t.config.maxSeats)) throw new Error('No such seat');
    if (t.seats[seat]) throw new Error('That seat is taken');
    if (t.seatOf(publicId) !== -1) throw new Error('You are already seated');
    if (!(buyIn >= t.config.minBuyIn && buyIn <= t.config.maxBuyIn)) {
      throw new Error(`Stack must be between ${t.config.minBuyIn} and ${t.config.maxBuyIn}`);
    }
    this.setName(publicId, name);
    if (publicId === this.hostId || !this.settings.seatApproval) {
      this.seatPlayer(publicId, seat, buyIn);
      return { seated: true };
    }
    this.requests.set(publicId, { seat, name, buyIn, at: this.now() });
    this.system(`${name} asked to sit in seat ${seat + 1} with ${this.table.money(buyIn)}`);
    this.touch();
    return { pending: true };
  }

  seatPlayer(publicId, seat, buyIn) {
    const person = this.people.get(publicId);
    this.table.sit(seat, publicId, person.name, buyIn);
    this.table.seats[seat].choice = person.game ?? null;
    this.table.seats[seat].timeBank = this.settings.timeBank;
    this.requests.delete(publicId);
    this.system(`${person.name} sits in seat ${seat + 1} with ${this.table.money(buyIn)}`);
    this.maybeStartHand();
    this.touch();
  }

  cancelRequest(publicId) {
    if (this.requests.delete(publicId)) this.touch();
  }

  approveSeat(publicId, requesterId) {
    this.assertHost(publicId);
    const r = this.requests.get(requesterId);
    if (!r) throw new Error('That request is gone');
    if (this.table.seats[r.seat]) {
      this.requests.delete(requesterId);
      this.touch();
      throw new Error(`Seat ${r.seat + 1} was taken in the meantime`);
    }
    this.seatPlayer(requesterId, r.seat, r.buyIn);
  }

  denySeat(publicId, requesterId) {
    this.assertHost(publicId);
    const r = this.requests.get(requesterId);
    if (!r) return;
    this.requests.delete(requesterId);
    this.system(`The host declined ${r.name}'s seat request`);
    this.touch();
  }

  stand(publicId) {
    const seat = this.table.seatOf(publicId);
    if (seat === -1) return this.cancelRequest(publicId);
    this.table.stand(seat);
    this.system(`${this.people.get(publicId)?.name || 'A player'} leaves the table`);
    this.afterTableChange();
  }

  sitOut(publicId, value) {
    const seat = this.table.seatOf(publicId);
    if (seat === -1) throw new Error('You are not seated');
    this.table.setSittingOut(seat, value); // sitting out folds a live hand
    this.afterTableChange();
    if (!value) this.maybeStartHand();
  }

  // Only the host changes stacks: add, remove, or set to a value, for any seat.
  adjustChips(publicId, seat, kind, amount) {
    this.assertHost(publicId);
    seat = Number(seat);
    const s = this.table.seats[seat];
    if (!s) throw new Error('Nobody is in that seat');
    const { pending } = this.table.adjustChips(seat, kind, amount);
    const m = this.table.money(Math.floor(Number(amount)));
    const what = kind === 'add' ? `adds ${m} to` : kind === 'remove' ? `removes ${m} from` : `sets`;
    this.system(`The host ${what} ${s.name}'s stack${kind === 'set' ? ` to ${m}` : ''}${pending ? ' (after this hand)' : ''}`);
    if (!pending && s.bustedOut && s.stack > 0) {
      s.sittingOut = false;
      s.bustedOut = false;
    }
    this.maybeStartHand();
    this.touch();
    return { pending };
  }

  addChips(publicId, amount) {
    const seat = this.table.seatOf(publicId);
    if (seat === -1) throw new Error('You are not seated');
    this.adjustChips(publicId, seat, 'add', amount);
  }


  setStraddle(publicId, value) {
    const seat = this.table.seatOf(publicId);
    if (seat === -1) throw new Error('You are not seated');
    if (!this.table.config.straddle) throw new Error('Straddling is off at this table');
    this.table.seats[seat].straddleNext = Boolean(value);
    this.touch();
  }

  // Dealer's choice: the game this player deals when they're next on the
  // button, and whether it's a bomb pot (NLH and Omaha games only). On a
  // one-game table the button can still call a bomb pot.
  chooseGame(publicId, variant, bomb) {
    const seat = this.table.seatOf(publicId);
    if (seat === -1) throw new Error('You are not seated');
    const s = this.table.seats[seat];
    if (variant !== undefined) {
      if (!this.table.config.dealersChoice) throw new Error("This table isn't playing dealer's choice");
      if (variant !== null && (typeof variant !== 'string' || !Object.hasOwn(VARIANTS, variant))) throw new Error('Unknown game');
      this.people.get(publicId).game = variant;
      s.choice = variant;
    }
    if (bomb !== undefined) s.bomb = Boolean(bomb);
    this.touch();
  }

  // In or out of a bomb pot / Sheets / Guts hand that's about to be dealt.
  answerOptIn(publicId, join) {
    const o = this.optIn;
    if (!o || o.done) throw new Error('Nothing to answer right now');
    const seat = this.table.seatOf(publicId);
    if (seat === -1) throw new Error('You are not seated');
    if (join) o.yes.add(seat);
    else o.yes.delete(seat);
    o.waiting.delete(publicId);
    if (o.waiting.size === 0) this.maybeStartHand();
    this.touch();
  }

  markRulesSeen(publicId, variants) {
    const person = this.people.get(publicId);
    for (const v of variants || []) {
      if (!VARIANTS[v]) continue;
      person.rulesSeen.add(v);
      if (this.rulesGate?.variant === v) this.rulesGate.waiting.delete(publicId);
    }
    this.checkRulesGate();
    this.touch();
  }

  // ------------------------------------------------------------ actions

  act(publicId, action, amount) {
    if (this.paused) throw new Error('The game is paused');
    const seat = this.table.seatOf(publicId);
    if (seat === -1) throw new Error('You are not seated');
    this.table.act(seat, String(action), amount);
    this.afterTableChange();
  }

  voteRunTwice(publicId, number, yes) {
    const h = this.table.hand;
    const seat = this.table.seatOf(publicId);
    if (this.paused || h?.phase !== 'runVote' || h.number !== number || !h.pendingVotes.has(seat)) return;
    this.table.voteRunTwice(seat, yes === true && this.now() < h.voteDeadline);
    this.afterTableChange();
  }

  sendChat(publicId, text) {
    const t = clean(text, 300);
    if (!t) return;
    const seated = this.table.seatOf(publicId) !== -1;
    if (!this.settings.spectatorChat && !seated && publicId !== this.hostId) {
      throw new Error('Only players at the table can chat here');
    }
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

  // Pause freezes the table right now (no clocks, no actions); resume picks up.
  pause(publicId, value = !this.paused) {
    this.assertHost(publicId);
    this.paused = Boolean(value);
    if (this.paused) {
      for (const k of ['action', 'nextHand', 'optIn']) {
        clearTimeout(this.timers[k]);
        this.timers[k] = null;
      }
      this.settleTimeBank();
      this.actionDeadline = null;
      this.system('The host paused the game');
    } else {
      this.system('The host resumed the game');
      const h = this.table.hand;
      if (h && !h.ended) this.afterTableChange();
      else this.maybeStartHand();
      if (this.optIn && !this.optIn.done) {
        // Give everyone a fresh 5 seconds to answer.
        this.optIn.key = null;
        this.optIn = null;
        this.maybeStartHand();
      }
    }
    this.touch();
  }

  // Stop dealing once the current hand is over.
  stopAfterHand(publicId, value = true) {
    this.assertHost(publicId);
    this.stopping = Boolean(value);
    const h = this.table.hand;
    if (this.stopping && (!h || h.ended)) {
      this.running = false;
      this.stopping = false;
      clearTimeout(this.timers.nextHand);
      this.timers.nextHand = null;
      this.system('The host stopped the game');
    } else {
      this.system(this.stopping ? 'The host will stop the game after this hand' : 'The game keeps going');
    }
    this.touch();
  }

  updateSettings(publicId, patch = {}) {
    this.assertHost(publicId);
    // Cents can't change once chips are on the table: every stack would change value.
    const { roomName, actionSeconds, timeBank, timeBankHands, seatApproval, spectatorChat, cents, ...config } = patch;
    this.table.updateConfig(config);
    this.applySettings({ actionSeconds, timeBank, timeBankHands, seatApproval, spectatorChat });
    if (roomName !== undefined) this.name = clean(roomName, 40) || this.name;
    const c = this.table.config;
    const game = c.dealersChoice ? "dealer's choice" : VARIANTS[c.variant].name;
    this.system(`Settings updated: ${game}, ${this.table.money(c.smallBlind)}/${this.table.money(c.bigBlind)}${c.ante ? `, ante ${this.table.money(c.ante)}` : ''}`);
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

  /** What the next hand will be, and who picked it. */
  nextHandPlan() {
    const t = this.table;
    const pos = t.previewPositions();
    if (!pos) return null;
    const c = t.config;
    // The player on the button picks the game (and can call a bomb pot).
    const chooser = pos.button;
    let variant = c.variant;
    if (c.dealersChoice) variant = t.seats[chooser]?.choice || DEFAULT_VARIANT;
    const bombEvery = c.bombPotEvery > 0 && (t.handNumber + 1) % c.bombPotEvery === 0;
    const bomb = (bombEvery || Boolean(t.seats[chooser]?.bomb)) && Boolean(VARIANTS[variant].bombOk);
    const players = t.eligibleSeats().length;
    const boards = bomb && c.bombPotDoubleBoard ? 2 : undefined;
    if (players > maxPlayersFor(variant, { boards })) variant = DEFAULT_VARIANT;
    return { ...pos, variant, chooser, bomb: bomb && Boolean(VARIANTS[variant].bombOk) };
  }

  maybeStartHand() {
    const t = this.table;
    if (!this.running || this.paused || this.timers.nextHand) return;
    if (t.hand && !t.hand.ended) return;
    if (!t.canStartHand()) {
      // All but one player is sitting out (or gone): clear the felt and wait.
      if (t.hand) {
        t.hand = null;
        this.touch();
      }
      return;
    }
    const plan = this.nextHandPlan();

    // First time someone is dealt a game: wait for them to read the rules.
    const waiting = new Set(
      t.eligibleSeats()
        .map((i) => t.seats[i].playerId)
        .filter((id) => this.isConnected(id) && !this.people.get(id)?.rulesSeen.has(plan.variant)),
    );
    if (waiting.size) {
      if (this.rulesGate?.variant !== plan.variant) {
        clearTimeout(this.timers.rules);
        this.rulesGate = { variant: plan.variant, waiting };
        this.timers.rules = setTimeout(() => {
          this.rulesGate = null;
          this.forceStart = true;
          this.maybeStartHand();
        }, RULES_WAIT_MS);
        this.touch();
        return;
      }
      if (!this.forceStart) {
        this.rulesGate.waiting = waiting;
        return;
      }
    }
    clearTimeout(this.timers.rules);
    this.rulesGate = null;
    this.forceStart = false;

    // Bomb pots and games with an automatic ante: everyone gets 5 seconds to
    // opt in. No answer means you sit that hand out.
    let only = null;
    let variant = plan.variant;
    let bomb = plan.bomb;
    if (bomb || OPT_IN_KINDS.has(VARIANTS[variant].kind)) {
      const key = `${t.handNumber}-${variant}-${bomb}`;
      if (!this.optIn || this.optIn.key !== key) {
        clearTimeout(this.timers.optIn);
        const seats = t.eligibleSeats();
        this.optIn = {
          key,
          variant,
          bomb,
          waiting: new Set(seats.map((i) => t.seats[i].playerId).filter((id) => this.isConnected(id))),
          yes: new Set(),
          deadline: this.now() + OPT_IN_MS,
          done: false,
        };
        this.timers.optIn = setTimeout(() => {
          if (this.optIn?.key !== key) return;
          this.optIn.done = true;
          this.maybeStartHand();
          this.touch();
        }, OPT_IN_MS);
        this.touch();
        if (this.optIn.waiting.size) return;
      }
      if (!this.optIn.done && this.optIn.waiting.size > 0) return;
      clearTimeout(this.timers.optIn);
      const yes = new Set([...this.optIn.yes].filter((i) => t.seats[i] && t.eligibleSeats().includes(i)));
      this.optIn = null;
      const what = bomb ? 'bomb pot' : VARIANTS[variant].name;
      if (yes.size >= 2) {
        only = yes;
        const out = t.eligibleSeats().filter((i) => !yes.has(i)).map((i) => t.seats[i].name);
        if (out.length) this.system(`${out.join(', ')} sit${out.length === 1 ? 's' : ''} out the ${what}`);
      } else if (bomb) {
        bomb = false;
        this.system('Not enough players opted in, so this is a regular hand instead of a bomb pot');
      } else {
        variant = DEFAULT_VARIANT;
        this.system(`Not enough players opted in to ${VARIANTS[plan.variant].name}, so this hand is ${VARIANTS[DEFAULT_VARIANT].name}`);
      }
    }

    t.startHand({ variant, bomb, only });
    if (plan.chooser !== -1 && t.seats[plan.chooser]) {
      // Keep the dealer's game preference. A bomb pot is for one deal only.
      t.seats[plan.chooser].bomb = false;
    }
    if (t.hand.note) this.system(t.hand.note);
    for (const i of t.hand.players.keys()) if (t.seats[i]) t.seats[i].straddleNext = false;
    this.afterTableChange();
  }

  checkRulesGate() {
    if (this.rulesGate && this.rulesGate.waiting.size === 0) {
      clearTimeout(this.timers.rules);
      this.rulesGate = null;
      this.maybeStartHand();
    }
  }

  // Charge the time bank for whoever just used it.
  settleTimeBank() {
    const b = this.bankInUse;
    if (!b) return;
    const s = this.table.seats[b.seat];
    if (s) s.timeBank = Math.max(0, Math.round(b.bank - (this.now() - b.start) / 1000));
    this.bankInUse = null;
  }

  // Call after anything that can move the hand forward.
  afterTableChange() {
    const t = this.table;
    const h = t.hand;
    clearTimeout(this.timers.action);
    this.timers.action = null;
    this.actionDeadline = null;
    this.settleTimeBank();

    if (h?.phase === 'runVote') {
      // Never extend the deadline for an answer or a reconnect.
      h.voteDeadline ??= this.now() + RUN_VOTE_MS;
      if (!this.paused) {
        this.timers.action = setTimeout(() => {
          if (t.hand !== h || h.phase !== 'runVote') return;
          t.resolveRunVote(false);
          this.afterTableChange();
        }, Math.max(0, h.voteDeadline - this.now()));
      }
    } else if (h && !h.ended && h.phase === 'discard') {
      const ms = this.settings.actionSeconds * 1000;
      const key = `${h.number}-${h.street}-discard`;
      this.actionDeadline = this.now() + ms;
      this.timers.action = setTimeout(() => {
        if (t.hand !== h || h.ended || h.phase !== 'discard' || `${h.number}-${h.street}-discard` !== key) return;
        for (const seat of [...h.pendingDiscard]) if (!h.ended && h.phase === 'discard') t.autoDiscard(seat);
        this.afterTableChange();
      }, ms);
    } else if (h && !h.ended && h.toAct !== -1) {
      const seat = h.toAct;
      const token = h.log.length;
      const ms = this.settings.actionSeconds * 1000;
      this.actionDeadline = this.now() + ms;
      this.timers.action = setTimeout(() => this.onTimeout(seat, h, token), ms);
    } else if (h && h.ended && !h.archived) {
      h.archived = true;
      this.history.push({ number: h.number, log: h.log.slice(), endedAt: h.endedAt });
      if (this.history.length > 200) this.history.shift();
      if (h.results.bounty) this.system(`${t.seats[h.results.bounty.seat]?.name || 'A player'} won with 7-2 and collects ${t.money(h.results.bounty.amount)}`);
      // Time banks fill back up every few hands a player is dealt in.
      for (const i of h.players?.keys?.() || []) {
        const s = t.seats[i];
        if (!s) continue;
        s.bankHands = (s.bankHands || 0) + 1;
        if (s.bankHands >= this.settings.timeBankHands) {
          s.bankHands = 0;
          s.timeBank = this.settings.timeBank;
        }
      }
      // Players who ran out of chips sit out until they add more.
      t.seats.forEach((s) => {
        if (s && s.stack === 0) {
          s.sittingOut = true;
          s.bustedOut = true;
        }
      });
      if (this.stopping) {
        this.stopping = false;
        this.running = false;
        this.system('The game is stopped. The host can deal again any time.');
      }
      // Same pause whether or not another hand can start; then deal or clear.
      const delay = h.results.showdown ? SHOWDOWN_DELAY_MS : NEXT_HAND_DELAY_MS;
      this.timers.nextHand = setTimeout(() => {
        this.timers.nextHand = null;
        if (this.running) this.maybeStartHand();
        else if (!t.canStartHand() && t.hand?.ended) t.hand = null;
        this.touch();
      }, delay);
    }
    this.touch();
  }

  onTimeout(seat, hand, token) {
    const t = this.table;
    if (t.hand !== hand || hand.ended || hand.toAct !== seat || hand.log.length !== token) return;
    const s = t.seats[seat];
    if (s && s.timeBank > 0 && !this.bankInUse) {
      // Normal clock is out: start using the time bank.
      this.bankInUse = { seat, start: this.now(), bank: s.timeBank };
      this.actionDeadline = this.now() + s.timeBank * 1000;
      this.timers.action = setTimeout(() => {
        if (t.hand !== hand || hand.ended || hand.toAct !== seat || hand.log.length !== token) return;
        this.bankInUse = null;
        s.timeBank = 0;
        this.timeOut(seat);
      }, s.timeBank * 1000);
      this.touch();
      return;
    }
    this.timeOut(seat);
  }

  timeOut(seat) {
    const t = this.table;
    const legal = t.legalActions(seat);
    t.autoAct(seat);
    if (legal && !legal.canCheck) {
      const s = t.seats[seat];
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
    const plan = !live ? this.nextHandPlan() : null;
    const seats = [];
    for (let i = 0; i < t.config.maxSeats; i++) {
      const s = t.seats[i];
      if (!s) {
        seats.push({ index: i, empty: true, requested: [...this.requests.values()].some((r) => r.seat === i) });
        continue;
      }
      const hp = h?.players.get(i);
      let cards = null;
      if (hp) {
        const shown = h.ended && h.results?.shown[i];
        const revealed = h.revealed && !hp.folded; // all-in and nobody can bet: cards face up
        if (h.variant.kind) {
          // Sheets and Blackjack are played face up; the dealer's hole card waits.
          const hidden = h.side.kind === 'blackjack' && i === h.side.banker && !h.side.revealed;
          if (h.side.kind === 'guts') cards = i === mySeat || hp.shownDeal ? hp.hole : hp.hole.map(() => null);
          else cards = hp.hole.map((c, j) => (hidden && j === 1 ? null : c));
        } else if (i === mySeat || shown || revealed) cards = hp.hole;
        else if (hp.folded && h.variant.naked) cards = hp.hole; // Naked Hold'em: folds are face up
        else if (!hp.folded) cards = hp.hole.map((c, j) => (j === hp.exposed ? c : null)); // face down, Pirate shows one
      }
      seats.push({
        index: i,
        playerId: s.playerId,
        name: s.name,
        back: this.people.get(s.playerId)?.back || '',
        stack: s.stack,
        pendingChips: s.pendingChips,
        chipOps: s.chipOps || [],
        sittingOut: s.sittingOut,
        connected: this.isConnected(s.playerId),
        isHost: s.playerId === this.hostId,
        inHand: Boolean(hp),
        folded: Boolean(hp?.folded),
        allIn: Boolean(hp?.allIn),
        bet: live ? hp?.streetBet || 0 : 0,
        lastAction: live ? hp?.lastAction || null : null,
        discarding: Boolean(live && h.phase === 'discard' && h.pendingDiscard.has(i)),
        straddleNext: s.straddleNext,
        timeBank: s.timeBank ?? 0,
        choice: s.choice,
        bombChoice: Boolean(s.bomb),
        cards,
        exposed: hp?.exposed ?? null,
      });
    }

    let hand = null;
    if (h) {
      let streetBets = 0;
      if (live) for (const p of h.players.values()) streetBets += p.streetBet;
      hand = {
        number: h.number,
        variant: h.variantId,
        bomb: h.bomb,
        street: h.street,
        phase: h.phase,
        board: h.boards[0],
        boards: h.boards,
        burns: h.variant.naked ? h.burns : null,
        side: h.side ? sideView(h) : null,
        button: h.button,
        sb: h.sb,
        bb: h.bb,
        straddle: h.straddle,
        pot: live ? t.potTotal() - streetBets : 0,
        totalPot: live ? t.potTotal() : 0,
        toAct: live ? h.toAct : -1,
        actionDeadline: live ? this.actionDeadline : null,
        usingTimeBank: Boolean(live && this.bankInUse && this.bankInUse.seat === h.toAct),
        bankSeconds: live && this.bankInUse ? this.bankInUse.bank : 0,
        currentBet: live ? h.currentBet : 0,
        ended: h.ended,
        results: h.ended ? h.results : null,
        log: h.log,
        smallBlind: h.cfg.smallBlind,
        bigBlind: h.cfg.bigBlind,
      };
    }

    const isHost = publicId === this.hostId;
    const me = this.people.get(publicId);
    const myRequest = this.requests.get(publicId);
    const gate = this.rulesGate;
    const chooserSeat = plan && plan.chooser !== -1 ? t.seats[plan.chooser] : null;
    return {
      id: this.id,
      name: this.name,
      you: { id: publicId, name: me?.name, seat: mySeat, isHost, rulesSeen: [...(me?.rulesSeen || [])] },
      hostId: this.hostId,
      running: this.running,
      paused: Boolean(this.paused),
      stopping: Boolean(this.stopping),
      waitingForPlayers: this.running && !live && !this.timers.nextHand && !t.canStartHand(),
      config: t.config,
      settings: this.settings,
      seats,
      hand,
      legal: mySeat !== -1 && !this.paused ? t.legalActions(mySeat) : null,
      nextGame: plan && {
        variant: plan.variant,
        bomb: plan.bomb,
        chooserSeat: plan.chooser,
        chooserName: chooserSeat?.name || null,
      },
      rulesPrompt: gate && gate.waiting.has(publicId) ? gate.variant : null,
      runVote: !this.paused && h?.pendingVotes?.has(mySeat) ? { deadline: h.voteDeadline, number: h.number } : null,
      optIn: this.optIn && {
        variant: this.optIn.variant,
        bomb: this.optIn.bomb,
        deadline: this.optIn.deadline,
        asked: this.optIn.waiting.has(publicId),
        joined: mySeat !== -1 && this.optIn.yes.has(mySeat),
        cost: this.optIn.bomb ? t.config.bombPotBB * t.config.bigBlind : t.config.ante > 0 ? t.config.ante : t.config.bigBlind,
        inCount: this.optIn.yes.size,
      },
      waitingOnRules: gate ? [...gate.waiting].map((id) => this.people.get(id)?.name).filter(Boolean) : [],
      requests: isHost ? [...this.requests.entries()].map(([id, r]) => ({ id, ...r })) : [],
      myRequest: myRequest ? { seat: myRequest.seat, buyIn: myRequest.buyIn } : null,
      chat: this.chat.slice(-50),
      spectators: [...this.people.entries()]
        .filter(([id, p]) => p.sockets.size && t.seatOf(id) === -1)
        .map(([id, p]) => ({ id, name: p.name })),
      handCount: this.history.length,
      serverNow: this.now(),
    };
  }
}

export function variantList() {
  return Object.entries(VARIANTS).map(([id, v]) => ({ id, ...v, maxPlayers: maxPlayersFor(id) }));
}

// What everyone may see of a Sheets or Blackjack game.
const bjTotalOf = (cards) => bjTotalRaw(cards).total;

function sideView(h) {
  const s = h.side;
  if (s.kind === 'sheets') {
    return { kind: 'sheets', pot: s.pot, ante: s.ante, last: s.last, round: Math.min(3, Math.floor((s.turns - 1) / s.order.length) + 1) };
  }
  if (s.kind === 'guts') return { kind: 'guts', pot: s.pot, deal: s.deal, cap: s.cap, last: s.last };
  const totals = {};
  for (const seat of s.order) {
    const p = h.players.get(seat);
    if (p.hole.length) totals[seat] = bjTotalOf(p.hole);
  }
  if (s.revealed) totals[s.banker] = bjTotalOf(s.dealer);
  return { kind: 'blackjack', banker: s.banker, phase: s.phase, cap: s.cap, revealed: s.revealed, totals, outcomes: s.outcomes };
}
