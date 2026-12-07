// Exchange rates are fetched once per run (ECB reference rates via
// Frankfurter), stored with the run, and every number in that run uses the
// stored copy, even if approval comes a day later and the market has moved.

import { parseScaled, divRound } from './money.js';

/**
 * @typedef {object} RateLock
 * @property {string} base        "GBP"
 * @property {string} rate_date   The ECB date the rates are for (can be the last business day before the run)
 * @property {Record<string, string>} rates  1 base = rates[c] of currency c, as decimal strings
 */

/**
 * Turns a Frankfurter response into a lock. Rates are kept as the strings the
 * API sent, so the lock prints exactly what was received.
 * @param {{ base: string, date: string, rates: Record<string, number> }} response
 * @param {string[]} currencies
 * @returns {RateLock}
 */
export function lockRates(response, currencies) {
  if (!response || typeof response.rates !== 'object') throw new Error('exchange-rate response has no rates');
  /** @type {Record<string, string>} */
  const rates = {};
  for (const c of currencies) {
    if (c === response.base) continue;
    const r = response.rates[c];
    if (typeof r !== 'number' || !(r > 0)) throw new Error(`exchange-rate response has no rate for ${c}`);
    rates[c] = String(r);
  }
  return { base: response.base, rate_date: response.date, rates };
}

/**
 * Converts an amount in `currency` to the base currency at the locked rate.
 * @param {number} cents
 * @param {string} currency
 * @param {RateLock} lock
 */
export function toBase(cents, currency, lock) {
  if (currency === lock.base) return cents;
  const rate = lock.rates[currency];
  if (!rate) throw new Error(`no locked rate for ${currency}`);
  const micro = parseScaled(rate, 6);
  return divRound(BigInt(cents) * 1000000n, BigInt(micro));
}
