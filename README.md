# TypeRace (PS-03) — Multiplayer Typing Arena

**TypeRace** is a full-stack real-time multiplayer typing arena built with the **MERN stack + Socket.io** (React + Vite, Node.js + Express, Socket.io, MongoDB). Up to **8 racers** compete on the same paragraph in real time while the server validates keystrokes, rebuilds progress using a shared pure typing reducer, computes WPM/accuracy, and runs anti-cheat detection.

---

## Team & Review Pairing

| Member | Name | Role | Reviews PRs Of |
|---|---|---|---|
| **M1** | **Ankit Saraswat** | Team Leader & Realtime lead | M2 (Rahul Agnihotri) |
| **M2** | **Rahul Agnihotri** | Scoring & anti-cheat | M1 (Ankit Saraswat) |
| **M3** | **Priyanshi Goyal** | Frontend lead | M4 (Ankush) |
| **M4** | **Ankush** | Full-stack | M3 (Priyanshi Goyal) |

---

## Product Goals & Scope

- **Synced countdown:** Within `±50 ms` across client screens using server timestamps (`startAt`).
- **Low-latency typing UX:** Zero input lag at `150+ WPM` with error-stop mode (a wrong key locks the cursor until `Backspace`).
- **Server-authoritative scoring & anti-cheat:** Client sends raw keystroke batches only; the server computes all WPM, accuracy, progress, and flags (a `400 WPM` bot is flagged and excluded from leaderboards).
- **Scale target:** `50` concurrent racers across `7` rooms with `p95` progress latency under `150 ms`.
- **Out of scope:** Tournament brackets (`TOUR-1`), mobile keyboard racing, and multi-instance server scaling.

---

## Architecture

```text
React Client (Vite)
  ├── HTTPS REST (/api/v1) ──────────────────────┐
  └── WebSocket (Socket.io) ─► Room Manager ─────┼─► MongoDB Atlas
                                 (in-memory)     │
                                     │           │
                                     ▼           │
                              Scoring Service ───┘
                                     │
                                     ▼
                            Anti-cheat Service
```

### Key Decisions
- One pure typing reducer in `shared/` used by both client and server (wrong key sets `hasError` and locks cursor position until `Backspace`).
- Hot room state lives in memory; MongoDB is **never** written on a 10 Hz progress tick.
- JWT authentication (Bearer token for REST and handshake auth for Socket.io) for full system, with `socket.id` identity in the lightweight quick-race core.
- Countdown broadcasts `startAt` in server time; clock sync uses 5 `time:ping`/`time:pong` samples and takes the median offset (`clientStart = startAt - offset`).

### Target Repository Structure

```text
├── client/src/
│   ├── components/
│   ├── hooks/
│   ├── pages/
│   ├── store/
│   └── socket.js
├── server/
│   ├── src/
│   │   ├── realtime/       # M1: room manager, countdown, 10 Hz progress, finish flow
│   │   ├── services/       # M2: scoring & anti-cheat analysis
│   │   ├── models/         # M2 / M4: Mongoose schemas
│   │   ├── routes/         # M4: REST endpoints (/api/v1)
│   │   ├── middlewares/    # M4: auth, validation, error handler
│   │   └── validators/     # M4: Zod schemas
│   ├── scripts/seed.js
│   └── tests/
├── shared/                 # Pure typing logic & socket event contracts
├── loadtest/               # 50-racer load test & 400 WPM cheat demo bot
├── SPEC.md
├── PROMPTS.md
└── README.md
```

---

## Role Permissions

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

## Pages & UI Theme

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

**Theme tokens (Dark Arcade-Clean):** Background `#0F1115`, Surface `#1A1D24`, Correct `#E8EAF0`, Pending `#5B6170`, Error `#F43F5E`, Accent `#FACC15`. Monospace typing area (`22–26 px`, 3 visible lines), responsive from `360 px`.

---

## Realtime Socket Events & REST Endpoints

### Socket Events

| Event | Direction | Payload |
|---|---|---|
| `time:ping` / `time:pong` | Both | `{ t0 }` / `{ t0, serverNow }` |
| `room:quick` / `room:join` | Client → Server | `{ mode }` / `{ code }` (or `{ name }`) |
| `room:start` / `room:kick` / `room:leave` | Client → Server | Host controls & leaving |
| `room:rejoin` | Client → Server | `{ roomId }` (within `15 s`) |
| `room:state` | Server → Client | `{ racers, status, startAt, ... }` |
| `race:start` | Server → Client | `{ raceId?, text, startAt }` (revealed only at `startAt`) |
| `race:keys` | Client → Server | `{ raceId?, seq?, keys: [{ k, t }] }` every `200 ms` (max `60` keys/batch) |
| `race:signal` | Client → Server | `{ raceId, type: 'paste' \| 'blur' }` |
| `race:progress` | Server → Client | `[{ userId, pos, wpm, done }]` at `10 Hz` |
| `race:result` | Server → Client | `[{ userId, name, place, netWpm, acc, timeMs, flagged, reasons }]` |

