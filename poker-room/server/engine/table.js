import { makeDeck, shuffle, suitOf } from './cards.js';

const isRed = (card) => card && (suitOf(card) === 'h' || suitOf(card) === 'd');
import { bestHigh, bestLow } from './evaluator.js';
import { VARIANTS, DEFAULT_VARIANT, maxPlayersFor } from './variants.js';
import { startSideGame, sideLegal, sideAct, sideAuto, sideLeave, sidePot } from './sidegames.js';

const STREETS = ['preflop', 'flop', 'turn', 'river'];
// Discard rounds of a variant: one ({ discard }) or several ({ discards: [] }).
const discardsOf = (v) => v.discards || (v.discard ? [v.discard] : []);
const BOARD_SIZE = { preflop: 0, flop: 3, turn: 4, river: 5 };
export const MAX_SEATS = 9;

export const DEFAULT_CONFIG = {
  variant: DEFAULT_VARIANT,
  dealersChoice: true, // player left of the big blind picks the game
  smallBlind: 1,
  bigBlind: 2,
  ante: 0,
  straddle: false, // UTG may post a 2x big blind straddle
  maxSeats: 9,
  minBuyIn: 40,
  maxBuyIn: 400,
  runItTwice: false, // ask remaining players before dealing two boards
  bombPotEvery: 0, // every N hands (0 = off)
  bombPotBB: 2, // each player puts in this many big blinds
  bombPotDoubleBoard: false,
  cents: false, // amounts are in cents: 25 means 0.25
  sevenDeuce: 0, // bounty in chips from each dealt player for winning with 7-2 offsuit (0 = off)
};

/**
 * One poker table. Pure game logic: no sockets and no timers. The room layer
 * calls sit/stand/startHand/act and reads state back out.
 *
 * Chips are integers. A seat's `stack` is what is behind; chips in front of a
 * player during a hand live in hand.players[seat].streetBet / totalBet.
 */
export class Table {
  constructor(config = {}, { rng } = {}) {
    this.rng = rng;
    this.config = { ...DEFAULT_CONFIG };
    this.seats = Array(MAX_SEATS).fill(null);
    this.button = -1;
    this.hand = null;
    this.handNumber = 0;
    this.updateConfig(config);
  }

  get variant() {
    return VARIANTS[this.config.variant];
  }

  // ---------------------------------------------------------------- seating

  sit(seatIdx, playerId, name, buyIn) {
    if (!(seatIdx >= 0 && seatIdx < this.config.maxSeats)) throw new Error('No such seat');
    if (this.seats[seatIdx]) throw new Error('That seat is taken');
    if (this.seatOf(playerId) !== -1) throw new Error('You are already seated');
    buyIn = Math.floor(buyIn);
    if (!(buyIn >= this.config.minBuyIn && buyIn <= this.config.maxBuyIn)) {
      throw new Error(`Stack must be between ${this.config.minBuyIn} and ${this.config.maxBuyIn}`);
    }
    this.seats[seatIdx] = {
      playerId,
      name,
      stack: buyIn,
      sittingOut: false,
      leaving: false,
      pendingChips: 0,
      buyIns: buyIn,
      straddleNext: false,
      choice: null, // game this player will pick when it's their turn to choose
    };
  }

  seatOf(playerId) {
    return this.seats.findIndex((s) => s && s.playerId === playerId);
  }

  inHand(seatIdx) {
    const hp = this.hand && !this.hand.ended && this.hand.players.get(seatIdx);
    return Boolean(hp && !hp.folded);
  }

  // Leave the table. Folds a live hand first; chips in the pot stay there.
  stand(seatIdx) {
    const seat = this.seats[seatIdx];
    if (!seat) return;
    if (this.inHand(seatIdx)) this.foldOutOfTurn(seatIdx);
    if (this.hand && !this.hand.ended && this.hand.players.has(seatIdx)) {
      seat.leaving = true; // removed once the hand is over
    } else {
      this.seats[seatIdx] = null;
    }
  }

  // Sitting out folds your hand right away.
  setSittingOut(seatIdx, value) {
    const seat = this.seats[seatIdx];
    if (!seat) return;
    seat.sittingOut = Boolean(value);
    if (seat.sittingOut && this.inHand(seatIdx)) this.foldOutOfTurn(seatIdx);
  }

  // Host chip tools: add, remove or set a stack. Right away between hands;
  // for a player in a live hand it happens when the hand ends.
  adjustChips(seatIdx, kind, amount) {
    const seat = this.seats[seatIdx];
    if (!seat) throw new Error('Nobody is in that seat');
    amount = Math.floor(Number(amount));
    if (!(amount >= 0)) throw new Error('Enter an amount');
    if (!['add', 'remove', 'set'].includes(kind)) throw new Error('Add, remove or set');
    const inHand = this.hand && !this.hand.ended && this.hand.players.has(seatIdx);
    if (inHand) {
      seat.chipOps = [...(seat.chipOps || []), { kind, amount }];
      return { pending: true };
    }
    this.applyChipOp(seat, { kind, amount });
    return { pending: false };
  }

