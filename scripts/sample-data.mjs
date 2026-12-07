// Writes the sample data: a London design studio's clients, three months of
// billing-sheet rows (August to October 2026), the VAT table, and the quarter's
// timeline (payments, sheet edits, a due-date change). Seeded, so the output
// is the same every time.
//
//   node scripts/sample-data.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toCents } from '../src/money.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = (f) => path.join(root, 'data', f);

let seed = 20261004;
const rand = () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = (a) => a[Math.floor(rand() * a.length)];
const between = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));

// --------------------------------------------------------------- clients
// [name, contact, country, kind]
const CLIENTS = [
  ['Halden Optics Ltd', 'Priya Raman', 'GB', 'retainer'],
  ['Brightwell Analytics', 'Tom Ashby', 'GB', 'project'],
  ['Cask and Lantern Brewing', 'Ellie Marsh', 'GB', 'adhoc'],
  ['Northgate Housing Trust', 'Dev Kapoor', 'GB', 'retainer'],
  ['Pellow Furniture', 'Hannah Pellow', 'GB', 'project'],
  ['Ashcombe Dental Group', 'Marcus Lee', 'GB', 'retainer'],
  ['Ferro Cycles', 'Jo Ferreira', 'GB', 'adhoc'],
  ['Larchmont Legal LLP', 'Sarah Quist', 'GB', 'project'],
  ['Quayside Lettings', 'Owen Pryce', 'GB', 'retainer'],
  ['Rowan Health Clinics', 'Amara Nwosu', 'GB', 'project'],
  ['Saltmarsh Foods', 'Gemma Hale', 'GB', 'adhoc'],
  ['Tidewell Energy', 'Rob Kerr', 'GB', 'retainer'],
  ['Wexcombe Schools Trust', 'Fiona Bell', 'GB', 'project'],
  ['Ollerton Logistics', 'Sam Ollerton', 'GB', 'adhoc'],
  ['Kestle Audio', 'Luca Kestle', 'GB', 'retainer'],
  ['Greyfield Partners', 'Nadia Greer', 'GB', 'project'],
  ['Arbor Peak Software', 'Jenna Ortiz', 'US', 'retainer'],
  ['Bluefin Freight', 'Carlos Mendes', 'US', 'project'],
  ['Canyon Row Coffee', 'Maya Patel', 'US', 'adhoc'],
  ['Delmar Health Systems', 'Brian Cho', 'US', 'project'],
  ['Elmstead Robotics', 'Kara Lindqvist', 'US', 'retainer'],
  ['Foxglove Apparel', 'Dana Whitfield', 'US', 'project'],
  ['Granite Lane Capital', 'Victor Hale', 'US', 'retainer'],
  ['Harbor and Vine Hotels', 'Grace Kim', 'US', 'adhoc'],
  ['Teller Ridge Labs', 'Omar Haddad', 'US', 'project'],
  ['Juniper Bay Realty', 'Leah Brooks', 'US', 'retainer'],
  ['Quill and Ladder Learning', 'Ben Adler', 'US', 'adhoc'],
  ['Sunmesa Solar', 'Rosa Ibarra', 'US', 'project'],
  ['Atelier Brunel', 'Camille Brunel', 'FR', 'retainer'],
  ['Bergmann Messtechnik GmbH', 'Jonas Bergmann', 'DE', 'project'],
  ['Casa Lumen SL', 'Lucia Ortega', 'ES', 'adhoc'],
  ['De Vries Mobiliteit BV', 'Sanne de Vries', 'NL', 'project'],
  ['Elbkontor GmbH', 'Felix Wagner', 'DE', 'retainer'],
  ['Grafton Hall Ltd', 'Aoife Byrne', 'IE', 'project'],
  ['Hoffmann und Sohn KG', 'Klara Hoffmann', 'DE', 'adhoc'],
  ['Isola Verde Srl', 'Marco Rinaldi', 'IT', 'project'],
  ['Kaskade Studio BV', 'Pieter Bos', 'NL', 'retainer'],
  ['Lumiere Optique SAS', 'Julien Faure', 'FR', 'project'],
  ['Mirabel Vinhos Lda', 'Ines Carvalho', 'PT', 'adhoc'],
  ['Nordlicht Medien GmbH', 'Lena Schulz', 'DE', 'project'],
];
const PLACE = {
  GB: [['London EC2A 4NE'], ['Bristol BS1 6QH'], ['Manchester M4 1HN'], ['Leeds LS1 4DT'], ['Brighton BN1 1GE'], ['Edinburgh EH1 1QS']],
  US: [['Austin, TX 78701'], ['Portland, OR 97209'], ['Denver, CO 80202'], ['Brooklyn, NY 11201'], ['Chicago, IL 60607'], ['Oakland, CA 94607']],
  FR: [['75011 Paris']], DE: [['10997 Berlin'], ['20457 Hamburg']], ES: [['08003 Barcelona']], NL: [['1015 Amsterdam']], IE: [['Dublin D02 X285']], IT: [['20121 Milano']], PT: [['4050 Porto']],
};
const COUNTRY = { GB: 'United Kingdom', US: 'United States', FR: 'France', DE: 'Germany', ES: 'Spain', NL: 'Netherlands', IE: 'Ireland', IT: 'Italy', PT: 'Portugal' };
const STREETS = ['Mill Lane', 'Harbour Row', 'Station Road', 'Canal Street', 'Market Place', 'Orchard Way', 'Bridge Street', 'Kings Yard'];

