import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { addRulesSeen, connect, emit, fetchVariants, playerToken, rulesSeen, saveName, savedName } from './api.js';
import RulesModal from './RulesModal.jsx';
import SeatRequest from './SeatRequest.jsx';
import GamePicker from './GamePicker.jsx';
import OptIn from './OptIn.jsx';
import { fmt, setCents } from './money.js';
import TableView from './TableView.jsx';
import ActionBar from './ActionBar.jsx';
import HostPanel from './HostPanel.jsx';
import SidePanel from './SidePanel.jsx';
import CardBackPicker from './CardBackPicker.jsx';

export default function Room() {
  const { roomId } = useParams();
  const [state, setState] = useState(null);
  const [status, setStatus] = useState('connecting');
  const [fatal, setFatal] = useState('');
  const [toast, setToast] = useState('');
  const [buyInSeat, setBuyInSeat] = useState(null);
  const [showHost, setShowHost] = useState(false);
  const [showAddChips, setShowAddChips] = useState(false);
  const [showBacks, setShowBacks] = useState(false);
  const [variants, setVariants] = useState([]);
  const [clockOffset, setClockOffset] = useState(0);
  const [showRules, setShowRules] = useState(null); // variant id
  const [showPicker, setShowPicker] = useState(false);
  const socketRef = useRef(null);

  useEffect(() => {
    fetchVariants().then(setVariants).catch(() => {});
  }, []);

  // Watch straight away, no name needed; rejoin automatically after reconnects.
  useEffect(() => {
    const socket = connect();
    socketRef.current = socket;
    const join = async () => {
      const res = await emit(socket, 'join', { roomId, token: playerToken(), name: savedName() || undefined, rulesSeen: rulesSeen() });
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
  }, [roomId]);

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
  const vById = useMemo(() => Object.fromEntries(variants.map((v) => [v.id, v])), [variants]);
  const variant = vById[state?.hand && !state.hand.ended ? state.hand.variant : state?.nextGame?.variant || state?.config.variant];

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

  setCents(state.config.cents); // before anything below formats chips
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
          <div className="muted small game-line">
            <button className="text-btn" onClick={() => setShowRules(variant?.id)} title="How to play">
              {hand && !hand.ended ? variant?.name : `Next: ${variant?.name || ''}`}
              {hand && !hand.ended && hand.bomb ? ' · bomb pot' : ''}
            </button>
            {' · '}
            {fmt(state.config.smallBlind)}/{fmt(state.config.bigBlind)}
            {state.config.ante ? ` · ante ${fmt(state.config.ante)}` : ''}
            {state.nextGame?.chooserName && (!hand || hand.ended) && (state.config.dealersChoice || state.nextGame.bomb) && (
              <span>
                {' · '}
                {state.nextGame.chooserName}'s {state.config.dealersChoice ? 'pick' : 'button'}
                {state.nextGame.bomb ? ' · bomb pot' : ''}
              </span>
            )}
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
            onSit={(seat) => (state.you.seat === -1 && !state.myRequest ? setBuyInSeat(seat) : null)}
            onPickGame={() => setShowPicker(true)}
            variants={vById}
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
            {state.waitingOnRules.length > 0 && !state.rulesPrompt && (
              <div className="banner subtle">Waiting for {state.waitingOnRules.join(', ')} to read the rules for {vById[state.nextGame?.variant]?.name}.</div>
            )}
            {state.you.isHost &&
              state.requests.map((r) => (
                <div key={r.id} className="banner request">
                  <span>
                    <b>{r.name}</b> wants seat {r.seat + 1} with {fmt(r.buyIn)}
                  </span>
                  <span className="request-actions">
                    <button className="ghost small" onClick={() => send('denySeat', { id: r.id })}>
                      Decline
                    </button>
                    <button className="primary" onClick={() => send('approveSeat', { id: r.id })}>
                      Approve
                    </button>
                  </span>
                </div>
              ))}
            {state.optIn && state.you.seat !== -1 && (
              <OptIn
                optIn={state.optIn}
                variant={vById[state.optIn.variant]}
                clockOffset={clockOffset}
                onAnswer={(join) => send('optIn', { join })}
              />
            )}
            {state.myRequest && (
              <div className="banner subtle">
                Waiting for the host to approve you for seat {state.myRequest.seat + 1}.
                <button className="ghost small" onClick={() => send('cancelRequest')}>
                  Cancel
                </button>
              </div>
            )}
            {state.you.seat === -1 && !state.myRequest && <div className="banner subtle">You're watching. Tap an empty seat to play.</div>}

            {mySeat && (
              <ActionBar
                state={state}
                mySeat={mySeat}
                send={send}
                variant={variant}
                onAddChips={() => setShowAddChips(true)}
                onPickGame={() => setShowPicker(true)}
                vById={vById}
              />
            )}
          </div>
        </div>
        <SidePanel state={state} send={send} roomId={roomId} />
      </main>

      {buyInSeat !== null && (
        <SeatRequest
          seat={buyInSeat}
          config={state.config}
          defaultName={savedName()}
          needsApproval={state.settings.seatApproval && !state.you.isHost}
          onCancel={() => setBuyInSeat(null)}
          onSubmit={async ({ name, buyIn }) => {
            saveName(name);
            const res = await send('requestSeat', { seat: buyInSeat, name, buyIn });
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
      {state.rulesPrompt && vById[state.rulesPrompt] && (
        <RulesModal
          gate
          config={state.config}
          variant={vById[state.rulesPrompt]}
          onClose={() => {
            addRulesSeen(state.rulesPrompt);
            send('rulesSeen', { variants: [state.rulesPrompt] });
          }}
        />
      )}
      {!state.rulesPrompt && showRules && vById[showRules] && <RulesModal config={state.config} variant={vById[showRules]} onClose={() => setShowRules(null)} />}
      {showPicker && mySeat && (
        <GamePicker
          variants={variants}
          current={mySeat.choice}
          bomb={mySeat.bombChoice}
          dealersChoice={state.config.dealersChoice}
          tableVariant={state.config.variant}
          players={state.seats.filter((s) => !s.empty && !s.sittingOut).length}
          onPick={(v) => send('chooseGame', { variant: v })}
          onBomb={(b) => send('chooseGame', { bomb: b })}
          onRules={(v) => {
            setShowPicker(false);
            setShowRules(v);
          }}
          onClose={() => setShowPicker(false)}
        />
      )}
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
        <div className="buyin-amount mono">{fmt(amount)}</div>
        <input type="range" min={min} max={max} value={amount} onChange={(e) => setAmount(e.target.value)} />
        <div className="range-ends muted small">
          <span>{fmt(min)}</span>
          <span>{fmt(max)}</span>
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
