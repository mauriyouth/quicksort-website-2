import { useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink } from "lucide-react";
import { Badge, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@quicksort-sas/ui";
import type { InvoiceLine } from "./ops/business-plan/actuals";
import { kEur } from "./ops/business-plan/model";
import type { Turnover } from "./ops/business-plan/turnover";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const eur = (v: number) => `${Math.round(v).toLocaleString("en-GB").replace(/,/g, " ")} €`;
const share = (part: number, total: number) => (total > 0 ? `${Math.round((part / total) * 100)} %` : "—");

type ClientGroup = { key: string; client: string; via: string | null; total: number; lines: InvoiceLine[] };

/** Invoices of the month grouped by end client (intermediary shown as "via"), biggest first. */
function byClient(lines: InvoiceLine[]): ClientGroup[] {
  const groups = new Map<string, ClientGroup>();
  for (const l of lines) {
    const key = l.clientId ?? (l.endClient || l.client || "—");
    const g = groups.get(key) ?? { key, client: l.endClient || l.client || "No client", via: null, total: 0, lines: [] };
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
              <Badge variant="outline">{closed ? "Invoiced" : "Projected"}</Badge>
            </div>
            <SheetDescription>
              {closed
                ? "Finalized and paid invoices whose service month is this month (else their issue date)."
                : "Open month: projected by the business plan from the consultants forecast, their billed days and the target daily rate."}
            </SheetDescription>
          </div>

          <div className="flex items-center gap-1" role="group" aria-label="Month">
            <button
              type="button"
              aria-label="Previous month"
              disabled={m === 0}
              onClick={() => setM(m - 1)}
              className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground hover:text-foreground disabled:opacity-40"
            >
              <ChevronLeft size={16} />
            </button>
            <div className="grid flex-1 grid-cols-12 gap-0.5">
              {MONTHS.map((name, i) => (
                <button
                  key={name}
                  type="button"
                  aria-label={`${name}: ${kEur(monthly[i] ?? 0)}`}
                  aria-pressed={i === m}
                  onClick={() => setM(i)}
                  className={`h-8 rounded-md text-[11px] transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                    i === m
                      ? "bg-accent font-medium text-foreground"
                      : actual[i]
                        ? "text-foreground hover:bg-accent/50"
                        : "text-muted-foreground hover:bg-accent/50"
                  }`}
                >
                  {name[0]}
                </button>
              ))}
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
            <Stat value={kEur(total)} label={delta === null ? "Turnover HT" : `HT · ${delta > 0 ? "+" : ""}${delta} % vs ${MONTHS[m - 1].slice(0, 3)}`} />
            <Stat value={String(Math.round(detail.cons[m] ?? 0))} label="Consultants" />
            <Stat value={detail.dailyRate[m] ? eur(detail.dailyRate[m]) : "—"} label={`Daily rate · ${Math.round(detail.billedDays[m] ?? 0)} days`} />
          </dl>

          <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-sm">
            <Split label="CDI" value={salaried} total={total} color="var(--chart-1)" />
            <Split label="Freelance" value={free} total={total} color="var(--chart-2)" />
            {none > 0 && <Split label="No consultant" value={none} total={total} color="var(--chart-2)" hollow />}
          </ul>
        </SheetHeader>

        {closed ? (
          groups.length ? (
            groups.map((g) => (
              <section key={g.key} aria-label={g.client}>
                <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-muted px-6 py-2.5">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate label-mono text-foreground">{g.client}</span>
                    {g.via && <span className="truncate text-xs text-muted-foreground">via {g.via}</span>}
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
            <p className="m-0 p-6 text-sm text-muted-foreground">No invoice on file for {MONTHS[m]}.</p>
          )
        ) : (
          <div className="flex flex-col gap-2 p-6 text-sm text-muted-foreground">
            <p className="m-0">
              {Math.round(detail.cons[m] ?? 0)} consultants forecast ({detail.pctFree} % freelancers), about{" "}
              {Math.round(detail.billedDays[m] ?? 0)} billed days at {eur(detail.tjm)} a day.
            </p>
            <p className="m-0">
              The hypotheses and the monthly sales and exits are set in Operations › Business plan.
            </p>
          </div>
        )}
      </div>
    </SheetContent>
  );
}

function InvoiceRow({ line }: { line: InvoiceLine }) {
  return (
    <div className="flex items-center gap-3.5 border-b border-border px-6 py-3">
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-baseline justify-between gap-3">
          <span className="flex min-w-0 items-center gap-2">
            <span className={`truncate text-[15px] font-medium ${line.consultant ? "text-foreground" : "text-muted-foreground"}`}>
              {line.consultant || "No consultant"}
            </span>
            {line.freelance && <Badge variant="outline">Freelance</Badge>}
            {line.status === "finalized" && <Badge variant="outline">Unpaid</Badge>}
          </span>
          <span className="shrink-0 text-sm font-medium tabular-nums text-foreground">{eur(line.amount)}</span>
        </span>
        <span className="flex items-center gap-1.5 truncate text-[13px] text-muted-foreground">
          {line.project || "No project"}
          {line.number && <span className="font-mono text-[11px]">· {line.number}</span>}
          {line.byIssueDate && <span>· by issue date</span>}
          {line.url && (
            <a
              href={line.url}
              target="_blank"
              rel="noreferrer"
              aria-label={`Open invoice ${line.number}`}
              className="text-muted-foreground hover:text-foreground"
            >
              <ExternalLink size={12} />
            </a>
          )}
        </span>
      </span>
    </div>
  );
}

function Split({ label, value, total, color, hollow }: { label: string; value: number; total: number; color: string; hollow?: boolean }) {
  return (
    <li className="flex items-center gap-2">
      <span
        aria-hidden
        className="inline-block size-2.5 rounded-[2px]"
        style={hollow ? { boxShadow: `inset 0 0 0 1px ${color}` } : { background: color }}
      />
      <span className="flex-1 text-muted-foreground">{label}</span>
      <span className="tabular-nums text-foreground">{eur(value)}</span>
      <span className="w-12 text-right text-xs tabular-nums text-muted-foreground">{share(value, total)}</span>
    </li>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-lg border border-border bg-card px-3.5 py-2.5">
      <dd className="m-0 text-xl font-medium tracking-[-0.02em] tabular-nums text-foreground">{value}</dd>
      <dt className="text-xs text-muted-foreground">{label}</dt>
    </div>
  );
}