const clients = CLIENTS.map(([name, contact, cc, kind], i) => {
  const id = `C-${String(i + 1).padStart(3, '0')}`;
  const currency = cc === 'GB' ? 'GBP' : cc === 'US' ? 'USD' : 'EUR';
  const slug = name.toLowerCase().replace(/ (ltd|llp|gmbh|bv|sas|srl|sl|lda|kg)$/, '').replace(/[^a-z]+/g, '');
  const vatDigits = String(100000000 + Math.floor(rand() * 899999999));
  return {
    client_id: id,
    name,
    contact,
    email: `${contact.split(' ')[0].toLowerCase()}@${slug}.test`,
    currency,
    terms_days: String(cc === 'US' ? 30 : pick([14, 30, 30])),
    address: [`${between(2, 88)} ${pick(STREETS)}`, ...pick(PLACE[cc]), COUNTRY[cc]].join('|'),
    tax_id: ['GB', 'US'].includes(cc) ? '' : `${cc === 'GB' ? 'GB' : cc}${vatDigits}`,
    kind,
    country: cc,
  };
});

// --------------------------------------------------------------- rates
const DAY = { GBP: '850.00', USD: '1100.00', EUR: '980.00' };
const HOUR = { GBP: '95.00', USD: '125.00', EUR: '110.00' };
const SESSION = { GBP: '450.00', USD: '575.00', EUR: '520.00' };
const vatFor = (c) => (c.country === 'GB' ? 'GB-STD' : c.country === 'US' ? 'OS' : 'RC');

const rows = [];
let rowNo = 2; // row 1 is the header, as in a spreadsheet
function add(c, period, stage, description, qty, rate, extra = {}) {
  const r = {
    row: rowNo++,
    period,
    client_id: c.client_id,
    stage,
    description,
    qty: String(qty),
    rate,
    vat_code: extra.vat_code ?? vatFor(c),
    discount_pct: extra.discount_pct ?? '',
    line_total: '',
    paid: extra.paid ?? '',
  };
  r.line_total = sheetTotal(r);
  rows.push(r);
  return r;
}
// The sheet's own line total, worked the way a spreadsheet does it:
// =ROUND(qty * rate * (1 - discount / 100), 2), floating point with decimal
// rounding. Independent of src/totals.js, which the run checks it against.
function sheetTotal(r) {
  if (!r.rate) return '';
  const x = Number(r.qty) * Number(r.rate) * (1 - Number(r.discount_pct || 0) / 100);
  return (Math.round(Number((x * 100).toFixed(6))) / 100).toFixed(2);
}

