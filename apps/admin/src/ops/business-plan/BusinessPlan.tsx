import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, Download, RefreshCw, RotateCcw } from "lucide-react";
import { DetailPanel, asDetailKind, type DetailKind } from "./DetailPanel";
import { ACTUAL, CELL, DRILL, LAB, LAB_BG, ROW, SectionRow, SectionTitle, TOT } from "./table-styles";
import { PlView } from "./PlView";
import { clientMargins, computePl, personMonths } from "./pl";
import { businessPlanXlsx, type ExportYear } from "./export-xlsx";
import { db, errorMessage, isMissingRelationError } from "@quicksort/hr-db";
import { cn } from "cn";
import { formatDate, t, tn } from "@quicksort/i18n";
import {
  Alert,
  AlertDescription,
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  ButtonGroup,
  ButtonGroupText,
  Card,
  CardContent,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  CardHeader,
  CardTitle,
  Input,
  NativeSelect,
  NativeSelectOption,
  Stat,
  StatGroup,
  StatLabel,
  StatSource,
  StatUnit,
  StatValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@quicksort-sas/ui";
import { PageAlerts } from "../../ui";
import { loadWorkspace } from "../../hr/data";
import { BankError, useBankApi, type BankStatus } from "./bank";
import {
  aggregateActuals,
  aggregateFixedCharges,
  aggregateVat,
  socialCharges,
  loadCra,
  loadExtensions,
  loadFreelancerInvoices,
  loadInvoices,
  loadSavedPlan,
  loadProjectIntermediaries,
  loadStructureStaff,
  saveSavedPlan,
  setStructure,
  type Aggregate,
  type BankRow,
  type CraRow,
  type FreelancerInvoiceRow,
  type PlanSources,
  type RevenueBasis,
  type SavedPlan,
  type StructureEntry,
} from "./actuals";
import {
  computePlan,
  DEFAULT_HYPOTHESES,
  firstOpenMonth,
  fmt,
  HYPOTHESIS_KEYS,
  migrateHypotheses,
  craIncompleteNote,
  kEur,
  MONTH_NAMES,
  num,
  pct,
  planRows,
  type FixedChargeLine,
  type FixedLineKey,
  type HypothesisKey,
  type Hypotheses,
  type MonthInput,
  type PlanResult,
} from "./model";

/**
 * Operations › Business plan. Monthly consulting P&L for one year: closed
 * months come from real data (actuals.ts), open months are projected from
 * the hypotheses (model.ts). Hypotheses and forecast sales / departures
 * are saved per year in business_plans. Layout follows the "Business plan
 * 2027" design mockup, on admin tokens.
 */

type Field = { key: HypothesisKey; label: string; unit: string; step?: number };
const GROUPS: { title: string; fields: Field[] }[] = [
  { title: t("Activity and pricing"), fields: [
    { key: "tjm", label: t("Average billed daily rate (TJM)"), unit: "€" },
    { key: "taci", label: t("Target TACI of salaried staff (leave included)"), unit: "%", step: 0.5 },
    { key: "congesAn", label: t("Paid leave per employee / year"), unit: t("d||unit") },
    { key: "rttAn", label: t("RTT per employee / year"), unit: t("d||unit") },
    { key: "joursForfait", label: t("Days worked / year (day-based contract, CJM base)"), unit: t("d||unit") },
    { key: "pctFree", label: t("Share of freelancers"), unit: "%" },
    { key: "pctBizdev", label: t("Consultants' biz dev time (internal days, P&L view)"), unit: "%", step: 0.5 },
  ] },
  { title: t("Production costs"), fields: [
    { key: "coutFree", label: t("Freelance daily cost"), unit: "€" },
    { key: "salaire", label: t("Consultant gross salary / month"), unit: "€", step: 100 },
    { key: "commFactor", label: t("Factoring commission on revenue"), unit: "%", step: 0.1 },
    { key: "primeIC", label: t("Sales rep bonus per sale"), unit: "€", step: 50 },
    { key: "primeChasseur", label: t("Recruiter bonus per sale"), unit: "€", step: 50 },
  ] },
  { title: t("Monthly fixed costs"), fields: [
    { key: "fPresident", label: t("President's loaded salary"), unit: "€", step: 500 },
    { key: "fLoyer", label: t("Rent and premises"), unit: "€", step: 100 },
    { key: "fOutils", label: t("Tools, cloud, AI licences"), unit: "€", step: 100 },
    { key: "fMarketing", label: t("Marketing, events and hospitality"), unit: "€", step: 100 },
    { key: "fHonoraires", label: t("Fees"), unit: "€", step: 100 },
    { key: "fDeplacements", label: t("Travel expenses"), unit: "€", step: 100 },
    { key: "fDivers", label: t("Miscellaneous"), unit: "€", step: 100 },
    { key: "fAmort", label: t("Depreciation, amortisation and provisions"), unit: "€", step: 100 },
  ] },
  { title: t("Social charges"), fields: [
    { key: "tauxCharges", label: t("Employer URSSAF and pension"), unit: t("% of gross"), step: 0.5 },
    { key: "mutuelle", label: t("Health insurance per employee / month"), unit: "€", step: 10 },
    { key: "ticketsResto", label: t("Meal vouchers per employee / month"), unit: "€", step: 10 },
    { key: "medecine", label: t("Occupational health per employee / year"), unit: "€", step: 10 },
  ] },
  { title: t("Cash and tax"), fields: [
    { key: "tresoDebut", label: t("Cash on 1 January"), unit: "€", step: 1000 },
    { key: "dso", label: t("Client payment delay"), unit: t("days||unit"), step: 30 },
    { key: "tauxIS", label: t("Corporate tax rate applied"), unit: "%", step: 0.5 },
  ] },
];

type View = "plan" | "pl" | "hyp";

type Loaded = Omit<PlanSources, "cra" | "cjmMultiplier"> & { salariesVisible: boolean };

const BASES: { id: RevenueBasis; param: string; label: string; text: string }[] = [
  { id: "period", param: "prestation", label: t("Service month"), text: t("by service month") },
  { id: "issue", param: "emission", label: t("Issue date"), text: t("by issue date") },
];
type Draft = { hyp: Record<HypothesisKey, string>; ventes: string[]; departs: string[] };

const untyped = () => db() as unknown as SupabaseClient;
const FIXED_KEYS: readonly string[] = ["loyer", "outils", "marketing", "honoraires", "deplacements", "divers"] satisfies FixedLineKey[];
const isFixedKey = (k: string): k is FixedLineKey => FIXED_KEYS.includes(k);
/** Background sync on page open when the last run is older than this. */
const SYNC_STALE_MS = 12 * 3600_000;
/** Follow-up runs while a partial sync still has work left. */
const MAX_SYNC_RELAUNCHES = 10;

/** "just now", "12 min ago", "3 h ago", "2 d ago". */
function ago(iso: string, now: number): string {
  const min = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (min < 1) return t("just now");
  if (min < 60) return t("{n} min ago", { n: min });
  const h = Math.round(min / 60);
  return h < 24 ? t("{n} h ago", { n: h }) : t("{n} d ago", { n: Math.round(h / 24) });
}
const str = (v: number) => String(v);

/** One year's monthly inputs: actuals where closed, the entered sales / departures elsewhere. */
function monthInputs(
  agg: Aggregate,
  h: Hypotheses,
  ventes: (m: number) => number,
  departs: (m: number) => number,
  fixed: ReturnType<typeof aggregateFixedCharges>["fixed"],
  vat: ReturnType<typeof aggregateVat>["vat"],
): MonthInput[] {
  return agg.months.map((actual, m) => ({
    actual,
    ventes: ventes(m),
    departs: departs(m),
    structure: agg.structure[m],
    structureCp: agg.structureLines[m].reduce((acc, l) => (l.contractType !== "Internship" && l.salary ? acc + l.cost : acc), 0),
    fixed: fixed[m] ?? undefined,
    vat: vat[m] ?? undefined,
    cotConsultants: agg.salaryLines[m] ? socialCharges(agg.salaryLines[m]!, h) : undefined,
    cotStructure: socialCharges(agg.structureLines[m], h),
  }));
}

/** A year between today's and the selected one: what its saved plan needs. */
type PrevYear = { year: number; saved: SavedPlan | null; cra: CraRow[]; freelancerInvoices: FreelancerInvoiceRow[]; bankRows: BankRow[] | null };
/** Where a year starts: consultants and cash at the end of the year before (null = cash is a hypothesis). */
type YearStart = { cons: number; treso: number | null };

/** Saved plan, CRA days and Qonto rows of a year other than the one on screen. */
async function loadYear(client: SupabaseClient, bankApi: ReturnType<typeof useBankApi>, y: number): Promise<PrevYear> {
  const [s, c, rows, fi] = await Promise.all([
    loadSavedPlan(client, y).catch(() => null),
    loadCra(client, y).catch(() => []),
    // No Qonto: that year's fixed charges and VAT stay on hypotheses.
    bankApi.transactions(y).catch(() => null),
    // No freelancer invoices table (or no access): the CRA × rate estimate stands.
    loadFreelancerInvoices(client, y).catch(() => []),
  ]);
  return { year: y, saved: s, cra: c, freelancerInvoices: fi, bankRows: rows };
}

/**
 * A year other than the one on screen, from its saved plan (real months,
 * then the saved hypotheses, sales and departures, else the data defaults),
 * starting from `cons` consultants and, when known, `treso` cash.
 */
function projectYear(
  base: Loaded,
  basis: RevenueBasis,
  today: Date,
  coverage: string | null,
  p: PrevYear,
  cons: number,
  treso: number | null,
): { plan: PlanResult; h: Hypotheses } {
  const open = firstOpenMonth(p.year, today);
  const a = aggregateActuals({ ...base, cjmMultiplier: 1, internMultiplier: 1, cra: p.cra, freelancerInvoices: p.freelancerInvoices, revenueBasis: basis }, p.year, open, today);
  const h = { ...DEFAULT_HYPOTHESES };
  const savedHyp = migrateHypotheses(p.saved?.hypotheses);
  for (const k of HYPOTHESIS_KEYS) h[k] = savedHyp[k] ?? a.seeds[k] ?? DEFAULT_HYPOTHESES[k];
  if (treso != null) h.tresoDebut = treso;
  const rowsCov = p.bankRows ? coverage : null;
  const plan = computePlan(
    h,
    monthInputs(
      a, h,
      (m) => p.saved?.monthly?.ventes?.[m] ?? a.avgVentes,
      (m) => p.saved?.monthly?.departs?.[m] ?? a.plannedDeparts[m],
      aggregateFixedCharges(p.bankRows ?? [], p.year, open, rowsCov).fixed,
      aggregateVat(base.invoices, p.bankRows ?? [], p.year, open, rowsCov).vat,
    ),
    cons,
    p.year,
  );
  return { plan, h };
}

/** Years in the multi-year Excel export: the one on screen and the ones after it. */
const EXPORT_YEARS = 3;

export function BusinessPlan({ actorEmail }: { actorEmail: string }) {
  const today = useMemo(() => new Date(), []);
  // Plan (P&L + chart) or Hypothèses, kept in the URL so the tab is linkable.
  const [params, setParams] = useSearchParams();
  // Current year by default, so the months already elapsed show measured figures.
  // Kept in the URL (?annee=) so a shared drill-down opens on the same year.
  const yearParam = Number(params.get("annee"));
  const year = Number.isInteger(yearParam) && yearParam >= 2000 && yearParam <= 2100 ? yearParam : today.getFullYear();
  const setYear = (y: number) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (y === today.getFullYear()) next.delete("annee");
        else next.set("annee", String(y));
        // A drill-down belongs to one year.
        next.delete("detail");
        next.delete("mois");
        return next;
      },
      { replace: true },
    );
  const view: View = params.get("vue") === "hypotheses" ? "hyp" : params.get("vue") === "pl" ? "pl" : "plan";
  const setView = (v: View) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (v === "hyp") next.set("vue", "hypotheses");
        else if (v === "pl") next.set("vue", "pl");
        else next.delete("vue");
        return next;
      },
      { replace: true },
    );
  // Revenue month: period of service (default) or issue date, also kept in the URL.
  const basis = BASES.find((b) => b.param === params.get("ca")) ?? BASES[0];
  const setBasis = (id: RevenueBasis) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id === "period") next.delete("ca");
        else next.set("ca", BASES.find((b) => b.id === id)!.param);
        return next;
      },
      { replace: true },
    );
  const [base, setBase] = useState<Loaded | null>(null);
  const [cra, setCra] = useState<PlanSources["cra"] | null>(null);
  const [freelancerInvoices, setFreelancerInvoices] = useState<FreelancerInvoiceRow[]>([]);
  const [saved, setSaved] = useState<SavedPlan | null>(null);
  /** Years from today's to the one before the selected year: their saved plans carry headcount and cash forward. */
  const [prev, setPrev] = useState<{ year: number; years: PrevYear[] } | null>(null);
  const prevYears = prev?.year === year ? prev.years : null;
  const [tableMissing, setTableMissing] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  /** Open drill-down panel: which P&L row and month (null = closed), in the URL
   *  (?detail=tBiz&mois=8, month 1–12) so the panel can be shared as a link. */
  const detailKind = asDetailKind(params.get("detail"));
  const detailMonth = Number(params.get("mois"));
  const detail: { kind: DetailKind; month: number } | null = detailKind
    ? { kind: detailKind, month: Number.isInteger(detailMonth) && detailMonth >= 1 && detailMonth <= 12 ? detailMonth - 1 : 0 }
    : null;
  const setDetail = (d: { kind: DetailKind; month: number } | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (d) {
          next.set("detail", d.kind);
          next.set("mois", String(d.month + 1));
        } else {
          next.delete("detail");
          next.delete("mois");
        }
        return next;
      },
      { replace: true },
    );

  // Qonto debits behind the fixed-charge rows. Any failure leaves the plan on hypotheses.
  const bankApi = useBankApi();
  const [bankStatus, setBankStatus] = useState<BankStatus | null>(null);
  const [bankRows, setBankRows] = useState<BankRow[]>([]);
  /** Year whose transactions are in bankRows (null = none loaded): other years stay on hypotheses. */
  const [rowsYear, setRowsYear] = useState<number | null>(null);
  /** Manual lines saved (or being saved) here, re-applied over any reload that started before them. */
  const manualLines = useRef(new Map<string, FixedChargeLine>());
  const [loadNote, setLoadNote] = useState("");
  const [syncNote, setSyncNote] = useState("");
  const bankNote = syncNote || loadNote;
  const [syncing, setSyncing] = useState(false);
  const [bankVersion, setBankVersion] = useState(0);
  const autoSynced = useRef(false);

  const bankError = (e: unknown) =>
    e instanceof BankError && e.status === 409 ? t("Connect Qonto in the invoicing settings.")
      : e instanceof BankError && e.status !== 0 ? e.message
        : t("Qonto data unavailable.");

  useEffect(() => {
    let cancelled = false;
    setLoadNote("");
    (async () => {
      const status = await bankApi.status();
      if (cancelled) return;
      setBankStatus(status);
      const rows = await bankApi.transactions(year);
      if (cancelled) return;
      const local = manualLines.current;
      setBankRows(rows.map((r) => {
        const line = local.get(r.id);
        return line && r.manual_line !== line ? { ...r, manual_line: line, line, needs_review: false } : r;
      }));
      setRowsYear(year);
    })().catch((e) => {
      if (cancelled) return;
      setRowsYear(null);
      setLoadNote(bankError(e));
    });
    return () => {
      cancelled = true;
    };
  }, [bankApi, year, bankVersion]);

  const syncQonto = useCallback(async () => {
    setSyncing(true);
    setSyncNote("");
    try {
      for (let run = 0; run <= MAX_SYNC_RELAUNCHES; run++) {
        const result = await bankApi.sync();
        const status = await bankApi.status();
        setBankStatus(status);
        if (result.status === "locked") {
          setSyncNote(t("A sync is already running."));
          break;
        }
        // Relaunch only for work left by the time budget, not after a Qonto error.
        const more = result.status === "partial" && !status.state.lastError && (result.remaining > 0 || !status.state.backfillDone);
        if (!more) break;
      }
    } catch (e) {
      setSyncNote(bankError(e));
    } finally {
      setSyncing(false);
      setBankVersion((v) => v + 1);
    }
  }, [bankApi]);

  // Background refresh on page open when the last run is stale.
  useEffect(() => {
    if (!bankStatus || autoSynced.current) return;
    autoSynced.current = true;
    const last = bankStatus.state.lastRunAt;
    if (!last || Date.now() - Date.parse(last) > SYNC_STALE_MS) void syncQonto();
  }, [bankStatus, syncQonto]);

  async function classifyBank(id: string, line: FixedChargeLine) {
    const before = bankRows.find((r) => r.id === id);
    if (!before) return;
    const patch = (r: BankRow) => (r.id === id ? { ...r, manual_line: line, line, needs_review: false } : r);
    manualLines.current.set(id, line);
    setBankRows((rows) => rows.map(patch));
    if (before.needs_review) setBankStatus((s) => s && { ...s, reviewCount: Math.max(0, s.reviewCount - 1) });
    try {
      await bankApi.classify(id, line);
    } catch (e) {
      if (manualLines.current.get(id) === line) {
        if (before.manual_line) manualLines.current.set(id, before.manual_line as FixedChargeLine);
        else manualLines.current.delete(id);
      }
      setBankRows((rows) => rows.map((r) => (r.id === id ? before : r)));
      if (before.needs_review) setBankStatus((s) => s && { ...s, reviewCount: s.reviewCount + 1 });
      throw new Error(bankError(e));
    }
  }

  // Year-independent sources, loaded once.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const client = untyped();
      const [ws, invoices, extensions, structureStaff, projectIntermediary] = await Promise.all([
        loadWorkspace(),
        loadInvoices(client).catch((e) => (isMissingRelationError(e) ? [] : Promise.reject(e))),
        loadExtensions(client).catch((e) => (isMissingRelationError(e) ? [] : Promise.reject(e))),
        loadStructureStaff(client).catch((e) => (isMissingRelationError(e) ? [] : Promise.reject(e))),
        // P&L client margins by intermediary; without it every client is "direct".
        loadProjectIntermediaries(client).catch(() => ({})),
      ]);
      if (cancelled) return;
      setBase({
        employees: ws.employees,
        salaries: ws.salaries,
        assignments: ws.assignments,
        projects: ws.projects,
        extensions,
        invoices,
        people: ws.people.map((p) => ({ id: p.id, full_name: p.full_name })),
        clients: ws.clients,
        structureStaff,
        projectIntermediary,
        // The snapshot only returns salaries to HR operators.
        salariesVisible: ws.salaries.length > 0 || ws.employees.length === 0,
      });
    })().catch((e) => !cancelled && setError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, []);

  // Per-year: CRA days and the saved plan.
  useEffect(() => {
    let cancelled = false;
    setCra(null);
    setSaved(null);
    setDraft(null);
    setDirty(false);
    (async () => {
      const client = untyped();
      const [craRows, plan, invoicesOfYear] = await Promise.all([
        loadCra(client, year).catch(() => []),
        loadSavedPlan(client, year).catch((e) => {
          if (isMissingRelationError(e)) {
            setTableMissing(true);
            return null;
          }
          throw e;
        }),
        // No freelancer invoices table (or no access): the CRA × rate estimate stands.
        loadFreelancerInvoices(client, year).catch(() => []),
      ]);
      if (cancelled) return;
      setFreelancerInvoices(invoicesOfYear);
      setCra(craRows);
      setSaved(plan);
    })().catch((e) => !cancelled && setError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, [year]);

  // Per-year: the years before it (from today's), reloaded after a Qonto sync without touching the draft.
  useEffect(() => {
    let cancelled = false;
    const client = untyped();
    const years = Array.from({ length: Math.max(0, year - today.getFullYear()) }, (_, i) => today.getFullYear() + i);
    Promise.all(years.map((y) => loadYear(client, bankApi, y)))
      .then((list) => !cancelled && setPrev({ year, years: list }))
      .catch((e) => !cancelled && setError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, [year, today, bankApi, bankVersion]);

  const openFrom = firstOpenMonth(year, today);
  // Real fixed charges only once the first full sync is done.
  // Only for the year whose rows are loaded: no rows must never read as 0 € real.
  const coverageStart = rowsYear === year && bankStatus?.state.backfillDone ? bankStatus.state.coverageStart : null;
  const bank = useMemo(
    () => aggregateFixedCharges(bankRows, year, openFrom, coverageStart),
    [bankRows, year, openFrom, coverageStart],
  );
  const vat = useMemo(
    () => aggregateVat(base?.invoices ?? [], bankRows, year, openFrom, coverageStart),
    [base, bankRows, year, openFrom, coverageStart],
  );
  const unclassifiedTotal = bank.unclassifiedCount.reduce((a, b) => a + b, 0);
  // Salaries are gross: employer charges come from the "Cotisations sociales" hypotheses.
  const multiplier = 1;
  const agg = useMemo(
    () => (base && cra ? aggregateActuals({ ...base, cjmMultiplier: 1, internMultiplier: 1, cra, freelancerInvoices, revenueBasis: basis.id }, year, openFrom, today) : null),
    [base, cra, freelancerInvoices, year, openFrom, today, basis.id],
  );

  /**
   * Where the selected year starts. A year after today's starts from the
   * previous year's December: its saved plan (real months, then the saved
   * hypotheses, sales and departures, else the data defaults) is recomputed
   * year after year from today's, whose January cash stays a hypothesis.
   * Today's year starting in January takes last December's measured headcount.
   */
  const start: YearStart | null = useMemo(() => {
    if (!base || !prevYears) return null;
    const src = (c: CraRow[]): PlanSources => ({ ...base, cjmMultiplier: 1, internMultiplier: 1, cra: c, revenueBasis: basis.id });
    const y0 = today.getFullYear();
    let cons = year <= y0 && firstOpenMonth(year, today) > 0
      ? 0
      : aggregateActuals(src([]), Math.min(year, y0) - 1, 12, today).months[11]?.cons ?? 0;
    let treso: number | null = null;
    const cov = bankStatus?.state.backfillDone ? bankStatus.state.coverageStart : null;
    for (const p of prevYears) {
      const { plan: r } = projectYear(base, basis.id, today, cov, p, cons, treso);
      cons = r.totals.consFin;
      treso = r.totals.treso;
    }
    return { cons, treso };
  }, [base, prevYears, year, today, basis.id, bankStatus]);

  /** Draft as it would be with no edits: saved values, else data seeds, else mockup defaults. */
  const initialDraft = useCallback((): Draft | null => {
    if (!agg || !cra) return null;
    const hyp = {} as Record<HypothesisKey, string>;
    const savedHyp = migrateHypotheses(saved?.hypotheses);
    for (const k of HYPOTHESIS_KEYS)
      hyp[k] = str(savedHyp[k] ?? agg.seeds[k] ?? DEFAULT_HYPOTHESES[k]);
    const pick = (stored: (number | null)[] | undefined, seed: (m: number) => number) =>
      Array.from({ length: 12 }, (_, m) => str(stored?.[m] ?? seed(m)));
    return {
      hyp,
      ventes: pick(saved?.monthly?.ventes, () => agg.avgVentes),
      departs: pick(saved?.monthly?.departs, (m) => agg.plannedDeparts[m]),
    };
  }, [agg, cra, saved]);

  useEffect(() => {
    if (!draft) {
      const d = initialDraft();
      if (d) setDraft(d);
    }
  }, [draft, initialDraft]);

  const H: Hypotheses | null = useMemo(() => {
    if (!draft) return null;
    const h = { ...DEFAULT_HYPOTHESES };
    for (const k of HYPOTHESIS_KEYS) h[k] = num(draft.hyp[k]);
    if (start?.treso != null) h.tresoDebut = start.treso;
    return h;
  }, [draft, start]);

  const plan = useMemo(() => {
    if (!agg || !draft || !H || !start) return null;
    return computePlan(
      H,
      monthInputs(agg, H, (m) => num(draft.ventes[m]), (m) => num(draft.departs[m]), bank.fixed, vat.vat),
      start.cons,
      year,
    );
  }, [agg, draft, H, bank, vat, start, year]);

  /** P&L view: the same plan read as a margin cascade, and production margin by client on closed months. */
  const pl = useMemo(
    () => (plan && H && agg ? computePl(plan, H, agg.salaryLines.map((l) => (l ? personMonths(l, H) : null))) : null),
    [plan, H, agg],
  );
  const margins = useMemo(() => {
    if (!pl || !agg) return null;
    const closed = Array.from({ length: Math.min(openFrom, 12) }, (_, m) => m);
    return clientMargins({
      invoices: closed.map((m) => agg.invoiceLines[m]),
      freelances: closed.map((m) => agg.freelanceLines[m]),
      work: closed.map((m) => agg.clientWork[m]),
      cjm: closed.map((m) => pl.cjm[m]),
    });
  }, [pl, agg, openFrom]);

  const edit = (fn: (d: Draft) => Draft) => {
    setDraft((d) => (d ? fn(d) : d));
    setDirty(true);
  };
  const setHyp = (k: HypothesisKey, v: string) => edit((d) => ({ ...d, hyp: { ...d.hyp, [k]: v } }));
  const setMonth = (which: "ventes" | "departs", m: number, v: string) =>
    edit((d) => ({ ...d, [which]: d[which].map((x, i) => (i === m ? v : x)) }));

  async function saveStructure(employeeId: string, entry: StructureEntry | null) {
    setError("");
    try {
      await setStructure(untyped(), employeeId, entry, actorEmail);
      setBase((b) => {
        if (!b) return b;
        const rest = b.structureStaff.filter((s) => s.employee_id !== employeeId);
        return { ...b, structureStaff: entry ? [...rest, { ...entry, employee_id: employeeId }] : rest };
      });
    } catch (e) {
      setError(isMissingRelationError(e) ? t("The business_plan_structure table does not exist yet. Apply the migration.") : errorMessage(e));
    }
  }

  /** Year waiting for confirmation while there are unsaved edits. */
  const [pendingYear, setPendingYear] = useState<number | null>(null);
  function changeYear(next: number) {
    if (dirty) {
      setPendingYear(next);
      return;
    }
    setYear(next);
  }

  async function save() {
    if (!draft) return;
    setBusy(true);
    setError("");
    try {
      const hypotheses = {} as Record<HypothesisKey, number>;
      for (const k of HYPOTHESIS_KEYS) hypotheses[k] = num(draft.hyp[k]);
      // Closed months are measured, so only open months keep manual entries.
      const open = (a: string[]) => a.map((v, m) => (m >= openFrom ? num(v) : null));
      const payload = { year, hypotheses, monthly: { ventes: open(draft.ventes), departs: open(draft.departs) }, updated_by: actorEmail };
      const updated_at = await saveSavedPlan(untyped(), payload);
      setSaved({ ...payload, updated_at });
      setDirty(false);
      setMessage(t("Business plan {year} saved.", { year }));
    } catch (e) {
      setError(isMissingRelationError(e) ? t("The business_plans table does not exist yet. Apply the migration.") : errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const [exporting, setExporting] = useState(false);
  /** Downloads the plan on screen (unsaved edits included), alone or followed by the next years' saved plans. */
  async function exportExcel(count: number) {
    if (!plan || !H || !base) return;
    setExporting(true);
    setError("");
    try {
      const years: ExportYear[] = [{ year, plan, h: H, pl: pl ?? undefined, margins }];
      const cov = bankStatus?.state.backfillDone ? bankStatus.state.coverageStart : null;
      const next = await Promise.all(Array.from({ length: count - 1 }, (_, i) => loadYear(untyped(), bankApi, year + 1 + i)));
      for (const p of next) {
        const prevEnd = years[years.length - 1].plan.totals;
        const later = projectYear(base, basis.id, today, cov, p, prevEnd.consFin, prevEnd.treso);
        // Later years: forecast months only, split on the average consultant.
        years.push({ year: p.year, ...later, pl: computePl(later.plan, later.h, Array(12).fill(null)) });
      }
      const bytes = businessPlanXlsx(years, GROUPS);
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `business-plan-${year}${count > 1 ? `-${year + count - 1}` : ""}${dirty ? "-non-enregistre" : ""}.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setExporting(false);
    }
  }

  function resetToData() {
    const fresh = agg && {
      hyp: Object.fromEntries(HYPOTHESIS_KEYS.map((k) => [k, str(agg.seeds[k] ?? DEFAULT_HYPOTHESES[k])])) as Record<HypothesisKey, string>,
      ventes: Array.from({ length: 12 }, () => str(agg.avgVentes)),
      departs: agg.plannedDeparts.map(str),
    };
    if (fresh) {
      setDraft(fresh);
      setDirty(true);
    }
  }

  const loading = !plan || !draft || !agg || !base || !start;
  /** Hypotheses that differ from a measured value. */
  const overrides =
    agg && draft
      ? HYPOTHESIS_KEYS.filter((k) => agg.seeds[k] !== undefined && num(draft.hyp[k]) !== agg.seeds[k]).length
      : 0;
  const rows = plan ? planRows(plan) : [];
  const actualCount = Math.min(openFrom, 12);
  const status =
    actualCount === 0 ? t("Forecast") : actualCount === 12 ? t("Actual") : t("Actual → {month} · forecast after", { month: MONTH_NAMES[actualCount - 1].toLowerCase() });
  const maxCa = plan ? Math.max(1, ...plan.series.ca) : 1;
  /** Salaried employments that can be listed as structure staff. */
  const staffChoices = useMemo(() => {
    if (!base) return [];
    const names = new Map((base.people ?? []).map((p) => [p.id, p.full_name]));
    return base.employees
      .filter((e) => e.contract_type !== "Freelance")
      .map((e) => ({
        id: e.id,
        name: names.get(e.person_id) || e.role || t("Unnamed"),
        hired: e.start_date,
        exit: e.end_date ?? e.planned_exit_date,
        detail: [e.role, e.status === "ended" ? t("left on {date}", { date: e.end_date?.split("-").reverse().join("/") }) : e.status].filter(Boolean).join(" · "),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [base]);

  const qontoText = syncing
    ? t("Syncing…")
    : bankNote
      ? bankNote
      : bankStatus?.state.lastRunAt
        ? [
            bankStatus.state.lastError ? t("Last Qonto sync failed") : t("Synced {ago}", { ago: ago(bankStatus.state.lastRunAt, Date.now()) }),
            bankStatus.reviewCount > 0 ? t("{count} to review", { count: bankStatus.reviewCount }) : "",
            unclassifiedTotal > 0 ? tn(unclassifiedTotal, "{count} unclassified||one", "{count} unclassified||other") : "",
          ].filter(Boolean).join(" · ")
        : bankStatus
          ? t("Never synced")
          : "";
  const qontoWarn = !syncing && (!!bankNote || !!bankStatus?.state.lastError);

  return (
    <div className="@container flex min-w-0 flex-col gap-8 pb-16">
      {(error || message || tableMissing) && (
        <div className="flex flex-col gap-2">
          <PageAlerts error={error} message={message} />
          {tableMissing && (
            <Alert variant="destructive" role="status">
              <AlertDescription>{t("The business_plans table does not exist yet: the hypotheses cannot be saved.")}</AlertDescription>
            </Alert>
          )}
        </div>
      )}

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <ButtonGroup aria-label={t("Year")}>
              <Button variant="outline" size="icon" onClick={() => changeYear(year - 1)} aria-label={t("Previous year")}><ChevronLeft /></Button>
              <ButtonGroupText className="num w-20 justify-center bg-transparent text-base text-foreground">{year}</ButtonGroupText>
              <Button variant="outline" size="icon" onClick={() => changeYear(year + 1)} aria-label={t("Next year")}><ChevronRight /></Button>
            </ButtonGroup>
            <span className="text-sm text-muted-foreground">{t("{status} · amounts in € excl. VAT", { status })}</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className={cn("text-sm", dirty ? "text-warning" : "text-muted-foreground")}>
              {dirty
                ? t("Unsaved changes")
                : saved?.updated_at
                  ? t("Saved on {date}", { date: formatDate(saved.updated_at, { day: "2-digit", month: "2-digit", year: "numeric" }) })
                  : t("Values from the data")}
            </span>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="outline" disabled={loading || exporting} />}>
                <Download data-icon="inline-start" /> {exporting ? t("Exporting…") : t("Export to Excel")}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem onClick={() => exportExcel(1)}>{t("Year {year}", { year })}</DropdownMenuItem>
                <DropdownMenuItem onClick={() => exportExcel(EXPORT_YEARS)}>
                  {t("{count} years ({from}–{to})", { count: EXPORT_YEARS, from: year, to: year + EXPORT_YEARS - 1 })}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button variant="outline" onClick={resetToData} disabled={loading}>
              <RotateCcw data-icon="inline-start" /> {t("Reset")}
            </Button>
            <Button data-save-shortcut onClick={save} disabled={loading || busy || !dirty || tableMissing}>
              {busy ? t("Saving…") : t("Save")}
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <div className="flex items-center gap-2">
            <label htmlFor="bp-basis" className="text-sm text-muted-foreground">{t("Revenue by")}</label>
            <NativeSelect
              id="bp-basis"
              size="sm"
              value={basis.id}
              onChange={(e) => setBasis(e.target.value as RevenueBasis)}
              title={t("Month in which an invoice counts towards the revenue of actual months")}
            >
              {BASES.map((b) => (
                <NativeSelectOption key={b.id} value={b.id}>{b.label}</NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
        </div>
      </div>

      {loading ? (
        <p role="status" className="m-0 text-sm text-muted-foreground">{t("Loading data…")}</p>
      ) : (
        <>
          {!base.salariesVisible && (
            <Alert variant="warning" role="status">
              <AlertDescription>{t("Salaries are not visible with your role: actual salary costs are zero.")}</AlertDescription>
            </Alert>
          )}

          <TooltipProvider delay={150}>
            <Card role="region" aria-label={t("Key indicators")}>
              <CardContent className="flex flex-col gap-6">
                <StatGroup>
                  <Kpi
                    label={t("Revenue")}
                    value={kEur(plan.totals.ca)}
                    hint={t("{amount} / month on average", { amount: kEur(plan.totals.ca / 12) })}
                    formula={[
                      t("Sum of the 12 months."),
                      t("Actual: finalised or paid invoices, {basis}.", { basis: basis.text }),
                      t("Forecast: consultants × working days × TJM (salaried × the month’s TACI)."),
                    ]}
                  />
                  <Kpi
                    label={t("Gross margin")}
                    value={kEur(plan.totals.mb)}
                    hint={t("{rate} of revenue", { rate: pct(plan.totals.mbPct) })}
                    formula={[
                      t("= Revenue − production costs − variable costs"),
                      `= ${kEur(plan.totals.ca)} − ${kEur(sumOf(plan.series.prod))} − ${kEur(sumOf(plan.series.varr))}`,
                      t("What the missions earn once the people delivering them are paid."),
                    ]}
                  />
                  <Kpi
                    label={t("EBITDA")}
                    value={kEur(plan.totals.eb)}
                    hint={t("{rate} of revenue", { rate: pct(plan.totals.ebPct) })}
                    formula={[
                      t("= Gross margin − fixed costs"),
                      `= ${kEur(plan.totals.mb)} − ${kEur(sumOf(plan.series.fix))}`,
                      t("Earnings before depreciation, interest and corporate tax."),
                    ]}
                  />
                  <Kpi
                    label={t("EBIT")}
                    value={kEur(plan.totals.ex)}
                    hint={t("{rate} of revenue", { rate: pct(plan.totals.exPct) })}
                    formula={[
                      t("= EBITDA − depreciation, amortisation and provisions"),
                      `= ${kEur(plan.totals.eb)} − ${kEur(sumOf(plan.series.da))}`,
                      t("Result of ordinary operations, before interest and corporate tax."),
                    ]}
                  />
                </StatGroup>
                <div className="border-t border-border" />
                <StatGroup>
                  <Kpi
                    label={t("Estimated net income")}
                    value={kEur(plan.totals.rn)}
                    hint={t("operating result {result} − corporate tax {tax}", { result: kEur(plan.totals.ex), tax: kEur(plan.totals.is) })}
                    accent
                    formula={[
                      t("= Operating result − corporate tax"),
                      t("Operating result = EBITDA − depreciation = {ebitda} − {depreciation} = {result}", { ebitda: kEur(plan.totals.eb), depreciation: kEur(sumOf(plan.series.da)), result: kEur(plan.totals.ex) }),
                      t("Corporate tax = {rate} % of the operating result if positive = {tax}", { rate: fmt(H!.tauxIS), tax: kEur(plan.totals.is) }),
                    ]}
                  />
                  <Kpi
                    label="TACI"
                    value={pct(plan.totals.taci)}
                    hint={[t("TACE {tace} · bench {bench}", { tace: pct(plan.totals.tace), bench: pct(plan.totals.itc) }), craIncompleteNote(plan)].filter(Boolean).join(" · ")}
                    formula={[
                      t("TACI = billed days / salaried staff working days (leave included)."),
                      t("TACE = billed days / (working days − leave). Bench = days neither billed nor on leave (including “Internal”) / working days."),
                      t("Actual: CRA. Forecast: target TACI, adjusted each month for leave."),
                    ]}
                  />
                  <Kpi
                    label={t("Average CJM")}
                    value={t("{amount} €", { amount: fmt(plan.totals.cjm) })}
                    hint={[t("margin {amount} € / billed day", { amount: fmt(plan.totals.mj) }), craIncompleteNote(plan)].filter(Boolean).join(" · ")}
                    formula={[
                      t("CJM = (gross salaries + social charges of salaried consultants) / contract days ({days} d / 12 per month, pro rata of presence).", { days: fmt(H!.joursForfait) }),
                      t("Margin per billed day = (revenue − production costs) / billed days · realised TJM {amount} €.", { amount: fmt(plan.totals.tjmR) }),
                    ]}
                  />
                  <Kpi
                    label={t("Consultants at year end")}
                    value={fmt(plan.totals.consFin)}
                    hint={t("{sales} sales · {departures} departures", { sales: fmt(plan.totals.ventes), departures: fmt(plan.totals.departs) })}
                    formula={[
                      t("Staffed consultants in December."),
                      t("Actual: people with a mission during the month. Forecast: previous month + sales − departures."),
                    ]}
                  />
                  <Kpi
                    label={t("Year-end cash")}
                    value={kEur(plan.totals.treso)}
                    hint={t("low point: {amount}", { amount: kEur(plan.totals.tresoMin) })}
                    formula={[
                      t("= cash on 1 January + collections − production costs − variable costs − fixed costs"),
                      `= ${kEur(H!.tresoDebut)} + ${kEur(sumOf(plan.series.enc))} − ${kEur(sumOf(plan.series.prod) - sumOf(plan.series.cpc))} − ${kEur(sumOf(plan.series.varr))} − ${kEur(sumOf(plan.series.fix) - sumOf(plan.series.cps))}`,
                      t("Depreciation and the paid-leave provision do not leave the bank account."),
                    ]}
                  />
                </StatGroup>
              </CardContent>
            </Card>
          </TooltipProvider>

          <Tabs value={view} onValueChange={(v) => setView(v === "hyp" || v === "pl" ? v : "plan")} className="gap-8">
            <div className="border-b border-border">
              <TabsList variant="line" aria-label={t("Business plan views")} className="h-10 gap-5">
                <TabsTrigger value="plan">{t("Plan||tab")}</TabsTrigger>
                <TabsTrigger value="pl">P&amp;L</TabsTrigger>
                <TabsTrigger value="hyp" className="gap-1.5">
                  {t("Hypotheses")}
                  {overrides > 0 && (
                    <span className="num text-xs font-normal text-muted-foreground" title={t("Hypotheses that differ from the measured value")}>
                      {tn(overrides, "{count} deviation from actual", "{count} deviations from actual")}
                    </span>
                  )}
                </TabsTrigger>
              </TabsList>
            </div>

            <TabsContent value="hyp">
              <section aria-labelledby="bp-hyp" className="flex flex-col gap-5">
                <SectionTitle id="bp-hyp" title={t("Hypotheses")}>
                  {t("Pre-filled from actual data when it exists (“actual”), otherwise indicative values. They drive the forecast months.")}
                </SectionTitle>
                <div className="grid gap-4 @3xl:grid-cols-2">
                  {GROUPS.map((g, gi) => (
                    <Card key={g.title} size="sm" role="group" aria-labelledby={`bp-group-${gi}`}>
                      <CardHeader className="border-b border-border">
                        <CardTitle id={`bp-group-${gi}`}>{g.title}</CardTitle>
                      </CardHeader>
                      <CardContent className="flex flex-col divide-y divide-border">
                        {gi === 0 && (
                          <div className="grid grid-cols-[minmax(0,1fr)_8.5rem] items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                            <div className="flex min-w-0 flex-col items-start gap-1">
                              <label htmlFor="bp-consStart" className="text-sm leading-snug">
                                {t("Consultants on 1 January")} <span className="text-muted-foreground">({t("no.")})</span>
                              </label>
                              <Badge variant={openFrom > 0 ? "secondary" : "outline"}>
                                {openFrom > 0 ? t("replaced by actual") : year - 1 < today.getFullYear() ? t("end of {year}", { year: year - 1 }) : t("end of {year}, projected", { year: year - 1 })}
                              </Badge>
                            </div>
                            <Input
                              className="num h-9 text-right"
                              id="bp-consStart"
                              type="number"
                              value={openFrom > 0 ? str(plan.series.cons[0] ?? 0) : str(start.cons)}
                              disabled
                              readOnly
                              title={t("Consultants in December {year}: actual, or projected by the {year} plan (sales − departures)", { year: year - 1 })}
                            />
                          </div>
                        )}
                        {g.fields.map((f) => {
                          const seed = agg.seeds[f.key];
                          /** Carried over from the previous year's plan, not entered. */
                          const carried = f.key === "tresoDebut" && start.treso != null;
                          return (
                            <div key={f.key} className="grid grid-cols-[minmax(0,1fr)_8.5rem] items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                              <div className="flex min-w-0 flex-col items-start gap-1">
                                <label htmlFor={`bp-${f.key}`} className="text-sm leading-snug">
                                  {f.label} <span className="text-muted-foreground">({f.unit})</span>
                                </label>
                                {f.key === "taci" && (
                                  <span className="num text-xs text-muted-foreground">
                                    {t("Equivalent TACE {tace} · max TACI {taci}", { tace: pct(plan.calendar.tace[0] ?? 0), taci: pct(plan.calendar.taciMax) })}
                                  </span>
                                )}
                                {carried ? (
                                  <Badge variant="outline">{t("end of {year}, projected", { year: year - 1 })}</Badge>
                                ) : seed !== undefined && num(draft.hyp[f.key]) !== seed ? (
                                  <Button variant="outline" size="xs" className="num" onClick={() => setHyp(f.key, str(seed))} title={t("Back to the measured value")}>
                                    {t("actual: {value}", { value: fmt(seed) })}
                                  </Button>
                                ) : seed !== undefined ? (
                                  <Badge variant="outline">{t("actual||badge")}</Badge>
                                ) : null}
                              </div>
                              <Input
                                className="num h-9 text-right"
                                id={`bp-${f.key}`}
                                type="number"
                                inputMode="decimal"
                                step={f.step ?? 1}
                                value={carried ? str(Math.round(start.treso!)) : draft.hyp[f.key]}
                                disabled={carried}
                                readOnly={carried}
                                title={carried ? t("Cash at end of December {year}, projected by the {year} plan", { year: year - 1 }) : undefined}
                                onChange={(e) => setHyp(f.key, e.target.value)}
                              />
                            </div>
                          );
                        })}
                      </CardContent>
                    </Card>
                  ))}
                </div>
              </section>
            </TabsContent>

            <TabsContent value="plan" className="flex min-w-0 flex-col gap-12">
              <section aria-labelledby="bp-pl" className="flex min-w-0 flex-col gap-4">
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <SectionTitle id="bp-pl" title={t("Monthly income statement")} />
                  <div className="ml-auto flex flex-col items-end gap-1.5">
                    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
                      <span
                        role="status"
                        className={cn("inline-flex items-center gap-2 text-sm", qontoWarn ? "text-warning" : "text-muted-foreground")}
                        title={!syncing && !bankNote && bankStatus?.state.lastError ? bankStatus.state.lastError : undefined}
                      >
                        {qontoText}
                        {bankStatus && !bankStatus.state.backfillDone && !bankNote && <Badge variant="secondary">{t("Backfill in progress")}</Badge>}
                      </span>
                      <Button variant="outline" size="sm" onClick={() => void syncQonto()} disabled={syncing}>
                        <RefreshCw data-icon="inline-start" className={syncing ? "animate-spin motion-reduce:animate-none" : undefined} /> {t("Refresh Qonto")}
                      </Button>
                    </div>
                    <span className="text-xs text-muted-foreground">{t("Scroll horizontally →")}</span>
                  </div>
                </div>
                <Card className="py-0" data-pl-table="">
                  <Table aria-labelledby="bp-pl" className="min-w-[1356px] table-fixed">
                    <colgroup>
                      <col className="w-[240px]" />
                      {MONTH_NAMES.map((name) => <col key={name} className="w-[84px]" />)}
                      <col className="w-[112px]" />
                    </colgroup>
                    <TableHeader>
                      <TableRow className="bg-card hover:bg-card">
                        <th scope="col" className={cn(LAB, "num h-auto bg-card py-2.5 text-sm font-medium")}>{year}</th>
                        {MONTH_NAMES.map((name, m) => (
                          <TableHead key={name} numeric className={cn("h-auto px-2 py-2 align-bottom first:pl-2 last:pr-3", plan.actual[m] && ACTUAL)}>
                            <span className="flex flex-col items-end gap-1">
                              <span>{name}</span>
                              {plan.actual[m] ? <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">{t("Actual")}</Badge> : <span className="text-faint">{t("Q{n}", { n: Math.floor(m / 3) + 1 })}</span>}
                            </span>
                          </TableHead>
                        ))}
                        <TableHead numeric className="h-auto border-l border-border px-3 py-2 align-bottom">{t("Total")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      <SectionRow label={t("Activity")} />
                      <TableRow className={ROW.line}>
                        <th scope="row" className={cn(LAB, LAB_BG.line)} title={t("Monday–Friday, excluding public holidays")}>{t("Working days")}</th>
                        {MONTH_NAMES.map((name, m) => (
                          <TableCell key={name} numeric className={cn(CELL, plan.actual[m] && ACTUAL)}>{fmt(plan.calendar.jo[m])}</TableCell>
                        ))}
                        <TableCell numeric className={TOT}>{fmt(sumOf(plan.calendar.jo))}</TableCell>
                      </TableRow>
                      {(["ventes", "departs"] as const).map((which) => (
                        <TableRow key={which} className={ROW.line}>
                          <th scope="row" className={cn(LAB, LAB_BG.line, "p-0 font-medium")}>
                            <button
                              type="button"
                              className={cn(DRILL, "px-3 text-left underline decoration-muted-foreground decoration-dotted underline-offset-[3px]")}
                              onClick={() => setDetail({ kind: which, month: Math.max(0, Math.min(11, actualCount > 0 ? actualCount - 1 : 0)) })}
                              title={which === "ventes" ? t("View the missions starting") : t("View the departures")}
                            >
                              {which === "ventes" ? t("No. of sales") : t("No. of departures")} <span className="text-muted-foreground no-underline" aria-hidden="true">›</span>
                            </button>
                          </th>
                          {MONTH_NAMES.map((name, m) =>
                            plan.actual[m] ? (
                              <TableCell key={name} numeric className={cn("h-auto p-0 first:pl-0 last:pr-0", ACTUAL)}>
                                <button
                                  type="button"
                                  className={cn(DRILL, "num px-2 text-right")}
                                  onClick={() => setDetail({ kind: which, month: m })}
                                  aria-label={t("{row}, {month} details", { row: which === "ventes" ? t("No. of sales") : t("No. of departures"), month: name })}
                                >
                                  {fmt(plan.series[which][m])}
                                </button>
                              </TableCell>
                            ) : (
                              <TableCell key={name} className="h-auto px-1.5 py-1.5">
                                <Input
                                  className="num h-8 px-2 text-right text-[13px] md:text-[13px]"
                                  type="number"
                                  min={0}
                                  step={1}
                                  aria-label={which === "ventes" ? t("Sales {month}", { month: name }) : t("Departures {month}", { month: name })}
                                  value={draft[which][m]}
                                  onChange={(e) => setMonth(which, m, e.target.value)}
                                />
                              </TableCell>
                            ),
                          )}
                          <TableCell numeric className={TOT}>{fmt(which === "ventes" ? plan.totals.ventes : plan.totals.departs)}</TableCell>
                        </TableRow>
                      ))}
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
                                  onClick={() => setDetail({ kind: r.key!, month: Math.max(0, Math.min(11, actualCount > 0 ? actualCount - 1 : 0)) })}
                                  title={
                                    r.key === "ca" || r.key === "enc" ? t("View invoice details")
                                      : r.key === "tva" ? t("View VAT details")
                                      : r.key === "cotc" || r.key === "cots" ? t("View social charge details")
                                      : r.key === "cu" || r.key === "cmu" || r.key === "ctr" || r.key === "cme" ? t("View Qonto payments")
                                      : isFixedKey(r.key) ? t("View transaction details")
                                        : t("View details by person")
                                  }
                                >
                                  {r.label} <span className="text-muted-foreground no-underline" aria-hidden="true">›</span>
                                </button>
                              </th>
                            ) : (
                              <th scope="row" className={cn(LAB, LAB_BG[r.kind])}>{r.label}</th>
                            )}
                            {r.values.map((v, m) => {
                              const toReview = r.key && isFixedKey(r.key)
                                ? (bank.lines[m] ?? []).filter((tx) => tx.needs_review && tx.line === r.key).length
                                : 0;
                              const pending = r.key && isFixedKey(r.key) ? bank.unclassifiedCount[m] : 0;
                              const hint = [
                                toReview ? tn(toReview, "{count} transaction to review", "{count} transactions to review") : "",
                                pending ? tn(pending, "{count} unclassified transaction", "{count} unclassified transactions") : "",
                              ].filter(Boolean).join(" · ");
                              return r.key ? (
                                <TableCell key={m} numeric className={cn("h-auto p-0 first:pl-0 last:pr-0", plan.actual[m] && ACTUAL)}>
                                  <button
                                    type="button"
                                    className={cn(DRILL, "num px-2 text-right")}
                                    onClick={() => setDetail({ kind: r.key!, month: m })}
                                    aria-label={t("{row}, {month} details", { row: r.label, month: MONTH_NAMES[m] }) + (hint ? ` · ${hint}` : "")}
                                    title={hint || undefined}
                                  >
                                    {toReview > 0 && <span className="mr-1.5 inline-block size-1.5 rounded-full bg-destructive align-middle" aria-hidden="true" />}
                                    {pending > 0 && <span className="mr-1.5 inline-block size-1.5 rounded-full align-middle shadow-[inset_0_0_0_1.5px_var(--muted-foreground)]" aria-hidden="true" />}
                                    {fmt(v)}
                                  </button>
                                </TableCell>
                              ) : (
                                <TableCell
                                  key={m}
                                  numeric
                                  className={cn(CELL, plan.actual[m] && ACTUAL)}
                                  title={r.indicator && plan.craIncomplete[m] ? t("Incomplete CRA: partial indicator") : undefined}
                                >
                                  {r.indicator && plan.craIncomplete[m] && <span className="mr-1 text-muted-foreground" aria-label={t("Incomplete CRA")}>*</span>}
                                  {r.kind === "pct" ? pct(v) : fmt(v)}
                                </TableCell>
                              );
                            })}
                            <TableCell numeric className={TOT} title={r.indicator && craIncompleteNote(plan) ? t("{note}: partial total", { note: craIncompleteNote(plan) }) : undefined}>
                              {r.indicator && craIncompleteNote(plan) && <span className="mr-1 text-muted-foreground" aria-label={t("Incomplete CRA")}>*</span>}
                              {r.total === null ? "" : r.kind === "pct" ? pct(r.total) : fmt(r.total)}
                            </TableCell>
                          </TableRow>
                        ),
                      )}
                    </TableBody>
                  </Table>
                </Card>
              </section>

              <section aria-labelledby="bp-chart" className="flex min-w-0 flex-col gap-4">
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <SectionTitle id="bp-chart" title={t("Revenue and EBITDA by month")} />
                  <div className="flex flex-wrap gap-5 text-sm text-muted-foreground">
                    <span className="inline-flex items-center gap-2"><i className="inline-block size-3 rounded-[3px] bg-(--chart-1)" aria-hidden="true" />{t("Revenue")}</span>
                    <span className="inline-flex items-center gap-2"><i className="inline-block size-3 rounded-[3px] bg-(--chart-2)" aria-hidden="true" />{t("EBITDA")}</span>
                    {actualCount > 0 && actualCount < 12 && (
                      <span className="inline-flex items-center gap-2"><i className={cn("inline-block size-3 rounded-[3px] border border-(--chart-1)", STRIPES_SM)} aria-hidden="true" />{t("Forecast")}</span>
                    )}
                  </div>
                </div>
                <Card>
                  <CardContent className="overflow-x-auto">
                    <div role="img" aria-label={t("Monthly bar chart of revenue and EBITDA")} className="grid min-w-[640px] grid-cols-12 items-end gap-3">
                      {MONTH_NAMES.map((name, m) => {
                        const forecast = actualCount > 0 && !plan.actual[m];
                        return (
                          <div key={name} className="flex flex-col items-center gap-2">
                            <div className="num text-[11px] whitespace-nowrap text-muted-foreground">{kEur(plan.series.ca[m])}</div>
                            <div className="flex h-[220px] w-full items-end justify-center gap-1 border-b border-(--chart-3)">
                              <div
                                className={cn("w-2/5 max-w-7 rounded-t-[4px]", forecast ? cn(STRIPES, "shadow-[inset_0_0_0_1px_var(--chart-1)]") : "bg-(--chart-1)")}
                                style={{ height: Math.round((plan.series.ca[m] / maxCa) * 200) }}
                              />
                              <div
                                className={cn("w-2/5 max-w-7 rounded-t-[4px] bg-(--chart-2)", forecast && "opacity-55")}
                                style={{ height: Math.round((Math.max(0, plan.series.eb[m]) / maxCa) * 200) }}
                              />
                            </div>
                            <div className="text-xs text-muted-foreground">{name}</div>
                          </div>
                        );
                      })}
                    </div>
                  </CardContent>
                </Card>
              </section>


              <footer className="border-t border-border pt-5 text-xs leading-relaxed text-muted-foreground">
                {t("Actual months: revenue = finalised or paid invoices {basis} · collections = paid invoices by payment date · consultants = people with a confirmed, active or completed mission during the month · sales = missions starting in the month · freelancers = CRA days × daily rate · salaries = gross monthly salary (interns: stipend) · social charges = URSSAF and pension as a % of gross + health insurance, meal vouchers and occupational health per employee, pro rata of the month (hypotheses calibrated on the accounting closing; interns excluded) · inter-contract = salaried staff without a mission during the month · departures = employee exits. Overhead salaries: people listed as overhead staff, over their period (by default from hiring to exit; forecast: last known salary), excluding working days on a mission, counted in consultants’ salaries, pro rata of the allocation. Fixed costs (excluding overhead salaries): classified Qonto transactions excl. VAT, closed months; hypotheses otherwise. Other variable costs: hypotheses. Paid-leave provision (non-cash) = (leave earned in the month − paid-leave days taken) × daily gross salary × (1 + URSSAF and pension rate); days taken: consultants’ CRAs for closed months, the hypotheses’ calendar otherwise and for overhead staff; interns excluded. VAT (cash only): closed months covered by Qonto = VAT on paid invoices − VAT on expenses − DGFIP payments; otherwise 20% of collections − 20% of freelancers and fixed costs excluding salaries, balance remitted the following month. Forecast: a consultant sold is billed from the month of the sale · simplified corporate tax on the positive yearly operating result (EBITDA − depreciation) · collections delayed by the client payment delay, costs are paid in the same month.", { basis: basis.text })}
              </footer>
            </TabsContent>

            <TabsContent value="pl" className="flex min-w-0 flex-col gap-12">
              {pl && (
                <PlView
                  year={year}
                  pl={pl}
                  margins={margins}
                  onDetail={(kind, month) => setDetail({ kind, month })}
                />
              )}
            </TabsContent>
          </Tabs>
          {detail && (
            <DetailPanel
              kind={detail.kind}
              year={year}
              month={detail.month}
              onMonth={(m) => setDetail({ ...detail, month: m })}
              onClose={() => setDetail(null)}
              plan={plan}
              agg={agg}
              hypotheses={H!}
              multiplier={multiplier}
              structure={{ employees: staffChoices, entries: base.structureStaff, onSave: saveStructure }}
              bank={{ lines: bank.lines, unclassified: bank.unclassified, fixed: bank.fixed, onClassify: classifyBank }}
              vat={vat}
              pl={pl}
            />
          )}
        </>
      )}

      <AlertDialog open={pendingYear !== null} onOpenChange={(open) => { if (!open) setPendingYear(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Unsaved changes")}</AlertDialogTitle>
            <AlertDialogDescription>{t("Change year anyway? The changes to the {year} business plan will be lost.", { year })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Stay on {year}", { year })}</AlertDialogCancel>
            <Button
              variant="destructive"
              onClick={() => {
                if (pendingYear !== null) setYear(pendingYear);
                setPendingYear(null);
              }}
            >
              {t("Change year")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

const sumOf = (a: number[]) => a.reduce((acc, v) => acc + v, 0);

const STRIPES = "bg-[repeating-linear-gradient(135deg,var(--chart-1)_0_3px,transparent_3px_6px)]";
const STRIPES_SM = "bg-[repeating-linear-gradient(135deg,var(--chart-1)_0_2px,transparent_2px_4px)]";

/** "971 k€" → figure + unit. */
function Figure({ value }: { value: string }) {
  const m = value.match(/^(.*?\S)\s*(k€|M€|€)$/);
  return m ? <>{m[1]}<StatUnit>{m[2]}</StatUnit></> : <>{value}</>;
}

function Kpi({ label, value, hint, accent, formula }: { label: string; value: string; hint: string; accent?: boolean; formula: string[] }) {
  return (
    <Stat size="sm" pivot={accent} data-kpi="">
      <Tooltip>
        <TooltipTrigger
          render={<div tabIndex={0} />}
          className="flex cursor-help flex-col gap-3 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-card"
        >
          <StatValue className="group-data-[size=sm]/stat:text-[24px] @5xl:group-data-[size=sm]/stat:text-[28px]"><Figure value={value} /></StatValue>
          <StatLabel>{label}</StatLabel>
          <StatSource>{hint}</StatSource>
        </TooltipTrigger>
        <TooltipContent side="bottom" align="start" className="max-w-sm flex-col items-start gap-1 px-3 py-2">
          {formula.map((f, i) => <div key={i}>{f}</div>)}
        </TooltipContent>
      </Tooltip>
    </Stat>
  );
}
