import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Clock, Search } from "lucide-react";
import {
  Badge,
  Button,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@quicksort-sas/ui";
import { formatDate, t, tn } from "@quicksort/i18n";
import type { Assignment, Employee, Workspace } from "./hr/domain";

/** Contract types the overview counts on mission. */
export type MissionContract = "CDI" | "Freelance";

export type OnMission = {
  employee: Employee;
  name: string;
  assignments: Assignment[];
};

const LIVE: Assignment["status"][] = ["confirmed", "active"];

/** Today as YYYY-MM-DD in local time (not UTC: an evening in Paris is still today). */
export function todayKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Employees of `contract` (active or offboarding) with a confirmed / active
 * assignment covering today, with those assignments, sorted by name.
 */
export function onMission(
  hr: Workspace | null,
  contract: MissionContract,
  today = todayKey(),
): OnMission[] {
  if (!hr) return [];
  const live = hr.assignments.filter(
    (a) =>
      LIVE.includes(a.status) &&
      a.start_date <= today &&
      (!a.end_date || a.end_date >= today),
  );
  const names = new Map(hr.people.map((p) => [p.id, p.full_name]));
  return hr.employees
    .filter(
      (e) =>
        e.contract_type === contract &&
        (e.status === "active" || e.status === "offboarding"),
    )
    .map((employee) => ({
      employee,
      name: names.get(employee.person_id) || t("Unknown person"),
      assignments: live
        .filter((a) => a.employee_id === employee.id)
        .sort((a, b) => a.start_date.localeCompare(b.start_date)),
    }))
    .filter((row) => row.assignments.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

const TITLES: Record<MissionContract, string> = {
  CDI: t("CDI on mission"),
  Freelance: t("Freelancers on mission"),
};
const SUBTITLES: Record<MissionContract, string> = {
  CDI: t("Employees on a confirmed or active client assignment today."),
  Freelance: t("Freelancers on a confirmed or active client assignment today."),
};

/** Assignments ending within this many days are flagged. */
const SOON_DAYS = 45;
const PAGE_SIZE = 10;
const DAY = 86_400_000;
const ALL = "__all__";

/** YYYY-MM-DD → local midnight (not UTC). */
function localDate(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function shortDate(key: string, withYear: boolean): string {
  return formatDate(localDate(key), {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
  });
}

/** "AICHA BOUZID" / "Amadou Ngam" → "Aicha Bouzid". */
function displayName(name: string): string {
  return name
    .toLocaleLowerCase("fr")
    .replace(
      /(^|[\s'-])(\p{L})/gu,
      (_, sep: string, c: string) => sep + c.toLocaleUpperCase("fr"),
    );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (
    (parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")
  ).toUpperCase();
}

type Line = {
  assignment: Assignment;
  ref: string;
  role: string;
  /** Days until end_date, null when open-ended. */
  daysLeft: number | null;
  /** Elapsed share of the assignment, 0–100, null when open-ended. */
  progress: number | null;
};

type Row = {
  key: string;
  employee: Employee;
  name: string;
  client: string;
  lines: Line[];
  /** Soonest end across the person's live assignments. */
  daysLeft: number | null;
  endKey: string | null;
};

/** Right panel behind the overview's "on mission" KPIs. Render inside a <Sheet>. */
export function OnMissionPanel({
  hr,
  contract,
  onOpenPerson,
  onOpenProject,
}: {
  hr: Workspace;
  contract: MissionContract;
  onOpenPerson: (personId: string) => void;
  onOpenProject: (projectId: string) => void;
}) {
  const [client, setClient] = useState(ALL);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);

  const today = todayKey();
  const todayDate = localDate(today);

  const { rows, clients } = useMemo(() => {
    const projects = new Map(hr.projects.map((p) => [p.id, p]));
    const clientNames = new Map(hr.clients.map((c) => [c.id, c.name]));
    const clientOf = (a: Assignment) => {
      const id = projects.get(a.project_id)?.client_id;
      return (id && clientNames.get(id)) || t("No client");
    };
    const rows: Row[] = [];
    for (const { employee, name, assignments } of onMission(
      hr,
      contract,
      today,
    )) {
      // One row per person and client: someone staffed at two clients shows in both groups.
      const byClient = new Map<string, Assignment[]>();
      for (const a of assignments)
        byClient.set(clientOf(a), [...(byClient.get(clientOf(a)) ?? []), a]);
      for (const [clientName, list] of byClient) {
        const lines: Line[] = list.map((a) => {
          const start = localDate(a.start_date);
          const end = a.end_date ? localDate(a.end_date) : null;
          const span = end ? end.getTime() - start.getTime() : 0;
          return {
            assignment: a,
            ref: projects.get(a.project_id)?.title || t("Project"),
            role: a.position || employee.role || "",
            daysLeft: end
              ? Math.round((end.getTime() - todayDate.getTime()) / DAY)
              : null,
            progress: end
              ? span > 0
                ? Math.min(
                    100,
                    Math.max(
                      2,
                      ((todayDate.getTime() - start.getTime()) / span) * 100,
                    ),
                  )
                : 100
              : null,
          };
        });
        const ending = lines
          .filter((l) => l.daysLeft !== null)
          .sort((a, b) => a.daysLeft! - b.daysLeft!)[0];
        rows.push({
          key: `${employee.id}:${clientName}`,
          employee,
          name: displayName(name),
          client: clientName,
          lines,
          daysLeft: ending?.daysLeft ?? null,
          endKey: ending?.assignment.end_date ?? null,
        });
      }
    }
    const counts = new Map<string, number>();
    for (const r of rows) counts.set(r.client, (counts.get(r.client) ?? 0) + 1);
    const clients = [...counts]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fr"))
      .map(([name, count]) => ({ name, count }));
    const order = new Map(clients.map((c, i) => [c.name, i]));
    rows.sort(
      (a, b) =>
        order.get(a.client)! - order.get(b.client)! ||
        (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity) ||
        a.name.localeCompare(b.name, "fr"),
    );
    return { rows, clients };
  }, [hr, contract, today]);

  const people = new Set(rows.map((r) => r.employee.id)).size;
  const soon = rows.filter(
    (r) => r.daysLeft !== null && r.daysLeft <= SOON_DAYS,
  );
  const firstEnd = soon.reduce<Row | null>(
    (m, r) => (!m || r.daysLeft! < m.daysLeft! ? r : m),
    null,
  );
  const sameDay = firstEnd
    ? soon.filter((r) => r.endKey === firstEnd.endKey).length
    : 0;
  const yearOf = (key: string) => key.slice(0, 4) !== today.slice(0, 4);

  const q = query.trim().toLocaleLowerCase("fr");
  const visible = rows.filter(
    (r) =>
      (client === ALL || r.client === client) &&
      (!q ||
        [r.name, r.client, ...r.lines.flatMap((l) => [l.role, l.ref])]
          .join(" ")
          .toLocaleLowerCase("fr")
          .includes(q)),
  );
  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const current = Math.min(page, pageCount - 1);
  const slice = visible.slice(
    current * PAGE_SIZE,
    current * PAGE_SIZE + PAGE_SIZE,
  );
  const groups = clients
    .map((c) => ({
      ...c,
      total: visible.filter((r) => r.client === c.name).length,
      rows: slice.filter((r) => r.client === c.name),
    }))
    .filter((g) => g.rows.length);

  return (
    <SheetContent side="right" className="w-full gap-0 sm:max-w-[480px]">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <SheetHeader className="gap-4 border-b border-border pr-6">
          <div className="flex flex-col gap-1.5 pr-8">
            <span className="label-mono">{t("Today · {date}", { date: formatDate(today) })}</span>
            <SheetTitle className="text-2xl">{TITLES[contract]}</SheetTitle>
            <SheetDescription>{SUBTITLES[contract]}</SheetDescription>
          </div>
          <dl className="m-0 grid grid-cols-3 gap-2">
            <Stat value={people} label={people === 1 ? t("Person") : t("People")} />
            <Stat
              value={clients.length}
              label={clients.length === 1 ? t("Client") : t("Clients")}
            />
            <Stat
              value={soon.length}
              label={t("Ending soon")}
              tone={soon.length ? "warning" : undefined}
            />
          </dl>
          {firstEnd && (
            <div className="flex items-start gap-3 rounded-lg border border-warning/30 bg-warning/10 px-3.5 py-3 text-[13px] leading-snug">
              <Clock
                aria-hidden
                className="mt-px size-4 shrink-0 text-warning"
              />
              <p className="m-0 text-foreground">
                {t("{share} assignments end on {date}, {when}.", {
                  share:
                    sameDay === rows.length
                      ? t("All {count}", { count: rows.length })
                      : t("{count} of {total}", { count: sameDay, total: rows.length }),
                  date: shortDate(firstEnd.endKey!, yearOf(firstEnd.endKey!)),
                  when:
                    firstEnd.daysLeft === 0
                      ? t("today")
                      : tn(firstEnd.daysLeft!, "{count} day from now", "{count} days from now"),
                })}
              </p>
            </div>
          )}
        </SheetHeader>

        {rows.length > 0 && (
          <div className="flex flex-col gap-3 border-b border-border px-6 py-4">
            <InputGroup className="h-11">
              <InputGroupAddon>
                <Search aria-hidden />
              </InputGroupAddon>
              <InputGroupInput
                type="search"
                aria-label={t("Search people, roles or references")}
                placeholder={t("Search name, role or reference")}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(0);
                }}
              />
            </InputGroup>
            {clients.length > 1 && (
              <div
                role="tablist"
                aria-label={t("Filter by client")}
                className="flex gap-1 rounded-[10px] border border-border bg-card p-1"
              >
                {[
                  { name: ALL, label: t("All"), count: rows.length },
                  ...clients.map((c) => ({ ...c, label: c.name })),
                ].map((c) => {
                  const selected = client === c.name;
                  return (
                    <button
                      key={c.name}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => {
                        setClient(c.name);
                        setPage(0);
                      }}
                      className={`min-h-10 flex-auto truncate rounded-[7px] px-2.5 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                        selected
                          ? "bg-accent font-medium text-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {c.label}{" "}
                      <span className="font-mono text-[11px] opacity-75">
                        {c.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div>
          {!rows.length && (
            <p className="m-0 p-6 text-sm text-muted-foreground">
              {t("Nobody is on a client project today.")}
            </p>
          )}
          {rows.length > 0 && !visible.length && (
            <p className="m-0 px-6 py-10 text-center text-sm text-muted-foreground">
              {t("No one matches this search.")}
            </p>
          )}
          {groups.map((g) => (
            <section key={g.name} aria-label={g.name}>
              <div className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-muted px-6 py-2.5">
                <span className="label-mono text-foreground">{g.name}</span>
                <span className="text-xs text-muted-foreground">
                  {tn(g.total, "{count} person", "{count} people")}
                </span>
              </div>
              {g.rows.map((r) => (
                <PersonRow
                  key={r.key}
                  row={r}
                  yearOf={yearOf}
                  onOpenPerson={() => onOpenPerson(r.employee.person_id)}
                  onOpenProject={onOpenProject}
                />
              ))}
            </section>
          ))}
        </div>
      </div>

      {pageCount > 1 && (
        <nav
          aria-label={t("Pagination")}
          className="flex items-center justify-between gap-3 border-t border-border px-6 py-3"
        >
          <span className="text-xs tabular-nums text-muted-foreground">
            {t("{from}–{to} of {total}", { from: current * PAGE_SIZE + 1, to: current * PAGE_SIZE + slice.length, total: visible.length })}
          </span>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("Previous page")}
              disabled={current === 0}
              onClick={() => setPage(current - 1)}
            >
              <ChevronLeft aria-hidden />
            </Button>
            {Array.from({ length: pageCount }, (_, i) => (
              <Button
                key={i}
                variant={i === current ? "outline" : "ghost"}
                size="icon-sm"
                aria-label={t("Page {number}", { number: i + 1 })}
                aria-current={i === current ? "page" : undefined}
                className="tabular-nums"
                onClick={() => setPage(i)}
              >
                {i + 1}
              </Button>
            ))}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("Next page")}
              disabled={current === pageCount - 1}
              onClick={() => setPage(current + 1)}
            >
              <ChevronRight aria-hidden />
            </Button>
          </div>
        </nav>
      )}
    </SheetContent>
  );
}

function Stat({
  value,
  label,
  tone,
}: {
  value: number;
  label: string;
  tone?: "warning";
}) {
  return (
    <div className="flex flex-col gap-0.5 rounded-lg border border-border bg-card px-3.5 py-2.5">
      <dd
        className={`m-0 text-2xl font-medium tracking-[-0.02em] tabular-nums ${tone === "warning" ? "text-warning" : "text-foreground"}`}
      >
        {value}
      </dd>
      <dt className="text-xs text-muted-foreground">{label}</dt>
    </div>
  );
}

function PersonRow({
  row,
  yearOf,
  onOpenPerson,
  onOpenProject,
}: {
  row: Row;
  yearOf: (key: string) => boolean;
  onOpenPerson: () => void;
  onOpenProject: (projectId: string) => void;
}) {
  const soon = row.daysLeft !== null && row.daysLeft <= SOON_DAYS;
  const first = row.lines[0];
  return (
    <div className="flex flex-col gap-1 border-b border-border px-6 py-3 transition-colors hover:bg-accent/40">
      <button
        type="button"
        onClick={onOpenPerson}
        className="-mx-2 flex items-center gap-3.5 rounded-md px-2 py-1 text-left focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span
          aria-hidden
          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-[13px] font-medium text-foreground"
        >
          {initials(row.name)}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex items-baseline justify-between gap-3">
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate text-[15px] font-medium text-foreground">
                {row.name}
              </span>
              {row.employee.status === "offboarding" && (
                <Badge variant="outline">{t("Offboarding")}</Badge>
              )}
            </span>
            {row.daysLeft !== null && (
              <span
                className={`shrink-0 text-xs font-medium tabular-nums ${soon ? "text-warning" : "text-muted-foreground"}`}
              >
                {row.daysLeft === 0
                  ? t("Ends today")
                  : tn(row.daysLeft, "{count} day left", "{count} days left")}
              </span>
            )}
          </span>
          <span className="flex items-baseline justify-between gap-3 text-[13px] text-muted-foreground">
            <span className="truncate">
              {[first.role, `${first.assignment.allocation_pct}%`]
                .filter(Boolean)
                .join(" · ")}
            </span>
            <span className="shrink-0">
              {row.endKey
                ? t("until {date}", { date: shortDate(row.endKey, yearOf(row.endKey)) })
                : t("no end date")}
            </span>
          </span>
        </span>
      </button>
      {row.lines.map((l) => {
        const lineSoon = l.daysLeft !== null && l.daysLeft <= SOON_DAYS;
        return (
          <button
            key={l.assignment.id}
            type="button"
            onClick={() => onOpenProject(l.assignment.project_id)}
            aria-label={t("Open project {ref}", { ref: l.ref })}
            className="-mx-2 ml-[2.875rem] flex items-center gap-2.5 rounded-md px-2 py-1 text-left hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring"
          >
            <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
              {l.ref}
            </span>
            {row.lines.length > 1 && (
              <span className="shrink-0 truncate text-[11px] text-muted-foreground">
                {l.role}
              </span>
            )}
            <span
              aria-hidden
              className="h-1 flex-1 overflow-hidden rounded-full bg-accent"
            >
              {l.progress !== null && (
                <span
                  className={`block h-full rounded-full ${lineSoon ? "bg-warning" : "bg-muted-foreground/60"}`}
                  style={{ width: `${l.progress}%` }}
                />
              )}
            </span>
            <span className="shrink-0 text-[11px] text-muted-foreground">
              {t("since {date}", { date: shortDate(l.assignment.start_date, true) })}
            </span>
            {!LIVE_OK.includes(l.assignment.status) && (
              <Badge variant="outline">{STATUS_LABELS[l.assignment.status] ?? l.assignment.status}</Badge>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Statuses that need no badge in the list. */
const LIVE_OK: Assignment["status"][] = ["confirmed"];

/** Display labels for the assignment statuses that get a badge. */
const STATUS_LABELS: Partial<Record<Assignment["status"], string>> = {
  active: t("active||assignment status"),
};