const PERIODS = ['2026-08', '2026-09', '2026-10'];
const MONTH = { '2026-08': 'August', '2026-09': 'September', '2026-10': 'October' };
const PROJECTS = ['Brand identity', 'Website redesign', 'Product design', 'Service design', 'Packaging system', 'Design system'];

for (const c of clients) {
  const fee = { GBP: pick(['3200.00', '4500.00', '5800.00']), USD: pick(['4200.00', '6000.00', '7500.00']), EUR: pick(['3800.00', '5200.00']) }[c.currency];
  const discount = rand() < 0.25 ? pick(['5', '10']) : '';
  if (c.kind === 'retainer') {
    for (const p of PERIODS) {
      add(c, p, 'retainer', `Design retainer, ${MONTH[p]} 2026`, 1, fee, { discount_pct: discount });
      if (rand() < 0.5) add(c, p, 'retainer', 'Additional design hours', pick([3.5, 6, 7.5, 9.25, 12]), HOUR[c.currency]);
    }
  } else if (c.kind === 'project') {
    const project = pick(PROJECTS);
    const fixed = { GBP: pick([18500, 24000, 32750]), USD: pick([26000, 38500, 45200]), EUR: pick([21000, 29400]) }[c.currency];
    const late = rand() < 0.15; // starts a month later
    const stages = late ? [['deposit', 40, 1], ['progress', 35, 2]] : [['deposit', 40, 0], ['progress', 35, 1], ['final', 25, 2]];
    for (const [stage, pct, m] of stages) {
      const label = { deposit: `${project}: deposit (${pct}%)`, progress: `${project}: design development (${pct}%)`, final: `${project}: final delivery (${pct}%)` }[stage];
      add(c, PERIODS[m], stage, label, 1, ((fixed * pct) / 100).toFixed(2), { discount_pct: discount });
      if (stage === 'final' && c.country === 'GB' && rand() < 0.6) {
        add(c, PERIODS[m], stage, 'Printed brand guidelines, 25 copies', 25, '18.40', { vat_code: 'GB-ZERO' });
      }
    }
  } else {
    for (const p of PERIODS) {
      if (rand() < 0.35) continue;
      add(c, p, 'adhoc', 'Product design days', pick([1.5, 2, 2.5, 4, 6.5]), DAY[c.currency], { discount_pct: discount });
      if (rand() < 0.5) add(c, p, 'adhoc', 'User research sessions', pick([3, 4, 6]), SESSION[c.currency]);
    }
  }
}

// Prepaid workshops in October, paid by card at booking.
const byName = (n) => clients.find((c) => c.name === n);
for (const name of ['Kestle Audio', 'Ferro Cycles', 'Saltmarsh Foods']) {
  const c = byName(name);
  const a = add(c, '2026-10', 'workshop', 'Design sprint workshop, 1 day', 1, '1200.00');
  const b = add(c, '2026-10', 'workshop', 'Workshop materials, per seat', 12, '20.00');
  // 1,440.00 + 20% VAT = 1,728.00
  a.paid = '1728.00';
  b.paid = '';
}