  applyChipOp(seat, { kind, amount }) {
    const before = seat.stack;
    if (kind === 'add') seat.stack += amount;
    else if (kind === 'remove') seat.stack = Math.max(0, seat.stack - amount);
    else seat.stack = amount;
    seat.buyIns = (seat.buyIns || 0) + (seat.stack - before);
  }

  // Add chips. Applied right away between hands, otherwise after the hand.
  addChips(seatIdx, amount) {
    const seat = this.seats[seatIdx];
    if (!seat) throw new Error('Not seated');
    amount = Math.floor(amount);
    const inHand = this.hand && !this.hand.ended && this.hand.players.has(seatIdx);
    const current = seat.stack + seat.pendingChips + (inHand ? this.hand.players.get(seatIdx).totalBet : 0);
    const room = this.config.maxBuyIn - current;
    if (!(amount > 0 && amount <= room)) throw new Error(`You can add up to ${Math.max(0, room)} chips`);
    if (inHand) seat.pendingChips += amount;
    else seat.stack += amount;
    seat.buyIns += amount;
  }

  eligibleSeats() {
    const out = [];
    for (let i = 0; i < this.config.maxSeats; i++) {
      const s = this.seats[i];
      if (s && !s.sittingOut && !s.leaving && s.stack > 0) out.push(i);
    }
    return out;
  }

  // ---------------------------------------------------------------- hands

  canStartHand() {
    return (!this.hand || this.hand.ended) && this.eligibleSeats().length >= 2;
  }

  nextEligibleFrom(from, eligible) {
    for (let k = 1; k <= this.config.maxSeats; k++) {
      const i = (from + k) % this.config.maxSeats;
      if (eligible.includes(i)) return i;
    }
    return -1;
  }

  /** Where the button and blinds will be next hand, without changing anything. */
  previewPositions(eligible = this.eligibleSeats()) {
    if (eligible.length < 2) return null;
    const button = this.nextEligibleFrom(this.button < 0 ? this.config.maxSeats - 1 : this.button, eligible);
    let sb;
    let bb;
    if (eligible.length === 2) {
      sb = button; // heads-up: button posts the small blind
      bb = this.nextEligibleFrom(sb, eligible);
    } else {
      sb = this.nextEligibleFrom(button, eligible);
      bb = this.nextEligibleFrom(sb, eligible);
    }
    const utg = this.nextEligibleFrom(bb, eligible); // left of the big blind
    return { button, sb, bb, utg };
  }

