# Account map implementation plan

**Goal:** a Market tab on each client, fed by a weekly Clay people search.
**Architecture:** pure rules (`classify.ts`, `sync.ts`) behind a small store and a small Clay client, wired by two Vercel functions. The screen only talks to `api/market.ts`.
**Spec:** docs/superpowers/specs/2026-12-17-account-map-design.md

## Global constraints
- Migration `supabase/migrations/20270110090000_account_map.sql`; not applied to the hosted project without approval.
- Env name `CLAY_PUBLIC_API_KEY`, header `clay-api-key`, base `https://api.clay.com/public/v0`.
- Relationship tab content unchanged. Every new string has a French entry.

## Review focus
- A truncated or failed search must not flag people as missing.
- A person removed while a sync runs must not come back.
- A Clay id that changes for the same LinkedIn address must update the person, not duplicate them.
- "Responsable des chefs de projets" leads; "Chef de projet" does not. Accents and case do not matter.
- A user's choice (group, link, confirmed review) survives the next sync.

## Tasks
- [ ] 1. `classify.ts`: `classifyTitle(title) -> { family, group, level, soleRole }`; `tests/market-classify.test.mjs`.
- [ ] 2. `clay.ts`: `createClaySearch({ apiKey, fetch, sleep }).search(query, cap, signal) -> { people, complete }`, query builders; `tests/market-clay.test.mjs`.
- [ ] 3. `sync.ts`: pure `planSync(...)` and `runMarketSync(...)`; `tests/market-sync.test.mjs`.
- [ ] 4. Migration, `store.ts`, DB types; `tests/market-db.test.mjs` (PGlite) and `tests/market.sql`.
- [ ] 5. `api/market.ts`, `api/market-cron.ts`, `vercel.json`, docs; `tests/market-api.test.mjs`.
- [ ] 6. `AccountMap.tsx`, tab, French strings; `tests/market.spec.ts` at 1155 px page width and narrower.
- [ ] 7. Full checks, live read-only comparison with the CEA test, code review.
