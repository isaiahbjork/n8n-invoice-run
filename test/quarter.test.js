// Checks the committed recording of the quarter (executions/quarter.json and
// executions/executions.json), written by a real run of the workflows in n8n.
// To produce them again: npm run up && npm run quarter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f) => JSON.parse(fs.readFileSync(new URL(`../executions/${f}`, import.meta.url), 'utf8'));
const q = read('quarter.json');
const runs = read('executions.json');

test('invoice numbers are gapless and no invoice was created twice', () => {
  assert.deepEqual(q.invoices.number_problems, []);
  assert.equal(q.invoices.duplicate_keys, 0);
  assert.equal(q.invoices.first, 'MF-0001');
  assert.equal(q.invoices.last, `MF-${String(q.invoices.issued).padStart(4, '0')}`);
});

test('every invoiced line ties to the sheet to the cent', () => {
  assert.equal(q.tie_out.tied_to_the_cent, q.tie_out.lines);
});

test('every planted error was held with its reason', () => {
  for (const p of q.planted) assert.ok(p.held, `${p.error} (row ${p.row}) was not held`);
  assert.equal(q.planted.find((p) => p.fixed_on).invoiced_after_fix, true);
});

test('re-runs only invoice what is new, and a run that failed after numbering is finished by the next', () => {
  assert.deepEqual(
    q.reruns_of_october.map((r) => [r.new_invoices, r.unsent_from_earlier, r.status]),
    [
      [1, 0, 'failed'],
      [0, 1, 'sent'],
      [0, 0, 'nothing_new'],
    ],
  );
  assert.equal(q.unsent_at_end, 0);
});

test('a second run while one waits for approval is refused', () => {
  assert.equal(q.blocked_second_run.response, 409);
  assert.equal(q.mail.blocked_run_notices, 1);
});

test('a row added to an invoice already sent is held, not dropped', () => {
  assert.equal(q.added_after_issue.length, 1);
  assert.match(q.added_after_issue[0].reasons[0], /added after MF-\d{4} was issued/);
});

test('a declined run numbered nothing', () => {
  const declined = q.runs.find((r) => r.decision === 'decline');
  assert.equal(declined.status, 'declined');
  assert.equal(declined.first_no, '');
});

test('reminders went out exactly when the timeline says they should', () => {
  assert.deepEqual(q.reminders.missing, []);
  assert.deepEqual(q.reminders.extra, []);
  assert.equal(q.reminders.sent, q.reminders.expected);
});

test('forged and duplicate payment events changed nothing', () => {
  assert.equal(q.payments.rejected_signatures, 1);
  assert.equal(q.payments.deliveries.filter((d) => d.outcome === 'duplicate').length, 2);
});

test('the only failed execution is the run whose PDF service was stopped on purpose', () => {
  const failed = runs.filter((r) => r.status !== 'success');
  assert.equal(failed.length, 1);
  assert.equal(failed[0].execution_id, q.failed_run.execution_id);
  assert.equal(q.mail.failure_alerts, 1);
});
