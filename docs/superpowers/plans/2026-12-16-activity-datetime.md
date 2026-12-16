# Dating client activities — plan

Spec: `docs/superpowers/specs/2026-12-16-activity-datetime-design.md`

- [x] 1. `apps/admin/src/sales/activity-time.ts` (pure helpers) with
      `tests/activity-time.test.mjs`: local date/time to ISO, untouched = now,
      past only, soonest upcoming, last-contact date raised on load.
- [x] 2. `data.ts`: `logActivity` takes `created_at`, never bumps for a future
      activity nor moves a timestamp backwards, and returns success so a failed
      save keeps the typed text. `loadSalesData` raises the last-contact dates.
- [x] 3. `ActivityWhenField.tsx` (DateField + time input) in both composers.
- [x] 4. Readers: "Last activity" KPI, dashboard "Recent activity", contact
      "next" activity, contact history (time and upcoming marker).
- [x] 5. Unit tests, typecheck, check in a real browser.
