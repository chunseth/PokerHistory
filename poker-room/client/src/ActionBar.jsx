import React, { useEffect, useState } from 'react';
import Card from './Card.jsx';
import { fmt, toInput, fromInput, inputStep } from './money.js';


export default function ActionBar({ state, mySeat, send }) {
  const [picked, setPicked] = useState([]);
  const legal = state.legal;
  const hand = state.hand;
  const [raiseTo, setRaiseTo] = useState(0);
  const [preset, setPreset] = useState(null);
  const [sizing, setSizing] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setSizing(false);
    setPreset('Min');
    if (legal?.canRaise) setRaiseTo(legal.minRaiseTo);
  }, [legal?.minRaiseTo, legal?.canRaise, hand?.number, hand?.street]);
  useEffect(() => setPicked([]), [hand?.number, hand?.street, legal?.discard]);
  const [sideBet, setSideBet] = useState(0);
  useEffect(() => {
    if (legal?.minBet != null) setSideBet(legal.minBet);
  }, [legal?.minBet, legal?.maxBet, legal?.seat, hand?.side?.last?.cards?.join(), legal?.phase]);

  const act = async (action, amount) => {
    setSizing(false);
    setBusy(true);
    await send('act', { action, amount });
    setBusy(false);
  };

  // Keyboard: F fold, C check/call, R raise.
  useEffect(() => {
    if (!legal || legal.discard || legal.mustExpose || legal.sheets || legal.blackjack || legal.guts) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setSizing(false);
      if (busy || e.repeat || document.querySelector('.modal-back') || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      const k = e.key.toLowerCase();
      if (k === 'f') act('fold');
      if (k === 'c') act(legal.canCheck ? 'check' : 'call');
      if (k === 'r' && legal.canRaise) setSizing(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // Sit out, leave seat and chips live in the table overlay; only straddle stays here.
  const seatControls = state.config.straddle ? (
    <div className="seat-controls">
      <label className="check" title="Post 2× the big blind when you're left of the big blind">
        <input type="checkbox" checked={mySeat.straddleNext} onChange={(e) => send('straddle', { value: e.target.checked })} />
        Straddle
      </label>
    </div>
  ) : null;

  if (!legal) {
    let msg = '';
    const liveInHand = hand && !hand.ended && mySeat.inHand && !mySeat.folded;
    if (mySeat.stack === 0 && !liveInHand) msg = state.you.isHost ? "You're out of chips. Tap your name to add more." : "You're out of chips. Ask the host for more.";
    else if (mySeat.sittingOut) msg = "You're sitting out. Tap Back to be dealt in.";
    else if (state.paused) msg = 'The host paused the game.';
    else if (hand && !hand.ended && !mySeat.inHand) msg = "You'll be dealt in next hand.";
    else if (hand && !hand.ended && mySeat.folded) msg = 'Folded.';
    else if (liveInHand && mySeat.allIn) msg = "You're all in.";
    else if (hand && !hand.ended) msg = `Waiting for ${state.seats[hand.toAct]?.name || 'the board'}…`;
    if (!msg && !seatControls) return null;
    return (
      <div className="action-bar idle">
        <div className="muted">{msg}</div>
        {seatControls}
      </div>
    );
  }

  // Sheets: bet on the next card landing between your two.
  // Blackjack: bet first, then hit, stand or double.
  if (legal.sheets || (legal.blackjack && legal.phase === 'bet')) {
    const clamp = (v) => Math.max(legal.minBet, Math.min(legal.maxBet, Number(v) || 0));
    return (
      <div className="action-bar">
        <div className="your-turn">
          {legal.sheets ? (
            <>
              In between? <span className="side-hole">{legal.hole.map((c) => <Card key={c} card={c} size="sm" />)}</span>
            </>
          ) : (
            'Place your bet'
          )}
        </div>
        <div className="buttons">
          <button className="act-btn fold" disabled={busy} onClick={() => act('pass')}>
            {legal.sheets ? 'Pass' : 'Sit out this round'}
          </button>
          <button className="act-btn raise" disabled={busy} onClick={() => act('bet', sideBet)}>
            Bet {fmt(sideBet)}
          </button>
        </div>
        {legal.maxBet > legal.minBet && (
          <div className="sizing">
            <div className="presets">
              {legal.sizes.map((p) => (
                <button key={p.label} className={`pill ${sideBet === p.to ? 'on' : ''}`} onClick={() => setSideBet(p.to)}>
                  {p.label} <span className="pill-amt mono">{fmt(p.to)}</span>
                </button>
              ))}
            </div>
            <input type="range" min={legal.minBet} max={legal.maxBet} value={sideBet} onChange={(e) => setSideBet(clamp(e.target.value))} />
            <input className="mono amount" type="number" step={inputStep()} min={toInput(legal.minBet)} max={toInput(legal.maxBet)} value={toInput(sideBet)} onChange={(e) => setSideBet(fromInput(e.target.value))} onBlur={(e) => setSideBet(clamp(fromInput(e.target.value)))} />
          </div>
        )}
        {seatControls}
      </div>
    );
  }
  if (legal.guts) {
    return (
      <div className="action-bar">
        <div className="your-turn">
          {legal.hand} · in or out? <span className="faint small">(nobody sees your choice until everyone has decided)</span>
        </div>
        <div className="buttons">
          <button className="act-btn fold" disabled={busy} onClick={() => act('out')}>
            Out
          </button>
          <button className="act-btn raise" disabled={busy} onClick={() => act('in')}>
            In <span className="faint small">win {fmt(legal.pot)} · risk {fmt(legal.risk)}</span>
          </button>
        </div>
        {seatControls}
      </div>
    );
  }
  if (legal.blackjack) {
    return (
      <div className="action-bar">
        <div className="your-turn">
          You have {legal.soft && legal.total < 21 ? `soft ${legal.total}` : legal.total} · dealer shows <Card card={legal.dealerUp} size="sm" />
        </div>
        <div className="buttons">
          <button className="act-btn call" disabled={busy} onClick={() => act('hit')}>
            Hit
          </button>
          <button className="act-btn fold" disabled={busy} onClick={() => act('stand')}>
            Stand
          </button>
          {legal.canDouble && (
            <button className="act-btn raise" disabled={busy} onClick={() => act('double')}>
              Double {fmt(legal.bet * 2)}
            </button>
          )}
        </div>
        {seatControls}
      </div>
    );
  }

  // Pirate Poker: turn one card face up before your first preflop action.
  if (legal.mustExpose) {
    return (
      <div className="action-bar discard-bar">
        <div className="your-turn">Show one card to the table</div>
        <div className="discard-cards">
          {legal.hole.map((c) => (
            <button key={c} className="discard-card" disabled={busy} onClick={() => act('expose', c)} title="Turn this card face up">
              <Card card={c} size="lg" />
            </button>
          ))}
        </div>
        <button className="act-btn fold" disabled={busy} onClick={() => act('fold')}>
          Fold
        </button>
        {seatControls}
      </div>
    );
  }

  // Discard round (Pineapple and friends): pick the cards to throw away.
  if (legal.discard) {
    const n = legal.discard;
    const toggle = (c) => setPicked((p) => (p.includes(c) ? p.filter((x) => x !== c) : p.length < n ? [...p, c] : [...p.slice(1), c]));
    return (
      <div className="action-bar discard-bar">
        <div className="your-turn">Throw away {n === 1 ? 'one card' : `${n} cards`}</div>
        <div className="discard-cards">
          {legal.hole.map((c) => (
            <button key={c} className={`discard-card ${picked.includes(c) ? 'picked' : ''}`} onClick={() => toggle(c)} aria-pressed={picked.includes(c)}>
              <Card card={c} size="lg" />
            </button>
          ))}
        </div>
        <button className="act-btn raise" disabled={busy || picked.length !== n} onClick={() => act('discard', picked)}>
          Discard
        </button>
        {seatControls}
      </div>
    );
  }

  // Sizes come from the server: pot fractions count your call first.
  const presets = legal.canRaise ? legal.sizes : [];
  const raiseWord = legal.isBet ? 'Bet' : 'Raise to';
  return (
    <div className="action-bar betting">
      <div className="your-turn">Your turn</div>
      <div className="buttons">
        <button className="act-btn fold" disabled={busy} onClick={() => act('fold')}>
          Fold <kbd>F</kbd>
        </button>
        {legal.canCheck ? (
          <button className="act-btn call" disabled={busy} onClick={() => act('check')}>
            Check <kbd>C</kbd>
          </button>
        ) : (
          <button className="act-btn call" disabled={busy} onClick={() => act('call')}>
            Call {fmt(legal.callAmount)} {legal.callAmount >= mySeat.stack ? '(all in)' : ''} <kbd>C</kbd>
          </button>
        )}
        {legal.canRaise && (
          <button className="act-btn raise" disabled={busy} aria-expanded={sizing} onClick={() => setSizing(!sizing)}>
            {sizing ? 'Cancel' : legal.isBet ? 'Bet' : 'Raise'} <kbd>R</kbd>
          </button>
        )}
      </div>
      {legal.canRaise && sizing && (
        <div className="sizing raise-panel" role="dialog" aria-label="Choose raise size">
          <div className="size-title">
            <strong>{raiseWord}</strong>
            <button className="text-btn" onClick={() => setSizing(false)}>Close</button>
          </div>
          <div className="presets">
            {presets.map((p) => (
              <button key={p.label + p.to} className={`pill ${preset === p.label ? 'on' : ''}`} onClick={() => { setPreset(p.label); setRaiseTo(p.to); }} title={`${p.label}: ${raiseWord.toLowerCase()} ${p.to}`}>
                {p.label} <span className="pill-amt mono">{fmt(p.to)}</span>
              </button>
            ))}
          </div>
          <input
            type="range"
            aria-label="Raise size"
            min={legal.minRaiseTo}
            max={legal.maxRaiseTo}
            value={raiseTo}
            onChange={(e) => { setPreset(null); setRaiseTo(Number(e.target.value)); }}
          />
          <input
            className="mono amount"
            type="number"
            step={inputStep()}
            aria-label="Raise amount"
            min={toInput(legal.minRaiseTo)}
            max={toInput(legal.maxRaiseTo)}
            value={raiseTo ? toInput(raiseTo) : ''}
            onChange={(e) => { setPreset(null); setRaiseTo(fromInput(e.target.value)); }}
          />
          <button className="act-btn raise confirm" disabled={busy || raiseTo < legal.minRaiseTo || raiseTo > legal.maxRaiseTo}
            onClick={() => act('raise', raiseTo)}>
            {raiseTo >= mySeat.stack + mySeat.bet ? 'All in' : raiseWord} {fmt(raiseTo)}
          </button>
        </div>
      )}
      {seatControls}
    </div>
  );
}
