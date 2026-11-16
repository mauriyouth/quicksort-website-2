# Client payments from Qonto → mark client invoices as paid

Date: 2026-11-16 · Status: draft, awaiting approval

## Intent

When a client, or an intermediary such as Teamwill, MC2I or Softeam, pays
a client invoice, Qonto leaves the invoice "unpaid". Mohamed marks each one
paid by hand in Qonto today. The admin should fetch Qonto's recent incoming
payments, suggest which open invoice each one settles, and offer a one-click
button that marks the invoice paid **in Qonto**. The existing invoicing sync
then brings that status back into our data.

## Goals

- When the Payments tab opens, fetch recent Qonto **credits** (incoming
  payments) live.
- Suggest, for each credit, the open client invoice it most likely pays,
  best guess first.
- Add a button that marks the invoice paid in Qonto, dated with the day the
  payment settled.
- Let him link a credit with no good suggestion to any open invoice by hand.

## Non-goals

- Grouped transfers covering several invoices, and partial payments.
  Mohamed: "mostly one transfer per invoice, handle only one transfer per
  invoice".
- Storing credits, or new tables. Mohamed picked "fetch live, store
  nothing".
- Marking an invoice paid with no bank payment behind it, or unmarking it
  as paid. Both can still be done in Qonto.
- Freelancer invoices, which already have debit matching.
- Changes to the debit sync, the classifier or the business plan.

## Anti-goals

- **Never mark an invoice paid without an explicit click.** No
  auto-confirmation, even for a perfect match.
- Our data never says "paid" when Qonto doesn't. If the Qonto call fails or
  isn't confirmed, nothing changes locally.

## Constraints and existing code

- Qonto client: `qontoRequest` in `apps/admin/server/invoicing/qonto.ts`.
  The transactions call and its mapping are in
  `apps/admin/server/bank/qonto-transactions.ts` (`listDebitsSince`, which
  uses `side: "debit"`). The account is `iban` from the invoicing settings.
- Client invoices: the `invoices` table (`status` draft/finalized/paid/
  canceled, `total_ttc` numeric, `billed_client_id`, `provider_client_id`,
  `project_id`, `paid_at`, `ignored`). Its audit log is `invoice_events`
  (`kind`, `detail jsonb`). Client links are in `invoicing_client_links`
  (`provider_client_name`). `sales_projects` has `client_id` and
  `intermediary_client_id`.
- Qonto endpoint, from Qonto's API reference:
  `POST /v2/client_invoices/{id}/mark_as_paid` with body
  `{ "paid_at": "YYYY-MM-DD" }`. The same API key already finalizes, sends
  and cancels invoices.
- This page's UI is in English ("To invoice", "Invoices", "Unassigned").
- Qonto's transaction list is paged at 100 per page. Every request has a
  30-second timeout.

## Approaches considered

- A. Store credits in a `bank_credits` table filled by the cron, and keep
  dismissals and confirmations. This gives history and lasting dismissals,
  but needs a migration and sync code.
- **B. Fetch live, store nothing (chosen by Mohamed).** No migration. Each
  load costs a few Qonto calls, and a dismissal only lasts until the page
  is reloaded.
- (Rejected) Put credits into `bank_transactions`. That would break the
  business plan actuals and the classifier, which assume debits only.

## Design

### Fetching credits

- Add `listCredits({ from, page })` next to `listDebitsSince`, with
  `side: "credit"`, `status: completed`, `settled_at_from = today − 60
  days` and `sort_by: settled_at:desc`. It reuses `mapTransaction`. It
  reads up to 3 pages (300 credits); beyond that the response carries
  `truncated: true` and the UI says so.
- The 60-day window is my call. It covers usual payment terms (30 to 45
  days) plus some slack.

### What counts as "already used"

No new tables. When the button is clicked, the `invoice_events` row
(`kind = 'marked_paid'`, `detail.creditId`) records which credit paid which
invoice. Credits named in those events are left out of the tab.

**Already paid by hand** *(my call)*: a credit with no open candidate is
hidden when exactly one already-`paid` invoice has the same amount and a
`paid_at` within ±5 days of the credit. Those are payments he already
handled in Qonto. Credits with no candidate at all, paid or open, are
listed under a collapsed "No matching invoice (n)" section. They cover VAT
refunds, capital, interest and the like, so they don't crowd the main list
and he never has to hide them by hand.

