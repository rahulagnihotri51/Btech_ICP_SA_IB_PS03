import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialState, applyKey } from '../../shared/typing.js';

const type = (text, ks) => ks.reduce((s, k) => applyKey(s, text, k), initialState());

test('initial state is empty', () => {
  assert.deepEqual(initialState(), { pos: 0, hasError: false, correct: 0, total: 0 });
});

test('correct key moves the cursor', () => {
  assert.deepEqual(type('ab', ['a']), { pos: 1, hasError: false, correct: 1, total: 1 });
});

test('wrong key sets error and cursor stays', () => {
  assert.deepEqual(type('ab', ['x']), { pos: 0, hasError: true, correct: 0, total: 1 });
});

test('every character is wrong while there is an error', () => {
  assert.deepEqual(type('ab', ['x', 'a', 'b']), { pos: 0, hasError: true, correct: 0, total: 3 });
});

test('backspace clears the error and is not counted', () => {
  assert.deepEqual(type('ab', ['x', 'Backspace', 'a']), { pos: 1, hasError: false, correct: 1, total: 2 });
});

test('backspace without error does nothing', () => {
  assert.deepEqual(type('ab', ['a', 'Backspace']), { pos: 1, hasError: false, correct: 1, total: 1 });
});

test('modifier keys are ignored', () => {
  assert.deepEqual(type('Ab', ['Shift', 'A', 'Control', 'Alt', 'CapsLock']), { pos: 1, hasError: false, correct: 1, total: 1 });
});

test('keys after the text is finished are ignored', () => {
  assert.deepEqual(type('ab', ['a', 'b', 'c', 'Backspace']), { pos: 2, hasError: false, correct: 2, total: 2 });
});

test('applyKey does not change the old state', () => {
  const before = initialState();
  const after = applyKey(before, 'ab', 'a');
  assert.notEqual(after, before);
  assert.deepEqual(before, initialState());
});