  /**
   * Deal a new hand. opts.variant overrides the table game for this hand
   * (dealer's choice); opts.bomb makes it a bomb pot.
   */
  startHand(opts = {}) {
    if (!this.canStartHand()) return false;
    // opts.only: the players who opted in (bomb pots, Sheets, Guts). The
    // button still moves as if everyone were dealt in.
    const allEligible = this.eligibleSeats();
    const eligible = opts.only ? allEligible.filter((i) => opts.only.has(i)) : allEligible;
    if (eligible.length < 2) return false;
    const cfg = { ...this.config };
    const bomb = Boolean(opts.bomb);
    const boardsWanted = bomb && cfg.bombPotDoubleBoard ? 2 : null;

    let variantId = opts.variant && VARIANTS[opts.variant] ? opts.variant : cfg.variant;
    let note = null;
    if (eligible.length > maxPlayersFor(variantId, { boards: boardsWanted || undefined })) {
      note = `${VARIANTS[variantId].name} can't deal ${eligible.length} players, so this hand is ${VARIANTS[DEFAULT_VARIANT].name}`;
      variantId = DEFAULT_VARIANT;
    }
    const v = VARIANTS[variantId];
    const nBoards = boardsWanted || v.boards || 1;

    const pos = this.previewPositions(allEligible);
    this.button = pos.button;
    const { sb, bb } = pos;

    this.handNumber += 1;
    const deck = shuffle(makeDeck({ royal: v.deck === 'royal' }), this.rng);
    const players = new Map();
    for (const i of eligible) {
      players.set(i, {
        seat: i,
        name: this.seats[i].name,
        hole: [],
        discarded: [],
        folded: false,
        allIn: false,
        streetBet: 0,
        totalBet: 0,
        acted: false,
        actedSinceFullRaise: false,
        lastAction: null,
        startStack: this.seats[i].stack,
      });
    }

    this.hand = {
      number: this.handNumber,
      variantId,
      variant: v,
      cfg,
      bomb,
      note,
      deck,
      boards: Array.from({ length: nBoards }, () => []),
      street: 'preflop',
      phase: 'betting', // betting | discard | runVote
      burns: [],
      pendingDiscard: new Set(),
      discardDone: false,
      discardsDone: new Set(),
      curDiscard: null,
      button: this.button,
      sb: bomb ? -1 : sb,
      bb: bomb ? -1 : bb,
      straddle: -1,
      players,
      currentBet: 0,
      minRaise: cfg.bigBlind,
      toAct: -1,
      ended: false,
      results: null,
      log: [],
      startedAt: Date.now(),
    };
    const h = this.hand;
    h.board = h.boards[0];
    h.log.push(`Hand #${h.number}: ${v.name}${bomb ? ' (bomb pot)' : ''} ${this.money(cfg.smallBlind)}/${this.money(cfg.bigBlind)}${cfg.ante ? ` ante ${this.money(cfg.ante)}` : ''}`);
    if (note) h.log.push(note);
    if (v.kind) {
      // Sheets / Blackjack: not poker, run by sidegames.js.
      h.bomb = false;
      startSideGame(this);
      return true;
    }

    const forced = (seatIdx, amount, label, live) => {
      const hp = players.get(seatIdx);
      const seat = this.seats[seatIdx];
      const amt = Math.min(amount, seat.stack);
      seat.stack -= amt;
      if (live) hp.streetBet += amt;
      hp.totalBet += amt;
      if (seat.stack === 0) hp.allIn = true;
      h.log.push(`${hp.name} posts ${label} ${this.money(amt, h.cfg.cents)}${hp.allIn ? ' and is all-in' : ''}`);
      return amt;
    };

    if (bomb) {
      for (const i of eligible) forced(i, cfg.bombPotBB * cfg.bigBlind, 'bomb pot', false);
    } else {
      // Antes go straight into the pot, not into the street bet.
      if (cfg.ante > 0) for (const i of eligible) forced(i, cfg.ante, 'ante', false);
      forced(sb, cfg.smallBlind, 'small blind', true);
      forced(bb, cfg.bigBlind, 'big blind', true);
      h.currentBet = cfg.bigBlind;
      h.minRaise = cfg.bigBlind;
      // Optional UTG straddle: a blind raise to 2x the big blind.
      const utg = pos.utg;
      if (cfg.straddle && eligible.length >= 3 && this.seats[utg].straddleNext && this.seats[utg].stack > 0) {
        const amt = forced(utg, cfg.bigBlind * 2, 'straddle', true);
        h.straddle = utg;
        if (amt > h.currentBet) {
          // The straddle acts as the biggest blind: raises are at least its size.
          h.minRaise = amt;
          h.currentBet = amt;
        }
      }
    }

    // Deal one card at a time starting left of the button.
    const dealOrder = this.clockwiseFrom(this.nextEligibleFrom(this.button, eligible), eligible);
    for (let c = 0; c < v.holeCards; c++) {
      for (const i of dealOrder) players.get(i).hole.push(h.deck.pop());
    }
    // Courchevel: part of the flop shows before anyone bets.
    if (v.preflopBoardCards) {
      h.burns.push(h.deck.pop()); // burn
      for (let c = 0; c < v.preflopBoardCards; c++) h.boards[0].push(h.deck.pop());
    }

    if (this.rig) this.applyRig(this.rig);
    this.rig = null;

    if (bomb) {
      this.endStreet(); // no preflop betting: straight to the flop
    } else {
      this.advance(h.straddle !== -1 ? h.straddle : bb);
    }
    return true;
  }

  /**
   * Testing only: fix the next hand's cards. rig = { holes: { seat: [cards] },
   * board: [up to 5], boards: [[...], [...]] }. Unlisted cards are random.
   * Boards are dealt in order, so a run-it-twice second board comes from
   * boards[1] as well.
   */
  applyRig({ holes = {}, board, boards }) {
    const h = this.hand;
    const want = (boards || [board || []]).map((b) => b.slice());
    const used = new Set([...Object.values(holes).flat(), ...want.flat()]);
    const rest = shuffle(makeDeck({ royal: h.variant.deck === 'royal' }).filter((c) => !used.has(c)), this.rng);
    for (const p of h.players.values()) {
      p.hole = holes[p.seat] ? holes[p.seat].slice() : rest.splice(0, h.variant.holeCards);
    }
    // Courchevel's early card was dealt from the old deck: redo it.
    h.boards[0] = h.boards[0].map((_, k) => want[0][k] || rest.pop());
    h.board = h.boards[0];
    h.deck = rest;
    h.rigBoards = want;
  }

  clockwiseFrom(start, seats) {
    const n = this.config.maxSeats;
    return [...seats].sort((a, b) => ((a - start + n) % n) - ((b - start + n) % n));
  }

  livePlayers() {
    return [...this.hand.players.values()].filter((p) => !p.folded);
  }

  activePlayers() {
    // Live and still holding chips, so able to act.
    return this.livePlayers().filter((p) => !p.allIn);
  }

  needsToAct(p) {
    const h = this.hand;
    if (p.folded || p.allIn) return false;
    if (p.streetBet < h.currentBet) return true;
    return !p.acted && this.activePlayers().length >= 2;
  }

  nextToAct(fromSeat) {
    const n = this.config.maxSeats;
    for (let k = 1; k <= n; k++) {
      const i = (fromSeat + k) % n;
      const p = this.hand.players.get(i);
      if (p && this.needsToAct(p)) return i;
    }
    return -1;
  }

