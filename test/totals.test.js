import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineNet, invoiceTotals, tieOut } from '../src/totals.js';

const vat = new Map([
  ['GB-STD', { code: 'GB-STD', rate_bp: 2000, label: '20%', note: '' }],
  ['GB-ZERO', { code: 'GB-ZERO', rate_bp: 0, label: '0%', note: 'Printed matter is zero-rated.' }],
]);
const line = (o) => ({ row: 2, description: 'x', qty_milli: 1000, rate_cents: 0, discount_bp: 0, vat_code: 'GB-STD', sheet_total_cents: null, paid_cents: null, ...o });

test('2.5 x £10.27 is £25.68, which float maths gets wrong', () => {
  // 25.675 is 25.67499999... as a double, so the usual float rounding loses a cent.
  assert.equal(Math.round(2.5 * 10.27 * 100) / 100, 25.67);
  assert.equal(lineNet(line({ qty_milli: 2500, rate_cents: 1027 })), 2568);
});

test('hours, day rates and discounts, worked by hand', () => {
  assert.equal(lineNet(line({ qty_milli: 7500, rate_cents: 9500 })), 71250); // 7.5 h x £95.00
  assert.equal(lineNet(line({ qty_milli: 9250, rate_cents: 9500 })), 87875); // 9.25 h x £95.00
  assert.equal(lineNet(line({ qty_milli: 3000, rate_cents: 3333, discount_bp: 750 })), 9249); // £99.99 less 7.5% = £92.49075
  assert.equal(lineNet(line({ qty_milli: 1000, rate_cents: 600000, discount_bp: 1000 })), 540000);
});

test('VAT is per code, rounded once per invoice', () => {
  const t = invoiceTotals(
    [
      line({ row: 2, description: 'Final delivery', rate_cents: 600000 }),
      line({ row: 3, description: 'Printed guidelines', qty_milli: 25000, rate_cents: 1840, vat_code: 'GB-ZERO' }),
      line({ row: 4, description: 'Hours', qty_milli: 3000, rate_cents: 3333, discount_bp: 750 }),
    ],
    vat,
  );
  assert.equal(t.net_cents, 600000 + 46000 + 9249);
  assert.deepEqual(
    t.vat.map((v) => [v.code, v.net_cents, v.vat_cents]),
    [
      ['GB-STD', 609249, 121850], // 20% of £6,092.49 = £1,218.498 -> £1,218.50
      ['GB-ZERO', 46000, 0],
    ],
  );
  assert.equal(t.total_cents, 655249 + 121850);
  assert.equal(t.discount_cents, 750); // £99.99 - £92.49
});

test('an unknown VAT code cannot be priced', () => {
  assert.throws(() => invoiceTotals([line({ vat_code: 'GB-20' })], vat), /GB-20 is not in the VAT table/);
});

test('tie-out flags a line whose sheet total differs, even by a cent', () => {
  const t = invoiceTotals([line({ row: 9, rate_cents: 600000, discount_bp: 1000, sheet_total_cents: 600000 }), line({ row: 10, rate_cents: 100, sheet_total_cents: 100 })], vat);
  assert.deepEqual(tieOut(t.lines, 'USD'), [{ row: 9, reason: 'sheet total $6,000.00 does not match $5,400.00 (1 × $6,000.00, less 10%)' }]);
  const off = invoiceTotals([line({ row: 11, rate_cents: 100, sheet_total_cents: 101 })], vat);
  assert.equal(tieOut(off.lines, 'GBP').length, 1);
});
