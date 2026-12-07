# n8n-invoice-run

Monthly invoicing in n8n that a finance person can trust: every line checked to the cent, bad rows held with the reason, one approval email, gapless invoice numbers, PDFs, Stripe payments and reminders.

<p align="center"><img src="docs/flow.gif" width="900" alt="The approval email for October 2026: 36 invoices ready and 5 held, each with its reason. Approve is clicked, 36 invoice emails arrive in the inbox, and one of them, MF-0079, opens as a PDF with 20% and zero-rated VAT lines."></p>

[![CI](https://github.com/isaiahbjork/n8n-invoice-run/actions/workflows/ci.yml/badge.svg)](https://github.com/isaiahbjork/n8n-invoice-run/actions/workflows/ci.yml)

**[Recorded run](https://isaiahbjork.github.io/n8n-invoice-run/)** (the sample quarter, with the approval email, an invoice and every number below) · [Video, 46 s](site/media/demo.mp4) · [Executions](executions/executions.json)

A sample quarter played through a real n8n 3.4.4, one simulated day at a time: **110 invoices, numbered MF-0001 to MF-0110 with no gaps and none created twice across three re-runs of October, one of them a run that failed halfway; every invoiced line (152 of 152) equals the total the billing sheet's own formula gives, to the cent, including four where floating-point maths would be a cent out; all 5 planted sheet errors held with their reason; 25 of 25 reminders sent on the day they fell due, and none after payment.** CI plays the same quarter on every push.

- Each month's rows are validated and priced in integer cents before anything is created. A missing rate, an unknown VAT code, a repeated row, a line total that differs from the sheet's, or a card prepayment that differs from the invoice holds that client's invoice, with the row and the reason. The rest go ahead.
- Finance gets one approval email: totals per currency, the held rows, and every draft in one PDF. Approve resumes the same n8n execution; decline ends it. Nothing is numbered or sent before that click.
- Numbers are assigned in one node, after approval. Each invoice is keyed by client, month and stage, so running a month again creates only the invoices that do not exist yet; a row added to an invoice already sent is held, not dropped.
- Stripe `invoice.paid` webhooks mark invoices paid (signature checked, each event once). Reminders go out at 7, 14 and 30 days past due, once per stage, and start again if a due date moves. Finance gets an overdue list every Monday.

The sample business is a London design studio billing 40 clients in pounds, dollars and euros: retainers, staged projects (deposit, progress, final), project days and card-paid workshops. Names, figures and addresses are illustrative.

## Quickstart

Needs Docker and Node 20 or later.

```sh
git clone https://github.com/isaiahbjork/n8n-invoice-run && cd n8n-invoice-run
npm ci && npx playwright-core install chromium   # Chromium for the PDF service, about 150 MB
npm run up        # n8n 3.4.4 and Mailpit in Docker, the PDF service on the host
npm run quarter   # sets up n8n, plays the sample quarter day by day, checks it, exports the executions
```

`npm run quarter` takes about a minute and ends with `ALL CHECKS PASS`. Then open n8n at http://localhost:46678 (the local login is in [`.env.example`](.env.example)) and Mailpit at http://localhost:46725 to read every approval, invoice, reminder and digest it sent.

To run one month by hand on a freshly loaded instance (`node scripts/provision.mjs --fresh`; after `npm run quarter` every month is already invoiced and the answer is `200 nothing_new`). The schedule does this at 07:00 on the first weekday of each month; 1 November 2026 is a Sunday.

```sh
curl -X POST localhost:46678/webhook/invoice-run -H 'content-type: application/json' \
  -H 'x-run-token: local-run-token-7c1f2e' -d '{"period":"2026-10","as_of":"2026-11-02"}'
# -> 202 {"status":"awaiting_approval","invoices":36,"held":5,...}; approve it from the email in Mailpit
```

`npm test` runs the unit tests and checks the committed recording. `npm run down` stops everything.

## How it works

```mermaid
flowchart LR
  S[("billing_sheet<br/>Data Table")] --> R["Invoice run<br/>(schedule or webhook)"]
  FX["ECB rates<br/>(Frankfurter)"] -->|locked per run| R
  R -->|src/plan.js| P{"every row<br/>checked"}
  P -->|held, with reason| A
  P -->|ready| A["one approval email<br/>(send and wait)"]
  A -->|declined| D["nothing numbered"]
  A -->|approved| N["numbers assigned<br/>MF-0001, MF-0002 ..."]
  N --> PDF["PDF service<br/>(Chromium)"] --> M["email to each client"]
  M --> I[("invoices<br/>Data Table")]
  W["Stripe invoice.paid"] -->|signature, once| I
  I --> RM["daily reminders<br/>7, 14, 30 days"]
  I --> DG["Monday overdue digest"]
```

Four workflows in [`workflows/`](workflows), credential-free:

| Workflow | Nodes | What it does |
|---|---|---|
| [`invoice-run.json`](workflows/invoice-run.json) | 38 | Reads the month, locks the rates, checks and prices, asks finance, then numbers, renders, emails and records. One execution per run, paused while it waits for the approval. |
| [`payments.json`](workflows/payments.json) | 16 | Verifies the Stripe signature on the raw body, skips events it has seen, stores the event before answering 200, then marks the invoice paid or emails finance. |
| [`reminders.json`](workflows/reminders.json) | 11 | Daily: the reminders that are due, sent and logged; on Mondays, the overdue digest. |
| [`error-alerts.json`](workflows/error-alerts.json) | 4 | The error workflow for the other three: any failure emails finance the workflow, node and message, and a failed billing run is marked `failed` so the next one can start. |

Seven Data Tables hold the state ([`scripts/lib/schema.mjs`](scripts/lib/schema.mjs)): `clients`, `vat_codes` and `billing_sheet`, kept by people; `runs`, `invoices`, `payments` and `reminders`, written by the workflows.

The logic lives in plain JavaScript in [`src/`](src), about 900 lines with comments, unit-tested with no n8n running. [`scripts/build-workflows.mjs`](scripts/build-workflows.mjs) generates the workflow JSON and inlines those files into the Code nodes, so the exports need no extra npm modules in n8n, and the tests cover exactly the code n8n runs. CI fails if the exports are out of date. To import them into your own self-hosted n8n: create the seven Data Tables, an SMTP credential and a Header Auth credential (`X-Run-Token`); import `error-alerts.json`, publish it, and choose it as the error workflow in the settings of the other three (without it, a failed run keeps its "waiting" slot and blocks the next one); run the PDF service; and set `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`, `NODE_FUNCTION_ALLOW_BUILTIN=crypto` and the variables in [`docker-compose.yml`](docker-compose.yml). `scripts/provision.mjs` does all of that against the local instance. On n8n Cloud, `$env` is not available, so the settings would move into credentials or a settings node.

| File | What it does |
|---|---|
| [`money.js`](src/money.js) | Decimal strings to integer cents, rounding half away from zero on BigInt, formatting. |
| [`sheet.js`](src/sheet.js) | Reads sheet rows into invoice groups and lists every problem with its row. |
| [`totals.js`](src/totals.js) | Line amounts, discounts, VAT per code, and the tie-out against the sheet's own totals. |
| [`plan.js`](src/plan.js) | The run: new, held and already invoiced; due dates; totals per currency and in pounds. |
| [`fx.js`](src/fx.js) | Locks the ECB rates for a run and converts at the locked rate. |
| [`numbering.js`](src/numbering.js) | Assigns numbers after approval; checks a sequence for gaps and repeats. |
| [`stripe.js`](src/stripe.js) | Stripe's signature scheme, and what a verified event does to an invoice. |
| [`reminders.js`](src/reminders.js) | Which reminder, if any, is due today; the Monday digest. |
| [`render.js`](src/render.js) | The invoice document and every email, as HTML. |

## Why it's built this way

**Integer cents.** 6.5 hours at £95.05 is £617.825, which rounds to £617.83; in floating point it is 617.82499999… and rounds to £617.82. The sample sheet has four lines like that. Every amount here is an integer number of cents, quantities are thousandths, rates are basis points, and the one division rounds half away from zero on BigInt. VAT is rounded once per VAT code per invoice. The sample sheet's line totals are worked the way a spreadsheet works them (`ROUND(qty * rate * (1 - discount), 2)`), separately from this code, and every invoiced line matches. A sheet that rounds differently, for example before applying a discount, would be a cent out on some lines, and those invoices would be held.

**A bad row holds the whole invoice, and says why.** Each problem names the row and what is wrong ("row 85: sheet total $6,000.00 does not match $5,400.00 (1 × $6,000.00, less 10%)"), the approval email lists them, and the run stores them. Fix the sheet and run the month again: only the fixed invoice goes out, with the next number.

**Numbers are assigned once, after approval.** Drafts are watermarked and unnumbered. The "Number invoices" node is the only place a number is made, continuing from the highest one issued, so a held row, a declined run or a draft never leaves a gap. In the sample quarter the September run is declined and repeated the next morning, and the sequence carries on from MF-0036 to MF-0037. If a run fails after numbering (on 3 November the quarter stops the PDF service while the approval waits, so the run numbers MF-0110 and then fails), the error workflow marks the run failed and emails finance, the invoice stays `numbered`, and the next billing run, whichever month it bills, sends it with the same number. A client email that fails on its own goes to the email node's error output, stays `numbered` the same way, and finance gets a list. Node-level retries are off on the client and reminder emails, because n8n retries a node with all of its items and would email the clients who already had theirs.

**Re-runs are keyed.** An invoice's key is client + month + stage (`C-014|2026-10|adhoc`). The plan skips keys already in the invoices table, so the same month can be run any number of times. A row added to, or changed in, an invoice that has already gone out is held with "added after MF-0090 was issued", because it has to be billed on a new invoice or corrected with a credit note by a person. October is run four times in the sample: 36 invoices; then 1, on a run that fails after numbering it; then that same invoice, sent with its number; then nothing new, with the late row held.

**Rates are locked per run.** The run fetches the ECB rates for its date once, stores them with the run, and the approval email and every invoice use that copy, even if the approval comes a day later.

**The approval pauses the run itself.** The run pauses on n8n's send-and-wait email and resumes in the same execution when finance clicks, so there is no second workflow and no status column to poll. Only one run may wait at a time: a second one gets a 409 naming the waiting run, and finance gets an email saying the month did not start (the quarter does this on 1 October). The wait expires after 72 hours. n8n ignores approval links opened by clients that identify as bots or link scanners; that check is by user agent, so it is a filter, not a guarantee.

**Payments are stored before they are acknowledged.** The Stripe signature is checked on the exact bytes received. The event is written to the payments table, then the 200 goes back, then the invoice is updated, so a failure after the acknowledgement is never lost: the event is on record and the error workflow emails finance. A repeated event id changes nothing; a forged signature gets a 400.

**Reminders are keyed by due date.** The reminder log is keyed by invoice, stage and due date. That gives "never twice per stage", "nothing once paid", "only the latest stage after downtime" and "start again when the due date moves" without special cases.

**The invoice row keeps the document.** Each row in `invoices` stores the exact JSON the PDF was rendered from, so an invoice can be reprinted identically and audited later.

## The recorded quarter

[`scripts/play-quarter.mjs`](scripts/play-quarter.mjs) plays 1 September to 4 December 2026 through the real workflows. Each day: any billing run (with the approval opened from the email, as a person would), any edit to the sheet or a due date, that day's Stripe events, then the reminders run. Then it reads the tables and Mailpit and checks them: numbers 1 to n with no repeats, keys unique, every planted error held, nothing left unsent, and reminders against a day-by-day replay of the timeline, using the due dates and the payments the workflow accepted. The result is [`executions/quarter.json`](executions/quarter.json); n8n's own record of all 206 executions, with the path each one took and every node's time in ms, is [`executions/executions.json`](executions/executions.json).

| Day | Month billed | What happened |
|---|---|---|
| 1 Sep | August | 36 invoices approved and sent, MF-0001 to MF-0036 |
| 1 Oct | September | A second run started while this one waits is refused (409) and finance is told. Then declined (a timesheet was missing). Nothing numbered. |
| 2 Oct | September | The timesheet row is added; 37 invoices sent, MF-0037 to MF-0073 |
| 2 Nov | October | 36 sent, MF-0074 to MF-0109; **5 held**: repeated row, line total does not tie, missing rate, card payment does not match, unknown VAT code |
| 3 Nov | October | Missing rate filled in. The PDF service is stopped while the approval waits; after the approval the run numbers MF-0110 and fails at the PDF. The error workflow marks it failed and emails finance. |
| 4 Nov | October | MF-0110 sent with its number; nothing new |
| 5 Nov | October | A row is added to Halden Optics' October invoice, already sent as MF-0090: held, "added after MF-0090 was issued". Nothing new. |

| Payments (Stripe-shaped events) | |
|---|---|
| Applied, invoice marked paid | 97 |
| Same event delivered again | 2, ignored |
| Paid amount differs from the invoice | 1, not marked paid, finance emailed; the corrected payment two days later applied |
| Invoice number not ours | 1, finance emailed |
| Forged signature | 1, rejected with 400 |

| Reminders | Expected from the timeline | Sent |
|---|---:|---:|
| 7 days past due | 16 | 16 |
| 14 days past due | 7 | 7 |
| 30 days past due | 2 | 2 |

One client's due date moves after its first reminder; the reminders start again from the new date. The quarter also sent 13 Monday digests, 2 payment alerts, 1 "run did not start" notice and 1 failure alert. Totals: 158 emails and 206 executions, of which 1 failed: the run whose PDF service was stopped on purpose.

## What is real and what is a stand-in

Real, locally: n8n 3.4.4 in Docker and every node in the four workflows, the Data Tables, the send-and-wait approval, SMTP (to Mailpit, a local catcher with a web inbox), the PDFs (Chromium through Playwright), the ECB exchange rates (Frankfurter, the historical rate for each run date) and the screen recording.

| Real service | Here | In production |
|---|---|---|
| Google Sheets or Airtable | n8n Data Tables, loaded from [`data/*.csv`](data) | Keep the Data Tables, or read the sheet with the Google Sheets node. Ask it for unformatted values: "£1,250.00", "10%" or 25.674999… would fail the checks and every invoice would be held. |
| Gmail or SMTP | Mailpit | Point the SMTP credential at Google Workspace, Postmark or SES. |
| Stripe | `invoice.paid` events built from Stripe's documented shape, signed with a test secret ([`scripts/play-quarter.mjs`](scripts/play-quarter.mjs)); no Stripe account. The "pay online" link on the invoice is a placeholder. | This repo does not create anything in Stripe. Production needs a Stripe Invoice per invoice with `metadata.invoice_no` set (then `invoice.paid` works as here), or a Payment Link or Checkout Session carrying it (then handle `checkout.session.completed` the same way). Add the endpoint in Stripe and set `STRIPE_WEBHOOK_SECRET` to its `whsec_` secret. |
| Approval in Slack | The approval email | n8n's Slack send-and-wait works the same way; swap the node. |

## Make and Zapier

[`make-zapier.md`](make-zapier.md) maps each step to a Make module and a Zapier step where the mapping is honest, and says where code is needed: the cents maths, the tie-out and the Stripe signature check run in Code by Zapier or a Make custom function; neither has a pause-for-approval that resumes the same run.

## Limits

- VAT rates, codes and rounding are configuration for a bookkeeper to approve; this is not tax advice.
- One run per n8n instance waits for approval at a time. That guard, not a database constraint, is what keeps two approvals from taking the same numbers. Data Tables have no unique index.
- Numbers run in one sequence (MF-0001, MF-0002 …), not one per year, and there are no credit notes. An invoice that went out wrong is corrected outside this flow.
- The reminder is logged after the email is sent. If the log write itself failed, the same reminder could go again the next day.
- Rows are matched to issued invoices by the `row` column. In Google Sheets, inserting or sorting rows renumbers them, so use a stable line id there. A row deleted after its invoice went out is not detected.
- If the error workflow itself cannot run, a failed run keeps its "waiting" slot; set its row in `runs` to `failed` by hand to unblock billing.
- Anyone who holds the approval email can approve the run: the links are signed, not tied to a login. Forwarding the email forwards that power.
- The PDF service is a separate process on the host ([`pdf/server.mjs`](pdf/server.mjs)) and needs Chromium. Rendering requires the `x-pdf-token` header; the only files it serves are draft packs, under unguessable names. The draft link in the approval email points at `localhost`, so in production put the service behind your own host name.
- The run and reminder webhooks take a header token and refuse dates after today, but anyone with the token can start a run. Keep it in n8n's credentials and nowhere else.
- The quarter's calendar is simulated: each day is one execution with `as_of` set. In production the schedule triggers use today's date in London time.

## Files

- `workflows/`: the four n8n exports, generated by `scripts/build-workflows.mjs`
- `src/`: the logic, inlined into the Code nodes; `test/`: unit tests and checks on the recording
- `pdf/`: the PDF service and its fonts (Inter and Fraunces, SIL Open Font License)
- `data/`: the sample clients, VAT codes, billing sheet and the quarter's timeline (`npm run sample-data` regenerates them)
- `scripts/`: stack up and down, provisioning through the n8n API, the quarter player, the execution export
- `executions/`: the recorded quarter
- `samples/`: invoice PDFs from the recorded run; `docs/`: the README GIF
- `site/`: the project page on GitHub Pages, with the video

MIT licensed. The fonts on the project page are Bjork Grotesk, under [their own license](site/fonts/LICENSE-BJORK-GROTESK.md), and Geist Mono (SIL Open Font License).
