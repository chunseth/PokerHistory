// Every game the room supports. structure: nl = no-limit, pl = pot-limit,
// fl = fixed-limit (small bet = big blind on preflop/flop, double on turn/river).
export const VARIANTS = {
  nlhe: { name: "No-Limit Hold'em", short: 'NLHE', family: 'holdem', holeCards: 2, structure: 'nl' },
  plhe: { name: "Pot-Limit Hold'em", short: 'PLHE', family: 'holdem', holeCards: 2, structure: 'pl' },
  lhe: { name: "Limit Hold'em", short: 'LHE', family: 'holdem', holeCards: 2, structure: 'fl' },
  shortdeck: { name: "Short Deck Hold'em (6+)", short: '6+', family: 'holdem', holeCards: 2, structure: 'nl', shortDeck: true },
  plo: { name: 'Pot-Limit Omaha', short: 'PLO', family: 'omaha', holeCards: 4, structure: 'pl' },
  plo5: { name: '5-Card PLO', short: 'PLO5', family: 'omaha', holeCards: 5, structure: 'pl' },
  plo6: { name: '6-Card PLO', short: 'PLO6', family: 'omaha', holeCards: 6, structure: 'pl' },
  nlo: { name: 'No-Limit Omaha', short: 'NLO', family: 'omaha', holeCards: 4, structure: 'nl' },
  plo8: { name: 'Pot-Limit Omaha Hi-Lo', short: 'PLO8', family: 'omaha', holeCards: 4, structure: 'pl', hiLo: true },
  plo58: { name: '5-Card PLO Hi-Lo', short: 'PLO5 H/L', family: 'omaha', holeCards: 5, structure: 'pl', hiLo: true },
  o8: { name: 'Limit Omaha Hi-Lo', short: 'O8', family: 'omaha', holeCards: 4, structure: 'fl', hiLo: true },
};

// Deck has to cover everyone's hole cards plus a five-card board.
export function maxSeatsFor(variantId) {
  const v = VARIANTS[variantId];
  const deckSize = v.shortDeck ? 36 : 52;
  return Math.min(10, Math.floor((deckSize - 5) / v.holeCards));
}
