# PROMPTS.md — Key AI Prompts Used

## Member 2: typing, scoring and anti-cheat (#3)

Task: build `shared/typing.js` (initialState, applyKey), `computeResult` in `scoring.js`, `analyse` in `anticheat.js`, tests for them, and `loadtest/bot.js` (a 400 WPM cheat bot).

Produced: pure typing logic, WPM/accuracy scoring, four cheat checks with their tests, and a socket.io bot (not yet run against a real server).

## Member 2: scoring improvements (#3)

Task: ignore malformed keystrokes, add `computeKeyStats`, add paste, blur and sequence signals to `analyse`, and write `docs/SCORING.md`.

Produced: input cleaning, per-key error stats, three new anti-cheat signals with tests, and the scoring document.

## Member 4: full-stack (auth, results, leaderboards, texts, profile, admin)

| # | Prompt Summary | Output Produced |
|---|----------------|-----------------|
| 1 | Scaffold shared SPEC.md, .gitignore, server/package.json, .env.example, and Express/Mongo foundation | Repo scaffolding, ES module config, DB connector, error handler, and health route |