  mustExpose(p) {
    const h = this.hand;
    return Boolean(h.variant.expose && h.street === 'preflop' && !h.bomb && !p.folded && p.exposed == null);
  }

  potTotal() {
    if (this.hand.variant.kind) return sidePot(this.hand);
    let t = 0;
    for (const p of this.hand.players.values()) t += p.totalBet;
    return t;
  }

  /**
   * What this player may do right now: a betting decision when it's their
   * turn, or a discard during a Pineapple-style discard round.
   *
   * Bet sizes are "raise to" totals. Pot-fraction sizes count the call first:
   * a pot-size raise is call, then raise by the pot after that call.
   */
  legalActions(seatIdx) {
    const h = this.hand;
    if (!h || h.ended) return null;
    if (h.variant.kind) return sideLegal(this, seatIdx);
    if (h.phase === 'discard') {
      if (!h.pendingDiscard.has(seatIdx)) return null;
      return { seat: seatIdx, discard: h.curDiscard.count, hole: h.players.get(seatIdx).hole };
    }
    if (h.toAct !== seatIdx) return null;
    const p = h.players.get(seatIdx);
    const stack = this.seats[seatIdx].stack;
    const toCall = Math.max(0, h.currentBet - p.streetBet);
    const callAmount = Math.min(toCall, stack);
    const out = {
      seat: seatIdx,
      canFold: true,
      canCheck: toCall === 0,
      canCall: toCall > 0,
      callAmount,
      canRaise: false,
      minRaiseTo: 0,
      maxRaiseTo: 0,
      isBet: h.currentBet === 0,
      structure: h.variant.structure,
      pot: this.potTotal(),
      sizes: [],
    };
    // Pirate Poker: show one card on your first preflop action.
    if (this.mustExpose(p)) {
      out.mustExpose = true;
      out.hole = p.hole;
    }

    const othersCanRespond = this.activePlayers().some((o) => o.seat !== seatIdx);
    if (stack > toCall && !p.actedSinceFullRaise && othersCanRespond) {
      const allInTo = p.streetBet + stack;
      const potAfterCall = this.potTotal() + toCall;
      const potTo = h.currentBet + potAfterCall;
      let minTo = h.currentBet + Math.max(h.minRaise, h.cfg.bigBlind);
      let maxTo = h.variant.structure === 'pl' ? potTo : allInTo;
      maxTo = Math.min(maxTo, allInTo);
      minTo = Math.min(minTo, maxTo);
      out.canRaise = true;
      out.minRaiseTo = minTo;
      out.maxRaiseTo = maxTo;
      out.potRaiseTo = Math.min(allInTo, potTo);

      // Preset sizes, computed here so every screen shows the same numbers.
      const add = (label, to) => {
        const v = Math.round(Math.min(maxTo, Math.max(minTo, to)));
        // Keep every fraction button, even when two land on the same chips,
        // so ½ never vanishes just because it equals the minimum.
        out.sizes.push({ label, to: v });
      };
      add('Min', minTo);
      for (const [label, f] of [['⅓', 1 / 3], ['½', 1 / 2], ['⅔', 2 / 3], ['¾', 3 / 4], ['Pot', 1]]) {
        add(label, h.currentBet + f * potAfterCall);
      }
      if (h.variant.structure === 'nl') add('All in', allInTo);
    }
    return out;
  }

