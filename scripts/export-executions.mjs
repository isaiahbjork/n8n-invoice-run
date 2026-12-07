// Writes executions/executions.json: every execution of the four workflows from
// the last quarter run, oldest first, with the path through the nodes and each
// node's time in ms, plus a one-line outcome. Read from n8n's own records.
//
//   node scripts/export-executions.mjs
import fs from 'node:fs';
import path from 'node:path';
import { root } from './lib/env.mjs';
import { login, executions, execution } from './lib/n8n.mjs';

const ids = JSON.parse(fs.readFileSync(path.join(root, 'out', 'workflow-ids.json'), 'utf8'));
const NAMES = { run: 'Invoice run', payments: 'Stripe payments', reminders: 'Reminders', error: 'Error alerts' };
await login();

const first = (rd, node) => rd[node]?.at(-1)?.data?.main?.flat().filter(Boolean)[0]?.json;
const all = (rd, node) => rd[node]?.at(-1)?.data?.main?.flat().filter(Boolean).map((i) => i.json) ?? [];

function outcome(kind, rd) {
  if (kind === 'run') {
    const s = first(rd, 'Run settings');
    const plan = first(rd, 'Check and price');
    const approved = first(rd, 'Ask finance to approve')?.data?.approved;
    const summary = first(rd, 'Run summary');
    return {
      period: s?.period,
      as_of: s?.as_of,
      new_invoices: plan?.invoices.length,
      held: plan?.held.map((h) => `${h.client_name}: ${h.reasons.map((r) => `row ${r.row}: ${r.reason}`).join('; ')}`),
      already_invoiced: plan?.skipped.length,
      rates: plan ? `1 GBP = ${Object.entries(plan.run.lock.rates).map(([c, r]) => `${r} ${c}`).join(', ')} (ECB ${plan.run.lock.rate_date})` : undefined,
      decision: approved === undefined ? (rd['Ask finance to approve'] ? 'waiting' : 'not asked') : approved ? 'approved' : 'declined',
      numbered: summary ? `${summary.first_no}..${summary.last_no}` : undefined,
    };
  }
  if (kind === 'payments') {
    const v = first(rd, 'Verify Stripe signature');
    const d = first(rd, 'Decide');
    return v?.ok ? { event_id: d?.event_id, invoice_no: d?.invoice_no, outcome: d?.outcome, note: d?.note } : { rejected: v?.reason };
  }
  if (kind === 'reminders') {
    const planned = all(rd, 'What is due today');
    return { as_of: first(rd, 'Clock')?.as_of, reminders: planned.filter((p) => p.kind === 'reminder').map((p) => p.subject), digest: planned.some((p) => p.kind === 'digest') };
  }
  return { failed_at: first(rd, 'On any failure')?.execution?.lastNodeExecuted };
}

const out = [];
for (const [kind, id] of Object.entries(ids)) {
  for (const e of await executions(id, 2000)) {
    const full = await execution(e.id);
    const rd = full.data?.resultData?.runData ?? {};
    const nodes = Object.entries(rd)
      .map(([name, runs]) => ({ name, ms: runs.reduce((a, r) => a + (r.executionTime || 0), 0), start: runs[0].startTime }))
      .sort((a, b) => a.start - b.start);
    out.push({
      execution_id: full.id,
      workflow: NAMES[kind],
      status: full.status,
      mode: full.mode,
      started: full.startedAt,
      node_ms: nodes.reduce((a, n) => a + n.ms, 0),
      path: nodes.map((n) => `${n.name} (${n.ms} ms)`),
      outcome: outcome(kind, rd),
    });
  }
}
out.sort((a, b) => Number(a.execution_id) - Number(b.execution_id));
fs.writeFileSync(path.join(root, 'executions', 'executions.json'), JSON.stringify(out, null, 2) + '\n');
const count = (w) => out.filter((x) => x.workflow === w).length;
console.log(`executions/executions.json: ${out.length} executions (${Object.values(NAMES).map((n) => `${n} ${count(n)}`).join(', ')}), ${out.filter((x) => x.status !== 'success').length} not successful`);
