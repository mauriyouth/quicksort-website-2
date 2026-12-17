# Account map ("who decides") in Client 360

Approved 2026-12-17, after a live CEA test.

## Intent
Opening a client shows its current decision-makers, who we already know, and who arrived or left, refreshed weekly without anyone doing it by hand. First CEA, then 10-20 key accounts.

Not goals: a full employee list, LinkedIn post tracking, automated outreach, copying another vendor's data, collecting emails or phone numbers.

## Approaches
- **A. Weekly Clay people search from our cron (chosen).** Server-side, gives 12 months of moves on day one. Weekly, not instant.
- B. Clay signals: charged per record checked, and no documented server API to read events.
- C. Keep Bluelake and link to it: not connected to our contacts and deals.

## What the CEA test taught us
- The searches used no credits (2,966.5 before and after). About 650 to 1,500 results per refresh, against 1,000,000 a month.
- English role search missed French titles: use bilingual keywords, then local title rules.
- A plain date query reports internal moves as arrivals and departures. Both need "not otherwise at the company" conditions. Internal moves are a separate kind.
- Nearly half the matches are ordinary buyers: they go in "Purchasing contacts", not under decision-makers.
- Duplicate profiles and conflicting roles (two current DSI) exist: flag them "to review", never resolve them silently.
- Whether at least 80% of titles are current has NOT been confirmed by a person. Titles come from public profiles and can be out of date.

## Data (admin-only RLS)
- `market_accounts`: one per client; domain, watched, last success, last attempt, error code, truncated, lock.
- `market_people`: one per client and Clay profile; title, family (data_ai, it, purchasing), group (decider, buyer, none), level, start and end month, status (current, left), review reason. `manual_group`, `contact_id` and `review_ok` belong to the user: a sync never writes them.
- `market_moves`: arrival, departure, role_change; unique per person, kind and month.
- `market_suppressed`: removed people, across all clients. A database trigger refuses to insert them again, even during a running sync.

## Rules
- All searches finish before anything is written. A failed search changes nobody.
- A departure needs an end date from Clay. Someone who is only missing becomes "to review", and only after complete searches.
- Title rules decide the group. No AI, so no name goes to an AI provider.
- Only deciders and buyers are stored. Leavers are stored only if they were deciders or already known.
- CRM contacts are suggested by LinkedIn address, else exact name within the client, and confirmed by a person.
- Removed 12 months after leaving, or 12 months after last being seen.
- Clay search pages are forward-only: retry a page only on 429, where nothing was consumed. 402 (quota) and 401/403 stop the whole run.

## Surfaces
- `api/market-cron.ts`: daily, up to 5 watched accounts not refreshed for 7 days.
- `api/market.ts`: read, watch, refresh, link, add contact, set group, confirm review, remove.
- `/sales/clients/:id/market`: Market tab beside Relationship. The Relationship page is unchanged.

## Needs a person
Clay API key in Vercel (`CLAY_PUBLIC_API_KEY`), applying the migration, and confirming the GDPR legal basis and how people are informed.
