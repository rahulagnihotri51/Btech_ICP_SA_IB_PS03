export const SAMPLE_TEXTS = [
  'Practice does not make perfect. Only consistent practice with clean rhythm builds lasting speed and accuracy at the keyboard.',
  'The quick brown fox jumps over a lazy dog while five nimble typists race toward the finish line without looking down.',
  'JavaScript runs on a single event loop, so non-blocking timers and small payloads keep multiplayer rooms responsive under load.',
  'Clean code reads like well-written prose. Keep functions focused, name variables clearly, and handle edge cases before they surprise you.',
  'In a real-time typing arena, every millisecond counts: trust server timestamps, validate keystrokes carefully, and stay calm under pressure.',
];

/**
 * Picks one sample typing text at random.
 * @param {() => number} [random=Math.random]
 * @returns {string}
 */
export function pickSampleText(random = Math.random) {
  const index = Math.floor(random() * SAMPLE_TEXTS.length);
  return SAMPLE_TEXTS[Math.min(Math.max(index, 0), SAMPLE_TEXTS.length - 1)];
}
