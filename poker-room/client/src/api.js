import { io } from 'socket.io-client';

// Where the game server lives. Empty means same origin (local dev, or the
// Node server serving the page itself). Set VITE_SERVER_URL when the page is
// hosted separately, e.g. on Vercel.
export const SERVER = (import.meta.env.VITE_SERVER_URL || '').replace(/\/$/, '');

// A secret per browser that proves who you are when you reconnect.
export function playerToken() {
  let t = localStorage.getItem('felt.token');
  if (!t) {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    t = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem('felt.token', t);
  }
  return t;
}

export const savedName = () => localStorage.getItem('felt.name') || '';
export const saveName = (n) => localStorage.setItem('felt.name', n);

export function connect() {
  return io(SERVER || undefined, { transports: ['websocket', 'polling'] });
}

export function emit(socket, event, payload = {}) {
  return new Promise((resolve) => {
    socket.timeout(8000).emit(event, payload, (err, res) => {
      if (err) resolve({ error: 'The server did not respond' });
      else resolve(res);
    });
  });
}

export async function fetchVariants() {
  const r = await fetch(`${SERVER}/api/variants`);
  return r.json();
}

export async function createRoom(body) {
  const r = await fetch(`${SERVER}/api/rooms`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'Could not create the room');
  return data;
}

// Games whose rules this browser has already been shown.
export function rulesSeen() {
  try {
    return JSON.parse(localStorage.getItem('felt.rulesSeen') || '[]');
  } catch {
    return [];
  }
}
export function addRulesSeen(id) {
  const s = new Set(rulesSeen());
  s.add(id);
  localStorage.setItem('felt.rulesSeen', JSON.stringify([...s]));
}

export const GAME_GROUPS = [
  { label: "Hold'em", ids: ['nlh', 'pirate', 'naked', 'redriver', 'pineapple', 'crazypineapple', 'lazypineapple', 'watermelon', 'irish', 'superholdem', 'royal', 'doubleboard', 'rivers', 'tictactoe'] },
  { label: 'Omaha', ids: ['plo', 'plo5', 'plo6', 'courchevel', 'nlo', 'doubleboardplo', 'doubleboardplo5', 'doubleboardplo6'] },
  { label: 'Omaha Hi-Lo', ids: ['plo8', 'plo58'] },
  { label: 'Other games', ids: ['sheets', 'guts', 'blackjack'] },
];
