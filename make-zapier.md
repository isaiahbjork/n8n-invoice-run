# The same flow in Make and Zapier

What maps cleanly, what needs code, and what does not exist. Written against the n8n workflows in `workflows/`; module and step names are the ones Make and Zapier use today, and no account was used to build this.

## Invoice run

| n8n node | Make | Zapier | Notes |
|---|---|---|---|
| Schedule (1st, 07:00) / Webhook | Scheduling, or Webhooks > Custom webhook | Schedule by Zapier, or Webhooks by Zapier > Catch Hook | Clean. |
| Read the billing sheet, clients, VAT codes, invoices (Data Tables) | Google Sheets > Search Rows, or Data store > Search records | Google Sheets > Lookup Spreadsheet Rows, or Zapier Tables > Find Records | Make maps cleanly. Zapier's plain lookup returns one row; use the "(Advanced)" lookup, which returns rows as line items, or a Code step. |
| Lock exchange rates (HTTP) | HTTP > Make a request | Webhooks by Zapier > GET | Clean. Store the result with the run (data store / Tables) to keep it locked. |
| **Check and price** (`src/plan.js`) | A Make custom function or code module (plan-dependent), or this logic behind a small webhook | Code by Zapier (JavaScript) | **Needs code.** Integer-cent maths, the tie-out to the sheet's totals and grouping rows into invoices are not expressible with Make's math functions or Zapier Formatter without float rounding. The functions in `src/` paste into Code by Zapier with the `export` keywords removed. |
| Anything new? / held rows | Router with filters | Paths by Zapier, or Filter | Clean. |
| Render drafts / invoice PDF | PDFMonkey, Documint or Google Docs > Create a document from a template, then export as PDF | Same apps, or Google Docs > Create Document from Template | Template apps instead of the HTML in `src/render.js`; the numbers still come from the code step. |
| **Ask finance to approve** (send and wait) | No step pauses a scenario. Send the email with two links to a second scenario's webhook, and keep the run's state in a data store. | Human in the Loop > Request Approval pauses the Zap and resumes it | Zapier maps; Make needs **two scenarios** and a stored run. |
| **Number invoices** | Data store: read the counter, then update it | Zapier Tables or Storage by Zapier: get and set a value | Both work, but neither locks the counter: two runs at once can take the same number. Keep one approval at a time, as here. |
| Save invoices, Mark sent | Data store > Add/replace a record | Zapier Tables > Create / Update Record | Clean. |
| Email the client | Gmail / Email > Send an email (with the PDF as attachment) | Gmail > Send Email | Clean. |

## Stripe payments

| n8n node | Make | Zapier | Notes |
|---|---|---|---|
| Webhook with raw body | Webhooks > Custom webhook | Webhooks by Zapier > Catch Raw Hook | Use the raw-body variant in Zapier; the signature is over the exact bytes. |
| **Verify Stripe signature** | A custom function or code module, or Make's Stripe > Watch Events (which handles it for you) | Code by Zapier, or Stripe > New Event trigger | The native Stripe triggers verify for you. With a generic webhook it **needs code** (`src/stripe.js`). |
| Seen this event? / store the event | Data store > Get a record / Add a record | Zapier Tables > Find Record / Create Record | Clean. Zapier's Catch Hook answers 200 as soon as the request arrives, before any step runs, so a bad signature cannot be refused with a 400; the Zap can only stop. Make's webhook can reply with a status via Webhooks > Webhook response. |
| Decide, mark paid, alert | Router, Data store update, email | Paths, Tables update, Gmail | Clean once the decision logic is a code step. |

## Reminders and the digest

| n8n node | Make | Zapier | Notes |
|---|---|---|---|
| Daily schedule | Scheduling | Schedule by Zapier | Clean. |
| **What is due today** (`src/reminders.js`) | A custom function or code module, or an iterator with date filters | Code by Zapier | "Only the latest stage after downtime" and "start again when the due date moves" are a few lines of code, and a fragile pile of filters without it. |
| Send reminder, log it | Email, Data store | Gmail, Tables | Clean. |
| Monday digest | Router filter on weekday, Text aggregator, Email | Filter on weekday, Formatter, Gmail | Clean. |

## Error alerts

Make: an error handler route on each module, or the scenario's "incomplete executions" plus email notifications. Zapier: Zapier Manager > New Zap Error. Both map; neither tells you which node's input caused it as directly as n8n's error workflow, so include the run id in every alert.
