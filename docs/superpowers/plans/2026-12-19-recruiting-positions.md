# Recruiting Positions (Project 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Merge hiring needs and job posts into one "position" with a single page (Pipeline · Job post · Details), simple statuses (draft / open / filled / closed), a website on/off switch, "+ Add candidate" on the position, and a cleaned-up HR menu.

**Architecture:** Keep `opportunities` (UI name "position", FR « Poste ») and `jobs` (the public post, 1:1 with a position). All writes go through the versioned `hr_command` RPC: new commands `set_position_status`, `save_position_post`, `set_position_published`; `hire` fills the position. The admin gets a position page with tabs; the existing recruiting board is extracted and reused per position.

**Tech Stack:** Postgres/Supabase (plpgsql `hr_command`), React 19 + react-router, `@quicksort-sas/ui`, zod, Playwright component harness, `@quicksort/i18n`.

**Spec:** `docs/superpowers/specs/2026-12-19-recruiting-positions-design.md` (Project 1 section).

## Global Constraints

- Every HR write goes through `public.hr_command` with `request_id` and `expected_version` (optimistic versioning via `private.hr_version`).
- Migrations: new files only, named `supabase/migrations/2027011109xxxx_*.sql`; each that changes `hr_command` copies the full latest function (from `20270101090000_person_skill_families.sql`) and edits it, as earlier migrations do.
- Do NOT run `supabase db push` / apply to the linked project; verification uses `pnpm test:hr-db` (isolated Docker, needs Docker Desktop running).
- `jobs` columns and meaning stay compatible with the public website (`title, slug, department, location, employment_type, description, linkedin_url, published`). `jobs.slug` stays unique.
- Status values: `draft`, `open`, `filled`, `closed` (plus `archived_at` as today).
- UI on `@quicksort-sas/ui`; every new user-facing string goes through `t()` and gets a French entry in `apps/admin/src/i18n/fr/hr.ts`.
- `apps/admin/src/App.tsx`, `SpotlightSearch.tsx` and other files have uncommitted user changes on `main`: work on a branch/worktree created after the user commits or stashes them; never discard them.

## Review Focus

1. Closing or filling a published position takes the post off the website; reopening does NOT republish it (publishing is explicit). → Task 2 SQL test.
2. Publishing a draft or closed position, or one without a post, is refused with a clear message. → Task 2 SQL test.
3. Saving a post with a slug another post uses fails with a readable error, not a raw constraint name. → Task 2 SQL test (`must_fail(... 'URL slug is already used')`).
4. Old bookmarks `/hr/recruiting/needs/:id`, `/hr/recruiting/needs`, `/hr/jobs` land on the matching position page/list. → Task 6 Playwright test.
5. "+ Add candidate" disables people already active on this position and does not offer current employees; people active on another position are allowed. → Task 5 Playwright test.

---

### Task 1: Data migration — statuses, one post per position, orphan posts

**Files:**
- Create: `supabase/migrations/20270111090000_positions_data.sql`
- Modify: `tests/hr-upgrade-fixture.sql`, `tests/hr-upgrade-assertions.sql` (read how `scripts/verify-hr-database.mjs` uses them first)

**Interfaces:**
- Produces: `opportunities.status` check = `('draft','open','filled','closed')`; unique partial index `opportunities_job_id_key on opportunities(job_id) where job_id is not null`.

- [ ] **Step 1: Write the failing upgrade assertions.** In the fixture, before this migration runs, insert opportunities with each old status (`draft`, `pending_approval`, `approved`, `published`, `rejected`, `filled`, `cancelled`), two non-archived opportunities linking the same job (older and newer `updated_at`), and two orphan jobs (one published, one not). Assert after migration:
  - `approved`,`published` → `open`; `draft`,`pending_approval` → `draft`; `filled` → `filled`; `rejected`,`cancelled` → `closed`.
  - Of the duplicate pair, only the most recently updated keeps `job_id`; the other has `job_id is null`.
  - Each orphan job now has exactly one opportunity: `title` = job title, `hiring_mode='sur_profil'`, `justification='Created from an existing job post'`, status `open` if the job was published else `closed`.
- [ ] **Step 2: Run `pnpm test:hr-db`** — expected FAIL on the first new assertion.
- [ ] **Step 3: Write the migration:** drop/replace the status check, update statuses, clear duplicate `job_id`s (keep latest non-archived; `raise notice` the cleared ids), insert orphan positions, create the unique index.
- [ ] **Step 4: Run `pnpm test:hr-db`** — expected: all checks pass up to `tests/hr-lifecycle.sql` (lifecycle failures on old statuses are fixed in Task 2; if the runner stops there, temporarily confirm the upgrade assertions passed in its output).
- [ ] **Step 5: Commit** `feat(hr): migrate hiring needs to position statuses`.

