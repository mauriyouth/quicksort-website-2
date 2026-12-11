# Pennylane invoicing — design

Date: 2026-12-11 · Status: draft for approval

## Intent

Quicksort is moving client invoicing from Qonto to Pennylane. From now on new invoices are drafted and issued in Pennylane, from the admin's Invoicing screen, exactly as they are with Qonto today (drafts built from the CRA, then validated and sent). Qonto stays connected, used less: its existing invoices keep syncing so open ones (unpaid, to cancel) are still tracked, and its bank credits keep feeding payment matching.

Success: next month's invoices are created from the CRA and finalized in Pennylane without leaving the admin; the Invoicing list shows Pennylane and Qonto invoices side by side, each labelled with where it lives; nothing about existing Qonto invoices breaks.

## Goals

- Connect a Pennylane company API token in Invoicing settings, next to the Qonto connection.
- Import Pennylane customer invoices into the `invoices` table (status, number, amounts, dates, lines), auto-linked to projects like Qonto ones.
- Create, edit and delete CRA drafts in Pennylane; finalize (issue) them; send them by email from Pennylane; mark them paid.
- A setting "issue new invoices with: Pennylane | Qonto" (default Pennylane once connected) decides where new drafts go.
- Link each sales client and each pricing line to a Pennylane customer / product, independently of its Qonto link.

## Non-goals

- Migrating historic Qonto invoices into Pennylane, or Pennylane's own bank reconciliation into ours.
- Creating Pennylane customers or products from the admin (they are created in Pennylane, then linked — same as Qonto today).
- Credit notes / cancelling a finalized Pennylane invoice from the admin (see "Cancel" below).
- Supplier invoices, quotes, subscriptions.
- Changing bank_transactions, freelancer invoices or the business plan (they keep reading Qonto).

## Anti-goals

- An invoice issued in the wrong tool, or issued twice (double finalize / double send).
- Qonto invoices getting their actions routed to Pennylane, or vice versa.
- Silently losing the Qonto sync or Qonto links when Pennylane is connected.

## Constraints

