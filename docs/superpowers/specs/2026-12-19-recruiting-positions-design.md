# Recruiting: positions, interview plans and interviewer notes

Date: 2026-12-19 · Status: approved 2026-12-19

## Why

Recruiting in the admin is spread over four places for one role: the
Recruiting tab (5 sub-tabs), a duplicate "Opportunities" HR menu entry that
opens the same hiring-needs list, a separate legacy Job posts screen, and the
CV analyzer, which scores against job posts rather than needs. A hiring need
and its job post duplicate each other (linking a post overwrites the need's
title), publishing is a separate form, and candidates can't be added from the
need they're for. Interviews store the panel as a text list of names, notes
only exist at completion, the scorecard is fixed to three criteria, and
interviewers outside HR can't see anything.

Goal: one place per role where HR opens it, posts it, fills it and runs a
structured interview process, following what Ashby, Greenhouse, Workable and
Teamtailor do (the job is the hub; posting is a part of it; interview plan +
kits per job).

## Goals

- One **position** record and page per role: pipeline, job post and
  interview plan in one place.
- Simple lifecycle: Draft → Open → Filled / Closed; website visibility is a
  separate on/off switch.
- Add a candidate from the position (existing person or new from a CV).
- Per-stage interview kits: focus points, questions, default interviewers;
  a shared library per stage plus AI-suggested extra questions per position.
- Real interviewer assignment; interviewers take notes per question and score
  the stage's focus points.
- An HR brief passed to the next stages; salary and "HR only" answers never
  leave HR.
- Non-HR interviewers work from the employee portal they already use.

## Non-goals

- Website apply form replacing the LinkedIn link (project 3, later).
- Headcount / multiple openings per position, multiple postings per position
  (Ashby-style). One position = one post.
- Approval workflows. A position is usable as soon as it's opened.
- Calendar integration. Invitations stay manual.
- Changing the public website's reading of `jobs`.

## Anti-goals

- HR-only answers (salary, flagged questions) reachable by any non-HR user,
  through UI, API or RLS. This is a failure even if the screens look right.
- Losing existing hiring needs, applications, interviews or job posts.
- Giving interviewers access to the admin app.

## Approaches considered

- **A. Merge need + post into one position (chosen).** One concept for HR;
  post becomes a tab. Costs a data migration and removing the Job posts screen.
- **B. Keep two records, fix navigation.** Cheaper, but two concepts remain,
  and the duplicate title/description logic stays.
- **C. Ashby model (job + openings + several postings).** Too heavy for a
  team of Quicksort's size.

Interviewer access: **employee portal tab (chosen)** over an "interviewer"
role in the admin (widens admin access) or a magic link per interview
(personal data behind a bearer URL).

Question source: **shared kit per stage + AI-suggested extras (chosen)**
over shared-only or per-position-only.

## Delivery

Three projects, in order. This document specifies 1 and 2; plans are written
per project.

1. Position page (merge, statuses, add candidate, menu cleanup).
2. Interview plans, kits, assignments, notes, HR brief, portal tab.
3. Website apply form (separate design later).

Project 1 leaves an empty "Interview plan" tab slot so project 2 slots in
without reshaping the page.

---

## Project 1 — Positions

### Data

Keep the existing tables; "position" is the UI name for `opportunities`
(French: « Poste »). No table rename.

- `opportunities.job_id` stays and becomes 1:1 in practice: each position
  owns at most one `jobs` row; a job belongs to at most one position (add a
  unique index on `opportunities.job_id` where not null).
