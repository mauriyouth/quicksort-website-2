# Client Payment Matching Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Payments tab in Sales → Invoicing. It fetches recent Qonto credits live, suggests the open client invoice each one pays, and marks that invoice paid in Qonto with one click.

**Architecture:** Three parts. The `InvoicingProvider` gains three Qonto calls: list credits, read one credit, and mark an invoice paid. A pure matcher (`server/invoicing/payment-match.ts`) ranks invoice candidates for each credit. A small server module (`server/invoicing/payments.ts`) loads the data, runs the matcher and performs the confirmed mark-paid. `api/invoicing.ts` exposes these as a `payments` resource and a `mark_paid_from_credit` action. Nothing new is stored, apart from an `invoice_events` row of kind `marked_paid`.

**Tech Stack:** TypeScript (`node --experimental-strip-types`), `node:test`, Vercel functions, Supabase JS, React with `@quicksort-sas/ui`.

**Spec:** `docs/superpowers/specs/2026-11-16-client-payment-matching-design.md`

## Global Constraints

- Never mark an invoice paid without an explicit click. Nothing automatic.
- If Qonto fails or doesn't confirm `status = paid`, nothing changes locally.
- One credit pays exactly one invoice. No grouped or partial payments.
- No migration and no new table.
- Credit window: settled in the last **60 days**, at most **3 pages × 100** credits. When more exist, return `truncated: true`.
- Candidate rule: **exact** TTC amount in cents, and invoice `issue_date ≤ credit Paris day + 7 days`. No lower bound.
- Rank order: `reference` > `name` > `amount`. Within a rank, the oldest `due_date` comes first. A null `due_date` sorts last.
- Already paid by hand: a credit with no open candidate, and **exactly one** `paid` invoice with the same amount whose `paid_at` is within **±5 days**, is hidden.
- `paid_at` sent to Qonto = the credit's `settled_at` as a Europe/Paris day (`YYYY-MM-DD`).
- UI copy is in English, like the rest of the Invoicing page.
- Tests: `npm test` (it runs `node --experimental-strip-types --test tests/*.test.mjs`).

## Review Focus

1. **Double-click or two tabs marking the same credit twice.** The second `mark_paid_from_credit` must return 409 and must not call `markPaid`. The test is in Task 3.
2. **Invoice already paid in Qonto between page load and click** (local row still `finalized`). `markPaid` updating `paid_at` is acceptable. The row must end up `paid`, with exactly one event. The test is in Task 3.
3. **Qonto's `mark_as_paid` returns an empty or unexpected body.** Success must come from the re-read (`getInvoice`), not from the response. The test is in Task 3.
4. **Invoice numbers that are short or common substrings** (for example `"12"`) matching any label. Numbers shorter than 4 normalised characters never give `reference`. The test is in Task 2.
5. **Credit settled on 31 Oct 23:30 UTC** (already 1 Nov in Paris). The day used for the window and for `paid_at` must be the Paris day. The tests are in Tasks 2 and 3.

---

### Task 1: Qonto provider: credits and mark-as-paid

**Files:**
- Modify: `apps/admin/server/invoicing/provider.ts` (the `InvoicingProvider` interface and the new `Credit` type)
- Modify: `apps/admin/server/invoicing/qonto.ts` (`createQontoProvider`)
- Test: `tests/invoicing-qonto.test.mjs`

**Interfaces:**
- Produces, in `provider.ts`:
  ```ts
  export type Credit = { id: string; settledAt: string; amountCents: number; currency: string;
    counterparty: string; label: string; reference: string | null; note: string | null };
  // added to InvoicingProvider:
  listCredits(fromDay: string): Promise<{ credits: Credit[]; truncated: boolean }>;
  getCredit(id: string): Promise<Credit | null>;   // null unless side=credit and status=completed
  markPaid(id: string, paidAt: string): Promise<ProviderInvoice>;
  ```

