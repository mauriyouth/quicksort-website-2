# Assistant — design handoff

Design for the in-app assistant (chat that does tasks). Mockups: canvas
"Freelancer invoice details", row "In-app assistant"
(https://claude.ai/artifact/FvFMN5pwhoHdpms1mViquy) — artboards
`AssistantPanel` (⌘J) and `CommandBar` (⌘K).

Build everything with `@quicksort-sas/ui` and theme tokens; no new colours.

## Principles

1. **Asks before it changes anything.** Reads run freely; every write
   (approve, reject, confirm payment, save, send) is shown as an action card
   the admin confirms. Executed through the same `/api/*` POST the screen uses,
   so RLS, validation and event history are unchanged.
2. **Knows where you are.** The page (and open record, e.g. the invoice in the
   drawer) is sent as context and shown as a chip in the composer.
3. **Lime once per view** (`--pivot`, theme rule): the primary button of the
   *first pending* action card; if none, the Send button. Everything else is
   ink/stone.

## Entry points

| Shortcut | What | Notes |
|---|---|---|
| ⌘J | Toggle the assistant panel | ⌘P and ⌘K are already taken by `SpotlightSearch`. |
| ⌘K / ⌘P | Spotlight (existing) | Add an **"Ask the assistant"** group first in results whenever the query is non-empty: one item `“<query>” — ask the assistant` (icon `Sparkles`, shortcut `↵`). Selecting it closes Spotlight and opens the panel with the query sent. |
| Top bar | `Button variant="outline" size="sm"`: `Sparkles` + "Ask" + `<Kbd>⌘J</Kbd>` | In `AdminShell` header, left of `ThemeSwitch`. Pressed state (`bg-accent`) while the panel is open. |

Optional (later): an "On this page" group in Spotlight with page actions
(e.g. Freelancer invoices → "Approve invoices that match their CRA",
"Upload an invoice"); each one opens the panel pre-filled.

## Panel layout

Docked right column, **not** a modal overlay: the page stays usable and
the row the assistant is working on can be highlighted.

- Width 400–440px (`w-[420px]`), full height under the top bar,
  `border-l border-border bg-card`. Below `md`: render in a `Sheet side="right"`
  full width instead.
- **Header** (h-14, `border-b`): small lime-free mark (`Sparkles` in a 22px
  rounded tile, `bg-muted`), title "Assistant" (`text-[15px] font-medium`),
  then icon buttons `size="icon-sm" variant="ghost"`: New chat (`Plus`),
  History (`History`), Close (`X`). All with `aria-label`.
- **Thread** (`flex-1 overflow-y-auto p-5 gap-4`).
- **Composer** (`border-t p-3`), described below.

## Thread elements

- **User message**: right-aligned bubble, `max-w-[86%] rounded-2xl rounded-br-sm bg-accent px-3.5 py-2.5 text-sm`.
- **Assistant text**: no bubble, plain `text-sm leading-relaxed`. Amounts and
  ids in `num` (mono, tabular).
- **Steps it ran (reads)**: compact checklist, `text-xs text-muted-foreground`,
  each line `Check` icon in `text-success` + one line ("Found F202610-1 ·
  Sept 2026 · €13,350 HT"). While running: `Spinner` instead of the check, label
  in present tense ("Reading Abed's CRA…").
- **Action card** (one per proposed write) — `Card size="sm"`:
  - Header row: `Badge` with step + verb, `label-mono`
    (`1 · APPROVE`, `2 · SEND EMAIL`); first pending card uses
    `variant="pivot"`, others `variant="outline"`. Then the object in
    `text-sm font-medium` ("Freelancer invoice").
  - Body: `dl` grid `grid-cols-[88px_1fr] gap-x-3 gap-y-1.5 text-sm`,
    `dt text-muted-foreground`. Show exactly what will be sent (invoice
    number + TTC, review note, what happens next: "Moves to To pay").
  - Footer (`border-t`): primary (`variant="pivot"` on the first pending
    card, default otherwise) with the verb ("Approve", "Send", "Confirm
    payment"), `outline` "Edit…" (opens the field inline, e.g. the note),
    spacer, `ghost` "Skip".
  - States: *pending* → *running* (button shows "Approving…", card
    `opacity-90`, other buttons disabled) → *done* (footer replaced by
    `text-success` line "Approved · logged in the invoice history" + link
    "Open invoice") → *failed* (`text-destructive` line with the API error
    text, button back to enabled) → *skipped* (card collapses to one muted
    line).
  - Under the cards, once: `text-xs text-muted-foreground` "Nothing changes
    until you approve. Each step is logged in the record's history."
- **Links it suggests** ("Open Freelancer invoices"): `Button variant="link" size="sm"`
  with `ArrowRight`, navigates via the existing `navigate(id)`.
- **Errors** (API/AI down, no key): inline `Alert`, same copy style as
  `hr-assist` ("Add an OpenAI API key in Settings → AI configuration.").

## Composer

- Suggestion chips above the input, per page, max 2–3, hidden once the thread
  has messages: `Button variant="outline" size="xs" className="rounded-full"`.
  Freelancer invoices: "Approve all that match their CRA", "What's overdue?".
- Input box: `rounded-xl border border-input bg-background p-2.5`, inside it
  a borderless `Textarea` (rows 2, auto-grow to 6, placeholder "Ask, or tell
  Quicksort what to do…"), `↵` sends, `⇧↵` new line.
- Bottom row inside the box: context chip (`Badge variant="secondary"`,
  table icon + "Freelancer invoices · Abed EL BEINANE"; × removes the
  record context), attach (`Paperclip`, ghost icon button, for PDFs), spacer,
  Send (`size="icon-sm"`, `ArrowUp`, `variant="pivot"` when no pending card,
  disabled when empty). While the assistant is working, Send becomes Stop
  (`Square` icon, outline).

## Page coupling

- The page under the panel highlights the record being acted on:
  `bg-pivot/5` + `shadow-[inset_2px_0_0_var(--pivot)]` on the table row.
- After an action succeeds, the page reloads its data (call the page's
  existing `load()` / `onChanged`), so the row's status updates live.

## Copy rules

Same voice as the app: short, en-GB, sentence case, euros as `€13,350`,
dates `12 Nov`. The assistant states what it checked, then what it proposes;
never "I have approved" before the card is confirmed.

## Accessibility

Panel is `<aside aria-label="Assistant">`; thread is `role="log" aria-live="polite"`;
action cards are `<section aria-labelledby>`; every icon button has
`aria-label`; ⌘J and Esc (when focus is in the panel) close it and return focus
to the trigger.
