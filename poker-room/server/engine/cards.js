import { randomInt } from 'node:crypto';

export const RANKS = '23456789TJQKA';
export const SUITS = 'cdhs';

// Card strings look like "As", "Td", "2c".
export function rankOf(card) {
  return RANKS.indexOf(card[0]) + 2; // 2..14
}

export function suitOf(card) {
  return card[1];
}

export function makeDeck({ shortDeck = false, royal = false } = {}) {
  const deck = [];
  for (const r of RANKS) {
    if (shortDeck && '2345'.includes(r)) continue;
    if (royal && !'TJQKA'.includes(r)) continue;
    for (const s of SUITS) deck.push(r + s);
  }
  return deck;
}

// Fisher-Yates with a cryptographic RNG so shuffles can't be predicted.
export function shuffle(deck, rng = randomInt) {
  const d = deck.slice();
  for (let i = d.length - 1; i > 0; i--) {
    const j = rng(i + 1);
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}

export function combinations(arr, k) {
  const out = [];
  const combo = [];
  (function rec(start) {
    if (combo.length === k) {
      out.push(combo.slice());
      return;
    }
    for (let i = start; i <= arr.length - (k - combo.length); i++) {
      combo.push(arr[i]);
      rec(i + 1);
      combo.pop();
    }
  })(0);
  return out;
}