  /**
   * Apply an action. Betting: fold | check | call | raise | bet | allin, from
   * the player to act; for raise, `amount` is the total street bet ("raise
   * to"). Discard rounds: action 'discard' with `amount` = the cards to throw.
   */
  act(seatIdx, action, amount) {
    const h = this.hand;
    if (!h || h.ended) throw new Error('No hand in progress');
    if (h.variant.kind) return sideAct(this, seatIdx, String(action), amount);
    if (h.phase === 'discard') {
      if (action === 'fold') return this.foldOutOfTurn(seatIdx);
      if (action !== 'discard') throw new Error('Choose cards to discard first');
      return this.discard(seatIdx, amount);
    }
    const legal = this.legalActions(seatIdx);
    if (!legal) throw new Error('It is not your turn');
    const p = h.players.get(seatIdx);
    const seat = this.seats[seatIdx];
    if (action === 'expose') {
      if (!legal.mustExpose) throw new Error('Nothing to show');
      const card = Array.isArray(amount) ? amount[0] : amount;
      const idx = p.hole.indexOf(card);
      if (idx === -1) throw new Error('Pick one of your cards');
      p.exposed = idx;
      h.log.push(`${p.name} shows ${card}`);
      return; // still their turn
    }
    if (legal.mustExpose && action !== 'fold') throw new Error('Show one card first');
    if (action === 'bet') action = 'raise';
    if (action === 'allin') {
      if (legal.canRaise && legal.maxRaiseTo === p.streetBet + seat.stack) {
        action = 'raise';
        amount = legal.maxRaiseTo;
      } else action = legal.canCall ? 'call' : 'check';
    }

    switch (action) {
      case 'fold':
        p.folded = true;
        p.lastAction = 'fold';
        h.log.push(`${p.name} folds`);
        break;
      case 'check':
        if (!legal.canCheck) throw new Error('You cannot check');
        p.lastAction = 'check';
        h.log.push(`${p.name} checks`);
        break;
      case 'call':
        if (!legal.canCall) throw new Error('Nothing to call');
        this.putIn(p, legal.callAmount);
        p.lastAction = 'call';
        h.log.push(`${p.name} calls ${this.money(legal.callAmount, h.cfg.cents)}${p.allIn ? ' and is all-in' : ''}`);
        break;
      case 'raise': {
        if (!legal.canRaise) throw new Error('You cannot raise');
        amount = Math.floor(Number(amount));
        if (!Number.isFinite(amount) || amount < legal.minRaiseTo || amount > legal.maxRaiseTo) {
          throw new Error(`Raise must be between ${legal.minRaiseTo} and ${legal.maxRaiseTo}`);
        }
        const wasBet = h.currentBet === 0;
        const increment = amount - h.currentBet;
        this.putIn(p, amount - p.streetBet);
        if (increment >= h.minRaise) {
          // A full raise reopens betting for everyone else.
          h.minRaise = increment;
          for (const o of h.players.values()) if (o !== p) o.actedSinceFullRaise = false;
        }
        h.currentBet = Math.max(h.currentBet, amount);
        p.lastAction = wasBet ? 'bet' : 'raise';
        h.log.push(`${p.name} ${wasBet ? 'bets' : 'raises to'} ${this.money(amount, h.cfg.cents)}${p.allIn ? ' and is all-in' : ''}`);
        break;
      }
      default:
        throw new Error(`Unknown action ${action}`);
    }
    p.acted = true;
    p.actedSinceFullRaise = true;
    this.advance(seatIdx);
  }

  putIn(p, amount) {
    const seat = this.seats[p.seat];
    const amt = Math.min(amount, seat.stack);
    seat.stack -= amt;
    p.streetBet += amt;
    p.totalBet += amt;
    if (seat.stack === 0) p.allIn = true;
  }

  discard(seatIdx, cards) {
    const h = this.hand;
    if (!h.pendingDiscard.has(seatIdx)) throw new Error('Nothing to discard');
    const p = h.players.get(seatIdx);
    const n = h.curDiscard.count;
    cards = Array.isArray(cards) ? cards.map(String) : [];
    if (cards.length !== n || new Set(cards).size !== n || !cards.every((c) => p.hole.includes(c))) {
      throw new Error(`Pick ${n} of your cards to throw away`);
    }
    p.hole = p.hole.filter((c) => !cards.includes(c));
    p.discarded.push(...cards);
    h.pendingDiscard.delete(seatIdx);
    if (h.pendingDiscard.size === 0) this.finishDiscard();
  }

  // Timeout or disconnect during a discard round: throw away the last cards.
  autoDiscard(seatIdx) {
    const p = this.hand.players.get(seatIdx);
    this.discard(seatIdx, p.hole.slice(-this.hand.curDiscard.count));
  }

  finishDiscard() {
    const h = this.hand;
    h.phase = 'betting';
    h.discardsDone.add(h.street);
    h.discardDone = discardsOf(h.variant).every((d) => h.discardsDone.has(d.after));
    h.log.push('Everyone has discarded');
    this.endStreet();
  }

  // Fold a player who isn't necessarily the one to act (leaving, sitting out).
  foldOutOfTurn(seatIdx) {
    const h = this.hand;
    if (h.variant.kind) return sideLeave(this, seatIdx);
    const p = h.players.get(seatIdx);
    if (!p || p.folded) return;
    // Betting is locked. Leaving must not forfeit an all-in pot.
    if (h.phase === 'runVote') return this.resolveRunVote(false);
    if (h.phase === 'betting' && h.toAct === seatIdx) {
      this.act(seatIdx, 'fold');
      return;
    }
    p.folded = true;
    p.lastAction = 'fold';
    h.log.push(`${p.name} folds`);
    if (this.livePlayers().length === 1) {
      this.finish();
      return;
    }
    if (h.phase === 'discard' && h.pendingDiscard.delete(seatIdx) && h.pendingDiscard.size === 0) {
      this.finishDiscard();
    }
  }

  // Timeout: check if free, otherwise fold. Discard rounds discard for you.
  autoAct(seatIdx) {
    if (this.hand?.variant.kind) return sideAuto(this, seatIdx);
    const legal = this.legalActions(seatIdx);
    if (!legal) return;
    if (legal.discard) return this.autoDiscard(seatIdx);
    if (legal.mustExpose && legal.canCheck) this.act(seatIdx, 'expose', legal.hole[0]);
    this.act(seatIdx, legal.canCheck ? 'check' : 'fold');
  }

  advance(fromSeat) {
    const h = this.hand;
    if (this.livePlayers().length === 1) {
      this.finish();
      return;
    }
    const next = this.nextToAct(fromSeat);
    if (next !== -1) {
      h.toAct = next;
      return;
    }
    this.endStreet();
  }

