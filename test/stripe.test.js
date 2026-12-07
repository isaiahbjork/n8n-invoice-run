import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signPayload, verifyStripeEvent, parseSignatureHeader, decidePayment } from '../src/stripe.js';

const secret = 'whsec_test';
const now = 1790000000;
const body = JSON.stringify({ id: 'evt_1', type: 'invoice.paid', data: { object: { amount_paid: 528000, currency: 'usd', metadata: { invoice_no: 'MF-0001' }, status_transitions: { paid_at: now } } } });
const header = (payload = body, t = now, s = secret) => `t=${t},v1=${signPayload(payload, s, t)}`;

test('accepts a correctly signed event', () => {
  const r = verifyStripeEvent({ payload: body, header: header(), secret, now });
  assert.equal(r.ok, true);
  assert.equal(r.event.id, 'evt_1');
});

test('accepts any matching v1 when Stripe sends two during secret rotation', () => {
  const both = `t=${now},v1=${'0'.repeat(64)},v1=${signPayload(body, secret, now)}`;
  assert.equal(verifyStripeEvent({ payload: body, header: both, secret, now }).ok, true);
});

test('rejects a changed body, the wrong secret, an old timestamp and a missing header', () => {
  const tampered = body.replace('528000', '1');
  assert.equal(verifyStripeEvent({ payload: tampered, header: header(), secret, now }).reason, 'signature does not match');
  assert.equal(verifyStripeEvent({ payload: body, header: header(body, now, 'whsec_other'), secret, now }).reason, 'signature does not match');
  assert.match(verifyStripeEvent({ payload: body, header: header(body, now - 600), secret, now }).reason, /tolerance 300 s/);
  assert.equal(verifyStripeEvent({ payload: body, header: undefined, secret, now }).reason, 'missing or malformed Stripe-Signature header');
  assert.equal(verifyStripeEvent({ payload: body, header: header(), secret: '', now }).reason, 'no webhook secret configured');
  assert.equal(parseSignatureHeader('t=abc,v1='), null);
});

test('decides what a verified event does to the invoice', () => {
  const event = JSON.parse(body);
  const inv = { invoice_no: 'MF-0001', status: 'sent', currency: 'USD', total_cents: 528000 };
  assert.equal(decidePayment(event, inv, false).outcome, 'applied');
  assert.equal(decidePayment(event, inv, false).paid_on, new Date(now * 1000).toISOString().slice(0, 10));
  assert.equal(decidePayment(event, inv, true).outcome, 'duplicate');
  assert.equal(decidePayment(event, undefined, false).outcome, 'unknown_invoice');
  assert.equal(decidePayment(event, { ...inv, status: 'paid' }, false).outcome, 'already_paid');
  assert.equal(decidePayment(event, { ...inv, total_cents: 600000 }, false).outcome, 'amount_mismatch');
  assert.equal(decidePayment(event, { ...inv, currency: 'GBP' }, false).outcome, 'amount_mismatch');
  assert.equal(decidePayment({ ...event, type: 'invoice.payment_failed' }, inv, false).outcome, 'ignored');
});
