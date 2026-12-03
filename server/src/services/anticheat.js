import { cleanKeys } from './keys.js';

export const LIMITS = {
  MAX_NET_WPM: 220,
  WINDOW_MS: 2000,
  MAX_CORRECT_IN_WINDOW: 50,
  MAX_SAME_TIME_CHARS: 20,
  MIN_GAP_STDDEV_MS: 12,
  MIN_KEYS_FOR_VARIANCE: 50,
  MIN_FIRST_KEY_MS: 120,
  LOW_VARIANCE_WEIGHT: 0.6,
  FIRST_KEY_WEIGHT: 0.3,
  BLUR_WEIGHT: 0.4,
  SEQ_GAP_WEIGHT: 0.5,
  FLAG_SCORE: 0.8,
};

// True if more than MAX_CORRECT_IN_WINDOW times fall inside any window.
function hasBurst(times) {
  let start = 0;
  for (let end = 0; end < times.length; end++) {
    while (times[end] - times[start] > LIMITS.WINDOW_MS) start++;
    if (end - start + 1 > LIMITS.MAX_CORRECT_IN_WINDOW) return true;
  }
  return false;
}

// True if too many characters share one timestamp.
function hasPaste(keys) {
  const counts = new Map();
  for (const { k, t } of keys) {
    if (k.length !== 1) continue;
    counts.set(t, (counts.get(t) ?? 0) + 1);
    if (counts.get(t) > LIMITS.MAX_SAME_TIME_CHARS) return true;
  }
  return false;
}

// Standard deviation of the time gaps between keys.
function gapStdDev(keys) {
  const gaps = keys.slice(1).map((key, i) => key.t - keys[i].t);
  const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  const variance = gaps.reduce((a, g) => a + (g - mean) ** 2, 0) / gaps.length;
  return Math.sqrt(variance);
}

// result is the object returned by computeResult().
// signals are optional facts reported from outside: { paste, blur, seqGap }.
export function analyse(rawKeys, result, signals = {}) {
  const keys = cleanKeys(rawKeys);
  const correctTimes = Array.isArray(result?.correctTimes) ? result.correctTimes : [];
  const reasons = [];
  let hard = false;
  let score = 0;

  if (result?.netWpm > LIMITS.MAX_NET_WPM || hasBurst(correctTimes)) {
    reasons.push('SPEED_CEILING');
    hard = true;
  }

  if (signals?.paste || hasPaste(keys)) {
    reasons.push('PASTE');
    hard = true;
  }

  if (keys.length >= LIMITS.MIN_KEYS_FOR_VARIANCE && gapStdDev(keys) < LIMITS.MIN_GAP_STDDEV_MS) {
    reasons.push('LOW_VARIANCE');
    score += LIMITS.LOW_VARIANCE_WEIGHT;
  }

  if (keys.length > 0 && keys[0].t < LIMITS.MIN_FIRST_KEY_MS) {
    reasons.push('IMPOSSIBLE_FIRST_KEY');
    score += LIMITS.FIRST_KEY_WEIGHT;
  }

  if (signals?.blur) {
    reasons.push('BLUR');
    score += LIMITS.BLUR_WEIGHT;
  }

  if (signals?.seqGap) {
    reasons.push('SEQ_GAP');
    score += LIMITS.SEQ_GAP_WEIGHT;
  }

  return { flagged: hard || score >= LIMITS.FLAG_SCORE, reasons, score };
}
