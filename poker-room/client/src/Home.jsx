import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createRoom, fetchVariants, saveName, savedName } from './api.js';

const GROUPS = [
  { label: "Hold'em", ids: ['nlhe', 'plhe', 'lhe', 'shortdeck'] },
  { label: 'Omaha', ids: ['plo', 'plo5', 'plo6', 'nlo'] },
  { label: 'Omaha Hi-Lo', ids: ['plo8', 'plo58', 'o8'] },
];

export default function Home() {
  const nav = useNavigate();
  const [variants, setVariants] = useState([]);
  const [form, setForm] = useState({
    name: savedName(),
    roomName: '',
    variant: 'nlhe',
    smallBlind: 1,
    bigBlind: 2,
    ante: 0,
    actionSeconds: 30,
    seats: 6,
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchVariants().then(setVariants).catch(() => setError('Cannot reach the server'));
  }, []);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const v = variants.find((x) => x.id === form.variant);

  async function submit(e) {
    e.preventDefault();
    if (!form.name.trim()) return setError('Pick a name first');
    setBusy(true);
    setError('');
    try {
      saveName(form.name.trim());
      const bb = Number(form.bigBlind);
      const { id } = await createRoom({
        name: form.roomName || `${form.name.trim()}'s table`,
        variant: form.variant,
        smallBlind: Number(form.smallBlind),
        bigBlind: bb,
        ante: Number(form.ante),
        minBuyIn: bb * 20,
        maxBuyIn: bb * 100,
        maxSeats: Math.min(Number(form.seats), v?.maxSeats ?? 9),
        actionSeconds: Number(form.actionSeconds),
      });
      nav(`/r/${id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="home">
      <header className="home-head">
        <div className="logo">Felt</div>
        <p>Start a table, send the link, and deal. Hold'em and Omaha, play chips, no sign-up.</p>
      </header>
      <form className="panel create" onSubmit={submit}>
        <label>
          Your name
          <input value={form.name} onChange={set('name')} maxLength={20} placeholder="e.g. Seth" autoFocus />
        </label>
        <label>
          Table name <span className="muted">(optional)</span>
          <input value={form.roomName} onChange={set('roomName')} maxLength={40} placeholder="Friday home game" />
        </label>

        <fieldset className="games">
          <legend>Game</legend>
          {GROUPS.map((g) => (
            <div key={g.label} className="game-group">
              <div className="group-label">{g.label}</div>
              <div className="chips-row">
                {g.ids.map((id) => {
                  const vv = variants.find((x) => x.id === id);
                  if (!vv) return null;
                  return (
                    <button
                      type="button"
                      key={id}
                      className={`pill ${form.variant === id ? 'on' : ''}`}
                      onClick={() => setForm({ ...form, variant: id })}
                      title={vv.name}
                    >
                      {vv.short}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          {v && (
            <p className="muted small">
              {v.name}: {v.holeCards} hole cards, {v.structure === 'nl' ? 'no-limit' : v.structure === 'pl' ? 'pot-limit' : 'fixed-limit'}
              {v.hiLo ? ', high and 8-or-better low split the pot' : ''}
              {v.shortDeck ? ', 36-card deck, flush beats full house, trips beat a straight' : ''}. Up to {v.maxSeats} seats.
            </p>
          )}
        </fieldset>

        <div className="row3">
          <label>
            Small blind
            <input type="number" min="0" value={form.smallBlind} onChange={set('smallBlind')} />
          </label>
          <label>
            Big blind
            <input type="number" min="1" value={form.bigBlind} onChange={set('bigBlind')} />
          </label>
          <label>
            Ante
            <input type="number" min="0" value={form.ante} onChange={set('ante')} />
          </label>
        </div>
        <div className="row3">
          <label>
            Seats
            <select value={form.seats} onChange={set('seats')}>
              {Array.from({ length: (v?.maxSeats ?? 9) - 1 }, (_, i) => i + 2).map((k) => (
                <option key={k} value={k}>
                  {k === 2 ? 'Heads-up (2)' : k}
                </option>
              ))}
            </select>
          </label>
          <label>
            Seconds to act
            <input type="number" min="5" max="300" value={form.actionSeconds} onChange={set('actionSeconds')} />
          </label>
        </div>
        <p className="muted small">Buy-ins run from 20 to 100 big blinds. You can change all of this from the table later.</p>
        {error && <div className="error">{error}</div>}
        <button className="primary big" disabled={busy}>
          {busy ? 'Opening table…' : 'Create table'}
        </button>
      </form>
    </div>
  );
}
