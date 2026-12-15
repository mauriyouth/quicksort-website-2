/**
 * Real-data side of the business plan: aggregates invoices, staffing, CRA,
 * salaries and exits into per-month actuals, and derives "from data"
 * seeds for the hypotheses. `aggregateActuals` is pure (unit-tested);
 * the loaders below only fetch rows.
 *
 * Conventions (documented on the page footer too):
 * - Structure staff are an explicit list (business_plan_structure), each
 *   with a period (empty start = hire date, empty end = exit date). Outside
 *   that period the person is a consultant; inside it, working days on a
 *   mission (weighted by allocation) are consultant days, the rest structure.
 *   Every other non-freelance employee is a consultant, in inter-contract
 *   when unstaffed. "Salaires structure" = salary × CJM multiplier × share of
 *   the month's working days spent in structure, measured or projected.
 * - Staffed = a confirmed / active / completed assignment overlapping the
 *   month. "Ventes" = such assignments starting in the month (there is no
 *   won date on deals, so first staffing stands in for the sale).
 * - Revenue = finalized + paid invoices (not ignored) by period month
 *   (issue date for imported invoices without one). Collections = paid
 *   invoices by paid_at month.
 * - Freelance cost = the freelancer's invoices for the month (HT, period
 *   month, not rejected, credit notes negative) when there are any, for
 *   every freelancer, staffed or not. Otherwise, for a staffed freelancer,
 *   CRA client days × daily rate, falling back to open days × allocation
 *   when no CRA was filed that month.
 * - Salaried cost = monthly salary × CJM multiplier (employer-cost proxy).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { t } from "@quicksort/i18n";
import type { Assignment, Employee, Salary, StaffingProject } from "../../hr/domain.ts";
import { storedPricingLines, openDaysBetween } from "../../sales/pricing-lines.ts";
import { workingDaysBetween } from "./calendar.ts";
import type { ActualMonth, FixedActuals, FixedChargeLine, Hypotheses, SocialCharges, VatActual } from "./model.ts";

export type InvoiceRow = {
  status: string;
  period_month: string | null;
  issue_date: string | null;
  paid_at: string | null;
  total_ht: number | string;
  /** VAT of the invoice, € — for the VAT cash line (collected when paid). */
  total_vat?: number | string | null;
  ignored?: boolean | null;
  /** Optional, for the revenue and collections drill-downs. */
  id?: string;
  number?: string | null;
  project_id?: string | null;
  billed_client_id?: string | null;
  employee_id?: string | null;
  invoice_url?: string | null;
};
/** A CRA entry; rows without `status` (older loaders) count as client days. */
export type CraRow = { employee_id: string; day: string; part?: string | null; status?: string | null; project_id?: string | null };
export type ExtensionRow = {
  project_id: string;
  status: string;
  start_date: string | null;
  end_date: string | null;
  tjm_profiles: unknown;
};

export type PlanSources = {
  employees: Employee[];
  salaries: Salary[];
  assignments: Assignment[];
  projects: StaffingProject[];
  extensions: ExtensionRow[];
  invoices: InvoiceRow[];
  cra: CraRow[];
  cjmMultiplier: number;
  /** Cost ratio applied to interns' gratification (default 1.4). */
  internMultiplier?: number;
  /** Month an invoice's revenue counts in: its period (default) or its issue date. */
  revenueBasis?: RevenueBasis;
  /** Optional, for names in the drill-down panels. */
  people?: { id: string; full_name: string }[];
  clients?: { id: string; name: string }[];
  /** Employments counted as structure staff, not consultants, over a period. */
  structureStaff: StructureEntry[];
  /** Project id → intermediary client id (projects billed through Teamwill, Softeam…). */
  projectIntermediary?: Record<string, string>;
  /** Freelancer invoices (amounts in cents): the real freelance cost when on file. */
  freelancerInvoices?: FreelancerInvoiceRow[];
};

/** A freelancer invoice as the business plan reads it; credit notes carry negative amounts. */
export type FreelancerInvoiceRow = { employee_id: string; period_month: string | null; amount_ht_cents: number | null; review: string; is_credit_note?: boolean };

/** HT in cents, a credit note always negative whatever sign it was stored with. */
const signedHtCents = (inv: FreelancerInvoiceRow) => (inv.is_credit_note ? -Math.abs(Number(inv.amount_ht_cents)) : Number(inv.amount_ht_cents));

/** "period" = month of service (period_month, else issue date); "issue" = issue date (else period). */
export type RevenueBasis = "period" | "issue";

/** A structure listing: null start = hire date, null end = exit date. */
export type StructureEntry = { employee_id: string; start_date?: string | null; end_date?: string | null };

/** One invoice behind a closed month's revenue (drill-down). */
export type InvoiceLine = {
  id: string;
  number: string;
  client: string;
  project: string;
  consultant: string;
  status: string;
  issueDate: string | null;
  paidAt: string | null;
  amount: number;
  /** True when the invoice has no period month and is counted by issue date. */
  byIssueDate: boolean;
  /** Service month (YYYY-MM-01), null when the invoice has none. */
  periodMonth: string | null;
  url: string | null;
  /** Consultant billed (null for invoices not tied to one person). */
  employeeId: string | null;
  /** End client: the project's client, else the billed client (P&L client margins). */
  clientId: string | null;
  /** Name of `clientId`. */
  endClient: string;
  /** Billed client when it is an intermediary (≠ end client), else null. */
  intermediary: string | null;
  /** The consultant billed is a freelancer. */
  freelance: boolean;
};

/** A salaried consultant's days in a closed month, on their consultant share (P&L time split). */
export type PersonTime = {
  /** Working days of the consultant share. */
  work: number;
  /** client_project days (capped at `work`). */
  client: number;
  /** internal days, counted as business development (outside any structure period). */
  internal: number;
  /** Leave days (paid leave, RTT, unpaid leave) × consultant share. */
  leave: number;
};

/** Days a person worked for a client in a closed month. */
export type ClientWork = {
  employeeId: string;
  clientId: string | null;
  client: string;
  days: number;
  freelance: boolean;
  /** Freelancer without CRA: days estimated from the assignment's open days × allocation. */
  estimated: boolean;
  /** Intermediary of the project (billed instead of the end client), null when direct. */
  via: string | null;
};