### Task 2: `hr_command` — position commands, hire fills, snapshot carries posts

**Files:**
- Create: `supabase/migrations/20270111090100_positions_commands.sql` (full copy of `hr_command` from `20270101090000_person_skill_families.sql` + `hr_workspace_snapshot` from `20261221090300_hire_on_youtrust_signature.sql`, edited)
- Modify: `tests/hr-lifecycle.sql`

**Interfaces:**
- Produces (command payloads, all with `request_id`):
  - `create_requisition` gains optional `status` ∈ `draft|open` (default `open`).
  - `update_requisition`: allowed in any non-archived status; omitted `client_need`, `target_tjm`, `skill_family`, `justification`, `owner_email`, `project_id` keep stored values (use `case when command ? 'key'`).
  - `set_position_status {opportunity_id, expected_version, status: 'draft'|'open'|'filled'|'closed'}` → `{opportunity_id, version}`. Moving to `filled`/`closed` sets the linked `jobs.published=false`. Moving to `draft` is refused when the position has applications (`'A position with applications cannot go back to draft.'`).
  - `save_position_post {opportunity_id, expected_version, title, slug, department, location, employment_type, description, linkedin_url}` → `{opportunity_id, job_id, version}`. Inserts the job (`published=false`) and links it, or updates the linked job; sets `opportunities.title` = post title. Slug unique violation → `'This URL slug is already used by another job post.'`; LinkedIn URL must start with `https://www.linkedin.com/` or `https://linkedin.com/` → `'Enter an HTTPS linkedin.com application link.'`.
  - `set_position_published {opportunity_id, expected_version, published: boolean}` → `{opportunity_id, version}`. Requires status `open` (`'Only an open position can be on the website.'`) and a post (`'Write the job post first.'`) when publishing.
  - `publish_requisition`: removed (`Unknown HR command`).
  - `create_application`: requires `opp.status='open'`; message `'Select an open position.'`.
  - `hire`: after creating the employment, sets the application's position to `filled` and unpublishes its post.
  - `hr_workspace_snapshot.jobs[]`: `{id,title,slug,department,location,employment_type,description,linkedin_url,published,updated_at}`.

- [ ] **Step 1: Update `tests/hr-lifecycle.sql`.** Replace the `approved`/`published` assertions (lines ~66, ~290–301) with position ones, and add:
  - create → status `open`; create with `status:'draft'` → `draft`; `create_application` on the draft fails `'Select an open position'`.
  - `save_position_post` creates a job with `published=false` and sets `opportunities.job_id` and `title`; a second call updates the same job (count of jobs unchanged).
  - `set_position_published true` on a draft fails `'Only an open position'`; on an open position without post fails `'Write the job post first'`; on an open one with post → `jobs.published=true`.
  - `set_position_status closed` → `jobs.published=false`; then `open` → `jobs.published` still false.
  - `save_position_post` with a slug of another job fails `'URL slug is already used'`.
  - `update_requisition` without `client_need`/`target_tjm` keeps their stored values.
  - `publish_requisition` fails `'Unknown HR command'`.
  - After the existing hire flow, the hired application's position is `filled` and its post unpublished.
- [ ] **Step 2: Run `pnpm test:hr-db`** — expected FAIL on the first new assertion.
- [ ] **Step 3: Write the migration** per the interface above; keep audit events/receipts as the other commands do.
- [ ] **Step 4: Run `pnpm test:hr-db`** — expected `HR lifecycle database checks passed.` and the later suites pass. Regenerate `tests/fixtures/hr-workspace.json` from `/tmp/hr-ui-workspace.json` if the Playwright suite reads it (check `git log` on that file for how it was produced).
- [ ] **Step 5: Commit** `feat(hr): position commands, website switch, hire fills the position`.

### Task 3: Client model — types, command schemas, position routes

**Files:**
- Modify: `apps/admin/src/hr/domain.ts`, `apps/admin/src/hr/data.ts`
- Create: `apps/admin/src/hr/positions.ts`
- Test: `tests/positions.test.mjs`