  dealStreet(street) {
    const h = this.hand;
    if (street === 'river' && h.variant.personalRiver) {
      // Rivers: each live player gets their own river as a hole card.
      h.burns.push(h.deck.pop());
      for (const p of this.livePlayers()) p.hole.push(h.deck.pop());
      h.log.push('*** RIVER *** everyone still in gets their own river card');
      return;
    }
    const sizes = h.variant.boardSizes || BOARD_SIZE;
    for (const board of h.boards) {
      const need = sizes[street] - board.length;
      if (need <= 0) continue;
      h.burns.push(h.deck.pop()); // burn
      const b = h.boards.indexOf(board);
      for (let c = 0; c < need; c++) board.push(h.rigBoards?.[b]?.[board.length] || h.deck.pop());
      // Red River: a red river card brings another river, until one is black.
      if (street === 'river' && h.variant.redRiver) {
        while (isRed(board[board.length - 1]) && h.deck.length > 0) {
          board.push(h.rigBoards?.[b]?.[board.length] || h.deck.pop());
        }
      }
    }
    h.log.push(`*** ${street.toUpperCase()} *** ${h.boards.map((b) => `[${b.join(' ')}]`).join(' ')}`);
  }

  endStreet() {
    const h = this.hand;
    h.toAct = -1;
    for (;;) {
      for (const p of h.players.values()) {
        p.streetBet = 0;
        p.acted = false;
        p.actedSinceFullRaise = false;
        if (!p.folded) p.lastAction = null;
      }
      h.currentBet = 0;

      // Pineapple-style games: everyone discards once this street's betting is done.
      const d = discardsOf(h.variant).find((x) => x.after === h.street);
      if (d && !h.discardsDone.has(h.street)) {
        h.curDiscard = d;
        h.phase = 'discard';
        h.pendingDiscard = new Set(this.livePlayers().map((p) => p.seat));
        h.log.push(`Discard ${d.count} card${d.count > 1 ? 's' : ''}`);
        return;
      }

      const idx = STREETS.indexOf(h.street);
      if (idx === STREETS.length - 1) {
        this.finish();
        return;
      }

      const canBet = this.activePlayers().length >= 2;
      if (!canBet && !h.runout) {
        h.runout = true;
        // Show everyone's cards once nobody can bet any more.
        h.revealed = true;
        if (this.offerRunVote()) return;
      }

      h.street = STREETS[idx + 1];
      h.minRaise = h.cfg.bigBlind;
      this.dealStreet(h.street);

      if (canBet) {
        const next = this.nextToAct(h.button);
        if (next !== -1) {
          h.toAct = next;
          return;
        }
      }
    }
  }

  offerRunVote() {
    const h = this.hand;
    if (!h.cfg.runItTwice || h.boards.length !== 1 || h.street === 'river' || h.variant.noRunItTwice) return false;
    if (discardsOf(h.variant).length && !h.discardDone) return false;
    const common = h.boards[0].slice();
    const need = (5 - common.length) * 2 + 3 * 2;
    if (h.deck.length < need) return false;
    h.phase = 'runVote';
    h.pendingVotes = new Set(this.livePlayers().map((p) => p.seat));
    return true;
  }

  voteRunTwice(seat, yes) {
    const h = this.hand;
    if (h?.phase !== 'runVote' || !h.pendingVotes.delete(seat)) return;
    if (!yes || !h.pendingVotes.size) this.resolveRunVote(yes);
  }

  resolveRunVote(twice) {
    const h = this.hand;
    if (h?.phase !== 'runVote') return;
    h.phase = 'betting';
    h.pendingVotes = null;
    if (!twice) return this.endStreet(); // runout already set, so no second vote
    h.boards.push(h.boards[0].slice());
    h.runItTwice = true;
    h.log.push('Running it twice');
    for (let i = STREETS.indexOf(h.street) + 1; i < STREETS.length; i++) this.dealStreet(STREETS[i]);
    h.street = 'river';
    this.finish();
  }

  /**
   * Split total contributions into main and side pots. Each pot lists the
   * live players who can win it. Chips one player put in beyond what anyone
   * else matched (folded players included) come back as an uncalled bet,
   * listed last with `uncalled: true`.
   */
  computePots() {
    const h = this.hand;
    const all = [...h.players.values()];
    const contrib = new Map(all.map((p) => [p.seat, p.totalBet]));

    let uncalled = null;
    const sorted = [...all].sort((a, b) => b.totalBet - a.totalBet);
    if (sorted.length > 1 && sorted[0].totalBet > sorted[1].totalBet) {
      const top = sorted[0];
      const amount = top.totalBet - sorted[1].totalBet;
      contrib.set(top.seat, sorted[1].totalBet);
      uncalled = { amount, eligible: [top.seat], uncalled: true };
    }

    const live = all.filter((p) => !p.folded);
    const levels = [...new Set(live.map((p) => contrib.get(p.seat)))].sort((a, b) => a - b);
    const pots = [];
    let prev = 0;
    for (const level of levels) {
      let amount = 0;
      for (const p of all) amount += Math.max(0, Math.min(contrib.get(p.seat), level) - prev);
      const eligible = live.filter((p) => contrib.get(p.seat) >= level).map((p) => p.seat);
      if (amount > 0) pots.push({ amount, eligible });
      prev = level;
    }
    // Chips from folded players above the top live level join the last pot.
    let extra = 0;
    for (const p of all) extra += Math.max(0, contrib.get(p.seat) - prev);
    if (extra && pots.length) pots[pots.length - 1].amount += extra;
    if (uncalled) pots.push(uncalled);
    return pots;
  }

