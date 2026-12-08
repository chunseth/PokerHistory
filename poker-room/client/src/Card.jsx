import React from 'react';

const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };

export default function Card({ card, size = 'md', dim = false, highlight = false }) {
  if (card === null || card === undefined) {
    return <div className={`card back ${size}`} aria-label="Face-down card" />;
  }
  const rank = card[0] === 'T' ? '10' : card[0];
  const suit = card[1];
  return (
    <div className={`card face ${size} suit-${suit} ${dim ? 'dim' : ''} ${highlight ? 'hl' : ''}`} aria-label={`${rank}${SUIT[suit]}`}>
      <span className="rank">{rank}</span>
      <span className="pip">{SUIT[suit]}</span>
    </div>
  );
}