**Interfaces:**
- Produces:
  - `domain.ts`: `export type PositionStatus = 'draft' | 'open' | 'filled' | 'closed'`; `Opportunity.status: PositionStatus`; `export type JobPost = { id; title; slug; department; location; employment_type; description; linkedin_url; published: boolean; updated_at }`; `Workspace.jobs: JobPost[]`.
  - `data.ts`: zod schemas for `set_position_status`, `save_position_post`, `set_position_published`; `create_requisition` accepts optional `status`; remove `publish_requisition`; result schema adds `job_id`.
  - `positions.ts`:
    - `POSITIONS_LIST = '/hr/recruiting/positions'`
    - `positionUrl(id: string, tab?: PositionTab): string` → `/hr/recruiting/positions/<id>` or `/…/<id>/<tab>`
    - `type PositionTab = 'pipeline' | 'post' | 'details'` (default `pipeline`)
    - `positionRoute(pathname: string): { id: string; tab: PositionTab }` (`id` `''` when not a position path, `'new'` for the create page)
    - `legacyNeedRedirect(pathname: string): string | null` (`/hr/recruiting/needs` → list; `/hr/recruiting/needs/<id>` → `positionUrl(id)`; `/hr/jobs` → list)
    - `CONTRACT_TYPES` (moved from `App.tsx` / `HiringNeed.tsx`, same values)
    - `positionStatusLabel(status: PositionStatus): string`
    - `canAddCandidates(o: Opportunity): boolean` = `status==='open' && !archived_at`
- [ ] **Step 1: Write `tests/positions.test.mjs`** (node test, imports `../apps/admin/src/hr/positions.ts` like other `tests/*.test.mjs` do with TS sources): `positionRoute('/hr/recruiting/positions/abc/post')` → `{id:'abc',tab:'post'}`; `positionRoute('/hr/recruiting/positions/abc')` → tab `pipeline`; `positionRoute('/hr/people')` → `{id:'',tab:'pipeline'}`; `legacyNeedRedirect('/hr/recruiting/needs/abc')` → `'/hr/recruiting/positions/abc'`; `legacyNeedRedirect('/hr/jobs')` → `POSITIONS_LIST`; `legacyNeedRedirect('/hr/people')` → `null`.
- [ ] **Step 2: Run `node --experimental-strip-types --test tests/positions.test.mjs`** — expected FAIL (module missing). If `t()` imports block node, keep `positions.ts` route helpers free of i18n and put labels in a second export file.
- [ ] **Step 3: Implement** the types, schemas and `positions.ts`.
- [ ] **Step 4: Run the test** (PASS) and `pnpm --filter ./apps/admin typecheck` (errors expected only where Task 4–6 code is not written yet; note them).
- [ ] **Step 5: Commit** `feat(hr): position types, routes and command schemas`.

### Task 4: Position page — header, tabs, Job post and Details

**Files:**
- Create: `apps/admin/src/hr/Position.tsx` (from `HiringNeed.tsx`; delete `HiringNeed.tsx` and its `CreateJobPostDialog`)
- Create: `apps/admin/src/hr/ApplicationBoard.tsx` (board extracted from `Recruiting` in `HrWorkspace.tsx`)
- Modify: `apps/admin/src/hr/HrWorkspace.tsx`
- Test: `tests/hr-workspace.spec.ts` (replace the two hiring-need tests)

