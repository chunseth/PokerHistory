import React, { useState } from 'react';
import { fmt } from './money.js';

// Ask for a seat: name and stack. The host approves unless it's their table.
export default function SeatRequest({ seat, config, defaultName, needsApproval, onCancel, onSubmit }) {
  const [name, setName] = useState(defaultName);
  const [amount, setAmount] = useState(Math.min(config.maxBuyIn, Math.max(config.minBuyIn, config.bigBlind * 100)));
  const [busy, setBusy] = useState(false);
  return (
    <div className="modal-back" onClick={onCancel}>
      <form
        className="panel narrow"
        onClick={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          setBusy(true);
          await onSubmit({ name: name.trim(), buyIn: Number(amount) });
          setBusy(false);
        }}
      >
        <h3>Take seat {seat + 1}</h3>
        <label>
          Your name
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={20} placeholder="e.g. Seth" autoFocus={window.matchMedia('(hover: hover) and (pointer: fine)').matches} />
        </label>
        <label>
          Stack
          <div className="buyin-amount mono">{fmt(amount)}</div>
          <input type="range" min={config.minBuyIn} max={config.maxBuyIn} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <div className="range-ends muted small">
          <span>{fmt(config.minBuyIn)}</span>
          <span>{fmt(config.maxBuyIn)}</span>
        </div>
        {needsApproval && <p className="muted small">The host will get your request and seat you once they approve it.</p>}
        <div className="modal-actions">
          <button type="button" className="ghost" onClick={onCancel}>
            Cancel
          </button>
          <button className="primary" disabled={busy || !name.trim()}>
            {needsApproval ? 'Ask to sit' : 'Sit down'}
          </button>
        </div>
      </form>
    </div>
  );
}
