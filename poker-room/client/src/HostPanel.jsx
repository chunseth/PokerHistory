import React, { useState } from 'react';

export default function HostPanel({ state, variants, send, onClose }) {
  const c = state.config;
  const [f, setF] = useState({
    roomName: state.name,
    variant: c.variant,
    smallBlind: c.smallBlind,
    bigBlind: c.bigBlind,
    ante: c.ante,
    minBuyIn: c.minBuyIn,
    maxBuyIn: c.maxBuyIn,
    maxSeats: c.maxSeats,
    actionSeconds: state.actionSeconds,
  });
  const [msg, setMsg] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const v = variants.find((x) => x.id === f.variant);
  const others = [...state.seats.filter((s) => !s.empty && s.playerId !== state.you.id), ...state.spectators.filter((s) => s.id !== state.you.id)];

  async function save(e) {
    e.preventDefault();
    const res = await send('settings', {
      ...f,
      maxSeats: Math.min(Number(f.maxSeats), v?.maxSeats ?? 10),
    });
    if (!res?.error) {
      setMsg(state.hand && !state.hand.ended ? 'Saved. Changes start next hand.' : 'Saved.');
    }
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <form className="panel wide" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <div className="panel-head">
          <h3>Host settings</h3>
          {state.running ? (
            <button type="button" className="ghost" onClick={() => send('pause')}>
              Pause after this hand
            </button>
          ) : (
            <button type="button" className="primary" onClick={() => send('start')}>
              Start dealing
            </button>
          )}
        </div>
        <label>
          Table name
          <input value={f.roomName} onChange={set('roomName')} maxLength={40} />
        </label>
        <label>
          Game
          <select value={f.variant} onChange={set('variant')}>
            {variants.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        <div className="row3">
          <label>
            Small blind
            <input type="number" min="0" value={f.smallBlind} onChange={set('smallBlind')} />
          </label>
          <label>
            Big blind
            <input type="number" min="1" value={f.bigBlind} onChange={set('bigBlind')} />
          </label>
          <label>
            Ante
            <input type="number" min="0" value={f.ante} onChange={set('ante')} />
          </label>
        </div>
        <div className="row3">
          <label>
            Min buy-in
            <input type="number" min="1" value={f.minBuyIn} onChange={set('minBuyIn')} />
          </label>
          <label>
            Max buy-in
            <input type="number" min="1" value={f.maxBuyIn} onChange={set('maxBuyIn')} />
          </label>
          <label>
            Seats (max {v?.maxSeats ?? 10})
            <input type="number" min="2" max={v?.maxSeats ?? 10} value={f.maxSeats} onChange={set('maxSeats')} />
          </label>
        </div>
        <label>
          Seconds to act
          <input type="number" min="5" max="300" value={f.actionSeconds} onChange={set('actionSeconds')} />
        </label>
        {msg && <div className="ok">{msg}</div>}
        <div className="modal-actions">
          <button type="button" className="ghost" onClick={onClose}>
            Close
          </button>
          <button className="primary">Save settings</button>
        </div>
        {others.length > 0 && (
          <div className="host-transfer">
            <div className="muted small">Make someone else the host</div>
            <div className="chips-row">
              {others.map((p) => (
                <button type="button" key={p.playerId || p.id} className="pill" onClick={() => send('transferHost', { to: p.playerId || p.id })}>
                  {p.name}
                </button>
              ))}
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