/** One salaried consultant's line in a closed month (drill-down). */
export type SalaryLine = {
  employeeId: string;
  name: string;
  contractType: string;
  /** Gross monthly salary on file for the month (null = none on file). */
  salary: number | null;
  /** Loaded cost = salary × CJM multiplier. */
  cost: number;
  staffed: boolean;
  /** Planned or recorded exit date, if any. */
  exitDate: string | null;
  /** [counted, total] working days when only part of the month is counted. */
  days?: [number, number];
  /** Listed in structure: working days of the period spent on a mission this month. */
  missionDays?: number;
  /** Closed months, salaried consultants: the month's time split. */
  time?: PersonTime;
  /** Closed months: working days with no CRA entry (counted as bench), when any. */
  craMissing?: number;
};

/** One freelancer's line in a closed month (drill-down). */
export type FreelanceLine = {
  employeeId: string;
  name: string;
  /** Billable days counted for the month. */
  days: number;
  /** True when no CRA was filed: days estimated from open days × allocation. */
  estimated: boolean;
  /** Where the cost comes from: the freelancer's invoices, CRA days × rate, or the open-days estimate. */
  source: "invoice" | "cra" | "estimate";
  /** Invoiced HT for the month, in cents, when the cost comes from invoices. */
  invoicedCents?: number;
  /** Daily buy rate on file (null = none on file). */
  rate: number | null;
  cost: number;
  staffed: boolean;
  exitDate: string | null;
};

/** One mission start ("vente") or one exit ("départ") behind the month's count. */
export type MoveLine = {
  employeeId: string;
  name: string;
  /** Mission start date (ventes) or exit date (départs). */
  date: string;
  freelance: boolean;
  /** Ventes: the mission's project and client. Départs: the last mission started on or before the exit. */
  projectId?: string;
  project?: string;
  client?: string | null;
  /** Départs: exit already effective (end date) vs only planned. */
  planned?: boolean;
};

export type Seeds = Partial<Hypotheses>;

export type Aggregate = {
  /** How closed months' revenue was bucketed. */
  revenueBasis: RevenueBasis;
  /** Actuals for each month of the year (null for open months). */
  months: (ActualMonth | null)[];
  /** Hypothesis values measured from data (only those with a source). */
  seeds: Seeds;
  /** Departures already planned in open months (exits on file). */
  plannedDeparts: number[];
  /** Trailing-12-month average of new missions per month. */
  avgVentes: number;
  /** Per-consultant salary lines behind each closed month (null when open). */
  salaryLines: (SalaryLine[] | null)[];
  /** Salaried consultants employed today — the base the forecast projects from. */
  currentSalaried: SalaryLine[];
  /** Per-freelancer lines behind each closed month (null when open). */
  freelanceLines: (FreelanceLine[] | null)[];
  /** Days worked per person and client in each closed month (null when open). */
  clientWork: (ClientWork[] | null)[];
  /** Freelancers on the books today — the base the forecast projects from. */
  currentFreelancers: FreelanceLine[];
  /** Invoices behind each closed month's revenue (null when open). */
  invoiceLines: (InvoiceLine[] | null)[];
  /** Paid invoices behind each closed month's collections, by payment month (null when open). */
  encLines: (InvoiceLine[] | null)[];
  /** Loaded structure salaries for every month (measured or projected). */
  structure: number[];
  /** Structure staff behind each month's figure. */
  structureLines: SalaryLine[][];
  /** Mission starts behind each month's "Nb de ventes" (closed months), or already on file (open months). */
  venteLines: MoveLine[][];
  /** Exits behind each month's "Nb de départs" (closed months), or already planned (open months). */
  departLines: MoveLine[][];
};

const STAFFED = ["confirmed", "active", "completed"];
const pad = (n: number) => String(n).padStart(2, "0");
export const monthKey = (year: number, m: number) => `${year}-${pad(m + 1)}`;
const monthStart = (year: number, m: number) => `${monthKey(year, m)}-01`;
const monthEnd = (year: number, m: number) =>
  `${monthKey(year, m)}-${pad(new Date(year, m + 1, 0).getDate())}`;
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const overlaps = (start: string | null, end: string | null, from: string, to: string) =>
  !!start && start <= to && (!end || end >= from);

function salaryOn(salaries: Salary[], employeeId: string, day: string): Salary | undefined {
  return salaries.find(
    (s) => s.employee_id === employeeId && s.start_date <= day && (!s.end_date || s.end_date >= day),
  );
}

const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const cents = (v: number | string) => Math.round(Number(v) * 100);

