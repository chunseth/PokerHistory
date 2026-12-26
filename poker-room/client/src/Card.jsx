import React from 'react';
import { backImage, skinId, skinValue, useCardBack } from './cardBack.js';

const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
const SUIT_NAME = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };

export function CardBack({ size = 'md', image, className = '' }) {
  const saved = useCardBack();
  const value = image === undefined ? saved : image;
  const src = backImage(value);
  const skin = skinId(value);
  return (
    <div className={`card back ${size} ${src ? 'custom' : ''} ${skin ? `skin skin-${skin}` : ''} ${className}`} aria-label="Face-down card">
      <div className="back-art" style={src ? { backgroundImage: `url("${src}")` } : undefined} />
    </div>
  );
}

export default function Card({ card, back, size = 'md', dim = false, highlight = false, className = '' }) {
  // A seat's own design (shared with the table) wins; otherwise the viewer's pick.
  if (card === null || card === undefined) return <CardBack size={size} className={className} image={back ? skinValue(back) : undefined} />;
  const rank = card[0] === 'T' ? '10' : card[0];
  const suit = card[1];
  return (
    <div
      className={`card face ${size} suit-${suit} ${dim ? 'dim' : ''} ${highlight ? 'hl' : ''} ${className}`}
      aria-label={`${rank} of ${SUIT_NAME[suit]}`}
    >
      <span className="index">
        <span className="rank">{rank}</span>
        <span className="pip">{SUIT[suit]}</span>
      </span>
      <span className="big-pip" aria-hidden="true">
        {SUIT[suit]}
      </span>
    </div>
  );
}
