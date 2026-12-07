import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lockRates, toBase } from '../src/fx.js';

test('a Frankfurter response becomes a lock that keeps the rates as sent', () => {
  const lock = lockRates({ amount: 1, base: 'GBP', date: '2026-09-01', rates: { EUR: 1.1675, USD: 1.3531 } }, ['GBP', 'USD', 'EUR']);
  assert.deepEqual(lock, { base: 'GBP', rate_date: '2026-09-01', rates: { USD: '1.3531', EUR: '1.1675' } });
  assert.equal(toBase(528000, 'USD', lock), 390215); // $5,280.00 / 1.3531 = £3,902.15
  assert.equal(toBase(100, 'GBP', lock), 100);
});

test('a missing rate stops the run instead of guessing', () => {
  assert.throws(() => lockRates({ base: 'GBP', date: '2026-09-01', rates: { EUR: 1.1 } }, ['GBP', 'USD', 'EUR']), /no rate for USD/);
  assert.throws(() => toBase(100, 'CHF', { base: 'GBP', rates: {} }), /no locked rate for CHF/);
});
