# CRA validation: team overview, lock, and invoicing gate

Date: 2026-12-22 · Status: approved 2026-12-22, built on feat/cra-validation

## Intent

Today a consultant's CRA (monthly timesheet) goes straight to invoicing: as soon
as days are saved on a régie project, the month appears in Sales → Invoicing →
To invoice. Nobody signs off on it, and admins/HR can only look at CRAs one
person at a time from the person page.

Mohamed wants an admin/HR sign-off between the two: **a CRA is invoiced only
once it has been validated**, validation locks it for the consultant, and there
is one page showing the whole team's CRAs for a month so validating is quick.

## Goals

- One page listing every consultant's CRA for a month with its state, and a
  way to validate each (or all complete ones at once).
- A validated CRA cannot be edited by the consultant.
- Invoicing refuses a consultant-month whose CRA is not validated, in the
  server and not only in the UI.
- An admin/HR can un-validate to reopen a CRA.
- HR Overview shows the current month's CRA state at a glance: who is
  validated, who is still to validate, in progress or missing.

## Non-goals

- No "submit" step for consultants (approach B, not chosen; can be added later).
- No change to how CRAs are filled in, or to the existing invoiced lock.
- No notifications/emails on validation.

## Anti-goals

- Blocking invoices that already exist: drafts, finalized and paid invoices
  created before this ships keep working as they do.
- A gate that only the UI enforces: `createDraft` must refuse too.

## Approaches (picked: A)

- **A. Validated status + team overview page (picked).** Status on the CRA
  month, a new Timesheets page, lock for consultants, a new invoicing blocker.
- B. A plus a consultant "Submit" step (in progress → submitted → validated).
  More signal about when a consultant is done, but one more step and status.
  Not now.
- C. Validate from the Invoicing page only. Least work, but invoicing rows are
  per project while a CRA covers the whole month, HR can't reach Invoicing
  (admin-only), and there is no team overview.

## How it works today (for the builder)

- `cra_months(employee_id, month, version, updated_by, updated_at)` + `cra_entries`
  (`supabase/migrations/20261015090000_employee_cra.sql`, half days in
  `20261027090000_cra_half_days.sql`).
- `cra_month_snapshot` / `cra_save_month` latest definitions are in
  `20261119090000_client_invoicing.sql`. Save already refuses non-admin/HR when
  `private.cra_invoiced(...)` (a finalized/paid invoice exists).
- Access: `private.cra_access(employee)` = HR operator or the linked consultant.
  Validators = `private.is_admin() or private.hr_operator()`.
- UI: `apps/admin/src/cra/CraScreen.tsx` (audience `admin` from the person page
  `/hr/people/:id/cra/...`, `employee` from the portal). `/hr/cra/*` currently
  redirects to `/hr/people` (`App.tsx:600`).
- Invoicing: rows built in `apps/admin/server/invoicing/month.ts`
  (`toInvoiceRows`, blockers + `cra_incomplete` warning), drafts created in
  `lifecycle.ts` `createDraft`, labels in `src/sales/invoicing/format.ts`.

## Design

### Data

- `cra_months` gets `validated_at timestamptz null` and
  `validated_by uuid null references profiles(id)`.
- `public.cra_validate_month(target_employee, target_month, expected_version)`:
  admin or HR only; the CRA month must exist; `expected_version` must match
  (so a validator never signs off on a version they did not see); sets
  `validated_at = now()`, `validated_by = actor`. Returns the snapshot.
- `public.cra_unvalidate_month(target_employee, target_month)`: admin or HR
  only; clears both columns. Returns the snapshot.
- `cra_month_snapshot` adds `validated_at` and `validated_by` (email).
- `cra_save_month`: a consultant (not admin/HR) is refused when the month is
  validated: "This CRA has been validated and is locked. Ask an admin or HR to
  reopen it." Admin/HR may still save a validated month, and it **stays
  validated** (they are the validators; invoicing already flags drafts whose
  CRA changed after creation via `craChanged`). *Builder's/Claude's call,
  flagged for Mohamed.*
- Validation is allowed even when working days are unfilled (the overview
  warns); "Validate all" only takes complete CRAs. *Claude's call.*