- Pennylane External API v2: `https://app.pennylane.com/api/external/v2`, company token created in Pennylane under Settings › Connectivity › Developers, scopes `customers:readonly`, `products:readonly`, `customer_invoices:all` (add `transactions:readonly` only if needed). Auth header format to confirm against the docs (expected `Authorization: Bearer <token>`).
- Cursor pagination (`limit` ≤ 100, `has_more`, `next_cursor`, filters re-sent each page). Rate limit 25 requests / 5 s per token; 429 carries `retry-after` → the adapter waits and retries.
- VAT rates are codes (`FR_200`, `FR_55`, `exempt`, `intracom_21`, export codes…), not decimals, and some clients are invoiced at 0% (EU reverse charge, outside the EU), where each code prints different legal wording. So the VAT code is never derived from a rate: each pricing line's Pennylane link stores the Pennylane product's VAT code (`invoicing_product_links.vat_code`, new column), set from the product when linked, and draft lines send that code. The decimal `vat_rate` is kept alongside for our own totals (from Pennylane's rate for that code; the drift check already flags a mismatch). An unknown code on import is kept raw.
- Customer invoices carry no payment date: `paidAt` comes from `GET /customer_invoices/{id}/payments` (latest payment date) when an invoice turns paid, else the sync time.
- `performance_period` is German-accounting only: the service period is not a structured field in Pennylane. We keep `period_month` locally (already the case) and write "Période : 1–30 novembre 2026" into `pdf_invoice_free_text`. On import, `periodStart` is null; month falls back to the issue date (already how `reconcile` behaves).
- `public_file_url` expires after 30 minutes: don't store it as `invoice_url`; the "open PDF" action fetches the invoice and redirects.
- Secrets stay encrypted in `invoicing_settings.encrypted_credentials` (AES with `INVOICING_AAD`), never sent to the browser.

## Approaches considered

- **A. Pennylane issues new invoices, Qonto kept read-mostly (chosen).** Both connected; one setting picks where new drafts go; every invoice's actions go to the provider it lives in. Fits "Pennylane from now, Qonto less" without losing open Qonto invoices.
- B. Provider chosen per client. More flexible, but adds a choice on every client and more chances to bill in the wrong tool; unneeded since Qonto is being phased out.
- C. Hard switch, Qonto frozen as history. Simplest, but open Qonto invoices would stop updating.

Mohamed picked A.

## Design

### Provider layer (`apps/admin/server/invoicing/`)

- New `pennylane.ts` implementing `InvoicingProvider`:
  - `listClients` → `GET /customers` (company: name, emails, vat_number, reg_no; individual: first+last name).
  - `listProducts` → `GET /products` (label, unit, price before tax, vat code → decimal).
  - `listInvoices` → `GET /customer_invoices?include=invoice_lines`, all pages, excluding credit notes, estimates, proformas and orders (filter `credit_note=false` and drop non-invoice statuses).
  - **Only invoices created in Pennylane's invoicing module are imported.** Checked 2026-12-11 in the Pennylane UI: of 122 customer invoices, 111 are copies Pennylane imported from Qonto (status "Incomplete", number suffixed "(Import)", e.g. `F-2026-140 (Import)`, plus a few receipts with no customer), and 11 were created in Pennylane (`F-2026-12-1`…`F-2026-12-11`, Teamwill, issued 2026-12-03, "Upcoming"). Importing the copies would double every Qonto invoice. The adapter drops imported documents — status `incomplete` and/or the API's import marker (builder: confirm which field the API exposes; do not rely on the "(Import)" suffix alone) — and never passes `include_invoices_created_from_ledger_entries`.
  - `getInvoice`, `createDraft` (`draft: true`, lines as product lines with `product_id` + overrides, `label`, `deadline`, `purchase_order_reference`, free text with period), `updateDraft` (PUT), `deleteDraft` (DELETE), `finalize`, `send` (Pennylane's send-by-email, its template, to the customer's emails; the existing Send/Resend flow is kept: a first Send is refused if `email_status` is already `sent`, a deliberate Resend after the existing confirmation goes through). `markPaid` throws (see Payments).
  - Status map: `draft`→draft; `upcoming`, `late`, `partially_paid`, `incomplete`→finalized; `paid`→paid; `cancelled`, `partially_cancelled`→canceled; `archived`→skipped on import.
  - `cancel` throws a `ProviderError` "Cancel this invoice in Pennylane with a credit note." (409). The UI hides Cancel for Pennylane invoices.
  - `listCredits` / `getCredit` are not offered by Pennylane: payment matching keeps using the Qonto provider's credits (below).
- `provider.ts`: add `readonly id: "qonto" | "pennylane"` and an optional capability flag `canCancel`.

### Settings and routing

- `invoicing_settings.options` gains `issue_with: "pennylane" | "qonto"`; credentials JSON gains `pennylaneToken`. `loadInvoicingSettings` returns both connections (`qonto: {configured…}`, `pennylane: {configured}`) and `issueWith`.
- `providerFromSettings` becomes `providers(settings)` → `{ qonto?: InvoicingProvider, pennylane?: InvoicingProvider }`, and a helper `providerFor(id)`.
- Routing rule: an existing invoice's actions go to `providerFor(row.provider)`. New CRA drafts go to `providerFor(settings.issueWith)`. Client/product link lookups filter by that same provider id.
- Settings screen: two cards, "Qonto" (as today) and "Pennylane" (token field, Test connection), plus the "Issue new invoices with" choice, enabled only for a connected provider.

### Data (one migration)

- `invoicing_client_links`: primary key becomes `(client_id, provider)` (keeps `unique(provider, provider_client_id)`).
- `invoicing_product_links`: primary key becomes `(project_id, pricing_line, provider)`; new nullable column `vat_code text` (Pennylane links only).
- `invoices` already has `provider` and `unique(provider, provider_invoice_id)`: no change. `invoicing_settings.provider` column is left as is (unused).

### Sync

- Refresh syncs every connected provider in turn; each provider's `reconcile` only sees existing rows of that provider (so a Qonto draft missing from Pennylane's list is never treated as removed). A failure in one provider is reported in the sync result without blocking the other.
- `lastSyncedAt` stays a single value (time of the last refresh).

### Payments

- The Qonto bank account is connected inside Pennylane (confirmed), so Pennylane matches payments to its own invoices. Pennylane invoices turn paid **only through sync**; `markPaid` is not called on them, to avoid double or unmatched bank lines in Pennylane's books.
- The Payments screen keeps suggesting Qonto credits against open **Qonto** invoices only; Pennylane invoices are left out of its candidates.

### UI

- A small provider tag (Qonto / Pennylane) on each invoice row and in the draft panel.
- Copy that says "Qonto" becomes provider-aware (`Link this client to Pennylane first.`, error messages, etc.).
- Client linking (`ServicePicker`, client link picker) works against the provider new invoices are issued with; a client's Qonto link stays visible read-only.

## Left to the builder

- Exact Pennylane endpoint bodies for update/finalize/send/mark-paid (confirm in the API reference) and the auth header.
- Retry/backoff details for 429s.
- How the provider tag looks; wording of messages.
- Test strategy: adapter unit tests with a fake fetch (mirroring the Qonto adapter tests), plus `tests/invoicing-api.test.mjs` cases for routing by provider.