export function aggregateActuals(src: PlanSources, year: number, openFrom: number, today: Date): Aggregate {
  const isFree = new Map(src.employees.map((e) => [e.id, e.contract_type === "Freelance"]));
  // Interns cost far less than salaried staff (gratification + very low employer
  // charges), so they get their own employer-cost ratio instead of the CJM multiplier.
  const multFor = (e: { contract_type: string | null }) =>
    e.contract_type === "Internship" ? src.internMultiplier ?? 1.4 : src.cjmMultiplier;
  const staffedRows = src.assignments.filter((a) => STAFFED.includes(a.status));
  const staffedIn = (id: string, from: string, to: string) =>
    staffedRows.some((a) => a.employee_id === id && overlaps(a.start_date, a.end_date, from, to));

  // Structure periods, bounded by the employment.
  const listing = new Map(src.structureStaff.map((s) => [s.employee_id, s]));
  const exitOf = (e: Employee) => e.end_date ?? e.planned_exit_date;
  const structureWindow = (e: Employee): [string, string | null] | null => {
    const s = listing.get(e.id);
    if (!s || isFree.get(e.id)) return null;
    const start = s.start_date && s.start_date > e.start_date ? s.start_date : e.start_date;
    const exit = exitOf(e);
    return [start, s.end_date && (!exit || s.end_date < exit) ? s.end_date : exit];
  };
  const inStructureOn = (e: Employee, day: string) => {
    const w = structureWindow(e);
    return !!w && overlaps(w[0], w[1], day, day);
  };
  /** Working days of [start, end] on a mission, each capped at 100 % allocation. */
  const missionDays = (id: string, start: string, end: string) => {
    const rows = staffedRows.filter((a) => a.employee_id === id && overlaps(a.start_date, a.end_date, start, end));
    if (!rows.length) return 0;
    let total = 0;
    for (const d = new Date(`${start}T12:00:00`), last = new Date(`${end}T12:00:00`); d <= last; d.setDate(d.getDate() + 1)) {
      if (d.getDay() === 0 || d.getDay() === 6) continue;
      const day = isoDay(d);
      const pct = rows
        .filter((a) => overlaps(a.start_date, a.end_date, day, day))
        .reduce((t, a) => t + (a.allocation_pct || 100), 0);
      total += Math.min(100, pct) / 100;
    }
    return total;
  };
  /** Structure and mission working days of an employment in [from, to]. */
  const structureSplit = (e: Employee, from: string, to: string) => {
    const w = structureWindow(e);
    if (!w || !overlaps(w[0], w[1], from, to)) return null;
    const first = w[0] > from ? w[0] : from;
    const last = w[1] && w[1] < to ? w[1] : to;
    const inPeriod = openDaysBetween(first, last);
    const mission = Math.min(inPeriod, missionDays(e.id, first, last));
    return { inPeriod, mission, full: first === from && last === to };
  };
  /** Working days of [start, end] ∩ [from, to] (0 when disjoint). */
  const daysWithin = (start: string, end: string | null, from: string, to: string) => {
    if (!overlaps(start, end, from, to)) return 0;
    return openDaysBetween(start > from ? start : from, end && end < to ? end : to);
  };

  // Invoices → revenue by period or issue month, collections by payment month (in cents).
  const revenueBasis: RevenueBasis = src.revenueBasis ?? "period";
  const revenueMonth = (inv: InvoiceRow) =>
    (revenueBasis === "issue" ? inv.issue_date || inv.period_month : inv.period_month || inv.issue_date) || "";
  const caByMonth = new Map<string, number>();
  // Revenue split by who is billed: a freelancer, or no consultant on the invoice (the rest is salaried).
  const caFreeByMonth = new Map<string, number>();
  const caNoneByMonth = new Map<string, number>();
  const encByMonth = new Map<string, number>();
  const invByMonth = new Map<string, InvoiceRow[]>();
  const paidByMonth = new Map<string, InvoiceRow[]>();
  for (const inv of src.invoices) {
    if (inv.ignored) continue;
    if (inv.status === "finalized" || inv.status === "paid") {
      const key = revenueMonth(inv).slice(0, 7);
      if (key) {
        caByMonth.set(key, (caByMonth.get(key) || 0) + cents(inv.total_ht));
        const split = !inv.employee_id ? caNoneByMonth : isFree.get(inv.employee_id) ? caFreeByMonth : null;
        split?.set(key, (split.get(key) || 0) + cents(inv.total_ht));
        invByMonth.set(key, [...(invByMonth.get(key) || []), inv]);
      }
    }
    if (inv.status === "paid" && inv.paid_at) {
      const key = inv.paid_at.slice(0, 7);
      encByMonth.set(key, (encByMonth.get(key) || 0) + cents(inv.total_ht));
      paidByMonth.set(key, [...(paidByMonth.get(key) || []), inv]);
    }
  }

  // CRA days per employee per month (half-days count 0.5): client days, leave, everything filled.
  type CraTally = { client: number; leave: number; cp: number; filled: number; internal: number };
  const employeeById = new Map(src.employees.map((e) => [e.id, e]));
  // client_project days per month, employee and project ("" when the entry has none).
  const craProject = new Map<string, Map<string, Map<string, number>>>();
  const LEAVE = new Set(["paid_leave", "rtt", "unpaid_leave"]);
  const craTally = new Map<string, Map<string, CraTally>>();
  const craDays = new Map<string, Map<string, number>>();
  for (const e of src.cra) {
    const key = e.day.slice(0, 7);
    const d = e.part === "am" || e.part === "pm" ? 0.5 : 1;
    const status = e.status ?? "client_project";
    const byEmp = craTally.get(key) || new Map<string, CraTally>();
    const t = byEmp.get(e.employee_id) || { client: 0, leave: 0, cp: 0, filled: 0, internal: 0 };
    t.filled += d;
    // internal = business development, except inside a structure period (structure work).
    if (status === "internal") {
      const emp = employeeById.get(e.employee_id);
      if (!emp || !inStructureOn(emp, e.day)) t.internal += d;
    }
    if (status === "client_project") t.client += d;
    else if (LEAVE.has(status)) t.leave += d;
    if (status === "paid_leave") t.cp += d;
    byEmp.set(e.employee_id, t);
    craTally.set(key, byEmp);
    if (status !== "client_project") continue;
    const projMonth = craProject.get(key) || new Map<string, Map<string, number>>();
    const proj = projMonth.get(e.employee_id) || new Map<string, number>();
    proj.set(e.project_id ?? "", (proj.get(e.project_id ?? "") || 0) + d);
    projMonth.set(e.employee_id, proj);
    craProject.set(key, projMonth);
    const client = craDays.get(key) || new Map<string, number>();
    client.set(e.employee_id, (client.get(e.employee_id) || 0) + d);
    craDays.set(key, client);
  }
  // Invoiced HT per month and freelancer, in cents: not rejected, with a period and an amount.
  const invoicedByMonth = new Map<string, Map<string, number>>();
  for (const inv of src.freelancerInvoices ?? []) {
    if (inv.review === "rejected" || !inv.period_month || inv.amount_ht_cents == null) continue;
    const key = inv.period_month.slice(0, 7);
    const byEmp = invoicedByMonth.get(key) || new Map<string, number>();
    byEmp.set(inv.employee_id, (byEmp.get(inv.employee_id) || 0) + signedHtCents(inv));
    invoicedByMonth.set(key, byEmp);
  }

  const nameOf = new Map((src.people ?? []).map((p) => [p.id, p.full_name]));
  const displayName = (e: Employee) =>
    nameOf.get(e.person_id) || [e.role, e.matricule].filter(Boolean).join(" · ") || t("Unnamed consultant");
  const clientName = new Map((src.clients ?? []).map((c) => [c.id, c.name]));
  const projectTitle = new Map(src.projects.map((p) => [p.id, p]));
  const invoiceLine = (inv: InvoiceRow, i: number): InvoiceLine => {
    const project = inv.project_id ? projectTitle.get(inv.project_id) : undefined;
    const clientId = inv.billed_client_id ?? project?.client_id ?? null;
    // Invoices billed to an intermediary (Teamwill, Softeam…) still belong to the project's end client.
    const endId = project?.client_id ?? inv.billed_client_id ?? null;
    const e = inv.employee_id ? employeeById.get(inv.employee_id) : undefined;
    return {
      id: inv.id ?? `${i}`,
      number: inv.number || "",
      client: (clientId && clientName.get(clientId)) || "",
      project: project?.title || "",
      consultant: e ? displayName(e) : "",
      status: inv.status,
      issueDate: inv.issue_date,
      paidAt: inv.paid_at ? inv.paid_at.slice(0, 10) : null,
      amount: cents(inv.total_ht) / 100,
      byIssueDate: revenueBasis === "period" && !inv.period_month,
      periodMonth: inv.period_month ? inv.period_month.slice(0, 10) : null,
      url: inv.invoice_url ?? null,
      employeeId: inv.employee_id ?? null,
      clientId: endId,
      endClient: (endId && clientName.get(endId)) || "",
      intermediary: inv.billed_client_id && project?.client_id && inv.billed_client_id !== project.client_id
        ? clientName.get(inv.billed_client_id) || null
        : null,
      freelance: !!(inv.employee_id && isFree.get(inv.employee_id)),
    };
  };
  const clientOfProject = (projectId: string) => {
    const id = projectTitle.get(projectId)?.client_id ?? null;
    const via = src.projectIntermediary?.[projectId];
    return { clientId: id, client: (id && clientName.get(id)) || "", via: (via && clientName.get(via)) || null };
  };
  const months: (ActualMonth | null)[] = [];
  const invoiceLines: (InvoiceLine[] | null)[] = [];
  const encLines: (InvoiceLine[] | null)[] = [];
  const salaryLines: (SalaryLine[] | null)[] = [];
  // Ventes and départs behind each month's count. Closed months count these lines;
  // open months show them as what is already on file (the forecast is entered by hand).
  const venteLines: MoveLine[][] = [];
  const departLines: MoveLine[][] = [];
  for (let m = 0; m < 12; m++) {
    const from = monthStart(year, m), to = monthEnd(year, m);
    venteLines.push(
      staffedRows
        .filter((a) => a.start_date >= from && a.start_date <= to)
        .map((a): MoveLine => {
          const e = employeeById.get(a.employee_id);
          const project = projectTitle.get(a.project_id);
          return {
            employeeId: a.employee_id,
            name: e ? displayName(e) : t("Consultant"),
            date: a.start_date,
            freelance: !!isFree.get(a.employee_id),
            projectId: a.project_id,
            project: project?.title ?? t("Project"),
            client: project?.client_id ? clientName.get(project.client_id) ?? null : null,
          };
        })
        .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)),
    );
    const closed = m < openFrom;
    departLines.push(
      src.employees
        .filter((e) => {
          // Closed months: the effective exit, else the planned one. Open months: planned exits of people still here.
          const exit = closed ? e.end_date ?? e.planned_exit_date : e.planned_exit_date ?? e.end_date;
          if (!closed && e.status === "ended") return false;
          // An intern's end of internship is not churn.
          if (e.contract_type === "Internship") return false;
          return !!exit && exit >= from && exit <= to && (isFree.get(e.id) || !inStructureOn(e, exit) || staffedIn(e.id, from, to));
        })
        .map((e): MoveLine => {
          const date = (closed ? e.end_date ?? e.planned_exit_date : e.planned_exit_date ?? e.end_date)!;
          const last = staffedRows
            .filter((a) => a.employee_id === e.id && a.start_date <= date)
            .sort((a, b) => b.start_date.localeCompare(a.start_date))[0];
          const project = last ? projectTitle.get(last.project_id) : undefined;
          return {
            employeeId: e.id,
            name: displayName(e),
            date,
            freelance: !!isFree.get(e.id),
            planned: !e.end_date,
            ...(last && {
              projectId: last.project_id,
              project: project?.title ?? t("Project"),
              client: project?.client_id ? clientName.get(project.client_id) ?? null : null,
            }),
          };
        })
        .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)),
    );
  }
  const freelanceLines: (FreelanceLine[] | null)[] = [];
  const clientWork: (ClientWork[] | null)[] = [];
  let bizdevDays = 0, bizdevWork = 0;
  for (let m = 0; m < 12; m++) {
    if (m >= openFrom) {
      months.push(null);
      invoiceLines.push(null);
      encLines.push(null);
      salaryLines.push(null);
      freelanceLines.push(null);
      clientWork.push(null);
      continue;
    }
    const key = monthKey(year, m), from = monthStart(year, m), to = monthEnd(year, m);
    const inMonth = staffedRows.filter((a) => overlaps(a.start_date, a.end_date, from, to));
    const staffed = new Set(inMonth.map((a) => a.employee_id));
    invoiceLines.push(
      (invByMonth.get(key) || []).map(invoiceLine).sort((a, b) => b.amount - a.amount || a.number.localeCompare(b.number)),
    );
    encLines.push(
      (paidByMonth.get(key) || []).map(invoiceLine).sort((a, b) => (a.paidAt ?? "").localeCompare(b.paidAt ?? "") || b.amount - a.amount),
    );

    let free = 0;
    const work: ClientWork[] = [];
    const days = craDays.get(key);
    const fLines: FreelanceLine[] = [];
    const invoiced = invoicedByMonth.get(key);
    // Every freelancer with an invoice for the month, then the staffed ones.
    const freelancers = new Set([...(invoiced?.keys() ?? []), ...[...staffed].filter((id) => isFree.get(id))]);
    for (const empId of freelancers) {
      const rate = salaryOn(src.salaries, empId, to)?.daily_rate
        ?? salaryOn(src.salaries, empId, from)?.daily_rate ?? null;
      let d = days?.get(empId) ?? 0;
      const estimated = !d;
      if (!d)
        d = inMonth
          .filter((a) => a.employee_id === empId)
          .reduce((s, a) => {
            const start = a.start_date > from ? a.start_date : from;
            const end = a.end_date && a.end_date < to ? a.end_date : to;
            return s + (openDaysBetween(start, end) * a.allocation_pct) / 100;
          }, 0);
      const projDays = craProject.get(key)?.get(empId);
      if (!estimated && projDays) {
        for (const [projectId, n] of projDays)
          work.push({ employeeId: empId, ...clientOfProject(projectId), days: n, freelance: true, estimated: false });
      } else {
        for (const a of inMonth.filter((x) => x.employee_id === empId)) {
          const start = a.start_date > from ? a.start_date : from;
          const end = a.end_date && a.end_date < to ? a.end_date : to;
          work.push({ employeeId: empId, ...clientOfProject(a.project_id), days: (openDaysBetween(start, end) * a.allocation_pct) / 100, freelance: true, estimated: true });
        }
      }
      const cents = invoiced?.get(empId);
      const cost = cents != null ? cents / 100 : d * (rate ?? 0);
      free += cost;
      const e = employeeById.get(empId);
      fLines.push({
        employeeId: empId,
        name: e ? displayName(e) : t("Freelancer"),
        days: d,
        estimated,
        source: cents != null ? "invoice" : estimated ? "estimate" : "cra",
        ...(cents != null ? { invoicedCents: cents } : {}),
        rate,
        cost,
        staffed: staffed.has(empId),
        exitDate: e ? e.end_date ?? e.planned_exit_date : null,
      });
    }
    fLines.sort((a, b) => b.cost - a.cost || a.name.localeCompare(b.name));
    freelanceLines.push(fLines);

    let sal = 0, inter = 0;
    // Salaried consultants' working days (holidays excluded), billed and leave days, on their consultant share.
    let jo = 0, jfs = 0, abs = 0, craComplete = true;
    // Paid-leave provision inputs (interns and missing salaries excluded), at a yearly daily
    // rate (monthly gross × 12 / working days of the year): the acquisition base (daily rate ×
    // presence share of the month) and the gross cost of the paid-leave days taken.
    let cpAcqBase = 0, cpTakenCost = 0;
    const monthJo = workingDaysBetween(from, to);
    const yearJo = workingDaysBetween(`${year}-01-01`, `${year}-12-31`);
    const tally = craTally.get(key);
    const lines: SalaryLine[] = [];
    for (const e of src.employees) {
      if (isFree.get(e.id)) continue;
      if (!overlaps(e.start_date, exitOf(e), from, to)) continue;
      // Structure staff count here for their mission days and outside their period.
      const split = structureSplit(e, from, to);
      let days: [number, number] | undefined;
      if (split) {
        const employed = daysWithin(e.start_date, exitOf(e), from, to);
        const consultant = employed - split.inPeriod + split.mission;
        if (consultant <= 0) continue;
        if (consultant < employed) days = [consultant, employed];
      }
      const s = salaryOn(src.salaries, e.id, to) ?? salaryOn(src.salaries, e.id, from);
      const salary = s?.salary_monthly ?? null;
      const share = days ? days[0] / days[1] : 1;
      const exit = exitOf(e);
      const present = workingDaysBetween(e.start_date > from ? e.start_date : from, exit && exit < to ? exit : to);
      const workDays = present * share;
      // Arrival or exit during the month: the salary is paid pro rata of the working days present.
      const presence = monthJo > 0 ? Math.min(1, present / monthJo) : 1;
      const cost = (salary ?? 0) * multFor(e) * share * presence;
      sal += cost;
      if (!staffed.has(e.id)) inter += cost;
      const t = tally?.get(e.id);
      // Client days only fall on mission days (already the consultant share); leave and
      // other entries are spread over the month, so only their consultant share counts.
      const client = Math.min(t?.client ?? 0, workDays);
      const time: PersonTime = {
        work: workDays,
        client,
        internal: Math.min(t?.internal ?? 0, Math.max(0, workDays - client)),
        leave: (t?.leave ?? 0) * share,
      };
      bizdevDays += time.internal;
      bizdevWork += workDays;
      // Client days by client, scaled to the capped total.
      const projDays = craProject.get(key)?.get(e.id);
      const raw = projDays ? [...projDays.values()].reduce((x, y) => x + y, 0) : 0;
      if (raw > 0 && client > 0)
        for (const [projectId, n] of projDays!)
          work.push({ employeeId: e.id, ...clientOfProject(projectId), days: (n * client) / raw, freelance: false, estimated: false });
      jo += workDays;
      jfs += client;
      abs += (t?.leave ?? 0) * share;
      if (e.contract_type !== "Internship" && salary && yearJo) {
        const daily = (salary * multFor(e) * 12) / yearJo;
        if (monthJo) cpAcqBase += (daily * workDays) / monthJo;
        cpTakenCost += daily * (t?.cp ?? 0) * share;
      }
      const craMissing = workDays - Math.min(workDays, client + ((t?.filled ?? 0) - (t?.client ?? 0)) * share);
      if (craMissing > 0) craComplete = false;
      lines.push({
        employeeId: e.id,
        name: displayName(e),
        contractType: e.contract_type || "",
        salary,
        cost,
        staffed: staffed.has(e.id),
        exitDate: e.end_date ?? e.planned_exit_date,
        ...(days ? { days } : {}),
        ...(split?.mission ? { missionDays: split.mission } : {}),
        time,
        ...(craMissing > 0 ? { craMissing } : {}),
      });
    }
    lines.sort((a, b) => b.cost - a.cost || a.name.localeCompare(b.name));
    salaryLines.push(lines);
    clientWork.push(work);

    const ventes = venteLines[m].length;
    const departs = departLines[m].length;

    months.push({
      cons: staffed.size,
      ca: (caByMonth.get(key) || 0) / 100,
      caFree: (caFreeByMonth.get(key) || 0) / 100,
      caNone: (caNoneByMonth.get(key) || 0) / 100,
      free,
      sal,
      inter,
      ventes,
      departs,
      enc: (encByMonth.get(key) || 0) / 100,
      jo,
      jfs,
      jf: jfs + fLines.reduce((t, l) => t + l.days, 0),
      abs,
      cpAcqBase,
      cpTakenCost,
      craComplete,
    });
  }

  // Structure staff, every month of their period. Closed months use the
  // salary on file for the month; open months the latest salary known.
  // Mission days (known or planned) go to the consultants instead.
  const nowDay = isoDay(today);
  const structureLines: SalaryLine[][] = [];
  for (let m = 0; m < 12; m++) {
    const from = monthStart(year, m), to = monthEnd(year, m);
    const open = m >= openFrom;
    const lines: SalaryLine[] = [];
    for (const e of src.employees) {
      const split = structureSplit(e, from, to);
      if (!split) continue;
      const s = salaryOn(src.salaries, e.id, to) ?? salaryOn(src.salaries, e.id, from)
        ?? (open ? salaryOn(src.salaries, e.id, nowDay) : undefined);
      const salary = s?.salary_monthly ?? null;
      // Prorate on working days: period starting or ending mid-month, mission days.
      const total = openDaysBetween(from, to);
      const worked = (split.full ? total : split.inPeriod) - split.mission;
      const share = total > 0 ? worked / total : 1;
      lines.push({
        employeeId: e.id,
        name: displayName(e),
        contractType: e.contract_type || "",
        salary,
        cost: (salary ?? 0) * multFor(e) * share,
        staffed: worked <= 0,
        exitDate: exitOf(e),
        ...(worked < total ? { days: [worked, total] as [number, number] } : {}),
        ...(split.mission ? { missionDays: split.mission } : {}),
      });
    }
    lines.sort((a, b) => b.cost - a.cost || a.name.localeCompare(b.name));
    structureLines.push(lines);
  }
  const structure = structureLines.map((lines) => lines.reduce((t, l) => t + l.cost, 0));

  // Planned exits in open months (forecast departures seed).
  const plannedDeparts = departLines.map((lines, m) => (m < openFrom ? 0 : lines.length));

  // Seeds, measured as of today.
  const now = isoDay(today);
  const yearAgo = isoDay(new Date(today.getFullYear() - 1, today.getMonth(), today.getDate()));
  const current = staffedRows.filter((a) => a.status !== "completed" && overlaps(a.start_date, a.end_date, now, now));
  const staffedNow = [...new Set(current.map((a) => a.employee_id))];
  const seeds: Seeds = {};
  if (staffedNow.length) {
    const nFree = staffedNow.filter((id) => isFree.get(id)).length;
    seeds.pctFree = Math.round((nFree / staffedNow.length) * 100);
  }
  const projectById = new Map(src.projects.map((p) => [p.id, p]));
  const rates: { tjm: number; w: number }[] = [];
  for (const a of current) {
    const ext = src.extensions.find(
      (x) => x.project_id === a.project_id && x.status === "signed" && overlaps(x.start_date, x.end_date, now, now),
    );
    const lines = storedPricingLines(ext?.tjm_profiles ?? projectById.get(a.project_id)?.tjm_profiles);
    const line = lines.find((l) => l.name === a.pricing_line) ?? (lines.length === 1 ? lines[0] : undefined);
    if (line && line.tjm > 0) rates.push({ tjm: line.tjm, w: a.allocation_pct || 100 });
  }
  if (rates.length) {
    const w = rates.reduce((s, r) => s + r.w, 0);
    seeds.tjm = Math.round(rates.reduce((s, r) => s + r.tjm * r.w, 0) / w);
  }
  const freeRates = staffedNow
    .filter((id) => isFree.get(id))
    .map((id) => salaryOn(src.salaries, id, now)?.daily_rate ?? 0)
    .filter((v) => v > 0);
  const coutFree = avg(freeRates);
  if (coutFree !== null) seeds.coutFree = Math.round(coutFree);
  const salaried = staffedNow
    .filter((id) => !isFree.get(id))
    .map((id) => salaryOn(src.salaries, id, now)?.salary_monthly ?? 0)
    .filter((v) => v > 0);
  const salaire = avg(salaried);
  if (salaire !== null) seeds.salaire = Math.round((salaire * src.cjmMultiplier) / 100) * 100;
  const delays = src.invoices
    .filter((i) => !i.ignored && i.status === "paid" && i.paid_at && i.issue_date && i.paid_at.slice(0, 10) >= yearAgo)
    .map((i) => (Date.parse(i.paid_at!.slice(0, 10)) - Date.parse(i.issue_date!)) / 86400000)
    .filter((d) => d >= 0);
  const dso = avg(delays);
  if (dso !== null) seeds.dso = Math.round(dso);
  if (bizdevWork > 0) seeds.pctBizdev = Math.round((bizdevDays / bizdevWork) * 200) / 2;

  const staffedToday = new Set(staffedNow);
  const consultantNow = (e: Employee) => !inStructureOn(e, now) || staffedToday.has(e.id);
  const currentSalaried: SalaryLine[] = src.employees
    .filter((e) => !isFree.get(e.id) && consultantNow(e) && e.status !== "ended" && overlaps(e.start_date, exitOf(e), now, now))
    .map((e) => {
      const salary = salaryOn(src.salaries, e.id, now)?.salary_monthly ?? null;
      return {
        employeeId: e.id,
        name: displayName(e),
        contractType: e.contract_type || "",
        salary,
        cost: (salary ?? 0) * multFor(e),
        staffed: staffedToday.has(e.id),
        exitDate: e.end_date ?? e.planned_exit_date,
      };
    })
    .sort((a, b) => b.cost - a.cost || a.name.localeCompare(b.name));

  const currentFreelancers: FreelanceLine[] = src.employees
    .filter((e) => isFree.get(e.id) && e.status !== "ended" && overlaps(e.start_date, e.end_date, now, now))
    .map((e) => ({
      employeeId: e.id,
      name: displayName(e),
      days: 0,
      estimated: false,
      // Today's roster (rates for the forecast), not a measured month.
      source: "estimate" as const,
      rate: salaryOn(src.salaries, e.id, now)?.daily_rate ?? null,
      cost: 0,
      staffed: staffedToday.has(e.id),
      exitDate: e.end_date ?? e.planned_exit_date,
    }))
    .sort((a, b) => (b.rate ?? 0) - (a.rate ?? 0) || a.name.localeCompare(b.name));

  const recentStarts = staffedRows.filter((a) => a.start_date > yearAgo && a.start_date <= now).length;

  return { revenueBasis, months, seeds, plannedDeparts, avgVentes: Math.round(recentStarts / 12), salaryLines, currentSalaried, freelanceLines, clientWork, currentFreelancers, invoiceLines, encLines, structure, structureLines, venteLines, departLines };
}

