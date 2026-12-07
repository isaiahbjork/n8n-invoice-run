// Reads billing-sheet rows (strings, as a person typed them) into invoice
// groups. One invoice per client, period and stage. A row that cannot be read
// holds its whole invoice: a partial invoice is a wrong document.

import { toCents, toMilli, toBasisPoints } from './money.js';

export const STAGES = ['retainer', 'deposit', 'progress', 'final', 'adhoc', 'workshop'];

/**
 * @typedef {object} SheetRow
 * @property {number} row
 * @property {string} period        "2026-10"
 * @property {string} client_id
 * @property {string} stage
 * @property {string} description
 * @property {string} qty
 * @property {string} rate
 * @property {string} vat_code
 * @property {string} discount_pct
 * @property {string} line_total
 * @property {string} paid
 */

/** The idempotency key: re-running a period never bills the same thing twice. */
export const invoiceKey = (clientId, period, stage) => `${clientId}|${period}|${stage}`;

/**
 * @param {SheetRow[]} rows
 * @param {{ clients: Map<string, any>, vatCodes: Map<string, any> }} tables
 */
export function readSheet(rows, { clients, vatCodes }) {
  /** @type {Map<string, { key: string, client_id: string, period: string, stage: string, lines: any[], problems: { row: number, reason: string }[] }>} */
  const groups = new Map();
  /** @type {Map<string, number>} */
  const seen = new Map();

  for (const r of [...rows].sort((a, b) => Number(a.row) - Number(b.row))) {
    const key = invoiceKey(String(r.client_id).trim(), String(r.period).trim(), String(r.stage).trim());
    const group = groups.get(key) ?? { key, client_id: String(r.client_id).trim(), period: String(r.period).trim(), stage: String(r.stage).trim(), lines: [], problems: [] };
    groups.set(key, group);
    const row = Number(r.row);
    const problem = (reason) => group.problems.push({ row, reason });

    if (!clients.has(group.client_id)) problem(`client ${group.client_id} is not in the clients table`);
    if (!STAGES.includes(group.stage)) problem(`stage "${group.stage}" is not one of ${STAGES.join(', ')}`);
    const description = String(r.description ?? '').trim();
    if (!description) problem('no description');

    const parse = (label, fn, value, required) => {
      try {
        const v = fn(value);
        if (v === null && required) problem(`no ${label}${description ? ` for "${description}"` : ''}`);
        return v;
      } catch (e) {
        problem(`${label}: ${e.message}`);
        return null;
      }
    };
    const qty_milli = parse('quantity', toMilli, r.qty, true);
    const rate_cents = parse('rate', toCents, r.rate, true);
    const discount_bp = parse('discount', toBasisPoints, r.discount_pct, false) ?? 0;
    const sheet_total_cents = parse('line total', toCents, r.line_total, false);
    const paid_cents = parse('paid amount', toCents, r.paid, false);
    if (discount_bp < 0 || discount_bp > 10000) problem(`discount ${r.discount_pct}% is outside 0 to 100`);

    const vat_code = String(r.vat_code ?? '').trim();
    if (!vatCodes.has(vat_code)) problem(`VAT code ${vat_code || '(blank)'} is not in the VAT table`);

    const fingerprint = [key, description.toLowerCase(), r.qty, r.rate].join('|');
    if (seen.has(fingerprint)) problem(`row ${row} repeats row ${seen.get(fingerprint)}`);
    else seen.set(fingerprint, row);

    group.lines.push({ row, description, qty_milli, rate_cents, discount_bp, vat_code, sheet_total_cents, paid_cents });
  }
  return [...groups.values()];
}
