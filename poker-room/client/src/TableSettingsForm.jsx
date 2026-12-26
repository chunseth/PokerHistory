import React from 'react';
import { GAME_GROUPS } from './api.js';
import Toggle from './Toggle.jsx';

// Defaults for a new table. Chips, not big blinds, except where noted.
export const DEFAULT_SETTINGS = {
  dealersChoice: true,
  variant: 'nlh',
  smallBlind: 1,
  bigBlind: 2,
  anteOn: false,
  ante: 1,
  straddle: false,
  minBuyIn: 40,
  maxBuyIn: 400,
  maxSeats: 9,
  actionSeconds: 30,
  timeBank: 60,
  timeBankHands: 10,
  runItTwice: false,
  cents: false,
  sevenDeuceOn: false,
  sevenDeuce: 4,
  seatApproval: true,
  spectatorChat: true,
};

// Chip settings that are money: on a cents table the server keeps them in cents.
const MONEY = ['smallBlind', 'bigBlind', 'ante', 'minBuyIn', 'maxBuyIn', 'sevenDeuce'];

// Server config/settings -> form values (always in whole units, e.g. dollars).
export function settingsFromState(state) {
  const c = { ...state.config };
  const s = state.settings;
  if (c.cents) for (const k of MONEY) c[k] = c[k] / 100;
  return {
    ...DEFAULT_SETTINGS,
    ...c,
    anteOn: c.ante > 0,
    ante: c.ante || DEFAULT_SETTINGS.ante,
    sevenDeuceOn: c.sevenDeuce > 0,
    sevenDeuce: c.sevenDeuce || DEFAULT_SETTINGS.sevenDeuce,
    actionSeconds: s.actionSeconds,
    timeBank: s.timeBank || 60,
    timeBankHands: s.timeBankHands || 10,
    seatApproval: s.seatApproval,
    spectatorChat: s.spectatorChat,
  };
}

// Form values -> what the server expects.
export function settingsPayload(f) {
  const n = (v) => Number(v);
  const m = (v) => (f.cents ? Math.round(Number(v) * 100) : Math.round(Number(v)));
  return {
    dealersChoice: f.dealersChoice,
    variant: f.variant,
    cents: f.cents,
    smallBlind: m(f.smallBlind),
    bigBlind: m(f.bigBlind),
    ante: f.anteOn ? m(f.ante) : 0,
    straddle: f.straddle,
    minBuyIn: m(f.minBuyIn),
    maxBuyIn: m(f.maxBuyIn),
    maxSeats: n(f.maxSeats),
    actionSeconds: n(f.actionSeconds),
    timeBank: n(f.timeBank),
    timeBankHands: n(f.timeBankHands),
    runItTwice: f.runItTwice,
    bombPotEvery: 0, // bomb pots are called by the button, not on a schedule
    sevenDeuce: f.sevenDeuceOn ? m(f.sevenDeuce) : 0,
    seatApproval: f.seatApproval,
    spectatorChat: f.spectatorChat,
  };
}

function Num({ label, value, onChange, min = 0, max, suffix, decimals }) {
  return (
    <label>
      {label}
      <span className="num-input">
        <input
          type="number"
          inputMode={decimals ? 'decimal' : 'numeric'}
          step={decimals ? 0.01 : 1}
          min={min}
          max={max}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        {suffix && <span className="faint small">{suffix}</span>}
      </span>
    </label>
  );
}

