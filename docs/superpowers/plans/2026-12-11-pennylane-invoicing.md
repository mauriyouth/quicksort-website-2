# Pennylane Invoicing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Pennylane as a second invoicing provider that issues new invoices (CRA drafts → finalize → send), imports its own invoices, and runs side by side with Qonto, which stays connected for existing invoices and bank credits.

**Architecture:** A new `pennylane.ts` adapter implements the existing `InvoicingProvider` interface. Settings hold both connections plus `issue_with`. `LifecycleCtx.provider` becomes `provider(id?)`: an existing invoice's actions use the invoice's own `provider` column, while new drafts and link lookups use `issueWith`. Sync loops over every connected provider and scopes reconciliation to that provider's rows.

**Tech Stack:** TypeScript on Node (`--experimental-strip-types`), Vercel functions in `apps/admin/api`, Supabase Postgres + RLS, React admin (`@quicksort-sas/ui`), `node:test` with fake fetch / in-memory Supabase.

**Spec:** `docs/superpowers/specs/2026-12-11-pennylane-invoicing-design.md`

## Global Constraints

- Pennylane base URL `https://app.pennylane.com/api/external/v2`; company token; scopes `customers:readonly`, `products:readonly`, `customer_invoices:all`.
- Cursor pagination: `limit=100`, follow `next_cursor` while `has_more`; re-send `filter` on every page.
- Rate limit 25 requests / 5 s per token: on 429 wait `retry-after` seconds (fallback `ratelimit-reset`, else 5 s) and retry, max 3 retries, then `ProviderError`.
- Only invoices created in Pennylane's invoicing module are imported: drop imported documents (status `incomplete` and/or the API's import marker — confirm the field in the API reference; never rely on the "(Import)" suffix alone), credit notes, estimates, proformas, orders, `archived`. Never pass `include_invoices_created_from_ledger_entries`.
- The VAT code is never derived from a rate: Pennylane lines send the `vat_code` stored on the pricing line's Pennylane link.
- `public_file_url` expires after 30 minutes: never store it; fetch on open.
- Pennylane invoices are never marked paid from the admin (`markPaid` throws); they turn paid only through sync.
- Pennylane invoices cannot be cancelled from the admin: message `Cancel this invoice in Pennylane with a credit note.` (409).
- Secrets stay in `invoicing_settings.encrypted_credentials` (AAD `quicksort/invoicing/v1`) and never reach the browser.
- Existing Qonto behaviour, data and tests must keep passing unchanged except where a task says otherwise.

## Review Focus

1. **429 in the middle of a full Pennylane sync** → the adapter waits and the sync completes (Task 2 test `listInvoices retries after 429`).
2. **Pennylane token revoked while Qonto works** → Refresh still syncs Qonto and reports `Pennylane: <message>` (Task 5 test `one provider failing does not block the other`).
3. **Client linked in Qonto only, `issue_with = pennylane`** → creating a draft is blocked with `Link this client to Pennylane first.` and never sends the Qonto customer id to Pennylane (Task 4 test).
4. **Invoice already emailed from Pennylane's own UI** → first Send refused with 409 `This invoice was already sent.`; Resend goes through (Task 2 + Task 4 tests).
5. **Switching `issue_with` while Qonto drafts exist** → those drafts still validate in Qonto (Task 4 test `existing Qonto draft finalizes in Qonto when issuing with Pennylane`).

---

### Task 1: Migration — one link per provider, VAT codes

**Files:**
- Create: `supabase/migrations/20270102090000_invoicing_pennylane.sql`
- Modify: `tests/invoicing.sql` (append assertions before the final `rollback;`)

- [ ] **Step 1: Write the failing SQL assertions** in `tests/invoicing.sql`:

