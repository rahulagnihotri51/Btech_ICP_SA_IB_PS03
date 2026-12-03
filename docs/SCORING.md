# Scoring and anti-cheat

Code: `shared/typing.js`, `server/src/services/scoring.js`, `server/src/services/anticheat.js`.

## Input

A key log is a list of `{ k, t }`: `k` is the key (`"a"`, `" "`, `"Backspace"`) and `t` is milliseconds since race start.

If the log is not an array, it is treated as empty. Entries are skipped if they are not objects, if `k` is not a non-empty string, or if `t` is not a finite number of 0 or more.

## Typing rules

- A correct key moves the cursor forward.
- A wrong key sets an error and the cursor stays.
- While the error is set, every typed character counts as wrong.
- Backspace clears the error. It is not counted.
- Modifier keys, and keys after the text is finished, are ignored.

## WPM and accuracy

| Value | Formula |
|---|---|
| `timeMs` | `t` of the finishing key, or of the last key if unfinished |
| `minutes` | `timeMs / 60000` |
| `typedChars` | cursor position, plus 1 if an error is still set |
| `uncorrectedErrors` | 1 if an error is still set, else 0 |
| `grossWpm` | `(typedChars / 5) / minutes` |
| `netWpm` | `max(0, grossWpm - uncorrectedErrors / minutes)` |
| `acc` | `correct / total * 100` |

One word is counted as 5 characters. WPM is 0 when `timeMs` is 0, and accuracy is 0 when nothing was typed.

Example: 230 characters finished in 40600 ms, with 239 characters typed (9 mistakes, all corrected), gives a net WPM of about 67.98 and an accuracy of about 96.23%.

`computeResult` also returns `correctTimes`, the timestamps of the correct keys. The anti-cheat uses it.

## Per-key stats

`computeKeyStats(text, keys)` returns `{ presses, errors }` for each expected character, for a weak-keys heatmap. Characters typed while an error is still set count as errors on the expected character, the same way they lower accuracy.

## Anti-cheat

`analyse(keys, result, signals)` returns `{ flagged, reasons, score }`.

A player is flagged if there is any hard flag, or if the weights add up to **0.8 or more**. Hard flags do not add to `score`.

| Reason | Type | Rule |
|---|---|---|
| `SPEED_CEILING` | hard | net WPM above 220, or more than 50 correct characters in any 2 second window |
| `PASTE` | hard | more than 20 characters with the same timestamp, or `signals.paste` |
| `LOW_VARIANCE` | weight 0.6 | at least 50 keys and standard deviation of the gaps between keys below 12 ms |
| `IMPOSSIBLE_FIRST_KEY` | weight 0.3 | first key before 120 ms |
| `BLUR` | weight 0.4 | `signals.blur` (the player left the race window) |
| `SEQ_GAP` | weight 0.5 | `signals.seqGap` (some key batches are missing) |

`signals` is optional. All thresholds and weights are in the `LIMITS` object in `anticheat.js`.

## Not yet connected to the race server

- **Signals:** the room manager calls `analyse(keys, result)` without `signals`. Nothing detects or sends `paste`, `blur` or `seqGap` yet, so `BLUR` and `SEQ_GAP` never appear in a real race, and `PASTE` comes only from timestamps.
- **Per-key stats:** nothing calls `computeKeyStats` yet.
- **Score:** race results include `flagged` and `reasons`, but not `score`.
- **Saving:** `saveResult` does nothing by default, so results are not stored in a database.
- **Server start:** `develop` has no server entry point that creates a Socket.io server and calls `registerRealtime`.

## Limits

These checks catch simple cheating only. A bot that stays under the speed limits and adds random delays can pass.
