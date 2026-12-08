import React, { useEffect, useState } from 'react';

const fmt = (n) => Number(n || 0).toLocaleString();

export default function ActionBar({ state, mySeat, send, onAddChips }) {
  const legal = state.legal;
  const hand = state.hand;
  const [raiseTo, setRaiseTo] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (legal?.canRaise) setRaiseTo(legal.minRaiseTo);
  }, [legal?.minRaiseTo, legal?.canRaise, hand?.number, hand?.street]);

  const act = async (action, amount) => {
    setBusy(true);
    await send('act', { action, amount });
    setBusy(false);
  };

  // Keyboard: F fold, C check/call, R raise.
  useEffect(() => {
    if (!legal) return undefined;
    const onKey = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      const k = e.key.toLowerCase();
      if (k === 'f') act('fold');
      if (k === 'c') act(legal.canCheck ? 'check' : 'call');
      if (k === 'r' && legal.canRaise) act('raise', raiseTo);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const seatControls = (
    <div className="seat-controls">
      <label className="check">
        <input type="checkbox" checked={mySeat.sittingOut} onChange={(e) => send('sitOut', { value: e.target.checked })} />
        Sit out
      </label>
      <button className="ghost small" onClick={onAddChips} disabled={mySeat.stack + (mySeat.pendingChips || 0) >= state.config.maxBuyIn}>
        Add chips
      </button>
      <button className="ghost small" onClick={() => send('stand')}>
        Leave seat
      </button>
    </div>
  );

  if (!legal) {
    let msg = '';
    const liveInHand = hand && !hand.ended && mySeat.inHand && !mySeat.folded;
    if (mySeat.stack === 0 && !liveInHand) msg = "You're out of chips. Add more to keep playing.";
    else if (mySeat.sittingOut) msg = "You're sitting out. Untick Sit out to be dealt in.";
    else if (hand && !hand.ended && !mySeat.inHand) msg = "You'll be dealt in next hand.";
    else if (hand && !hand.ended && mySeat.folded) msg = 'Folded.';
    else if (liveInHand && mySeat.allIn) msg = "You're all in.";
    else if (hand && !hand.ended) msg = `Waiting for ${state.seats[hand.toAct]?.name || 'the board'}…`;
    return (
      <div className="action-bar idle">
        <div className="muted">{msg}</div>
        {seatControls}
      </div>
    );
  }

  const potAfterCall = hand.totalPot + legal.callAmount;
  const presets = [];
  if (legal.canRaise && legal.structure !== 'fl') {
    const add = (label, to) => {
      const v = Math.round(Math.min(legal.maxRaiseTo, Math.max(legal.minRaiseTo, to)));
      if (!presets.some((p) => p.v === v)) presets.push({ label, v });
    };
    add('Min', legal.minRaiseTo);
    [['⅓', 1 / 3], ['½', 1 / 2], ['¾', 3 / 4], ['Pot', 1]].forEach(([l, f]) => add(l, hand.currentBet + f * potAfterCall));
    if (legal.structure === 'nl') add('All in', legal.maxRaiseTo);
    else if (legal.maxRaiseTo === legal.potRaiseTo) add('Pot', legal.maxRaiseTo);
  }
  const raiseWord = legal.isBet ? 'Bet' : 'Raise to';
  const allInRaise = legal.canRaise && raiseTo >= mySeat.stack + mySeat.bet;

  return (
    <div className="action-bar">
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
          <button className="act-btn raise" disabled={busy} onClick={() => act('raise', raiseTo)}>
            {allInRaise ? 'All in' : raiseWord} {fmt(raiseTo)} <kbd>R</kbd>
          </button>
        )}
      </div>
      {legal.canRaise && legal.minRaiseTo < legal.maxRaiseTo && (
        <div className="sizing">
          <div className="presets">
            {presets.map((p) => (
              <button key={p.label + p.v} className={`pill ${raiseTo === p.v ? 'on' : ''}`} onClick={() => setRaiseTo(p.v)}>
                {p.label}
              </button>
            ))}
          </div>
          <input
            type="range"
            min={legal.minRaiseTo}
            max={legal.maxRaiseTo}
            value={raiseTo}
            onChange={(e) => setRaiseTo(Number(e.target.value))}
          />
          <input
            className="mono amount"
            type="number"
            min={legal.minRaiseTo}
            max={legal.maxRaiseTo}
            value={raiseTo}
            onChange={(e) => setRaiseTo(Number(e.target.value))}
          />
        </div>
      )}
      {seatControls}
    </div>
  );
}
