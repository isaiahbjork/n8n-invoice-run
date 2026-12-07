// Money as integers. Amounts are cents, quantities are thousandths, rates and
// percentages are basis points. Nothing here touches a float.
//
// This file is inlined into n8n Code nodes by scripts/build-workflows.mjs and
// imported by the unit tests, so it must stay dependency-free.

const DECIMAL = /^-?\d+(\.\d+)?$/;

/**
 * Parse a decimal string ("1,250.50", "85", "7.5") into an integer scaled by
 * 10^places. Returns null for blank input; throws on anything else that is not
 * a plain decimal or has more precision than allowed.
 * @param {unknown} value
 * @param {number} places
 * @returns {number | null}
 */
export function parseScaled(value, places) {
  if (value === null || value === undefined) return null;
  const s = String(value).trim().replace(/,/g, '');
  if (s === '') return null;
  if (!DECIMAL.test(s)) throw new Error(`"${value}" is not a number`);
  const negative = s.startsWith('-');
  const [whole, frac = ''] = s.replace('-', '').split('.');
  if (frac.length > places && /[1-9]/.test(frac.slice(places))) {
    throw new Error(`"${value}" has more than ${places} decimal places`);
  }
  const scaled = Number(whole) * 10 ** places + Number((frac + '0'.repeat(places)).slice(0, places));
  if (!Number.isSafeInteger(scaled)) throw new Error(`"${value}" is too large`);
  return negative ? -scaled : scaled;
}

/** "1,250.50" -> 125050 */
export const toCents = (value) => parseScaled(value, 2);
/** "7.5" -> 7500 */
export const toMilli = (value) => parseScaled(value, 3);
/** "20" (percent) -> 2000 basis points */
export const toBasisPoints = (value) => parseScaled(value, 2);

/**
 * Integer division rounded half away from zero, on BigInt so that
 * qty(milli) x rate(cents) x (10000 - discount bp) never loses precision.
 * @param {bigint} numerator
 * @param {bigint} denominator
 * @returns {number}
 */
export function divRound(numerator, denominator) {
  const negative = numerator < 0n !== denominator < 0n;
  const n = numerator < 0n ? -numerator : numerator;
  const d = denominator < 0n ? -denominator : denominator;
  const q = (n * 2n + d) / (d * 2n);
  return Number(negative ? -q : q);
}

const SYMBOL = { GBP: '£', USD: '$', EUR: '€' };

/**
 * 125050, "GBP" -> "£1,250.50". Grouping and symbol only; the same format on
 * the PDF, in emails and in the approval summary.
 * @param {number} cents
 * @param {string} currency
 */
export function formatMoney(cents, currency) {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = String(abs % 100).padStart(2, '0');
  const symbol = SYMBOL[currency] ?? `${currency} `;
  return `${sign}${symbol}${whole}.${frac}`;
}

/** 7500 -> "7.5", 1000 -> "1" */
export function formatQty(milli) {
  const whole = Math.trunc(milli / 1000);
  const frac = String(Math.abs(milli % 1000)).padStart(3, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : String(whole);
}

/** 2000 -> "20%", 750 -> "7.5%" */
export function formatPercent(bp) {
  return `${formatQty(bp * 10)}%`;
}
