import React, { useEffect, useRef, useState } from 'react';
import { SERVER } from './api.js';

export default function SidePanel({ state, send, roomId }) {
  const [tab, setTab] = useState('chat');
  const [text, setText] = useState('');
  const endRef = useRef(null);
  const log = state.hand?.log || [];

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [state.chat.length, log.length, tab]);

  return (
    <aside className="side">
      <div className="tabs">
        <button className={tab === 'chat' ? 'on' : ''} onClick={() => setTab('chat')}>
          Chat
        </button>
        <button className={tab === 'log' ? 'on' : ''} onClick={() => setTab('log')}>
          This hand
        </button>
        <button className={tab === 'people' ? 'on' : ''} onClick={() => setTab('people')}>
          People
        </button>
      </div>
      <div className="side-body">
        {tab === 'chat' &&
          state.chat.map((m, i) =>
            m.system ? (
              <div key={i} className="msg system">
                {m.text}
              </div>
            ) : (
              <div key={i} className="msg">
                <b>{m.from}</b> {m.text}
              </div>
            ),
          )}
        {tab === 'log' && (
          <>
            {log.length === 0 && <div className="muted">No hand yet.</div>}
            {log.map((l, i) => (
              <div key={i} className={`log-line ${l.startsWith('***') ? 'street' : ''}`}>
                {l}
              </div>
            ))}
            {state.handCount > 0 && (
              <a className="small" href={`${SERVER}/api/rooms/${roomId}/history.txt`} target="_blank" rel="noreferrer">
                Download all {state.handCount} hand histories
              </a>
            )}
          </>
        )}
        {tab === 'people' && (
          <>
            <div className="muted small">At the table</div>
            {state.seats
              .filter((s) => !s.empty)
              .map((s) => (
                <div key={s.index} className="person">
                  <span className={`dot ${s.connected ? 'on' : 'off'}`} /> {s.name} <span className="muted">seat {s.index + 1}</span>
                  {s.isHost && <span className="host-tag">host</span>}
                </div>
              ))}
            <div className="muted small" style={{ marginTop: 12 }}>
              Watching
            </div>
            {state.spectators.length === 0 && <div className="muted">Nobody</div>}
            {state.spectators.map((p) => (
              <div key={p.id} className="person">
                <span className="dot on" /> {p.name}
                {p.id === state.hostId && <span className="host-tag">host</span>}
              </div>
            ))}
          </>
        )}
        <div ref={endRef} />
      </div>
      {tab === 'chat' && (
        <form
          className="chat-input"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            send('chat', { text });
            setText('');
          }}
        >
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Say something" maxLength={300} />
        </form>
      )}
    </aside>
  );
}
