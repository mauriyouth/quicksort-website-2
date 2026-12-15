import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { cn } from "cn";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Input,
  NativeSelect,
  NativeSelectOption,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Stat,
  StatLabel,
  StatUnit,
  StatValue,
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
  ToggleGroup,
  ToggleGroupItem,
} from "@quicksort-sas/ui";
import { formatNumber, t, tn, tNode } from "@quicksort/i18n";
import { chargeItemOf, socialChargesOf, type Aggregate, type ChargeItem, type BankRow, type FreelanceLine, type MoveLine, type SalaryLine, type StructureEntry } from "./actuals";
import { forfaitMonth, personMonths, revenueByEmployee, splitPeople, type PlResult } from "./pl";
import { chargesTotal, fmt, type ChargeRowKey, type TimeRowKey, MONTH_NAMES, pct, type FixedActuals, type FixedChargeLine, type FixedLineKey, type Hypotheses, type PlanResult, type VatActual, VAT_RATE } from "./model";

/**
 * Drill-down panel for the P&L rows "Chiffre d’affaires", "Salaires
 * consultants (brut)", "Freelances", "Salaires structure (brut)",
 * "Inter-contrats", "Encaissements clients", "TVA (effet trésorerie)", the
 * five fixed-charge lines and the P&L time lines (prod, bench, biz dev).
 * Closed months list the invoices, named people or Qonto transactions behind
 * the figure;
 * forecast months show the formula plus today's named team, the base the
 * forecast projects from.
 */
export type DetailKind = "ventes" | "departs" | "ca" | "sal" | "free" | "fs" | "fsCharged" | "inter" | "enc" | "tva" | "cotc" | "cots" | TimeRowKey | ChargeRowKey | FixedLineKey;

const TITLES: Record<DetailKind, string> = {
  ventes: t("Number of sales"),
  departs: t("Number of departures"),
  ca: t("Revenue"),
  sal: t("Consultants' salaries (gross)"),
  free: t("Freelancers"),
  fs: t("Overhead salaries (gross)"),
  fsCharged: t("Overhead loaded salaries"),
  inter: t("Inter-contract costs"),
  enc: t("Client collections"),
  tva: t("VAT (cash effect)"),
  cotc: t("Consultants' social charges"),
  cots: t("Overhead social charges"),
  tProd: t("Staff time on client work"),
  tBench: t("Staff time on the bench"),
  tBiz: t("Staff time on biz dev"),
  tConges: t("Leave and paid-leave provision"),
  cu: t("URSSAF and pension"),
  cmu: t("Health insurance"),
  ctr: t("Meal vouchers"),
  cme: t("Occupational health"),
  loyer: t("Rent and premises"),
  outils: t("Tools, cloud and AI licences"),
  marketing: t("Marketing, events and hospitality"),
  honoraires: t("Fees (accounting, legal)"),
  deplacements: t("Travel expenses"),
  divers: t("Miscellaneous"),
};

/** Narrows a URL value to a drill-down row (null when unknown). */
export function asDetailKind(v: string | null): DetailKind | null {
  return v && Object.prototype.hasOwnProperty.call(TITLES, v) ? (v as DetailKind) : null;
}

/** Classified Qonto debits per month (null = month not covered) and how to reclassify one. */
export type BankControl = {
  lines: (BankRow[] | null)[];
  unclassified: (BankRow[] | null)[];
  fixed: (FixedActuals | null)[];
  /** Saves a manual line; rejects with a displayable message (the change is then undone). */
  onClassify: (id: string, line: FixedChargeLine) => Promise<void>;
};

/** Who can be listed as structure staff, their periods, and how to change them. */
export type StructureControl = {
  employees: { id: string; name: string; detail: string; hired: string; exit: string | null }[];
  entries: StructureEntry[];
  /** Adds or updates a listing (entry) or removes it (null). */
  onSave: (employeeId: string, entry: StructureEntry | null) => Promise<void>;
};

