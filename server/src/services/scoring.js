import { initialState, applyKey } from '../../../shared/typing.js';
import { cleanKeys } from './keys.js';

// Replays the key log against the text and works out the result.
export function computeResult(text, keys) {
  let state = initialState();
  let timeMs = 0;
  const correctTimes = []; // when each correct key was typed (used by anticheat)

  for (const { k, t } of cleanKeys(keys)) {
    const before = state.correct;
    state = applyKey(state, text, k);
    if (state.correct > before) correctTimes.push(t);
    timeMs = t;
    if (state.pos >= text.length) break; // finishing key
  }

  const { pos, hasError, correct, total } = state;
  const typedChars = pos + (hasError ? 1 : 0);
  const uncorrectedErrors = hasError ? 1 : 0;
  const minutes = timeMs / 60000;

  const grossWpm = minutes > 0 ? typedChars / 5 / minutes : 0;
  const netWpm = minutes > 0 ? Math.max(0, grossWpm - uncorrectedErrors / minutes) : 0;
  const acc = total > 0 ? (correct / total) * 100 : 0;

  return { typedChars, correct, total, uncorrectedErrors, timeMs, grossWpm, netWpm, acc, correctTimes };
}
