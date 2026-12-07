import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toCents, toMilli, toBasisPoints, divRound, formatMoney, formatQty, formatPercent } from '../src/money.js';

test('parses decimals as people type them', () => {
  assert.equal(toCents('1,250.50'), 125050);
  assert.equal(toCents('85'), 8500);
  assert.equal(toCents('0.1'), 10);
  assert.equal(toCents('-12.30'), -1230);
  assert.equal(toMilli('7.5'), 7500);
  assert.equal(toMilli('9.25'), 9250);
  assert.equal(toBasisPoints('7.5'), 750);
  assert.equal(toCents(''), null);
  assert.equal(toCents('  '), null);
  assert.equal(toCents(undefined), null);
});

test('rejects what is not a plain decimal, or is more precise than a cent', () => {
  assert.throws(() => toCents('12,50 EUR'), /not a number/);
  assert.throws(() => toCents('1e3'), /not a number/);
  assert.throws(() => toCents('10.005'), /more than 2 decimal places/);
  assert.equal(toCents('10.500'), 1050); // trailing zeros are fine
});

test('rounds half away from zero, exactly', () => {
  assert.equal(divRound(5n, 2n), 3);
  assert.equal(divRound(-5n, 2n), -3);
  assert.equal(divRound(4n, 3n), 1);
  assert.equal(divRound(100500n, 1000n), 101);
});

test('formats money, quantities and percentages', () => {
  assert.equal(formatMoney(125050, 'GBP'), '£1,250.50');
  assert.equal(formatMoney(5, 'USD'), '$0.05');
  assert.equal(formatMoney(-123456789, 'EUR'), '-€1,234,567.89');
  assert.equal(formatQty(7500), '7.5');
  assert.equal(formatQty(1000), '1');
  assert.equal(formatPercent(2000), '20%');
  assert.equal(formatPercent(750), '7.5%');
});