  // Seats in payout order: first seat left of the button gets odd chips.
  oddChipOrder(seats) {
    return this.clockwiseFrom((this.hand.button + 1) % this.config.maxSeats, seats);
  }

  split(amount, winners) {
    const order = this.oddChipOrder(winners);
    const base = Math.floor(amount / order.length);
    let rem = amount - base * order.length;
    return order.map((seat) => {
      const extra = rem > 0 ? 1 : 0;
      rem -= extra;
      return { seat, amount: base + extra };
    });
  }

  finish() {
    const h = this.hand;
    h.toAct = -1;
    h.phase = 'betting';
    const live = this.livePlayers();
    const pots = this.computePots();
    const payouts = new Map();
    const pay = (seat, amt) => payouts.set(seat, (payouts.get(seat) || 0) + amt);
    const potResults = [];
    const shown = {};
    const showdown = live.length > 1;
    const nBoards = h.boards.length;

    if (showdown) {
      const opts = { use: h.variant.use, family: h.variant.family, lines: h.variant.lines, boardSets: h.variant.boardSets };
      // evals[seat][board] = { hi, lo }
      const evals = new Map();
      for (const p of live) {
        const perBoard = h.boards.map((board) => ({
          hi: bestHigh(p.hole, board, opts),
          lo: h.variant.hiLo ? bestLow(p.hole, board, opts) : null,
        }));
        evals.set(p.seat, perBoard);
        shown[p.seat] = {
          hole: p.hole,
          hi: perBoard[0].hi.name,
          hiCards: perBoard[0].hi.cards,
          lo: perBoard[0].lo?.name || null,
          loCards: perBoard[0].lo?.cards || null,
          boards: perBoard.map((e) => ({ hi: e.hi.name, hiCards: e.hi.cards, lo: e.lo?.name || null, loCards: e.lo?.cards || null })),
        };
        h.log.push(`${p.name} shows [${p.hole.join(' ')}] ${perBoard.map((e) => e.hi.name + (e.lo ? `, ${e.lo.name}` : '')).join(' | ')}`);
      }
      let label = 0;
      for (const pot of pots) {
        if (pot.uncalled) {
          pay(pot.eligible[0], pot.amount);
          potResults.push({ label: 'Uncalled bet', amount: pot.amount, winners: [{ seat: pot.eligible[0], amount: pot.amount, side: 'return' }] });
          continue;
        }
        const potLabel = label === 0 ? 'Main pot' : `Side pot ${label}`;
        label += 1;
        if (pot.eligible.length === 1) {
          // Everyone else in this pot folded: won without a showdown.
          pay(pot.eligible[0], pot.amount);
          potResults.push({ label: potLabel, amount: pot.amount, winners: [{ seat: pot.eligible[0], amount: pot.amount, side: 'fold' }] });
          continue;
        }
        // Split between boards; the first board gets any odd chip.
        const perBoard = Math.floor(pot.amount / nBoards);
        const winners = [];
        for (let b = 0; b < nBoards; b++) {
          const share = b === 0 ? pot.amount - perBoard * (nBoards - 1) : perBoard;
          const ev = (s) => evals.get(s)[b];
          const bestHi = Math.max(...pot.eligible.map((s) => ev(s).hi.score));
          const hiWinners = pot.eligible.filter((s) => ev(s).hi.score === bestHi);
          let loWinners = [];
          if (h.variant.hiLo) {
            const withLow = pot.eligible.filter((s) => ev(s).lo);
            if (withLow.length) {
              const bestLo = Math.min(...withLow.map((s) => ev(s).lo.score));
              loWinners = withLow.filter((s) => ev(s).lo.score === bestLo);
            }
          }
          const tag = nBoards > 1 ? { board: b } : {};
          if (loWinners.length) {
            const loHalf = Math.floor(share / 2);
            const hiHalf = share - loHalf; // odd chip goes high
            for (const w of this.split(hiHalf, hiWinners)) winners.push({ ...w, ...tag, side: 'hi', hand: ev(w.seat).hi.name });
            for (const w of this.split(loHalf, loWinners)) winners.push({ ...w, ...tag, side: 'lo', hand: ev(w.seat).lo.name });
          } else {
            for (const w of this.split(share, hiWinners)) winners.push({ ...w, ...tag, side: 'hi', hand: ev(w.seat).hi.name });
          }
        }
        for (const w of winners) pay(w.seat, w.amount);
        potResults.push({ label: potLabel, amount: pot.amount, winners });
      }
    } else {
      const winner = live[0];
      const total = pots.reduce((a, p) => a + p.amount, 0);
      pay(winner.seat, total);
      potResults.push({ label: 'Pot', amount: total, winners: [{ seat: winner.seat, amount: total, side: 'fold' }] });
    }

    for (const [seat, amt] of payouts) {
      this.seats[seat].stack += amt;
      const p = h.players.get(seat);
      const net = amt - p.totalBet;
      h.log.push(`${p.name} collects ${this.money(amt, h.cfg.cents)}${net !== amt ? ` (net ${net >= 0 ? '+' : '-'}${this.money(Math.abs(net), h.cfg.cents)})` : ''}`);
    }

    // 7-2 game: winning a pot with seven-deuce offsuit collects a bounty.
    let bounty = null;
    if (h.cfg.sevenDeuce > 0 && h.variant.holeCards === 2) {
      const winnersInOrder = potResults.flatMap((pr) => pr.winners).filter((w) => w.side !== 'return');
      const w = winnersInOrder.find((x) => {
        const hole = h.players.get(x.seat).hole;
        const ranks = hole.map((c) => c[0]).sort().join('');
        return ranks === '27' && hole[0][1] !== hole[1][1];
      });
      if (w) {
        let total = 0;
        for (const p of h.players.values()) {
          if (p.seat === w.seat) continue;
          const seat = this.seats[p.seat];
          const amt = Math.min(h.cfg.sevenDeuce, seat.stack);
          seat.stack -= amt;
          total += amt;
        }
        this.seats[w.seat].stack += total;
        bounty = { seat: w.seat, amount: total };
        if (!shown[w.seat]) shown[w.seat] = { hole: h.players.get(w.seat).hole, hi: '7-2 offsuit', hiCards: [], lo: null, loCards: null, boards: [] };
        h.log.push(`${h.players.get(w.seat).name} wins with 7-2 and collects a ${this.money(total, h.cfg.cents)} bounty`);
      }
    }

    h.ended = true;
    h.endedAt = Date.now();
    h.results = { pots: potResults, shown, showdown, bounty, runItTwice: Boolean(h.runItTwice) };

    this.housekeeping();
  }

