import { makeDeck, shuffle } from './cards.js';
import { bestHigh, bestLow } from './evaluator.js';
import { VARIANTS, maxSeatsFor } from './variants.js';

const STREETS = ['preflop', 'flop', 'turn', 'river'];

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
    this.config = {
      variant: 'nlhe',
      smallBlind: 1,
      bigBlind: 2,
      ante: 0,
      maxSeats: 9,
      minBuyIn: 40,
      maxBuyIn: 200,
      ...config,
    };
    this.clampSeats();
    this.seats = Array(10).fill(null);
    this.button = -1;
    this.hand = null;
    this.handNumber = 0;
  }

  clampSeats() {
    this.config.maxSeats = Math.max(2, Math.min(this.config.maxSeats, maxSeatsFor(this.config.variant)));
  }

  get variant() {
    return VARIANTS[this.config.variant];
  }

  // ---------------------------------------------------------------- seating

  sit(seatIdx, playerId, name, buyIn) {
    if (seatIdx < 0 || seatIdx >= this.config.maxSeats) throw new Error('No such seat');
    if (this.seats[seatIdx]) throw new Error('Seat is taken');
    if (this.seatOf(playerId) !== -1) throw new Error('You are already seated');
    buyIn = Math.floor(buyIn);
    if (!(buyIn >= this.config.minBuyIn && buyIn <= this.config.maxBuyIn)) {
      throw new Error(`Buy-in must be between ${this.config.minBuyIn} and ${this.config.maxBuyIn}`);
    }
    this.seats[seatIdx] = { playerId, name, stack: buyIn, sittingOut: false, leaving: false, pendingChips: 0, buyIns: buyIn };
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
    if (this.inHand(seatIdx)) {
      this.foldOutOfTurn(seatIdx);
    }
    if (this.hand && !this.hand.ended && this.hand.players.has(seatIdx)) {
      seat.leaving = true; // remove once the hand is over
    } else {
      this.seats[seatIdx] = null;
    }
  }

  setSittingOut(seatIdx, value) {
    const seat = this.seats[seatIdx];
    if (seat) seat.sittingOut = Boolean(value);
  }

  // Add chips. Applied right away between hands, otherwise after the hand.
  addChips(seatIdx, amount) {
    const seat = this.seats[seatIdx];
    if (!seat) throw new Error('Not seated');
    amount = Math.floor(amount);
    const current = seat.stack + seat.pendingChips + (this.hand && !this.hand.ended ? this.hand.players.get(seatIdx)?.totalBet || 0 : 0);
    const room = this.config.maxBuyIn - current;
    if (amount <= 0 || amount > room) throw new Error(`You can add up to ${Math.max(0, room)} chips`);
    if (this.hand && !this.hand.ended && this.hand.players.has(seatIdx)) seat.pendingChips += amount;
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

  startHand() {
    if (!this.canStartHand()) return false;
    const eligible = this.eligibleSeats();
    const v = this.variant;
    const cfg = { ...this.config };

    // Move the button clockwise to the next eligible seat.
    const nextEligible = (from) => {
      for (let k = 1; k <= this.config.maxSeats; k++) {
        const i = (from + k) % this.config.maxSeats;
        if (eligible.includes(i)) return i;
      }
      return -1;
    };
    this.button = nextEligible(this.button < 0 ? this.config.maxSeats - 1 : this.button);

    let sb;
    let bb;
    if (eligible.length === 2) {
      sb = this.button; // heads-up: button posts the small blind
      bb = nextEligible(sb);
    } else {
      sb = nextEligible(this.button);
      bb = nextEligible(sb);
    }

    this.handNumber += 1;
    const deck = shuffle(makeDeck({ shortDeck: v.shortDeck }), this.rng);
    const players = new Map();
    for (const i of eligible) {
      players.set(i, {
        seat: i,
        name: this.seats[i].name,
        hole: [],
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
      variantId: cfg.variant,
      variant: v,
      cfg,
      deck,
      board: [],
      street: 'preflop',
      button: this.button,
      sb,
      bb,
      players,
      order: this.clockwiseFrom(this.button, eligible), // button first
      currentBet: 0,
      minRaise: cfg.bigBlind,
      betsThisStreet: 0,
      toAct: -1,
      ended: false,
      results: null,
      log: [],
      startedAt: Date.now(),
    };
    const h = this.hand;
    h.log.push(`Hand #${h.number}: ${v.name} ${cfg.smallBlind}/${cfg.bigBlind}${cfg.ante ? ` ante ${cfg.ante}` : ''}`);

    // Antes go straight into the pot, not into the street bet.
    if (cfg.ante > 0) {
      for (const i of eligible) {
        const amt = Math.min(cfg.ante, this.seats[i].stack);
        this.seats[i].stack -= amt;
        players.get(i).totalBet += amt;
        if (this.seats[i].stack === 0) players.get(i).allIn = true;
      }
    }
    this.post(sb, cfg.smallBlind, 'small blind');
    this.post(bb, cfg.bigBlind, 'big blind');
    h.currentBet = cfg.bigBlind;
    h.minRaise = cfg.bigBlind;
    h.betsThisStreet = 1;

    // Deal one card at a time starting left of the button.
    const dealOrder = this.clockwiseFrom(nextEligible(this.button), eligible);
    for (let c = 0; c < v.holeCards; c++) {
      for (const i of dealOrder) players.get(i).hole.push(h.deck.pop());
    }

    if (this.rig) this.applyRig(this.rig);
    this.rig = null;

    this.advance(bb);
    return true;
  }

  /**
   * Testing only: fix the next hand's cards. rig = { holes: { seat: [cards] },
   * board: [5 cards] }. Seats not listed get random cards from what's left.
   */
  applyRig({ holes = {}, board = [] }) {
    const h = this.hand;
    const used = new Set([...Object.values(holes).flat(), ...board]);
    let rest = makeDeck({ shortDeck: h.variant.shortDeck }).filter((c) => !used.has(c));
    rest = shuffle(rest, this.rng);
    for (const p of h.players.values()) {
      p.hole = holes[p.seat] ? holes[p.seat].slice() : rest.splice(0, h.variant.holeCards);
    }
    const b = board.slice();
    while (b.length < 5) b.push(rest.pop());
    const burn = () => rest.pop();
    // Cards are popped from the end: burn, flop x3, burn, turn, burn, river.
    const tail = [b[4], burn(), b[3], burn(), b[2], b[1], b[0], burn()];
    h.deck = rest.concat(tail);
  }

  clockwiseFrom(start, seats) {
    const n = this.config.maxSeats;
    return [...seats].sort((a, b) => ((a - start + n) % n) - ((b - start + n) % n));
  }

  post(seatIdx, amount, label) {
    const h = this.hand;
    const hp = h.players.get(seatIdx);
    const seat = this.seats[seatIdx];
    const amt = Math.min(amount, seat.stack);
    seat.stack -= amt;
    hp.streetBet += amt;
    hp.totalBet += amt;
    if (seat.stack === 0) hp.allIn = true;
    h.log.push(`${hp.name} posts ${label} ${amt}${hp.allIn ? ' and is all-in' : ''}`);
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

  potTotal() {
    let t = 0;
    for (const p of this.hand.players.values()) t += p.totalBet;
    return t;
  }

  betSize() {
    const h = this.hand;
    const big = h.street === 'turn' || h.street === 'river';
    return big ? h.cfg.bigBlind * 2 : h.cfg.bigBlind;
  }

  // What the player to act may do right now.
  legalActions(seatIdx) {
    const h = this.hand;
    if (!h || h.ended || h.toAct !== seatIdx) return null;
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
    };

    const othersCanRespond = this.activePlayers().some((o) => o.seat !== seatIdx);
    const capped = h.variant.structure === 'fl' && h.betsThisStreet >= 4;
    if (stack > toCall && !p.actedSinceFullRaise && othersCanRespond && !capped) {
      const allInTo = p.streetBet + stack;
      let minTo;
      let maxTo;
      if (h.variant.structure === 'fl') {
        minTo = maxTo = h.currentBet + this.betSize();
      } else {
        minTo = h.currentBet + Math.max(h.minRaise, h.cfg.bigBlind);
        if (h.variant.structure === 'pl') {
          maxTo = h.currentBet + this.potTotal() + toCall;
        } else {
          maxTo = allInTo;
        }
      }
      maxTo = Math.min(maxTo, allInTo);
      minTo = Math.min(minTo, maxTo);
      out.canRaise = true;
      out.minRaiseTo = minTo;
      out.maxRaiseTo = maxTo;
      out.potRaiseTo = Math.min(allInTo, h.currentBet + this.potTotal() + toCall);
    }
    return out;
  }

  /**
   * Apply an action from the player to act. action: fold | check | call | raise
   * (bet counts as raise). For raise, `amount` is the total the player's
   * street bet becomes ("raise to").
   */
  act(seatIdx, action, amount) {
    const h = this.hand;
    const legal = this.legalActions(seatIdx);
    if (!legal) throw new Error('It is not your turn');
    const p = h.players.get(seatIdx);
    const seat = this.seats[seatIdx];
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
      case 'call': {
        if (!legal.canCall) throw new Error('Nothing to call');
        this.putIn(p, legal.callAmount);
        p.lastAction = 'call';
        h.log.push(`${p.name} calls ${legal.callAmount}${p.allIn ? ' and is all-in' : ''}`);
        break;
      }
      case 'raise': {
        if (!legal.canRaise) throw new Error('You cannot raise');
        amount = Math.floor(Number(amount));
        if (!Number.isFinite(amount) || amount < legal.minRaiseTo || amount > legal.maxRaiseTo) {
          throw new Error(`Raise must be between ${legal.minRaiseTo} and ${legal.maxRaiseTo}`);
        }
        const wasBet = h.currentBet === 0;
        const increment = amount - h.currentBet;
        this.putIn(p, amount - p.streetBet);
        const full = h.variant.structure === 'fl' ? increment >= this.betSize() : increment >= h.minRaise;
        if (full) {
          if (h.variant.structure !== 'fl') h.minRaise = increment;
          h.betsThisStreet += 1;
          for (const o of h.players.values()) if (o !== p) o.actedSinceFullRaise = false;
        }
        h.currentBet = Math.max(h.currentBet, amount);
        p.lastAction = wasBet ? 'bet' : 'raise';
        h.log.push(`${p.name} ${wasBet ? 'bets' : 'raises to'} ${amount}${p.allIn ? ' and is all-in' : ''}`);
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

  // Fold a player who isn't necessarily the one to act (leaving the table).
  foldOutOfTurn(seatIdx) {
    const h = this.hand;
    const p = h.players.get(seatIdx);
    if (!p || p.folded) return;
    if (h.toAct === seatIdx) {
      this.act(seatIdx, 'fold');
      return;
    }
    p.folded = true;
    p.lastAction = 'fold';
    h.log.push(`${p.name} folds`);
    if (this.livePlayers().length === 1) this.finish();
  }

  // Timeout or disconnect: check if free, otherwise fold.
  autoAct(seatIdx) {
    const legal = this.legalActions(seatIdx);
    if (!legal) return;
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

  endStreet() {
    const h = this.hand;
    for (;;) {
      for (const p of h.players.values()) {
        p.streetBet = 0;
        p.acted = false;
        p.actedSinceFullRaise = false;
        if (!p.folded && p.lastAction !== 'fold') p.lastAction = null;
      }
      h.currentBet = 0;
      h.betsThisStreet = 0;

      const idx = STREETS.indexOf(h.street);
      if (idx === STREETS.length - 1) {
        this.finish();
        return;
      }
      h.street = STREETS[idx + 1];
      h.minRaise = h.variant.structure === 'fl' ? this.betSize() : h.cfg.bigBlind;
      const count = h.street === 'flop' ? 3 : 1;
      h.deck.pop(); // burn
      for (let c = 0; c < count; c++) h.board.push(h.deck.pop());
      h.log.push(`*** ${h.street.toUpperCase()} *** [${h.board.join(' ')}]`);

      if (this.activePlayers().length >= 2) {
        const next = this.nextToAct(h.button);
        if (next !== -1) {
          h.toAct = next;
          return;
        }
      }
      // Fewer than two players can bet: run the board out.
      h.runout = true;
    }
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
    const live = this.livePlayers();
    const pots = this.computePots();
    const payouts = new Map();
    const pay = (seat, amt) => payouts.set(seat, (payouts.get(seat) || 0) + amt);
    const potResults = [];
    const shown = {};
    const showdown = live.length > 1;

    if (showdown) {
      const opts = { family: h.variant.family, shortDeck: h.variant.shortDeck };
      const evals = new Map();
      for (const p of live) {
        const hi = bestHigh(p.hole, h.board, opts);
        const lo = h.variant.hiLo ? bestLow(p.hole, h.board, opts) : null;
        evals.set(p.seat, { hi, lo });
        shown[p.seat] = { hole: p.hole, hi: hi.name, hiCards: hi.cards, lo: lo?.name || null, loCards: lo?.cards || null };
        h.log.push(`${p.name} shows [${p.hole.join(' ')}] ${hi.name}${lo ? `, ${lo.name}` : ''}`);
      }
      pots.forEach((pot, idx) => {
        const label = idx === 0 ? 'Main pot' : `Side pot ${idx}`;
        if (pot.uncalled) {
          pay(pot.eligible[0], pot.amount);
          potResults.push({ label: 'Uncalled bet', amount: pot.amount, winners: [{ seat: pot.eligible[0], amount: pot.amount, side: 'return' }] });
          return;
        }
        if (pot.eligible.length === 1) {
          // Everyone else in this pot folded: it's won without a showdown.
          pay(pot.eligible[0], pot.amount);
          potResults.push({ label, amount: pot.amount, winners: [{ seat: pot.eligible[0], amount: pot.amount, side: 'fold' }] });
          return;
        }
        const bestHiScore = Math.max(...pot.eligible.map((s) => evals.get(s).hi.score));
        const hiWinners = pot.eligible.filter((s) => evals.get(s).hi.score === bestHiScore);
        let loWinners = [];
        if (h.variant.hiLo) {
          const withLow = pot.eligible.filter((s) => evals.get(s).lo);
          if (withLow.length) {
            const bestLo = Math.min(...withLow.map((s) => evals.get(s).lo.score));
            loWinners = withLow.filter((s) => evals.get(s).lo.score === bestLo);
          }
        }
        const winners = [];
        if (loWinners.length) {
          const loHalf = Math.floor(pot.amount / 2);
          const hiHalf = pot.amount - loHalf; // odd chip goes high
          for (const w of this.split(hiHalf, hiWinners)) winners.push({ ...w, side: 'hi', hand: evals.get(w.seat).hi.name });
          for (const w of this.split(loHalf, loWinners)) winners.push({ ...w, side: 'lo', hand: evals.get(w.seat).lo.name });
        } else {
          for (const w of this.split(pot.amount, hiWinners)) winners.push({ ...w, side: 'hi', hand: evals.get(w.seat).hi.name });
        }
        for (const w of winners) pay(w.seat, w.amount);
        potResults.push({ label, amount: pot.amount, winners });
      });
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
      h.log.push(`${p.name} collects ${amt}${net !== amt ? ` (net ${net >= 0 ? '+' : ''}${net})` : ''}`);
    }
    h.ended = true;
    h.endedAt = Date.now();
    h.results = { pots: potResults, shown, showdown };

    // Housekeeping between hands.
    for (let i = 0; i < this.seats.length; i++) {
      const s = this.seats[i];
      if (!s) continue;
      if (s.pendingChips) {
        s.stack += s.pendingChips;
        s.pendingChips = 0;
      }
      if (s.leaving) this.seats[i] = null;
    }
  }

  // Total chips on the table, for sanity checks.
  chipCount() {
    let t = 0;
    for (const s of this.seats) if (s) t += s.stack + s.pendingChips;
    if (this.hand && !this.hand.ended) t += this.potTotal();
    return t;
  }

  // Change settings between hands.
  updateConfig(patch) {
    const allowed = ['variant', 'smallBlind', 'bigBlind', 'ante', 'maxSeats', 'minBuyIn', 'maxBuyIn'];
    const next = { ...this.config };
    for (const k of allowed) if (patch[k] !== undefined) next[k] = k === 'variant' ? patch[k] : Math.floor(Number(patch[k]));
    if (!VARIANTS[next.variant]) throw new Error('Unknown game');
    if (!(next.smallBlind >= 0 && next.bigBlind >= 1 && next.smallBlind <= next.bigBlind)) throw new Error('Check the blinds');
    if (!(next.ante >= 0)) throw new Error('Check the ante');
    if (!(next.minBuyIn >= 1 && next.maxBuyIn >= next.minBuyIn)) throw new Error('Check the buy-in range');
    const cap = maxSeatsFor(next.variant);
    next.maxSeats = Math.max(2, Math.min(next.maxSeats || cap, cap));
    // Can't shrink the table under someone sitting there.
    for (let i = next.maxSeats; i < 10; i++) {
      if (this.seats[i]) throw new Error(`Seat ${i + 1} is occupied, so the table can't shrink to ${next.maxSeats} seats`);
    }
    this.config = next;
  }
}
