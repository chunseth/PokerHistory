import React, { useEffect, useState } from 'react';
import { SERVER, createRoom, fetchVariants, playerToken, saveName, savedName } from './api.js';
import TableSettingsForm, { DEFAULT_SETTINGS, settingsPayload } from './TableSettingsForm.jsx';
import Card from './Card.jsx';
import CardBackPicker from './CardBackPicker.jsx';

// Accept a full invite link, a path like /poker/r/abc123, or just the code.
function roomCode(input) {
  const t = input.trim();
  const m = t.match(/\/r\/([^/?#\s]+)/);
  return (m ? m[1] : t).replace(/[^A-Za-z0-9_-]/g, '');
}

// Load the same document as an invite link. The table locks scrolling on
// phones, so it must not inherit the long setup form's scroll position.
function openRoom(id) {
  window.location.assign(import.meta.env.BASE_URL + 'r/' + encodeURIComponent(id));
}

export default function Home() {
  const [variants, setVariants] = useState([]);
  const [form, setForm] = useState({ name: savedName(), roomName: '' });
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState('create');
  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState('');
  const [showBacks, setShowBacks] = useState(false);

  useEffect(() => {
    // Back can restore the form from the browser cache mid-submit.
    const restoreForm = (event) => { if (event.persisted) setBusy(false); };
    window.addEventListener('pageshow', restoreForm);
    fetchVariants().then(setVariants).catch(() => setError('Cannot reach the server'));
    return () => window.removeEventListener('pageshow', restoreForm);
  }, []);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    if (!form.name.trim()) return setError('Pick a name first');
    setBusy(true);
    setError('');
    try {
      saveName(form.name.trim());
      const { id } = await createRoom({
        name: form.roomName || `${form.name.trim()}'s table`,
        token: playerToken(), // makes you the host
        ...settingsPayload(settings),
      });
      openRoom(id);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  async function join(e) {
    e.preventDefault();
    const code = roomCode(joinCode);
    if (!code) return setJoinError('Paste the invite link or the table code.');
    setJoinError('');
    setBusy(true);
    try {
      const r = await fetch(`${SERVER}/api/rooms/${encodeURIComponent(code)}`);
      if (r.status === 404) throw new Error('No open table has that code. Check the link with whoever invited you.');
      if (!r.ok) throw new Error('Cannot reach the server');
      openRoom(code);
    } catch (err) {
      setJoinError(err.message === 'Failed to fetch' ? 'Cannot reach the server' : err.message);
      setBusy(false);
    }
  }

  return (
    <>
    <nav className="home-nav">
      <a href={import.meta.env.BASE_URL} className="brand" aria-label="Felt home">
        <span className="brand-mark" aria-hidden="true">
          <Card card="Ah" size="sm" className="mark-1" />
          <Card card="Ks" size="sm" className="mark-2" />
        </span>
        <span className="logo small">Felt</span>
      </a>
    </nav>
    <div className="home">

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
          <p className="muted small">You can watch right away. Pick your name and stack when you take a seat.</p>
          <label>
            Invite link or table code
            <input value={joinCode} onChange={(e) => setJoinCode(e.target.value)} placeholder="chunkford.us/poker/r/…" autoFocus={window.matchMedia('(hover: hover) and (pointer: fine)').matches} spellCheck={false} />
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
          <input value={form.name} onChange={set('name')} maxLength={20} placeholder="e.g. Seth" autoFocus={window.matchMedia('(hover: hover) and (pointer: fine)').matches} />
        </label>
        <label>
          <span>
            Table name <span className="faint">(optional)</span>
          </span>
          <input value={form.roomName} onChange={set('roomName')} maxLength={40} placeholder="Friday home game" />
        </label>

        <TableSettingsForm f={settings} setF={setSettings} variants={variants} />
        <p className="muted small">You're the host: you can change any of this from the table later.</p>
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
    </>
  );
}
