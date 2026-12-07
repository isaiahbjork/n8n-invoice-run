// HTML for the invoice PDF and for every email the workflows send. Plain
// template strings: the PDF service and the n8n Code nodes use the same file.

import { formatMoney, formatQty, formatPercent } from './money.js';
import { formatDate } from './dates.js';

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export const STAGE_LABEL = {
  deposit: 'Project deposit',
  progress: 'Stage payment',
  final: 'Final payment',
  retainer: 'Monthly retainer',
  adhoc: 'Project days',
  workshop: 'Workshop',
};

const INK = '#1d1f21';
const MUTED = '#6a6e73';
const RULE = '#e4e1da';
const ACCENT = '#24493b';

/**
 * The invoice document. `draft` prints a watermark and no number.
 * @param {any} inv   An invoice from planRun (plus invoice_no once numbered)
 * @param {import('./config.js').Firm} firm
 * @param {{ draft?: boolean, fontCss?: string }} [opts]
 */
export function invoiceHtml(inv, firm, opts = {}) {
  const m = (c) => formatMoney(c, inv.currency);
  const vatLabel = Object.fromEntries(inv.vat.map((v) => [v.code, v.label]));
  const number = opts.draft ? 'Draft' : esc(inv.invoice_no);
  const amountDue = inv.prepaid ? 0 : inv.total_cents;
  const lines = inv.lines
    .map(
      (l) => `<tr>
        <td class="desc">${esc(l.description)}</td>
        <td class="num">${formatQty(l.qty_milli)}</td>
        <td class="num">${m(l.rate_cents)}</td>
        <td class="num">${l.discount_bp ? formatPercent(l.discount_bp) : '&ndash;'}</td>
        <td class="num">${esc(vatLabel[l.vat_code] ?? l.vat_code)}</td>
        <td class="num strong">${m(l.net_cents)}</td>
      </tr>`,
    )
    .join('');
  const vatRows = inv.vat
    .map((v) => `<tr><td>VAT ${esc(v.label)} on ${m(v.net_cents)}</td><td class="num">${m(v.vat_cents)}</td></tr>`)
    .join('');
  const notes = inv.vat.map((v) => v.note).filter(Boolean);
  const bank = firm.bank[inv.currency] ?? [];
  return `<!doctype html><html><head><meta charset="utf-8"><title>${opts.draft ? 'Draft invoice' : `Invoice ${number}`}</title>
<style>
${opts.fontCss ?? ''}
@page { size: A4; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Inter, 'Helvetica Neue', Arial, sans-serif; color: ${INK}; font-size: 9.5pt; line-height: 1.45; font-feature-settings: 'tnum' 1, 'cv11' 1; }
.page { position: relative; width: 210mm; min-height: 297mm; padding: 20mm 18mm 16mm; page-break-after: always; overflow: hidden; }
.page:last-child { page-break-after: auto; }
.top { display: flex; justify-content: space-between; align-items: flex-start; }
.mark { font-family: Fraunces, Georgia, serif; font-size: 23pt; font-weight: 560; letter-spacing: -0.01em; color: ${ACCENT}; line-height: 1; }
.firm { margin-top: 7px; color: ${MUTED}; font-size: 8.5pt; }
.doc { text-align: right; }
.doc .kind { font-size: 8pt; letter-spacing: 0.14em; text-transform: uppercase; color: ${MUTED}; }
.doc .no { font-family: Fraunces, Georgia, serif; font-size: 20pt; font-weight: 500; margin-top: 4px; }
.meta { display: grid; grid-template-columns: 1.5fr 1fr 1fr 1.2fr; gap: 0 18px; margin-top: 15mm; padding-top: 5mm; border-top: 1px solid ${INK}; }
.label { font-size: 7.5pt; letter-spacing: 0.1em; text-transform: uppercase; color: ${MUTED}; margin-bottom: 3px; }
.due { font-size: 15pt; font-weight: 600; letter-spacing: -0.01em; }
.for { margin-top: 10mm; font-size: 10pt; }
.for span { color: ${MUTED}; }
table { width: 100%; border-collapse: collapse; }
.lines { margin-top: 4mm; }
.lines th { font-size: 7.5pt; letter-spacing: 0.1em; text-transform: uppercase; color: ${MUTED}; font-weight: 500; text-align: right; padding: 0 0 6px; border-bottom: 1px solid ${RULE}; }
.lines th:first-child { text-align: left; }
.lines td { padding: 9px 0; border-bottom: 1px solid ${RULE}; vertical-align: top; }
.num { text-align: right; white-space: nowrap; padding-left: 14px !important; }
.strong { font-weight: 600; }
.sums { width: 46%; margin: 6mm 0 0 auto; }
.sums td { padding: 4px 0; }
.sums .total td { border-top: 1px solid ${INK}; padding-top: 8px; font-size: 12pt; font-weight: 600; }
.paid { margin-top: 3mm; text-align: right; color: ${ACCENT}; font-weight: 600; }
.foot { position: absolute; left: 18mm; right: 18mm; bottom: 16mm; }
.notes { color: ${MUTED}; font-size: 8.5pt; margin-bottom: 6mm; }
.pay { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; padding-top: 5mm; border-top: 1px solid ${RULE}; font-size: 8.5pt; }
.legal { margin-top: 6mm; color: ${MUTED}; font-size: 7.5pt; }
.watermark { position: absolute; top: 118mm; left: 0; right: 0; text-align: center; transform: rotate(-24deg); font-family: Fraunces, Georgia, serif; font-size: 96pt; color: rgba(36, 73, 59, 0.07); letter-spacing: 0.08em; pointer-events: none; }
.draftnote { color: #9a5b12; font-size: 8.5pt; margin-top: 4px; }
</style></head><body><div class="page">
${opts.draft ? '<div class="watermark">DRAFT</div>' : ''}
<div class="top">
  <div><div class="mark">${esc(firm.name)}</div><div class="firm">${firm.address.map(esc).join(' &middot; ')}</div></div>
  <div class="doc"><div class="kind">Invoice</div><div class="no">${number}</div>${opts.draft ? '<div class="draftnote">Numbered when the run is approved</div>' : ''}</div>
</div>
<div class="meta">
  <div><div class="label">Billed to</div><strong>${esc(inv.client_name)}</strong><br>${esc(inv.contact)}<br>${inv.address.map(esc).join('<br>')}${inv.tax_id ? `<br>VAT ${esc(inv.tax_id)}` : ''}</div>
  <div><div class="label">Issued</div>${formatDate(inv.issue_date)}</div>
  <div><div class="label">${inv.prepaid ? 'Paid' : 'Due'}</div>${formatDate(inv.due_date)}</div>
  <div style="text-align:right"><div class="label">Amount due</div><div class="due">${m(amountDue)}</div></div>
</div>
<div class="for">${esc(STAGE_LABEL[inv.stage] ?? inv.stage)} <span>&middot; ${esc(inv.period_label)}</span></div>
<table class="lines"><thead><tr><th>Description</th><th>Qty</th><th>Rate</th><th>Discount</th><th>VAT</th><th>Amount</th></tr></thead><tbody>${lines}</tbody></table>
<table class="sums">
  <tr><td>Subtotal</td><td class="num">${m(inv.net_cents)}</td></tr>
  ${inv.discount_cents ? `<tr><td style="color:${MUTED}">Includes discounts of</td><td class="num" style="color:${MUTED}">${m(inv.discount_cents)}</td></tr>` : ''}
  ${vatRows}
  <tr class="total"><td>Total ${esc(inv.currency)}</td><td class="num">${m(inv.total_cents)}</td></tr>
</table>
${inv.prepaid ? `<div class="paid">Paid in full by card, ${m(inv.paid_cents)}. Thank you.</div>` : ''}
<div class="foot">
  ${notes.length ? `<div class="notes">${notes.map(esc).join('<br>')}</div>` : ''}
  ${inv.prepaid ? `<div class="pay"><div><div class="label">Payment</div>Received by card on ${formatDate(inv.due_date)}. Nothing further to pay.</div><div><div class="label">Questions</div>${esc(firm.fromEmail)}</div></div>` : `<div class="pay">
    <div><div class="label">Pay by bank transfer</div>${bank.map(esc).join('<br>')}<br>Reference ${opts.draft ? '(invoice number)' : number}</div>
    <div><div class="label">Pay online</div>${opts.draft ? '(link added when numbered)' : `${esc(firm.payUrl.replace(/^https?:\/\//, ''))}${number}`}<br><br><div class="label">Questions</div>${esc(firm.fromEmail)}</div>
  </div>`}
  <div class="legal">${esc(firm.legalName)} &middot; ${firm.address.map(esc).join(', ')} &middot; VAT ${esc(firm.vatNumber)}</div>
</div>
</div></body></html>`;
}