- [ ] **Step 1: Write the failing tests** in `tests/invoicing-qonto.test.mjs`, using the existing `fakeFetch`/`json` helpers:
  - `listCredits queries completed credits since the day, newest first`: the first call's URL contains `/v2/transactions?`, `iban=FR7600000000000000000000000`, `side=credit`, `status%5B%5D=completed`, `settled_at_from=2026-09-17T00%3A00%3A00.000Z`, `sort_by=settled_at%3Adesc`, `per_page=100` and `current_page=1`. A transaction `{ id:"t1", amount_cents: 720000, settled_at:"2026-11-12T10:00:00Z", clean_counterparty_name:"TEAMWILL", label:"VIR F-2026-041", reference:"F-2026-041", note:null, currency:"EUR" }` maps to `{ id:"t1", settledAt:"2026-11-12T10:00:00Z", amountCents:720000, currency:"EUR", counterparty:"TEAMWILL", label:"VIR F-2026-041", reference:"F-2026-041", note:null }`. With `meta.next_page: null`, `truncated` is `false`.
  - `listCredits stops after 3 pages and reports truncation`: three responses each have `meta.next_page` set. Expect exactly 3 fetch calls and `truncated === true`.
  - `getCredit returns null for a debit or a pending credit`: `GET /v2/transactions/t1` returning `{ transaction: { side:"debit", status:"completed", ... } }` gives `null`. `side:"credit", status:"pending"` also gives `null`. `side:"credit", status:"completed"` gives the mapped `Credit`.
  - `markPaid posts paid_at`: the call is `POST …/v2/client_invoices/i1/mark_as_paid` with body `{"paid_at":"2026-11-12"}`. A response of `{ client_invoice: { id:"i1", status:"paid", ... } }` maps to a `ProviderInvoice` with `status: "paid"`.

- [ ] **Step 2: Run them to see them fail.** Run `node --experimental-strip-types --test tests/invoicing-qonto.test.mjs`. Expected: FAIL (`listCredits is not a function`).

- [ ] **Step 3: Implement the three methods in `createQontoProvider`.**
  - Map with a local `mapCredit(t)` that reads the same fields as `bank/qonto-transactions.ts#mapTransaction`. Don't import the bank module, which throws on rows with no date. Skip credits with no `settled_at`.
  - `listCredits` loops `current_page` 1..3 and sets `truncated = page === 3 && next_page != null`.
  - `markPaid` reuses the existing `one()` helper.

