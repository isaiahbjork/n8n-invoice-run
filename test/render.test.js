import { test } from 'node:test';
import assert from 'node:assert/strict';
import { invoiceHtml, approvalHtml, reminderEmail, invoiceEmail } from '../src/render.js';
import { CONFIG } from '../src/config.js';

const inv = {
  invoice_no: 'MF-0042', client_name: 'Halden <Optics>', contact: 'Priya Raman', address: ['1 Mill Lane'], tax_id: '', currency: 'GBP', period_label: 'October 2026', stage: 'retainer',
  issue_date: '2026-11-02', due_date: '2026-12-02', prepaid: false, paid_cents: 0, net_cents: 450000, discount_cents: 0, vat_cents: 90000, total_cents: 540000,
  lines: [{ row: 2, description: 'Design retainer & hours', qty_milli: 1000, rate_cents: 450000, discount_bp: 0, vat_code: 'GB-STD', net_cents: 450000 }],
  vat: [{ code: 'GB-STD', label: '20%', note: '', rate_bp: 2000, net_cents: 450000, vat_cents: 90000 }],
};

test('the invoice shows the number, the amount due and escapes what clients typed', () => {
  const html = invoiceHtml(inv, CONFIG.firm);
  assert.match(html, /MF-0042/);
  assert.match(html, /£5,400\.00/);
  assert.match(html, /Halden &lt;Optics&gt;/);
  assert.match(html, /Design retainer &amp; hours/);
  assert.doesNotMatch(html, /DRAFT/);
});

test('a draft has a watermark and no number', () => {
  const html = invoiceHtml(inv, CONFIG.firm, { draft: true });
  assert.match(html, /DRAFT/);
  assert.doesNotMatch(html, /MF-0042/);
});

test('emails say the number, amount and due date', () => {
  assert.equal(invoiceEmail(inv, CONFIG.firm).subject, 'Invoice MF-0042 from Marlow Finch: £5,400.00 due 2 Dec 2026');
  assert.equal(reminderEmail({ ...inv, stage: 30, stage_number: 3 }, CONFIG.firm).subject, 'Final reminder: invoice MF-0042, £5,400.00, due 2 Dec 2026');
});

test('the approval body is one line, so n8n does not break it apart', () => {
  const plan = {
    run: { period_label: 'October 2026', lock: { base: 'GBP', rate_date: '2026-11-02', rates: { USD: '1.2500' } } },
    invoices: [inv],
    held: [{ client_name: 'Tidewell Energy', stage: 'retainer', reasons: [{ row: 46, reason: 'VAT code GB-20 is not in the VAT table' }] }],
    skipped: [],
    totals: { byCurrency: { GBP: { count: 1, total_cents: 540000 } }, base_cents: 540000, base: 'GBP' },
  };
  const html = approvalHtml(plan, 'http://localhost:46790/drafts/r.pdf');
  assert.doesNotMatch(html, /\n/);
  assert.match(html, /1 new invoice ready, 1 held/);
  assert.match(html, /row 46: VAT code GB-20 is not in the VAT table/);
});
