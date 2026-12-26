import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { addRulesSeen, connect, emit, fetchVariants, playerToken, rulesSeen, saveName, savedName } from './api.js';
import RulesModal from './RulesModal.jsx';
import SeatRequest from './SeatRequest.jsx';
import GamePicker from './GamePicker.jsx';
import OptIn, { RunVote } from './OptIn.jsx';
import { fmt, setCents } from './money.js';
import TableView from './TableView.jsx';
import { loadCardBack, skinId, useCardBack } from './cardBack.js';
import ActionBar from './ActionBar.jsx';
import HostPanel from './HostPanel.jsx';
import SidePanel from './SidePanel.jsx';
import CardBackPicker from './CardBackPicker.jsx';
import PlayerModal from './PlayerModal.jsx';

const COACH_KEY = 'felt.coach.picker';

export default function Room() {
  const { roomId } = useParams();
  const [state, setState] = useState(null);
  const [status, setStatus] = useState('connecting');
  const [fatal, setFatal] = useState('');
  const [toast, setToast] = useState('');
  const [buyInSeat, setBuyInSeat] = useState(null);
  const [showHost, setShowHost] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [playerSeat, setPlayerSeat] = useState(null);
  const [coachDone, setCoachDone] = useState(() => {
    try {
      return localStorage.getItem(COACH_KEY) === '1';
    } catch {
      return false;
    }
  });
  const finishCoach = useCallback(() => {
    setCoachDone(true);
    try {
      localStorage.setItem(COACH_KEY, '1');
    } catch {
      /* private mode */
    }
  }, []);
  const [showBacks, setShowBacks] = useState(false);
  const [variants, setVariants] = useState([]);
  const [clockOffset, setClockOffset] = useState(0);
  const [showRules, setShowRules] = useState(null); // variant id
  const [showPicker, setShowPicker] = useState(false);
  const socketRef = useRef(null);

  useEffect(() => {
    fetchVariants().then(setVariants).catch(() => {});
  }, []);

  // A phone keyboard can shrink the visual viewport without changing 100dvh.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const style = document.documentElement.style;
    function fitDialog() {
      if (viewport.scale !== 1) return;
      style.setProperty('--dialog-height', viewport.height + 'px');
      style.setProperty('--dialog-top', viewport.offsetTop + 'px');
    }
    fitDialog();
    viewport.addEventListener('resize', fitDialog);
    viewport.addEventListener('scroll', fitDialog);
    return () => {
      viewport.removeEventListener('resize', fitDialog);
      viewport.removeEventListener('scroll', fitDialog);
      style.removeProperty('--dialog-height');
      style.removeProperty('--dialog-top');
    };
  }, []);

  // Watch straight away, no name needed; rejoin automatically after reconnects.
  useEffect(() => {
    const socket = connect();
    socketRef.current = socket;
    const join = async () => {
      const res = await emit(socket, 'join', { roomId, token: playerToken(), name: savedName() || undefined, rulesSeen: rulesSeen(), back: skinId(loadCardBack()) });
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

  // Tell the table when this player picks a different card design.
  const myBack = skinId(useCardBack());
  const sentBack = useRef(null);
  useEffect(() => {
    if (status !== 'live') return;
    if (sentBack.current === null) {
      sentBack.current = myBack; // sent with 'join'
      return;
    }
    if (sentBack.current === myBack) return;
    sentBack.current = myBack;
    emit(socketRef.current, 'setBack', { back: myBack });
  }, [myBack, status]);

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

  async function invite(share) {
    if (share && navigator.share) {
      try {
        await navigator.share({ title: state.name, url: link });
        return;
      } catch (error) {
        if (error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(link);
      setToast('Invite link copied.');
      setTimeout(() => setToast(''), 3000);
    } catch {
      window.prompt('Copy this invite link', link);
    }
  }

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
      {state.runVote && (
        <RunVote deadline={state.runVote.deadline} clockOffset={clockOffset}
          onAnswer={(yes) => send('runVote', { number: state.runVote.number, yes })} />
      )}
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
          <button className="ghost" onClick={() => invite(false)}>
            Copy invite link
          </button>
          <button className="ghost" onClick={() => (state.you.isHost ? setShowHost(true) : setShowSettings(true))}>
            Settings
          </button>
          {status !== 'live' && <span className="badge warn">{status}…</span>}
          {(mySeat || state.you.isHost) && (
            <div className="seat-actions">
              {mySeat && (
                <button className={mySeat.sittingOut ? 'primary small' : 'ghost small'} onClick={() => send('sitOut', { value: !mySeat.sittingOut })}>
                  {mySeat.sittingOut ? "I'm back" : 'Sit out'}
                </button>
              )}
              {mySeat && (
                <button className="ghost small" onClick={() => send('stand')}>
                  Leave seat
                </button>
              )}
              {state.you.isHost && state.running && (
                <button className={state.paused ? 'primary small' : 'ghost small'} aria-label={state.paused ? 'Resume' : 'Pause game'} onClick={() => send('pause', { value: !state.paused })}>
                  {state.paused ? 'Resume' : <><span className="wide-only">Pause game</span><span className="narrow-only">Pause</span></>}
                </button>
              )}
              {state.you.isHost && state.running && (
                <button className={state.stopping ? 'primary small' : 'ghost small'} aria-label={state.stopping ? 'Keep dealing' : 'Stop after this hand'} onClick={() => send('stop', { value: !state.stopping })}>
                  {state.stopping ? 'Keep dealing' : <><span className="wide-only">Stop after this hand</span><span className="narrow-only">Stop after hand</span></>}
                </button>
              )}
            </div>
          )}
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
            onPlayer={state.you.isHost ? setPlayerSeat : null}
            coach={Boolean(!coachDone && mySeat && hand && mySeat.inHand)}
            onCoachDone={finishCoach}
            notice={
              state.paused
                ? 'The host paused the game.'
                : state.running && state.waitingForPlayers
                  ? "Waiting for at least two players with chips who aren't sitting out."
                  : state.stopping && hand && !hand.ended
                    ? 'The game stops after this hand.'
                    : null
            }
          />
          <div className="under-table">
            {!state.running && (
              <div className="banner">
                {seatedCount < 2 ? (
                  <>
                    Invite another player to deal.
                    <button className="primary" onClick={() => invite(true)}>Share</button>
                  </>
                ) : state.you.isHost ? (
                  <>
                    Everyone ready?
                    <button className="primary" onClick={() => send('start')}>Deal</button>
                  </>
                ) : (
                  'Waiting for the host to start the game.'
                )}
              </div>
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
      {playerSeat !== null && state.you.isHost && <PlayerModal state={state} seatIndex={playerSeat} send={send} onClose={() => setPlayerSeat(null)} />}
      {showHost && (
        <HostPanel
          state={state}
          variants={variants}
          send={send}
          onCardBack={() => {
            setShowHost(false);
            setShowBacks(true);
          }}
          onClose={() => setShowHost(false)}
        />
      )}
      {showSettings && (
        <div className="modal-back" onClick={() => setShowSettings(false)}>
          <div className="panel narrow" onClick={(e) => e.stopPropagation()}>
            <h3>Settings</h3>
            <div className="settings-list">
              <button
                className="ghost"
                onClick={() => {
                  setShowSettings(false);
                  setShowBacks(true);
                }}
              >
                Card back
              </button>
              <button className="ghost" onClick={() => { setShowSettings(false); setShowRules(variant?.id); }}>
                How to play {variant?.name || ''}
              </button>
            </div>
            <div className="modal-actions">
              <button className="ghost" onClick={() => setShowSettings(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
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