```sql
-- One link per client per provider.
insert into public.invoicing_client_links(client_id,provider,provider_client_id) values
 ('34000000-0000-4000-8000-000000000001','qonto','qc-1'),
 ('34000000-0000-4000-8000-000000000001','pennylane','pl-1');
select pg_temp.assert_true((select count(*)=2 from public.invoicing_client_links where client_id='34000000-0000-4000-8000-000000000001'),'client has a link per provider');
insert into public.invoicing_product_links(project_id,pricing_line,provider,provider_product_id,title,vat_code) values
 ('35000000-0000-4000-8000-000000000001','default','qonto','qp-1','Dev',null),
 ('35000000-0000-4000-8000-000000000001','default','pennylane','pp-1','Dev','FR_200');
select pg_temp.assert_true((select vat_code='FR_200' from public.invoicing_product_links where provider='pennylane'),'product link keeps its VAT code');
```

- [ ] **Step 2: Run, expect failure** — `node scripts/verify-hr-database.mjs` → FAIL (duplicate key on `invoicing_client_links_pkey` / column `vat_code` missing).
- [ ] **Step 3: Write the migration:** drop and re-create primary keys as `invoicing_client_links (client_id, provider)` and `invoicing_product_links (project_id, pricing_line, provider)`; `alter table invoicing_product_links add column vat_code text`; `alter table invoice_lines add column vat_code text`. Keep `unique(provider, provider_client_id)`.
- [ ] **Step 4: Run** `node scripts/verify-hr-database.mjs` → all assertions pass.
- [ ] **Step 5: Commit** `feat(invoicing): link clients and services per provider, store VAT codes`.

---

### Task 2: Pennylane adapter

**Files:**
- Modify: `apps/admin/server/invoicing/provider.ts`, `apps/admin/server/invoicing/qonto.ts` (add `id: "qonto"`, `canCancel: true`)
- Create: `apps/admin/server/invoicing/pennylane.ts`
- Test: `tests/invoicing-pennylane.test.mjs` (same `fakeFetch` / `json` helpers as `tests/invoicing-qonto.test.mjs`)

**Interfaces:**
- Produces in `provider.ts`:
  - `export type ProviderId = "qonto" | "pennylane"`
  - `InvoicingProvider` gains `readonly id: ProviderId; readonly canCancel: boolean`
  - `DraftLine` gains `vatCode?: string`; `ProviderProduct` gains `vatCode?: string`; `ProviderInvoice` gains `emailSent?: boolean`