/* ── Loaders ────────────────────────────────────────────────────────── */

const PAGE = 1000;

/** Page past PostgREST's 1000-row cap. */
export async function paged<T>(query: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const page = await query(offset, offset + PAGE - 1);
    if (page.error) throw page.error;
    const data = (page.data || []) as T[];
    rows.push(...data);
    if (data.length < PAGE) break;
  }
  return rows;
}

/** Invoices — not in the generated Database types, read untyped. */
export function loadInvoices(client: SupabaseClient): Promise<InvoiceRow[]> {
  return paged<InvoiceRow>((from, to) =>
    client
      .from("invoices")
      .select("id, number, status, period_month, issue_date, paid_at, total_ht, total_vat, ignored, project_id, billed_client_id, employee_id, invoice_url")
      .in("status", ["finalized", "paid"])
      .range(from, to),
  );
}

/** Client-project CRA days for one year (half-day `part` optional). */
export async function loadCra(client: SupabaseClient, year: number): Promise<CraRow[]> {
  // Order by the full primary key: unordered pages can overlap or skip rows, and a
  // skipped day makes a complete CRA look incomplete (counted as bench).
  const run = (cols: string) =>
    paged<CraRow>((from, to) => {
      const q = client
        .from("cra_entries")
        .select(cols)
        .gte("day", `${year}-01-01`)
        .lte("day", `${year}-12-31`)
        .order("day")
        .order("employee_id");
      return (cols.includes("part") ? q.order("part") : q).range(from, to);
    });
  try {
    return await run("employee_id, day, part, status, project_id");
  } catch {
    // Databases without the half-day migration: every entry is a full day.
    return run("employee_id, day, status, project_id");
  }
}

