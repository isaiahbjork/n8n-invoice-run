// Plans one billing run: which invoices are new, which are held and why, and
// which were already invoiced on an earlier run. Pure: the n8n workflow reads
// the tables, calls planRun, and acts on what comes back.

import { readSheet } from './sheet.js';
import { invoiceTotals, tieOut } from './totals.js';
import { toBase } from './fx.js';
import { addDays, periodLabel } from './dates.js';
import { formatMoney } from './money.js';

const STAGE_ORDER = ['deposit', 'progress', 'final', 'retainer', 'adhoc', 'workshop'];

/**
 * @param {object} input
 * @param {{ run_id: string, period: string, as_of: string }} input.run
 * @param {import('./sheet.js').SheetRow[]} input.rows     Billing-sheet rows for the period
 * @param {any[]} input.clients                            clients table
 * @param {any[]} input.vatCodes                           vat_codes table
 * @param {any[]} input.existing                           invoices table rows for the period
 * @param {import('./fx.js').RateLock} input.lock
 * @param {any[]} [input.unsent]                         invoices from any month numbered by a failed run, never sent
 */
export function planRun({ run, rows, clients, vatCodes, existing, lock, unsent = [] }) {
  const clientMap = new Map(clients.map((c) => [String(c.client_id), c]));
  const vatMap = new Map(vatCodes.map((v) => [String(v.code), { ...v, rate_bp: Number(v.rate_bp) }]));
  const invoiced = new Map(existing.filter((e) => e.key).map((e) => [e.key, e]));

  const invoices = [];
  const held = [];
  const skipped = [];
  const resend = [];

  for (const group of readSheet(rows, { clients: clientMap, vatCodes: vatMap })) {
    const client = clientMap.get(group.client_id);
    const name = client?.name ?? group.client_id;
    const already = invoiced.get(group.key);
    if (already) {
      if (already.status === 'numbered') {
        // Approved and numbered on an earlier run, but never sent (that run failed
        // after numbering). It goes out on this run with the same number.
        const { id, createdAt, updatedAt, ...row } = already;
        resend.push(row);
        continue;
      }
      const changes = changedSince(group, already);
      if (changes.length) held.push({ key: group.key, client_name: name, stage: group.stage, invoice_no: already.invoice_no, reasons: changes });
      else skipped.push({ key: group.key, client_name: name, invoice_no: already.invoice_no });
      continue;
    }
    if (group.problems.length) {
      held.push({ key: group.key, client_name: name, stage: group.stage, reasons: group.problems });
      continue;
    }
    const currency = client.currency;
    const totals = invoiceTotals(group.lines, vatMap);
    const problems = tieOut(totals.lines, currency);

    const paidLines = group.lines.filter((l) => l.paid_cents !== null);
    const paid_cents = paidLines.reduce((a, l) => a + l.paid_cents, 0);
    const prepaid = paidLines.length > 0;
    if (prepaid && paid_cents !== totals.total_cents) {
      problems.push({
        row: paidLines[0].row,
        reason: `paid ${formatMoney(paid_cents, currency)} by card, but the invoice comes to ${formatMoney(totals.total_cents, currency)}`,
      });
    }
    if (problems.length) {
      held.push({ key: group.key, client_name: name, stage: group.stage, reasons: problems });
      continue;
    }
    invoices.push({
      key: group.key,
      client_id: group.client_id,
      client_name: name,
      contact: client.contact,
      email: client.email,
      address: String(client.address ?? '').split('|').filter(Boolean),
      tax_id: client.tax_id || '',
      currency,
      period: group.period,
      period_label: periodLabel(group.period),
      stage: group.stage,
      issue_date: run.as_of,
      due_date: prepaid ? run.as_of : addDays(run.as_of, Number(client.terms_days)),
      terms_days: Number(client.terms_days),
      ...totals,
      base_cents: toBase(totals.total_cents, currency, lock),
      prepaid,
      paid_cents: prepaid ? paid_cents : 0,
    });
  }

  // Invoices from any month that a failed run numbered but never sent go out on this run.
  for (const u of unsent) {
    if (!u.invoice_no || resend.some((r) => r.invoice_no === u.invoice_no)) continue;
    const { id, createdAt, updatedAt, ...row } = u;
    resend.push(row);
  }
  resend.sort((a, b) => Number(a.number) - Number(b.number));

  invoices.sort((a, b) => a.client_name.localeCompare(b.client_name) || STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage));
  held.sort((a, b) => a.client_name.localeCompare(b.client_name));

  /** @type {Record<string, { count: number, total_cents: number }>} */
  const byCurrency = {};
  for (const inv of invoices) {
    const t = (byCurrency[inv.currency] ??= { count: 0, total_cents: 0 });
    t.count += 1;
    t.total_cents += inv.total_cents;
  }
  return {
    run: { ...run, period_label: periodLabel(run.period), lock },
    invoices,
    resend,
    held,
    skipped,
    totals: { byCurrency, base_cents: invoices.reduce((a, i) => a + i.base_cents, 0), base: lock.base },
  };
}

/**
 * Rows added to, or edited in, an invoice that has already gone out. They are
 * never billed silently and never dropped silently: they are held, naming the
 * invoice, for a person to bill on a new invoice or a credit note.
 */
function changedSince(group, issued) {
  let lines = [];
  try {
    lines = JSON.parse(issued.doc || '{}').lines ?? [];
  } catch {}
  const byRow = new Map(lines.map((l) => [l.row, l]));
  const reasons = [];
  for (const l of group.lines) {
    const was = byRow.get(l.row);
    if (!was) reasons.push({ row: l.row, reason: `added after ${issued.invoice_no} was issued; bill it separately` });
    else if (['description', 'qty_milli', 'rate_cents', 'discount_bp', 'vat_code'].some((k) => was[k] !== l[k])) {
      reasons.push({ row: l.row, reason: `changed after ${issued.invoice_no} was issued; correct it with a credit note` });
    }
  }
  return reasons;
}
