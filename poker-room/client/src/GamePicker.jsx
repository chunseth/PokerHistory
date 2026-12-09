import React from 'react';
import { GAME_GROUPS } from './api.js';

// The game you deal when you're next on the button, and whether it's a bomb
// pot (NLH and Omaha games). On a one-game table only the bomb pot choice shows.
export default function GamePicker({ variants, current, bomb, dealersChoice, tableVariant, players, onPick, onBomb, onClose, onRules }) {
  const picked = dealersChoice ? current || 'nlh' : tableVariant;
  const pv = variants.find((x) => x.id === picked);
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="panel narrow game-picker" onClick={(e) => e.stopPropagation()}>
        <h3>{dealersChoice ? 'Your game' : 'Your button'}</h3>
        <p className="muted small">
          {dealersChoice
            ? "It's dealt the next time you're on the button. If you don't pick, it's No-Limit Hold'em."
            : 'When you have the button, you can make the next hand a bomb pot.'}
        </p>
        {dealersChoice &&
          GAME_GROUPS.map((g) => (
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
                      className={`pill ${picked === id ? 'on' : ''}`}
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
        <label className={`check bomb-check ${pv?.bombOk ? '' : 'disabled'}`} title={pv?.bombOk ? '' : 'Bomb pots are for NLH and Omaha games'}>
          <input type="checkbox" checked={Boolean(bomb) && Boolean(pv?.bombOk)} disabled={!pv?.bombOk} onChange={(e) => onBomb(e.target.checked)} />
          Make it a bomb pot
          <span className="faint small">{pv?.bombOk ? ' everyone puts in 2 big blinds and the hand starts on the flop' : ' (NLH and Omaha games only)'}</span>
        </label>
        <div className="modal-actions">
          <button type="button" className="text-btn" onClick={() => onRules(picked)}>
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