/** Freelancer invoices for one year's service months (admin only, under RLS). */
export async function loadFreelancerInvoices(client: SupabaseClient, year: number): Promise<FreelancerInvoiceRow[]> {
  const rows = await paged<FreelancerInvoiceRow>((from, to) =>
    client
      .from("freelancer_invoices")
      .select("employee_id, period_month, amount_ht_cents, review, is_credit_note")
      .gte("period_month", `${year}-01-01`)
      .lte("period_month", `${year}-12-01`)
      .neq("review", "rejected")
      .order("id")
      .range(from, to),
  );
  return rows.map((r) => (r.is_credit_note && r.amount_ht_cents != null ? { ...r, amount_ht_cents: signedHtCents(r) } : r));
}

export function loadExtensions(client: SupabaseClient): Promise<ExtensionRow[]> {
  return paged<ExtensionRow>((from, to) =>
    client
      .from("sales_project_extensions")
      .select("project_id, status, start_date, end_date, tjm_profiles")
      .eq("status", "signed")
      .range(from, to),
  );
}

/** Structure staff and their periods (empty when the table is missing). */
export async function loadStructureStaff(client: SupabaseClient): Promise<StructureEntry[]> {
  const result = await client.from("business_plan_structure").select("employee_id, start_date, end_date");
  if (!result.error) return (result.data || []) as StructureEntry[];
  // Databases without the period migration: whole employment.
  const fallback = await client.from("business_plan_structure").select("employee_id");
  if (fallback.error) throw result.error;
  return (fallback.data || []) as StructureEntry[];
}

