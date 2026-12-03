## Member 2: typing, scoring and anti-cheat (#3)

Task: build `shared/typing.js` (initialState, applyKey), `computeResult` in `scoring.js`, `analyse` in `anticheat.js`, tests for them, and `loadtest/bot.js` (a 400 WPM cheat bot).

Produced: pure typing logic, WPM/accuracy scoring, four cheat checks with their tests, and a socket.io bot (not yet run against a real server).

## Member 2: scoring improvements (#3)

Task: ignore malformed keystrokes, add `computeKeyStats`, add paste, blur and sequence signals to `analyse`, and write `docs/SCORING.md`.

Produced: input cleaning, per-key error stats, three new anti-cheat signals with tests, and the scoring document.