// ------------------------------------------------- planted errors (October)
const planted = [];
const oct = (name, stage) => rows.find((r) => r.period === '2026-10' && r.client_id === byName(name).client_id && r.stage === stage);
{
  // 1. a missing rate
  const c = byName('Ollerton Logistics');
  const r = add(c, '2026-10', 'adhoc', 'Remote usability sessions', 4, '');
  planted.push({ row: r.row, client: c.name, error: 'missing rate', fixed_on: '2026-11-03', fix: { rate: SESSION.GBP, line_total: '1800.00' } });
}
{
  // 2. an unknown VAT code
  const r = oct('Tidewell Energy', 'retainer');
  r.vat_code = 'GB-20';
  planted.push({ row: r.row, client: 'Tidewell Energy', error: 'unknown VAT code' });
}
{
  // 3. a card payment that does not match the invoice
  const r = oct('Saltmarsh Foods', 'workshop');
  r.paid = '1680.00';
  planted.push({ row: r.row, client: 'Saltmarsh Foods', error: 'paid amount does not match' });
}
{
  // 4. a duplicated row
  const c = byName('Canyon Row Coffee');
  const first = rows.find((r) => r.period === '2026-10' && r.client_id === c.client_id) ?? add(c, '2026-10', 'adhoc', 'Product design days', 2.5, DAY.USD);
  const dup = { ...first, row: rowNo++ };
  rows.push(dup);
  planted.push({ row: dup.row, client: c.name, error: 'duplicated row' });
}
{
  // 5. a line total typed over (discount left out)
  const c = byName('Granite Lane Capital');
  const r = oct('Granite Lane Capital', 'retainer');
  r.discount_pct = '10';
  r.line_total = (toCents(r.rate) / 100).toFixed(2);
  planted.push({ row: r.row, client: c.name, error: 'line total does not match the sheet' });
}

// Lines where floating-point maths would lose a cent (x.xx5 exactly, stored as x.xx4999...).
// They sit on August and September invoices that exist anyway.
for (const [name, period, stage, description, qty, rate, discount] of [
  ['Halden Optics Ltd', '2026-08', 'retainer', 'Accessibility audit, hours', 6.5, '95.05', ''], // 617.825 -> 617.83
  ['Atelier Brunel', '2026-09', 'retainer', 'Copywriting, hours', 3.5, '64.35', ''], // 225.225 -> 225.23
  ['Elbkontor GmbH', '2026-08', 'retainer', 'Copywriting, hours', 6, '64.35', '5'], // 366.795 -> 366.80
  ['Arbor Peak Software', '2026-09', 'retainer', 'Remote workshop facilitation, hours', 1.5, '110.35', ''], // 165.525 -> 165.53
]) {
  const c = clients.find((x) => x.name === name);
  if (!rows.some((r) => r.client_id === c.client_id && r.period === period && r.stage === stage)) throw new Error(`no ${stage} invoice for ${name} in ${period}`);
  add(c, period, stage, description, qty, rate, { discount_pct: discount });
}

// The September timesheet that arrives a day late (added after the first run is declined).
const lateClient = byName('Harbor and Vine Hotels');
const lateRow = { row: rowNo++, period: '2026-09', client_id: lateClient.client_id, stage: 'adhoc', description: 'Product design days', qty: '3', rate: DAY.USD, vat_code: 'OS', discount_pct: '', line_total: '', paid: '' };
lateRow.line_total = sheetTotal(lateRow);
// Make sure the late client has nothing else billed in September, so the row creates its own invoice.
for (let i = rows.length - 1; i >= 0; i--) if (rows[i].period === '2026-09' && rows[i].client_id === lateClient.client_id) rows.splice(i, 1);

// A row added in November to an October invoice that has already gone out.
const halden = byName('Halden Optics Ltd');
const addedRow = { row: rowNo++, period: '2026-10', client_id: halden.client_id, stage: 'retainer', description: 'Additional design hours (late timesheet)', qty: '4', rate: HOUR.GBP, vat_code: 'GB-STD', discount_pct: '', line_total: '', paid: '' };
addedRow.line_total = sheetTotal(addedRow);

// --------------------------------------------------------------- timeline
// Billing runs. The September run is declined (a timesheet is missing), the
// timesheet is added, and the run is repeated the next morning. October is
// re-run three times: once after fixing the missing rate, then twice more.
// On 3 Nov the PDF service is stopped after the approval email goes out, so that
// run fails after numbering MF-0110; the next run sends MF-0110 with the same number.
const runs = [
  { on: '2026-09-01', period: '2026-08', decision: 'approve' },
  { on: '2026-10-01', period: '2026-09', decision: 'decline', also: 'start a second run while this one waits (expect 409)' },
  { on: '2026-10-02', period: '2026-09', decision: 'approve', before: [{ action: 'insert', row: lateRow, note: 'late timesheet added' }] },
  { on: '2026-11-02', period: '2026-10', decision: 'approve' },
  { on: '2026-11-03', period: '2026-10', decision: 'approve', pdf_outage: true, before: [{ action: 'update', row: planted[0].row, set: planted[0].fix, note: 'missing rate filled in' }] },
  { on: '2026-11-04', period: '2026-10', decision: 'approve' },
  { on: '2026-11-05', period: '2026-10', decision: 'approve', before: [{ action: 'insert', row: addedRow, note: 'a late row for an October invoice already sent' }] },
];

