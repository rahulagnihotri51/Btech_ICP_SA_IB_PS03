import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyse } from '../src/services/anticheat.js';

const keys = [{ k: 'a', t: 500 }, { k: 'b', t: 700 }];
const result = { netWpm: 60, correctTimes: [500, 700] };
const clean = { flagged: false, reasons: [], score: 0 };

test('calls without signals still work', () => {
  assert.deepEqual(analyse(keys, result), clean);
  assert.deepEqual(analyse(keys, result, {}), clean);
  assert.deepEqual(analyse(keys, result, null), clean);
  assert.deepEqual(analyse(keys, result, { paste: false, blur: false, seqGap: 0 }), clean);
});

test('paste signal is a hard flag', () => {
  assert.deepEqual(analyse(keys, result, { paste: true }), { flagged: true, reasons: ['PASTE'], score: 0 });
});

test('PASTE is listed only once', () => {
  const pasted = Array.from({ length: 21 }, () => ({ k: 'a', t: 500 }));
  assert.deepEqual(analyse(pasted, result, { paste: true }).reasons, ['PASTE']);
});

test('blur alone adds 0.4 and does not flag', () => {
  assert.deepEqual(analyse(keys, result, { blur: true }), { flagged: false, reasons: ['BLUR'], score: 0.4 });
});

test('sequence gap alone adds 0.5 and does not flag', () => {
  assert.deepEqual(analyse(keys, result, { seqGap: true }), { flagged: false, reasons: ['SEQ_GAP'], score: 0.5 });
});

test('blur and sequence gap together flag', () => {
  const report = analyse(keys, result, { blur: true, seqGap: true });
  assert.deepEqual(report.reasons, ['BLUR', 'SEQ_GAP']);
  assert.equal(report.flagged, true);
});
