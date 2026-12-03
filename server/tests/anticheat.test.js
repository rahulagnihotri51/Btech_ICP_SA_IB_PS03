import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeResult } from '../src/services/scoring.js';
import { analyse } from '../src/services/anticheat.js';

const TEXT = 'the quick brown fox jumps over the lazy dog and runs far away from the farm';

// Builds a key log; gap(i) is the wait before key i.
function makeKeys(text, gap) {
  let t = 0;
  return [...text].map((k, i) => ({ k, t: (t += gap(i)) }));
}

const run = (text, keys) => analyse(keys, computeResult(text, keys));

test('human sample is not flagged', () => {
  const gaps = [180, 95, 240, 130, 310, 110, 160];
  const keys = makeKeys(TEXT, (i) => gaps[i % gaps.length]);
  assert.deepEqual(run(TEXT, keys), { flagged: false, reasons: [], score: 0 });
});

test('400 WPM bot with 30 ms gaps is flagged', () => {
  const keys = makeKeys(TEXT, () => 30);
  const result = computeResult(TEXT, keys);
  assert.ok(Math.abs(result.netWpm - 400) < 0.01);

  const report = analyse(keys, result);
  assert.equal(report.flagged, true);
  assert.ok(report.reasons.includes('SPEED_CEILING'));
  assert.ok(report.reasons.includes('LOW_VARIANCE'));
});

test('paste sample is flagged', () => {
  const keys = [...TEXT].map((k) => ({ k, t: 5000 }));
  const report = run(TEXT, keys);
  assert.equal(report.flagged, true);
  assert.ok(report.reasons.includes('PASTE'));
});

test('short burst is flagged even when average speed is low', () => {
  // 60 keys inside about 1.2 s, then a long pause before the rest
  const keys = makeKeys(TEXT, (i) => (i === 60 ? 60000 : 20));
  const result = computeResult(TEXT, keys);
  assert.ok(result.netWpm < 220);
  assert.ok(analyse(keys, result).reasons.includes('SPEED_CEILING'));
});

test('wrong keys do not count towards the burst limit', () => {
  const keys = makeKeys('z'.repeat(60), () => 20).map(({ t }) => ({ k: 'q', t: t + 500 }));
  assert.ok(!run(TEXT, keys).reasons.includes('SPEED_CEILING'));
});

test('one weak signal alone does not flag', () => {
  const keys = makeKeys(TEXT, () => 150); // perfectly even, but slow
  const report = run(TEXT, keys);
  assert.deepEqual(report.reasons, ['LOW_VARIANCE']);
  assert.equal(report.flagged, false);
});

test('two weak signals together flag', () => {
  const keys = makeKeys(TEXT, () => 150).map(({ k, t }) => ({ k, t: t - 100 }));
  const report = run(TEXT, keys);
  assert.deepEqual(report.reasons, ['LOW_VARIANCE', 'IMPOSSIBLE_FIRST_KEY']);
  assert.equal(report.flagged, true);
});
