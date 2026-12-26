/**
 * Non-poker games a dealer's choice rotation can pick: Sheets (in-between)
 * and one round of Blackjack. They reuse the Table's seats, button, hand
 * object, action timer and hand log, so the room drives them like any hand.
 *
 * Chips are always conserved: Sheets moves chips between players and a pot
 * that goes back to the players when the game ends; Blackjack is banked by
 * the player on the button.
 */
import { makeDeck, shuffle } from './cards.js';

const RANK_VALUE = { 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, T: 10, J: 11, Q: 12, K: 13, A: 14 };
const rankValue = (c) => RANK_VALUE[c[0]];
const SHEETS_ORBITS = 3;
const M = (t, n) => t.money(n, t.hand?.cfg.cents);

function draw(t) {
  const h = t.hand;
  if (h.deck.length === 0) {
    h.deck = shuffle(makeDeck({}), t.rng);
    h.log.push('Fresh deck shuffled in');
  }
  return h.rigQueue?.length ? h.rigQueue.shift() : h.deck.pop();
}

function playerOrder(t, fromSeat) {
  const seats = [...t.hand.players.keys()];
  return t.clockwiseFrom((fromSeat + 1) % t.config.maxSeats, seats);
}

// ------------------------------------------------------------------ start

export function startSideGame(t) {
  const h = t.hand;
  h.sb = -1;
  h.bb = -1;
  if (t.rig?.queue) h.rigQueue = t.rig.queue.slice();
  t.rig = null;
  if (h.variant.kind === 'sheets') startSheets(t);
  else if (h.variant.kind === 'guts') startGuts(t);
  else startBlackjack(t);
}

function startSheets(t) {
  const h = t.hand;
  const ante = h.cfg.ante > 0 ? h.cfg.ante : h.cfg.bigBlind;
  const order = playerOrder(t, h.button);
  h.side = { kind: 'sheets', ante, pot: 0, order, turn: -1, turns: 0, maxTurns: order.length * SHEETS_ORBITS, last: null, results: [] };
  for (const seat of order) {
    const p = h.players.get(seat);
    const amt = Math.min(ante, t.seats[seat].stack);
    t.seats[seat].stack -= amt;
    p.totalBet = amt;
    h.side.pot += amt;
    h.log.push(`${p.name} antes ${M(t, amt)}`);
  }
  nextSheetsTurn(t);
}

function nextSheetsTurn(t) {
  const h = t.hand;
  const s = h.side;
  for (;;) {
    if (s.pot <= 0 || s.turns >= s.maxTurns) return finishSheets(t);
    const live = s.order.filter((seat) => !h.players.get(seat).folded && t.seats[seat]?.stack > 0);
    if (live.length === 0) return finishSheets(t);
    s.turn = (s.turn + 1) % s.order.length;
    s.turns += 1;
    const seat = s.order[s.turn];
    const p = h.players.get(seat);
    if (p.folded || !(t.seats[seat]?.stack > 0)) continue;
    p.hole = [draw(t), draw(t)];
    p.lastAction = null;
    const [lo, hi] = p.hole.map(rankValue).sort((a, b) => a - b);
    if (hi - lo <= 1) {
      // Nothing can land in between: an automatic pass.
      h.log.push(`${p.name} gets [${p.hole.join(' ')}]: no gap, passes`);
      s.last = { seat, cards: p.hole.slice(), third: null, outcome: 'nogap', amount: 0 };
      p.lastAction = 'pass';
      continue;
    }
    h.log.push(`${p.name} gets [${p.hole.join(' ')}]`);
    h.toAct = seat;
    return;
  }
}

function sheetsLegal(t, seatIdx) {
  const h = t.hand;
  const s = h.side;
  const stack = t.seats[seatIdx].stack;
  const maxBet = Math.min(s.pot, stack);
  const minBet = Math.min(s.ante, maxBet);
  const sizes = [];
  const add = (label, v) => {
    v = Math.max(minBet, Math.min(maxBet, Math.round(v)));
    sizes.push({ label, to: v });
  };
  add('Min', minBet);
  add('½ pot', s.pot / 2);
  add('Pot', s.pot);
  return { seat: seatIdx, sheets: true, hole: h.players.get(seatIdx).hole, canPass: true, minBet, maxBet, pot: s.pot, sizes };
}

