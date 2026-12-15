import { Badge, Card, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@quicksort-sas/ui";
import { cn } from "cn";
import { t, tn } from "@quicksort/i18n";
import type { DetailKind } from "./DetailPanel";
import { fmt, MONTH_NAMES, pct } from "./model";
import { plRows, type ClientMargin, type ClientMargins, type MarginCell, type MarginChannel, type PlResult } from "./pl";
import { ACTUAL, CELL, DRILL, LAB, LAB_BG, ROW, SectionRow, SectionTitle, TOT } from "./table-styles";

/**
 * Business plan › P&L tab: the plan read as the margin cascade of the
 * "Marge opérationnelle" spreadsheet, then production margin by client on
 * the closed months. Figures come from pl.ts (pure, unit-tested).
 */
export function PlView({
  year,
  pl,
  margins,
  onDetail,
}: {
  year: number;
  pl: PlResult;
  margins: ClientMargins | null;
  onDetail: (kind: DetailKind, month: number) => void;
}) {
  const rows = plRows(pl);
  const actualCount = pl.actual.filter(Boolean).length;
  const lastActual = Math.max(0, actualCount - 1);
  const partial = pl.craIncomplete.some(Boolean);
  return (
    <>
      <section aria-labelledby="bp-marges" className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <SectionTitle id="bp-marges" title={t("P&L as a margin cascade")}>
            {t("Salaried consultants’ time valued at their CJM, smoothed over the day-based contract: client days in direct costs, days without a mission on the bench, “internal” days in business development. Leave cost and the paid-leave provision are in indirect costs.")}
          </SectionTitle>
          <span className="ml-auto text-xs text-muted-foreground">{t("Scroll horizontally →")}</span>
        </div>
        <Card className="py-0">
          <Table aria-labelledby="bp-marges" className="min-w-[1356px] table-fixed">
            <colgroup>
              <col className="w-[240px]" />
              {MONTH_NAMES.map((name) => <col key={name} className="w-[84px]" />)}
              <col className="w-[112px]" />
            </colgroup>
            <TableHeader>
              <TableRow className="bg-card hover:bg-card">
                <th scope="col" className={cn(LAB, "num h-auto bg-card py-2.5 text-sm font-medium")}>{year}</th>
                {MONTH_NAMES.map((name, m) => (
                  <TableHead key={name} numeric className={cn("h-auto px-2 py-2 align-bottom first:pl-2 last:pr-3", pl.actual[m] && ACTUAL)}>
                    <span className="flex flex-col items-end gap-1">
                      <span>{name}</span>
                      {pl.actual[m] ? <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">{t("Actual")}</Badge> : <span className="text-faint">{t("Q{n}", { n: Math.floor(m / 3) + 1 })}</span>}
                    </span>
                  </TableHead>
                ))}
                <TableHead numeric className="h-auto border-l border-border px-3 py-2 align-bottom">{t("Total")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) =>
                r.kind === "section" ? (
                  <SectionRow key={r.label} label={r.label} />
                ) : (
                  <TableRow key={r.label} className={ROW[r.kind]}>
                    {r.key ? (
                      <th scope="row" className={cn(LAB, LAB_BG[r.kind], "p-0")}>
                        <button
                          type="button"
                          className={cn(DRILL, "px-3 text-left underline decoration-muted-foreground decoration-dotted underline-offset-[3px]")}
                          onClick={() => onDetail(r.key!, lastActual)}
                          title={t("View details")}
                        >
                          {r.label} <span className="text-muted-foreground no-underline" aria-hidden="true">›</span>
                        </button>
                      </th>
                    ) : (
                      <th scope="row" className={cn(LAB, LAB_BG[r.kind])}>{r.label}</th>
                    )}
                    {r.values.map((v, m) =>
                      r.key ? (
                        <TableCell key={m} numeric className={cn("h-auto p-0 first:pl-0 last:pr-0", pl.actual[m] && ACTUAL)}>
                          <button
                            type="button"
                            className={cn(DRILL, "num px-2 text-right")}
                            onClick={() => onDetail(r.key!, m)}
                            aria-label={t("{row}, {month} details", { row: r.label, month: MONTH_NAMES[m] })}
                          >
                            {fmt(v)}
                          </button>
                        </TableCell>
                      ) : (
                        <TableCell
                          key={m}
                          numeric
                          className={cn(CELL, pl.actual[m] && ACTUAL)}
                          title={r.indicator && pl.craIncomplete[m] ? t("Incomplete CRA: unfilled days counted as bench") : undefined}
                        >
                          {r.indicator && pl.craIncomplete[m] && <span className="mr-1 text-muted-foreground" aria-label={t("Incomplete CRA")}>*</span>}
                          {r.kind === "pct" ? pct(v) : fmt(v)}
                        </TableCell>
                      ),
                    )}
                    <TableCell numeric className={TOT}>
                      {r.total === null ? "" : r.kind === "pct" ? pct(r.total) : fmt(r.total)}
                    </TableCell>
                  </TableRow>
                ),
              )}
            </TableBody>
          </Table>
        </Card>
        <p className="m-0 max-w-[96ch] text-xs leading-relaxed text-muted-foreground">
          {t("Cash EBITDA includes depreciation (in overhead costs): it matches the Plan tab’s EBIT.")}{" "}
          {partial
            ? t("Actual months: days read from the CRAs, each consultant’s loaded cost (salary, social charges, paid-leave provision) spread pro rata over their days; * incomplete CRA, unfilled days are counted as bench.")
            : t("Actual months: days read from the CRAs, each consultant’s loaded cost (salary, social charges, paid-leave provision) spread pro rata over their days.")}{" "}
          {t("Forecast: client-work days from the TACI, biz dev from the “Biz dev time” hypothesis, the rest on the bench.")}
        </p>
      </section>

      <ClientMarginsTable margins={margins} />
    </>
  );
}

