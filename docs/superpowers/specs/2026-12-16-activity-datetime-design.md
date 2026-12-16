# Dating client activities — design

Approved by Mohamed on 2026-12-16.

**Intent.** Record when a call or meeting with a client took place, or will take
place. Today the composer always stamps the moment "Log" is clicked, although
the client page already renders "Upcoming" and "Next meeting".

## Behaviour

- The activity composers on the client page and the contact sheet get a date and
  a time, prefilled with now, editable to the past or the future.
- If the date and time are left untouched, the activity is stamped at submit time.
- A future activity shows under "Upcoming" / "Next meeting" and does not count as
  a last contact: `last_activity_at` and `last_contact_at` stay as they are.
- A past activity is filed at its real date and never moves those two
  timestamps backwards.
- The "Last activity" KPI and the dashboard's "Recent activity" ignore future
  activities. A contact's "next" activity is the soonest one.

## Approaches

1. **Write the chosen time to `sales_activities.created_at` (picked).** Every
   screen already reads it as the activity's date. No migration. The time of
   data entry is not kept.
2. **New `occurred_at` column.** Keeps both times, but needs a production
   migration, a backfill and a change to every reader.

## Out of scope

Duration, Google Calendar sync, editing or deleting a logged activity.

## When a planned meeting's time passes

`last_activity_at` / `last_contact_at` are stored and do not advance by
themselves. On load, the sales data layer raises them to the latest past call,
email or meeting, so a planned meeting counts once it has taken place.