function sheetsAct(t, seatIdx, action, amount) {
  const h = t.hand;
  const s = h.side;
  const p = h.players.get(seatIdx);
  const seat = t.seats[seatIdx];
  const legal = sheetsLegal(t, seatIdx);
  if (action === 'fold' || action === 'check') action = 'pass';
  if (action === 'pass') {
    h.log.push(`${p.name} passes`);
    p.lastAction = 'pass';
    s.last = { seat: seatIdx, cards: p.hole.slice(), third: null, outcome: 'pass', amount: 0 };
  } else if (action === 'bet' || action === 'raise') {
    const bet = Math.floor(Number(amount));
    if (!(bet >= legal.minBet && bet <= legal.maxBet)) throw new Error(`Bet between ${legal.minBet} and ${legal.maxBet}`);
    const third = draw(t);
    const [lo, hi] = p.hole.map(rankValue).sort((a, b) => a - b);
    const v = rankValue(third);
    let outcome;
    let moved;
    if (v > lo && v < hi) {
      outcome = 'win';
      moved = Math.min(bet, s.pot);
      s.pot -= moved;
      seat.stack += moved;
      h.log.push(`${p.name} bets ${M(t, bet)}, the card is ${third}: in between, takes ${M(t, moved)}`);
    } else if (v === lo || v === hi) {
      outcome = 'post';
      moved = Math.min(bet * 2, seat.stack);
      seat.stack -= moved;
      s.pot += moved;
      h.log.push(`${p.name} bets ${M(t, bet)}, the card is ${third}: hits the post, pays ${M(t, moved)}`);
    } else {
      outcome = 'lose';
      moved = Math.min(bet, seat.stack);
      seat.stack -= moved;
      s.pot += moved;
      h.log.push(`${p.name} bets ${M(t, bet)}, the card is ${third}: outside, pays ${M(t, moved)}`);
    }
    p.lastAction = outcome === 'win' ? `won ${moved}` : `paid ${moved}`;
    s.last = { seat: seatIdx, cards: p.hole.slice(), third, outcome, amount: moved, bet };
    s.results.push(s.last);
  } else throw new Error('Pass or bet');
  h.toAct = -1;
  nextSheetsTurn(t);
}

function finishSheets(t) {
  const h = t.hand;
  const s = h.side;
  h.toAct = -1;
  const refund = new Map();
  if (s.pot > 0) {
    // What's left goes back, split evenly between everyone who anted.
    const share = t.split(s.pot, s.order);
    for (const { seat, amount } of share) {
      if (t.seats[seat]) t.seats[seat].stack += amount;
      refund.set(seat, amount);
    }
    h.log.push(`The game ends with ${M(t, s.pot)} in the pot; it's split back to the players`);
    s.pot = 0;
  } else {
    h.log.push('The pot is empty: the game is over');
  }
  const winners = [];
  for (const p of h.players.values()) {
    const net = (t.seats[p.seat]?.stack ?? 0) - p.startStack;
    p.net = net;
    if (net > 0) winners.push({ seat: p.seat, amount: net, side: 'sheets' });
  }
  endSideGame(t, { pots: winners.length ? [{ label: 'Sheets', amount: winners.reduce((a, w) => a + w.amount, 0), winners }] : [], refund: Object.fromEntries(refund) });
}


// ------------------------------------------------------------------- guts

const GUTS_DEALS = 5;
const GUTS_CAP_BB = 20;

const GUTS_NAMES = ['High card', 'Pair', 'Flush', 'Straight', 'Straight flush', 'Three of a kind'];
export function gutsEval(cards) {
  const v = cards.map(rankValue).sort((a, b) => b - a);
  const flush = cards.every((c) => c[1] === cards[0][1]);
  let straightTop = 0;
  if (v[0] - v[1] === 1 && v[1] - v[2] === 1) straightTop = v[0];
  if (v[0] === 14 && v[1] === 3 && v[2] === 2) straightTop = 3; // A-2-3
  let cat;
  let ks;
  if (v[0] === v[2]) {
    cat = 5;
    ks = [v[0]];
  } else if (straightTop && flush) {
    cat = 4;
    ks = [straightTop];
  } else if (straightTop) {
    cat = 3;
    ks = [straightTop];
  } else if (flush) {
    cat = 2;
    ks = v;
  } else if (v[0] === v[1] || v[1] === v[2]) {
    cat = 1;
    const pair = v[1];
    ks = [pair, v[0] === v[1] ? v[2] : v[0]];
  } else {
    cat = 0;
    ks = v;
  }
  let score = cat;
  for (let i = 0; i < 3; i++) score = score * 15 + (ks[i] || 0);
  return { score, name: GUTS_NAMES[cat] };
}

