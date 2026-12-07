# n8n-invoice-run

Monthly invoicing in n8n that a finance person can trust: every line checked to the cent, bad rows held with the reason, one approval email, gapless invoice numbers, PDFs, Stripe payments and reminders.

<p align="center"><img src="docs/flow.gif" width="900" alt="The approval email for October 2026: 36 invoices ready and 5 held, each with its reason. Approve is clicked, 36 invoice emails arrive in the inbox, and one of them, MF-0079, opens as a PDF with 20% and zero-rated VAT lines."></p>

**[Recorded run](https://isaiahbjork.github.io/n8n-invoice-run/)** (the sample quarter, with the approval email, an invoice and every number below) · [Video, 46 s](site/media/demo.mp4) · [Executions](executions/executions.json)

A sample quarter played through a real n8n 3.4.4, one simulated day at a time: **110 invoices, numbered MF-0001 to MF-0110 with no gaps and none created twice across three re-runs; 148 of 148 invoiced lines tie to the billing sheet to the cent; all 5 planted sheet errors held with their reason; 25 of 25 reminders sent on the day they fell due, and none after payment.** CI plays the same quarter on every push.

- **Checked before anything exists.** Each month's rows are validated and priced in integer cents. A missing rate, an unknown VAT code, a repeated row, a line total that does not match the sheet, or a card prepayment that does not match the invoice holds that client's invoice, with the row and the reason. The rest go ahead.
- **One approval.** Finance gets one email: totals per currency, the held rows, and every draft in one PDF. Approve resumes the same n8n execution; decline ends it. Nothing is numbered or sent before that click.
- **Gapless numbers, safe re-runs.** Numbers are assigned in one node, after approval. Each invoice is keyed by client, month and stage, so running a month again only invoices what is new.
- **Paid and chased.** Stripe `invoice.paid` webhooks mark invoices paid (signature checked, each event once). Reminders go out at 7, 14 and 30 days past due, never twice, and start again if a due date moves. Finance gets an overdue list every Monday.

The sample business is a London design studio billing 40 clients in pounds, dollars and euros: retainers, staged projects (deposit, progress, final), project days and card-paid workshops. Names, figures and addresses are illustrative.

## Quickstart

Needs Docker and Node 20 or later.

```sh
git clone https://github.com/isaiahbjork/n8n-invoice-run && cd n8n-invoice-run && npm ci
npm run up        # n8n 3.4.4 and Mailpit in Docker, the PDF service on the host
npm run quarter   # sets up n8n, plays the sample quarter day by day, checks it, exports the executions
```

`npm run quarter` takes about a minute and ends with `ALL CHECKS PASS`. Then open n8n at http://localhost:46678 (the local login is in [`.env.example`](.env.example)) and Mailpit at http://localhost:46725 to read every approval, invoice, reminder and digest it sent.

To run one month by hand, as the 1st-of-the-month schedule would:

```sh
curl -X POST localhost:46678/webhook/invoice-run -H 'content-type: application/json' \
  -d '{"period":"2026-10","as_of":"2026-11-02"}'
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
| [`invoice-run.json`](workflows/invoice-run.json) | 33 | Reads the month, locks the rates, checks and prices, asks finance, then numbers, renders, emails and records. One execution per run, paused while it waits for the approval. |
| [`payments.json`](workflows/payments.json) | 16 | Verifies the Stripe signature on the raw body, skips events it has seen, stores the event before answering 200, then marks the invoice paid or emails finance. |
| [`reminders.json`](workflows/reminders.json) | 11 | Daily: the reminders that are due, sent and logged; on Mondays, the overdue digest. |
| [`error-alerts.json`](workflows/error-alerts.json) | 3 | The error workflow for the other three: any failure emails finance the workflow, node and message. |

Seven Data Tables hold the state ([`scripts/lib/schema.mjs`](scripts/lib/schema.mjs)): `clients`, `vat_codes` and `billing_sheet`, kept by people; `runs`, `invoices`, `payments` and `reminders`, written by the workflows.

The logic lives in plain JavaScript in [`src/`](src), about 900 lines with comments, unit-tested with no n8n running. [`scripts/build-workflows.mjs`](scripts/build-workflows.mjs) generates the workflow JSON and inlines those files into the Code nodes, so the exports run in any n8n with nothing extra installed, and the tests cover exactly the code n8n runs. CI fails if the exports are out of date.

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

**Cents, never floats.** 2.5 hours at £10.27 is £25.675, which rounds to £25.68; in floating point it is 25.67499999… and rounds to £25.67. Every amount here is an integer number of cents, quantities are thousandths, rates are basis points, and the one division rounds half away from zero on BigInt. VAT is rounded once per VAT code per invoice, which is a setting a bookkeeper signs off, not tax advice.

**A bad row holds the whole invoice, and says why.** Sending part of an invoice is still sending a wrong document. Each problem names the row and what is wrong ("row 85: sheet total $6,000.00 does not match $5,400.00 (1 × $6,000.00, less 10%)"), the approval email lists them, and the run stores them. Fix the sheet and run the month again: only the fixed invoice goes out, with the next number.

**Numbers are assigned once, after approval.** Drafts are watermarked and unnumbered. The "Number invoices" node is the only place a number is made, continuing from the highest one issued, so a held row, a declined run or a draft never leaves a gap. In the sample quarter the September run is declined and repeated the next morning, and the sequence carries on from MF-0036 to MF-0037.

**Re-runs are keyed, not remembered.** An invoice's key is client + month + stage (`C-014|2026-10|adhoc`). The plan skips keys already in the invoices table, so the same month can be run any number of times. October is run four times in the sample: 36 invoices, then 1 (after the missing rate is filled in), then 0 and 0.

**Rates are locked per run.** The run fetches the ECB rates for its date once, stores them with the run, and the approval email and every invoice use that copy, even if the approval comes a day later.

**The approval is the execution.** The run pauses on n8n's send-and-wait email and resumes in the same execution when finance clicks, so there is no second workflow and no status column to poll. Only one run may wait at a time; a second gets a 409 that names the waiting run. The wait expires after 72 hours. n8n ignores approval links opened by link scanners, so a mail filter cannot approve a run.

**Payments are stored before they are acknowledged.** The Stripe signature is checked on the exact bytes received. The event is written to the payments table, then the 200 goes back, then the invoice is updated, so a failure after the acknowledgement is never lost: the event is on record and the error workflow emails finance. A repeated event id changes nothing; a forged signature gets a 400.

**Reminders are keyed by due date.** The reminder log is keyed by invoice, stage and due date. That gives "never twice per stage", "nothing once paid", "only the latest stage after downtime" and "start again when the due date moves" without special cases.

**The invoice row keeps the document.** Each row in `invoices` stores the exact JSON the PDF was rendered from, so an invoice can be reprinted identically and audited later.

## The recorded quarter

[`scripts/play-quarter.mjs`](scripts/play-quarter.mjs) plays 1 September to 4 December 2026 through the real workflows. Each day: any billing run (with the approval opened from the email, as a person would), any edit to the sheet or a due date, that day's Stripe events, then the reminders run. Then it reads the tables and Mailpit and checks them against expectations worked out from the timeline alone. The result is [`executions/quarter.json`](executions/quarter.json); n8n's own record of all 204 executions, with the path each one took and every node's time in ms, is [`executions/executions.json`](executions/executions.json).

| Day | Month billed | What happened |
|---|---|---|
| 1 Sep | August | 36 invoices approved and sent, MF-0001 to MF-0036 |
| 1 Oct | September | Declined (a timesheet was missing). Nothing numbered. |
| 2 Oct | September | The timesheet row is added; 37 invoices sent, MF-0037 to MF-0073 |
| 2 Nov | October | 36 sent, MF-0074 to MF-0109; **5 held**: repeated row, line total does not tie, missing rate, card payment does not match, unknown VAT code |
| 3 Nov | October | Missing rate filled in; 1 sent, MF-0110. The other 4 stay held. |
| 4, 5 Nov | October | Nothing new; 0 invoices created |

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

One client's due date moves after its first reminder; the reminders start again from the new date. The quarter also sent 13 Monday digests and 2 payment alerts. Totals: 155 emails, 0 failed executions.

## What is real and what is a stand-in

Real, locally: n8n 3.4.4 in Docker and every node in the four workflows, the Data Tables, the send-and-wait approval, SMTP (to Mailpit, a local catcher with a web inbox), the PDFs (Chromium through Playwright), the ECB exchange rates (Frankfurter, the historical rate for each run date) and the screen recording.

| Real service | Here | In production |
|---|---|---|
| Google Sheets or Airtable | n8n Data Tables, loaded from [`data/*.csv`](data) | Keep the Data Tables, or swap the three read nodes for Google Sheets nodes with the same columns. |
| Gmail or SMTP | Mailpit | Point the SMTP credential at Google Workspace, Postmark or SES. |
| Stripe | `invoice.paid` events built from Stripe's documented shape, signed with a test secret ([`scripts/play-quarter.mjs`](scripts/play-quarter.mjs)); no Stripe account | Add the endpoint in Stripe and set `STRIPE_WEBHOOK_SECRET` to its `whsec_` secret. |
| Approval in Slack | The approval email | n8n's Slack send-and-wait works the same way; swap the node. |

## Make and Zapier

[`make-zapier.md`](make-zapier.md) maps each step to a Make module and a Zapier step where the mapping is honest, and says where code is needed: the cents maths, the tie-out and the Stripe signature check run in Code by Zapier or a Make custom function; neither has a pause-for-approval that resumes the same run.

## Limits

- VAT rates, codes and rounding are configuration. A bookkeeper should approve them; this is not tax advice.
- One run per n8n instance waits for approval at a time. That guard, not a database constraint, is what keeps two approvals from taking the same numbers. Data Tables have no unique index.
- Numbers run in one sequence (MF-0001, MF-0002 …), not one per year, and there are no credit notes. An invoice that went out wrong is corrected outside this flow.
- The reminder is logged after the email is sent. If the log write itself failed, the same reminder could go again the next day.
- Anyone who holds the approval email can approve the run: the links are signed, not tied to a login. Forwarding the email forwards that power.
- The PDF service is a separate process on the host. It is small ([`pdf/server.mjs`](pdf/server.mjs)), but it needs Chromium.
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
