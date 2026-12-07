// The seven Data Tables the workflows use. Amounts are whole cents (number);
// dates are "YYYY-MM-DD" strings, so no timezone ever shifts a due date.
const s = 'string';
const n = 'number';

export const TABLES = {
  // inputs, kept by people
  clients: { client_id: s, name: s, contact: s, email: s, currency: s, terms_days: n, address: s, tax_id: s },
  vat_codes: { code: s, rate_bp: n, label: s, note: s },
  billing_sheet: { row: n, period: s, client_id: s, stage: s, description: s, qty: s, rate: s, vat_code: s, discount_pct: s, line_total: s, paid: s },
  // written by the workflows
  runs: { run_id: s, period: s, as_of: s, status: s, new_count: n, resend_count: n, held_count: n, skipped_count: n, base_total_cents: n, rate_date: s, rates: s, held_json: s, first_no: s, last_no: s, decided_at: s, execution_id: s },
  invoices: {
    number: n, invoice_no: s, key: s, run_id: s, client_id: s, client_name: s, contact: s, email: s, currency: s, period: s, stage: s,
    issue_date: s, due_date: s, net_cents: n, vat_cents: n, total_cents: n, base_cents: n, rate_date: s, status: s, paid_cents: n, paid_on: s, sent_at: s, doc: s,
  },
  payments: { event_id: s, type: s, invoice_no: s, amount_cents: n, currency: s, paid_on: s, outcome: s, note: s, received_at: s },
  reminders: { invoice_no: s, stage: n, due_date: s, sent_on: s, key: s },
};

/** Casts CSV strings to the table's column types. */
export function typed(tableName, row) {
  const cols = TABLES[tableName];
  return Object.fromEntries(Object.entries(cols).map(([k, t]) => [k, t === 'number' ? Number(row[k]) : String(row[k] ?? '')]));
}