function startGuts(t) {
  const h = t.hand;
  const ante = h.cfg.ante > 0 ? h.cfg.ante : h.cfg.bigBlind;
  const order = playerOrder(t, h.button);
  h.side = { kind: 'guts', ante, pot: 0, order, deal: 0, cap: h.cfg.bigBlind * GUTS_CAP_BB, turn: -1, last: null, deciding: false };
  for (const seat of order) {
    const p = h.players.get(seat);
    const amt = Math.min(ante, t.seats[seat].stack);
    t.seats[seat].stack -= amt;
    p.totalBet = amt;
    h.side.pot += amt;
    h.log.push(`${p.name} antes ${M(t, amt)}`);
  }
  newGutsDeal(t);
}

function gutsPlayers(t) {
  const h = t.hand;
  return h.side.order.filter((seat) => !h.players.get(seat).folded && t.seats[seat]?.stack > 0);
}

function newGutsDeal(t) {
  const h = t.hand;
  const s = h.side;
  const players = gutsPlayers(t);
  if (s.pot <= 0) return finishGuts(t);
  if (s.deal >= GUTS_DEALS || players.length < 2) return finishGuts(t);
  s.deal += 1;
  h.deck = shuffle(makeDeck({}), t.rng);
  s.inDeal = players;
  for (const seat of s.order) {
    const p = h.players.get(seat);
    p.hole = [];
    p.declare = null;
    p.shownDeal = false;
    p.lastAction = null;
  }
  for (let r = 0; r < 3; r++) for (const seat of players) h.players.get(seat).hole.push(draw(t));
  h.log.push(`Deal ${s.deal}: pot ${M(t, s.pot)}`);
  s.turn = -1;
  nextGutsTurn(t);
}

function nextGutsTurn(t) {
  const h = t.hand;
  const s = h.side;
  for (;;) {
    s.turn += 1;
    if (s.turn >= s.inDeal.length) return revealGuts(t);
    const seat = s.inDeal[s.turn];
    if (h.players.get(seat).folded) continue;
    h.toAct = seat;
    return;
  }
}

function gutsLegal(t, seatIdx) {
  const h = t.hand;
  const s = h.side;
  const p = h.players.get(seatIdx);
  return { seat: seatIdx, guts: true, hole: p.hole, pot: s.pot, risk: Math.min(s.pot, s.cap, t.seats[seatIdx].stack), deal: s.deal, hand: gutsEval(p.hole).name };
}

function gutsAct(t, seatIdx, action) {
  const h = t.hand;
  const p = h.players.get(seatIdx);
  if (action === 'fold' || action === 'check' || action === 'pass') action = 'out';
  if (action === 'call' || action === 'bet') action = 'in';
  if (action !== 'in' && action !== 'out') throw new Error('In or out');
  p.declare = action === 'in';
  p.lastAction = 'decided';
  h.toAct = -1;
  nextGutsTurn(t);
}

function revealGuts(t) {
  const h = t.hand;
  const s = h.side;
  h.toAct = -1;
  const ins = s.inDeal.filter((seat) => h.players.get(seat).declare && !h.players.get(seat).folded);
  for (const seat of s.inDeal) {
    const p = h.players.get(seat);
    p.lastAction = p.declare ? 'in' : 'out';
  }
  const reveal = { deal: s.deal, ins: ins.map((seat) => ({ seat, cards: h.players.get(seat).hole.slice(), hand: gutsEval(h.players.get(seat).hole).name })), winners: [], payments: [] };
  s.last = reveal;
  if (ins.length === 0) {
    h.log.push('Everyone drops: the pot stays');
    return newGutsDeal(t);
  }
  for (const seat of ins) h.players.get(seat).shownDeal = true;
  if (ins.length === 1) {
    const seat = ins[0];
    t.seats[seat].stack += s.pot;
    reveal.winners.push({ seat, amount: s.pot });
    h.log.push(`${h.players.get(seat).name} is the only one in and takes ${M(t, s.pot)}`);
    s.pot = 0;
    return finishGuts(t);
  }
  const scores = ins.map((seat) => ({ seat, e: gutsEval(h.players.get(seat).hole) }));
  for (const x of scores) h.log.push(`${h.players.get(x.seat).name} shows [${h.players.get(x.seat).hole.join(' ')}] ${x.e.name}`);
  const best = Math.max(...scores.map((x) => x.e.score));
  const winners = scores.filter((x) => x.e.score === best).map((x) => x.seat);
  const losers = scores.filter((x) => x.e.score !== best).map((x) => x.seat);
  const potBefore = s.pot;
  for (const w of t.split(potBefore, winners)) {
    t.seats[w.seat].stack += w.amount;
    reveal.winners.push(w);
    h.log.push(`${h.players.get(w.seat).name} wins ${M(t, w.amount)}`);
  }
  s.pot = 0;
  for (const seat of losers) {
    const pay = Math.min(potBefore, s.cap, t.seats[seat].stack);
    t.seats[seat].stack -= pay;
    s.pot += pay;
    reveal.payments.push({ seat, amount: pay });
    h.log.push(`${h.players.get(seat).name} loses and matches the pot: ${M(t, pay)}`);
  }
  if (s.pot === 0) return finishGuts(t);
  return newGutsDeal(t);
}