/** Adds, updates (entry) or removes (null) a structure listing. */
export async function setStructure(
  client: SupabaseClient,
  employeeId: string,
  entry: StructureEntry | null,
  actorEmail: string,
): Promise<void> {
  const result = entry
    ? await client.from("business_plan_structure").upsert({
        employee_id: employeeId,
        start_date: entry.start_date || null,
        end_date: entry.end_date || null,
        added_by: actorEmail,
      })
    : await client.from("business_plan_structure").delete().eq("employee_id", employeeId);
  if (result.error) throw result.error;
}

/* ── Saved plan ─────────────────────────────────────────────────────── */

export type SavedPlan = {
  year: number;
  hypotheses: Partial<Record<keyof Hypotheses, number>>;
  monthly: { ventes?: (number | null)[]; departs?: (number | null)[] };
  updated_at: string | null;
  updated_by: string;
};

export async function loadSavedPlan(client: SupabaseClient, year: number): Promise<SavedPlan | null> {
  const result = await client
    .from("business_plans")
    .select("year, hypotheses, monthly, updated_at, updated_by")
    .eq("year", year)
    .maybeSingle();
  if (result.error) throw result.error;
  return (result.data as SavedPlan | null) ?? null;
}

export async function saveSavedPlan(
  client: SupabaseClient,
  plan: Omit<SavedPlan, "updated_at">,
): Promise<string> {
  const updated_at = new Date().toISOString();
  const result = await client.from("business_plans").upsert({ ...plan, updated_at });
  if (result.error) throw result.error;
  return updated_at;
}