/** Several drafts in one document, for the approver's preview link. */
export function draftPackHtml(invoices, firm, fontCss) {
  const pages = invoices.map((inv) => {
    const html = invoiceHtml(inv, firm, { draft: true });
    return html.slice(html.indexOf('<div class="page">'), html.lastIndexOf('</body>'));
  });
  const head = invoiceHtml(invoices[0], firm, { draft: true, fontCss });
  return head.slice(0, head.indexOf('<body>') + 6) + pages.join('') + '</body></html>';
}

// ---------------------------------------------------------------- emails

const wrap = (inner) =>
  `<div style="font-family:-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;font-size:14px;line-height:1.55;color:${INK};max-width:560px">${inner}<p style="margin-top:28px;color:${MUTED};font-size:12px">Marlow Finch &middot; accounts</p></div>`;

const cell = 'padding:6px 10px 6px 0;border-bottom:1px solid #eee;text-align:left;vertical-align:top';
const cellR = 'padding:6px 0 6px 10px;border-bottom:1px solid #eee;text-align:right;white-space:nowrap;vertical-align:top';

/** @param {any} inv @param {import('./config.js').Firm} firm */
export function invoiceEmail(inv, firm) {
  const total = formatMoney(inv.total_cents, inv.currency);
  const first = String(inv.contact || '').split(' ')[0] || 'there';
  if (inv.prepaid) {
    return {
      subject: `Receipt ${inv.invoice_no} from ${firm.name}: ${total}, paid`,
      html: wrap(`<p>Hi ${esc(first)},</p><p>Your card payment of <strong>${total}</strong> for ${esc(STAGE_LABEL[inv.stage].toLowerCase())}, ${esc(inv.period_label)}, came through. The paid invoice, ${esc(inv.invoice_no)}, is attached for your records.</p><p>Thank you.</p>`),
    };
  }
  return {
    subject: `Invoice ${inv.invoice_no} from ${firm.name}: ${total} due ${formatDate(inv.due_date)}`,
    html: wrap(
      `<p>Hi ${esc(first)},</p><p>Attached is invoice <strong>${esc(inv.invoice_no)}</strong> for ${esc(STAGE_LABEL[inv.stage].toLowerCase())}, ${esc(inv.period_label)}: <strong>${total}</strong>, due ${formatDate(inv.due_date)}.</p><p>You can pay by bank transfer (details on the invoice, reference ${esc(inv.invoice_no)}) or online at <a href="${esc(firm.payUrl + inv.invoice_no)}" style="color:${ACCENT}">${esc(firm.payUrl.replace(/^https?:\/\//, '') + inv.invoice_no)}</a>.</p><p>Thank you for working with us.</p>`,
    ),
  };
}

