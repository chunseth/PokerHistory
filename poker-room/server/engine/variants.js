// Every game the room supports.
//
//   family     holdem | omaha (for grouping and rules text)
//   holeCards  cards dealt to each player
//   structure  nl (no-limit) | pl (pot-limit)
//   use        [min, max] hole cards a final hand may use (Omaha: exactly 2)
//   discard    { count, after } cards each player throws away once betting on
//              street `after` is done (Pineapple-style games)
//   boards     community boards dealt (2 = double board, pot split between them)
//   hiLo       pot split between best high and best 8-or-better low
//   deck       'royal' = only tens to aces (20 cards)
//   preflopBoardCards  board cards dealt face up before preflop betting
export const VARIANTS = {
  nlh: {
    bombOk: true,
    name: "No-Limit Hold'em",
    short: 'NLH',
    family: 'holdem',
    holeCards: 2,
    structure: 'nl',
    use: [0, 2],
    rules: [
      'You get 2 cards. Five community cards come out over the flop (3), turn (1) and river (1).',
      'Make your best five-card hand from any mix of your cards and the board.',
      'No-limit: you can bet any amount up to your whole stack.',
    ],
  },
  pineapple: {
    name: 'Pineapple',
    short: 'Pineapple',
    family: 'holdem',
    holeCards: 3,
    structure: 'nl',
    use: [0, 2],
    discard: { count: 1, after: 'preflop' },
    rules: [
      "You get 3 cards. After the preflop betting, everyone throws away 1, so you see the flop with 2.",
      "From there it plays exactly like Hold'em: best five from your 2 cards and the board.",
      'No-limit betting.',
    ],
  },
  crazypineapple: {
    name: 'Crazy Pineapple',
    short: 'Crazy Pine',
    family: 'holdem',
    holeCards: 3,
    structure: 'nl',
    use: [0, 2],
    discard: { count: 1, after: 'flop' },
    rules: [
      'You get 3 cards and keep all 3 through the flop betting.',
      "After the flop betting, everyone throws away 1. The turn and river play like Hold'em.",
      'No-limit betting.',
    ],
  },
  lazypineapple: {
    name: 'Lazy Pineapple',
    short: 'Lazy Pine',
    family: 'holdem',
    holeCards: 3,
    structure: 'nl',
    use: [0, 2],
    rules: [
      'You get 3 cards and never discard.',
      'At showdown your hand is the best five using at most 2 of your 3 cards plus the board.',
      'No-limit betting.',
    ],
  },
  irish: {
    name: 'Irish',
    short: 'Irish',
    family: 'holdem',
    holeCards: 4,
    structure: 'pl',
    use: [0, 2],
    discard: { count: 2, after: 'flop' },
    rules: [
      'You get 4 cards, like Omaha, and keep all 4 through the flop betting.',
      "After the flop betting, everyone throws away 2. The turn and river play like Hold'em.",
      'Pot-limit betting: the most you can bet or raise is the size of the pot.',
    ],
  },
  superholdem: {
    name: "Super Hold'em",
    short: 'Super',
    family: 'holdem',
    holeCards: 3,
    structure: 'nl',
    use: [0, 3],
    rules: [
      'You get 3 cards and keep them all.',
      'Make the best five-card hand from any of your 3 cards and the board, in any mix.',
      'No-limit betting.',
    ],
  },
  royal: {
    name: "Royal Hold'em",
    short: 'Royal',
    family: 'holdem',
    holeCards: 2,
    structure: 'nl',
    use: [0, 2],
    deck: 'royal',
    rules: [
      'Only tens, jacks, queens, kings and aces are in the deck (20 cards).',
      "Otherwise it's Hold'em: 2 cards each, best five with the board. Big hands are everywhere.",
      'The only straight is A-K-Q-J-T. Up to 6 players.',
    ],
  },
  pirate: {
    name: 'Pirate Poker',
    short: 'Pirate',
    family: 'holdem',
    holeCards: 2,
    structure: 'nl',
    use: [0, 2],
    expose: 1,
    rules: [
      "No-Limit Hold'em, except before the flop every player turns one of their two cards face up.",
      'You pick which card to show on your first action preflop, before you call, raise or check.',
      'Make your best five-card hand from any mix of your cards and the board, as usual.',
    ],
  },
  naked: {
    name: "Naked Hold'em",
    short: 'Naked',
    family: 'holdem',
    holeCards: 2,
    structure: 'nl',
    use: [0, 2],
    naked: true,
    rules: [
      "No-Limit Hold'em with nothing hidden that's out of play.",
      'When anyone folds, their cards are turned face up for the whole table.',
      'Burn cards are dealt face up too, so everyone sees them.',
    ],
  },
  redriver: {
    name: "Red River Hold'em",
    short: 'Red River',
    family: 'holdem',
    holeCards: 2,
    structure: 'nl',
    use: [0, 2],
    redRiver: true,
    rules: [
      "No-Limit Hold'em until the river.",
      'If the river is red (hearts or diamonds), another river card is dealt, and again, until a black card lands.',
      'Every board card counts: make your best five-card hand from your cards and the whole board.',
    ],
  },
  doubleboard: {
    name: "Double Board Hold'em",
    short: 'NLH 2B',
    family: 'holdem',
    holeCards: 2,
    structure: 'nl',
    use: [0, 2],
    boards: 2,
    rules: [
      'Two separate boards are dealt. You play your 2 cards with each board.',
      'At showdown, half the pot goes to the best hand on the top board and half to the best hand on the bottom board.',
      'Win both boards to scoop. No-limit betting.',
    ],
  },
  plo: {
    bombOk: true,
    name: 'Pot-Limit Omaha',
    short: 'PLO',
    family: 'omaha',
    holeCards: 4,
    structure: 'pl',
    use: [2, 2],
    rules: [
      'You get 4 cards.',
      'Your hand must use exactly 2 of your cards and exactly 3 from the board. Not 1, not 3, not 4.',
      'Pot-limit betting: the most you can bet or raise is the size of the pot.',
    ],
  },
  plo8: {
    name: 'Pot-Limit Omaha Hi-Lo',
    short: 'PLO8',
    family: 'omaha',
    holeCards: 4,
    structure: 'pl',
    use: [2, 2],
    hiLo: true,
    rules: [
      'Omaha rules: 4 cards, use exactly 2 of them with 3 from the board.',
      'The pot is split between the best high hand and the best low hand. A low needs five different cards of 8 or lower (aces count low), e.g. A-2-3-4-5.',
      "If nobody has a qualifying low, the best high hand takes it all. Pot-limit betting.",
    ],
  },
  plo5: {
    bombOk: true,
    name: '5-Card PLO',
    short: 'PLO5',
    family: 'omaha',
    holeCards: 5,
    structure: 'pl',
    use: [2, 2],
    rules: [
      'You get 5 cards.',
      'Your hand must use exactly 2 of them and exactly 3 from the board.',
      'Pot-limit betting.',
    ],
  },
  plo58: {
    name: '5-Card PLO Hi-Lo (Big O)',
    short: 'Big O',
    family: 'omaha',
    holeCards: 5,
    structure: 'pl',
    use: [2, 2],
    hiLo: true,
    rules: [
      'You get 5 cards; use exactly 2 of them with 3 from the board.',
      'The pot splits between the best high and the best 8-or-better low (five different cards 8 or lower, aces low).',
      'No qualifying low: high takes it all. Pot-limit betting.',
    ],
  },
  plo6: {
    bombOk: true,
    name: '6-Card PLO',
    short: 'PLO6',
    family: 'omaha',
    holeCards: 6,
    structure: 'pl',
    use: [2, 2],
    rules: [
      'You get 6 cards.',
      'Your hand must use exactly 2 of them and exactly 3 from the board.',
      'Pot-limit betting. Up to 7 players.',
    ],
  },
  courchevel: {
    name: 'Courchevel',
    short: 'Courchevel',
    family: 'omaha',
    holeCards: 5,
    structure: 'pl',
    use: [2, 2],
    preflopBoardCards: 1,
    rules: [
      'You get 5 cards, and the first card of the flop is turned face up before anyone bets.',
      'Your hand must use exactly 2 of your cards and exactly 3 from the board.',
      'Pot-limit betting.',
    ],
  },
  nlo: {
    name: 'No-Limit Omaha',
    short: 'NLO',
    family: 'omaha',
    holeCards: 4,
    structure: 'nl',
    use: [2, 2],
    rules: [
      'You get 4 cards; use exactly 2 of them with exactly 3 from the board.',
      'No-limit: you can bet your whole stack at any time.',
    ],
  },
  doubleboardplo: {
    bombOk: true,
    name: 'Double Board PLO',
    short: 'PLO 2B',
    family: 'omaha',
    holeCards: 4,
    structure: 'pl',
    use: [2, 2],
    boards: 2,
    rules: [
      'Omaha rules with two boards: use exactly 2 of your 4 cards with 3 from each board.',
      'Half the pot goes to the best hand on each board. Win both to scoop.',
      'Pot-limit betting.',
    ],
  },
  doubleboardplo5: {
    bombOk: true,
    name: 'Double Board PLO5',
    short: 'PLO5 2B',
    family: 'omaha',
    holeCards: 5,
    structure: 'pl',
    use: [2, 2],
    boards: 2,
    rules: [
      '5-card Omaha with two boards: use exactly 2 of your 5 cards with 3 from each board.',
      'Half the pot goes to the best hand on each board. Win both to scoop.',
      'Pot-limit betting.',
    ],
  },
  doubleboardplo6: {
    bombOk: true,
    name: 'Double Board PLO6',
    short: 'PLO6 2B',
    family: 'omaha',
    holeCards: 6,
    structure: 'pl',
    use: [2, 2],
    boards: 2,
    rules: [
      '6-card Omaha with two boards: use exactly 2 of your 6 cards with 3 from each board.',
      'Half the pot goes to the best hand on each board. Win both to scoop.',
      'Pot-limit betting.',
    ],
  },
  watermelon: {
    name: 'Watermelon',
    short: 'Watermelon',
    family: 'holdem',
    holeCards: 4,
    structure: 'nl',
    use: [0, 2],
    discards: [
      { count: 1, after: 'flop' },
      { count: 1, after: 'turn' },
    ],
    rules: [
      "No-Limit Hold'em, but you start with 4 cards.",
      'After the flop betting, everyone throws away 1 card. After the turn betting, everyone throws away 1 more.',
      'You play the river with 2 cards: make your best five-card hand from them and the board.',
    ],
  },
  rivers: {
    name: "Rivers Hold'em",
    short: 'Rivers',
    family: 'holdem',
    holeCards: 2,
    structure: 'nl',
    use: [0, 3],
    personalRiver: true,
    noRunItTwice: true,
    rules: [
      "No-Limit Hold'em through the turn: 2 cards each, a 3-card flop and a turn.",
      'There is no shared river. Instead, everyone still in gets their own river card, face down, as a third hole card.',
      'Make your best five-card hand from your 3 cards and the 4 on the board.',
    ],
  },
  tictactoe: {
    name: 'Tic Tac Toe (Fiesta)',
    short: 'Tic Tac Toe',
    family: 'holdem',
    holeCards: 2,
    structure: 'nl',
    use: [2, 2],
    boardSizes: { preflop: 0, flop: 3, turn: 6, river: 9 },
    grid: [0, 1, 2, 6, 7, 8, 3, 4, 5],
    lines: [[0, 1, 2], [6, 7, 8], [3, 4, 5], [0, 6, 3], [1, 7, 4], [2, 8, 5], [0, 7, 5], [2, 7, 3]],
    noRunItTwice: true,
    rules: [
      'You get 2 cards, and nine community cards are laid out in a 3 by 3 grid.',
      'The grid fills in three rows with a round of betting after each: the top row, then the bottom row, then the middle row.',
      'Your hand is both of your cards plus any one full row, column or diagonal of the grid. Best hand wins.',
    ],
  },
  sheets: {
    name: 'Sheets',
    short: 'Sheets',
    family: 'other',
    kind: 'sheets',
    holeCards: 2,
    structure: 'nl',
    rules: [
      'Everyone antes (the ante, or the big blind if there is no ante) into the pot. Then, one at a time, each player gets two cards face up.',
      'Look at the spread and bet any amount from the ante up to the whole pot, or pass. Then a third card is turned over. Strictly between your two cards: take your bet out of the pot. Outside them: put your bet in. Matching one (hitting the post): pay double your bet.',
      'Aces are high. Two cards with no gap (a pair or back-to-back ranks) pass automatically. Play goes around up to three times or until the pot is empty; anything left is split back to the players.',
    ],
  },
  guts: {
    name: '3-Card Guts',
    short: 'Guts',
    family: 'other',
    kind: 'guts',
    holeCards: 3,
    structure: 'nl',
    rules: [
      'Everyone antes (the ante, or the big blind if there is no ante) and gets 3 cards. Each player secretly declares in or out; choices are revealed together.',
      'If only one player is in, they take the pot. If more are in, the best hand takes the pot and every other player who was in pays the size of the pot (up to 20 big blinds) into a new pot, and it is dealt again.',
      'Hands rank: three of a kind, straight flush, straight, flush, pair, high card (A-2-3 is a straight). The game ends when the pot is won outright, or after 5 deals with any leftover split back.',
    ],
  },
  blackjack: {
    name: 'Blackjack (one round)',
    short: 'Blackjack',
    family: 'other',
    kind: 'blackjack',
    holeCards: 2,
    structure: 'nl',
    rules: [
      'The player on the button is the dealer and banks the round. Everyone else bets from the big blind up to the max shown (what the dealer can cover), or sits it out.',
      'You get two cards face up and the dealer shows one. Hit, stand, or double down on your first two cards. Go over 21 and you lose. Aces count 1 or 11, face cards 10.',
      'The dealer draws to 17 and stands on all 17s. Beat the dealer to win even money; blackjack pays 3 to 2; ties push. One round, then the rotation moves on.',
    ],
  },
};

export const DEFAULT_VARIANT = 'nlh';

export function deckSizeFor(variantId) {
  return VARIANTS[variantId].deck === 'royal' ? 20 : 52;
}

// Players a variant can deal to: every hole card, plus each board's five
// cards and three burns, has to come out of one deck.
export function maxPlayersFor(variantId, { boards } = {}) {
  const v = VARIANTS[variantId];
  if (v.kind) return 10; // Sheets and Blackjack reshuffle when the deck runs out
  const b = boards || v.boards || 1;
  if (v.grid) return Math.min(10, Math.floor((deckSizeFor(variantId) - 9 - 3) / v.holeCards));
  if (v.personalRiver) return Math.min(10, Math.floor((deckSizeFor(variantId) - 4 - 3) / (v.holeCards + 1)));
  return Math.min(10, Math.floor((deckSizeFor(variantId) - b * 8) / v.holeCards));
}
