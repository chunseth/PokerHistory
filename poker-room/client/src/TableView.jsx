import React, { useEffect, useState } from 'react';
import Card from './Card.jsx';
import { fmt, toInput, fromInput, inputStep } from './money.js';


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

export default function TableView({ state, clockOffset, onSit, onPlayer, onPickGame, coach, onCoachDone, notice, variants = {} }) {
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
        if (w.side === 'bounty') continue;
        if (w.hand && !won[w.seat].labels.includes(w.hand)) won[w.seat].labels.push(w.hand);
      }
    }
  }
  if (hand?.ended && hand.results?.bounty) {
    const b = hand.results.bounty;
    won[b.seat] = won[b.seat] || { amount: 0, labels: [] };
    won[b.seat].amount += b.amount;
    won[b.seat].labels.push('7-2 bounty');
  }
  // Cards that made each winning hand, per board.
  const nBoards = hand?.boards?.length || 1;
  const winningCards = Array.from({ length: nBoards }, () => new Set());
  const winningHole = new Set();
  if (hand?.ended && hand.results?.showdown) {
    for (const pot of hand.results.pots) {
      for (const w of pot.winners) {
        if (w.side !== 'hi' && w.side !== 'lo') continue;
        const b = w.board || 0;
        const sh = hand.results.shown[w.seat]?.boards?.[b];
        const cards = w.side === 'lo' ? sh?.loCards : sh?.hiCards;
        cards?.forEach((c) => {
          winningCards[b].add(c);
          winningHole.add(c);
        });
      }
    }
  }
  const anyWin = winningCards.some((x) => x.size > 0);
  const chooser = !live && (state.config.dealersChoice || state.nextGame?.bomb) ? state.nextGame?.chooserSeat : -1;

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
        {notice && <div className="felt-notice">{notice}</div>}
        <div className="center">
          {hand?.side && <SideCenter side={hand.side} seats={seats} live={live} />}
          {!hand?.side && variants[hand?.variant]?.grid && (
            <div className="grid-board">
              {variants[hand.variant].grid.map((bi, cell) => {
                const c = hand.board[bi];
                return c ? (
                  <Card key={cell} card={c} size="md" highlight={winningCards[0].has(c)} dim={anyWin && !winningCards[0].has(c)} />
                ) : (
                  <div key={cell} className="card slot md" />
                );
              })}
            </div>
          )}
          {!hand?.side && variants[hand?.variant]?.layout && (
            <div className="rows-board">
              {variants[hand.variant].layout.map((row, r) => (
                <div key={r} className="rows-board-row">
                  {row.map((group, g) => (
                    <div key={g} className="rows-board-group">
                      {group.map((bi) => {
                        const c = hand.board[bi];
                        return c ? (
                          <Card key={bi} card={c} size="sm" highlight={winningCards[0].has(c)} dim={anyWin && !winningCards[0].has(c)} />
                        ) : (
                          <div key={bi} className="card slot sm" />
                        );
                      })}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
          {!hand?.side && !variants[hand?.variant]?.grid && !variants[hand?.variant]?.layout && (hand?.boards || [[]]).map((board, b) => (
            <div key={b} className={`board ${nBoards > 1 ? 'multi' : ''}`}>
              {[...Array(Math.max(5, board.length)).keys()].map((i) =>
                board[i] ? (
                  <Card
                    key={i}
                    card={board[i]}
                    size={nBoards > 1 || board.length > 5 ? 'md' : 'lg'}
                    highlight={winningCards[b].has(board[i])}
                    dim={anyWin && !winningCards[b].has(board[i])}
                  />
                ) : (
                  <div key={i} className={`card slot ${nBoards > 1 || board.length > 5 ? 'md' : 'lg'}`} />
                ),
              )}
            </div>
          ))}
          {hand?.burns?.length > 0 && (
            <div className="burns" title="Burn cards (Naked Hold'em shows them)">
              <span className="faint small">Burned</span>
              {hand.burns.map((c, i) => (
                <Card key={i} card={c} size="sm" />
              ))}
            </div>
          )}
          {live && hand.phase === 'discard' && <div className="pot">Discarding…</div>}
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
                      .map(
                        (w) =>
                          `${seats[w.seat]?.name || 'Seat ' + (w.seat + 1)} ${fmt(w.amount)}${w.board !== undefined ? ` (board ${w.board + 1}${w.side === 'lo' ? ' low' : ''})` : w.side === 'lo' ? ' (low)' : w.side === 'hi' && p.winners.some((x) => x.side === 'lo') ? ' (high)' : ''}`,
                      )
                      .join(', ')}
                  </div>
                ))}
            </div>
          )}
        </div>

        {seats.map((s) => {
          const isTurn = live && hand.toAct === s.index;
          const discarding = s.discarding;
          const timeLeft = (isTurn || discarding) && hand.actionDeadline ? Math.max(0, hand.actionDeadline - now) : 0;
          const banking = isTurn && hand.usingTimeBank;
          const totalTime = (banking ? hand.bankSeconds || 1 : state.settings.actionSeconds) * 1000;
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
                    <span key={i} className={i === s.exposed && live ? 'exposed' : undefined} title={i === s.exposed && live ? 'Shown to the table' : undefined}>
                      <Card card={c} back={s.back} size={s.cards.length > 4 ? 'sm' : s.index === you.seat && s.cards.length <= 2 ? 'lg' : 'md'} highlight={winningHole.has(c)} />
                    </span>
                  ))}
                </div>
                <div
                  className={`plate ${onPlayer ? 'clickable' : ''}`}
                  onClick={onPlayer ? () => onPlayer(s.index) : undefined}
                  role={onPlayer ? 'button' : undefined}
                  tabIndex={onPlayer ? 0 : undefined}
                  onKeyDown={onPlayer ? (e) => (e.key === 'Enter' || e.key === ' ') && onPlayer(s.index) : undefined}
                  title={onPlayer ? `Chips and seat for ${s.name}` : undefined}
                >
                  {hand && hand.button === s.index && s.index === you.seat && <div className="dealer in-seat">D</div>}
                  <div className="pname">
                    {!s.connected && <span className="dot off" title="Disconnected" />}
                    {s.name}
                    {s.isHost && <span className="host-tag">host</span>}
                  </div>
                  <div className="pstack mono">{s.allIn && live ? 'ALL IN' : fmt(s.stack)}</div>
                  {(isTurn || discarding) && (
                    <div className="timer">
                      <div className="timer-fill" style={{ width: banking ? 0 : `${Math.min(100, (timeLeft / totalTime) * 100)}%` }} />
                    </div>
                  )}
                  {banking && (
                    <div className="timer bank" title="Time bank">
                      <div className="timer-fill" style={{ width: `${Math.min(100, (timeLeft / totalTime) * 100)}%` }} />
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
                  ) : discarding ? (
                    <span className="muted">discarding</span>
                  ) : live && s.lastAction ? (
                    <span className={`act act-${s.lastAction}`}>{s.lastAction}</span>
                  ) : null}
                </div>
                {hand?.side?.kind === 'blackjack' && hand.side.banker === s.index && <div className="chooser-tag">dealer</div>}
                {hand?.side?.kind === 'blackjack' && hand.side.totals?.[s.index] != null && (
                  <div className="bj-total mono" title="Hand total">{hand.side.totals[s.index]}</div>
                )}
                {chooser === s.index && (
                  <div className="chooser-tag" title="On the button: picks the next game">
                    {state.config.dealersChoice ? `picks: ${variants[state.nextGame.variant]?.short || 'NLH'}` : 'calls'}
                    {state.nextGame.bomb ? ' · bomb' : ''}
                  </div>
                )}
                {s.index === you.seat && onPickGame && (state.config.dealersChoice || variants[state.config.variant]?.bombOk) && (
                  <span className="pick-wrap">
                  <button className="pick-game" onClick={() => { onCoachDone?.(); onPickGame(); }} title="Pick your game for when you're on the button" aria-label="Pick your game">
                    {state.config.dealersChoice ? variants[s.choice || 'nlh']?.short || 'NLH' : 'Button'}
                    {s.bombChoice ? ' · bomb' : ''} ▾
                  </button>
                    {coach && (
                  <div className="coach" role="dialog" aria-label="Tip">
                    <div>
                      {state.config.dealersChoice
                        ? 'Tap here to pick the game you deal when the button reaches you.'
                        : 'Tap here to call a bomb pot when the button reaches you.'}
                    </div>
                    <button className="primary small" onClick={onCoachDone}>
                      Got it
                    </button>
                  </div>
                    )}
                  </span>
                )}
              </div>
              {hand && hand.button === s.index && s.index !== you.seat && (
                <div className="dealer" style={pos(s.index, 0.74, 0.5 / n / 2.5)}>
                  D
                </div>
              )}
              {live && hand.straddle === s.index && hand.street === 'preflop' && (
                <div className="straddle-tag" style={pos(s.index, 0.74, -0.5 / n / 2.5)}>
                  S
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

const OUTCOME = { win: 'in between', lose: 'outside', post: 'hit the post', pass: 'passed', nogap: 'no gap, passed' };

// Middle of the felt for Sheets and Blackjack.
function SideCenter({ side, seats, live }) {
  const name = (i) => seats[i]?.name || `Seat ${i + 1}`;
  if (side.kind === 'sheets') {
    const l = side.last;
    return (
      <div className="side-center">
        <div className="side-title">Sheets{live ? ` · round ${side.round} of 3` : ''}</div>
        {l && (
          <div className="side-last">
            <span className="muted">{name(l.seat)}</span>
            <div className="side-cards">
              <Card card={l.cards[0]} size="md" />
              <Card card={l.cards[1]} size="md" />
              {l.third && <span className="side-arrow">→</span>}
              {l.third && <Card card={l.third} size="md" highlight={l.outcome === 'win'} />}
            </div>
            <span className={`side-outcome ${l.outcome}`}>
              {OUTCOME[l.outcome]}
              {l.outcome === 'win' ? `, takes ${l.amount}` : l.amount ? `, pays ${l.amount}` : ''}
            </span>
          </div>
        )}
      </div>
    );
  }
  if (side.kind === 'guts') {
    const l = side.last;
    return (
      <div className="side-center">
        <div className="side-title">3-Card Guts · deal {side.deal} of 5</div>
        {l && (
          <div className="side-last">
            {l.ins.length === 0 ? (
              <span className="muted small">Deal {l.deal}: everyone dropped</span>
            ) : (
              l.ins.map((x) => {
                const w = l.winners.find((y) => y.seat === x.seat);
                const pay = l.payments.find((y) => y.seat === x.seat);
                return (
                  <div key={x.seat} className="guts-row">
                    <span className="muted">{name(x.seat)}</span>
                    {x.cards.map((c) => (
                      <Card key={c} card={c} size="sm" />
                    ))}
                    <span className={`side-outcome ${w ? 'win' : 'lose'}`}>
                      {x.hand}
                      {w ? `, wins ${w.amount}` : pay ? `, pays ${pay.amount}` : ''}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="side-center">
      <div className="side-title">Blackjack · {name(side.banker)} deals</div>
      <div className="muted small">
        {side.phase === 'bet' ? `Bets up to ${side.cap}` : side.revealed ? `Dealer ${side.totals?.[side.banker] > 21 ? 'busts' : `has ${side.totals?.[side.banker]}`}` : 'Dealer stands on 17'}
      </div>
    </div>
  );
}
