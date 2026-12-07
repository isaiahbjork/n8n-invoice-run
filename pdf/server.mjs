// HTML to PDF for the invoice run. Runs on the host next to Docker; n8n calls
// it at http://host.docker.internal:46790. One Chromium for the life of the
// process, one page per document.
//
//   POST /render  { invoice }            -> application/pdf (also archived to out/invoices/)
//   POST /drafts  { run_id, invoices[] } -> { url, pages }  one PDF of every draft, watermarked
//   GET  /drafts/<run>-<random>.pdf      the approver's preview link (unguessable name)
//   GET  /health
// POST requests need the x-pdf-token header to equal PDF_TOKEN. Archived
// invoices are files on disk, never served.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { invoiceHtml, draftPackHtml } from '../src/render.js';
import { CONFIG } from '../src/config.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PDF_PORT || 46790);
const OUT = path.resolve(process.env.PDF_OUT_DIR || path.join(here, '..', 'out'));
const PUBLIC_URL = process.env.PDF_PUBLIC_URL || `http://localhost:${PORT}`;
const MAX_BODY = 5 * 1024 * 1024;
const TOKEN = process.env.PDF_TOKEN || '';

const font = (family, file) =>
  `@font-face { font-family: ${family}; font-weight: 100 900; font-style: normal; src: url(data:font/woff2;base64,${fs.readFileSync(path.join(here, 'fonts', file)).toString('base64')}) format('woff2'); }`;
export const FONT_CSS = [font('Inter', 'inter-latin-wght.woff2'), font('Fraunces', 'fraunces-latin-wght.woff2')].join('\n');

const safeName = (s) => String(s).replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 120);

let browser;
async function toPdf(html) {
  browser ??= await chromium.launch();
  const page = await browser.newPage();
  try {
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    return await page.pdf({ preferCSSPageSize: true, printBackground: true });
  } finally {
    await page.close();
  }
}

/** Renders one invoice; the HTML is injected with the embedded fonts. */
export async function renderInvoice(invoice, { draft = false } = {}) {
  return toPdf(invoiceHtml(invoice, CONFIG.firm, { draft, fontCss: FONT_CSS }));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) reject(Object.assign(new Error('body too large'), { status: 413 }));
      else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('body is not JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'content-type': type });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

function checkInvoice(inv) {
  for (const k of ['client_name', 'currency', 'issue_date', 'due_date', 'lines', 'vat', 'total_cents']) {
    if (inv?.[k] === undefined) throw Object.assign(new Error(`invoice is missing "${k}"`), { status: 422 });
  }
}

export const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, PUBLIC_URL);
    if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true });
    if (req.method === 'POST' && (!TOKEN || req.headers['x-pdf-token'] !== TOKEN)) return send(res, 401, { error: 'missing or wrong x-pdf-token' });

    if (req.method === 'POST' && url.pathname === '/render') {
      const { invoice } = await readJson(req);
      checkInvoice(invoice);
      if (!invoice.invoice_no) throw Object.assign(new Error('a final invoice needs invoice_no'), { status: 422 });
      const pdf = await renderInvoice(invoice);
      fs.mkdirSync(path.join(OUT, 'invoices'), { recursive: true });
      fs.writeFileSync(path.join(OUT, 'invoices', `${safeName(invoice.invoice_no)}.pdf`), pdf);
      res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${safeName(invoice.invoice_no)}.pdf"` });
      return res.end(pdf);
    }

    if (req.method === 'POST' && url.pathname === '/drafts') {
      const { run_id, invoices } = await readJson(req);
      if (!run_id || !Array.isArray(invoices) || !invoices.length) throw Object.assign(new Error('need run_id and a non-empty invoices array'), { status: 422 });
      invoices.forEach(checkInvoice);
      const pdf = await toPdf(draftPackHtml(invoices, CONFIG.firm, FONT_CSS));
      const file = `${safeName(run_id)}-${crypto.randomBytes(12).toString('hex')}.pdf`;
      fs.mkdirSync(path.join(OUT, 'drafts'), { recursive: true });
      fs.writeFileSync(path.join(OUT, 'drafts', file), pdf);
      return send(res, 200, { url: `${PUBLIC_URL}/drafts/${file}`, pages: invoices.length });
    }

    const m = req.method === 'GET' && url.pathname.match(/^\/(drafts)\/([A-Za-z0-9._-]+-[0-9a-f]{24}\.pdf)$/);
    if (m) {
      const file = path.join(OUT, m[1], m[2]);
      if (!fs.existsSync(file)) return send(res, 404, { error: 'not found' });
      return send(res, 200, fs.readFileSync(file), 'application/pdf');
    }
    send(res, 404, { error: 'not found' });
  } catch (e) {
    send(res, e.status ?? 500, { error: e.message });
  }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.listen(PORT, () => console.log(`pdf service on ${PUBLIC_URL} (archive: ${OUT})`));
  const stop = async () => {
    server.close();
    await browser?.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