const eur = (v: number) => `${fmt(v)} €`;
/** Daily costs to the cent, so that days × CJM matches the amount shown. */
const eurCents = (v: number) => `${formatNumber(v, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
/** dd/mm/yyyy: the same in both languages (en-GB, fr-FR). */
const frDate = (iso: string) => iso.split("-").reverse().join("/");
const dec = (v: number) => formatNumber(v, { maximumFractionDigits: 1 });

type BodyProps = {
  year: number;
  month: number;
  plan: PlanResult;
  agg: Aggregate;
  hypotheses: Hypotheses;
  multiplier: number;
  structure: StructureControl;
  bank: BankControl;
  /** Real VAT flows and the VAT payments behind them, per covered closed month. */
  vat: { vat: (VatActual | null)[]; remittances: (BankRow[] | null)[] };
  /** P&L view (time lines); null until computed. */
  pl: PlResult | null;
};

export function DetailPanel({
  kind,
  onMonth,
  onClose,
  ...body
}: BodyProps & {
  kind: DetailKind;
  onMonth: (m: number) => void;
  onClose: () => void;
}) {
  const { year, month, plan } = body;
  const actual = plan.actual[month];

  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent className="gap-0 data-[side=right]:sm:max-w-[640px]">
        <SheetHeader className="gap-2">
          <span className="label-mono">{TITLES[kind]}</span>
          <SheetTitle className="flex flex-wrap items-center gap-3 text-2xl">
            {MONTH_NAMES[month]} {year}{" "}
            <Badge variant={actual ? "secondary" : "outline"}>{actual ? t("Actual") : t("Forecast")}</Badge>
          </SheetTitle>
          <SheetDescription className="sr-only">{t("Month detail and the data behind the figure.")}</SheetDescription>
        </SheetHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-6 *:shrink-0">
          <ToggleGroup
            spacing={1}
            variant="outline"
            size="sm"
            aria-label={t("Month")}
            className="w-full flex-wrap"
            value={[String(month)]}
            onValueChange={(v) => { if (v[0] !== undefined) onMonth(Number(v[0])); }}
          >
            {MONTH_NAMES.map((name, m) => (
              <ToggleGroupItem
                key={name}
                value={String(m)}
                className={cn("px-2.5 text-xs", !plan.actual[m] && "text-muted-foreground")}
                title={plan.actual[m] ? t("Actual month") : t("Forecast month")}
              >
                {name}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>

          {kind === "ventes" || kind === "departs" ? <MovesBody key={kind} which={kind} {...body} />
          : kind === "ca" ? <RevenueBody {...body} />
          : kind === "sal" ? <SalaryBody {...body} />
          : kind === "fs" ? <StructureBody {...body} />
          : kind === "fsCharged" ? <StructureChargedBody {...body} />
          : kind === "inter" ? <InterBody {...body} />
          : kind === "enc" ? <CollectionBody {...body} />
          : kind === "tva" ? <VatBody {...body} />
          : kind === "cotc" || kind === "cots" ? <ChargesBody {...body} forStructure={kind === "cots"} />
          : kind === "cu" || kind === "cmu" || kind === "ctr" || kind === "cme" ? <ChargePaymentsBody key={kind} row={kind} {...body} />
          : kind === "free" ? <FreelanceBody {...body} />
          : kind === "tProd" || kind === "tBench" || kind === "tBiz" || kind === "tConges" ? <TimeBody key={kind} row={kind} {...body} />
          : <FixedBody key={kind} line={kind} {...body} />}
        </div>
      </SheetContent>
    </Sheet>
  );
}

const monthStartOf = (year: number, month: number) => `${year}-${String(month + 1).padStart(2, "0")}-01`;

/* ── Revenue ────────────────────────────────────────────────────────── */

const STATUS: Record<string, string> = { paid: t("Paid||invoice"), finalized: t("Issued||invoice") };

/** Invoices grouped by client, biggest client first; invoices keep their order within a client. */
function groupByClient<L extends { client?: string | null; amount: number }>(lines: L[]) {
  const groups = new Map<string, { client: string; total: number; lines: L[] }>();
  for (const l of lines) {
    const client = l.client?.trim() || t("No client");
    const g = groups.get(client) ?? { client, total: 0, lines: [] };
    g.total += l.amount;
    g.lines.push(l);
    groups.set(client, g);
  }
  return [...groups.values()].sort((a, b) => b.total - a.total || a.client.localeCompare(b.client, "fr"));
}

function RevenueBody({ month, plan, agg, hypotheses: H }: BodyProps) {
  const S = plan.series;
  const actual = plan.actual[month];
  const rows = agg.invoiceLines[month];
  const total = S.ca[month];
  const paid = rows?.filter((l) => l.status === "paid").reduce((acc, l) => acc + l.amount, 0) ?? 0;
  const byIssue = rows?.filter((l) => l.byIssueDate).length ?? 0;
  const byClient = groupByClient(rows ?? []);
  const nf = S.cons[month] * (H.pctFree / 100);
  const ns = S.cons[month] - nf;

  return (
    <>
      <PanelStats>
        <PanelStat label={t("Revenue excl. VAT")}>{eur(total)}</PanelStat>
        {actual ? (
          <>
            <PanelStat label={t("Invoices")}>{rows?.length ?? 0}</PanelStat>
            <PanelStat label={t("of which paid")}>{eur(paid)}</PanelStat>
          </>
        ) : (
          <>
            <PanelStat label={t("Staffed consultants||panel")}>{fmt(S.cons[month])}</PanelStat>
            <PanelStat label={t("Average daily rate (hypothesis)")}>{eur(H.tjm)}</PanelStat>
          </>
        )}
      </PanelStats>

      {actual && rows ? (
        <>
          {rows.length === 0 ? (
            <p className="m-0 text-sm text-muted-foreground">{t("No invoice issued or paid for this month.")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Invoice")}</TableHead>
                  <TableHead>{t("Status")}</TableHead>
                  <TableHead numeric>{t("Amount excl. VAT")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {byClient.flatMap((g) => [
                  <TableRow key={`client:${g.client}`} className="bg-muted/50 hover:bg-muted/50">
                    <TableHead scope="rowgroup" colSpan={2} className="whitespace-normal text-foreground">
                      {g.client}
                      <span className="ml-2 text-xs font-normal text-muted-foreground">{tn(g.lines.length, "{count} invoice", "{count} invoices")}</span>
                    </TableHead>
                    <TableCell numeric className="font-medium">{eur(g.total)}</TableCell>
                  </TableRow>,
                  ...g.lines.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="whitespace-normal pl-6">
                      <span className="font-medium">
                        {l.url ? <a href={l.url} target="_blank" rel="noreferrer">{l.number || t("No number")}</a> : l.number || t("No number")}
                      </span>
                      {(l.project || l.consultant) && (
                        <div className="text-xs text-muted-foreground">{[l.project, l.consultant].filter(Boolean).join(" · ")}</div>
                      )}
                      {l.byIssueDate && l.issueDate && <div className="text-xs text-muted-foreground">{t("No service month: issued on {date}", { date: frDate(l.issueDate) })}</div>}
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <Badge variant={l.status === "paid" ? "success" : "secondary"}>{STATUS[l.status] ?? l.status}</Badge>
                      {l.status === "paid" && l.paidAt && <div className="text-xs text-muted-foreground">{t("on {date}", { date: frDate(l.paidAt) })}</div>}
                    </TableCell>
                    <TableCell numeric>{eur(l.amount)}</TableCell>
                  </TableRow>
                  )),
                ])}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableHead scope="row" className="text-foreground" colSpan={2}>{t("Total")}</TableHead>
                  <TableCell numeric>{eur(total)}</TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          )}
          <p className="m-0 text-xs leading-relaxed text-muted-foreground">
            {agg.revenueBasis === "issue"
              ? t("Finalised or paid invoices (ignored invoices excluded), assigned to their issue month")
              : t("Finalised or paid invoices (ignored invoices excluded), assigned to their service month")}
            {byIssue > 0 && t("; with no service month, to their issue month ({invoices})", { invoices: tn(byIssue, "{count} invoice", "{count} invoices") })}
            {t(". Amounts excl. VAT.")}
          </p>
        </>
      ) : (
        <Formula>
          <FormulaRow label={t("Staffed freelancers ({share})", { share: pct(H.pctFree / 100) })}>{dec(nf)}</FormulaRow>
          <FormulaRow label={t("× {days} working days × daily rate", { days: fmt(plan.calendar.jo[month]) })}>{eur(nf * plan.calendar.jo[month] * H.tjm)}</FormulaRow>
          <FormulaRow label={t("Staffed employees")}>{dec(ns)}</FormulaRow>
          <FormulaRow label={t("× working days × month's TACI {taci} × daily rate", { taci: pct(plan.calendar.taci[month]) })}>{eur(ns * plan.calendar.jo[month] * plan.calendar.taci[month] * H.tjm)}</FormulaRow>
          <FormulaRow total label={`= ${t("Revenue")}`}>{eur(total)}</FormulaRow>
          <p className="m-0 text-xs leading-relaxed text-muted-foreground">
            {t("Forecast month: computed from the hypotheses. Change “Average billed daily rate”, “Target TACI of employees”, leave and RTT or sales / departures to adjust. Working days follow the calendar (public holidays excluded).")}
          </p>
        </Formula>
      )}
    </>
  );
}

/* ── Collections ────────────────────────────────────────────────────── */

const monthLabel = (iso: string) => {
  const [y, m] = iso.split("-").map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
};

function CollectionBody({ year, month, plan, agg, hypotheses: H }: BodyProps) {
  const S = plan.series;
  const actual = plan.actual[month];
  const rows = agg.encLines[month];
  const total = S.enc[month];
  const delays = (rows ?? [])
    .filter((l) => l.paidAt && l.issueDate)
    .map((l) => (Date.parse(l.paidAt!) - Date.parse(l.issueDate!)) / 86400000)
    .filter((d) => d >= 0);
  const avgDelay = delays.length ? Math.round(delays.reduce((a, b) => a + b, 0) / delays.length) : null;
  const lag = Math.max(0, Math.round(H.dso / 30));
  const source = month - lag;

  return (
    <>
      <PanelStats>
        <PanelStat label={t("Collected excl. VAT")}>{eur(total)}</PanelStat>
        {actual ? (
          <>
            <PanelStat label={t("Paid invoices")}>{rows?.length ?? 0}</PanelStat>
            <PanelStat label={t("Average payment time")}>{avgDelay === null ? "—" : t("{days} d", { days: avgDelay })}</PanelStat>
          </>
        ) : (
          <>
            <PanelStat label={t("Client payment time (hypothesis)")}>{t("{days} d", { days: fmt(H.dso) })}</PanelStat>
            <PanelStat label={t("Lag")}>{tn(lag, "{count} month", "{count} months")}</PanelStat>
          </>
        )}
      </PanelStats>

      {actual && rows ? (
        <>
          {rows.length === 0 ? (
            <p className="m-0 text-sm text-muted-foreground">{t("No invoice paid this month.")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Invoice")}</TableHead>
                  <TableHead>{t("Paid on")}</TableHead>
                  <TableHead numeric>{t("Amount excl. VAT")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="whitespace-normal">
                      <span className="font-medium">
                        {l.url ? <a href={l.url} target="_blank" rel="noreferrer">{l.number || t("No number")}</a> : l.number || t("No number")}
                      </span>
                      {l.client && <span className="text-xs text-muted-foreground"> · {l.client}</span>}
                      {(l.project || l.consultant) && (
                        <div className="text-xs text-muted-foreground">{[l.project, l.consultant].filter(Boolean).join(" · ")}</div>
                      )}
                      <div className="text-xs text-muted-foreground">
                        {[
                          l.periodMonth && t("Service {month}", { month: monthLabel(l.periodMonth) }),
                          l.issueDate && t("issued on {date}", { date: frDate(l.issueDate) }),
                        ].filter(Boolean).join(" · ")}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      {l.paidAt ? frDate(l.paidAt) : "—"}
                      {l.paidAt && l.issueDate && Date.parse(l.paidAt) >= Date.parse(l.issueDate) && (
                        <div className="text-xs text-muted-foreground">{t("{days} d", { days: Math.round((Date.parse(l.paidAt) - Date.parse(l.issueDate)) / 86400000) })}</div>
                      )}
                    </TableCell>
                    <TableCell numeric>{eur(l.amount)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableHead scope="row" className="text-foreground" colSpan={2}>{t("Total")}</TableHead>
                  <TableCell numeric>{eur(total)}</TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          )}
          <p className="m-0 text-xs leading-relaxed text-muted-foreground">
            {t("Paid invoices (ignored invoices excluded), assigned to their payment month whatever the service month. Amounts excl. VAT.")}
          </p>
        </>
      ) : (
        <Formula>
          {source >= 0 ? (
            <FormulaRow label={plan.actual[source] ? t("Revenue of {month} {year} (actual)", { month: MONTH_NAMES[source], year }) : t("Revenue of {month} {year} (forecast)", { month: MONTH_NAMES[source], year })}>{eur(S.ca[source])}</FormulaRow>
          ) : (
            <FormulaRow label={t("Revenue of {month} {year} (source month before the year)", { month: MONTH_NAMES[0], year })}>{eur(S.ca[0] ?? 0)}</FormulaRow>
          )}
          <FormulaRow total label={`= ${t("Collections")}`}>{eur(total)}</FormulaRow>
          <p className="m-0 text-xs leading-relaxed text-muted-foreground">
            {t("Forecast month: revenue is collected {lag} after the service month (client payment time {days} d ÷ 30, rounded).", { lag: tn(lag, "{count} month", "{count} months"), days: fmt(H.dso) })}
            {source < 0 && ` ${t("As the source month falls in the previous year, January's revenue is used.")}`} {t("Change “Client payment time” to adjust.")}
          </p>
        </Formula>
      )}
    </>
  );
}

/* ── VAT cash effect ────────────────────────────────────────────────── */

const signed = (v: number) => `${v < 0 ? "−" : "+"} ${eur(Math.abs(v))}`;

function VatBody({ month, plan, vat }: BodyProps) {
  const S = plan.series;
  const real = vat.vat[month];
  const paid = vat.remittances[month];
  const rate = `${fmt(VAT_RATE * 100)} %`;
  return (
    <>
      <PanelStats>
        <PanelStat label={t("Effect on cash")}>{signed(S.tva[month])}</PanelStat>
        <PanelStat label={t("VAT collected")}>{eur(S.tvaCol[month])}</PanelStat>
        <PanelStat label={t("VAT paid to the State")}>{eur(S.tvaRem[month])}</PanelStat>
      </PanelStats>

      <Formula>
        <FormulaRow label={real ? t("VAT collected (invoices paid this month)") : t("VAT collected ({rate} of collections)", { rate })}>{signed(S.tvaCol[month])}</FormulaRow>
        <FormulaRow label={real ? t("VAT paid to suppliers (Qonto spending of the month)") : t("VAT paid to suppliers ({rate} of freelancers and non-salary fixed costs)", { rate })}>{signed(-S.tvaDed[month])}</FormulaRow>
        <FormulaRow label={real ? t("VAT paid to the State (DGFIP payments of the month)") : t("VAT paid to the State (previous month's balance)")}>{signed(-S.tvaRem[month])}</FormulaRow>
        <FormulaRow total label={`= ${t("VAT effect on cash")}`}>{signed(S.tva[month])}</FormulaRow>
      </Formula>

      {real && paid ? (
        paid.length === 0 ? (
          <p className="m-0 text-sm text-muted-foreground">{t("No VAT payment to the State this month.")}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("DGFIP payment")}</TableHead>
                <TableHead>{t("Date")}</TableHead>
                <TableHead numeric>{t("Amount")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paid.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="whitespace-normal"><span className="font-medium">{r.label || r.counterparty || "DGFIP"}</span><div className="text-xs text-muted-foreground">{r.reference}</div></TableCell>
                  <TableCell className="whitespace-normal">{frDate((r.settled_at ?? r.emitted_at ?? "").slice(0, 10))}</TableCell>
                  <TableCell numeric>{eur(r.amount_cents / 100)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )
      ) : null}

      <p className="m-0 text-xs leading-relaxed text-muted-foreground">
        {real
          ? t("Actual month: VAT on client invoices paid this month, VAT reported by Qonto on the month's spending, and VAT payments to the DGFIP (reference “TVA-… CA3”).")
          : t("Estimate: {rate} on collections and on purchases subject to VAT (freelancers and non-salary fixed costs); the balance is paid the following month, never negative (a VAT credit is not refunded here).", { rate })}
        {" "}{t("The P&L stays excl. VAT: only cash is affected.")}
      </p>
    </>
  );
}

/* ── Structure salaries ─────────────────────────────────────────────── */

function StructureBody({ year, month, plan, agg, multiplier, structure }: BodyProps) {
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState("");
  const actual = plan.actual[month];
  const rows = agg.structureLines[month];
  const counted = rows.filter((l) => !l.staffed);
  const onMission = rows.filter((l) => l.missionDays).length;
  const total = plan.series.fs[month];
  const missing = counted.filter((l) => l.salary === null).length;
  const listed = new Map(structure.entries.map((s) => [s.employee_id, s]));
  const members = structure.employees.filter((e) => listed.has(e.id));
  const others = structure.employees.filter((e) => !listed.has(e.id));
  const save = async (id: string, entry: StructureEntry | null) => {
    setBusy(true);
    try {
      await structure.onSave(id, entry);
      setPick("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PanelStats>
        <PanelStat label={t("Total gross")}>{eur(total)}</PanelStat>
        <PanelStat label={t("People")}>{counted.length}</PanelStat>
        {onMission > 0 && <PanelStat label={t("On assignment")}>{onMission}</PanelStat>}
      </PanelStats>
      {missing > 0 && (
        <Alert variant="warning"><AlertDescription>
          {tn(missing, "{count} person with no salary on file for this month: counted at 0 €.", "{count} people with no salary on file for this month: counted at 0 €.")}
        </AlertDescription></Alert>
      )}
      {rows.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">{t("No overhead staff in post this month.")}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("Person")}</TableHead>
              <TableHead numeric>{t("Gross / month")}</TableHead>
              <TableHead numeric>{t("Gross for the month")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((l) => (
              <TableRow key={l.employeeId} className={l.staffed ? "opacity-50" : undefined}>
                <TableCell className="whitespace-normal">
                  <span className="font-medium">{l.name}</span>
                  {l.contractType && <span className="text-xs text-muted-foreground"> · {l.contractType}</span>}
                  {l.missionDays && (
                    <div>
                      <Badge variant="success">{t("On assignment")}</Badge>{" "}
                      <span className="text-xs text-muted-foreground">{t("{days} working days in consultants' salaries", { days: dec(l.missionDays) })}</span>
                    </div>
                  )}
                  {l.exitDate && <div className="text-xs text-muted-foreground">{l.exitDate < monthStartOf(year, month) ? t("Left on {date}", { date: frDate(l.exitDate) }) : t("Leaves on {date}", { date: frDate(l.exitDate) })}</div>}
                </TableCell>
                <TableCell numeric>{l.salary === null ? <span className="text-xs text-muted-foreground">{t("not on file")}</span> : eur(l.salary)}</TableCell>
                <TableCell numeric>
                  {eur(l.cost)}
                  {l.days && <div className="text-xs text-muted-foreground">{t("prorated {worked}/{total} working days", { worked: dec(l.days[0]), total: l.days[1] })}</div>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableHead scope="row" className="text-foreground" colSpan={2}>{t("Total")}</TableHead>
              <TableCell numeric>{eur(total)}</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      )}
      <p className="m-0 text-xs leading-relaxed text-muted-foreground">
        {actual
          ? t("Actual month: gross monthly salary in force for the month, for each overhead staff member in post.")
          : t("Forecast month: last known gross salary, for each overhead staff member in post this month (until they leave).")}{" "}
        {t("A period starting or ending mid-month: prorated on working days. Interns: stipend only. Social charges are on the “of which overhead social charges” line, under “Overhead loaded salaries”.")}{" "}
        {t("Working days on assignment (confirmed, active or completed, prorated on the allocation) move to consultants' salaries. Outside the period, and for other employees: consultant (inter-contract with no assignment).")}
      </p>

      <h3 className="m-0 mt-2 text-base font-medium">{t("Overhead staff")}</h3>
      {members.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">{t("No one is listed as overhead staff.")}</p>
      ) : (
        <Table>
          <TableBody>
            {members.map((e) => (
              <StructureMember key={e.id} employee={e} entry={listed.get(e.id)!} busy={busy} onSave={(entry) => save(e.id, entry)} />
            ))}
          </TableBody>
        </Table>
      )}
      <div className="flex flex-col gap-2">
        <label className="text-sm font-medium" htmlFor="bp-structure-pick">{t("Add to overhead staff")}</label>
        <div className="flex flex-wrap items-center gap-2">
          <NativeSelect id="bp-structure-pick" className="min-w-56 flex-1" value={pick} onChange={(e) => setPick(e.target.value)} disabled={busy}>
            <NativeSelectOption value="">{t("Choose an employee…")}</NativeSelectOption>
            {others.map((e) => (
              <NativeSelectOption key={e.id} value={e.id}>{e.name}{e.detail ? `, ${e.detail}` : ""}</NativeSelectOption>
            ))}
          </NativeSelect>
          <Button disabled={busy || !pick} onClick={() => save(pick, { employee_id: pick })}>
            {t("Add")}
          </Button>
        </div>
      </div>
    </>
  );
}

/** One structure member: period (empty = hire date / exit date) and removal. */
function StructureMember({
  employee: e,
  entry,
  busy,
  onSave,
}: {
  employee: StructureControl["employees"][number];
  entry: StructureEntry;
  busy: boolean;
  onSave: (entry: StructureEntry | null) => Promise<void>;
}) {
  const [start, setStart] = useState(entry.start_date ?? "");
  const [end, setEnd] = useState(entry.end_date ?? "");
  useEffect(() => {
    setStart(entry.start_date ?? "");
    setEnd(entry.end_date ?? "");
  }, [entry.start_date, entry.end_date]);
  const changed = start !== (entry.start_date ?? "") || end !== (entry.end_date ?? "");
  const invalid = !!start && !!end && end < start;
  return (
    <TableRow>
      <TableCell className="whitespace-normal">
        <span className="font-medium">{e.name}</span>
        {e.detail && <div className="text-xs text-muted-foreground">{e.detail}</div>}
        <div className="my-1.5 flex flex-wrap gap-2">
          <label className="inline-flex items-center gap-1.5">
            <span className="text-xs text-muted-foreground">{t("From||period")}</span>
            <Input type="date" className="h-8 w-auto text-sm md:text-sm" value={start} min={e.hired} onChange={(ev) => setStart(ev.target.value)} disabled={busy} />
          </label>
          <label className="inline-flex items-center gap-1.5">
            <span className="text-xs text-muted-foreground">{t("to||period")}</span>
            <Input type="date" className="h-8 w-auto text-sm md:text-sm" value={end} min={start || e.hired} onChange={(ev) => setEnd(ev.target.value)} disabled={busy} />
          </label>
        </div>
        <div className={cn("text-xs", invalid ? "text-destructive" : "text-muted-foreground")}>
          {invalid
            ? t("The end must come after the start.")
            : `${start ? t("From {date}||period", { date: frDate(start) }) : t("Since hiring ({date})", { date: frDate(e.hired) })} ${end ? t("to {date}", { date: frDate(end) }) : e.exit ? t("until leaving ({date})", { date: frDate(e.exit) }) : t("no end")}`}
        </div>
      </TableCell>
      <TableCell className="text-right align-top">
        {changed && (
          <Button
            size="sm"
            disabled={busy || invalid}
            onClick={() => onSave({ employee_id: entry.employee_id, start_date: start || null, end_date: end || null })}
          >
            {t("Save")}
          </Button>
        )}{" "}
        <Button variant="outline" size="sm" disabled={busy} onClick={() => onSave(null)}>
          {t("Remove||structure")}
        </Button>
      </TableCell>
    </TableRow>
  );
}

/* ── Salaries ───────────────────────────────────────────────────────── */

function SalaryBody({ year, month, plan, agg, hypotheses: H, multiplier }: BodyProps) {
  const S = plan.series;
  const actual = plan.actual[month];
  const rows = agg.salaryLines[month];
  const total = S.sal[month];
  const inter = S.inter[month];
  const missing = rows?.filter((l) => l.salary === null).length ?? 0;
  const current = agg.currentSalaried;
  const currentTotal = current.reduce((acc, l) => acc + l.cost, 0);
  const currentWithSalary = current.filter((l) => l.salary !== null).length;
  const salariedCount = dec(S.cons[month] * (1 - H.pctFree / 100));

  return (
    <>
      <PanelStats>
        <PanelStat label={t("Total gross")}>{eur(total)}</PanelStat>
        <PanelStat label={t("of which inter-contract")}>{eur(inter)}</PanelStat>
        <PanelStat label={actual ? t("Salaried consultants") : t("Staffed employees (est.)")}>{actual ? rows?.length ?? 0 : salariedCount}</PanelStat>
      </PanelStats>

      {actual && rows ? (
        <>
          {missing > 0 && (
            <Alert variant="warning"><AlertDescription>
              {tn(missing, "{count} consultant with no salary on file for this month: counted at 0 €.", "{count} consultants with no salary on file for this month: counted at 0 €.")}
            </AlertDescription></Alert>
          )}
          {rows.length === 0 ? (
            <p className="m-0 text-sm text-muted-foreground">{t("No active salaried consultant this month.")}</p>
          ) : (
            <SalaryRoster rows={rows} multiplier={multiplier} total={total} />
          )}
          <p className="m-0 text-xs leading-relaxed text-muted-foreground">
            {t("Gross monthly salary in force for the month (interns: stipend). Employer charges are on the “of which consultants' social charges” line, under “Consultants' loaded salaries”. Inter-contract = employee with no confirmed, active or completed assignment in the month. Freelancers are counted in the “Freelancers” line, employees with no assignment at all in overhead costs.")}
          </p>
        </>
      ) : (
        <Formula>
          <FormulaRow label={t("Staffed consultants||panel")}>{fmt(S.cons[month])}</FormulaRow>
          <FormulaRow label={t("× share of employees (1 − {share})", { share: pct(H.pctFree / 100) })}>{salariedCount}</FormulaRow>
          <FormulaRow label={t("× gross salary / month (hypothesis)")}>{eur(H.salaire)}</FormulaRow>
          <FormulaRow total label={`= ${TITLES.sal}`}>{eur(total)}</FormulaRow>
          <FormulaRow label={t("of which inter-contract (bench rate {rate})", { rate: pct(S.itc[month]) })}>{eur(inter)}</FormulaRow>
          <p className="m-0 text-xs leading-relaxed text-muted-foreground">
            {t("Forecast month: computed from the hypotheses. Change “Consultant gross salary / month”, “Share of freelancers” or “Target TACI of employees” to adjust.")}
          </p>
          <h3 className="m-0 mt-2 text-base font-medium">{t("Current salaried team")}</h3>
          {current.length === 0 ? (
            <p className="m-0 text-sm text-muted-foreground">{t("No salaried consultant in post today.")}</p>
          ) : (
            <>
              <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                {tn(current.length, "{count} salaried consultant in post today · actual gross salary {amount} / month", "{count} salaried consultants in post today · actual gross salary {amount} / month", { amount: eur(currentTotal) })}
                {currentWithSalary > 0 && ` · ${t("average {amount} (hypothesis: {hypothesis})", { amount: eur(currentTotal / currentWithSalary), hypothesis: eur(H.salaire) })}`}
              </p>
              <SalaryRoster rows={current} multiplier={multiplier} total={currentTotal} monthStart={monthStartOf(year, month)} />
            </>
          )}
        </Formula>
      )}
    </>
  );
}

/* ── P&L time lines ─────────────────────────────────────────────────── */

const TIME = {
  tProd: { days: "dProd", cost: "prod", what: t("client days"), noun: t("on client work") },
  tBench: { days: "dBench", cost: "bench", what: t("days with no assignment"), noun: t("on the bench") },
  tBiz: { days: "dBiz", cost: "bizdev", what: t("“internal” days"), noun: t("on biz dev") },
} as const;

/** Production margin and revenue of one consultant (closed month). */
function MarginCells({ ca, cost }: { ca: number; cost: number }) {
  const m = ca - cost;
  return (
    <>
      <TableCell numeric className={cn(m < 0 && "text-destructive")}>
        {eur(m)}
        {ca > 0 && <div className="text-xs text-muted-foreground">{pct(m / ca)}</div>}
      </TableCell>
      <TableCell numeric>{ca > 0 ? eur(ca) : "—"}</TableCell>
    </>
  );
}

const MARGIN_NOTE =
  t("Revenue = the month's invoices assigned to the consultant (same basis as revenue); margin = revenue − cost. Invoices with no consultant are not included.");

const CJM_NOTE = (H: Hypotheses) =>
  t("CJM = loaded cost of the month (salary + employer charges) ÷ forfait days ({year} d / 12 = {month} d per month, prorated on presence): it varies neither with leave nor with the length of the month.", { year: dec(H.joursForfait), month: dec(forfaitMonth(H)) });

/** Salaried time valued at each consultant's CJM (smoothed on the forfait): per person on closed months, the Plan's average consultant otherwise. */
function TimeBody({ row, month, plan, agg, hypotheses: H, pl }: BodyProps & { row: TimeRowKey }) {
  if (!pl) return null;
  if (row === "tConges") return <LeaveBody month={month} plan={plan} agg={agg} hypotheses={H} pl={pl} />;
  const time = TIME[row];
  const S = plan.series;
  const total = pl.series[row][month];
  const days = pl.series[time.days][month];
  const lines = agg.salaryLines[month];
  const people = plan.actual[month] && lines ? lines : null;
  const dayKey = ({ tProd: "dProd", tBench: "dBench", tBiz: "dBizdev" } as const)[row];
  const fm = forfaitMonth(H);
  const split = people ? splitPeople(personMonths(people, H), plan.calendar.jo[month] ?? 0, fm) : [];
  const withCa = row === "tProd";
  const revenue = withCa ? revenueByEmployee(agg.invoiceLines[month]) : {};
  const rows = people
    ? split
        .map((r, i) => ({ ...r, name: people[i].name, d: r[dayKey], v: r[time.cost], ca: revenue[r.employeeId] ?? 0 }))
        .filter((r) => r.d > 0 || r.v > 0 || r.ca > 0)
        .sort((a, b) => b.v - a.v)
    : [];
  const listed = rows.reduce((s, r) => s + r.v, 0);
  const listedCa = rows.reduce((s, r) => s + r.ca, 0);
  const std = plan.calendar.jo[month] ? (S.jo[month] / plan.calendar.jo[month]) * fm : 0;

  return (
    <>
      <PanelStats>
        <PanelStat label={t("Total {what}", { what: time.noun })}>{eur(total)}</PanelStat>
        <PanelStat label={t("Days {what}", { what: time.noun })}>{dec(days)}</PanelStat>
        <PanelStat label={t("Average CJM")}>{days > 0 ? eurCents(total / days) : "—"}</PanelStat>
      </PanelStats>

      {people ? (
        <>
          {pl.craIncomplete[month] && (
            <Alert variant="warning"><AlertDescription>
              {t("CRA incomplete this month, days not filled in are counted as bench: {people}.", {
                people: people
                  .filter((p) => (p.craMissing ?? 0) > 0)
                  .map((p) => `${p.name} (${t("{days} d", { days: dec(p.craMissing!) })})`)
                  .join(", "),
              })}
            </AlertDescription></Alert>
          )}
          {rows.length === 0 ? (
            <p className="m-0 text-sm text-muted-foreground">{t("No salaried consultant {what} this month.", { what: time.noun })}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Consultant")}</TableHead>
                  <TableHead numeric>{t("Loaded cost")}</TableHead>
                  <TableHead numeric>{t("Days")}</TableHead>
                  <TableHead numeric>{t("CJM")}</TableHead>
                  <TableHead numeric>{t("Amount")}</TableHead>
                  {withCa && <TableHead numeric>{t("Margin")}</TableHead>}
                  {withCa && <TableHead numeric>{t("Revenue||short")}</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.employeeId}>
                    <TableCell className="whitespace-normal">
                      <span className="font-medium">{r.name}</span>
                      {r.std > 0 && Math.abs(r.std - fm) > 0.01 && (
                        <div className="text-xs text-muted-foreground">{t("Present part of the month: base {days} d", { days: dec(r.std) })}</div>
                      )}
                    </TableCell>
                    <TableCell numeric>{eur(r.cost)}</TableCell>
                    <TableCell numeric>{dec(r.d)}</TableCell>
                    <TableCell numeric>{r.cjm > 0 ? eurCents(r.cjm) : "—"}</TableCell>
                    <TableCell numeric>{eur(r.v)}</TableCell>
                    {withCa && <MarginCells ca={r.ca} cost={r.v} />}
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableHead scope="row" className="text-foreground" colSpan={2}>{t("Total")}</TableHead>
                  <TableCell numeric>{dec(rows.reduce((s, r) => s + r.d, 0))}</TableCell>
                  <TableCell />
                  <TableCell numeric>{eur(listed)}</TableCell>
                  {withCa && <MarginCells ca={listedCa} cost={listed} />}
                </TableRow>
              </TableFooter>
            </Table>
          )}
          <p className="m-0 text-xs leading-relaxed text-muted-foreground">
            {t("Amount = CJM × {what}.", { what: time.what })} {CJM_NOTE(H)} {t("The cost of leave days goes on the “Leave and paid-leave provision” line.")}
            {withCa && ` ${MARGIN_NOTE}`}
          </p>
        </>
      ) : (
        <Formula>
          <FormulaRow label={t("Loaded cost of salaried consultants (salaries + charges)")}>
            {eur(S.sal[month] + S.cotc[month])}
          </FormulaRow>
          <FormulaRow label={t("÷ forfait days ({fte} FTE × {days} d)", { fte: dec(S.jo[month] / (plan.calendar.jo[month] || 1)), days: dec(fm) })}>
            {t("{days} d", { days: dec(std) })}
          </FormulaRow>
          <FormulaRow label={`= ${t("Average CJM")}`}>{std > 0 ? eurCents((S.sal[month] + S.cotc[month]) / std) : "—"}</FormulaRow>
          <FormulaRow label={t("× days {what}", { what: time.noun })}>{t("{days} d", { days: dec(days) })}</FormulaRow>
          <FormulaRow total label={`= ${TITLES[row]}`}>{eur(total)}</FormulaRow>
          <p className="m-0 text-xs leading-relaxed text-muted-foreground">
            {t("Forecast month: days on client work = employees' billed days (target TACI), days on biz dev = “Biz dev time” hypothesis ({share} of working days, within the days left), the rest on the bench.", { share: pct(H.pctBizdev / 100) })}
          </p>
        </Formula>
      )}
    </>
  );
}

/** Leave line: loaded cost not carried by worked days (leave vs the forfait) + paid-leave provision. */
function LeaveBody({ month, plan, agg, hypotheses: H, pl }: Pick<BodyProps, "month" | "plan" | "agg" | "hypotheses"> & { pl: PlResult }) {
  const S = plan.series;
  const total = pl.series.tConges[month];
  const lines = agg.salaryLines[month];
  const people = plan.actual[month] && lines ? lines : null;
  const split = people ? splitPeople(personMonths(people, H), plan.calendar.jo[month] ?? 0, forfaitMonth(H)) : [];
  const rows = people
    ? split
        .map((r, i) => ({ ...r, name: people[i].name, worked: r.dProd + r.dBizdev + r.dBench }))
        .filter((r) => Math.abs(r.conges) > 0.5)
        .sort((a, b) => b.conges - a.conges)
    : [];
  const ecart = total - S.cpc[month];

  return (
    <>
      <PanelStats>
        <PanelStat label={t("Total leave")}>{eur(total)}</PanelStat>
        <PanelStat label={t("Gap to the forfait")}>{eur(ecart)}</PanelStat>
        <PanelStat label={t("Paid-leave provision")}>{eur(S.cpc[month])}</PanelStat>
      </PanelStats>
      {people && rows.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("Consultant")}</TableHead>
              <TableHead numeric>{t("Forfait days")}</TableHead>
              <TableHead numeric>{t("Valued days")}</TableHead>
              <TableHead numeric>{t("CJM")}</TableHead>
              <TableHead numeric>{t("Gap")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.employeeId}>
                <TableCell className="font-medium whitespace-normal">{r.name}</TableCell>
                <TableCell numeric>{dec(r.std)}</TableCell>
                <TableCell numeric>{dec(r.worked)}</TableCell>
                <TableCell numeric>{r.cjm > 0 ? eurCents(r.cjm) : "—"}</TableCell>
                <TableCell numeric>{eur(r.conges)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <p className="m-0 text-xs leading-relaxed text-muted-foreground">
        {t("Gap to the forfait = loaded cost − CJM × valued days (client work, biz dev, bench): positive in months with leave, negative in months with more work than the forfait average. Paid-leave provision = leave earned − leave taken, valued and loaded. Over the year, the two largely offset each other.")} {CJM_NOTE(H)}
      </p>
    </>
  );
}

/** P&L line: structure staff at full loaded cost (gross + social charges + paid-leave provision). */
function StructureChargedBody({ month, plan, agg, hypotheses: H, pl }: BodyProps) {
  const S = plan.series;
  const rows = agg.structureLines[month].filter((l) => !l.staffed);
  const people = rows.map((l) => ({ l, c: chargesTotal(socialChargesOf(l, H)) }));
  const total = pl ? pl.series.fs[month] : S.fs[month] + S.cots[month] + S.cps[month];

  return (
    <>
      <PanelStats>
        <PanelStat label={t("Total loaded")}>{eur(total)}</PanelStat>
        <PanelStat label={t("People")}>{rows.length}</PanelStat>
      </PanelStats>
      <Formula>
        <FormulaRow label={TITLES.fs}>{eur(S.fs[month])}</FormulaRow>
        <FormulaRow label={`+ ${TITLES.cots}`}>{eur(S.cots[month])}</FormulaRow>
        <FormulaRow label={`+ ${t("Overhead paid-leave provision")}`}>{eur(S.cps[month])}</FormulaRow>
        <FormulaRow total label={`= ${TITLES.fsCharged}`}>{eur(total)}</FormulaRow>
      </Formula>
      {people.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("Person")}</TableHead>
              <TableHead numeric>{t("Gross for the month")}</TableHead>
              <TableHead numeric>{t("Charges")}</TableHead>
              <TableHead numeric>{t("Loaded")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {people.map(({ l, c }) => (
              <TableRow key={l.employeeId}>
                <TableCell className="whitespace-normal">
                  <span className="font-medium">{l.name}</span>
                  {l.contractType && <span className="text-xs text-muted-foreground"> · {l.contractType}</span>}
                  {l.salary === null && <div className="text-xs text-muted-foreground">{t("salary not on file")}</div>}
                </TableCell>
                <TableCell numeric>{eur(l.cost)}</TableCell>
                <TableCell numeric>{eur(c)}</TableCell>
                <TableCell numeric>{eur(l.cost + c)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell>{t("Total")}</TableCell>
              <TableCell numeric>{eur(people.reduce((acc, p) => acc + p.l.cost, 0))}</TableCell>
              <TableCell numeric>{eur(people.reduce((acc, p) => acc + p.c, 0))}</TableCell>
              <TableCell numeric>{eur(people.reduce((acc, p) => acc + p.l.cost + p.c, 0))}</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      )}
      <p className="m-0 text-xs leading-relaxed text-muted-foreground">
        {t("The per-person table does not include the paid-leave provision, computed globally. Days on assignment of overhead staff move to consultants' salaries. To change the list of overhead staff, open “Overhead salaries (gross)” in the Plan tab.")}
      </p>
    </>
  );
}

/* ── Social charges ─────────────────────────────────────────────────── */

function ChargesBody({ month, plan, agg, hypotheses: H, forStructure: structure }: BodyProps & { forStructure: boolean }) {
  const S = plan.series;
  const actual = plan.actual[month];
  // Structure lines exist for every month (measured or projected); consultant lines only for closed months.
  const rows = structure ? agg.structureLines[month] : actual ? agg.salaryLines[month] : null;
  const total = structure ? S.cots[month] : S.cotc[month];
  const people = (rows ?? []).map((l) => ({ l, c: socialChargesOf(l, H) }));
  const heads = (rows ?? []).reduce((acc, l) => acc + (l.contractType !== "Internship" && l.salary ? l.cost / l.salary : 0), 0);
  const salaried = S.cons[month] * (1 - H.pctFree / 100);
  const gross = structure ? S.fs[month] : S.sal[month];
  const perHead = H.mutuelle + H.ticketsResto + H.medecine / 12;

  return (
    <>
      <PanelStats>
        <PanelStat label={t("Total charges")}>{eur(total)}</PanelStat>
        <PanelStat label={t("i.e.")}>{t("{rate} of gross", { rate: gross ? pct(total / gross) : "—" })}</PanelStat>
        <PanelStat label={rows ? t("Employees (month equivalent)") : t("Employees (est.)")}>{dec(rows ? heads : salaried)}</PanelStat>
      </PanelStats>

      {rows ? (
        rows.length === 0 ? (
          <p className="m-0 text-sm text-muted-foreground">{structure ? t("No overhead employee this month.") : t("No consultant employee this month.")}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{structure ? t("Person") : t("Consultant")}</TableHead>
                <TableHead numeric>{t("Gross for the month")}</TableHead>
                <TableHead numeric>{t("URSSAF and pension")}</TableHead>
                <TableHead numeric>{t("Health insurance, vouchers, occupational health")}</TableHead>
                <TableHead numeric>{t("Total")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {people.map(({ l, c }) => (
                <TableRow key={l.employeeId}>
                  <TableCell className="whitespace-normal">
                    <span className="font-medium">{l.name}</span>
                    {l.contractType === "Internship" && <div className="text-xs text-muted-foreground">{t("internship: no charges")}</div>}
                    {l.salary === null && <div className="text-xs text-muted-foreground">{t("salary not on file")}</div>}
                    {l.salary !== null && l.cost < l.salary && <div className="text-xs text-muted-foreground">{t("prorated on the month ({share})", { share: pct(l.cost / l.salary) })}</div>}
                  </TableCell>
                  <TableCell numeric>{eur(l.cost)}</TableCell>
                  <TableCell numeric>{eur(c.urssaf)}</TableCell>
                  <TableCell numeric>{eur(c.mutuelle + c.tickets + c.medecine)}</TableCell>
                  <TableCell numeric>{eur(chargesTotal(c))}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell>{t("Total")}</TableCell>
                <TableCell numeric>{eur(people.reduce((acc, p) => acc + p.l.cost, 0))}</TableCell>
                <TableCell numeric>{eur(people.reduce((acc, p) => acc + p.c.urssaf, 0))}</TableCell>
                <TableCell numeric>{eur(people.reduce((acc, p) => acc + p.c.mutuelle + p.c.tickets + p.c.medecine, 0))}</TableCell>
                <TableCell numeric>{eur(total)}</TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        )
      ) : (
        <Formula>
          <FormulaRow label={TITLES.sal}>{eur(gross)}</FormulaRow>
          <FormulaRow label={t("× URSSAF and pension ({rate} %)", { rate: fmt(H.tauxCharges) })}>{eur((gross * H.tauxCharges) / 100)}</FormulaRow>
          <FormulaRow label={t("+ staffed employees (est. {count}) × {amount} / month", { count: dec(salaried), amount: eur(perHead) })}>{eur(salaried * perHead)}</FormulaRow>
          <FormulaRow total label={`= ${TITLES.cotc}`}>{eur(total)}</FormulaRow>
        </Formula>
      )}

      <p className="m-0 text-xs leading-relaxed text-muted-foreground">
        {t("URSSAF and pension = {rate} % of gross; per employee per month: health insurance {mutuelle}, meal vouchers {vouchers}, occupational health {health} ({healthYear} / year), prorated on the share of the month counted. Interns excluded. Hypotheses calibrated on the January–July 2026 accounts, editable in “Hypotheses” → Social charges.", { rate: fmt(H.tauxCharges), mutuelle: eur(H.mutuelle), vouchers: eur(H.ticketsResto), health: eur(H.medecine / 12), healthYear: eur(H.medecine) })}
      </p>
    </>
  );
}

/* ── Social-charge payments (Qonto) ─────────────────────────────────── */

const ITEM_OF: Record<ChargeRowKey, ChargeItem> = { cu: "urssaf", cmu: "mutuelle", ctr: "tickets", cme: "medecine" };

function ChargePaymentsBody({ row, month, plan, hypotheses: H, bank }: BodyProps & { row: ChargeRowKey }) {
  const item = ITEM_OF[row];
  const actual = plan.actual[month];
  const total = plan.series[row][month];
  const monthRows = bank.lines[month];
  const covered = actual && monthRows !== null;
  const payments = (monthRows ?? []).filter((r) => r.status === "completed" && chargeItemOf(r) === item);
  const paid = payments.reduce((acc, r) => acc + r.amount_cents, 0) / 100;
  const rule =
    item === "urssaf" ? t("{rate} % of employees' gross (consultants and overhead)", { rate: fmt(H.tauxCharges) })
    : item === "mutuelle" ? t("{amount} per employee per month", { amount: eur(H.mutuelle) })
    : item === "tickets" ? t("{amount} per employee per month", { amount: eur(H.ticketsResto) })
    : t("{amount} per employee per year, i.e. {monthly} per month", { amount: eur(H.medecine), monthly: eur(H.medecine / 12) });

  return (
    <>
      <PanelStats>
        <PanelStat label={t("In the plan (hypotheses)")}>{eur(total)}</PanelStat>
        <PanelStat label={t("Paid on Qonto")}>{covered ? eur(paid) : "—"}</PanelStat>
        <PanelStat label={t("Payments")}>{covered ? payments.length : "—"}</PanelStat>
      </PanelStats>

      {!covered ? (
        <p className="m-0 text-sm text-muted-foreground">
          {actual ? t("No Qonto data for this month.") : t("Forecast month: no payments yet.")}
        </p>
      ) : payments.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">{t("No “{line}” payment recognised on Qonto this month.", { line: TITLES[row] })}</p>
      ) : (
        <Table className="[&_td]:align-top">
          <TableHeader>
            <TableRow>
              <TableHead>{t("Date")}</TableHead>
              <TableHead>{t("Transaction")}</TableHead>
              <TableHead numeric>{t("Amount")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {payments.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="num text-[13px] text-muted-foreground">{bankDay(r) ? frDate(bankDay(r)) : "—"}</TableCell>
                <TableCell className="whitespace-normal">
                  <span className="font-medium">{r.counterparty || t("No counterparty")}</span>
                  {r.label && r.label !== r.counterparty && <div className="text-xs text-muted-foreground">{r.label}</div>}
                  {r.reference && <div className="text-xs text-muted-foreground">{r.reference}</div>}
                </TableCell>
                <TableCell numeric>{cents(r.amount_cents)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableHead scope="row" className="text-foreground" colSpan={2}>{t("Total")}</TableHead>
              <TableCell numeric>{eur(paid)}</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      )}

      <p className="m-0 text-xs leading-relaxed text-muted-foreground">
        {t("In the plan: {rule}, prorated on the month, interns excluded (hypotheses editable in “Hypotheses” → Social charges).", { rule })}{" "}
        {item === "urssaf"
          ? t("Paid on Qonto: settled debits of the month recognised by the payee's name, amounts incl. VAT. They serve as a check and do not change the plan: charges are often debited the following month and include the employee share.")
          : t("Paid on Qonto: settled debits of the month recognised by the payee's name, amounts incl. VAT. They serve as a check and do not change the plan: charges are often debited the following month.")}
      </p>
    </>
  );
}

/* ── Inter-contracts ────────────────────────────────────────────────── */

function InterBody({ year, month, plan, agg, hypotheses: H, multiplier }: BodyProps) {
  const S = plan.series;
  const actual = plan.actual[month];
  const rows = agg.salaryLines[month]?.filter((l) => !l.staffed) ?? null;
  const total = S.inter[month];
  const missing = rows?.filter((l) => l.salary === null).length ?? 0;
  const benched = agg.currentSalaried.filter((l) => !l.staffed);
  const benchedTotal = benched.reduce((acc, l) => acc + l.cost, 0);
  const share = S.sal[month] ? total / S.sal[month] : 0;

  return (
    <>
      <PanelStats>
        <PanelStat label={t("Inter-contract cost")}>{eur(total)}</PanelStat>
        <PanelStat label={actual ? t("Employees with no assignment") : t("Employees with no assignment (today)")}>{actual ? rows?.length ?? 0 : benched.length}</PanelStat>
        <PanelStat label={t("Share of consultants' salaries")}>{pct(share)}</PanelStat>
      </PanelStats>

      {actual && rows ? (
        <>
          {missing > 0 && (
            <Alert variant="warning"><AlertDescription>
              {tn(missing, "{count} consultant with no salary on file for this month: counted at 0 €.", "{count} consultants with no salary on file for this month: counted at 0 €.")}
            </AlertDescription></Alert>
          )}
          {rows.length === 0 ? (
            <p className="m-0 text-sm text-muted-foreground">{t("No salaried consultant on inter-contract this month.")}</p>
          ) : (
            <SalaryRoster rows={rows} multiplier={multiplier} total={total} />
          )}
          <p className="m-0 text-xs leading-relaxed text-muted-foreground">
            {t("Inter-contract = salaried consultant with no confirmed, active or completed assignment in the month. Cost = gross monthly salary (charges separate). Overhead staff never appear here.")}
          </p>
        </>
      ) : (
        <Formula>
          <FormulaRow label={TITLES.sal}>{eur(S.sal[month])}</FormulaRow>
          <FormulaRow label={t("× bench rate (1 − TACI − leave / working days)")}>{pct(S.itc[month])}</FormulaRow>
          <FormulaRow total label={`= ${TITLES.inter}`}>{eur(total)}</FormulaRow>
          <p className="m-0 text-xs leading-relaxed text-muted-foreground">
            {t("Forecast month: unoccupied share of employees, from “Target TACI of employees” and leave: 1 − month's TACI − leave / working days.")}
          </p>
          <h3 className="m-0 mt-2 text-base font-medium">{t("Employees with no assignment today")}</h3>
          {benched.length === 0 ? (
            <p className="m-0 text-sm text-muted-foreground">{t("No salaried consultant without an assignment today.")}</p>
          ) : (
            <>
              <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                {tn(benched.length, "{count} consultant with no assignment today · actual gross salary {amount} / month", "{count} consultants with no assignment today · actual gross salary {amount} / month", { amount: eur(benchedTotal) })}
              </p>
              <SalaryRoster rows={benched} multiplier={multiplier} total={benchedTotal} monthStart={monthStartOf(year, month)} />
            </>
          )}
        </Formula>
      )}
    </>
  );
}

/* ── Ventes / départs ───────────────────────────────────────────────── */

function MovesBody({ which, month, plan, agg }: BodyProps & { which: "ventes" | "departs" }) {
  const actual = plan.actual[month];
  const rows = (which === "ventes" ? agg.venteLines : agg.departLines)[month] ?? [];
  const count = plan.series[which][month];
  const free = rows.filter((l) => l.freelance).length;
  const ventes = which === "ventes";

  return (
    <>
      <PanelStats>
        <PanelStat label={ventes ? (actual ? t("Sales") : t("Sales (entered)")) : actual ? t("Departures") : t("Departures (entered)")}>{fmt(count)}</PanelStat>
        {!actual && <PanelStat label={ventes ? t("Assignments already planned") : t("Departures already planned")}>{rows.length}</PanelStat>}
        <PanelStat label={t("Of which freelancers")}>{free}</PanelStat>
      </PanelStats>

      {rows.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">
          {ventes
            ? actual ? t("No assignment started this month.") : t("No assignment starts this month so far.")
            : actual ? t("No departure this month.") : t("No departure planned this month so far.")}
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("Consultant")}</TableHead>
              {ventes && <TableHead>{t("Assignment")}</TableHead>}
              <TableHead>{ventes ? t("Start") : t("Exit")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((l: MoveLine, i) => (
              <TableRow key={`${l.employeeId}-${l.date}-${i}`}>
                <TableCell className="whitespace-normal">
                  <span className="font-medium">{l.name}</span>
                  {l.freelance && <span className="text-xs text-muted-foreground"> · {t("Freelancer")}</span>}
                </TableCell>
                {ventes && (
                  <TableCell className="whitespace-normal">
                    {l.project}
                    {l.client && <div className="text-xs text-muted-foreground">{l.client}</div>}
                  </TableCell>
                )}
                <TableCell className="whitespace-normal">
                  <span className="num">{frDate(l.date)}</span>
                  {!ventes && l.planned && <div className="text-xs text-muted-foreground">{t("planned")}</div>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <p className="m-0 text-xs leading-relaxed text-muted-foreground">
        {ventes
          ? t("Sale = confirmed, active or completed assignment starting in the month (the first staffing stands in for the signature date).")
          : t("Departure = exit (end date, else planned date) of a freelancer or a consultant; overhead staff only count if they were on assignment that month.")}
        {!actual && ` ${t("Forecast month: the plan's figure is the one entered in the table; the list shows what is already known.")}`}
      </p>
    </>
  );
}

/* ── Freelances ─────────────────────────────────────────────────────── */

/** Where a freelance line's cost comes from. */
const FREELANCE_SOURCE: Record<FreelanceLine["source"], string> = { invoice: t("Invoiced"), cra: t("CRA"), estimate: t("Estimate") };

function FreelanceBody({ year, month, plan, agg, hypotheses: H }: BodyProps) {
  const S = plan.series;
  const actual = plan.actual[month];
  const rows = agg.freelanceLines[month];
  const total = S.free[month];
  const days = rows?.reduce((acc, l) => acc + l.days, 0) ?? 0;
  // An invoiced freelancer's cost does not depend on a rate on file.
  const missing = rows?.filter((l) => l.rate === null && l.source !== "invoice").length ?? 0;
  const estimated = rows?.filter((l) => l.source === "estimate").length ?? 0;
  const invoiced = rows?.filter((l) => l.source === "invoice").length ?? 0;
  const current = agg.currentFreelancers;
  const rated = current.filter((l) => l.rate !== null);
  const avgRate = rated.length ? rated.reduce((acc, l) => acc + (l.rate ?? 0), 0) / rated.length : null;
  const nf = S.cons[month] * (H.pctFree / 100);
  const revenue = revenueByEmployee(agg.invoiceLines[month]);
  const listedCa = rows?.reduce((acc, l) => acc + (revenue[l.employeeId] ?? 0), 0) ?? 0;

  return (
    <>
      <PanelStats>
        <PanelStat label={t("Total cost")}>{eur(total)}</PanelStat>
        <PanelStat label={actual ? t("Billed days") : t("Days (est.)")}>{dec(actual ? days : nf * plan.calendar.jo[month])}</PanelStat>
        <PanelStat label={actual ? t("Staffed freelancers") : t("Freelancers (est.)")}>{actual ? rows?.length ?? 0 : dec(nf)}</PanelStat>
      </PanelStats>

      {actual && rows ? (
        <>
          {missing > 0 && (
            <Alert variant="warning"><AlertDescription>
              {tn(missing, "{count} freelancer with no daily rate on file: counted at 0 €.", "{count} freelancers with no daily rate on file: counted at 0 €.")}
            </AlertDescription></Alert>
          )}
          {rows.length === 0 ? (
            <p className="m-0 text-sm text-muted-foreground">{t("No freelancer staffed this month.")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Freelancer")}</TableHead>
                  <TableHead numeric>{t("Days")}</TableHead>
                  <TableHead numeric>{t("Rate / day")}</TableHead>
                  <TableHead numeric>{t("Cost")}</TableHead>
                  <TableHead numeric>{t("Margin")}</TableHead>
                  <TableHead numeric>{t("Revenue||short")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((l) => (
                  <TableRow key={l.employeeId}>
                    <TableCell className="whitespace-normal">
                      <span className="font-medium">{l.name}</span>
                      {l.exitDate && <div className="text-xs text-muted-foreground">{t("Ends on {date}", { date: frDate(l.exitDate) })}</div>}
                    </TableCell>
                    <TableCell numeric>
                      {dec(l.days)}
                      <div className="text-xs text-muted-foreground">{l.estimated ? t("estimated, no CRA") : t("CRA")}</div>
                    </TableCell>
                    <TableCell numeric>{l.rate === null ? <span className="text-xs text-muted-foreground">{t("not on file")}</span> : eur(l.rate)}</TableCell>
                    <TableCell numeric>
                      {eur(l.cost)}
                      <div className="text-xs text-muted-foreground">{FREELANCE_SOURCE[l.source]}</div>
                    </TableCell>
                    <MarginCells ca={revenue[l.employeeId] ?? 0} cost={l.cost} />
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableHead scope="row" className="text-foreground">{t("Total")}</TableHead>
                  <TableCell numeric>{dec(days)}</TableCell>
                  <TableCell />
                  <TableCell numeric>{eur(total)}</TableCell>
                  <MarginCells ca={listedCa} cost={total} />
                </TableRow>
              </TableFooter>
            </Table>
          )}
          <p className="m-0 text-xs leading-relaxed text-muted-foreground">
            {t("Days = “Client Project” days entered in the CRA (half-day = 0.5)")}
            {estimated > 0 && t("; with no CRA this month, the assignment's working days × allocation ({freelancers})", { freelancers: tn(estimated, "{count} freelancer", "{count} freelancers") })}.{" "}
            {t("Cost = days × daily rate in force")}
            {invoiced > 0 && t("; replaced by the excl.-VAT total of invoices received for the month, rejected invoices excluded ({freelancers})", { freelancers: tn(invoiced, "{count} freelancer", "{count} freelancers") })}.
            {" "}{MARGIN_NOTE}
          </p>
        </>
      ) : (
        <Formula>
          <FormulaRow label={t("Staffed consultants||panel")}>{fmt(S.cons[month])}</FormulaRow>
          <FormulaRow label={t("× share of freelancers ({share})", { share: pct(H.pctFree / 100) })}>{dec(nf)}</FormulaRow>
          <FormulaRow label={t("× working days in the month")}>{fmt(plan.calendar.jo[month])}</FormulaRow>
          <FormulaRow label={t("× freelancer daily cost (hypothesis)")}>{eur(H.coutFree)}</FormulaRow>
          <FormulaRow total label={`= ${TITLES.free}`}>{eur(total)}</FormulaRow>
          <p className="m-0 text-xs leading-relaxed text-muted-foreground">
            {t("Forecast month: computed from the hypotheses. Change “Freelancer daily cost” or “Share of freelancers” to adjust. Working days follow the calendar (public holidays excluded).")}
          </p>
          <h3 className="m-0 mt-2 text-base font-medium">{t("Current freelancers")}</h3>
          {current.length === 0 ? (
            <p className="m-0 text-sm text-muted-foreground">{t("No freelancer in post today.")}</p>
          ) : (
            <>
              <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                {tn(current.length, "{count} freelancer today", "{count} freelancers today")}
                {avgRate !== null && ` · ${t("actual average rate {amount} / day (hypothesis: {hypothesis})", { amount: eur(avgRate), hypothesis: eur(H.coutFree) })}`}
              </p>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("Freelancer")}</TableHead>
                    <TableHead>{t("Status")}</TableHead>
                    <TableHead numeric>{t("Rate / day")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {current.map((l) => {
                    const gone = !!l.exitDate && l.exitDate < monthStartOf(year, month);
                    return (
                      <TableRow key={l.employeeId} className={gone ? "opacity-50" : undefined}>
                        <TableCell className="whitespace-normal">
                          <span className="font-medium">{l.name}</span>
                          {l.exitDate && <div className="text-xs text-muted-foreground">{gone ? t("Left on {date}", { date: frDate(l.exitDate) }) : t("Planned end on {date}", { date: frDate(l.exitDate) })}</div>}
                        </TableCell>
                        <TableCell className="whitespace-normal">
                          <Badge variant={l.staffed ? "success" : "secondary"}>{l.staffed ? t("Staffed") : t("No assignment")}</Badge>
                        </TableCell>
                        <TableCell numeric>{l.rate === null ? <span className="text-xs text-muted-foreground">{t("not on file")}</span> : eur(l.rate)}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </>
          )}
        </Formula>
      )}
    </>
  );
}

/* ── Fixed charges (Qonto) ─────────────────────────────────────────── */

const LINE_OPTIONS: { value: FixedChargeLine; label: string }[] = [
  ...(["loyer", "outils", "marketing", "honoraires", "deplacements", "divers"] as const).map((k) => ({ value: k, label: TITLES[k] })),
  { value: "hors_charges_fixes", label: t("Not a fixed cost") },
];
const HYPOTHESIS_OF: Record<FixedLineKey, keyof Hypotheses> = {
  loyer: "fLoyer", outils: "fOutils", marketing: "fMarketing", honoraires: "fHonoraires", deplacements: "fDeplacements", divers: "fDivers",
};
const SERIES_OF: Record<FixedLineKey, "fl" | "fo" | "fm" | "fh" | "fdp" | "fd"> = {
  loyer: "fl", outils: "fo", marketing: "fm", honoraires: "fh", deplacements: "fdp", divers: "fd",
};
const cents = (c: number) => eur(c / 100);
const bankDay = (r: BankRow) => (r.settled_at ?? r.emitted_at ?? "").slice(0, 10);

function FixedBody({ line, month, plan, hypotheses: H, bank }: BodyProps & { line: FixedLineKey }) {
  const [others, setOthers] = useState(false);
  const [error, setError] = useState("");
  const actual = plan.actual[month];
  const total = plan.series[SERIES_OF[line]][month];
  const hypothesis = H[HYPOTHESIS_OF[line]];
  const monthRows = bank.lines[month];
  const covered = actual && monthRows !== null;
  useEffect(() => {
    setOthers(false);
    setError("");
  }, [month]);

  if (!covered) {
    // Mean of the last three covered closed months of the year, if any.
    const recent = bank.fixed.filter((f): f is FixedActuals => f !== null).slice(-3);
    const mean = recent.length ? recent.reduce((acc, f) => acc + f[line], 0) / recent.length : null;
    const months = tn(recent.length, "last closed month", "last {count} closed months");
    return (
      <>
        <PanelStats>
          <PanelStat label={t("Amount excl. VAT (hypothesis)")}>{eur(total)}</PanelStat>
          <PanelStat label={mean === null ? t("Actual average") : t("Actual average ({months})", { months })}>{mean === null ? "—" : eur(mean)}</PanelStat>
        </PanelStats>
        <p className="m-0 text-xs leading-relaxed text-muted-foreground">
          {actual
            ? t("No Qonto data for this month: hypothesis shown.")
            : t("Forecast month: “{line}” hypothesis ({amount} / month), editable in the Hypotheses tab.", { line: TITLES[line], amount: eur(hypothesis) })}{" "}
          {mean === null
            ? t("No closed month of the year is covered by Qonto yet.")
            : tn(recent.length, "Actual average: classified Qonto transactions excl. VAT over the last covered closed month.", "Actual average: classified Qonto transactions excl. VAT over the last {count} covered closed months.")}
        </p>
      </>
    );
  }

  const mine = monthRows.filter((r) => r.status === "completed" && r.line === line);
  const rows = others ? bank.unclassified[month] ?? [] : mine;
  const toReview = mine.filter((r) => r.needs_review).length;
  const classify = async (id: string, next: FixedChargeLine) => {
    setError("");
    try {
      await bank.onClassify(id, next);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Reclassifying failed."));
    }
  };

  return (
    <>
      <PanelStats>
        <PanelStat label={t("Total excl. VAT")}>{eur(total)}</PanelStat>
        <PanelStat label={t("Transactions")}>{mine.length}</PanelStat>
        <PanelStat label={t("To check")}>{toReview}</PanelStat>
      </PanelStats>
      {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="m-0 text-base font-medium">{others ? t("Not fixed costs and unclassified") : TITLES[line]}</h3>
        <Button variant="link" size="sm" className="h-auto px-0 text-left whitespace-normal" onClick={() => setOthers(!others)}>
          {others ? t("Back to “{line}”", { line: TITLES[line] }) : t("See transactions that are not fixed costs or unclassified")}
        </Button>
      </div>
      {rows.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">{others ? t("No non-fixed-cost transaction this month.") : t("No transaction classified on this line this month.")}</p>
      ) : (
        <Table className="[&_td]:align-top">
          <TableHeader>
            <TableRow>
              <TableHead>{t("Date")}</TableHead>
              <TableHead>{t("Transaction")}</TableHead>
              <TableHead numeric>{t("Amount excl. VAT")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="num text-[13px] text-muted-foreground">{bankDay(r) ? frDate(bankDay(r)) : "—"}</TableCell>
                <TableCell className="whitespace-normal">
                  <span className="font-medium">{r.counterparty || t("No counterparty")}</span>
                  {r.needs_review && <> <Badge variant="warning">{t("to check")}</Badge></>}
                  {r.manual_line && <> <Badge variant="outline">{t("corrected")}</Badge></>}
                  {r.label && r.label !== r.counterparty && <div className="text-xs text-muted-foreground">{r.label}</div>}
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <NativeSelect
                      size="sm"
                      className="max-w-full"
                      aria-label={r.counterparty ? t("Line for {name}", { name: r.counterparty }) : t("Line for the transaction")}
                      value={r.line ?? ""}
                      onChange={(e) => e.target.value && void classify(r.id, e.target.value as FixedChargeLine)}
                    >
                      {r.line === null && <NativeSelectOption value="">{t("Unclassified")}</NativeSelectOption>}
                      {LINE_OPTIONS.map((o) => (
                        <NativeSelectOption key={o.value} value={o.value}>{o.label}</NativeSelectOption>
                      ))}
                    </NativeSelect>
                    {r.needs_review && r.line && (
                      <Button variant="outline" size="sm" onClick={() => void classify(r.id, r.line!)}>
                        {t("Confirm||classification")}
                      </Button>
                    )}
                  </div>
                </TableCell>
                <TableCell numeric>
                  {cents(r.amount_ht_cents)}
                  {r.amount_cents !== r.amount_ht_cents && <div className="text-xs text-muted-foreground">{t("{amount} incl. VAT", { amount: cents(r.amount_cents) })}</div>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          {!others && (
            <TableFooter>
              <TableRow>
                <TableHead scope="row" className="text-foreground" colSpan={2}>{t("Total")}</TableHead>
                <TableCell numeric>{eur(total)}</TableCell>
              </TableRow>
            </TableFooter>
          )}
        </Table>
      )}
      <p className="m-0 text-xs leading-relaxed text-muted-foreground">
        {t("Settled Qonto debits, classified by AI (Kimi) or corrected by hand, amounts excl. VAT (incl. VAT − VAT; with no known VAT, excl. = incl.). Changing a transaction's line recomputes the plan; the correction serves as an example for future classifications.")}
      </p>
    </>
  );
}

/* ── Shared ─────────────────────────────────────────────────────────── */

/** Named salaried consultants. With `monthStart` (forecast), people whose
 *  exit falls before that month are greyed out. */
function SalaryRoster({
  rows,
  multiplier,
  total,
  monthStart,
}: {
  rows: SalaryLine[];
  multiplier: number;
  total: number;
  monthStart?: string;
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t("Consultant")}</TableHead>
          <TableHead>{t("Status")}</TableHead>
          <TableHead numeric>{t("Gross / month")}</TableHead>
          <TableHead numeric>{t("Gross for the month")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((l) => {
          const gone = !!monthStart && !!l.exitDate && l.exitDate < monthStart;
          return (
            <TableRow key={l.employeeId} className={gone ? "opacity-50" : undefined}>
              <TableCell className="whitespace-normal">
                <span className="font-medium">{l.name}</span>
                {l.contractType && <span className="text-xs text-muted-foreground"> · {l.contractType}</span>}
                {l.exitDate && <div className="text-xs text-muted-foreground">{gone ? t("Left on {date}", { date: frDate(l.exitDate) }) : t("Planned departure on {date}", { date: frDate(l.exitDate) })}</div>}
              </TableCell>
              <TableCell className="whitespace-normal">
                <Badge variant={l.staffed ? "success" : "secondary"}>{l.staffed ? t("Staffed") : t("Inter-contract")}</Badge>
                {l.missionDays && <div className="text-xs text-muted-foreground">{t("overhead, {days} d on assignment", { days: dec(l.missionDays) })}</div>}
              </TableCell>
              <TableCell numeric>{l.salary === null ? <span className="text-xs text-muted-foreground">{t("not on file")}</span> : eur(l.salary)}</TableCell>
              <TableCell numeric>
                {eur(l.cost)}
                {l.contractType === "Internship" && <span className="text-xs text-muted-foreground"> {t("internship")}</span>}
                {l.days && <div className="text-xs text-muted-foreground">{t("prorated {worked}/{total} working days outside overhead", { worked: dec(l.days[0]), total: dec(l.days[1]) })}</div>}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableHead scope="row" className="text-foreground" colSpan={3}>{t("Total")}</TableHead>
          <TableCell numeric>{eur(total)}</TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  );
}

/** Key figures at the top of the panel (one row of stats). */
function PanelStats({ children }: { children: ReactNode }) {
  return (
    <div className="@container/stats rounded-lg border border-border bg-card p-4">
      <div className="grid grid-cols-1 divide-y divide-border *:py-3 *:first:pt-0 *:last:pb-0 @md/stats:auto-cols-fr @md/stats:grid-flow-col @md/stats:divide-x @md/stats:divide-y-0 @md/stats:*:px-4 @md/stats:*:py-0 @md/stats:*:first:pl-0 @md/stats:*:last:pr-0">
        {children}
      </div>
    </div>
  );
}

function PanelStat({ label, children }: { label: ReactNode; children: ReactNode }) {
  const m = typeof children === "string" ? children.match(/^(.*\S)\s*€$/) : null;
  return (
    <Stat size="sm">
      <StatValue className="group-data-[size=sm]/stat:text-[20px]">{m ? <>{m[1]}<StatUnit>€</StatUnit></> : children}</StatValue>
      <StatLabel>{label}</StatLabel>
    </Stat>
  );
}

/** Forecast formula: one operand per line, the result in bold. */
function Formula({ children }: { children: ReactNode }) {
  return <div className="flex flex-col [&>p]:mt-3">{children}</div>;
}

function FormulaRow({ label, total, children }: { label: ReactNode; total?: boolean; children: ReactNode }) {
  return (
    <div
      className={cn(
        "flex items-baseline justify-between gap-4 border-b py-2.5 text-sm",
        total ? "border-foreground/30 font-medium text-foreground" : "border-border text-muted-foreground",
      )}
    >
      <span>{label}</span>
      <strong className="num font-medium whitespace-nowrap text-foreground">{children}</strong>
    </div>
  );
}
