// Sets up a local n8n for the invoice run: owner account, the SMTP credential
// (Mailpit), the seven Data Tables with the sample data, and the four
// workflows, imported and activated.
//
//   node scripts/provision.mjs          create what is missing, replace the workflows
//   node scripts/provision.mjs --fresh  also drop and reload every table and empty Mailpit
import fs from 'node:fs';
import path from 'node:path';
import { root, env } from './lib/env.mjs';
import { api, login, tables, mail, N8N } from './lib/n8n.mjs';
import { readCsv } from './lib/csv.mjs';
import { TABLES, typed } from './lib/schema.mjs';

const fresh = process.argv.includes('--fresh');
await login();

// ---- credential
const creds = await api('GET', '/credentials');
const smtp =
  creds.find((c) => c.name === 'Mailpit SMTP (local)') ??
  (await api('POST', '/credentials', { name: 'Mailpit SMTP (local)', type: 'smtp', data: { user: '', password: '', host: 'invoice-run-mailpit', port: 1025, secure: false, disableStartTls: true } }));

// Header token for the two webhooks that start runs (Stripe's webhook is checked by signature).
const token =
  creds.find((c) => c.name === 'Invoice run webhook token') ??
  (await api('POST', '/credentials', { name: 'Invoice run webhook token', type: 'httpHeaderAuth', data: { name: 'X-Run-Token', value: env.RUN_WEBHOOK_TOKEN } }));

// ---- data tables
const dt = await tables();
const SEED = { clients: 'clients.csv', vat_codes: 'vat-codes.csv', billing_sheet: 'billing-sheet.csv' };
for (const [name, columns] of Object.entries(TABLES)) {
  let t = await dt.byName(name);
  if (t && fresh) {
    await api('DELETE', `/projects/${dt.pid}/data-tables/${t.id}`);
    t = null;
  }
  if (!t) {
    await api('POST', `/projects/${dt.pid}/data-tables`, { name, columns: Object.entries(columns).map(([n, type]) => ({ name: n, type })) });
    if (SEED[name]) await dt.insert(name, readCsv(path.join(root, 'data', SEED[name])).map((r) => typed(name, r)));
  }
}

// ---- workflows
const OURS = ['Invoice run', 'Stripe payments', 'Reminders', 'Invoice automation'];
for (const w of await api('GET', '/workflows')) {
  if (!OURS.some((p) => w.name.startsWith(p))) continue;
  if (w.active) await api('POST', `/workflows/${w.id}/deactivate`, {}).catch(() => {});
  await api('POST', `/workflows/${w.id}/archive`, {}).catch(() => {});
  await api('DELETE', `/workflows/${w.id}`).catch(() => {});
}
const load = (f) => {
  const wf = JSON.parse(fs.readFileSync(path.join(root, 'workflows', f), 'utf8'));
  for (const n of wf.nodes) {
    if (n.type === 'n8n-nodes-base.emailSend') n.credentials = { smtp: { id: smtp.id, name: smtp.name } };
    if (n.parameters?.authentication === 'headerAuth') n.credentials = { httpHeaderAuth: { id: token.id, name: token.name } };
  }
  return wf;
};
const errorWf = await api('POST', '/workflows', load('error-alerts.json'));
// n8n 3.x only calls an error workflow that is published (active).
await api('POST', `/workflows/${errorWf.id}/activate`, { versionId: errorWf.versionId });
const ids = { error: errorWf.id };
for (const [key, file] of [['run', 'invoice-run.json'], ['payments', 'payments.json'], ['reminders', 'reminders.json']]) {
  const wf = load(file);
  wf.settings.errorWorkflow = errorWf.id;
  const created = await api('POST', '/workflows', wf);
  await api('POST', `/workflows/${created.id}/activate`, { versionId: created.versionId });
  ids[key] = created.id;
}
if (fresh) await mail.clear();
await new Promise((r) => setTimeout(r, 2500)); // webhooks register a moment after activation
fs.mkdirSync(path.join(root, 'out'), { recursive: true });
fs.writeFileSync(path.join(root, 'out', 'workflow-ids.json'), JSON.stringify(ids, null, 2));
console.log(`provisioned${fresh ? ' (fresh)' : ''}: ${N8N}/workflow/${ids.run}`);