### Matching (pure function, `apps/admin/server/invoicing/payment-match.ts`)

Open invoices are those with `status = 'finalized'`, `ignored = false` and
`total_ttc > 0`.

The candidates for a credit are the open invoices with **exactly the same
incl.-VAT amount** (in cents) and an issue date no later than 7 days after
the credit settled. There is no lower bound, because clients pay late. Each
candidate gets one reason, ranked from strongest to weakest:

1. **reference**: the invoice number appears in the credit's label,
   reference or note. Numbers are compared case-insensitively, with spaces,
   dashes and slashes ignored, and must not run into a following digit
   ("F20261" is not found in "F202610").
2. **name**: the credit's counterparty matches the billed client, its Qonto
   client name, or the linked project's end client or intermediary. This
   reuses `nameMatches` from `server/freelancer-invoices/match.ts`.
3. **amount**: only the amount matches. The UI labels it "amount matches,
   check the payer".

Within a rank, the invoice with the oldest due date comes first, which is
how recurring same-amount invoices are usually settled. An invoice can be
the top suggestion for at most one credit. Credits claim their top invoice
in passes by rank: every reference match first, then name, then amount,
the oldest credit first within a pass, so a credit naming an invoice by
its number wins it over an older amount-only credit. Each credit lists its
own top invoice, then unclaimed candidates, then those claimed by other
credits ("also possible"). When every candidate is claimed by another
credit, `topClaimed` is set and the UI offers them only as alternatives.

Output: `{ credit, candidates: { invoiceId, why }[], topClaimed }[]`.

### API (`apps/admin/api/invoicing.ts`)

- `GET resource=payments` fetches the credits live, loads the open and
  recently paid invoices plus the `marked_paid` events, and runs the
  matcher. It returns `{ credits: [...with suggestions], unmatched: [...],
  openInvoices: [...for manual linking], truncated }`. If Qonto isn't
  connected, it returns the existing "Connect Qonto" error.
- `POST mark_paid_from_credit { invoiceId, creditId }`:
  1. Load the invoice and require `status = 'finalized'`.
  2. Re-read the credit from Qonto (`GET /v2/transactions/{id}`). It must be
     a completed credit whose amount equals `total_ttc`, or whatever
     amount the user confirmed when linking by hand (see UI). The settled
     day in Europe/Paris becomes `paid_at`.
  3. Require that no `marked_paid` event already uses this credit (409
     otherwise).
  4. Call Qonto `mark_as_paid`. Then read the invoice back and require
     `status = paid`, following the confirm-against-provider pattern of
     `cancelInvoice`.
  5. Update the row (`status = 'paid'`, `paid_at`) and insert the
     `invoice_events` row `marked_paid` with
     `{ creditId, paidAt, counterparty, amount }`.
- Add `markPaid(id, paidAt)` to `InvoicingProvider` and the Qonto provider.

### UI (Sales → Invoicing → new **Payments** tab, after "Unassigned")

```
Payments received in the last 60 days                [Refresh]

12 Nov · TEAMWILL · "VIR F-2026-041 OCT"            +7 200,00 €
   → F-2026-041 · BNP via Teamwill · due 15 Nov      reference
     [Mark invoice as paid]  [Not this one]
   Also possible (1) ▾

▸ No matching invoice (4)
```

- **Not this one** hides that suggestion and moves on to the next candidate
  until the page reloads, since nothing is stored.
- With no candidate, a "Link to an invoice…" combobox (`SearchCombobox`)
  lists the open invoices. If the amounts differ, the button reads "Mark
  as paid anyway (amounts differ by X €)".
- After a successful click, the row disappears with a toast:
  "F-2026-041 marked as paid in Qonto." On error, an error toast appears
  and nothing changes.

### Tests

- Matcher unit tests: reference beats name beats amount; the amount must
  match exactly; the date window; one top suggestion per invoice; credits
  already used through events; hiding credits already paid by hand.
- Handler tests for `mark_paid_from_credit`:
  - happy path;
  - a Qonto error leaves nothing changed locally;
  - Qonto not confirming the paid status → 409;
  - invoice no longer finalized → 409;
  - credit already used → 409.
- Credit fetching: the query parameters and the 3-page cap.

## Left to the builder

File and component layout, exact copy and empty states.
