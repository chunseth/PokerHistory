# Felt: multiplayer poker rooms

Start a table, share the link, and anyone who opens it can take a seat and play.
Play chips only.

## Games
No-Limit / Pot-Limit / Limit Hold'em, Short Deck (6+), PLO (4, 5, 6 cards),
No-Limit Omaha, Pot-Limit Omaha Hi-Lo (4 and 5 cards), Limit Omaha Hi-Lo.

Side pots, uncalled bets, incomplete all-in raises, fixed-limit caps, hi-lo
splits with odd-chip rules, and heads-up blind order are all handled on the server.

## Layout
- `server/engine/`: pure game logic (cards, evaluator, variants, table state machine)
- `server/room.js`: a room: seats, host, action clock, chat, per-player views
- `server/index.js`: Express + Socket.IO
- `client/`: React page (Vite)
- `test/`: engine, evaluator (checked against pokersolver) and socket tests

## Run locally
    npm install
    npm run dev        # server on :3001, page on :5174
    npm test

## Deploy
- **Game server (Render):** `render.yaml`. Set `CORS_ORIGIN` to the site origin(s).
- **Page (Vercel, under /poker):**
  `VITE_BASE=/poker/ VITE_SERVER_URL=https://<render-service>.onrender.com npm run build`,
  then serve `dist/` at `/poker` with a rewrite of `/poker/*` to `/poker/index.html`.

Rooms live in memory, so they reset when the server restarts. On Render's free
plan the server sleeps after 15 idle minutes and takes about 50 seconds to wake.
