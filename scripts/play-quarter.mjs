// Plays the sample quarter (1 Sep to 4 Dec 2026) through the real n8n
// workflows, one calendar day at a time, and writes executions/quarter.json.
//
// Each simulated day, in order:
//   1. sheet edits and billing runs due that day (POST /webhook/invoice-run with as_of),
//      approved or declined by opening the link in the approval email, as a person would;
//   2. a due-date change, if one is scheduled (an edit to the invoices table);
//   3. Stripe-shaped invoice.paid events for invoices paid that day, signed with the test secret;
//   4. the reminders workflow for that day (POST /webhook/reminders with as_of).
//
// Nothing here computes what the workflows compute. At the end it reads the
// tables and Mailpit and checks them against expectations derived from the
// timeline: numbers gapless, keys unique, every planted error held, reminders
// sent exactly when expected.
//
//   node scripts/provision.mjs --fresh && node scripts/play-quarter.mjs [--until 2026-11-01]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { root, env } from './lib/env.mjs';
import { api, login, tables, mail, settle, N8N } from './lib/n8n.mjs';
import { signPayload } from '../src/stripe.js';
import { addDays, daysBetween } from '../src/dates.js';
import { CONFIG } from '../src/config.js';
import { sequenceProblems } from '../src/numbering.js';
import { toCents } from '../src/money.js';
import { typed } from './lib/schema.mjs';

// n8n ignores approval links opened by bots and link scanners, so the player
// opens them with a browser user agent, like the approver's mail client would.
const BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const quarter = JSON.parse(fs.readFileSync(path.join(root, 'data', 'quarter.json'), 'utf8'));
const ids = JSON.parse(fs.readFileSync(path.join(root, 'out', 'workflow-ids.json'), 'utf8'));
const secret = env.STRIPE_WEBHOOK_SECRET;
const RUN = { 'x-run-token': env.RUN_WEBHOOK_TOKEN };
const t0 = Date.now();

await login();
const dt = await tables();
const say = (day, msg) => console.log(`${day}  ${msg}`);

// ------------------------------------------------------------ helpers
async function hook(p, body, headers = {}) {
  const r = await fetch(`${N8N}/webhook/${p}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  const text = await r.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: r.status, json, text };
}

async function waitIdle(workflowId) {
  for (let i = 0; i < 400; i++) {
    const page = await api('GET', `/executions?${new URLSearchParams({ filter: JSON.stringify({ workflowId, status: ['running', 'new'] }), limit: '5' })}`);
    if (!(page.results ?? page).length) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`workflow ${workflowId} still running`);
}

async function approvalLink(executionId, approve) {
  for (let i = 0; i < 100; i++) {
    for (const m of await mail.list('subject:Approve')) {
      const full = await mail.get(m.ID);
      const link = full.HTML.match(new RegExp(`href="([^"]*/webhook-waiting/${executionId}/[^"]*approved=${approve}[^"]*)"`));
      if (link) return link[1].replace(/&amp;/g, '&');
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`no approval email for execution ${executionId}`);
}

async function decide(executionId, approve, beforeClick) {
  const link = await approvalLink(executionId, approve);
  if (beforeClick) await beforeClick();
  const r = await fetch(link, { headers: { 'user-agent': BROWSER } });
  if (!r.ok) throw new Error(`approval link answered ${r.status}`);
  return settle(executionId, { timeoutMs: 180000 });
}

