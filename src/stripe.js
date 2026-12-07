// Stripe webhook signature check, as Stripe documents it: the Stripe-Signature
// header carries t (unix seconds) and one or more v1 signatures; each v1 is
// HMAC-SHA256(secret, `${t}.${raw body}`) in hex. The raw body must be the
// exact bytes received, so the n8n Webhook node keeps it as binary.

import crypto from 'node:crypto';

/**
 * @param {string | undefined} header
 * @returns {{ t: number, v1: string[] } | null}
 */
export function parseSignatureHeader(header) {
  if (!header) return null;
  let t = NaN;
  const v1 = [];
  for (const part of String(header).split(',')) {
    const [k, v] = part.trim().split('=');
    if (k === 't') t = Number(v);
    if (k === 'v1' && v) v1.push(v);
  }
  return Number.isInteger(t) && v1.length ? { t, v1 } : null;
}

/** @param {string} payload @param {string} secret @param {number} t */
export const signPayload = (payload, secret, t) => crypto.createHmac('sha256', secret).update(`${t}.${payload}`, 'utf8').digest('hex');

/**
 * @param {{ payload: string, header: string | undefined, secret: string, now: number, tolerance?: number }} args
 * @returns {{ ok: true, event: any } | { ok: false, reason: string }}
 */
export function verifyStripeEvent({ payload, header, secret, now, tolerance = 300 }) {
  if (!secret) return { ok: false, reason: 'no webhook secret configured' };
  const parsed = parseSignatureHeader(header);
  if (!parsed) return { ok: false, reason: 'missing or malformed Stripe-Signature header' };
  if (Math.abs(now - parsed.t) > tolerance) return { ok: false, reason: `timestamp is ${Math.abs(now - parsed.t)} s away from now (tolerance ${tolerance} s)` };
  const expected = Buffer.from(signPayload(payload, secret, parsed.t), 'hex');
  const match = parsed.v1.some((sig) => {
    const given = Buffer.from(sig, 'hex');
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
  });
  if (!match) return { ok: false, reason: 'signature does not match' };
  try {
    return { ok: true, event: JSON.parse(payload) };
  } catch {
    return { ok: false, reason: 'body is not JSON' };
  }
}

/**
 * What a verified event means for our invoices table.
 * @param {any} event
 * @param {any | undefined} invoice   Row from the invoices table, matched on metadata.invoice_no
 * @param {boolean} seenBefore        Event id already recorded
 */
export function decidePayment(event, invoice, seenBefore) {
  const obj = event?.data?.object ?? {};
  const invoice_no = obj.metadata?.invoice_no ?? '';
  const amount_cents = Number(obj.amount_paid ?? 0);
  const currency = String(obj.currency ?? '').toUpperCase();
  const paid_on = obj.status_transitions?.paid_at ? new Date(obj.status_transitions.paid_at * 1000).toISOString().slice(0, 10) : '';
  const base = { event_id: event.id, type: event.type, invoice_no, amount_cents, currency, paid_on };
  if (seenBefore) return { ...base, outcome: 'duplicate', note: 'event already processed; nothing changed' };
  if (event.type !== 'invoice.paid') return { ...base, outcome: 'ignored', note: `event type ${event.type} is not handled` };
  if (!invoice) return { ...base, outcome: 'unknown_invoice', note: `no invoice ${invoice_no || '(no invoice_no in metadata)'}` };
  if (invoice.status === 'paid') return { ...base, outcome: 'already_paid', note: `${invoice_no} was already marked paid` };
  if (currency !== invoice.currency || amount_cents !== Number(invoice.total_cents)) {
    return { ...base, outcome: 'amount_mismatch', note: `paid ${amount_cents} ${currency}, invoice is ${invoice.total_cents} ${invoice.currency}`, expected_cents: Number(invoice.total_cents) };
  }
  return { ...base, outcome: 'applied', note: `${invoice_no} paid in full` };
}
