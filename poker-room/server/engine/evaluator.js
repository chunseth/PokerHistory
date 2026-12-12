import { rankOf, suitOf, combinations } from './cards.js';

// Hand categories (standard ranking). Short deck reorders some of them.
export const CAT = {
  HIGH: 0,
  PAIR: 1,
  TWO_PAIR: 2,
  TRIPS: 3,
  STRAIGHT: 4,
  FLUSH: 5,
  FULL_HOUSE: 6,
  QUADS: 7,
  STRAIGHT_FLUSH: 8,
};

const CAT_NAMES = [
  'High Card', 'Pair', 'Two Pair', 'Three of a Kind', 'Straight',
  'Flush', 'Full House', 'Four of a Kind', 'Straight Flush',
];

const RANK_NAMES = {
  2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five', 6: 'Six', 7: 'Seven', 8: 'Eight',
  9: 'Nine', 10: 'Ten', 11: 'Jack', 12: 'Queen', 13: 'King', 14: 'Ace',
};
const plural = (r) => (r === 6 ? 'Sixes' : RANK_NAMES[r] + 's');

// Short deck (Triton rules): flush beats full house, trips beat straight.
const SHORT_DECK_ORDER = {
  [CAT.HIGH]: 0, [CAT.PAIR]: 1, [CAT.TWO_PAIR]: 2, [CAT.STRAIGHT]: 3,
  [CAT.TRIPS]: 4, [CAT.FULL_HOUSE]: 5, [CAT.FLUSH]: 6, [CAT.QUADS]: 7,
  [CAT.STRAIGHT_FLUSH]: 8,
};

const BASE = 15;

/**
 * Evaluate exactly five cards. Returns { score, cat, ranks } where a higher
 * score is a better hand. `ranks` is the tie-break order used in the score.
 */
export function eval5(cards, { shortDeck = false } = {}) {
  const ranks = cards.map(rankOf);
  const suits = cards.map(suitOf);
  const counts = new Map();
  for (const r of ranks) counts.set(r, (counts.get(r) || 0) + 1);

  // Ranks ordered by (count desc, rank desc): the natural tie-break order.
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const ordered = groups.map((g) => g[0]);
  const isFlush = suits.every((s) => s === suits[0]);

  let straightHigh = 0;
  if (counts.size === 5) {
    const sorted = [...ranks].sort((a, b) => b - a);
    if (sorted[0] - sorted[4] === 4) straightHigh = sorted[0];
    // Wheel: A-2-3-4-5, or A-6-7-8-9 in short deck.
    const wheel = shortDeck ? [14, 9, 8, 7, 6] : [14, 5, 4, 3, 2];
    if (wheel.every((r, i) => sorted[i] === r)) straightHigh = wheel[1];
  }

  let cat;
  let tiebreak;
  if (straightHigh && isFlush) {
    cat = CAT.STRAIGHT_FLUSH;
    tiebreak = [straightHigh];
  } else if (groups[0][1] === 4) {
    cat = CAT.QUADS;
    tiebreak = ordered;
  } else if (groups[0][1] === 3 && groups[1][1] === 2) {
    cat = CAT.FULL_HOUSE;
    tiebreak = ordered;
  } else if (isFlush) {
    cat = CAT.FLUSH;
    tiebreak = ordered;
  } else if (straightHigh) {
    cat = CAT.STRAIGHT;
    tiebreak = [straightHigh];
  } else if (groups[0][1] === 3) {
    cat = CAT.TRIPS;
    tiebreak = ordered;
  } else if (groups[0][1] === 2 && groups[1][1] === 2) {
    cat = CAT.TWO_PAIR;
    tiebreak = ordered;
  } else if (groups[0][1] === 2) {
    cat = CAT.PAIR;
    tiebreak = ordered;
  } else {
    cat = CAT.HIGH;
    tiebreak = ordered;
  }

  const order = shortDeck ? SHORT_DECK_ORDER[cat] : cat;
  let score = order;
  for (let i = 0; i < 5; i++) score = score * BASE + (tiebreak[i] || 0);
  return { score, cat, ranks: tiebreak };
}

