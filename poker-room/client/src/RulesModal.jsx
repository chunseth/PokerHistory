import React from 'react';

// The rules of one game. When `gate` is set, the hand is waiting on you.
export default function RulesModal({ variant, gate, onClose }) {
  if (!variant) return null;
  return (
    <div className="modal-back" onClick={gate ? undefined : onClose}>
      <div className="panel narrow rules" role="dialog" aria-labelledby="rules-title" onClick={(e) => e.stopPropagation()}>
        <div className="group-label">{gate ? 'New game for you' : 'How to play'}</div>
        <h3 id="rules-title">{variant.name}</h3>
        <ol className="rules-list">
          {variant.rules.map((r, i) => (
            <li key={i}>{r}</li>
          ))}
        </ol>
        {gate && <p className="muted small">The next hand starts once you've read this.</p>}
        <button className="primary big" onClick={onClose} autoFocus>
          {gate ? 'Got it, deal me in' : 'Close'}
        </button>
      </div>
    </div>
  );
}
