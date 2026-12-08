import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { connect, emit, fetchVariants, playerToken, saveName, savedName } from './api.js';
import TableView from './TableView.jsx';
import ActionBar from './ActionBar.jsx';
import HostPanel from './HostPanel.jsx';
import SidePanel from './SidePanel.jsx';
import CardBackPicker from './CardBackPicker.jsx';

export default function Room() {
  const { roomId } = useParams();
  const [state, setState] = useState(null);
  const [name, setName] = useState(savedName());
  const [askName, setAskName] = useState(!savedName());
  const [status, setStatus] = useState('connecting');
  const [fatal, setFatal] = useState('');
  const [toast, setToast] = useState('');
  const [buyInSeat, setBuyInSeat] = useState(null);
  const [showHost, setShowHost] = useState(false);
  const [showAddChips, setShowAddChips] = useState(false);
  const [showBacks, setShowBacks] = useState(false);
  const [variants, setVariants] = useState([]);
  const [clockOffset, setClockOffset] = useState(0);
  const socketRef = useRef(null);

  useEffect(() => {
    fetchVariants().then(setVariants).catch(() => {});
  }, []);

  // Connect once we have a name; rejoin automatically after reconnects.
  useEffect(() => {
    if (askName) return undefined;
    const socket = connect();
    socketRef.current = socket;
    const join = async () => {
      const res = await emit(socket, 'join', { roomId, token: playerToken(), name });
      if (res.error) {
        setFatal(res.error);
        setStatus('error');
      } else setStatus('live');
    };
    socket.on('connect', join);
    socket.on('disconnect', () => setStatus('reconnecting'));
    socket.on('state', (s) => {
      setClockOffset(s.serverNow - Date.now());
      setState(s);
    });
    return () => socket.close();
  }, [roomId, askName]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = useCallback(async (event, payload) => {
    const res = await emit(socketRef.current, event, payload);
    if (res?.error) {
      setToast(res.error);
      setTimeout(() => setToast(''), 3500);
    }
    return res;
  }, []);

  const mySeat = state?.seats.find((s) => s.index === state.you.seat);
  const link = typeof window !== 'undefined' ? window.location.href : '';
  const variant = useMemo(() => variants.find((v) => v.id === state?.config.variant), [variants, state?.config.variant]);

  if (askName) {
    return (
      <div className="center-screen">
        <form
          className="panel narrow"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            saveName(name.trim());
            setAskName(false);
          }}
        >
          <div className="logo small">Felt</div>
          <h2>You're invited to a table</h2>
          <p className="muted small">Pick the name other players will see. No account needed.</p>
          <label>
            Your name at the table
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={20} autoFocus />
          </label>
          <button className="primary big">Join table</button>
        </form>
      </div>
    );
  }

  if (fatal) {
    return (
      <div className="center-screen">
        <div className="panel narrow">
          <h2>{fatal}</h2>
          <p className="muted">Rooms close a few hours after everyone leaves, or when the server restarts.</p>
          <Link className="button primary" to="/">
            Start a new table
          </Link>
        </div>
      </div>
    );
  }

  if (!state)
    return (
      <div className="center-screen">
        <div className="connecting muted">
          <span className="logo small">Felt</span>
          Connecting to the table…
        </div>
      </div>
    );

  const hand = state.hand;
  const seatedCount = state.seats.filter((s) => !s.empty).length;

  return (
    <div className="room">
      <header className="room-head">
        <Link to="/" className="logo small">
          Felt
        </Link>
        <div className="room-title">
          <div className="room-name">{state.name}</div>
          <div className="muted small">
            {variant?.name || state.config.variant} · {state.config.smallBlind}/{state.config.bigBlind}
            {state.config.ante ? ` · ante ${state.config.ante}` : ''}
            {hand && !hand.ended && (hand.variant !== state.config.variant || hand.bigBlind !== state.config.bigBlind)
              ? ' (from next hand)'
              : ''}
          </div>
        </div>
        <div className="head-actions">
          <button
            className="ghost"
            onClick={() => {
              navigator.clipboard?.writeText(link);
              setToast('Link copied. Send it to anyone you want at the table.');
              setTimeout(() => setToast(''), 3000);
            }}
          >
            Copy invite link
          </button>
          <button className="ghost" onClick={() => setShowBacks(true)}>
            Card back
          </button>
          {state.you.isHost && (
            <button className="ghost" onClick={() => setShowHost(true)}>
              Host settings
            </button>
          )}
          {status !== 'live' && <span className="badge warn">{status}…</span>}
        </div>
      </header>

      <main className="room-main">
        <div className="table-area">
          <TableView
            state={state}
            clockOffset={clockOffset}
            onSit={(seat) => (state.you.seat === -1 ? setBuyInSeat(seat) : null)}
            onKick={state.you.isHost ? (seat) => send('kick', { seat }) : null}
          />
          <div className="under-table">
            {!state.running && (
              <div className="banner">
                {state.you.isHost ? (
                  <>
                    {seatedCount < 2 ? 'Share the invite link. You need at least two players seated.' : 'Everyone ready?'}
                    <button className="primary" disabled={seatedCount < 2} onClick={() => send('start')}>
                      Deal
                    </button>
                  </>
                ) : (
                  'Waiting for the host to start the game.'
                )}
              </div>
            )}
            {state.running && state.waitingForPlayers && (
              <div className="banner">Waiting for at least two players with chips who aren't sitting out.</div>
            )}
            {state.you.seat === -1 && <div className="banner subtle">You're watching. Click an empty seat to sit down.</div>}

            {mySeat && (
              <ActionBar
                state={state}
                mySeat={mySeat}
                send={send}
                variant={variant}
                onAddChips={() => setShowAddChips(true)}
              />
            )}
          </div>
        </div>
        <SidePanel state={state} send={send} roomId={roomId} />
      </main>

      {buyInSeat !== null && (
        <BuyIn
          title={`Sit in seat ${buyInSeat + 1}`}
          min={state.config.minBuyIn}
          max={state.config.maxBuyIn}
          cta="Sit down"
          onCancel={() => setBuyInSeat(null)}
          onConfirm={async (amount) => {
            const res = await send('sit', { seat: buyInSeat, buyIn: amount });
            if (!res?.error) setBuyInSeat(null);
          }}
        />
      )}
      {showAddChips && mySeat && (
        <BuyIn
          title="Add chips"
          min={1}
          max={Math.max(1, state.config.maxBuyIn - mySeat.stack - (mySeat.pendingChips || 0))}
          cta="Add chips"
          note={hand && !hand.ended && mySeat.inHand ? 'Chips are added when this hand ends.' : null}
          onCancel={() => setShowAddChips(false)}
          onConfirm={async (amount) => {
            const res = await send('addChips', { amount });
            if (!res?.error) setShowAddChips(false);
          }}
        />
      )}
      {showHost && <HostPanel state={state} variants={variants} send={send} onClose={() => setShowHost(false)} />}
      {showBacks && <CardBackPicker onClose={() => setShowBacks(false)} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

function BuyIn({ title, min, max, cta, note, onCancel, onConfirm }) {
  const [amount, setAmount] = useState(max);
  return (
    <div className="modal-back" onClick={onCancel}>
      <form
        className="panel narrow"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          onConfirm(Number(amount));
        }}
      >
        <h3>{title}</h3>
        <div className="buyin-amount mono">{Number(amount).toLocaleString()}</div>
        <input type="range" min={min} max={max} value={amount} onChange={(e) => setAmount(e.target.value)} />
        <div className="range-ends muted small">
          <span>{min}</span>
          <span>{max}</span>
        </div>
        {note && <p className="muted small">{note}</p>}
        <div className="modal-actions">
          <button type="button" className="ghost" onClick={onCancel}>
            Cancel
          </button>
          <button className="primary">{cta}</button>
        </div>
      </form>
    </div>
  );
}