export function describeHigh({ cat, ranks }) {
  switch (cat) {
    case CAT.STRAIGHT_FLUSH:
      return ranks[0] === 14 ? 'Royal Flush' : `Straight Flush, ${RANK_NAMES[ranks[0]]} high`;
    case CAT.QUADS: return `Four ${plural(ranks[0])}`;
    case CAT.FULL_HOUSE: return `Full House, ${plural(ranks[0])} full of ${plural(ranks[1])}`;
    case CAT.FLUSH: return `Flush, ${RANK_NAMES[ranks[0]]} high`;
    case CAT.STRAIGHT: return `Straight, ${RANK_NAMES[ranks[0]]} high`;
    case CAT.TRIPS: return `Three ${plural(ranks[0])}`;
    case CAT.TWO_PAIR: return `Two Pair, ${plural(ranks[0])} and ${plural(ranks[1])}`;
    case CAT.PAIR: return `Pair of ${plural(ranks[0])}`;
    default: return `${RANK_NAMES[ranks[0]]} High`;
  }
}

/**
 * Ace-to-five low, 8-or-better. Returns { score, ranks } where a LOWER score
 * is better, or null if the five cards don't make a qualifying low.
 */
export function evalLow8(cards) {
  const lows = cards.map((c) => (rankOf(c) === 14 ? 1 : rankOf(c)));
  if (new Set(lows).size !== 5 || lows.some((r) => r > 8)) return null;
  const sorted = lows.sort((a, b) => b - a);
  let score = 0;
  for (const r of sorted) score = score * BASE + r;
  return { score, ranks: sorted };
}

export function describeLow({ ranks }) {
  return ranks.map((r) => (r === 1 ? 'A' : String(r))).join('-') + ' low';
}

// All 5-card hands a player may make. `use` is [min, max] hole cards that
// may play: Hold'em [0, 2], Omaha [2, 2], Super Hold'em [0, 3].
function candidateHands(hole, board, use, lines, boardSets) {
  const [min, max] = use;
  const out = [];
  if (boardSets) {
    // Rivers: each choice of flop + turn + river is its own 5-card board.
    for (const set of boardSets) {
      if (set.some((i) => i >= board.length)) continue;
      out.push(...candidateHands(hole, set.map((i) => board[i]), use));
    }
    return out;
  }
  if (lines) {
    // Tic Tac Toe: hole cards plus one full row, column or diagonal.
    for (const line of lines) {
      if (line.some((i) => i >= board.length)) continue;
      const cards = line.map((i) => board[i]);
      for (const h of combinations(hole, 5 - cards.length)) out.push([...h, ...cards]);
    }
    return out;
  }
  for (let k = min; k <= Math.min(max, hole.length, 5); k++) {
    if (5 - k > board.length) continue;
    const holeCombos = combinations(hole, k);
    const boardCombos = combinations(board, 5 - k);
    for (const h of holeCombos) for (const b of boardCombos) out.push([...h, ...b]);
  }
  return out;
}

const useFor = ({ family, use }) => use || (family === 'omaha' ? [2, 2] : [0, 2]);

export function bestHigh(hole, board, opts = {}) {
  let best = null;
  for (const five of candidateHands(hole, board, useFor(opts), opts.lines, opts.boardSets)) {
    const e = eval5(five, { shortDeck: opts.shortDeck });
    if (!best || e.score > best.score) best = { ...e, cards: five };
  }
  return best && { ...best, name: describeHigh(best) };
}

export function bestLow(hole, board, opts = {}) {
  let best = null;
  for (const five of candidateHands(hole, board, useFor(opts), opts.lines, opts.boardSets)) {
    const e = evalLow8(five);
    if (e && (!best || e.score < best.score)) best = { ...e, cards: five };
  }
  return best && { ...best, name: describeLow(best) };
}