const REMINDER_COPY = [
  { subject: 'Reminder', lead: (no, total, due) => `A quick reminder that invoice <strong>${no}</strong> for <strong>${total}</strong> was due on ${due}. If it is already on its way, thank you, and please ignore this.` },
  { subject: 'Second reminder', lead: (no, total, due) => `Invoice <strong>${no}</strong> for <strong>${total}</strong>, due on ${due}, is still open on our side. Could you let us know when we can expect it?` },
  { subject: 'Final reminder', lead: (no, total, due) => `Invoice <strong>${no}</strong> for <strong>${total}</strong> is now a month past its due date of ${due}. Please reply if anything on it needs sorting out; otherwise we would be grateful for payment this week.` },
];

/** @param {any} r  A reminder from remindersDue @param {import('./config.js').Firm} firm */
export function reminderEmail(r, firm) {
  const copy = REMINDER_COPY[Math.min(r.stage_number, REMINDER_COPY.length) - 1];
  const total = formatMoney(Number(r.total_cents), r.currency);
  const first = String(r.contact || '').split(' ')[0] || 'there';
  return {
    subject: `${copy.subject}: invoice ${r.invoice_no}, ${total}, due ${formatDate(r.due_date)}`,
    html: wrap(
      `<p>Hi ${esc(first)},</p><p>${copy.lead(esc(r.invoice_no), total, formatDate(r.due_date))}</p><p>Pay online at <a href="${esc(firm.payUrl + r.invoice_no)}" style="color:${ACCENT}">${esc(firm.payUrl.replace(/^https?:\/\//, '') + r.invoice_no)}</a>, or by bank transfer with the reference ${esc(r.invoice_no)}.</p>`,
    ),
  };
}

/** @param {ReturnType<import('./reminders.js').overdueDigest>} d */
export function digestEmail(d) {
  const totals = Object.entries(d.byCurrency)
    .map(([c, v]) => formatMoney(v, c))
    .join(' &middot; ');
  const rows = d.rows
    .map(
      (r) =>
        `<tr><td style="${cell}">${esc(r.invoice_no)}</td><td style="${cell}">${esc(r.client_name)}</td><td style="${cellR}">${formatMoney(r.total_cents, r.currency)}</td><td style="${cellR}">${r.days_overdue} d</td></tr>`,
    )
    .join('');
  return {
    subject: `Overdue invoices, week of ${formatDate(d.as_of)}: ${d.rows.length} open`,
    html: wrap(
      d.rows.length
        ? `<p><strong>${d.rows.length} invoices are past due</strong> as of ${formatDate(d.as_of)}: ${totals}.</p><table style="border-collapse:collapse;width:100%;font-size:13px"><tr><th style="${cell}">Invoice</th><th style="${cell}">Client</th><th style="${cellR}">Amount</th><th style="${cellR}">Overdue</th></tr>${rows}</table><p style="color:${MUTED};font-size:12px">Reminders go out automatically at 7, 14 and 30 days. Nothing here needs action unless you want to call someone.</p>`
        : `<p>Nothing is overdue as of ${formatDate(d.as_of)}.</p>`,
    ),
  };
}

