import React from 'react';
import { fmt } from './money.js';

const HIGH_RANKS = [
  ['Royal flush', 'A K Q J 10, all one suit'],
  ['Straight flush', 'Five in a row, one suit (e.g. 9 8 7 6 5 of hearts)'],
  ['Four of a kind', 'Four cards of one rank'],
  ['Full house', 'Three of a kind plus a pair'],
  ['Flush', 'Any five of one suit'],
  ['Straight', 'Five in a row, mixed suits. A can be high (A K Q J 10) or low (5 4 3 2 A)'],
  ['Three of a kind', 'Three cards of one rank'],
  ['Two pair', 'Two different pairs'],
  ['One pair', 'Two cards of one rank'],
  ['High card', 'None of the above: highest card plays, then the next'],
];
const GUTS_RANKS = [
  ['Three of a kind', 'e.g. 7 7 7'],
  ['Straight flush', 'Three in a row, one suit (A-2-3 counts)'],
  ['Straight', 'Three in a row'],
  ['Flush', 'Three of one suit'],
  ['Pair', 'Two of a rank'],
  ['High card', 'Highest card, then the next'],
];

const word = (n) => ['zero', 'one', 'two', 'three', 'four', 'five', 'six'][n] || String(n);

// Step-by-step flow of a hand, built from how the game is set up.
function handFlow(v, config) {
  const steps = [];
  const blinds = `${fmt(config.smallBlind)}/${fmt(config.bigBlind)}`;
  steps.push(
    `Before the cards: the two players left of the button post the blinds (${blinds} at this table)${config.ante ? `, and everyone antes ${fmt(config.ante)}` : ''}. The button moves one seat left every hand.`,
  );
  steps.push(`Everyone gets ${word(v.holeCards)} cards face down${v.preflopBoardCards ? ', and the first card of the flop is turned face up right away' : ''}.`);
  steps.push('Preflop betting starts with the player left of the big blind and goes around the table. Fold, call, or raise.');
  const discards = v.discards || (v.discard ? [v.discard] : []);
  const discardAfter = (street) => discards.find((d) => d.after === street);
  const addDiscard = (street) => {
    const d = discardAfter(street);
    if (d) steps.push(`Discard: when that betting is done, everyone still in throws away ${word(d.count)} card${d.count > 1 ? 's' : ''} at the same time.`);
  };
  addDiscard('preflop');
  if (v.grid) {
    steps.push('Top row of the grid: 3 cards face up, then a betting round (from here on, betting starts left of the button).');
    steps.push('Bottom row: 3 more cards, then a betting round.');
    steps.push('Middle row: the last 3 cards, then the final betting round.');
  } else if (v.layout) {
    steps.push('The flops: three separate flops of 3 cards each come out together, then a betting round (from here on, betting starts left of the button).');
    steps.push('The turns: two turn cards, then a betting round.');
    steps.push('The river: one river card everyone shares, then the final betting round.');
  } else {
    const two = v.boards === 2;
    steps.push(`The flop: ${two ? 'two boards get' : ''} 3 cards face up${two ? ' each' : ''}, then a betting round (from here on, betting starts with the first player left of the button).`);
    addDiscard('flop');
    steps.push(`The turn: ${two ? 'one more card on each board' : 'a fourth card'}, then a betting round.`);
    addDiscard('turn');
    steps.push(
      v.redRiver
        ? 'The river: a fifth card. If it is red (hearts or diamonds), another river comes, and again until a black card lands. Then the final betting round.'
        : `The river: ${two ? 'a fifth card on each board' : 'a fifth card'}, then the final betting round.`,
    );
  }
  steps.push('Showdown: if two or more players are left, cards are turned over and the best hand wins. If everyone else folds, the last player wins without showing.');
  return steps;
}