// The PDF service runs on the host (scripts/up.sh starts it and writes its pid).
const pidFile = path.join(root, 'out', 'pdf.pid');
function stopPdf() {
  process.kill(Number(fs.readFileSync(pidFile, 'utf8')), 'SIGTERM');
}
async function startPdf() {
  const log = fs.openSync(path.join(root, 'out', 'pdf.log'), 'a');
  const child = spawn(process.execPath, [path.join(root, 'pdf', 'server.mjs')], { detached: true, stdio: ['ignore', log, log], env: { ...process.env, PDF_PORT: env.PDF_PORT, PDF_TOKEN: env.PDF_TOKEN } });
  child.unref();
  fs.writeFileSync(pidFile, String(child.pid));
  for (let i = 0; i < 100; i++) {
    if (await fetch(`http://localhost:${env.PDF_PORT}/health`).then((r) => r.ok).catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('PDF service did not come back');
}

const eventId = (seed) => `evt_${crypto.createHash('sha256').update(seed).digest('hex').slice(0, 24)}`;
function invoicePaidEvent({ id, invoice_no, amount_cents, currency, email, paid_on }) {
  const paid_at = Math.floor(Date.parse(`${paid_on}T10:30:00Z`) / 1000);
  return {
    id,
    object: 'event',
    type: 'invoice.paid',
    created: paid_at,
    livemode: false,
    data: {
      object: {
        id: `in_${id.slice(4, 20)}`,
        object: 'invoice',
        status: 'paid',
        currency: currency.toLowerCase(),
        amount_due: amount_cents,
        amount_paid: amount_cents,
        amount_remaining: 0,
        customer_email: email,
        status_transitions: { paid_at },
        metadata: { invoice_no },
      },
    },
  };
}
async function deliver(event, { sign = secret } = {}) {
  const body = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000);
  const res = await hook('stripe/invoice-run', body, { 'stripe-signature': `t=${t},v1=${signPayload(body, sign, t)}` });
  await waitIdle(ids.payments);
  return res;
}

// ------------------------------------------------------------ the quarter
const runs = [];
const payQueue = []; // { on, kind, invoice, amount_cents, id }
const scheduled = new Set();
const paidOn = new Map(); // invoice_no -> date the full payment was applied
const deliveries = [];
const moves = [];
let dupLeft = quarter.special.duplicate_deliveries;
const offsets = new Map(quarter.payments.map((p) => [p.key, p.days_after_due]));

async function schedulePayments() {
  for (const inv of await dt.rows('invoices')) {
    if (scheduled.has(inv.invoice_no) || inv.status === 'paid') continue;
    scheduled.add(inv.invoice_no);
    const offset = offsets.get(inv.key);
    if (offset === undefined) continue;
    const on = [addDays(inv.issue_date, 1), addDays(inv.due_date, offset)].sort().at(-1);
    if (inv.client_name === quarter.special.amount_mismatch.client && inv.stage === 'deposit') {
      payQueue.push({ on, kind: 'mismatch', inv, amount_cents: inv.net_cents });
      payQueue.push({ on: addDays(on, 2), kind: 'pay', inv, amount_cents: inv.total_cents });
    } else payQueue.push({ on, kind: 'pay', inv, amount_cents: inv.total_cents });
  }
}

const { from, to } = quarter.calendar;
// --until YYYY-MM-DD stops after that day without checking (used to set up a screen recording).
const untilArg = process.argv.indexOf('--until');
const until = untilArg > 0 ? process.argv[untilArg + 1] : to;
for (let day = from; day <= until; day = addDays(day, 1)) {
  // 1. billing runs
  for (const run of quarter.runs.filter((r) => r.on === day)) {
    for (const edit of run.before ?? []) {
      if (edit.action === 'insert') await dt.insert('billing_sheet', [typed('billing_sheet', edit.row)]);
      if (edit.action === 'update') await dt.update('billing_sheet', { row: edit.row }, edit.set);
      say(day, `sheet: ${edit.note} (row ${edit.action === 'insert' ? edit.row.row : edit.row})`);
    }
    const res = await hook('invoice-run', { period: run.period, as_of: day }, RUN);
    const entry = { on: day, period: run.period, response: res.status, ...res.json };
    if (res.status === 202) {
      const executionId = res.json.run_id.split('#')[1];
      if (run.also) {
        // A second run while this one waits for approval: refused, and finance is told.
        const second = await hook('invoice-run', { period: run.period, as_of: day }, RUN);
        await waitIdle(ids.run);
        entry.second_run = { response: second.status, ...second.json };
        say(day, `second run while one waits: ${second.status} ${second.json?.error ?? ''}`);
      }
      // On the outage day the PDF service stops after the approval email has gone out.
      const outage = run.pdf_outage
        ? async () => {
            stopPdf();
            say(day, 'PDF service stopped before approval');
          }
        : undefined;
      const done = await decide(executionId, run.decision === 'approve', outage);
      entry.decision = run.decision;
      entry.execution_id = executionId;
      entry.execution_status = done.status;
      if (run.pdf_outage) {
        await waitIdle(ids.error);
        await startPdf();
        say(day, `run execution ${done.status}; PDF service started again`);
      }
    }
    const row = (await dt.rows('runs')).find((r) => r.run_id === entry.run_id);
    Object.assign(entry, { status: row?.status, first_no: row?.first_no, last_no: row?.last_no, held: JSON.parse(row?.held_json || '[]') });
    runs.push(entry);
    say(day, `run ${run.period}: ${entry.status}${entry.first_no ? ` ${entry.first_no}..${entry.last_no}` : ''} (new ${entry.invoices ?? 0}, held ${entry.held.length}, already invoiced ${entry.already_invoiced ?? 0})`);
    await schedulePayments();
  }

  // 2. a due date moves (the client asked for more time; finance edits the invoices table)
  const mv = quarter.special.due_date_move;
  if (mv.on === day) {
    const inv = (await dt.rows('invoices')).find((i) => i.client_name === mv.client && i.period === mv.period);
    await dt.update('invoices', { invoice_no: inv.invoice_no }, { due_date: mv.new_due_date });
    moves.push({ invoice_no: inv.invoice_no, on: day, from: inv.due_date, to: mv.new_due_date });
    say(day, `due date of ${inv.invoice_no} moved ${inv.due_date} -> ${mv.new_due_date}`);
  }

  // 3. payments
  for (const p of payQueue.filter((q) => q.on === day)) {
    const id = eventId(`${p.inv.invoice_no}|${p.kind}|${p.on}`);
    const event = invoicePaidEvent({ id, invoice_no: p.inv.invoice_no, amount_cents: p.amount_cents, currency: p.inv.currency, email: p.inv.email, paid_on: day });
    const res = await deliver(event);
    deliveries.push({ on: day, event_id: id, invoice_no: p.inv.invoice_no, kind: p.kind, status: res.status, outcome: res.json?.outcome });
    if (res.json?.outcome === 'applied') paidOn.set(p.inv.invoice_no, day);
    if (p.kind === 'pay' && dupLeft > 0 && day >= '2026-09-20') {
      dupLeft--;
      const again = await deliver(event);
      deliveries.push({ on: day, event_id: id, invoice_no: p.inv.invoice_no, kind: 'retry of the same event', status: again.status, outcome: again.json?.outcome });
    }
  }
  if (day === '2026-10-14') {
    // A forged invoice.paid for an open invoice, signed with the wrong secret.
    const open = (await dt.rows('invoices')).find((i) => i.status === 'sent');
    const event = invoicePaidEvent({ id: eventId('forged'), invoice_no: open.invoice_no, amount_cents: open.total_cents, currency: open.currency, email: open.email, paid_on: day });
    const res = await deliver(event, { sign: 'whsec_not_the_endpoint_secret' });
    deliveries.push({ on: day, event_id: event.id, invoice_no: open.invoice_no, kind: 'forged signature', status: res.status, outcome: res.json?.error });
  }
  const u = quarter.special.unknown_invoice;
  if (u.on === day) {
    const event = invoicePaidEvent({ id: eventId('unknown'), invoice_no: u.invoice_no, amount_cents: u.amount_cents, currency: u.currency, email: 'ap@unknown.test', paid_on: day });
    const res = await deliver(event);
    deliveries.push({ on: day, event_id: event.id, invoice_no: u.invoice_no, kind: 'unknown invoice', status: res.status, outcome: res.json?.outcome });
  }

  // 4. reminders (the webhook answers when the run has finished)
  const r = await hook('reminders', { as_of: day }, RUN);
  if (r.status !== 200) throw new Error(`reminders ${day}: ${r.status} ${r.text.slice(0, 200)}`);
}
console.log(`played ${daysBetween(from, until) + 1} days in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
if (until !== to) process.exit(0);

// ------------------------------------------------------------ checks
const invoices = await dt.rows('invoices');
const remindersSent = await dt.rows('reminders');
const payments = await dt.rows('payments');
const sheet = await dt.rows('billing_sheet');
const messages = await mail.list();

// Numbers: exactly 1..n, keys unique.
const numberProblems = sequenceProblems(invoices.map((i) => i.number));
const keys = new Set(invoices.map((i) => i.key));

// Every invoiced line ties to the sheet's own line total, to the cent.
const sheetByRow = new Map(sheet.map((r) => [Number(r.row), r]));
let lines = 0;
let tied = 0;
for (const inv of invoices) {
  const doc = JSON.parse(inv.doc);
  for (const l of doc.lines) {
    lines++;
    if (toCents(sheetByRow.get(l.row).line_total) === l.net_cents) tied++;
  }
  const vat = doc.vat.reduce((a, v) => a + v.vat_cents, 0);
  if (doc.lines.reduce((a, l) => a + l.net_cents, 0) + vat !== inv.total_cents) throw new Error(`${inv.invoice_no}: lines + VAT do not add up`);
}

// Planted errors: each one held, with its reason, on the run that saw it.
const heldByRow = new Map();
for (const run of runs) for (const h of run.held) for (const r of h.reasons) if (!heldByRow.has(r.row)) heldByRow.set(r.row, { on: run.on, client: h.client_name, reason: r.reason });
const planted = quarter.planted.map((p) => ({ ...p, held: heldByRow.get(p.row) ?? null, invoiced_after_fix: p.fixed_on ? invoices.some((i) => JSON.parse(i.doc).lines.some((l) => l.row === p.row)) : undefined }));

// Reminders: what should have gone out, derived from the timeline alone.
const stages = CONFIG.reminderStages;
const expected = [];
for (const inv of invoices) {
  if (JSON.parse(inv.doc).prepaid) continue;
  const mv = moves.find((m) => m.invoice_no === inv.invoice_no);
  let due = mv ? mv.from : inv.due_date;
  const sentMax = new Map();
  for (let d = inv.issue_date; d <= to; d = addDays(d, 1)) {
    if (mv && d === mv.on) due = mv.to;
    const paid = paidOn.get(inv.invoice_no);
    if (paid && paid <= d) break;
    const stage = stages.filter((s) => s <= daysBetween(due, d)).at(-1);
    if (stage && stage > (sentMax.get(due) ?? 0)) {
      expected.push(`${inv.invoice_no}|${stage}|${d}`);
      sentMax.set(due, stage);
    }
  }
}
const actual = remindersSent.map((r) => `${r.invoice_no}|${r.stage}|${r.sent_on}`);
const missing = expected.filter((k) => !actual.includes(k));
const extra = actual.filter((k) => !expected.includes(k));
const byStage = Object.fromEntries(stages.map((s) => [s, { expected: expected.filter((k) => k.split('|')[1] === String(s)).length, sent: actual.filter((k) => k.split('|')[1] === String(s)).length }]));

const subjectCount = (re) => messages.filter((m) => re.test(m.Subject)).length;
const report = {
  played: { from, to, days: daysBetween(from, to) + 1, seconds: Math.round((Date.now() - t0) / 1000) },
  runs: runs.map(({ held, ...r }) => ({ ...r, held: held.map((h) => ({ client: h.client_name, reasons: h.reasons.map((x) => `row ${x.row}: ${x.reason}`) })) })),
  invoices: {
    issued: invoices.length,
    first: invoices.map((i) => i.invoice_no).sort()[0],
    last: invoices.map((i) => i.invoice_no).sort().at(-1),
    number_problems: numberProblems,
    duplicate_keys: invoices.length - keys.size,
    prepaid: invoices.filter((i) => JSON.parse(i.doc).prepaid).length,
    by_currency: Object.fromEntries(['GBP', 'USD', 'EUR'].map((c) => [c, invoices.filter((i) => i.currency === c).length])),
  },
  tie_out: { lines, tied_to_the_cent: tied },
  planted,
  reruns_of_october: runs.filter((r) => r.period === '2026-10').slice(1).map((r) => ({ on: r.on, new_invoices: r.invoices ?? 0, unsent_from_earlier: r.unsent_from_earlier ?? 0, already_invoiced: r.already_invoiced, status: r.status, numbered: r.first_no ? `${r.first_no}..${r.last_no}` : '' })),
  blocked_second_run: runs.find((r) => r.second_run)?.second_run ?? null,
  failed_run: (() => {
    const r = runs.find((x) => x.status === 'failed');
    return r ? { on: r.on, execution_id: r.execution_id, execution_status: r.execution_status, status: r.status } : null;
  })(),
  added_after_issue: runs.flatMap((r) => r.held.filter((h) => h.invoice_no).map((h) => ({ on: r.on, client: h.client_name, invoice_no: h.invoice_no, reasons: h.reasons.map((x) => `row ${x.row}: ${x.reason}`) }))),
  unsent_at_end: invoices.filter((i) => i.status === 'numbered').length,
  payments: {
    deliveries,
    stored_events: payments.length,
    outcomes: payments.reduce((a, p) => ({ ...a, [p.outcome]: (a[p.outcome] ?? 0) + 1 }), {}),
    rejected_signatures: deliveries.filter((d) => d.status === 400).length,
    unpaid_at_end: invoices.filter((i) => i.status === 'sent').length,
  },
  due_date_moves: moves,
  reminders: { by_stage: byStage, expected: expected.length, sent: actual.length, missing, extra },
  mail: {
    total: messages.length,
    approval_requests: subjectCount(/^Approve /),
    invoices: subjectCount(/^Invoice MF-/),
    receipts: subjectCount(/^Receipt MF-/),
    reminders: subjectCount(/^(Reminder|Second reminder|Final reminder):/),
    digests: subjectCount(/^Overdue invoices/),
    payment_alerts: subjectCount(/^A payment/),
    failure_alerts: subjectCount(/^Invoice automation failed/),
    blocked_run_notices: subjectCount(/did not start$/),
  },
};
fs.mkdirSync(path.join(root, 'executions'), { recursive: true });
fs.writeFileSync(path.join(root, 'executions', 'quarter.json'), JSON.stringify(report, null, 2) + '\n');

const ok =
  !numberProblems.length &&
  report.invoices.duplicate_keys === 0 &&
  tied === lines &&
  planted.every((p) => p.held) &&
  !missing.length &&
  !extra.length &&
  report.unsent_at_end === 0 &&
  report.blocked_second_run?.response === 409 &&
  report.failed_run?.status === 'failed' &&
  report.added_after_issue.length === 1;
console.log(
  [
    `invoices ${report.invoices.issued} (${report.invoices.first}..${report.invoices.last}), number problems ${numberProblems.length}, duplicate keys ${report.invoices.duplicate_keys}`,
    `lines tied to the sheet ${tied}/${lines}`,
    `planted errors held ${planted.filter((p) => p.held).length}/${planted.length}`,
    `payments ${JSON.stringify(report.payments.outcomes)}, forged rejected ${report.payments.rejected_signatures}`,
    `reminders sent ${actual.length}, expected ${expected.length}, missing ${missing.length}, extra ${extra.length}`,
    `second run while one waits: ${report.blocked_second_run?.response}; failed run marked ${report.failed_run?.status}, unsent at end ${report.unsent_at_end}; rows added after issue held ${report.added_after_issue.length}`,
    `mail ${JSON.stringify(report.mail)}`,
    ok ? 'ALL CHECKS PASS' : 'CHECKS FAILED',
  ].join('\n'),
);
process.exit(ok ? 0 : 1);
