import React from 'react';
import { GAME_GROUPS } from './api.js';

// Dealer's choice: pick the game you'll deal when you're left of the big blind.
export default function GamePicker({ variants, current, players, onPick, onClose, onRules }) {
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="panel narrow game-picker" onClick={(e) => e.stopPropagation()}>
        <h3>Your game</h3>
        <p className="muted small">It's dealt the next time you're left of the big blind. If you don't pick, it's No-Limit Hold'em.</p>
        {GAME_GROUPS.map((g) => (
          <div key={g.label} className="game-group">
            <div className="group-label">{g.label}</div>
            <div className="chips-row">
              {g.ids.map((id) => {
                const v = variants.find((x) => x.id === id);
                if (!v) return null;
                const tooMany = players > v.maxPlayers;
                return (
                  <button
                    key={id}
                    type="button"
                    className={`pill ${(current || 'nlh') === id ? 'on' : ''}`}
                    disabled={tooMany}
                    title={tooMany ? `Up to ${v.maxPlayers} players` : v.name}
                    onClick={() => onPick(id)}
                  >
                    {v.short}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        <div className="modal-actions">
          <button type="button" className="text-btn" onClick={() => onRules(current || 'nlh')}>
            Rules for this game
          </button>
          <button type="button" className="primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
