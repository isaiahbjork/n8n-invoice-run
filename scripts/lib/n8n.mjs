// A small client for n8n's internal REST API (the same calls the editor makes)
// and Mailpit's API. Used by provision, the quarter player and the exporter.
import { env } from './env.mjs';

export const N8N = env.N8N_URL;
export const MAILPIT = env.MAILPIT_URL;

let cookie = '';
export async function api(method, path, body) {
  const r = await fetch(`${N8N}/rest${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'browser-id': 'invoice-run-scripts', cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const set = r.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text).data : null;
}

/** Logs in as the local owner, creating the owner on a fresh instance. Waits for n8n to be ready. */
export async function login() {
  const creds = { emailOrLdapLoginId: env.N8N_OWNER_EMAIL, password: env.N8N_OWNER_PASSWORD };
  for (let attempt = 0; ; attempt++) {
    try {
      return await api('POST', '/login', creds);
    } catch (e) {
      const fresh = await fetch(`${N8N}/rest/settings`).then((r) => r.json()).then((j) => j.data?.userManagement?.showSetupOnFirstLoad).catch(() => undefined);
      if (fresh === true) {
        await api('POST', '/owner/setup', { email: env.N8N_OWNER_EMAIL, firstName: 'Finance', lastName: 'Team', password: env.N8N_OWNER_PASSWORD });
        continue;
      }
      if (attempt > 30) throw e;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

export async function projectId() {
  const projects = await api('GET', '/projects');
  return projects.find((p) => p.type === 'personal').id;
}

/** Data Table helpers: name -> id, rows, insert, update. */
export async function tables() {
  const pid = await projectId();
  const list = async () => (await api('GET', `/projects/${pid}/data-tables?take=100`)).data;
  const byName = async (name) => (await list()).find((t) => t.name === name);
  return {
    pid,
    list,
    byName,
    async rows(name) {
      const t = await byName(name);
      const out = [];
      for (let skip = 0; ; skip += 500) {
        const page = await api('GET', `/projects/${pid}/data-tables/${t.id}/rows?take=500&skip=${skip}`);
        out.push(...page.data);
        if (page.data.length < 500) return out;
      }
    },
    async insert(name, rows) {
      const t = await byName(name);
      for (let i = 0; i < rows.length; i += 200) await api('POST', `/projects/${pid}/data-tables/${t.id}/insert`, { data: rows.slice(i, i + 200), returnType: 'id' });
    },
    async update(name, filter, data) {
      const t = await byName(name);
      return api('PATCH', `/projects/${pid}/data-tables/${t.id}/rows`, {
        filter: { type: 'and', filters: Object.entries(filter).map(([columnName, value]) => ({ columnName, condition: 'eq', value })) },
        data,
      });
    },
  };
}

function unflatten(text) {
  // n8n stores run data "flatted": strings inside objects are indexes into the top-level array.
  const arr = JSON.parse(text);
  const memo = new Map();
  const rev = (i) => {
    if (memo.has(i)) return memo.get(i);
    const v = arr[i];
    if (v === null || typeof v !== 'object') return v;
    const out = Array.isArray(v) ? [] : {};
    memo.set(i, out);
    for (const [k, x] of Object.entries(v)) out[k] = typeof x === 'string' ? rev(+x) : x;
    return out;
  };
  return rev(0);
}

export async function execution(id) {
  const full = await api('GET', `/executions/${id}`);
  return { ...full, data: full.data ? unflatten(full.data) : null };
}

export async function executions(workflowId, limit = 500) {
  const out = [];
  let cursor;
  for (;;) {
    const q = new URLSearchParams({ filter: JSON.stringify({ workflowId }), limit: '100', ...(cursor ? { cursor } : {}) });
    const page = await api('GET', `/executions?${q}`);
    out.push(...page.results);
    cursor = page.nextCursor;
    if (!cursor || !page.results.length || out.length >= limit) return out;
  }
}

/** Waits until an execution has stopped (success, error or waiting). */
export async function settle(id, { allowWaiting = false, timeoutMs = 60000 } = {}) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const e = await api('GET', `/executions/${id}`);
    if (e.finished || ['success', 'error', 'crashed', 'canceled'].includes(e.status) || (allowWaiting && e.status === 'waiting')) return e;
    if (Date.now() > until) throw new Error(`execution ${id} still ${e.status} after ${timeoutMs} ms`);
    await new Promise((r) => setTimeout(r, 150));
  }
}

export const mail = {
  async list(query) {
    const r = await fetch(`${MAILPIT}/api/v1/${query ? `search?query=${encodeURIComponent(query)}&limit=1000` : 'messages?limit=1000'}`);
    return (await r.json()).messages ?? [];
  },
  async get(id) {
    return (await fetch(`${MAILPIT}/api/v1/message/${id}`)).json();
  },
  async clear() {
    await fetch(`${MAILPIT}/api/v1/messages`, { method: 'DELETE' });
  },
};
