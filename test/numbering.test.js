import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assignNumbers, sequenceProblems } from '../src/numbering.js';

test('numbers continue from the highest issued, in order', () => {
  const out = assignNumbers([{ key: 'a' }, { key: 'b' }], 36, 'MF-');
  assert.deepEqual(out.map((i) => [i.key, i.number, i.invoice_no]), [['a', 37, 'MF-0037'], ['b', 38, 'MF-0038']]);
  assert.equal(assignNumbers([{ key: 'a' }], 0, 'MF-')[0].invoice_no, 'MF-0001');
  assert.throws(() => assignNumbers([], -1, 'MF-'), /not a whole number/);
});

test('a sequence must be exactly 1..n', () => {
  assert.deepEqual(sequenceProblems([3, 1, 2]), []);
  assert.deepEqual(sequenceProblems([1, 2, 4]), ['gap before 4']);
  assert.deepEqual(sequenceProblems([1, 2, 2, 3]), ['2 is used twice']);
  assert.deepEqual(sequenceProblems([2, 3]), ['gap before 2']);
});
