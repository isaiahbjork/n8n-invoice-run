import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planRun } from '../src/plan.js';

const clients = [
  { client_id: 'C-001', name: 'Halden Optics Ltd', contact: 'Priya Raman', email: 'priya@halden.test', currency: 'GBP', terms_days: 30, address: '1 Mill Lane|Bristol|United Kingdom', tax_id: '' },
  { client_id: 'C-002', name: 'Arbor Peak Software', contact: 'Jenna Ortiz', email: 'jenna@arbor.test', currency: 'USD', terms_days: 30, address: 'Austin|United States', tax_id: '' },
  { client_id: 'C-003', name: 'Ferro Cycles', contact: 'Jo Ferreira', email: 'jo@ferro.test', currency: 'GBP', terms_days: 14, address: 'London', tax_id: '' },
];
const vatCodes = [
  { code: 'GB-STD', rate_bp: 2000, label: '20%', note: '' },
  { code: 'OS', rate_bp: 0, label: '0% OS', note: 'Outside the scope of UK VAT.' },
];
const lock = { base: 'GBP', rate_date: '2026-11-02', rates: { USD: '1.2500', EUR: '1.1500' } };
const run = { run_id: 'r1', period: '2026-10', as_of: '2026-11-02' };
const row = (o) => ({ row: 2, period: '2026-10', client_id: 'C-001', stage: 'retainer', description: 'Design retainer', qty: '1', rate: '4500.00', vat_code: 'GB-STD', discount_pct: '', line_total: '4500.00', paid: '', ...o });

test('prices, dates and converts a clean month', () => {
  const p = planRun({ run, rows: [row({}), row({ row: 3, client_id: 'C-002', rate: '6000.00', line_total: '6000.00', vat_code: 'OS' })], clients, vatCodes, existing: [], lock });
  assert.equal(p.held.length, 0);
  const [arbor, halden] = p.invoices; // sorted by client name
  assert.equal(halden.total_cents, 540000);
  assert.equal(halden.due_date, '2026-12-02');
  assert.equal(arbor.total_cents, 600000);
  assert.equal(arbor.base_cents, 480000); // $6,000.00 at 1.25
  assert.deepEqual(p.totals.byCurrency, { USD: { count: 1, total_cents: 600000 }, GBP: { count: 1, total_cents: 540000 } });
  assert.equal(p.totals.base_cents, 1020000);
});

test('keys already invoiced are skipped, so re-running a month is safe', () => {
  const issued = planRun({ run, rows: [row({})], clients, vatCodes, existing: [], lock }).invoices[0];
  const p = planRun({ run, rows: [row({})], clients, vatCodes, existing: [{ key: 'C-001|2026-10|retainer', invoice_no: 'MF-0012', status: 'sent', doc: JSON.stringify(issued) }], lock });
  assert.equal(p.invoices.length, 0);
  assert.deepEqual(p.skipped, [{ key: 'C-001|2026-10|retainer', client_name: 'Halden Optics Ltd', invoice_no: 'MF-0012' }]);
});

test('one bad line holds the whole invoice, never a partial one', () => {
  const p = planRun({ run, rows: [row({}), row({ row: 3, description: 'Hours', qty: '6', rate: '', line_total: '' })], clients, vatCodes, existing: [], lock });
  assert.equal(p.invoices.length, 0);
  assert.equal(p.held[0].reasons[0].reason, 'no rate for "Hours"');
});

test('a card prepayment must equal the invoice total', () => {
  const workshop = (paid) => [row({ client_id: 'C-003', stage: 'workshop', description: 'Workshop', rate: '1200.00', line_total: '1200.00', paid }), row({ row: 3, client_id: 'C-003', stage: 'workshop', description: 'Materials', qty: '12', rate: '20.00', line_total: '240.00' })];
  const good = planRun({ run, rows: workshop('1728.00'), clients, vatCodes, existing: [], lock });
  assert.equal(good.invoices[0].prepaid, true);
  assert.equal(good.invoices[0].paid_cents, 172800);
  const bad = planRun({ run, rows: workshop('1680.00'), clients, vatCodes, existing: [], lock });
  assert.equal(bad.invoices.length, 0);
  assert.equal(bad.held[0].reasons[0].reason, 'paid £1,680.00 by card, but the invoice comes to £1,728.00');
});

test('an invoice numbered but never sent goes out again with the same number', () => {
  const existing = [{ id: 7, key: 'C-001|2026-10|retainer', invoice_no: 'MF-0110', number: 110, status: 'numbered', doc: '{}' }];
  const p = planRun({ run, rows: [row({})], clients, vatCodes, existing, lock });
  assert.equal(p.invoices.length, 0);
  assert.deepEqual(p.resend.map((r) => [r.invoice_no, r.number, r.id]), [['MF-0110', 110, undefined]]);
});

test('a row added or changed after the invoice went out is held, naming the invoice', () => {
  const issued = planRun({ run, rows: [row({})], clients, vatCodes, existing: [], lock }).invoices[0];
  const existing = [{ key: issued.key, invoice_no: 'MF-0074', status: 'sent', doc: JSON.stringify(issued) }];
  const same = planRun({ run, rows: [row({})], clients, vatCodes, existing, lock });
  assert.equal(same.held.length, 0);
  assert.equal(same.skipped.length, 1);
  const added = planRun({ run, rows: [row({}), row({ row: 9, description: 'Late hours', qty: '4', rate: '95.00', line_total: '380.00' })], clients, vatCodes, existing, lock });
  assert.deepEqual(added.held[0].reasons, [{ row: 9, reason: 'added after MF-0074 was issued; bill it separately' }]);
  const changed = planRun({ run, rows: [row({ rate: '4800.00', line_total: '4800.00' })], clients, vatCodes, existing, lock });
  assert.equal(changed.held[0].reasons[0].reason, 'changed after MF-0074 was issued; correct it with a credit note');
});

test('invoices from another month left unsent by a failed run go out on the next run', () => {
  const unsent = [{ id: 3, key: 'C-002|2026-09|retainer', invoice_no: 'MF-0071', number: 71, status: 'numbered', doc: '{}' }];
  const p = planRun({ run, rows: [row({})], clients, vatCodes, existing: [], lock, unsent });
  assert.equal(p.invoices.length, 1);
  assert.deepEqual(p.resend.map((r) => r.invoice_no), ['MF-0071']);
});