function finishGuts(t) {
  const h = t.hand;
  const s = h.side;
  h.toAct = -1;
  if (s.pot > 0) {
    const share = t.split(s.pot, s.order.filter((seat) => t.seats[seat]));
    for (const { seat, amount } of share) t.seats[seat].stack += amount;
    h.log.push(`${M(t, s.pot)} is left after ${s.deal} deals; it's split back to the players`);
    s.pot = 0;
  }
  const winners = [];
  for (const p of h.players.values()) {
    const net = (t.seats[p.seat]?.stack ?? 0) - p.startStack;
    if (net > 0) winners.push({ seat: p.seat, amount: net, side: 'guts' });
  }
  endSideGame(t, { pots: winners.length ? [{ label: 'Guts', amount: winners.reduce((a, w) => a + w.amount, 0), winners }] : [] });
}

// -------------------------------------------------------------- blackjack

export function bjTotal(cards) {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    const r = c[0];
    if (r === 'A') {
      total += 11;
      aces += 1;
    } else if ('TJQK'.includes(r)) total += 10;
    else total += Number(r);
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }
  return { total, soft: aces > 0 };
}
const isBlackjack = (cards) => cards.length === 2 && bjTotal(cards).total === 21;

function startBlackjack(t) {
  const h = t.hand;
  const banker = h.button;
  const order = playerOrder(t, banker).filter((s) => s !== banker);
  const bankroll = t.seats[banker].stack;
  // The banker must be able to pay every bet doubled.
  const cap = Math.max(1, Math.floor(bankroll / (2 * Math.max(1, order.length))));
  h.side = { kind: 'blackjack', banker, order, phase: 'bet', turn: -1, cap, dealer: [], revealed: false, outcomes: {} };
  h.players.get(banker).banker = true;
  h.log.push(`${t.seats[banker].name} is the dealer and banks the game (max bet ${M(t, cap)})`);
  nextBjTurn(t);
}

function nextBjTurn(t) {
  const h = t.hand;
  const s = h.side;
  for (;;) {
    s.turn += 1;
    if (s.turn >= s.order.length) {
      if (s.phase === 'bet') {
        dealBlackjack(t);
        if (h.ended) return;
        s.phase = 'play';
        s.turn = -1;
        continue;
      }
      return dealerPlays(t);
    }
    const seat = s.order[s.turn];
    const p = h.players.get(seat);
    if (p.folded) continue;
    if (s.phase === 'bet') {
      if (!(t.seats[seat]?.stack > 0)) continue;
    } else {
      if (!p.streetBet || p.done) continue;
    }
    h.toAct = seat;
    return;
  }
}

function dealBlackjack(t) {
  const h = t.hand;
  const s = h.side;
  const playing = s.order.filter((seat) => h.players.get(seat).streetBet > 0);
  if (playing.length === 0) {
    h.log.push('Nobody bet');
    return endSideGame(t, { pots: [] });
  }
  for (let r = 0; r < 2; r++) {
    for (const seat of playing) h.players.get(seat).hole.push(draw(t));
    s.dealer.push(draw(t));
  }
  h.players.get(s.banker).hole = s.dealer;
  h.log.push(`Dealer shows ${s.dealer[0]}`);
  for (const seat of playing) {
    const p = h.players.get(seat);
    h.log.push(`${p.name} has [${p.hole.join(' ')}] (${bjTotal(p.hole).total})`);
    if (isBlackjack(p.hole)) p.done = true;
  }
  if (isBlackjack(s.dealer)) {
    h.log.push(`Dealer has blackjack [${s.dealer.join(' ')}]`);
    for (const seat of playing) h.players.get(seat).done = true;
    settleBlackjack(t);
  }
}

