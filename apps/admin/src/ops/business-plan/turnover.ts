/**
 * Turnover KPIs for the admin overview: invoiced so far this year and the
 * business plan's projection for the full year. Uses the same sources and
 * model as Operations › Business plan (period-of-service basis, saved
 * hypotheses for the year), so the projection matches that page's
 * "Chiffre d'affaires" figure.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { db, isMissingRelationError } from "@quicksort/hr-db";
import { loadWorkspace } from "../../hr/data";
import {
  aggregateActuals,
  loadCra,
  loadExtensions,
  loadFreelancerInvoices,
  loadInvoices,
  loadProjectIntermediaries,
  loadSavedPlan,
  loadStructureStaff,
  type InvoiceLine,
  type InvoiceRow,
  type MoveLine,
  type PlanSources,
} from "./actuals";
import { computePlan, DEFAULT_HYPOTHESES, firstOpenMonth, HYPOTHESIS_KEYS, migrateHypotheses } from "./model";

export type Turnover = {
  year: number;
  toDate: number;
  projected: number;
  /** Revenue per month (€ HT): invoiced on closed months, projected on open ones. */
  monthly: number[];
  /** Part of `monthly` from freelancers, and with no consultant on the invoice (the rest: salaried). */
  monthlyFree: number[];
  monthlyNone: number[];
  /** True for closed months (measured), false for projected ones. */
  actual: boolean[];
  /** Per-month drill-down (overview's turnover panel). */
  detail: {
    /** Closed months: the invoices behind the revenue; null on open months. */
    invoices: (InvoiceLine[] | null)[];
    /** Consultants at the end of the month (measured, then forecast). */
    cons: number[];
    /** Billed days (all consultants) and the realised daily rate. */
    billedDays: number[];
    dailyRate: number[];
    /** Forecast drivers: target daily rate (€) and freelancer share (%). */
    tjm: number;
    pctFree: number;
  };
  /** Mission starts ("Nb de ventes") and exits ("Départs") on closed months, and the plan's full-year totals (target). */
  moves: {
    sales: number;
    churn: number;
    salesTarget: number;
    churnTarget: number;
    /** Per month: the plan's count (measured on closed months, forecast on open ones). */
    salesByMonth: number[];
    churnByMonth: number[];
    /** Per month: the mission starts / exits on file behind those counts. */
    salesLines: MoveLine[][];
    churnLines: MoveLine[][];
  };
};

const orEmpty = <T,>(e: unknown, empty: T): T | Promise<T> => (isMissingRelationError(e) ? empty : Promise.reject(e));

/** Finalized + paid invoices (not ignored) whose service month (else issue date) is in `year`, up to today. */
export function invoicedToDate(invoices: InvoiceRow[], year: number, today: Date): number {
  const todayKey = `${year}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  let total = 0;
  for (const inv of invoices) {
    if (inv.ignored || (inv.status !== "finalized" && inv.status !== "paid")) continue;
    const day = (inv.period_month || inv.issue_date || "").slice(0, 10);
    if (!day.startsWith(`${year}-`) || day > todayKey) continue;
    total += Number(inv.total_ht) || 0;
  }
  return total;
}

export async function loadTurnover(today = new Date()): Promise<Turnover> {
  const client = db() as unknown as SupabaseClient;
  const year = today.getFullYear();
  const [ws, invoices, extensions, structureStaff, projectIntermediary, cra, saved, freelancerInvoices] = await Promise.all([
    loadWorkspace(),
    loadInvoices(client).catch((e) => orEmpty(e, [] as InvoiceRow[])),
    loadExtensions(client).catch((e) => orEmpty(e, [])),
    loadStructureStaff(client).catch((e) => orEmpty(e, [])),
    loadProjectIntermediaries(client).catch(() => ({})),
    loadCra(client, year).catch(() => []),
    loadSavedPlan(client, year).catch(() => null),
    loadFreelancerInvoices(client, year).catch(() => []),
  ]);
  const base: Omit<PlanSources, "cra"> = {
    employees: ws.employees,
    salaries: ws.salaries,
    assignments: ws.assignments,
    projects: ws.projects,
    people: ws.people.map((p) => ({ id: p.id, full_name: p.full_name })),
    clients: ws.clients,
    extensions,
    invoices,
    structureStaff,
    projectIntermediary,
    cjmMultiplier: 1,
    internMultiplier: 1,
    revenueBasis: "period",
  };
  const open = firstOpenMonth(year, today);
  const agg = aggregateActuals({ ...base, cra, freelancerInvoices }, year, open, today);
  const h = { ...DEFAULT_HYPOTHESES };
  const savedHyp = migrateHypotheses(saved?.hypotheses);
  for (const k of HYPOTHESIS_KEYS) h[k] = savedHyp[k] ?? agg.seeds[k] ?? DEFAULT_HYPOTHESES[k];
  // Same start as the business plan: in January, last December's measured headcount.
  const cons = open > 0 ? 0 : aggregateActuals({ ...base, cra: [] }, year - 1, 12, today).months[11]?.cons ?? 0;
  // Revenue does not depend on fixed charges, VAT or social charges: left out.
  const plan = computePlan(
    h,
    agg.months.map((actual, m) => ({
      actual,
      ventes: saved?.monthly?.ventes?.[m] ?? agg.avgVentes,
      departs: saved?.monthly?.departs?.[m] ?? agg.plannedDeparts[m],
      structure: agg.structure[m],
    })),
    cons,
    year,
  );
  const closed = (series: number[]) => series.reduce((t, v, m) => (plan.actual[m] ? t + v : t), 0);
  return {
    year,
    toDate: invoicedToDate(invoices, year, today),
    projected: plan.totals.ca,
    monthly: plan.series.ca,
    monthlyFree: plan.series.caFree,
    monthlyNone: plan.series.caNone,
    actual: plan.actual,
    detail: {
      invoices: agg.invoiceLines,
      cons: plan.series.cons,
      billedDays: plan.series.jf,
      dailyRate: plan.series.tjmR,
      tjm: h.tjm,
      pctFree: h.pctFree,
    },
    moves: {
      sales: closed(plan.series.ventes),
      churn: closed(plan.series.departs),
      salesTarget: plan.totals.ventes,
      churnTarget: plan.totals.departs,
      salesByMonth: plan.series.ventes,
      churnByMonth: plan.series.departs,
      salesLines: agg.venteLines,
      churnLines: agg.departLines,
    },
  };
}
