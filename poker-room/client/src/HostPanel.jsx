import React, { useState } from 'react';
import TableSettingsForm, { settingsFromState, settingsPayload } from './TableSettingsForm.jsx';

export default function HostPanel({ state, variants, send, onClose, onCardBack }) {
  const [f, setF] = useState(() => settingsFromState(state));
  const [roomName, setRoomName] = useState(state.name);
  const [msg, setMsg] = useState('');
  const others = [...state.seats.filter((s) => !s.empty && s.playerId !== state.you.id), ...state.spectators.filter((s) => s.id !== state.you.id)];

  async function save(e) {
    e.preventDefault();
    const res = await send('settings', { roomName, ...settingsPayload(f) });
    if (!res?.error) setMsg(state.hand && !state.hand.ended ? 'Saved. Game changes start next hand.' : 'Saved.');
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <form className="panel wide" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <div className="panel-head">
          <h3>Settings</h3>
          <span className="panel-head-actions">
            <button type="button" className="ghost" onClick={onCardBack}>
              Card back
            </button>
            {!state.running && (
              <button type="button" className="primary" onClick={() => send('start')}>
                Start dealing
              </button>
            )}
          </span>
        </div>
        <label>
          Table name
          <input value={roomName} onChange={(e) => setRoomName(e.target.value)} maxLength={40} />
        </label>
        <TableSettingsForm f={f} setF={setF} variants={variants} lockCents />
        {msg && <div className="ok">{msg}</div>}
        <div className="modal-actions sticky-actions">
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
