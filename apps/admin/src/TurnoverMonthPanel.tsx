import { useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink } from "lucide-react";
import {
  Badge,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@quicksort-sas/ui";
import type { InvoiceLine } from "./ops/business-plan/actuals";
import { kEur } from "./ops/business-plan/model";
import {
  displayName,
  MONTHS,
  MonthStrip,
  PanelStat,
  SplitBar,
} from "./overviewPanelParts";
import type { Turnover } from "./ops/business-plan/turnover";

const eur = (v: number) =>
  `${Math.round(v).toLocaleString("en-GB").replace(/,/g, " ")} €`;
const share = (part: number, total: number) =>
  total > 0 ? `${Math.round((part / total) * 100)} %` : "—";

type ClientGroup = {
  key: string;
  client: string;
  via: string | null;
  total: number;
  lines: InvoiceLine[];
};

/** Invoices of the month grouped by end client (intermediary shown as "via"), biggest first. */
function byClient(lines: InvoiceLine[]): ClientGroup[] {
  const groups = new Map<string, ClientGroup>();
  for (const l of lines) {
    const key = l.clientId ?? (l.endClient || l.client || "—");
    const g = groups.get(key) ?? {
      key,
      client: l.endClient || l.client || "No client",
      via: null,
      total: 0,
      lines: [],
    };
    g.total += l.amount;
    g.via ??= l.intermediary;
    g.lines.push(l);
    groups.set(key, g);
  }
  const out = [...groups.values()];
  for (const g of out) g.lines.sort((a, b) => b.amount - a.amount);
  return out.sort((a, b) => b.total - a.total);
}

/** Right panel behind the overview's "Turnover per month" chart. Render inside a <Sheet>. */
export function TurnoverMonthPanel({
  turnover,
  initialMonth,
}: {
  turnover: Turnover;
  initialMonth: number;
}) {
  const [m, setM] = useState(initialMonth);
  const { year, monthly, monthlyFree, monthlyNone, actual, detail } = turnover;
  const total = monthly[m] ?? 0;
  const free = monthlyFree[m] ?? 0;
  const none = monthlyNone[m] ?? 0;
  const salaried = Math.max(0, total - free - none);
  const closed = actual[m];
  const invoices = detail.invoices[m] ?? [];
  const groups = byClient(invoices);
  const prev = m > 0 ? monthly[m - 1] : 0;
  const delta = prev > 0 ? Math.round(((total - prev) / prev) * 100) : null;
  const paid = invoices
    .filter((l) => l.status === "paid")
    .reduce((a, l) => a + l.amount, 0);
  const due = invoices.filter((l) => l.status !== "paid");
  const dueTotal = due.reduce((a, l) => a + l.amount, 0);

  return (
    <SheetContent side="right" className="w-full gap-0 sm:max-w-[520px]">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <SheetHeader className="gap-4 border-b border-border pr-6">
          <div className="flex flex-col gap-1.5 pr-8">
            <span className="label-mono">Turnover · {year}</span>
            <div className="flex items-center gap-2">
              <SheetTitle className="text-2xl">
                {MONTHS[m]} {year}
              </SheetTitle>
              <Badge variant="outline">
                {closed ? "Invoiced" : "Projected"}
              </Badge>
            </div>
            <SheetDescription>
              {closed
                ? "Finalized and paid invoices whose service month is this month (else their issue date)."
                : "Open month: projected by the business plan from the consultants forecast, their billed days and the target daily rate."}
            </SheetDescription>
          </div>

          <div className="flex items-end gap-1.5">
            <button
              type="button"
              aria-label="Previous month"
              disabled={m === 0}
              onClick={() => setM(m - 1)}
              className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground hover:text-foreground disabled:opacity-40"
            >
              <ChevronLeft size={16} />
            </button>
            <div className="min-w-0 flex-1">
              <MonthStrip
                values={monthly}
                actual={actual}
                selected={m}
                onSelect={setM}
                label={(i) =>
                  `${MONTHS[i]}: ${kEur(monthly[i] ?? 0)} ${actual[i] ? "invoiced" : "projected"}`
                }
              />
            </div>
            <button
              type="button"
              aria-label="Next month"
              disabled={m === 11}
              onClick={() => setM(m + 1)}
              className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground hover:text-foreground disabled:opacity-40"
            >
              <ChevronRight size={16} />
            </button>
          </div>

          <dl className="m-0 grid grid-cols-3 gap-2">
            <PanelStat
              value={kEur(total)}
              label="Turnover HT"
              note={
                delta === null
                  ? undefined
                  : `${delta > 0 ? "+" : delta < 0 ? "−" : ""}${Math.abs(delta)} % vs ${MONTHS[m - 1].slice(0, 3)}`
              }
              tone={
                delta === null || delta === 0
                  ? undefined
                  : delta > 0
                    ? "up"
                    : "down"
              }
            />
            <PanelStat
              value={String(Math.round(detail.cons[m] ?? 0))}
              label="Consultants"
            />
            <PanelStat
              value={detail.dailyRate[m] ? eur(detail.dailyRate[m]) : "—"}
              label="Daily rate"
              note={`${Math.round(detail.billedDays[m] ?? 0)} days billed`}
            />
          </dl>

          <SplitBar
            format={eur}
            parts={[
              {
                key: "cdi",
                label: "CDI",
                value: salaried,
                color: "var(--chart-1)",
              },
              {
                key: "free",
                label: "Freelance",
                value: free,
                color: "var(--chart-2)",
              },
              {
                key: "none",
                label: "No consultant",
                value: none,
                color: "var(--chart-2)",
                hatched: true,
              },
            ]}
          />

          {closed && invoices.length > 0 && (
            <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span>
                Paid{" "}
                <span className="tabular-nums text-foreground">
                  {eur(paid)}
                </span>
              </span>
              {dueTotal > 0 && (
                <span>
                  Awaiting payment{" "}
                  <span className="tabular-nums text-warning">
                    {eur(dueTotal)}
                  </span>{" "}
                  · {due.length} {due.length === 1 ? "invoice" : "invoices"}
                </span>
              )}
            </p>
          )}
        </SheetHeader>

        {closed ? (
          groups.length ? (
            groups.map((g) => (
              <section key={g.key} aria-label={g.client}>
                <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-muted px-6 py-2.5">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate label-mono text-foreground">
                      {g.client}
                    </span>
                    {g.via && (
                      <span className="truncate text-xs text-muted-foreground">
                        via {g.via}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {eur(g.total)} · {share(g.total, total)}
                  </span>
                </div>
                {g.lines.map((l) => (
                  <InvoiceRow key={l.id} line={l} />
                ))}
              </section>
            ))
          ) : (
            <p className="m-0 p-6 text-sm text-muted-foreground">
              No invoice on file for {MONTHS[m]}.
            </p>
          )
        ) : (
          <div className="flex flex-col gap-2 p-6 text-sm text-muted-foreground">
            <p className="m-0">
              {Math.round(detail.cons[m] ?? 0)} consultants forecast (
              {detail.pctFree} % freelancers), about{" "}
              {Math.round(detail.billedDays[m] ?? 0)} billed days at{" "}
              {eur(detail.tjm)} a day.
            </p>
            <p className="m-0">
              The hypotheses and the monthly sales and exits are set in
              Operations › Business plan.
            </p>
          </div>
        )}
      </div>
    </SheetContent>
  );
}

function InvoiceRow({ line }: { line: InvoiceLine }) {
  const paid = line.status === "paid";
  return (
    <div className="flex items-start gap-4 border-b border-border px-6 py-3">
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-2">
          <span
            className={`truncate text-[15px] font-medium ${line.consultant ? "text-foreground" : "text-muted-foreground"}`}
          >
            {line.consultant ? displayName(line.consultant) : "No consultant"}
          </span>
          {line.freelance && <Badge variant="outline">Freelance</Badge>}
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground">
          <span className="truncate">{line.project || "No project"}</span>
          {line.number && (
            <span className="shrink-0 font-mono text-[11px]">
              · {line.number}
            </span>
          )}
          {line.byIssueDate && (
            <span className="shrink-0">· by issue date</span>
          )}
          {line.url && (
            <a
              href={line.url}
              target="_blank"
              rel="noreferrer"
              aria-label={`Open invoice ${line.number}`}
              className="shrink-0 text-muted-foreground hover:text-foreground"
            >
              <ExternalLink size={12} />
            </a>
          )}
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-0.5">
        <span className="text-sm font-medium tabular-nums text-foreground">
          {eur(line.amount)}
        </span>
        <span
          className={`text-xs ${paid ? "text-muted-foreground" : "text-warning"}`}
        >
          {paid ? "Paid" : "Awaiting payment"}
        </span>
      </span>
    </div>
  );
}
