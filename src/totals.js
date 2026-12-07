// Line and invoice totals in integer cents.
//
// net      = qty x rate, less the line's discount, rounded half away from zero
// VAT      = per VAT code, on the sum of that code's net lines, rounded once
// total    = net + VAT
//
// VAT rates come from the vat_codes table. Rounding VAT once per code per
// invoice is a configuration choice a bookkeeper signs off; it is not tax advice.

import { divRound, formatMoney, formatQty, formatPercent } from './money.js';

/**
 * @typedef {object} Line
 * @property {number} row            Sheet row, for messages
 * @property {string} description
 * @property {number} qty_milli
 * @property {number} rate_cents
 * @property {number} discount_bp
 * @property {string} vat_code
 * @property {number | null} sheet_total_cents  What the billing sheet says the line comes to
 * @property {number | null} paid_cents         Already paid by card, if prepaid
 */

/**
 * @typedef {object} VatCode
 * @property {string} code
 * @property {number} rate_bp
 * @property {string} label
 * @property {string} note    Printed on the invoice when the code is used (reverse charge etc.)
 */

/** @param {Line} line */
export function lineNet(line) {
  return divRound(
    BigInt(line.qty_milli) * BigInt(line.rate_cents) * BigInt(10000 - line.discount_bp),
    1000n * 10000n,
  );
}

/** @param {Line} line */
export function lineGross(line) {
  return divRound(BigInt(line.qty_milli) * BigInt(line.rate_cents), 1000n);
}

/**
 * @param {Line[]} lines
 * @param {Map<string, VatCode>} vatCodes
 */
export function invoiceTotals(lines, vatCodes) {
  const priced = lines.map((line) => {
    const net_cents = lineNet(line);
    return { ...line, net_cents, discount_cents: lineGross(line) - net_cents };
  });
  /** @type {Map<string, { code: string, label: string, note: string, rate_bp: number, net_cents: number, vat_cents: number }>} */
  const byCode = new Map();
  for (const line of priced) {
    const code = vatCodes.get(line.vat_code);
    if (!code) throw new Error(`VAT code ${line.vat_code} is not in the VAT table`);
    const entry = byCode.get(code.code) ?? { code: code.code, label: code.label, note: code.note, rate_bp: code.rate_bp, net_cents: 0, vat_cents: 0 };
    entry.net_cents += line.net_cents;
    byCode.set(code.code, entry);
  }
  for (const entry of byCode.values()) {
    entry.vat_cents = divRound(BigInt(entry.net_cents) * BigInt(entry.rate_bp), 10000n);
  }
  const vat = [...byCode.values()];
  const net_cents = priced.reduce((a, l) => a + l.net_cents, 0);
  const discount_cents = priced.reduce((a, l) => a + l.discount_cents, 0);
  const vat_cents = vat.reduce((a, v) => a + v.vat_cents, 0);
  return { lines: priced, vat, net_cents, discount_cents, vat_cents, total_cents: net_cents + vat_cents };
}

/**
 * Lines whose computed net differs from the sheet's own total, as messages.
 * A difference of one cent is still a difference.
 * @param {(Line & { net_cents: number })[]} lines
 * @param {string} currency
 */
export function tieOut(lines, currency) {
  const problems = [];
  for (const line of lines) {
    if (line.sheet_total_cents === null) continue;
    if (line.sheet_total_cents !== line.net_cents) {
      const working = `${formatQty(line.qty_milli)} × ${formatMoney(line.rate_cents, currency)}${line.discount_bp ? `, less ${formatPercent(line.discount_bp)}` : ''}`;
      problems.push({
        row: line.row,
        reason: `sheet total ${formatMoney(line.sheet_total_cents, currency)} does not match ${formatMoney(line.net_cents, currency)} (${working})`,
      });
    }
  }
  return problems;
}