// When each client pays, relative to the due date (days). Drawn once per
// invoice key; the player turns these into Stripe-shaped invoice.paid events.
const keyOf = (r) => `${r.client_id}|${r.period}|${r.stage}`;
const prepaidKeys = new Set(rows.filter((r) => r.paid).map(keyOf));
const payKeys = new Set(rows.concat([lateRow]).map(keyOf).filter((k) => !prepaidKeys.has(k)));
const payments = [];
for (const key of [...payKeys].sort()) {
  const x = rand();
  const offset = x < 0.55 ? -between(0, 10) : x < 0.8 ? between(1, 6) : x < 0.9 ? between(8, 13) : x < 0.95 ? between(15, 29) : between(31, 45);
  payments.push({ key, days_after_due: offset });
}
const special = {
  duplicate_deliveries: 2, // two events are delivered twice (Stripe retries)
  bad_signature: 1, // one delivery signed with an old secret
  amount_mismatch: { client: 'Pellow Furniture', note: 'Stripe invoice created by hand without VAT; corrected invoice paid two days later' },
  unknown_invoice: { invoice_no: 'INV-2291', on: '2026-10-20', amount_cents: 64000, currency: 'gbp' },
  due_date_move: { client: 'Quayside Lettings', period: '2026-08', on: '2026-09-24', new_due_date: '2026-10-09' },
};
// Quayside Lettings pays its August retainer late, after the extension's first reminder.
const quay = byName('Quayside Lettings');
const qp = payments.find((p) => p.key === `${quay.client_id}|2026-08|retainer`);
if (qp) qp.days_after_due = 40; // 40 days after the ORIGINAL due date (the extended date + 16)
quay.terms_days = '14';

const vat = [
  { code: 'GB-STD', rate_bp: 2000, label: '20%', note: '' },
  { code: 'GB-ZERO', rate_bp: 0, label: '0%', note: 'Printed matter is zero-rated for UK VAT.' },
  { code: 'RC', rate_bp: 0, label: '0% RC', note: 'Reverse charge: services supplied to a business customer in the EU, outside the scope of UK VAT. The customer accounts for VAT in their own country.' },
  { code: 'OS', rate_bp: 0, label: '0% OS', note: 'Outside the scope of UK VAT (services supplied to a business customer outside the UK).' },
];

// --------------------------------------------------------------- write
const csv = (items, cols) => [cols.join(','), ...items.map((it) => cols.map((c) => { const v = String(it[c] ?? ''); return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(','))].join('\n') + '\n';
fs.mkdirSync(path.join(root, 'data'), { recursive: true });
fs.writeFileSync(out('clients.csv'), csv(clients, ['client_id', 'name', 'contact', 'email', 'currency', 'terms_days', 'address', 'tax_id']));
fs.writeFileSync(out('billing-sheet.csv'), csv(rows.sort((a, b) => a.row - b.row), ['row', 'period', 'client_id', 'stage', 'description', 'qty', 'rate', 'vat_code', 'discount_pct', 'line_total', 'paid']));
fs.writeFileSync(out('vat-codes.csv'), csv(vat, ['code', 'rate_bp', 'label', 'note']));
fs.writeFileSync(out('quarter.json'), JSON.stringify({ calendar: { from: '2026-09-01', to: '2026-12-04' }, runs, planted, payments, special }, null, 2) + '\n');
console.log(`${clients.length} clients, ${rows.length} sheet rows (+1 late), ${payments.length} invoices to be paid, ${planted.length} planted errors`);
