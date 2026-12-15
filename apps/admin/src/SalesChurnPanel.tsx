import { useRef, useState } from "react";
import {
  Badge,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@quicksort-sas/ui";
import { formatDate, t, tn } from "@quicksort/i18n";
import type { MoveLine } from "./ops/business-plan/actuals";
import type { Turnover } from "./ops/business-plan/turnover";
import {
  displayName,
  initials,
  MONTHS,
  MonthStrip,
  PanelStat,
} from "./overviewPanelParts";

export type SalesChurnTab = "sales" | "churn";

const shortDate = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return formatDate(new Date(y, m - 1, d), {
    day: "numeric",
    month: "short",
  });
};

/** Right panel behind the overview's "Sales vs churn" KPI. Render inside a <Sheet>. */
export function SalesChurnPanel({
  turnover,
  initialTab = "sales",
  onOpenProject,
}: {
  turnover: Turnover;
  initialTab?: SalesChurnTab;
  onOpenProject: (projectId: string) => void;
}) {
  const [tab, setTab] = useState<SalesChurnTab>(initialTab);
  const { year, actual, moves } = turnover;
  const sales = tab === "sales";
  const done = sales ? moves.sales : moves.churn;
  const target = sales ? moves.salesTarget : moves.churnTarget;
  const byMonth = sales ? moves.salesByMonth : moves.churnByMonth;
  const lines = sales ? moves.salesLines : moves.churnLines;
  const months = byMonth
    .map((count, m) => ({ m, count, closed: actual[m], lines: lines[m] ?? [] }))
    .filter((r) => r.count > 0 || r.lines.length > 0);
  const closedCount = actual.filter(Boolean).length;
  const pace = closedCount / 12;
  const share = target > 0 ? done / target : 0;
  // Sales behind the year's pace, or churn ahead of it, deserves attention.
  const alert = sales
    ? target > 0 && share < pace - 0.05
    : done > 0 && share > pace + 0.05;
  const scroller = useRef<HTMLDivElement>(null);
  const jumpTo = (m: number) => {
    const el = scroller.current?.querySelector<HTMLElement>(
      `[data-month="${m}"]`,
    );
    if (el && scroller.current)
      scroller.current.scrollTo({ top: el.offsetTop, behavior: "smooth" });
  };
  const countNoun = (n: number) =>
    sales
      ? tn(n, "{count} sale", "{count} sales")
      : tn(n, "{count} exit", "{count} exits");

  return (
    <SheetContent side="right" className="w-full gap-0 sm:max-w-[480px]">
      <div ref={scroller} className="relative min-h-0 flex-1 overflow-y-auto">
        <SheetHeader className="gap-4 border-b border-border pr-6">
          <div className="flex flex-col gap-1.5 pr-8">
            <span className="label-mono">{t("Business plan · {year}", { year })}</span>
            <SheetTitle className="text-2xl">{t("Sales vs churn")}</SheetTitle>
            <SheetDescription>
              {sales
                ? t("Mission starts of employees and freelancers (interns excluded).")
                : t("Exits of employees and freelancers (interns excluded), shown on their last project.")}{" "}
              {t("Closed months are measured, open months come from the business plan.")}
            </SheetDescription>
          </div>
          <div
            role="tablist"
            aria-label={t("Sales or churn")}
            className="flex gap-1 rounded-[10px] border border-border bg-card p-1"
          >
            {(
              [
                ["sales", t("Sales"), `+${moves.sales}`],
                ["churn", t("Churn"), `−${moves.churn}`],
              ] as const
            ).map(([id, label, count]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`min-h-10 flex-1 rounded-[7px] px-2.5 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                  tab === id
                    ? "bg-accent font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {label}{" "}
                <span className="font-mono text-[11px] opacity-75">
                  {count}
                </span>
              </button>
            ))}
          </div>
          <dl className="m-0 grid grid-cols-3 gap-2">
            <PanelStat
              value={String(done)}
              label={t("To date")}
              note={
                target > 0 ? t("{percent} % of plan", { percent: Math.round(share * 100) }) : undefined
              }
              tone={alert ? "warning" : undefined}
            />
            <PanelStat value={String(target)} label={t("Target {year}", { year })} />
            <PanelStat
              value={String(Math.max(0, target - done))}
              label={sales ? t("Still to sign") : t("Still planned")}
            />
          </dl>

          {target > 0 && (
            <div className="flex flex-col gap-1.5">
              <div
                role="meter"
                aria-label={t("{label}: {done} of {target}", { label: sales ? t("Sales") : t("Churn"), done, target })}
                aria-valuemin={0}
                aria-valuemax={Math.max(target, done)}
                aria-valuenow={done}
                className="relative h-2 rounded-full bg-accent"
              >
                <div
                  className={`absolute inset-y-0 left-0 rounded-full ${alert ? "bg-warning" : sales ? "bg-foreground" : "bg-muted-foreground"}`}
                  style={{ width: `${Math.min(1, share) * 100}%` }}
                />
                {pace > 0 && pace < 1 && (
                  <div
                    aria-hidden="true"
                    className="absolute -top-1 -bottom-1 w-0.5 rounded-full bg-foreground/70"
                    style={{ left: `calc(${pace * 100}% - 1px)` }}
                  />
                )}
              </div>
              <p className="m-0 text-xs text-muted-foreground">
                {t("Tick: expected by now ({closed} of 12 months closed).", { closed: closedCount })}{" "}
                {alert && (
                  <span className="text-warning">
                    {sales
                      ? t("Behind the year's pace.")
                      : t("Ahead of the plan for the year.")}
                  </span>
                )}
              </p>
            </div>
          )}

          <MonthStrip
            values={byMonth}
            actual={actual}
            selected={null}
            onSelect={jumpTo}
            disableEmpty
            label={(m) =>
              `${MONTHS[m]}: ${countNoun(byMonth[m] ?? 0)}${byMonth[m] ? t(", jump to the list") : ""}`
            }
          />
        </SheetHeader>

        {!months.length && (
          <p className="m-0 p-6 text-sm text-muted-foreground">
            {sales
              ? t("No sales on file or planned for {year}.", { year })
              : t("No exits on file or planned for {year}.", { year })}
          </p>
        )}
        {months.map((g) => (
          <section key={g.m} aria-label={MONTHS[g.m]} data-month={g.m}>
            <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-muted px-6 py-2.5">
              <span className="flex items-center gap-2">
                <span className="label-mono text-foreground">
                  {MONTHS[g.m]}
                </span>
                {!g.closed && <Badge variant="outline">{t("Plan")}</Badge>}
              </span>
              <span className="text-xs tabular-nums text-muted-foreground">
                {sales ? "+" : "−"}
                {countNoun(g.count)}
              </span>
            </div>
            {g.lines.map((l, i) => (
              <MoveRow
                key={`${l.employeeId}-${l.date}-${i}`}
                line={l}
                onOpenProject={onOpenProject}
              />
            ))}
            {!g.closed && g.count > g.lines.length && (
              <p className="m-0 border-b border-border px-6 py-2.5 text-xs text-muted-foreground">
                {sales
                  ? tn(g.count - g.lines.length, "{count} more sale forecast, not yet on file.", "{count} more sales forecast, not yet on file.")
                  : tn(g.count - g.lines.length, "{count} more exit forecast, not yet on file.", "{count} more exits forecast, not yet on file.")}
              </p>
            )}
          </section>
        ))}
      </div>
    </SheetContent>
  );
}

function MoveRow({
  line,
  onOpenProject,
}: {
  line: MoveLine;
  onOpenProject: (projectId: string) => void;
}) {
  const name = displayName(line.name || t("Consultant"));
  const where = [line.project, line.client].filter(Boolean).join(" · ");
  return (
    <button
      type="button"
      disabled={!line.projectId}
      onClick={() => line.projectId && onOpenProject(line.projectId)}
      aria-label={
        line.projectId ? t("{name}, open project {project}", { name, project: line.project }) : name
      }
      className="flex w-full items-center gap-3.5 border-b border-border px-6 py-3 text-left transition-colors hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-default disabled:hover:bg-transparent"
    >
      <span
        aria-hidden
        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-[13px] font-medium text-foreground"
      >
        {initials(name)}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-baseline justify-between gap-3">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-[15px] font-medium text-foreground">
              {name}
            </span>
            {line.freelance && <Badge variant="outline">{t("Freelance")}</Badge>}
            {line.planned && <Badge variant="outline">{t("Planned")}</Badge>}
          </span>
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {shortDate(line.date)}
          </span>
        </span>
        <span className="truncate text-[13px] text-muted-foreground">
          {where ? (
            <span className="font-mono text-[12px]">{line.project}</span>
          ) : (
            t("No project on file")
          )}
          {line.project && line.client && <span> · {line.client}</span>}
        </span>
      </span>
    </button>
  );
}
