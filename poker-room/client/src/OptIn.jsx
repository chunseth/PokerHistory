import React, { useEffect, useState } from 'react';
import { fmt } from './money.js';

// Bomb pots, Sheets and Guts: 5 seconds to say you're in. No answer = out.
export default function OptIn({ optIn, variant, clockOffset, onAnswer }) {
  const left = useCountdown(optIn.deadline, clockOffset);
  const what = optIn.bomb ? `${variant?.short || ''} bomb pot` : variant?.name;
  return (
    <div className="optin" role="dialog" aria-label="Join this hand?">
      <div className="optin-title">
        Next up: <b>{what}</b>
      </div>
      <div className="muted small">
        {optIn.bomb ? `Everyone in puts ${fmt(optIn.cost)} in and the hand starts on the flop.` : `Everyone in antes ${fmt(optIn.cost)}.`}
        {' '}No answer means you sit this one out.
      </div>
      {optIn.asked ? (
        <div className="optin-actions">
          <button className="ghost" onClick={() => onAnswer(false)}>
            Sit out
          </button>
          <button className="primary" onClick={() => onAnswer(true)}>
            I'm in
          </button>
          <span className="optin-timer mono">{left}s</span>
        </div>
      ) : (
        <div className="optin-actions">
          <span className={optIn.joined ? 'win' : 'muted'}>{optIn.joined ? "You're in." : "You're sitting this one out."}</span>
          <span className="optin-timer mono">{left}s</span>
        </div>
      )}
    </div>
  );
}

function useCountdown(deadline, clockOffset) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(id);
  }, []);
  return Math.max(0, Math.ceil((deadline - (now + clockOffset)) / 1000));
}

export function RunVote({ deadline, clockOffset, onAnswer }) {
  const left = useCountdown(deadline, clockOffset);
  return (
    <div className="optin run-vote" role="dialog" aria-label="Run it twice?">
      <strong>Run it twice?</strong>
      <span className="small muted">Everyone must agree. No reply counts as no.</span>
      <div className="optin-actions">
        <button className="ghost" onClick={() => onAnswer(false)}>No</button>
        <button className="primary" onClick={() => onAnswer(true)}>Yes</button>
        <span className="optin-timer mono">{left}s</span>
      </div>
    </div>
  );
}
