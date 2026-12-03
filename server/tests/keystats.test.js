import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeKeyStats } from '../src/services/scoring.js';

const keys = (...ks) => ks.map((k, i) => ({ k, t: (i + 1) * 100 }));

test('counts presses per expected key', () => {
  assert.deepEqual(computeKeyStats('aba', keys('a', 'b', 'a')), {
    a: { presses: 2, errors: 0 },
    b: { presses: 1, errors: 0 },
  });
});

test('mistakes count against the expected key', () => {
  // x is wrong, b is typed while the error is still there, then fixed
  assert.deepEqual(computeKeyStats('ab', keys('a', 'x', 'b', 'Backspace', 'b')), {
    a: { presses: 1, errors: 0 },
    b: { presses: 3, errors: 2 },
  });
});

test('modifiers, backspace and keys after the end are not counted', () => {
  assert.deepEqual(computeKeyStats('a', keys('Shift', 'Backspace', 'a', 'z')), {
    a: { presses: 1, errors: 0 },
  });
});

test('bad input gives empty stats', () => {
  assert.deepEqual(computeKeyStats('abc', null), {});
  assert.deepEqual(computeKeyStats('abc', [null, { t: 5 }, { k: 'a', t: -1 }]), {});
});
