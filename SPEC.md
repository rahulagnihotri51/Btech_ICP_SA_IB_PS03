# TypeRace (PS-03) — Shared Engineering Specification

## 1. Stack & Architecture
- **Frontend:** React (Vite), React Router, Tailwind CSS (`client/`)
- **Backend:** Node.js (ES Modules), Express, Socket.io, Mongoose (`server/`)
- **Shared:** Pure typing logic & socket event contracts (`shared/`)
- **Database:** MongoDB (hot room state lives in memory; only completed races/results are persisted)

## 2. API Conventions (`/api/v1`)
- **Auth Header:** `Authorization: Bearer <accessToken>`
- **Success Shape:** `{ "success": true, "data": ..., "message": "..." }`
- **Error Shape:** `{ "success": false, "error": { "code": "...", "message": "...", "details": [...] } }`
- **List Shape:** `{ "items": [...], "page": 1, "limit": 20, "total": 0, "totalPages": 0 }`

## 3. Roles
- `RACER`: Registered player. Can quick race, create/join private rooms, practice, submit texts, appear on leaderboards (if unflagged & >= 10 unflagged lifetime races).
- `GUEST`: Temporary nickname with short-lived limited JWT. Can quick race and join private rooms; cannot submit texts or appear on leaderboards.
- `ADMIN`: Manages texts (approve/disable), reviews flags, bans users, views server metrics.

## 4. REST Endpoints
- `POST /api/v1/auth/register` (Public)
- `POST /api/v1/auth/login` (Public)
- `POST /api/v1/auth/guest` (Public)
- `GET /api/v1/auth/me` (Signed in)
- `GET /api/v1/health` (Public)
- `GET /api/v1/leaderboard?period=daily|weekly|all-time&mode=QUOTE|CODE|HINGLISH|NUMBERS|all` (Public, optionalAuth for `yourRank`)
- `GET /api/v1/texts` (Signed in), `POST /api/v1/texts` (Racer)
- `GET /api/v1/users/:username/stats` (Public)
- `GET /api/v1/users/me/weak-keys` (Racer)
- `GET/PATCH /api/v1/admin/texts[/:id]` (Admin)
- `GET/PATCH /api/v1/admin/users/:id` (Admin)
- `GET /api/v1/admin/metrics` (Admin)

## 5. Shared Typing & Socket Contracts
- Client emits: `time:ping`, `room:quick`, `room:join`, `room:start`, `room:kick`, `room:leave`, `room:rejoin`, `race:keys`, `race:signal`
- Server emits: `time:pong`, `room:state`, `race:start`, `race:progress`, `race:result`
- Shared reducer (`shared/typing.js` / `shared/typingReducer.js`): error-stop mode (wrong key sets `hasError`, cursor stays until `Backspace`).
- Server computes all WPM, accuracy, and anti-cheat flags (`SPEED_CEILING`, `PASTE`, `LOW_VARIANCE`, `SEQ_GAP`, `BLUR`, `IMPOSSIBLE_FIRST_KEY`).

## 6. Leaderboard & Result Rules
- `saveResult()` validates and persists results with duplicate prevention on `(raceId, userId)`.
- Flagged results (`flagged: true`) are saved but excluded from `User.stats`, personal bests, ghosts, and leaderboards.
- Practice runs (`isPractice: true`) do not count toward leaderboards.
- Leaderboards rank registered unbanned users who have at least **10 unflagged lifetime races** by best `netWpm` per mode and period (`daily` resets at midnight IST / `Asia/Kolkata`).
