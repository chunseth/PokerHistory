import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SERVER, createRoom, fetchVariants, saveName, savedName } from './api.js';
import Card from './Card.jsx';
import CardBackPicker from './CardBackPicker.jsx';

// Accept a full invite link, a path like /poker/r/abc123, or just the code.
function roomCode(input) {
  const t = input.trim();
  const m = t.match(/\/r\/([^/?#\s]+)/);
  return (m ? m[1] : t).replace(/[^A-Za-z0-9_-]/g, '');
}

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
  const [mode, setMode] = useState('create');
  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState('');
  const [showBacks, setShowBacks] = useState(false);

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

  async function join(e) {
    e.preventDefault();
    const code = roomCode(joinCode);
    if (!code) return setJoinError('Paste the invite link or the table code.');
    if (!form.name.trim()) return setJoinError('Pick a name first');
    setJoinError('');
    setBusy(true);
    try {
      const r = await fetch(`${SERVER}/api/rooms/${encodeURIComponent(code)}`);
      if (r.status === 404) throw new Error('No open table has that code. Check the link with whoever invited you.');
      if (!r.ok) throw new Error('Cannot reach the server');
      saveName(form.name.trim());
      nav(`/r/${code}`);
    } catch (err) {
      setJoinError(err.message === 'Failed to fetch' ? 'Cannot reach the server' : err.message);
      setBusy(false);
    }
  }

  return (
    <div className="home">
      <header className="home-head">
        <div className="hero-hand" aria-hidden="true">
          <Card card={null} size="xl" className="fan-1" />
          <Card card="Ah" size="xl" className="fan-2" />
          <Card card="Ks" size="xl" className="fan-3" />
        </div>
        <h1 className="logo">Felt</h1>
        <p>Private poker tables for friends. Start one, send the link, deal.</p>
      </header>

      <div className="segmented" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'create'} className={mode === 'create' ? 'on' : ''} onClick={() => setMode('create')}>
          New table
        </button>
        <button type="button" role="tab" aria-selected={mode === 'join'} className={mode === 'join' ? 'on' : ''} onClick={() => setMode('join')}>
          Join a table
        </button>
      </div>

      {mode === 'join' && (
        <form className="panel" onSubmit={join}>
          <label>
            Your name
            <input value={form.name} onChange={set('name')} maxLength={20} placeholder="e.g. Seth" />
          </label>
          <label>
            Invite link or table code
            <input value={joinCode} onChange={(e) => setJoinCode(e.target.value)} placeholder="chunkford.us/poker/r/…" autoFocus spellCheck={false} />
          </label>
          {joinError && <div className="error">{joinError}</div>}
          <button className="primary big" disabled={busy}>
            {busy ? 'Finding table…' : 'Join table'}
          </button>
        </form>
      )}

      {mode === 'create' && (
      <form className="panel create" onSubmit={submit}>
        <label>
          Your name
          <input value={form.name} onChange={set('name')} maxLength={20} placeholder="e.g. Seth" autoFocus />
        </label>
        <label>
          <span>
            Table name <span className="faint">(optional)</span>
          </span>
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
      )}

      <button type="button" className="text-btn home-backs" onClick={() => setShowBacks(true)}>
        Choose your card back
      </button>
      {showBacks && <CardBackPicker onClose={() => setShowBacks(false)} />}
    </div>
  );
}