function makingHand(v) {
  if (v.lines) return 'Your hand is exactly your 2 cards plus one full row, column or diagonal of the grid (8 lines to choose from). The best one counts.';
  if (v.boardSets) return 'Pick one flop, one turn and the river as your board (6 combinations). Then use both, one, or none of your cards with it to make the best five. The best combination counts.';
  if (v.family === 'omaha') return 'Your five-card hand must use exactly 2 of your cards and exactly 3 board cards. Not one, not three. A board with four hearts does not give you a flush unless you hold two hearts.';
  const [, max] = v.use || [0, 2];
  return `Make the best five-card hand from the board plus your cards, using up to ${word(max)} of your cards in any mix (${max === 2 ? 'both, one, or none, so the board itself can play' : 'any number'}).`;
}

function betting(v) {
  if (v.structure === 'pl')
    return [
      'Pot-limit: the most you can bet or raise is the size of the pot. A pot-size raise counts your call first: call, then raise by everything in the middle (3 × the bet + the pot before it).',
      'A raise must be at least as big as the last bet or raise. Players who are all in can win only the chips they matched; the rest go to a side pot.',
    ];
  return [
    'No-limit: you can bet or raise any amount up to your whole stack at any time.',
    'A raise must be at least as big as the last bet or raise. The ⅓, ½, ⅔, ¾ and Pot buttons size it for you, counting your call first.',
    'If someone is all in for less, they can win only what they matched from each player; extra chips go to a side pot.',
  ];
}

function winning(v) {
  const out = [];
  if (v.hiLo) {
    out.push('High and low split the pot. Half goes to the best high hand, half to the best low hand that qualifies (8 or lower, see the rules above).');
    out.push('If no one has a qualifying low, the best high hand wins it all. One player can win both halves (a scoop).');
  } else out.push('Highest hand wins (rankings below). Exact ties split the pot; any odd chip goes to the first winner left of the button.');
  if (v.boards === 2) out.push('Two boards: the pot is cut in half, one half for each board. Win both boards to scoop the pot.');
  return out;
}

function Section({ title, children }) {
  return (
    <section className="rules-section">
      <h4>{title}</h4>
      {children}
    </section>
  );
}

// The rules of one game. When `gate` is set, the hand is waiting on you.
export default function RulesModal({ variant: v, config = { smallBlind: 1, bigBlind: 2 }, gate, onClose }) {
  if (!v) return null;
  const poker = !v.kind;
  return (
    <div className="modal-back" onClick={gate ? undefined : onClose}>
      <div className="panel narrow rules" role="dialog" aria-labelledby="rules-title" onClick={(e) => e.stopPropagation()}>
        <div className="group-label">{gate ? 'New game for you' : 'How to play'}</div>
        <h3 id="rules-title">{v.name}</h3>
        <div className="rules-scroll">
          <Section title={poker ? 'The short version' : 'How it works'}>
            <ol className="rules-list">
              {v.rules.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ol>
          </Section>
          {poker && (
            <>
              <Section title="How a hand goes">
                <ol className="rules-list">
                  {handFlow(v, config).map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ol>
              </Section>
              <Section title="Making your hand">
                <p>{makingHand(v)}</p>
              </Section>
              <Section title="Betting">
                {betting(v).map((r, i) => (
                  <p key={i}>{r}</p>
                ))}
              </Section>
              <Section title="Who wins">
                {winning(v).map((r, i) => (
                  <p key={i}>{r}</p>
                ))}
              </Section>
            </>
          )}
          {(poker || v.kind === 'guts') && (
            <details className="rules-ranks">
              <summary>Hand rankings, best to worst</summary>
              <ol>
                {(v.kind === 'guts' ? GUTS_RANKS : HIGH_RANKS).map(([n, d]) => (
                  <li key={n}>
                    <b>{n}</b> <span className="muted">{d}</span>
                  </li>
                ))}
              </ol>
            </details>
          )}
        </div>
        {gate && <p className="muted small">The next hand starts once you've read this.</p>}
        <button className="primary big" onClick={onClose} autoFocus>
          {gate ? 'Got it, deal me in' : 'Close'}
        </button>
      </div>
    </div>
  );
}