- [ ] **Step 4: Run the tests to see them pass.** Run `node --experimental-strip-types --test tests/invoicing-qonto.test.mjs`. Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add apps/admin/server/invoicing/provider.ts apps/admin/server/invoicing/qonto.ts tests/invoicing-qonto.test.mjs
  git commit -m "feat(invoicing): read Qonto credits and mark client invoices paid"
  ```

### Task 2: Pure matcher

**Files:**
- Create: `apps/admin/server/invoicing/payment-match.ts`
- Test: `tests/invoicing-payment-match.test.mjs`

**Interfaces:**
- Consumes: `Credit` (Task 1); `nameMatches(counterparty, candidates)` from `apps/admin/server/freelancer-invoices/match.ts`.
- Produces:
  ```ts
  export type MatchInvoice = { id: string; number: string | null; status: "finalized" | "paid";
    totalTtcCents: number; issueDate: string | null; dueDate: string | null; paidAt: string | null;
    names: string[] };                       // payer names: billed client, Qonto client, end client, intermediary
  export type Why = "reference" | "name" | "amount";
  export type Candidate = { invoiceId: string; why: Why };
  export type CreditMatch = { credit: Credit; candidates: Candidate[] };   // candidates[0] = top suggestion
  export function parisDay(iso: string): string;                          // "YYYY-MM-DD" in Europe/Paris
  export function matchCredits(credits: Credit[], invoices: MatchInvoice[], usedCreditIds: Set<string>):
    { matched: CreditMatch[]; unmatched: Credit[] };
  ```
  `matched` and `unmatched` are both ordered newest credit first. Hidden credits (used, or already paid by hand) appear in neither.

- [ ] **Step 1: Write the failing tests.** Use builders `credit(o)` and `inv(o)`, with defaults `amountCents: 720000`, `totalTtcCents: 720000`, `status: "finalized"`, `issueDate: "2026-10-31"`, `dueDate: "2026-11-30"`, `names: ["Teamwill"]` and `settledAt: "2026-11-12T10:00:00Z"`.
  - `invoice number in the label ranks reference`: label `"VIR F 2026/041 OCT"` with number `"F-2026-041"` gives `why: "reference"`, ranked above a `name` candidate with the same amount.
  - `numbers shorter than 4 characters never rank reference`: number `"12"` with label `"VIR 12"` gives `"name"` (or `"amount"` when the counterparty doesn't match).
  - `counterparty matching any payer name ranks name`: counterparty `"TEAMWILL SAS"` with `names: ["BNP Paribas", "Teamwill"]` gives `"name"`.
  - `amount must match to the cent`: 720001 vs 720000 gives no candidate, so the credit is in `unmatched`.
  - `invoice issued more than 7 days after the credit is not a candidate`: settled `2026-11-12`, issue `2026-11-20` gives no candidate; issue `2026-11-19` gives one.
  - `Paris day is used`: `parisDay("2026-10-31T23:30:00Z") === "2026-11-01"`. A credit settled at that instant, with an invoice issued `2026-11-08`, is a candidate.
  - `oldest due date first within a rank`: two `amount` candidates due `2026-11-30` and `2026-10-31` are returned October first.
  - `an invoice is the top suggestion of only one credit, oldest credit first`: two credits of the same amount (Nov 5 and Nov 12) and one invoice. The Nov 5 credit's `candidates[0]` is the invoice. The Nov 12 credit still lists it, as its only candidate. (Unclaimed candidates come first; claimed ones follow in rank order.)
  - `used credits are dropped`: a credit whose id is in `usedCreditIds` appears in neither list.
  - `credit already paid by hand is hidden`: no open candidate, plus one `paid` invoice with the same amount and `paidAt: "2026-11-09"` (3 days off), gives neither list. With two such paid invoices, or with `paidAt` 6 days off, the credit goes to `unmatched`.

- [ ] **Step 2: Run them to see them fail.** Run `node --experimental-strip-types --test tests/invoicing-payment-match.test.mjs`. Expected: FAIL (module not found).

- [ ] **Step 3: Implement `matchCredits`.**
  - Reference normalisation: uppercase, strip `[\s\-/_.]`. Compare against the label, reference and note, each normalised the same way.
  - Process credits oldest first to assign the top suggestion, then return them newest first.

- [ ] **Step 4: Run the tests to see them pass.** Same command. Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add apps/admin/server/invoicing/payment-match.ts tests/invoicing-payment-match.test.mjs
  git commit -m "feat(invoicing): match Qonto credits to open client invoices"
  ```

### Task 3: Server: payments overview and mark-paid action

**Files:**
- Create: `apps/admin/server/invoicing/payments.ts`
- Modify: `apps/admin/server/invoicing/lifecycle.ts`: export the existing `confirmed`, `record`, `loadInvoice`, `updateInvoice` and `totalsPatch` helpers. They're currently module-private.
- Modify: `apps/admin/api/invoicing.ts`: add the `payments` resource and the `mark_paid_from_credit` action (zod: `{ action: literal, invoiceId: string 1..100, creditId: string 1..200 }`).
- Test: `tests/invoicing-api.test.mjs`. Extend the fixture's fake provider with `listCredits`, `getCredit` and `markPaid` defaults.

**Interfaces:**
- Consumes: Task 1's provider methods; Task 2's `matchCredits`, `parisDay` and `MatchInvoice`.
- Produces:
  ```ts
  export type PaymentInvoice = { id: string; number: string | null; clientName: string; totalTtc: string;
    issueDate: string | null; dueDate: string | null };
  export type PaymentsResponse = {
    matched: { credit: Credit; candidates: (Candidate & { invoice: PaymentInvoice })[] }[];
    unmatched: Credit[];
    openInvoices: PaymentInvoice[];          // every open invoice, for manual linking
    truncated: boolean;
    windowStart: string;                     // YYYY-MM-DD
  };
  export async function paymentsOverview(ctx: LifecycleCtx): Promise<PaymentsResponse>;
  export async function markPaidFromCredit(ctx: LifecycleCtx, input: { invoiceId: string; creditId: string }): Promise<Result>;
  ```
  `clientName` is the billed client's name, followed by ` via <intermediary>` when the project has an intermediary that differs from the end client.