  // Between hands: chips added mid-hand land, leavers' seats free up.
  housekeeping() {
    for (let i = 0; i < this.seats.length; i++) {
      const s = this.seats[i];
      if (!s) continue;
      if (s.pendingChips) {
        s.stack += s.pendingChips;
        s.pendingChips = 0;
      }
      if (s.chipOps?.length) {
        for (const op of s.chipOps) this.applyChipOp(s, op);
        s.chipOps = [];
      }
      if (s.leaving) this.seats[i] = null;
    }
  }

  // Chip amount as people read it: 25 is "0.25" on a cents table.
  money(n, cents = this.config.cents) {
    return cents ? (n / 100).toFixed(2) : String(n);
  }

  // Total chips on the table, for sanity checks.
  chipCount() {
    let t = 0;
    for (const s of this.seats) if (s) t += s.stack + s.pendingChips;
    if (this.hand && !this.hand.ended) t += this.potTotal();
    return t;
  }

  /** Change settings. Game settings apply from the next hand. */
  updateConfig(patch = {}) {
    const next = { ...this.config };
    const ints = ['smallBlind', 'bigBlind', 'ante', 'maxSeats', 'minBuyIn', 'maxBuyIn', 'bombPotEvery', 'bombPotBB', 'sevenDeuce'];
    const bools = ['dealersChoice', 'straddle', 'runItTwice', 'bombPotDoubleBoard', 'cents'];
    for (const k of ints) if (patch[k] !== undefined && patch[k] !== '') next[k] = Math.floor(Number(patch[k]));
    for (const k of bools) if (patch[k] !== undefined) next[k] = Boolean(patch[k]);
    if (patch.variant !== undefined) next.variant = String(patch.variant);
    if (!VARIANTS[next.variant]) throw new Error('Unknown game');
    if (!(next.smallBlind >= 0 && next.bigBlind >= 1 && next.smallBlind <= next.bigBlind)) throw new Error('Check the blinds');
    if (!(next.ante >= 0)) throw new Error('Check the ante');
    if (!(next.minBuyIn >= 1 && next.maxBuyIn >= next.minBuyIn)) throw new Error('Check the buy-in range');
    if (!(next.maxSeats >= 2 && next.maxSeats <= MAX_SEATS)) throw new Error(`Seats must be 2 to ${MAX_SEATS}`);
    if (!(next.bombPotEvery >= 0 && next.bombPotBB >= 1)) throw new Error('Check the bomb pot settings');
    if (!(next.sevenDeuce >= 0)) throw new Error('Check the 7-2 bounty');
    for (let i = next.maxSeats; i < MAX_SEATS; i++) {
      if (this.seats[i]) throw new Error(`Seat ${i + 1} is occupied, so the table can't shrink to ${next.maxSeats} seats`);
    }
    this.config = next;
  }
}