- Status values: map to `draft`, `open`, `filled`, `closed`.
  - Migration: `approved` → `open`; `published` → `open`; `draft`,
    `pending_approval` → `draft`; `filled` kept; `rejected`, `cancelled`
    → `closed` (builder's call; `closed` is added to the status check, and
    Intake.tsx already treats it as a status).
  - Before the unique index on `job_id`: if several positions link the same
    post, the most recently updated non-archived one keeps it and the others
    have `job_id` cleared; the migration logs which ones. Run a duplicate
    check on production data before writing the migration (builder's call).
  - "On the website" = `jobs.published` of the linked post. Opening a
    position does not publish; publishing requires `open` status and a post.
  - Closing or marking filled unpublishes the post.
  - **Hiring fills the position (decided):** the `hire` command sets the
    position to `filled` and unpublishes its post. Other active applications
    stay open; the position page shows HR a prompt to close them, and closed
    candidates return to the talent pool.
  - `archived_at` stays as is (hide from lists).
- Orphan job posts (no position links them): migration creates a position per
  orphan (`title` = job title, `hiring_mode` = `sur_profil`, justification
  = "Created from an existing job post", status `open` if published else
  `closed`), owner = the migration actor or empty.
- Applications may be added only to `open` positions (today: approved or
  published). Drafts take no candidates (Workable rule).
- Editing: details editable in any non-archived status (today they lock once
  published). The post edits in place; edits to a published post go live.

Commands (in the existing `hr_command` RPC, keep versioning and request ids):

- `create_requisition` → creates as `draft` (or `open` if the form says so).
- `update_requisition` → unchanged fields, plus send-what-you-have
  semantics fixed: omitted `client_need` / `target_tjm` keep their stored
  value instead of being cleared (current bug).
- New `set_position_status` {opportunity_id, expected_version, status}.
- New `save_position_post` {opportunity_id, expected_version, title, slug,
  department, location, employment_type, description, linkedin_url}:
  inserts or updates the linked `jobs` row inside the RPC (replaces the
  client-side insert added on 2026-12-19, removes the two-step retry logic).
- New `set_position_published` {opportunity_id, expected_version,
  published}: requires `open` and a post.
- `publish_requisition` removed once the UI no longer calls it.

### UI

Recruiting tab sub-tabs become: **Positions · Board · Interviews · Offers ·
Talent pool**. Positions is the default.

- Remove the HR menu entry "Opportunities" (duplicate) and "Job posts".
  `/hr/jobs` redirects to the positions list. Keep `/hr/recruiting/needs/*`
  URLs working (redirect to `/hr/recruiting/positions/*`).
- Positions list: one row per position with status, website switch state,
  active candidates count, owner, client. Filter: open / draft / closed.
  "New position" button.
- Position page `/hr/recruiting/positions/:id`:

  ```
  ← Recruiting · Positions
  Senior AI Engineer   [Open ▾]  ● On the website   [+ Add candidate]
  Pipeline · Job post · Interview plan (project 2) · Details
  ```

  - **Pipeline**: the existing board filtered to this position (same
    drag-and-drop, same stages). Empty state points to + Add candidate.
  - **Job post**: the post form (fields of today's Job posts screen), save,
    and the website switch. AI "Draft the post" uses the existing
    `job_description` suggestion kind.
  - **Details**: hiring mode, clients, project, skill family, owner, client
    need, target TJM, justification.
  - Header status menu: Draft / Open / Filled / Closed; Archive and Delete
    keep today's rules (delete only without applications).
- **+ Add candidate** dialog: one search over all people (name, headline,
  skills); people already active on *this* position are disabled; people
  active elsewhere are allowed and labelled. "New person" opens the existing
  CV intake with this position preselected. Source select as today.
- Talent pool: lists everyone not employed; a filter "not in a process" is
  on by default instead of excluding active people. Its "Add to a position"
  only offers open positions.
- CV analyzer: job select lists positions that have a post (label = position
  title). No other change.

## Project 2 — Interview plans, kits and notes

### Concepts

- **Stage kit (library)**: one per interview stage — `hr_interview`,
  `technical_interview`, `client_presentation`. Holds focus points (3–6),
  questions, and default interviewers. Edited in HR settings.
- **Position plan**: copied from the library when a position is created
  (or on first open of the tab for existing positions). Per stage: focus
  points, questions, default interviewers; editable per position. The AI
  suggests extra questions from the post, client need and skill family; HR
  accepts, edits or discards each. Accepted ones are marked "AI-suggested".
- **Question**: text, optional guidance, `hr_only` flag. Questions about
  salary are seeded with `hr_only = true` in the HR kit; HR can flag any
  question.
- **Interview**: as today (kind, time, location, status), plus assigned
  interviewers as person ids (current employees, from `teamOptions`) and
  free-text external attendees (client people). It snapshots the position's
  stage plan at scheduling, so later kit edits don't rewrite past interviews.
- **Feedback**: one per interviewer per interview: a note per question, a
  general note, a 1–5 rating per focus point, an overall recommendation, and
  submitted_at. Draft until submitted.
- **HR brief**: one per application, written after the HR interview. The
  AI drafts it from the HR feedback excluding `hr_only` notes; HR edits and
  shares it. Shown to interviewers of later stages.

### Completion and stage gating (decided)

- An interview is completed when every assigned Quicksort interviewer has
  submitted feedback. HR can also close it early with the feedback already
  submitted (at least one), so a slow interviewer never blocks a candidate.
- `hr_application_requirements` keeps its meaning: a completed `hr` or
  `technical` interview with at least one submitted feedback replaces "a
  non-empty scorecard"; "no interview still scheduled" before decision and
  offer stays.
- The HR brief is encouraged, not required: it never blocks moving to
  `technical_interview`.
- At cutover, interviews still `scheduled` with a text-only panel keep
  working: HR closes them as today (single HR feedback), no interviewer
  mapping is attempted.
- **Client presentation:** at least one Quicksort interviewer (usually the
  account manager or HR) is always assigned; they record the feedback,
  including the client's verdict. External attendees are names only.

### Visibility rules (enforced in the database, not only the UI)

- HR operators and admins: everything.
- An interviewer (employee linked through `hr_person_accounts`) sees only
  interviews they are assigned to, and for those: candidate name, headline,
  CV, the shared HR brief, the snapshot questions **without** `hr_only`
  questions, and their own feedback.
- Other interviewers' feedback for the same interview: hidden until the
  viewer has submitted their own (Greenhouse rule); never across stages
  except the HR brief.
- `hr_only` question notes, salary fields and offers are never readable by a
  non-HR user. Implement interviewer reads through a security-definer RPC
  that returns only the allowed shape, rather than RLS on raw tables.

### Admin UI

- Position page **Interview plan** tab: three stage cards (focus points,
  questions with HR-only toggle, default interviewers), "Suggest questions"
  (AI), "Reset from library".
- Scheduling an interview (application record): interviewers prefilled from
  the plan, editable; external attendees field.
- Interview screen for HR (also used when HR runs the HR interview): CV on
  the side, questions with a note field each, focus point ratings, submit.
- After the HR interview is submitted: "Write the HR brief" with an AI draft.
- Settings → Recruiting: the three library kits.
- Replace the fixed three-criteria scorecard; past interviews keep their
  stored scorecard and display as before.

### Employee portal

- New tab **Interviews** (`/interviews`), shown when the user has at least
  one assigned interview (past or upcoming).
- List: upcoming first, then past; candidate, position, stage, time,
  feedback status.
- Interview page: CV, HR brief, questions with note fields (autosave as
  draft), focus point ratings, recommendation, submit. After submitting:
  others' submitted feedback for the same interview.
- Requires the interviewer's portal account to be linked to their person
  (`hr_person_accounts`). Assigning an unlinked employee shows HR a warning.

## Constraints

- Supabase migrations against the production project need explicit approval
  before being applied.
- All HR writes go through the versioned `hr_command` RPC with request ids.
- UI on `@quicksort-sas/ui`; French translations for every new string.
- The public website reads `jobs` (title, slug, description, published…):
  its columns and semantics stay compatible.

## Left to the builder

- Exact table names and shapes for kits, plan, questions, feedback, brief.
- Whether the stage plan lives as JSON on the position or as rows.
- How the board and position pipeline share code.
- Seed content of the three library kits (a sensible first draft, to be
  edited by HR).
- Test coverage: SQL tests for status transitions, migration mapping and
  the visibility rules; Playwright for the position page and portal tab.