function bjLegal(t, seatIdx) {
  const h = t.hand;
  const s = h.side;
  const p = h.players.get(seatIdx);
  const stack = t.seats[seatIdx].stack;
  if (s.phase === 'bet') {
    const maxBet = Math.max(1, Math.min(stack, s.cap));
    const minBet = Math.min(h.cfg.bigBlind, maxBet);
    return { seat: seatIdx, blackjack: true, phase: 'bet', minBet, maxBet, sizes: [{ label: 'Min', to: minBet }, { label: '½ max', to: Math.max(minBet, Math.round(maxBet / 2)) }, { label: 'Max', to: maxBet }] };
  }
  const { total, soft } = bjTotal(p.hole);
  return { seat: seatIdx, blackjack: true, phase: 'play', hole: p.hole, total, soft, canDouble: p.hole.length === 2 && stack >= p.streetBet, bet: p.streetBet, dealerUp: s.dealer[0] };
}

function bjAct(t, seatIdx, action, amount) {
  const h = t.hand;
  const s = h.side;
  const p = h.players.get(seatIdx);
  const seat = t.seats[seatIdx];
  const legal = bjLegal(t, seatIdx);
  if (s.phase === 'bet') {
    if (action === 'fold' || action === 'check' || action === 'pass') {
      p.lastAction = 'sits this one out';
      h.log.push(`${p.name} doesn't bet`);
    } else if (action === 'bet' || action === 'raise') {
      const bet = Math.floor(Number(amount));
      if (!(bet >= legal.minBet && bet <= legal.maxBet)) throw new Error(`Bet between ${legal.minBet} and ${legal.maxBet}`);
      seat.stack -= bet;
      p.streetBet = bet;
      p.totalBet = bet;
      p.lastAction = `bets ${bet}`;
      h.log.push(`${p.name} bets ${M(t, bet)}`);
    } else throw new Error('Bet or pass');
  } else {
    if (action === 'fold') action = 'stand';
    if (action === 'check') action = 'stand';
    if (action === 'hit') {
      p.hole.push(draw(t));
      const { total } = bjTotal(p.hole);
      h.log.push(`${p.name} hits: ${p.hole[p.hole.length - 1]} (${total})`);
      p.lastAction = `${total}`;
      if (total >= 21) p.done = true;
      if (total > 21) p.lastAction = 'bust';
      if (!p.done) return; // still their turn
    } else if (action === 'double') {
      if (!legal.canDouble) throw new Error("You can't double now");
      seat.stack -= p.streetBet;
      p.streetBet *= 2;
      p.totalBet = p.streetBet;
      p.hole.push(draw(t));
      const { total } = bjTotal(p.hole);
      h.log.push(`${p.name} doubles to ${M(t, p.streetBet)}: ${p.hole[p.hole.length - 1]} (${total})`);
      p.lastAction = total > 21 ? 'bust' : `${total}`;
      p.done = true;
    } else if (action === 'stand') {
      h.log.push(`${p.name} stands on ${legal.total}`);
      p.lastAction = `stands ${legal.total}`;
      p.done = true;
    } else throw new Error('Hit, stand or double');
  }
  h.toAct = -1;
  nextBjTurn(t);
}

function dealerPlays(t) {
  const h = t.hand;
  const s = h.side;
  const live = s.order.filter((seat) => {
    const p = h.players.get(seat);
    return p.streetBet > 0 && bjTotal(p.hole).total <= 21 && !isBlackjack(p.hole);
  });
  // Dealer stands on all 17s; no need to draw if every hand is settled.
  if (live.length) {
    while (bjTotal(s.dealer).total < 17) s.dealer.push(draw(t));
  }
  settleBlackjack(t);
}

