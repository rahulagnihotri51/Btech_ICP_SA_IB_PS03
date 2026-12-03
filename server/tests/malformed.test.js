import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeResult } from '../src/services/scoring.js';
import { analyse } from '../src/services/anticheat.js';

const BAD = [null, undefined, 5, 'a', {}, { t: 10 }, { k: 'a' }, { k: 7, t: 10 }, { k: '', t: 10 },
  { k: 'a', t: '10' }, { k: 'a', t: -1 }, { k: 'a', t: NaN }, { k: 'a', t: Infinity }];

test('keys that are not an array give an empty result', () => {
  for (const keys of [undefined, null, 5, 'abc', {}]) {
    const result = computeResult('abc', keys);
    assert.equal(result.total, 0);
    assert.equal(result.netWpm, 0);
    assert.deepEqual(analyse(keys, result), { flagged: false, reasons: [], score: 0 });
  }
});

test('bad entries are ignored and good ones still count', () => {
  const good = [{ k: 'a', t: 500 }, { k: 'b', t: 900 }];
  const mixed = [...BAD, good[0], ...BAD, good[1], ...BAD];
  const result = computeResult('abc', mixed);
  assert.deepEqual(result, computeResult('abc', good));
  assert.deepEqual(analyse(mixed, result), analyse(good, result));
});

test('analyse does not crash without a result', () => {
  assert.equal(analyse([null], undefined).flagged, false);
  assert.equal(analyse([null], null).flagged, false);
  assert.equal(analyse([], { correctTimes: 'x' }).flagged, false);
});
