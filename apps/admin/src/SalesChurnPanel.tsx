import { useState } from "react";
import { Badge, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@quicksort-sas/ui";
import type { MoveLine } from "./ops/business-plan/actuals";
import type { Turnover } from "./ops/business-plan/turnover";

export type SalesChurnTab = "sales" | "churn";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const shortDate = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: "numeric", month: "short" });
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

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
  const noun = (n: number) => (sales ? (n === 1 ? "sale" : "sales") : n === 1 ? "exit" : "exits");

  return (
    <SheetContent side="right" className="w-full gap-0 sm:max-w-[480px]">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <SheetHeader className="gap-4 border-b border-border pr-6">
          <div className="flex flex-col gap-1.5 pr-8">
            <span className="label-mono">Business plan · {year}</span>
            <SheetTitle className="text-2xl">Sales vs churn</SheetTitle>
            <SheetDescription>
              Sales are mission starts, churn is exits of employees and freelancers (interns excluded), shown on their last project. Closed
              months are measured; open months come from the business plan.
            </SheetDescription>
          </div>
          <div
            role="tablist"
            aria-label="Sales or churn"
            className="flex gap-1 rounded-[10px] border border-border bg-card p-1"
          >
            {([
              ["sales", "Sales", `+${moves.sales}`],
              ["churn", "Churn", `−${moves.churn}`],
            ] as const).map(([id, label, count]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`min-h-10 flex-1 rounded-[7px] px-2.5 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                  tab === id ? "bg-accent font-medium text-foreground" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {label} <span className="font-mono text-[11px] opacity-75">{count}</span>
              </button>
            ))}
          </div>
          <dl className="m-0 grid grid-cols-3 gap-2">
            <Stat value={done} label="To date" />
            <Stat value={target} label={`Target ${year}`} />
            <Stat value={Math.max(0, target - done)} label="Still planned" />
          </dl>
        </SheetHeader>

        {!months.length && (
          <p className="m-0 p-6 text-sm text-muted-foreground">
            {sales ? "No sales" : "No exits"} on file or planned for {year}.
          </p>
        )}
        {months.map((g) => (
          <section key={g.m} aria-label={MONTHS[g.m]}>
            <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-muted px-6 py-2.5">
              <span className="flex items-center gap-2">
                <span className="label-mono text-foreground">{MONTHS[g.m]}</span>
                {!g.closed && <Badge variant="outline">Plan</Badge>}
              </span>
              <span className="text-xs tabular-nums text-muted-foreground">
                {sales ? "+" : "−"}
                {g.count} {noun(g.count)}
              </span>
            </div>
            {g.lines.map((l, i) => (
              <MoveRow key={`${l.employeeId}-${l.date}-${i}`} line={l} onOpenProject={onOpenProject} />
            ))}
            {!g.closed && g.count > g.lines.length && (
              <p className="m-0 border-b border-border px-6 py-2.5 text-xs text-muted-foreground">
                {g.count - g.lines.length} more {noun(g.count - g.lines.length)} forecast, not yet on file.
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
  const title = line.project || "No project";
  return (
    <button
      type="button"
      disabled={!line.projectId}
      onClick={() => line.projectId && onOpenProject(line.projectId)}
      className="flex w-full items-center gap-3.5 border-b border-border px-6 py-3 text-left transition-colors hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-default"
    >
      <span
        aria-hidden
        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-[13px] font-medium text-foreground"
      >
        {line.project ? initials(line.client || title) : "—"}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-baseline justify-between gap-3">
          <span className="flex min-w-0 items-center gap-2">
            <span className={`truncate text-[15px] font-medium ${line.project ? "text-foreground" : "text-muted-foreground"}`}>
              {title}
            </span>
            {line.freelance && <Badge variant="outline">Freelance</Badge>}
            {line.planned && <Badge variant="outline">Planned</Badge>}
          </span>
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{shortDate(line.date)}</span>
        </span>
        {line.client && <span className="truncate text-[13px] text-muted-foreground">{line.client}</span>}
      </span>
    </button>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-lg border border-border bg-card px-3.5 py-2.5">
      <dd className="m-0 text-2xl font-medium tracking-[-0.02em] tabular-nums text-foreground">{value}</dd>
      <dt className="text-xs text-muted-foreground">{label}</dt>
    </div>
  );
}
