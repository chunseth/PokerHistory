import React, { useState } from 'react';
import { fmt, toInput, fromInput, inputStep } from './money.js';

// Host only: change a seated player's chips, or take them off the table.
export default function PlayerModal({ state, seatIndex, send, onClose }) {
  const seat = state.seats[seatIndex];
  const [amount, setAmount] = useState(() => toInput(state.config.maxBuyIn ? Math.min(state.config.maxBuyIn, 100 * state.config.bigBlind) : 100 * state.config.bigBlind));
  const [msg, setMsg] = useState('');
  if (!seat || seat.empty) return null;
  const inHand = state.hand && !state.hand.ended && seat.inHand;
  const pending = seat.chipOps || [];

  const apply = async (kind) => {
    const value = fromInput(amount);
    if (!(value >= 0) || (kind !== 'set' && value <= 0)) return setMsg('Enter an amount.');
    const res = await send('adjustChips', { seat: seatIndex, kind, amount: value });
    if (res?.error) return;
    if (res?.pending) setMsg(`Done when this hand ends.`);
    else onClose();
  };

  return (
    <div className="modal-back" onClick={onClose}>
      <form
        className="panel narrow player-modal"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          apply('add');
        }}
      >
        <h3>{seat.name}</h3>
        <div className="muted small">Seat {seatIndex + 1}</div>
        <div className="buyin-amount mono">{fmt(seat.stack)}</div>
        {inHand && <p className="muted small">They're in a hand, so changes happen when it ends.</p>}
        {pending.length > 0 && (
          <p className="muted small">
            Waiting for this hand to end: {pending.map((op) => (op.kind === 'set' ? `set to ${fmt(op.amount)}` : `${op.kind} ${fmt(op.amount)}`)).join(', ')}
          </p>
        )}
        <label>
          Amount
          <input className="mono" type="number" inputMode="decimal" min={0} step={inputStep()} value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus={window.matchMedia('(hover: hover) and (pointer: fine)').matches} />
        </label>
        <div className="chip-ops">
          <button type="submit" className="primary">
            Add
          </button>
          <button type="button" className="ghost" onClick={() => apply('remove')}>
            Remove
          </button>
          <button type="button" className="ghost" onClick={() => apply('set')}>
            Set to
          </button>
        </div>
        {msg && <div className="ok">{msg}</div>}
        <div className="modal-actions">
          {seat.playerId !== state.you.id && (
            <button
              type="button"
              className="ghost danger"
              onClick={async () => {
                if (!confirm(`Remove ${seat.name} from the table?`)) return;
                const res = await send('kick', { seat: seatIndex });
                if (!res?.error) onClose();
              }}
            >
              Remove from table
            </button>
          )}
          <button type="button" className="ghost" onClick={onClose}>
            Close
          </button>
        </div>
      </form>
    </div>
  );
}