export type BankRow = {
  id: string;
  /** First day of the month, YYYY-MM-01. */
  month: string;
  line: FixedChargeLine | null;
  amount_ht_cents: number;
  status: string;
  needs_review: boolean;
  label: string;
  counterparty: string;
  settled_at: string | null;
  emitted_at: string | null;
  amount_cents: number;
  ai_line: string | null;
  manual_line: string | null;
  ai_confidence: number | null;
  /** Qonto reference — VAT remittances read "TVA-<période>-3310CA3". */
  reference?: string | null;
  /** VAT on the debit, cents (0 when Qonto has none). */
  vat_cents?: number;
};

/** A VAT payment to the state (CA3/CA12 return), recognised by its Qonto reference. */
export function isVatRemittance(r: Pick<BankRow, "reference">): boolean {
  return /^TVA-/i.test(r.reference ?? "");
}

const bankDate = (r: BankRow) => r.settled_at ?? r.emitted_at ?? "";

/**
 * Fixed charges per month from classified Qonto debits (completed only).
 * A month is covered when it is closed (< openFrom) and not before
 * `coverageStart`; other months are null (the plan falls back to hypotheses).
 */
export function aggregateFixedCharges(
  rows: BankRow[],
  year: number,
  openFrom: number,
  coverageStart: string | null,
): {
  fixed: (FixedActuals | null)[];
  lines: (BankRow[] | null)[];
  review: number[];
  unclassified: (BankRow[] | null)[];
  /** Completed debits Kimi has not classified yet (line null), per covered month; 0 elsewhere. */
  unclassifiedCount: number[];
} {
  const fixed: (FixedActuals | null)[] = [];
  const unclassifiedCount: number[] = [];
  const lines: (BankRow[] | null)[] = [];
  const review: number[] = [];
  const unclassified: (BankRow[] | null)[] = [];
  for (let m = 0; m < 12; m++) {
    const month = `${year}-${pad(m + 1)}-01`;
    if (!(m < openFrom && coverageStart != null && month >= coverageStart)) {
      fixed.push(null); lines.push(null); unclassified.push(null); review.push(0); unclassifiedCount.push(0);
      continue;
    }
    const mine = rows
      .filter((r) => r.status === "completed" && r.month === month)
      .sort((a, b) => bankDate(a).localeCompare(bankDate(b)));
    const cents = { loyer: 0, outils: 0, marketing: 0, honoraires: 0, deplacements: 0, divers: 0 };
    for (const r of mine) if (r.line && r.line !== "hors_charges_fixes" && !isVatRemittance(r)) cents[r.line] += r.amount_ht_cents;
    fixed.push({
      loyer: cents.loyer / 100, outils: cents.outils / 100, marketing: cents.marketing / 100,
      honoraires: cents.honoraires / 100, deplacements: cents.deplacements / 100, divers: cents.divers / 100,
    });
    lines.push(mine);
    unclassified.push(mine.filter((r) => r.line == null || r.line === "hors_charges_fixes"));
    review.push(mine.filter((r) => r.needs_review).length);
    unclassifiedCount.push(mine.filter((r) => r.line == null).length);
  }
  return { fixed, lines, review, unclassified, unclassifiedCount };
}