const MONEY = "h-auto px-2 py-2 first:pl-2 last:pr-2";
const GROUP_START = "border-l border-border";

/** TJM, CJM and margin derived from a cell. */
const derived = (c: MarginCell) => ({
  tjm: c.days > 0 ? c.ca / c.days : null,
  cjm: c.days > 0 ? c.cost / c.days : null,
  marge: c.ca - c.cost,
});

function Cells({ c, withPct }: { c: MarginCell; withPct?: boolean }) {
  const d = derived(c);
  const neg = d.marge < 0;
  return (
    <>
      <TableCell numeric className={cn(MONEY, GROUP_START)}>{c.days ? fmt(c.days) : "—"}</TableCell>
      <TableCell numeric className={MONEY}>{fmt(c.ca)}</TableCell>
      <TableCell numeric className={MONEY}>{d.tjm === null ? "—" : fmt(d.tjm)}</TableCell>
      <TableCell numeric className={MONEY}>{d.cjm === null ? "—" : fmt(d.cjm)}</TableCell>
      <TableCell numeric className={cn(MONEY, neg && "text-destructive")}>{fmt(d.marge)}</TableCell>
      {withPct && (
        <TableCell numeric className={cn(MONEY, neg && "text-destructive")}>{c.ca > 0 ? pct(d.marge / c.ca) : "—"}</TableCell>
      )}
    </>
  );
}

function MarginRow({ r, total }: { r: ClientMargin; total?: boolean }) {
  // Sub-rows only when the client is reached through at least one intermediary.
  const channels = r.via.length > 0 ? r.channels : [];
  return (
    <>
      <TableRow className={total ? ROW.key : channels.length ? ROW.total : ROW.line}>
        <th scope="row" className={cn(LAB, total ? LAB_BG.key : channels.length ? LAB_BG.total : LAB_BG.line, "whitespace-normal")}>{r.client}</th>
        <MarginCells m={r} />
      </TableRow>
      {channels.map((c) => <ChannelRow key={c.via ?? ""} c={c} />)}
    </>
  );
}

function ChannelRow({ c }: { c: MarginChannel }) {
  return (
    <TableRow className={ROW.sub}>
      <th scope="row" className={cn(LAB, LAB_BG.sub, "pl-7 whitespace-normal")}>{c.via ? t("via {name}", { name: c.via }) : t("direct")}</th>
      <MarginCells m={c} />
    </TableRow>
  );
}

function MarginCells({ m }: { m: Pick<ClientMargin, "interne" | "externe" | "nonAffecte" | "total"> }) {
  return (
    <>
      <Cells c={m.interne} />
      <Cells c={m.externe} />
      <TableCell numeric className={cn(MONEY, GROUP_START)}>{m.nonAffecte ? fmt(m.nonAffecte) : "—"}</TableCell>
      <Cells c={m.total} withPct />
    </>
  );
}

const SUB = [t("Days"), t("Revenue||short"), t("TJM"), t("CJM"), t("Margin")];

function ClientMarginsTable({ margins }: { margins: ClientMargins | null }) {
  const n = margins?.months ?? 0;
  return (
    <section aria-labelledby="bp-clients" className="flex min-w-0 flex-col gap-4">
      <SectionTitle id="bp-clients" title={n ? tn(n, "Production margin by client · {count} month", "Production margin by client · {count} months") : t("Production margin by client")}>
        {t("Actual months only. Salaried = salaried consultants (CRA days × CJM), freelance = freelancers (their cost for the month). Revenue is attached to the project’s end client, even when billed through an intermediary; the breakdown by intermediary appears under the client. A client worked for but not yet invoiced keeps its row, with a negative margin.")}
      </SectionTitle>
      {!margins || n === 0 || margins.rows.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">{n === 0 ? t("No closed month this year.") : t("No invoice and no client day in the closed months.")}</p>
      ) : (
        <Card className="overflow-x-auto py-0">
          <Table aria-labelledby="bp-clients" className="min-w-[1480px]">
            <TableHeader>
              <TableRow className="bg-card hover:bg-card">
                <th scope="col" rowSpan={2} className={cn(LAB, "h-auto bg-card py-2.5 text-sm font-medium")}>{t("Client")}</th>
                <TableHead colSpan={5} className={cn("h-auto px-2 py-2 text-center", GROUP_START)}>{t("Salaried (employees)")}</TableHead>
                <TableHead colSpan={5} className={cn("h-auto px-2 py-2 text-center", GROUP_START)}>{t("Freelance (freelancers)")}</TableHead>
                <TableHead rowSpan={2} numeric className={cn("h-auto px-2 py-2 align-bottom", GROUP_START)}>{t("Unassigned||margin")}</TableHead>
                <TableHead colSpan={6} className={cn("h-auto px-2 py-2 text-center", GROUP_START)}>{t("Total")}</TableHead>
              </TableRow>
              <TableRow className="bg-card hover:bg-card">
                {[0, 1].flatMap((g) =>
                  SUB.map((s, i) => <TableHead key={`${g}${s}`} numeric className={cn("h-auto px-2 py-2", i === 0 && GROUP_START)}>{s}</TableHead>),
                )}
                {[...SUB, t("Margin %")].map((s, i) => <TableHead key={`t${s}`} numeric className={cn("h-auto px-2 py-2", i === 0 && GROUP_START)}>{s}</TableHead>)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {margins.rows.map((r) => <MarginRow key={r.clientId ?? ""} r={r} />)}
              <MarginRow r={margins.total} total />
            </TableBody>
          </Table>
        </Card>
      )}
    </section>
  );
}
