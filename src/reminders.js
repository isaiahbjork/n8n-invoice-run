// Payment reminders at fixed stages past the due date (7, 14 and 30 days by
// default). The rules:
// - never the same stage twice for the same due date;
// - if the job was down and two stages are due at once, send only the later one;
// - a paid invoice gets nothing;
// - if the due date moves, the stages start again from the new date.
// The reminder log is keyed by invoice, stage and due date, which is what makes
// the last rule fall out without special cases.

import { daysBetween, weekday } from './dates.js';

/** @param {string} invoiceNo @param {number} stage @param {string} dueDate */
export const reminderKey = (invoiceNo, stage, dueDate) => `${invoiceNo}|${stage}|${dueDate}`;

/**
 * @param {{ invoices: any[], log: any[], asOf: string, stages: number[] }} args
 */
export function remindersDue({ invoices, log, asOf, stages }) {
  /** @type {Map<string, number>} highest stage sent per invoice + due date */
  const sent = new Map();
  for (const entry of log) {
    if (!entry.invoice_no) continue;
    const k = `${entry.invoice_no}|${entry.due_date}`;
    sent.set(k, Math.max(sent.get(k) ?? 0, Number(entry.stage)));
  }
  const due = [];
  for (const inv of invoices) {
    if (inv.status !== 'sent') continue;
    const overdue = daysBetween(inv.due_date, asOf);
    const reached = stages.filter((s) => s <= overdue);
    if (!reached.length) continue;
    const stage = reached[reached.length - 1];
    if ((sent.get(`${inv.invoice_no}|${inv.due_date}`) ?? 0) >= stage) continue;
    due.push({
      ...inv,
      stage,
      stage_number: stages.indexOf(stage) + 1,
      days_overdue: overdue,
      key: reminderKey(inv.invoice_no, stage, inv.due_date),
    });
  }
  return due;
}

/** Mondays get the overdue digest. */
export const isDigestDay = (asOf) => weekday(asOf) === 1;

/**
 * @param {{ invoices: any[], asOf: string }} args
 */
export function overdueDigest({ invoices, asOf }) {
  const rows = invoices
    .filter((inv) => inv.status === 'sent' && daysBetween(inv.due_date, asOf) > 0)
    .map((inv) => ({
      invoice_no: inv.invoice_no,
      client_name: inv.client_name,
      currency: inv.currency,
      total_cents: Number(inv.total_cents),
      due_date: inv.due_date,
      days_overdue: daysBetween(inv.due_date, asOf),
    }))
    .sort((a, b) => b.days_overdue - a.days_overdue || a.invoice_no.localeCompare(b.invoice_no));
  /** @type {Record<string, number>} */
  const byCurrency = {};
  for (const r of rows) byCurrency[r.currency] = (byCurrency[r.currency] ?? 0) + r.total_cents;
  return { as_of: asOf, rows, byCurrency };
}