- Backfill: months that already have a finalized or paid invoice are marked
  validated (`validated_at` = migration time, `validated_by` null) so history
  reads correctly and the consultant lock is unchanged for them. *Claude's call.*
- A team read for the overview: an admin/HR-only RPC returning, for the month,
  every employee whose employment overlaps it (name, role, person_id,
  employment dates), their `cra_months` row and entries. Completeness
  (unfilled working days) is computed in TS with the same rule as
  `missingWorkingDays` in `month.ts` (French holidays live in TS); move that
  helper somewhere both the server and the page can import.

### Timesheets page (HR → "Timesheets", fr "CRA")

Route `/hr/cra/:yyyy/:mm` (replaces the redirect); defaults to the previous
month like Invoicing. Visible to admins and HR.

```
CRA · ‹ November 2026 ›                     [Validate all complete (6)]
Filter: All · To validate · Validated · Missing

Consultant        Projects                 Leave   Unfilled  Status
Alice Martin      BNP (Teamwill) 19 d      1 d     —         Complete      [Open] [Validate]
Karim B.          Engie 15 d               —       5 days    In progress   [Open] [Validate]
Sophie L.         —                        —       20 days   Missing       [Open]
Tom R.            SG 20 d                  —       —         ✓ Validated by hr@ · 3 Dec  [Open] [Reopen]
```

- Status: *Missing* (no CRA row or no entries), *In progress* (unfilled working
  days), *Complete* (none unfilled), *Validated* (who, when).
- Open → the person's CRA tab for that month (`/hr/people/:personId/cra/yyyy/mm`).
- Validate / Reopen call the RPCs with the row's version; a version conflict
  reloads the month with a message.

### HR Overview panel

A "CRA · {current month}" section on HR → Overview (`Overview` in
`apps/admin/src/hr/HrWorkspace.tsx`), visible to admins and HR, so the
month's state is seen without opening the CRA page.

```
CRA · December 2026                                   [Open CRA page]
6 validated · 3 to validate · 2 in progress · 1 missing
Karim B.      In progress · 5 days unfilled        [Open]
Sophie L.     Missing                              [Open]
Alice Martin  Complete · to validate               [Validate]
…
```

- Month: the **current** month (Mohamed's ask), unlike the CRA page, which
  defaults to the previous one. The link opens `/hr/cra/yyyy/mm` for that month.
- Same statuses and data as the CRA page (same team-read RPC and
  completeness helper, no second rule).
- A counts line, then a `Queue` of everyone **not validated**, ordered
  Missing → In progress → Complete; at most 8 rows, the rest behind the link.
  Validated people only count in the summary.
- Row action: *Validate* for Complete rows (same RPC and version check as the
  CRA page), *Open* (the person's CRA tab) otherwise.
- All validated → an empty state "Every CRA for {month} is validated."
- For the current month, "In progress" counts unfilled working days up to
  today only, so a CRA filled to date reads as complete-so-far rather than
  missing the rest of the month. *Claude's call.*

### CRA screen

- Admin/HR audience: a "Validated by X on date" badge with Validate / Reopen
  buttons, so validation also works from the person page.
- Consultant audience: when validated, the grid is read-only with a notice
  "Validated on {date}. Ask an admin or HR to reopen it." (same pattern as the
  invoiced lock).

### Invoicing

- `cra_months` read in `loadSources` includes `validated_at`.
- `toInvoiceRows` adds a blocker `cra_not_validated` when the CRA month is not
  validated; label "Validate the CRA first", linking to the Timesheets page for
  that month.
- `createDraft` refuses with 422 + `blocker: "cra_not_validated"`.
- Existing invoices, finalize, sync, payments: unchanged.

## Constraints

- Applying the migration to the Supabase project is a production write:
  Mohamed confirms before `supabase db push`.
- Work on a branch, not `main` (pushing `main` deploys the live site).
- French translations for every new string (`src/i18n/fr/*`).

## Left to the builder

- Exact component structure of the page, table styling (follow existing
  `@quicksort-sas/ui` pages, e.g. Invoicing).
- Where the shared completeness helper lives.
- Tests: unit tests for the new blocker in `month.ts` and the completeness
  helper; an SQL-level check that a consultant save on a validated month is
  refused; extend the existing Playwright specs where they cover CRA.
