import { test } from 'node:test';
import assert from 'node:assert/strict';
import { remindersDue, overdueDigest, isDigestDay } from '../src/reminders.js';
import { addDays } from '../src/dates.js';

const stages = [7, 14, 30];
const inv = { invoice_no: 'MF-0001', status: 'sent', due_date: '2026-10-01', total_cents: 100, currency: 'GBP', client_name: 'A' };

/** Runs the daily job from `from` to `to` and returns what it sent, as "date:stage". */
function simulate(invoice, from, to, { paidOn, move } = {}) {
  const log = [];
  let current = { ...invoice };
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (move && d === move.on) current = { ...current, due_date: move.to };
    if (paidOn && d >= paidOn) current = { ...current, status: 'paid' };
    for (const r of remindersDue({ invoices: [current], log, asOf: d, stages })) log.push({ invoice_no: r.invoice_no, stage: r.stage, due_date: r.due_date, sent_on: d });
  }
  return log.map((l) => `${l.sent_on}:${l.stage}`);
}

test('one reminder per stage, on the day it falls due', () => {
  assert.deepEqual(simulate(inv, '2026-10-01', '2026-11-30'), ['2026-10-08:7', '2026-10-15:14', '2026-10-31:30']);
});

test('nothing once paid', () => {
  assert.deepEqual(simulate(inv, '2026-10-01', '2026-11-30', { paidOn: '2026-10-12' }), ['2026-10-08:7']);
});

test('a moved due date starts the stages again from the new date', () => {
  assert.deepEqual(simulate(inv, '2026-10-01', '2026-11-30', { move: { on: '2026-10-10', to: '2026-10-25' } }), ['2026-10-08:7', '2026-11-01:7', '2026-11-08:14', '2026-11-24:30']);
});

test('after downtime, only the latest stage goes out, not a burst', () => {
  const due = remindersDue({ invoices: [inv], log: [], asOf: '2026-10-20', stages });
  assert.deepEqual(due.map((r) => [r.stage, r.stage_number, r.days_overdue]), [[14, 2, 19]]);
  assert.deepEqual(remindersDue({ invoices: [inv], log: [{ invoice_no: 'MF-0001', stage: 14, due_date: '2026-10-01' }], asOf: '2026-10-21', stages }), []);
});

test('the Monday digest lists what is overdue, oldest first', () => {
  assert.equal(isDigestDay('2026-11-09'), true);
  assert.equal(isDigestDay('2026-11-10'), false);
  const d = overdueDigest({ invoices: [inv, { ...inv, invoice_no: 'MF-0002', due_date: '2026-11-01', currency: 'USD' }, { ...inv, invoice_no: 'MF-0003', status: 'paid' }, { ...inv, invoice_no: 'MF-0004', due_date: '2026-11-09' }], asOf: '2026-11-09' });
  assert.deepEqual(d.rows.map((r) => [r.invoice_no, r.days_overdue]), [['MF-0001', 39], ['MF-0002', 8]]);
  assert.deepEqual(d.byCurrency, { GBP: 100, USD: 100 });
});