**Interfaces:**
- Consumes: Task 3 `positions.ts`, command schemas.
- Produces:
  - `ApplicationBoard({ context, applications, showPositionFilter }: { context: PageContext; applications: Application[]; showPositionFilter: boolean })` — today's drag-and-drop board, sort and search; used by the Board tab and the Pipeline tab.
  - `PositionPage({ positionId, tab, context })` — header: back link "Recruiting · Positions", title, status menu (Draft/Open/Filled/Closed via `set_position_status`), website `Switch` (`set_position_published`; disabled with a tooltip when not open or no post), "+ Add candidate" (opens Task 5 dialog; disabled unless `canAddCandidates`), Archive/Delete as today. Tabs: Pipeline (`ApplicationBoard` filtered to the position) · Job post (post form → `save_position_post`; "Draft with AI" uses the existing `job_description` suggestion) · Details (today's `RequisitionForm` minus the linked-post select; title comes from the post when one exists).
  - Tabs come from one `POSITION_TABS` array so Project 2 adds "Interview plan" by appending an entry.
  - A `filled` position with active applications shows a notice "{count} candidates are still in this pipeline" with a "Review them" link to the Pipeline tab (closing stays per application, as today).
  - `RequisitionForm` sends every stored field (so nothing is cleared).
  - Create page `/hr/recruiting/positions/new`: Details form with "Save as draft" and "Create and open" (`status`), then lands on the Job post tab.
- [ ] **Step 1: Write Playwright tests** in `tests/hr-workspace.spec.ts`:
  - `a position opens on its pipeline and edits its job post` — go to a seeded position, expect tabs `Pipeline`, `Job post`, `Details`; on Job post fill fields and save → requests `['save_position_post']` with the typed slug.
  - `the website switch needs an open position with a post` — on a seeded open position with post, toggle → `['set_position_published']` with `published:true`; on a draft position the switch is disabled.
  - `closing a position from the status menu` → `['set_position_status']` with `status:'closed'`.
  - `creating a position as a draft` → `['create_requisition']` with `status:'draft'`, then URL ends with `/post`.
  - `a filled position with active candidates asks to review them` — seeded filled position with one active application shows the notice.
  - Keep the archive/delete assertions from the old need test on the new page.
- [ ] **Step 2: Run `pnpm test:browser tests/hr-workspace.spec.ts`** — expected FAIL.
- [ ] **Step 3: Implement** `ApplicationBoard`, `PositionPage`, routing in `HrWorkspace` (`positionRoute(location.pathname)`), screenshot the page at 1155px width (see memory note on the admin visual harness) and check it.
- [ ] **Step 4: Run the spec and `pnpm --filter ./apps/admin typecheck`** — PASS.
- [ ] **Step 5: Commit** `feat(hr): position page with pipeline, job post and details`.

### Task 5: Add candidate and talent pool

**Files:**
- Create: `apps/admin/src/hr/AddCandidate.tsx` (replaces `AddToHiringNeed` in `HrWorkspace.tsx`)
- Modify: `apps/admin/src/hr/HrWorkspace.tsx` (`TalentPool`, `talentPool`), `apps/admin/src/hr/Intake.tsx` (accept `positionId` prop to preselect)
- Test: `tests/hr-workspace.spec.ts`

**Interfaces:**
- Produces:
  - `AddCandidate({ context, positionId, close }: { context: PageContext; positionId?: string; close: () => void })` — with `positionId`: search all people not currently employed (name, headline, skills, location); people with an active application on this position are shown disabled ("Already in this pipeline"); people active elsewhere show "In process: <position>". Source select (same values as today). "New person" opens `Intake` with `positionId`. Without `positionId` (from the talent pool, person fixed): pick among `canAddCandidates` positions. Keeps the Drive CV copy step from `AddToHiringNeed`.
  - `talentPool(workspace)` returns everyone not employed; `TalentPool` gets a "Not in a process" checkbox, on by default.
- [ ] **Step 1: Write Playwright tests:** `adding a candidate from a position` (search, pick, `create_application` with that `opportunity_id`); `a person already in this pipeline cannot be added twice` (option disabled); `the talent pool can show people in another process` (untick filter → person with an active application appears).
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run spec + typecheck** — PASS.
- [ ] **Step 5: Commit** `feat(hr): add candidates from the position`.

### Task 6: Navigation, redirects, CV analyzer, copy

**Files:**
- Modify: `apps/admin/src/App.tsx` (HR tabs: remove `hr-opportunities` and `jobs`; `/hr/jobs` route → redirect; remove `saveJob` and the Job posts screen; `/sales/opportunities` redirect target → `POSITIONS_LIST`), `apps/admin/src/SectionHeader.tsx`, `apps/admin/src/SpotlightSearch.tsx` (job hits open the position), `apps/admin/src/hr/HrWorkspace.tsx` (Recruiting sub-tabs `Positions · Board · Interviews · Offers · Talent pool`, Positions default; legacy redirects via `legacyNeedRedirect`), `apps/admin/src/CvAnalyzer.tsx` (job select labelled with position titles, only jobs linked to a position), `apps/admin/src/i18n/fr/hr.ts`, `docs/portal-routes.md`
- Test: `tests/hr-workspace.spec.ts`, `tests/i18n.test.mjs`

**Interfaces:**
- Consumes: `POSITIONS_LIST`, `positionUrl`, `legacyNeedRedirect`, `CONTRACT_TYPES`.
- [ ] **Step 1: Write Playwright tests:** `old hiring need links open the position` (visit `/hr/recruiting/needs/<id>` → URL `/hr/recruiting/positions/<id>`); `recruiting opens on positions` (tab `Positions` selected, list shows status and "On the website" badge for published ones).
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement**; French strings: Position → « Poste », Positions → « Postes », Draft → « Brouillon », Open → « Ouvert », Filled → « Pourvu », Closed → « Fermé », On the website → « Sur le site », Add candidate → « Ajouter un candidat », Job post → « Annonce ». Remove the strings of deleted screens only if no other file uses them.
- [ ] **Step 4: Run** `pnpm test`, `pnpm test:browser tests/hr-workspace.spec.ts`, `pnpm --filter ./apps/admin typecheck` — all PASS.
- [ ] **Step 5: Commit** `feat(hr): positions replace hiring needs and job posts in navigation`.
