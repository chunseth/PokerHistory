import React, { useEffect, useState } from 'react';
import Card from './Card.jsx';

const fmt = (n) => Number(n || 0).toLocaleString();

// Points on a stadium (rounded rectangle) so seats are evenly spaced around
// the rail whatever the table's shape. t runs 0..1 clockwise from bottom center.
function stadium(t, w, h) {
  if (h > w) {
    // Portrait: take the landscape shape and turn it a quarter, starting
    // from the middle of its right end so t=0 is still bottom center.
    const r = h / 2;
    const r2 = w / 2;
    const straight = h - w;
    const L = 2 * straight + 2 * Math.PI * r2;
    const t0 = (straight / 2 + Math.PI * r2 + straight + (Math.PI * r2) / 2) / L;
    const p = stadium((((t + t0) % 1) + 1) % 1, h, w);
    void r;
    return { x: -p.y, y: p.x };
  }
  const r = h / 2;
  const straight = w - h;
  const L = 2 * straight + 2 * Math.PI * r;
  let d = ((((t % 1) + 1) % 1) * L);
  const half = straight / 2;
  if (d < half) return { x: -d, y: r };
  d -= half;
  if (d < Math.PI * r) {
    const a = Math.PI / 2 + d / r;
    return { x: -half + r * Math.cos(a), y: r * Math.sin(a) };
  }
  d -= Math.PI * r;
  if (d < straight) return { x: -half + d, y: -r };
  d -= straight;
  if (d < Math.PI * r) {
    const a = -Math.PI / 2 + d / r;
    return { x: half + r * Math.cos(a), y: r * Math.sin(a) };
  }
  d -= Math.PI * r;
  return { x: half - d, y: r };
}

function usePortrait() {
  const q = '(max-width: 700px)';
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return m;
}

function useNow(active) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

export default function TableView({ state, clockOffset, onSit, onKick }) {
  const { seats, hand, you } = state;
  const n = seats.length;
  const anchor = you.seat === -1 ? 0 : you.seat; // you sit at the bottom
  const live = hand && !hand.ended;
  const now = useNow(Boolean(live && hand.actionDeadline)) + clockOffset;

  // Winners by seat, for the showdown glow and labels.
  const won = {};
  if (hand?.ended && hand.results) {
    for (const pot of hand.results.pots) {
      for (const w of pot.winners) {
        if (w.side === 'return') continue;
        won[w.seat] = won[w.seat] || { amount: 0, labels: [] };
        won[w.seat].amount += w.amount;
        if (w.hand && !won[w.seat].labels.includes(w.hand)) won[w.seat].labels.push(w.hand);
      }
    }
  }
  const winningCards = new Set();
  if (hand?.ended && hand.results?.showdown) {
    for (const seat of Object.keys(won)) {
      const shown = hand.results.shown[seat];
      shown?.hiCards?.forEach((c) => winningCards.add(c));
    }
  }

  const portrait = usePortrait();
  const W = portrait ? 0.62 : 2.1; // felt aspect ratio, see .felt in CSS
  const H = 1;
  const pos = (i, scale = 1, dt = 0) => {
    const p = stadium((i - anchor) / n + dt, W * scale, H * scale);
    return { left: `${50 + (p.x / W) * 100}%`, top: `${50 + (p.y / H) * 100}%` };
  };

  return (
    <div className="felt-wrap">
      <div className={`felt ${portrait ? 'portrait' : ''}`}>
        <div className="felt-inner" />
        <div className="center">
          <div className="board">
            {[0, 1, 2, 3, 4].map((i) =>
              hand?.board[i] ? (
                <Card key={i} card={hand.board[i]} size="lg" highlight={winningCards.has(hand.board[i])} dim={winningCards.size > 0 && !winningCards.has(hand.board[i])} />
              ) : (
                <div key={i} className="card slot lg" />
              ),
            )}
          </div>
          {live && (
            <div className="pot mono">
              Pot {fmt(hand.totalPot)}
            </div>
          )}
          {hand?.ended && hand.results && (
            <div className="results">
              {hand.results.pots
                .filter((p) => p.winners.some((w) => w.side !== 'return'))
                .map((p, i) => (
                  <div key={i} className="result-line">
                    <span className="muted">{p.label}</span>{' '}
                    {p.winners
                      .map((w) => `${seats[w.seat]?.name || 'Seat ' + (w.seat + 1)} ${fmt(w.amount)}${w.side === 'lo' ? ' (low)' : w.side === 'hi' && p.winners.some((x) => x.side === 'lo') ? ' (high)' : ''}`)
                      .join(', ')}
                  </div>
                ))}
            </div>
          )}
        </div>

        {seats.map((s) => {
          const isTurn = live && hand.toAct === s.index;
          const timeLeft = isTurn && hand.actionDeadline ? Math.max(0, hand.actionDeadline - now) : 0;
          const totalTime = state.actionSeconds * 1000;
          const shown = hand?.ended && hand.results?.shown[s.index];
          const w = won[s.index];
          if (s.empty) {
            return (
              <button
                key={s.index}
                className={`seat empty ${you.seat === -1 ? 'can-sit' : ''}`}
                style={pos(s.index)}
                onClick={() => onSit(s.index)}
                disabled={you.seat !== -1}
              >
                {you.seat === -1 ? 'Sit here' : `Seat ${s.index + 1}`}
              </button>
            );
          }
          return (
            <React.Fragment key={s.index}>
              <div
                className={`seat ${isTurn ? 'turn' : ''} ${s.folded ? 'folded' : ''} ${s.index === you.seat ? 'me' : ''} ${w ? 'winner' : ''} ${s.sittingOut ? 'out' : ''}`}
                style={pos(s.index)}
              >
                <div className={`hole n${s.cards?.length || 0}`}>
                  {s.cards?.map((c, i) => (
                    <Card key={i} card={c} size={s.cards.length > 4 ? 'sm' : s.index === you.seat && s.cards.length <= 2 ? 'lg' : 'md'} highlight={winningCards.has(c)} />
                  ))}
                </div>
                <div className="plate">
                  <div className="pname">
                    {!s.connected && <span className="dot off" title="Disconnected" />}
                    {s.name}
                    {s.isHost && <span className="host-tag">host</span>}
                  </div>
                  <div className="pstack mono">{s.allIn && live ? 'ALL IN' : fmt(s.stack)}</div>
                  {isTurn && (
                    <div className="timer">
                      <div className="timer-fill" style={{ width: `${(timeLeft / totalTime) * 100}%` }} />
                    </div>
                  )}
                </div>
                <div className="seat-note">
                  {w ? (
                    <span className="win">+{fmt(w.amount)}{w.labels.length ? ` · ${w.labels.join(' / ')}` : ''}</span>
                  ) : shown ? (
                    <span>{shown.hi}{shown.lo ? ` · ${shown.lo}` : ''}</span>
                  ) : s.sittingOut ? (
                    <span className="muted">sitting out</span>
                  ) : live && s.lastAction ? (
                    <span className={`act act-${s.lastAction}`}>{s.lastAction}</span>
                  ) : null}
                </div>
                {onKick && s.index !== you.seat && (
                  <button className="kick" title={`Remove ${s.name}`} onClick={() => confirm(`Remove ${s.name} from the table?`) && onKick(s.index)}>
                    ×
                  </button>
                )}
              </div>
              {hand && hand.button === s.index && (
                <div className="dealer" style={pos(s.index, 0.74, 0.5 / n / 2.5)}>
                  D
                </div>
              )}
              {live && s.bet > 0 && (
                <div className="bet mono" style={pos(s.index, 0.6)}>
                  {fmt(s.bet)}
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
}