### Race State Machine

```text
WAITING ──(2+ racers & 10s, room full [8], or host starts; or 1 racer after 10s)──► COUNTDOWN (5s)
COUNTDOWN ──(server time reaches startAt)─────────────────────────────────────────► RUNNING
RUNNING ──(all finished, or 120s after first finisher)─────────────────────────────► FINISHED
FINISHED ──(8s after results shown)────────────────────────────────────────────────► WAITING
```

### REST API (`/api/v1`)
- **Auth:** `POST /auth/register`, `POST /auth/login`, `POST /auth/guest`, `GET /auth/me`
- **Rooms & Races:** `POST /rooms`, `GET /rooms/:code`, `GET /races/:id`, `GET /races/:id/replay/:userId`
- **Stats & Leaderboards:** `GET /users/:username/stats`, `GET /users/me/weak-keys`, `GET /leaderboard?period=daily&mode=quotes`
- **Texts:** `GET /texts`, `POST /texts`
- **Admin:** `GET/PATCH /admin/texts`, `GET/PATCH /admin/flags`, `PATCH /admin/users/:id` (ban), `GET /admin/metrics`

---

## Scoring & Anti-Cheat

### Scoring Formulas (Server-Computed)
- `minutes = timeMs / 60000`
- `grossWpm = (typedChars / 5) / minutes` (`typedChars = pos + (hasError ? 1 : 0)`)
- `netWpm = max(0, grossWpm - uncorrectedErrors / minutes)`
- `accuracy = (correctKeystrokes / totalKeystrokes) * 100` (`Backspace` is not counted)

### Anti-Cheat Signals

| Signal | Rule | Weight |
|---|---|---|
| `SPEED_CEILING` | `netWpm > 220`, or `> 50` correct keys in any `2 s` window (`> 300 WPM`) | Hard flag |
| `PASTE` | Paste signal reported, or `> 20` characters with identical timestamps | Hard flag |
| `LOW_VARIANCE` | Inter-key `std-dev < 12 ms` over `50+` keys | `0.6` |
| `SEQ_GAP` | Missing or unrecovered sequence gap | `0.5` |
| `BLUR` | Window blur while progress keeps increasing | `0.4` |
| `IMPOSSIBLE_FIRST_KEY` | First key under `120 ms` after start | `0.3` |

A run is flagged on any **Hard flag** or when weighted score `>= 0.8`. Flagged runs are stored for admin review (with keystroke replay) and excluded from stats, personal bests, ghosts, and leaderboards.

---

## Data Model & Security

- **Collections:** `users`, `texts`, `rooms`, `races`, `results`, `keystrokes` (30-day TTL except personal bests and open flags), `personalbests`, `keystats`, `flags`.
- **Security:** `bcrypt` password hashing, JWT + short-lived guest tokens, Zod validation on client and server, centralized error handler, `helmet`, `CORS`, `express-mongo-sanitize`, auth rate limits, server-side role checks, no hard-coded URLs, and no committed secrets (`.env.example` only).

---

## Running Existing Tests

From the repository root (`Node.js v20+`, ES Modules):

```bash
node --test server/src/realtime/roomManager.test.js server/tests/scoring.test.js server/tests/anticheat.test.js server/tests/typing.test.js
```

### Currently Merged Modules (`develop`)
- **Realtime (`server/src/realtime/`):** Quick-race room manager (max 8, 10s wait), 5s countdown + 5 sample texts, key batch validation (max 60 keys) + `applyKey` replay + 10 Hz `race:progress`, race finish + `computeResult`/`analyse`/`saveResult` integration.
- **Shared & Services (`shared/typing.js`, `server/src/services/`):** Pure typing state reducer (`initialState`, `applyKey`), server scoring (`computeResult`), anti-cheat (`analyse`), and cheat bot script (`loadtest/bot.js`).

---

## Git Workflow

- One feature/issue per branch (`feature/...`, `chore/...`, `docs/...`).
- Meaningful, atomic commits with clear conventional commit messages (`feat(...)`, `fix(...)`, `test(...)`, `docs(...)`).
- Open Pull Requests into `develop` (then `main`) referencing the GitHub issue (`Closes #<issue-number>`).
- Merge via merge commit after paired reviewer verification; never commit `.env` or secrets.
