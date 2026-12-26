import React from 'react';

const icons = {
  options: 'M3 6h5m4 0h9M3 12h11m4 0h3M3 18h3m4 0h11M8 4v4m8 2v4M8 16v4',
  leave: 'M10 3H4v18h6m-1-9h12m-5-5 5 5-5 5',
  away: 'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z',
  back: 'M4 12l5 5L20 6',
  pause: 'M7 5h2v14H7zM15 5h2v14h-2z',
  resume: 'M6 4v16l13-8z',
  stop: 'M5 5h14v14H5z',
  undo: 'M8 4 3 9l5 5M3 9h11a6 6 0 0 1 0 12',
};

function Tool({ icon, label, title = label, onClick, active }) {
  return (
    <button className={active ? 'active' : ''} onClick={onClick} title={title} aria-label={title}>
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={icons[icon]} />
      </svg>
      {label}
    </button>
  );
}

export default function TableTools({ state, seat, send, onGame, onOptions, game, status }) {
  const { paused, stopping, running, you, config } = state;
  const host = running && you.isHost;
  return (
    <>
      {seat && (config.dealersChoice || game?.bombOk) && (
        <button className="game-select" onClick={onGame} aria-haspopup="dialog">
          <span>{config.dealersChoice ? 'My game' : 'Bomb pot'}</span>
          <strong>{config.dealersChoice ? game?.short || 'NLH' : seat.bombChoice ? 'On' : 'Off'}</strong>
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
            <path d="m3 6 5 5 5-5" stroke="currentColor" strokeWidth="2" fill="none"/>
          </svg>
        </button>
      )}
      <div className="table-tools" role="group" aria-label="Table controls">
        {host && <Tool icon={stopping ? 'undo' : 'stop'} active={stopping}
          label={stopping ? 'Keep' : 'Stop'} title={stopping ? 'Keep dealing' : 'Stop after this hand'}
          onClick={() => send('stop', { value: !stopping })} />}
        {host && <Tool icon={paused ? 'resume' : 'pause'} active={paused}
          label={paused ? 'Resume' : 'Pause'} onClick={() => send('pause', { value: !paused })} />}
        {seat && <Tool icon={seat.sittingOut ? 'back' : 'away'} active={seat.sittingOut}
          label={seat.sittingOut ? 'Back' : 'Away'} onClick={() => send('sitOut', { value: !seat.sittingOut })} />}
        {seat && <Tool icon="leave" label="Leave seat" onClick={() => send('stand')} />}
        <Tool icon="options" label="Options" onClick={onOptions} />
      </div>
      {status !== 'live' && <span className="badge warn connection">{status}…</span>}
    </>
  );
}