/** @param {any} p  A payment decision from decidePayment */
export function paymentAlertEmail(p) {
  const what = { amount_mismatch: 'A payment did not match its invoice', unknown_invoice: 'A payment came in for an invoice we do not have' }[p.outcome] ?? 'A payment needs a look';
  return {
    subject: `${what}: ${p.invoice_no || p.event_id}`,
    html: wrap(
      `<p><strong>${what}.</strong> Nothing was marked paid.</p><table style="border-collapse:collapse;font-size:13px"><tr><td style="${cell}">Stripe event</td><td style="${cell}">${esc(p.event_id)}</td></tr><tr><td style="${cell}">Invoice</td><td style="${cell}">${esc(p.invoice_no || '(none in metadata)')}</td></tr><tr><td style="${cell}">Paid</td><td style="${cell}">${formatMoney(p.amount_cents, p.currency || 'GBP')}</td></tr>${p.expected_cents !== undefined ? `<tr><td style="${cell}">Invoice total</td><td style="${cell}">${formatMoney(p.expected_cents, p.currency)}</td></tr>` : ''}</table>`,
    ),
  };
}

/**
 * Body of the approval email. n8n wraps it in its own card with the Approve
 * and Decline buttons, so this is one line of inline-styled HTML.
 * @param {ReturnType<import('./plan.js').planRun>} plan
 * @param {string} draftsUrl
 */
export function approvalHtml(plan, draftsUrl) {
  const { run, invoices, held, skipped, totals } = plan;
  const resend = plan.resend ?? [];
  const lock = run.lock;
  const s = 'text-align:left;font-size:13px;color:#2b2d30;line-height:1.5';
  const td = 'padding:4px 8px 4px 0;border-bottom:1px solid #eceef2;text-align:left;vertical-align:top';
  const tdR = 'padding:4px 0;border-bottom:1px solid #eceef2;text-align:right;white-space:nowrap;vertical-align:top';
  const cur = Object.entries(totals.byCurrency)
    .map(([c, t]) => `<tr><td style="${td}">${t.count} in ${c}</td><td style="${tdR}">${formatMoney(t.total_cents, c)}</td></tr>`)
    .join('');
  const rates = Object.entries(lock.rates)
    .map(([c, r]) => `${r} ${c}`)
    .join(', ');
  const heldRows = held
    .map((h) => `<tr><td style="${td}"><strong>${esc(h.client_name)}</strong> &middot; ${esc(STAGE_LABEL[h.stage] ?? h.stage)}<br><span style="color:#8a4b0f">${h.reasons.map((r) => `row ${r.row}: ${esc(r.reason)}`).join('<br>')}</span></td></tr>`)
    .join('');
  return [
    `<div style="${s}">`,
    `<div style="font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#7e8186">Billing run &middot; ${esc(run.period_label)}</div>`,
    `<div style="font-size:18px;font-weight:600;margin:4px 0 10px">${invoices.length} new invoice${invoices.length === 1 ? '' : 's'} ready${held.length ? `, ${held.length} held` : ''}</div>`,
    `<table style="border-collapse:collapse;width:100%">${cur}<tr><td style="${td}"><strong>Total in ${totals.base}</strong></td><td style="${tdR}"><strong>${formatMoney(totals.base_cents, totals.base)}</strong></td></tr></table>`,
    `<p style="color:#7e8186;font-size:12px;margin:6px 0 12px">Rates locked for this run: 1 ${lock.base} = ${rates} (ECB, ${formatDate(lock.rate_date)}).</p>`,
    resend.length ? `<p style="margin:10px 0 0">Plus ${resend.length} approved on an earlier run that did not go out; they keep their numbers: ${resend.map((r) => esc(r.invoice_no)).join(', ')}.</p>` : '',
    held.length ? `<div style="font-weight:600;margin-top:10px">Held, not invoiced</div><table style="border-collapse:collapse;width:100%">${heldRows}</table>` : '',
    skipped.length ? `<p style="color:#7e8186;font-size:12px">${skipped.length} already invoiced on an earlier run, skipped.</p>` : '',
    `<p style="margin:12px 0 0"><a href="${esc(draftsUrl)}" style="color:#24493b;font-weight:600">Open all ${invoices.length + resend.length} drafts (PDF)</a></p>`,
    `<p style="color:#7e8186;font-size:12px;margin:6px 0 0">Approving numbers these invoices and emails them to clients. Declining sends nothing and uses no numbers.</p>`,
    `</div>`,
  ].join('');
}