- [ ] **Step 1: Write the failing tests** in `tests/invoicing-api.test.mjs`. Fixture invoice: `inv-1` finalized, `total_ttc: 7200`, `number: "F-2026-041"`, `issue_date: "2026-10-31"`. Fixture credit: `t1`, 720000 cents, settled `2026-11-12T10:00:00Z`, counterparty `"Acme"`.
  - `payments lists credits with ranked candidates`: `GET resource=payments` returns 200. `matched[0].candidates[0]` is `{ invoiceId:"inv-1", why:"name", invoice:{ number:"F-2026-041", clientName:"Acme", … } }`. `windowStart` is 60 days before the fixture's `now` (2026-10-28), so `"2026-08-29"`, and `listCredits` was called with it.
  - `payments skips credits already used in a marked_paid event`: `invoice_events` holds `{ kind:"marked_paid", detail:{ creditId:"t1" } }`, so `t1` is in neither list.
  - `mark_paid_from_credit marks paid in Qonto and records the credit`: returns 200. `markPaid` was called with `("q-1", "2026-11-12")`. The row has `status: "paid"` and `paid_at` starting with `"2026-11-12"`. There's one `invoice_events` row `{ kind:"marked_paid", detail:{ creditId:"t1", paidAt:"2026-11-12", counterparty:"Acme", amount:"7200.00" } }`.
  - `Paris day is sent`: a credit settled `2026-10-31T23:30:00Z` sends `paidAt` `"2026-11-01"`.
  - `success comes from the re-read`: `markPaid` returns `remoteInvoice({ status:"finalized" })` and `getInvoice` returns `status:"paid"`, so the result is 200 and the row is paid.
  - `Qonto error changes nothing`: `markPaid` throws `ProviderError("nope", 422)` and `getInvoice` returns `finalized`. The result is 502, the row is still `finalized`, and there's no event.
  - `invoice not finalized is 409`: for a row with `status: "paid"` or `"draft"`, the result is 409 and `markPaid` is not called.
  - `credit already used is 409`: an existing `marked_paid` event names `t1`. The result is 409 and `markPaid` is not called.
  - `credit amount must equal the invoice TTC`: `getCredit` returns 700000 cents. The result is 409 with error `"The payment amount does not match this invoice."` and no `markPaid` call.
  - `unknown or non-completed credit is 404`: `getCredit` returns `null`. The result is 404 with `"Payment not found in Qonto."`.

  (The spec's "Mark as paid anyway" for amounts that differ is dropped. The server requires an exact amount, which matches the "one transfer = one invoice" decision. Manual linking still requires an exact amount.)

- [ ] **Step 2: Run them to see them fail.** Run `node --experimental-strip-types --test tests/invoicing-api.test.mjs`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement `paymentsOverview`.**
  - Window start: `parisDay(now − 60 days)`.
  - Load `invoices` with status in `finalized` or `paid`, `ignored = false`.
  - Load `sales_clients`, `invoicing_client_links`, the projects' `client_id` and `intermediary_client_id`, and the `invoice_events` rows with `kind = 'marked_paid'` (collect `detail.creditId`).
  - Build each `MatchInvoice.names` from the billed client's name, the link's `provider_client_name`, and the project's end-client and intermediary names.
  - Call `provider().listCredits(windowStart)`, then `matchCredits`.

- [ ] **Step 4: Implement `markPaidFromCredit`**, in the order the spec gives:
  1. Load the invoice and require `finalized`.
  2. `getCredit`: `null` gives 404.
  3. The amount must equal `cents(total_ttc)`.
  4. Return 409 if any `marked_paid` event already uses this credit.
  5. Call `confirmed(() => p.markPaid(id, day), () => p.getInvoice(id), r => r.status === "paid", "Qonto did not confirm the payment. Refresh the invoices list before trying again.")`.
  6. `updateInvoice` with `{ status:"paid", paid_at: remote.paidAt ?? day }`.
  7. `record(ctx, id, "marked_paid", {...}, warnings)`.

  Return `{ status: 200, body: withWarnings({ invoice }, warnings) }`. Then wire the resource and the action in `api/invoicing.ts`.

- [ ] **Step 5: Run all the tests to see them pass.** Run `npm test`. Expected: PASS, with no regressions in the existing invoicing tests.

- [ ] **Step 6: Commit**
  ```bash
  git add apps/admin/server/invoicing/payments.ts apps/admin/server/invoicing/lifecycle.ts apps/admin/api/invoicing.ts tests/invoicing-api.test.mjs
  git commit -m "feat(invoicing): payments resource and mark_paid_from_credit action"
  ```

### Task 4: Payments tab UI

**Files:**
- Create: `apps/admin/src/sales/invoicing/Payments.tsx`
- Modify: `apps/admin/src/sales/invoicing/Invoicing.tsx`. Add `"payments"` to `Tab`, `TAB_PATHS` (`${BASE}/payments`), the tab resolver near line 85, and the tab list near line 334 (label "Payments"; count = `matched.length` once loaded). Render `<Payments api={api} />` when `tab === "payments"`.
- Modify: `apps/admin/src/sales/invoicing/types.ts` with the `PaymentsResponse` mirror types.

**Interfaces:**
- Consumes: `GET ?resource=payments` → `PaymentsResponse`; `POST { action:"mark_paid_from_credit", invoiceId, creditId }` (Task 3); `useInvoicingApi` / `errorText` from `./api.ts`; `SearchCombobox` from `apps/admin/src/SearchCombobox.tsx`.
- Produces: `export function Payments({ api }: { api: InvoicingApi }): JSX.Element`.

- [ ] **Step 1: Build the component.** Each credit in `matched` is a row in a `Card`, laid out as in the spec mock:
  - Line 1: day/month · counterparty · label, with the `+amount` aligned right.
  - Line 2: the current candidate, showing number · clientName · due date, with a `why` chip ("reference" / "payer name" / "amount only — check the payer").
  - Buttons: **Mark invoice as paid** (primary) and **Not this one** (ghost). "Not this one" moves to the next candidate in local state. When none remain, it shows the manual combobox.
  - "Also possible (n) ▾" lists the remaining candidates. Each one has its own "Mark as paid" button.
  - A collapsed "No matching invoice (n)" section lists the `unmatched` credits. Each has a "Link to an invoice…" `SearchCombobox` over `openInvoices`, filtered to the same TTC, then a "Mark invoice as paid" button. When nothing has the same amount, the combobox is replaced by the text "No open invoice for this amount."
  - Header: "Payments received since {windowStart}" with a **Refresh** button that reloads. When `truncated` is set, a muted note reads "Showing the latest 300 payments."
  - On success: the row is removed, followed by the toast "{number} marked as paid in Qonto." On error: a toast with `errorText(e)`, and the row stays. While a request is in flight, the buttons are disabled.

- [ ] **Step 2: Type-check and build.** Run `pnpm --filter admin build` (or the admin package's `build` script). Expected: exit code 0.

- [ ] **Step 3: Check the page visually.** Follow the admin visual harness: a Playwright route swap that stubs `/api/invoicing?resource=payments` with the Task 3 fixture shape, at ~1155px width. Expected: the matched row, the chip, both buttons, and the collapsed unmatched section all render, with no console errors.

- [ ] **Step 4: Commit**
  ```bash
  git add apps/admin/src/sales/invoicing/Payments.tsx apps/admin/src/sales/invoicing/Invoicing.tsx apps/admin/src/sales/invoicing/types.ts
  git commit -m "feat(invoicing): Payments tab to mark client invoices paid from Qonto credits"
  ```
