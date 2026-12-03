import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeResult } from '../src/services/scoring.js';

const near = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 0.01, `${actual} is not near ${expected}`);

test('230 characters with 9 corrected mistakes', () => {
  const text = 'a'.repeat(230);
  const ks = [];
  for (let i = 0; i < 230; i++) {
    if (i < 9) ks.push('x', 'Backspace');
    ks.push('a');
  }
  assert.equal(ks.filter((k) => k !== 'Backspace').length, 239);
  const keys = ks.map((k, i) => ({ k, t: Math.round(((i + 1) * 40600) / ks.length) }));

  const r = computeResult(text, keys);
  assert.equal(r.typedChars, 230);
  assert.equal(r.correct, 230);
  assert.equal(r.total, 239);
  assert.equal(r.uncorrectedErrors, 0);
  assert.equal(r.timeMs, 40600);
  near(r.netWpm, 67.98);
  near(r.grossWpm, 67.98);
  near(r.acc, 96.23);
});

test('empty key log does not divide by zero', () => {
  const r = computeResult('abc', []);
  assert.equal(r.timeMs, 0);
  assert.equal(r.grossWpm, 0);
  assert.equal(r.netWpm, 0);
  assert.equal(r.acc, 0);
});

test('unfinished text with an uncorrected error', () => {
  const r = computeResult('abcdef', [
    { k: 'a', t: 3000 },
    { k: 'b', t: 4000 },
    { k: 'x', t: 6000 },
  ]);
  assert.equal(r.typedChars, 3);
  assert.equal(r.uncorrectedErrors, 1);
  assert.equal(r.timeMs, 6000);
  near(r.grossWpm, 6);
  near(r.netWpm, 0); // 6 - 10 is clamped to 0
});

test('time stops at the finishing key', () => {
  const r = computeResult('ab', [
    { k: 'a', t: 500 },
    { k: 'b', t: 1000 },
    { k: 'c', t: 9000 },
  ]);
  assert.equal(r.timeMs, 1000);
});