function settleBlackjack(t) {
  const h = t.hand;
  const s = h.side;
  s.revealed = true;
  h.toAct = -1;
  const dealer = bjTotal(s.dealer).total;
  const dealerBJ = isBlackjack(s.dealer);
  h.log.push(`Dealer has [${s.dealer.join(' ')}] (${dealerBJ ? 'blackjack' : dealer > 21 ? 'bust' : dealer})`);
  const bank = t.seats[s.banker];
  const winners = [];
  let bankNet = 0;
  for (const seat of s.order) {
    const p = h.players.get(seat);
    const bet = p.streetBet;
    if (!bet) continue;
    const me = bjTotal(p.hole).total;
    const bj = isBlackjack(p.hole);
    let outcome;
    let back = 0; // chips returned to the player, including their bet
    if (me > 21) outcome = 'bust';
    else if (bj && dealerBJ) outcome = 'push';
    else if (bj) outcome = 'blackjack';
    else if (dealerBJ) outcome = 'lose';
    else if (dealer > 21 || me > dealer) outcome = 'win';
    else if (me === dealer) outcome = 'push';
    else outcome = 'lose';
    if (outcome === 'blackjack') back = bet + Math.floor((bet * 3) / 2);
    else if (outcome === 'win') back = bet * 2;
    else if (outcome === 'push') back = bet;
    const fromBank = Math.max(0, back - bet);
    const paid = Math.min(fromBank, bank.stack);
    if (back > 0) {
      bank.stack -= paid;
      t.seats[seat].stack += bet + paid;
      bankNet -= paid;
    } else {
      bank.stack += bet;
      bankNet += bet;
    }
    p.streetBet = 0;
    p.totalBet = 0;
    const net = back > 0 ? paid : -bet;
    s.outcomes[seat] = { outcome, total: me, net };
    p.lastAction = outcome === 'blackjack' ? 'blackjack!' : outcome;
    h.log.push(`${p.name} ${outcome === 'win' || outcome === 'blackjack' ? `wins ${M(t, paid)}` : outcome === 'push' ? 'pushes' : `loses ${M(t, bet)}`} (${outcome})`);
    if (net > 0) winners.push({ seat, amount: net, side: 'blackjack' });
  }
  s.outcomes[s.banker] = { outcome: 'dealer', total: dealer, net: bankNet };
  if (bankNet > 0) winners.push({ seat: s.banker, amount: bankNet, side: 'bank' });
  h.log.push(`Dealer ${bankNet >= 0 ? 'wins' : 'loses'} ${M(t, Math.abs(bankNet))} on the round`);
  endSideGame(t, { pots: winners.length ? [{ label: 'Blackjack', amount: winners.reduce((a, w) => a + w.amount, 0), winners }] : [] });
}

// ----------------------------------------------------------------- shared

function endSideGame(t, { pots, refund }) {
  const h = t.hand;
  h.toAct = -1;
  h.ended = true;
  h.endedAt = Date.now();
  h.results = { pots, shown: {}, showdown: true, bounty: null, runItTwice: false, side: h.variant.kind, refund: refund || null };
  t.housekeeping();
}

export function sideLegal(t, seatIdx) {
  const h = t.hand;
  if (h.toAct !== seatIdx) return null;
  if (h.side.kind === 'guts') return gutsLegal(t, seatIdx);
  return h.side.kind === 'sheets' ? sheetsLegal(t, seatIdx) : bjLegal(t, seatIdx);
}

export function sideAct(t, seatIdx, action, amount) {
  const h = t.hand;
  if (h.toAct !== seatIdx) throw new Error('It is not your turn');
  if (h.side.kind === 'guts') return gutsAct(t, seatIdx, action);
  return h.side.kind === 'sheets' ? sheetsAct(t, seatIdx, action, amount) : bjAct(t, seatIdx, action, amount);
}

// Timer ran out: pass in Sheets, skip the bet or stand in Blackjack.
export function sideAuto(t, seatIdx) {
  const h = t.hand;
  if (h.toAct !== seatIdx) return;
  if (h.side.kind === 'sheets') return sheetsAct(t, seatIdx, 'pass');
  if (h.side.kind === 'guts') return gutsAct(t, seatIdx, 'out');
  return bjAct(t, seatIdx, h.side.phase === 'bet' ? 'pass' : 'stand');
}

// Leaving or sitting out mid-game: you stop taking turns; a Blackjack bet
// already on the table stands as it is.
export function sideLeave(t, seatIdx) {
  const h = t.hand;
  const p = h.players.get(seatIdx);
  if (!p || p.folded) return;
  if (h.side.kind === 'blackjack' && seatIdx === h.side.banker) return; // the dealer plays itself
  if (h.toAct === seatIdx) sideAuto(t, seatIdx);
  p.folded = true;
}

export function sidePot(h) {
  if (h.side.kind === 'sheets' || h.side.kind === 'guts') return h.side.pot;
  let t = 0;
  for (const p of h.players.values()) t += p.streetBet;
  return t;
}