- Produces in `pennylane.ts`:
  - `export type PennylaneConfig = { token: string }`
  - `export function createPennylaneProvider(config: PennylaneConfig, fetchImpl?: typeof fetch, sleep?: (ms: number) => Promise<void>): InvoicingProvider`
  - `export function vatRateForCode(code: string): string | null` — `FR_200→"0.2"`, `FR_100→"0.1"`, `FR_85→"0.085"`, `FR_55→"0.055"`, `FR_21→"0.021"`, zero-rate codes (`exempt` and the reverse-charge / export codes listed in Pennylane's `vat_rate` enum — confirm in the API reference) → `"0"`, anything else → `null`.

- [ ] **Step 1: Write failing tests:**
  - `createDraft posts a draft with product lines and the stored VAT code` — URL `https://app.pennylane.com/api/external/v2/customer_invoices`, `POST`, header `authorization: "Bearer <token>"` (confirm format), body has `draft: true`, `customer_id: "c1"`, `date`, `deadline`, `invoice_lines[0].vat_rate === "intracom_21"` when `vatCode` is `"intracom_21"`, `raw_currency_unit_price === "650.00"`, `pdf_invoice_free_text` contains `"Période : 1–30 septembre 2026"`, no `purchase_order_reference` when empty.
  - `createDraft refuses a line without vatCode` → `ProviderError` 422 `This service has no Pennylane VAT code. Link it again.`
  - `listInvoices pages with cursor and keeps only invoices created in Pennylane` — page 1 `{ items:[native, imported(status "incomplete"), creditNote], has_more:true, next_cursor:"c2" }`, page 2 `{ items:[archived], has_more:false }` → returns one invoice; second call URL contains `cursor=c2` and the same `filter`.
  - `listInvoices retries after 429` — queue `429 {retry-after:"1"}` then 200 → one result, `sleep` called with `1000`.
  - `maps statuses` — `upcoming|late|partially_paid → finalized`, `paid → paid`, `cancelled|partially_cancelled → canceled`, `draft → draft`; `invoiceUrl` is always `null`; `number` from `invoice_number`; `totalHt` = `currency_amount_before_tax`, `totalVat` = `currency_tax`, `totalTtc` = `currency_amount`.
  - `paid invoice gets paidAt from its latest payment` — `GET /customer_invoices/{id}/payments` returns two dates → latest one.
  - `send refuses when email_status is already sent` → `ProviderError` 409 `This invoice was already sent.`; `send` with `{ resend: true }` sends.
  - `cancel and markPaid throw 409` with the Global Constraints messages; `canCancel === false`.
  - `listClients maps company and individual customers` (individual → `"First Last"`).
  - `listProducts carries vatCode and vatRate` (`vatRate` from `vatRateForCode`, `null` code → product still listed with `vatRate: null`).
- [ ] **Step 2: Run** `node --experimental-strip-types --test tests/invoicing-pennylane.test.mjs` → FAIL (module not found).
- [ ] **Step 3: Implement** `pennylane.ts`. `send(id, message)` takes an extra optional `{ resend?: boolean }`; widen the interface signature to `send(id, message, opts?: { resend?: boolean })` (Qonto ignores `opts`). Before sending, `getInvoice` and refuse when `email_status === "sent"` and not resend. `deleteDraft` → `DELETE`, `updateDraft` → `PUT`, `finalize` → `PUT .../finalize`, send → `.../send_by_email` (confirm paths and bodies in the API reference). `listCredits`/`getCredit` throw `ProviderError("Pennylane has no bank credits here.", 501)`.
- [ ] **Step 4: Run** the Pennylane and Qonto adapter tests → PASS.
- [ ] **Step 5: Commit** `feat(invoicing): Pennylane provider adapter`.

---

### Task 3: Settings hold both connections

**Files:**
- Modify: `apps/admin/server/invoicing/settings.ts`, `apps/admin/api/invoicing.ts` (`save_settings`, `saveSettings` zod schema, `settings` resource)
- Test: `tests/invoicing-api.test.mjs`

**Interfaces:**
- `InvoicingSettings` becomes `{ issueWith: ProviderId; qonto: { login: string; iban: string; staging: boolean; configured: boolean }; pennylane: { configured: boolean }; dueDays: number; startMonth: string | null; lastSyncedAt: string | null }`. Remove `provider` and `hasSecret`.
- `Credentials = { secret: string | null; stagingToken: string | null; pennylaneToken: string | null }`
- `export function providersFromSettings(s: InvoicingSettings & Credentials, fetchImpl?: typeof fetch): Partial<Record<ProviderId, InvoicingProvider>>` (replaces `providerFromSettings`; `Deps.createProvider` becomes `createProviders`).
- `issueWith` defaults to `"pennylane"` when Pennylane is configured and `options.issue_with` is unset, else `"qonto"`.
- `save_settings` input adds `pennylaneToken?: string` and `issueWith: ProviderId`; a new token is tested with `listClients()` before saving; `issueWith` naming an unconfigured provider → 400 `Connect Pennylane first.` / `Connect Qonto first.`.

- [ ] **Step 1: Failing tests:** `settings never exposes the Pennylane token`; `save_settings tests and stores a Pennylane token`; `save_settings refuses issueWith pennylane without a token`; `issueWith defaults to pennylane once connected`.
- [ ] **Step 2: Run** `node --experimental-strip-types --test tests/invoicing-api.test.mjs` → new tests FAIL.
- [ ] **Step 3: Implement.** Keep reading old rows: credentials JSON without `pennylaneToken` → `null`.
- [ ] **Step 4: Run** the whole `pnpm test` → PASS (update existing tests that referenced `hasSecret` / `providerFromSettings`).
- [ ] **Step 5: Commit** `feat(invoicing): settings for Qonto and Pennylane side by side`.

---

### Task 4: Route every action to the right provider

**Files:**
- Modify: `apps/admin/server/invoicing/lifecycle.ts`, `apps/admin/server/invoicing/draft.ts`, `apps/admin/api/invoicing.ts`
- Test: `tests/invoicing-api.test.mjs`

**Interfaces:**
- `LifecycleCtx.provider: (id?: ProviderId) => InvoicingProvider` — no argument means `settings.issueWith`; an unconfigured id throws `HttpError("Connect <Name> in Invoicing settings first.", 409)`.
- `export const PROVIDER_NAMES: Record<ProviderId, string> = { qonto: "Qonto", pennylane: "Pennylane" }` in `provider.ts`.
- `ProductRef` gains `vat_code: string | null`; `buildDraftLines` copies it to `DraftLine.vatCode`; `lineRows` / `storedLine` persist and read `invoice_lines.vat_code`.
- Resources `provider-clients` and `provider-products` accept `?provider=` (default `issueWith`); `link_client` / `link_product` take `provider: ProviderId` (default `issueWith`) and upsert on `client_id,provider` / `project_id,pricing_line,provider`; unlinking deletes only that provider's row. `link_product` stores `vat_code` from `product.vatCode` and refuses a Pennylane product whose `vatRate` is `null`: 422 `Pennylane VAT code <code> isn't supported yet.`
- Rule for each existing-invoice action (`updateDraft`, `regenerateDraft`, `deleteDraft`, `finalizeInvoice`, `sendInvoice`, `cancelInvoice`, `invoiceDetail`): `ctx.provider(row.provider)`. `createDraft`: `ctx.provider()`, client/product links filtered on `provider = issueWith`, row `provider: issueWith`. `loadSources` filters both link tables on `issueWith`.
- `cancelInvoice` returns 409 with the Pennylane message when `!provider.canCancel`, without calling the provider.
- All user-facing "Qonto" strings in `lifecycle.ts` use `PROVIDER_NAMES[row.provider]` (or `issueWith` for new drafts), e.g. `Link this client to Pennylane first.`, `This client has no invoice email in Pennylane.`
- `invoices` rows returned to the UI already include `provider`; add a resource `invoice-pdf?id=` → `{ url: string | null }` from `ctx.provider(row.provider).getInvoice(...)` (Qonto: its stored `invoiceUrl`; Pennylane: fresh `public_file_url`, mapped to `invoiceUrl` only in `getInvoice`).

- [ ] **Step 1: Failing tests:**
  - `new draft goes to Pennylane with the Pennylane customer and VAT code` (client linked in both; Pennylane fake receives `clientId: "pl-1"`, line `vatCode: "FR_200"`; row `provider === "pennylane"`).
  - `client linked in Qonto only blocks a Pennylane draft` → 422 blocker message `Link this client to Pennylane first.`; Qonto and Pennylane fakes not called.
  - `existing Qonto draft finalizes in Qonto when issuing with Pennylane`.
  - `cancel on a Pennylane invoice returns 409 without calling Pennylane`.
  - `send of a Pennylane invoice already emailed returns 409; resend goes through`.
  - `link_client keeps the Qonto link when linking Pennylane`.
  - `invoice-pdf returns a fresh Pennylane URL`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm test` → PASS.
- [ ] **Step 5: Commit** `feat(invoicing): route invoice actions by provider, issue new drafts with the chosen one`.

---

### Task 5: Sync every connected provider

**Files:**
- Modify: `apps/admin/server/invoicing/lifecycle.ts` (`syncInvoices`, `storeImportedLines`, `listInvoices`)
- Test: `tests/invoicing-api.test.mjs`, `tests/invoicing-sync.test.mjs`

**Interfaces:**
- `syncInvoices(ctx): Promise<{ syncedAt: string; errors: string[] }>` — for each configured provider in order `qonto`, `pennylane`: read `existing` and client links filtered on that provider, `reconcile`, insert with `provider: id`, `storeImportedLines` keyed by `(provider, provider_invoice_id)`. A provider's failure becomes `"<Name>: <message>"` in `errors` and the next provider still runs. `last_synced_at` is written when at least one provider succeeded.
- `listInvoices` response keeps `syncError` as `errors.join(" · ") || null`.

- [ ] **Step 1: Failing tests:** `a Qonto draft absent from Pennylane's list is not removed`; `one provider failing does not block the other` (Pennylane fake throws `ProviderError("Unauthorized", 401)` → Qonto rows updated, `syncError === "Pennylane: Unauthorized"`); `imported Pennylane invoices are stored with provider pennylane and auto-linked by client link`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm test` → PASS.
- [ ] **Step 5: Commit** `feat(invoicing): refresh imports from Qonto and Pennylane`.

---

### Task 6: Payments stay on Qonto

**Files:**
- Modify: `apps/admin/server/invoicing/payments.ts`
- Test: `tests/invoicing-api.test.mjs`

**Interfaces:**
- `openInvoiceRows` adds `.eq("provider", "qonto")`; credits come from `ctx.provider("qonto")`. When Qonto isn't configured, `paymentsOverview` returns no suggestions and `note: "Connect Qonto to match bank payments."`.
- `markPaidFromCredit` on a non-Qonto invoice → 409 `Pennylane marks this invoice paid from its own bank matching. Refresh the invoices list.`

- [ ] **Step 1: Failing tests:** `payments never suggests Pennylane invoices`; `mark paid refuses a Pennylane invoice`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** `pnpm test` → PASS.
- [ ] **Step 5: Commit** `feat(invoicing): keep bank payment matching on Qonto invoices`.

---

### Task 7: Admin UI

**Files:**
- Modify: `apps/admin/src/sales/invoicing/types.ts`, `api.ts`, `InvoicingSettings.tsx`, `Invoicing.tsx`, `InvoiceDraftPanel.tsx`, `ServicePicker.tsx`, `Payments.tsx`, `ProjectInvoices.tsx`, `apps/admin/src/sales/Clients.tsx` (client link picker)
- Test: `pnpm typecheck` and a browser check (see `admin-visual-harness` memory: Playwright route swap, ~1155px)

**Interfaces:** consumes the settings shape from Task 3, `provider` on invoice rows, `invoice-pdf` resource and `provider` params from Task 4, `canCancel` (derive client-side: `row.provider === "qonto"`).

- [ ] **Step 1:** Settings: two cards ("Qonto" as today; "Pennylane" with a token field, saved token shown as `•••• connected`), and an "Issue new invoices with" choice where an unconfigured provider's option is disabled.
- [ ] **Step 2:** Invoice list and draft panel: a small `Qonto` / `Pennylane` tag per row; Cancel hidden on Pennylane invoices with the hint `Cancel in Pennylane with a credit note`; "Open PDF" calls `invoice-pdf` then opens the URL.
- [ ] **Step 3:** Client and service linking pick from the `issueWith` provider; an existing link to the other provider is shown read-only beside it.
- [ ] **Step 4:** Replace hard-coded "Qonto" copy in these files with the provider's name, except Payments (Qonto by design).
- [ ] **Step 5: Verify** `pnpm typecheck` passes and screenshots of Settings, Invoices list (both tags) and a Pennylane draft panel look right.
- [ ] **Step 6: Commit** `feat(admin): Pennylane in invoicing settings, lists and drafts`.

---

### Task 8: End-to-end check against the real Pennylane company (read-only first)

- [ ] **Step 1:** With a token holding the three scopes, run a Refresh in local dev; confirm the 11 `F-2026-12-x` invoices import as `pennylane` and none of the 111 `(Import)` copies appear (count of `provider='pennylane'` rows = native invoice count shown in Pennylane, excluding imports).
- [ ] **Step 2:** Ask Mohamed before creating any draft in Pennylane; if approved, create one CRA draft, check it in Pennylane's UI, then delete it from the admin.
- [ ] **Step 3:** Report results; no commit unless fixes were needed.