/**
 * Real VAT cash flows per closed month covered by Qonto (same coverage rule
 * as aggregateFixedCharges; other months are null and get estimated):
 * collected = VAT of invoices paid in the month, deductible = VAT on the
 * month's completed debits, remitted = VAT payments to the state.
 */
export function aggregateVat(
  invoices: InvoiceRow[],
  rows: BankRow[],
  year: number,
  openFrom: number,
  coverageStart: string | null,
): { vat: (VatActual | null)[]; remittances: (BankRow[] | null)[] } {
  const vat: (VatActual | null)[] = [];
  const remittances: (BankRow[] | null)[] = [];
  for (let m = 0; m < 12; m++) {
    const month = `${year}-${pad(m + 1)}-01`;
    if (!(m < openFrom && coverageStart != null && month >= coverageStart)) {
      vat.push(null); remittances.push(null);
      continue;
    }
    const key = month.slice(0, 7);
    let collected = 0;
    for (const inv of invoices)
      if (!inv.ignored && inv.status === "paid" && inv.paid_at?.slice(0, 7) === key) collected += cents(inv.total_vat ?? 0);
    const mine = rows.filter((r) => r.status === "completed" && r.month === month);
    const paid = mine.filter(isVatRemittance).sort((a, b) => bankDate(a).localeCompare(bankDate(b)));
    let deductible = 0;
    for (const r of mine) if (!isVatRemittance(r)) deductible += r.vat_cents ?? 0;
    vat.push({ collected: collected / 100, deductible: deductible / 100, remitted: paid.reduce((t, r) => t + r.amount_cents, 0) / 100 });
    remittances.push(paid);
  }
  return { vat, remittances };
}

/** A social-charge item of the P&L, matched to the Qonto debits that pay it. */
export type ChargeItem = "urssaf" | "mutuelle" | "tickets" | "medecine";

/** Payees by item, matched on counterparty, label and reference (case and accents ignored). */
const CHARGE_PAYEES: [ChargeItem, RegExp][] = [
  ["medecine", /medecine|sante au travail|\bsist\b|\bsstrn\b|\bcmie\b|\bames\b|ametra|efficience|thalie|prevantis|\bacms\b|\bastbtp\b/],
  ["tickets", /swile|lunchr|edenred|ticket resto|ticket restaurant|pluxee|sodexo|up dejeuner|cheque dejeuner|bimpli|apetiz|\bconecs\b/],
  ["mutuelle", /mutuelle|\balan\b|harmonie|\bmgen\b|swisslife|swiss life|generali|axa sante|april sante|henner|groupama|\bmacif\b|\bmaaf\b|prevoyance/],
  ["urssaf", /urssaf|retraite|agirc|arrco|malakoff|humanis|ag2r|klesia|apicil|\bb2v\b|\bpro ?btp\b|audiens|\birp\b|\bcipav\b|france travail|pole emploi/],
];

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** The social-charge item a debit pays, if any (VAT remittances never). */
export function chargeItemOf(r: Pick<BankRow, "counterparty" | "label" | "reference">): ChargeItem | null {
  if (isVatRemittance(r)) return null;
  const text = fold(`${r.counterparty} ${r.label} ${r.reference ?? ""}`);
  for (const [item, re] of CHARGE_PAYEES) if (re.test(text)) return item;
  return null;
}

/**
 * Employer social charges on salary lines whose cost is the gross salary
 * (cjmMultiplier 1): URSSAF + pension as a % of gross, and per-head costs
 * (mutuelle, meal vouchers, occupational health) prorated by the share of
 * the month counted (cost ÷ salary). Interns carry no charges.
 */
type ChargeRates = Pick<Hypotheses, "tauxCharges" | "mutuelle" | "ticketsResto" | "medecine">;

/** One person's employer charges for the month (none for interns or without a salary on file). */
export function socialChargesOf(l: SalaryLine, h: ChargeRates): SocialCharges {
  if (l.contractType === "Internship" || !l.salary) return { urssaf: 0, mutuelle: 0, tickets: 0, medecine: 0 };
  const head = l.cost / l.salary;
  return { urssaf: (l.cost * h.tauxCharges) / 100, mutuelle: head * h.mutuelle, tickets: head * h.ticketsResto, medecine: (head * h.medecine) / 12 };
}

export function socialCharges(lines: SalaryLine[], h: ChargeRates): SocialCharges {
  const t = { urssaf: 0, mutuelle: 0, tickets: 0, medecine: 0 };
  for (const l of lines) {
    const c = socialChargesOf(l, h);
    t.urssaf += c.urssaf; t.mutuelle += c.mutuelle; t.tickets += c.tickets; t.medecine += c.medecine;
  }
  return t;
}

/** Project id → intermediary client id, for projects billed through an intermediary ({} when unreadable). */
export async function loadProjectIntermediaries(client: SupabaseClient): Promise<Record<string, string>> {
  const result = await client.from("sales_projects").select("id, intermediary_client_id").not("intermediary_client_id", "is", null);
  if (result.error) return {};
  return Object.fromEntries(((result.data || []) as { id: string; intermediary_client_id: string }[]).map((r) => [r.id, r.intermediary_client_id]));
}