export default function TableSettingsForm({ f, setF, variants, lockCents }) {
  const set = (k) => (v) => setF((prev) => ({ ...prev, [k]: v }));
  const v = variants.find((x) => x.id === f.variant);
  return (
    <div className="settings">
      <section className="settings-section">
        <h4>Game</h4>
        <div className="segmented small-seg">
          <button type="button" className={f.dealersChoice ? 'on' : ''} onClick={() => set('dealersChoice')(true)}>
            Dealer's choice
          </button>
          <button type="button" className={!f.dealersChoice ? 'on' : ''} onClick={() => set('dealersChoice')(false)}>
            One game
          </button>
        </div>
        {f.dealersChoice ? (
          <p className="muted small">
            Each hand, the player on the button deals the game they picked with the arrow by their seat, and can make it a bomb pot in NLH or Omaha. No pick means No-Limit Hold'em.
          </p>
        ) : (
          <>
            {GAME_GROUPS.map((g) => (
              <div key={g.label} className="game-group">
                <div className="group-label">{g.label}</div>
                <div className="chips-row">
                  {g.ids.map((id) => {
                    const vv = variants.find((x) => x.id === id);
                    if (!vv) return null;
                    return (
                      <button type="button" key={id} className={`pill ${f.variant === id ? 'on' : ''}`} onClick={() => set('variant')(id)} title={vv.name}>
                        {vv.short}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            {v && <p className="muted small">{v.rules[0]} Up to {v.maxPlayers} players.</p>}
          </>
        )}
      </section>

      <section className="settings-section">
        <h4>Stakes</h4>
        <div className="row2">
          <Num label="Small blind" value={f.smallBlind} onChange={set('smallBlind')} decimals={f.cents} />
          <Num label="Big blind" value={f.bigBlind} onChange={set('bigBlind')} min={f.cents ? 0.01 : 1} decimals={f.cents} />
        </div>
        {!lockCents && <Toggle label="Cents" hint="Blinds and stacks can use cents, like 0.10/0.25" checked={f.cents} onChange={set('cents')} />}
        <Toggle label="Ante" hint="Everyone puts in a little before each hand" checked={f.anteOn} onChange={set('anteOn')}>
          <Num label="Ante amount" value={f.ante} onChange={set('ante')} min={f.cents ? 0.01 : 1} decimals={f.cents} />
        </Toggle>
        <Toggle label="Straddle" hint="The player left of the big blind may post 2× the big blind and act last preflop" checked={f.straddle} onChange={set('straddle')} />
        <div className="row2">
          <Num label="Min stack" value={f.minBuyIn} onChange={set('minBuyIn')} min={f.cents ? 0.01 : 1} decimals={f.cents} />
          <Num label="Max stack" value={f.maxBuyIn} onChange={set('maxBuyIn')} min={f.cents ? 0.01 : 1} decimals={f.cents} />
        </div>
      </section>

      <section className="settings-section">
        <h4>Table</h4>
        <div className="row2">
          <Num label="Seats" value={f.maxSeats} onChange={set('maxSeats')} min={2} max={9} />
          <Num label="Decision time" value={f.actionSeconds} onChange={set('actionSeconds')} min={5} max={300} suffix="sec" />
        </div>
        <div className="row2">
          <Num label="Time bank" value={f.timeBank} onChange={set('timeBank')} min={5} max={600} suffix="sec" />
          <Num label="Refill bank every" value={f.timeBankHands} onChange={set('timeBankHands')} min={1} max={100} suffix="hands" />
        </div>
        <p className="faint small setting-note">When a player's decision time runs out, a red bar spends their time bank. It fills back up after they've been dealt in for that many hands.</p>
        <Toggle label="Approve players" hint="You confirm each person who asks for a seat" checked={f.seatApproval} onChange={set('seatApproval')} />
        <Toggle label="Spectator chat" hint="People watching can use the chat" checked={f.spectatorChat} onChange={set('spectatorChat')} />
      </section>

      <section className="settings-section">
        <h4>Extras</h4>
        <div className="setting">
          <span>Run it twice</span>
          <div className="segmented small-seg" role="group" aria-label="Run it twice">
            {[false, true].map((ask) => (
              <button key={String(ask)} type="button" className={f.runItTwice === ask ? 'on' : ''}
                aria-pressed={f.runItTwice === ask} onClick={() => set('runItTwice')(ask)}>
                {ask ? 'Ask players' : 'No'}
              </button>
            ))}
          </div>
          {f.runItTwice && <span className="muted small">After an all-in, everyone still in the hand must say yes within 5 seconds. Otherwise the board runs once.</span>}
        </div>
        <Toggle label="7-2 bounty" hint="Win a pot holding 7-2 offsuit and every other player dealt in pays you" checked={f.sevenDeuceOn} onChange={set('sevenDeuceOn')}>
          <Num label="Bounty per player" value={f.sevenDeuce} onChange={set('sevenDeuce')} min={f.cents ? 0.01 : 1} decimals={f.cents} />
        </Toggle>
      </section>
    </div>
  );
}
