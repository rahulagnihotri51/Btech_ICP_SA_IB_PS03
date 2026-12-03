# TypeRace (PS-03) — Multiplayer Typing Arena

**TypeRace** is a real-time multiplayer typing game built with React (Vite), Node.js, Express, Socket.io and MongoDB. Up to **8 racers** type the same paragraph while the server validates keystrokes, rebuilds progress with a shared pure typing reducer, computes WPM and accuracy, and runs anti-cheat checks.

**Current state:** one playable Quick Race page, plus auth and leaderboard REST endpoints that the UI does not use yet. **Race results are not saved to the database.** See [Known Limitations](#known-limitations).

---

## Team & Review Pairing

| Member | Name | Role | Reviews PRs Of |
|---|---|---|---|
| **M1** | **Ankit Saraswat** | Team Leader & Realtime lead | M2 (Rahul Agnihotri) |
| **M2** | **Rahul Agnihotri** | Scoring & anti-cheat | M1 (Ankit Saraswat) |
| **M3** | **Priyanshi Goyal** | Frontend lead | M4 (Ankush) |
| **M4** | **Ankush** | Full-stack | M3 (Priyanshi Goyal) |

---

## Local Setup

### Requirements
- Node.js `20.19+` or `22.12+`
- **MongoDB running before the server starts.** The server connects first and exits if it cannot. The default is a local instance at `mongodb://127.0.0.1:27017/typerace`.

### Server (terminal 1)
```bash
cd server
npm install
cp .env.example .env
npm start
```
The server listens on `http://localhost:5000`. Check it at `http://localhost:5000/api/v1/health`. Use `npm run dev` to restart on file changes.

In `server/.env`, set `JWT_SECRET` to your own long random value and change `MONGO_URI` if your database is elsewhere. The server reads `PORT`, `MONGO_URI`, `JWT_SECRET`, `CLIENT_URL` (comma separated allowed origins), `NODE_ENV`, `JWT_EXPIRES_IN` and `GUEST_JWT_EXPIRES_IN`. Never commit `.env`.

### Client (terminal 2)
```bash
cd client
npm install
cp .env.example .env
npm run dev
```
Open `http://localhost:5173`. `VITE_SERVER_URL` in `client/.env` defaults to `http://localhost:5000`. The dev server uses port `5173` only.

To play: enter a nickname and press **Quick Race**. The countdown starts 10 seconds after the first player joins, or as soon as 8 players are in the room. A physical keyboard is needed.

---

## Tests and Cheat Bot

Run the tests (after `npm install` in `server`):
```bash
cd server
npm test
```

Run the 400 WPM cheat bot while the server is running:
```bash
cd server
node ../loadtest/bot.js http://localhost:5000
```
It joins a quick race, types at 400 WPM and prints the result, which should show `"flagged": true`. To race against it, press **Quick Race** in the browser and start the bot within 10 seconds.

Build the client with `npm run build` inside `client`.

---

## Product Goals

These are targets. Not all of them are met.

| Goal | Status |
|---|---|
| Server-computed scoring and anti-cheat from raw keystroke batches | Built; a 400 WPM bot is flagged |
| Flagged runs excluded from leaderboards | Leaderboard code filters them, but race results never reach the database |
| Countdown synced within `±50 ms` using server `startAt` | `startAt` is used; accuracy not measured |
| No input lag at `150+ WPM`, error-stop mode | Error-stop mode built; lag not measured |
| `50` concurrent racers in `7` rooms, `p95` progress latency under `150 ms` | Not tested; there is no load test |

Out of scope: tournament brackets (`TOUR-1`), mobile keyboard racing, and multi-instance server scaling.

---

## Architecture

```text
React Client (Vite) ── Socket.io ─► Room Manager (in memory) ─► Scoring ─► Anti-cheat

REST clients ── HTTP /api/v1 (health, auth, leaderboard) ─► Express ─► MongoDB
```

The two paths are not connected: the client makes no REST calls, and the room manager does not write to MongoDB.

### Key Decisions
- One pure typing reducer in `shared/` is used by both client and server (a wrong key sets `hasError` and locks the cursor until `Backspace`).
- Hot room state lives in memory.
- Quick race players are identified by `socket.id`. JWT is used only by the REST API.
- The server sends `startAt` and `serverNow`; the client corrects its clock with that difference.

### Repository Structure

```text
├── client/src/             # App.jsx (single page), main.jsx, style.css
├── server/
│   ├── src/
│   │   ├── config/         # environment and database connection
│   │   ├── realtime/       # M1: room manager, countdown, progress, finish flow
│   │   ├── services/       # scoring, anti-cheat, results and leaderboard logic
│   │   ├── models/         # User, Result
│   │   ├── routes/         # health, auth, leaderboard
│   │   ├── middlewares/    # auth, validation, rate limit, errors
│   │   └── validators/     # Zod schemas
│   └── tests/
├── shared/                 # pure typing logic
├── loadtest/               # 400 WPM cheat bot
├── docs/SCORING.md
├── SPEC.md
├── PROMPTS.md
└── README.md
```

---

## Role Permissions (planned)

Only Quick Race exists today, and it needs just a nickname. These role rules are not enforced in the game.

| Action | Admin | Racer | Guest |
|---|---|---|---|
| Quick race | No | Yes | Yes |
| Private room | No | Create & join | Join only |
| Start race early | No | Host only | No |
| Practice & ghost races | No | Yes | No |
| Appear on leaderboard | No | Yes (if unflagged & ≥10 races) | No |
| Submit a text | No | Yes | No |
| Approve or disable texts | Yes | No | No |
| Review flags & ban users | Yes | No | No |

---

## Pages & UI Theme (planned routes)

Only one page is built. It covers Quick Race, countdown, typing, progress bars and results, with no URL routes.

| Route | Purpose | Owner |
|---|---|---|
| `/` | Quick Race, Create Room, Practice, mode selector, today's top 5, live count | M3 |
| `/race/:roomId` | Racer cars (CSS transforms), countdown, typing area, live WPM, results, next-race timer | M3 |
| `/room/new` | Mode, max players, invite link copy, host controls | M3, M1 |
| `/practice` | Solo typing, text & mode choice, ghost selector | M3 |
| `/u/:username` | KPIs, WPM & accuracy trend charts, weak-keys heatmap, recent races | M4 |
| `/leaderboard` | Daily, weekly, all-time tabs, mode filter, pinned user rank | M4 |
| `/texts/submit` | Preview & validation (`80–400` chars, standard keyboard characters) | M4 |
| `/admin` | Live rooms, racers online, text queue, flags with keystroke replay, users | M4, M2 |

**Theme tokens (Dark Arcade-Clean):** Background `#0F1115`, Surface `#1A1D24`, Correct `#E8EAF0`, Pending `#5B6170`, Error `#F43F5E`, Accent `#FACC15`. The built page uses these colors, a monospace typing area (about `22–26 px`) and a layout that fits `360 px`. Limiting the text to 3 visible lines is not built.

---

## Realtime Socket Events & REST Endpoints

### Socket Events (built)

| Event | Direction | Payload |
|---|---|---|
| `room:quick` | Client → Server | `{ name }` |
| `room:state` | Server → Client | `{ racers, status, startAt, serverNow }` |
| `race:start` | Server → Client | `{ text, startAt }` (sent at the start time) |
| `race:keys` | Client → Server | `{ keys: [{ k, t }] }` every `200 ms` (max `60` keys per batch) |
| `race:progress` | Server → Client | `[{ userId, pos, wpm, done }]`, at most every `100 ms` |
| `race:result` | Server → Client | `[{ userId, name, place, netWpm, acc, timeMs, flagged, reasons }]` |

Planned, not built: `time:ping` / `time:pong`, `room:join`, `room:start`, `room:kick`, `room:leave`, `room:rejoin`, `race:signal`.

### Race State Machine

```text
WAITING ──(10s after the first player, or 8 players)──► COUNTDOWN (5s)
COUNTDOWN ──(startAt reached)─────────────────────────► RUNNING
RUNNING ──(all finished, or 120s after first finisher)─► FINISHED
```

A finished room is not reset. Pressing Quick Race again joins a new waiting room.

### REST API (`/api/v1`)

| Endpoint | Status |
|---|---|
| `GET /health` | Built |
| `POST /auth/register`, `POST /auth/login`, `POST /auth/guest`, `GET /auth/me` | Built, not used by the UI |
| `GET /leaderboard?period=daily\|weekly\|all-time&mode=QUOTE\|CODE\|HINGLISH\|NUMBERS\|all` | Built, not used by the UI; empty because races are not saved |
| `POST /rooms`, `GET /rooms/:code`, `GET /races/:id`, `GET /races/:id/replay/:userId` | Not built |
| `GET /users/:username/stats`, `GET /users/me/weak-keys` | Not built |
| `GET /texts`, `POST /texts` | Not built |
| `/admin/*` | Not built |

---

## Scoring & Anti-Cheat

### Scoring Formulas (Server-Computed)
- `minutes = timeMs / 60000`
- `grossWpm = (typedChars / 5) / minutes` (`typedChars = pos + (hasError ? 1 : 0)`)
- `netWpm = max(0, grossWpm - uncorrectedErrors / minutes)`
- `accuracy = (correctKeystrokes / totalKeystrokes) * 100` (`Backspace` is not counted)

### Anti-Cheat Signals

Details are in [docs/SCORING.md](docs/SCORING.md).

| Signal | Rule | Weight |
|---|---|---|
| `SPEED_CEILING` | `netWpm > 220`, or `> 50` correct keys in any `2 s` window (`> 300 WPM`) | Hard flag |
| `PASTE` | `> 20` characters with identical timestamps (a reported paste signal is supported but never sent) | Hard flag |
| `LOW_VARIANCE` | Inter-key `std-dev < 12 ms` over `50+` keys | `0.6` |
| `SEQ_GAP` | Reported sequence gap (never reported yet) | `0.5` |
| `BLUR` | Reported window blur (never reported yet) | `0.4` |
| `IMPOSSIBLE_FIRST_KEY` | First key under `120 ms` after start | `0.3` |

A run is flagged on any **Hard flag** or when the weighted score is `>= 0.8`. The flag and reasons are shown in the race results. Flagged runs are not stored, and there is no admin review or replay.

---

## Data Model & Security

- **Collections:** only `users` and `results` have models. `results` is not written by races.
- **In place:** `bcrypt` password hashing, JWT with short-lived guest tokens, Zod validation for auth, leaderboard queries and `saveResult`, central error handler, `helmet`, `CORS`, `express-mongo-sanitize`, auth rate limit, and custom validation of keystroke batches.

---

## Known Limitations

### Not connected
- **Race results are not saved.** `saveResult` exists in `server/src/services/results.js`, but `server/src/index.js` calls `registerRealtime(io)` without it, so the room manager uses an empty default. User stats are never updated and the leaderboard stays empty after races.
- The UI has no register, login, guest or leaderboard screens.
- Socket connections are not authenticated, so a race cannot be linked to a user account.
- `paste`, `blur` and `seqGap` anti-cheat signals are never sent, so `BLUR` and `SEQ_GAP` cannot appear in a race.
- `computeKeyStats` (weak keys) is not called anywhere.
- The role check middleware (`requireRole`) is not used by any route.

### Not built
- Private rooms, room codes and invite links, host start and kick, rejoin.
- Practice mode, ghost races, game modes (there are only 5 built-in sample texts), personal bests.
- Profile pages, charts, weak-keys heatmap, leaderboard page, text submission, admin panel and banning.
- Collections for texts, rooms, races, keystrokes, personal bests, key stats and flags; keystroke replay and the 30-day retention rule.
- React Router pages (the package is installed but unused) and Tailwind CSS (listed in SPEC.md).
- Car animations, today's top 5, live racer count, next-race timer.
- Five-sample clock sync, and automatic reset of a finished room after 8 seconds.
- Client-side Zod validation, Redis, and a 50-racer load test.
- `npm run seed` fails because `server/scripts/seed.js` does not exist.

### Behaviour to know
- If nobody finishes, the race never ends: the 120 second timer starts only after the first finisher.
- A player who disconnects is removed from the race and its results.
- Invalid keystroke batches are dropped without telling the client.
- `REDIS_URL`, `MAX_ROOM_SIZE` and `SPEED_CEILING_WPM` in `.env.example` are ignored; the limits are fixed in code (8 players, 220 WPM).
- If `JWT_SECRET` is not set, an insecure development default is used. The client, bot and server also fall back to localhost URLs.
- Anti-cheat catches simple cheating only. A bot with random delays under the speed limits can pass.
- Typing on phones is not supported.
- MongoDB Atlas and deployment have not been tested.

---

## Running Existing Tests

`npm test` inside `server` runs the server, shared and realtime tests. The auth, results and leaderboard tests use stand-in models, so they do not prove behaviour against a real database.

### Currently Merged Modules (`develop`)
- **Realtime (`server/src/realtime/`):** quick race rooms (max 8, 10s wait), 5s countdown, 5 sample texts, key batch validation, progress updates, race finish with scoring and anti-cheat.
- **Shared and services:** typing reducer, scoring, anti-cheat, per-key stats, result saving and leaderboard logic (saving is not connected to races).
- **API:** health, auth and leaderboard routes.
- **Client:** single Quick Race page with a dark theme.
- **Tools:** 400 WPM cheat bot.

---

## Git Workflow

- One feature/issue per branch (`feature/...`, `chore/...`, `docs/...`).
- Meaningful, atomic commits with clear conventional commit messages (`feat(...)`, `fix(...)`, `test(...)`, `docs(...)`).
- Open Pull Requests into `develop` (then `main`) referencing the GitHub issue (`Closes #<issue-number>`).
- Merge via merge commit after paired reviewer verification; never commit `.env` or secrets.
