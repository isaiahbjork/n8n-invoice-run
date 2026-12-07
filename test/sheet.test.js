import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSheet, invoiceKey } from '../src/sheet.js';

const clients = new Map([['C-001', { client_id: 'C-001' }]]);
const vatCodes = new Map([['GB-STD', {}]]);
const row = (o) => ({ row: 2, period: '2026-10', client_id: 'C-001', stage: 'retainer', description: 'Design retainer', qty: '1', rate: '4500.00', vat_code: 'GB-STD', discount_pct: '', line_total: '4500.00', paid: '', ...o });
const reasons = (rows) => readSheet(rows, { clients, vatCodes }).flatMap((g) => g.problems.map((p) => `${p.row}: ${p.reason}`));

test('groups rows into one invoice per client, month and stage', () => {
  const groups = readSheet([row({ row: 2 }), row({ row: 3, description: 'Hours', qty: '7.5', rate: '95' }), row({ row: 4, stage: 'workshop' })], { clients, vatCodes });
  assert.deepEqual(groups.map((g) => [g.key, g.lines.length]), [[invoiceKey('C-001', '2026-10', 'retainer'), 2], ['C-001|2026-10|workshop', 1]]);
});

test('each kind of bad row says what is wrong and where', () => {
  assert.deepEqual(reasons([row({ rate: '' , description: 'Usability sessions' })]), ['2: no rate for "Usability sessions"']);
  assert.deepEqual(reasons([row({ vat_code: 'GB-20' })]), ['2: VAT code GB-20 is not in the VAT table']);
  assert.deepEqual(reasons([row({ client_id: 'C-999' })]), ['2: client C-999 is not in the clients table']);
  assert.deepEqual(reasons([row({ stage: 'misc' })]), ['2: stage "misc" is not one of retainer, deposit, progress, final, adhoc, workshop']);
  assert.deepEqual(reasons([row({ qty: 'two' })]), ['2: quantity: "two" is not a number']);
  assert.deepEqual(reasons([row({ discount_pct: '120' })]), ['2: discount 120% is outside 0 to 100']);
});

test('a repeated row is caught, case-insensitively, wherever it sits', () => {
  assert.deepEqual(reasons([row({ row: 7 }), row({ row: 3, description: 'design RETAINER' })]), ['7: row 7 repeats row 3']);
  // the same work in another month is not a repeat
  assert.deepEqual(reasons([row({ row: 3 }), row({ row: 7, period: '2026-11' })]), []);
});
