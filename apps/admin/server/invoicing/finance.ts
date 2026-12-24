// Finance view (Operations → Finance) and the Sales dashboard's late payers:
// what was invoiced this month, what is ready to invoice, and what clients
// still owe, aged by due date. Pure, so the API stays a thin loader.
//
// Unpaid invoices are grouped by END client (the project's client), with the
// intermediary that was billed (Teamwill, MC2I…) shown as a breakdown, never
// as a separate client.
import type { ToInvoiceRow } from "./month.ts";

type Row = Record<string, any>;
type Project = { id: string; client_id: string | null; intermediary_client_id: string | null };
type Client = { id: string; name: string };

export const AGING = ["not_due", "late_1_30", "late_31_60", "late_61_plus"] as const;
export type Aging = (typeof AGING)[number];
type Buckets = Record<Aging, number>;

export type ClientReceivable = {
  clientId: string | null;
  name: string;
  count: number;
  ttc: number;
  overdueTtc: number;
  buckets: Buckets;
  /** Days past the oldest overdue due date; 0 when nothing is late. */
  daysLate: number;
  /** Billed clients other than the end client (intermediaries), with what they owe. */
  via: { clientId: string; name: string; ttc: number }[];
};

export type FinanceSummary = {
  today: string;
  month: string;
  invoiced: { count: number; ht: number };
  drafts: { count: number; ht: number };
  toInvoice: {
    month: string;
    ready: { count: number; ht: number };
    blocked: { count: number; blockers: Record<string, number> };
    drafted: number;
  };
  receivables: { count: number; ttc: number; overdueTtc: number; buckets: Buckets; clients: ClientReceivable[] };
};

const num = (v: unknown) => { const n = Number(v ?? 0); return Number.isFinite(n) ? n : 0; };
const cents = (v: number) => Math.round(v * 100) / 100;
const billingMonth = (i: Row): string => String(i.period_month ?? i.issue_date ?? "").slice(0, 7);
const emptyBuckets = (): Buckets => ({ not_due: 0, late_1_30: 0, late_31_60: 0, late_61_plus: 0 });

/** Whole days from `from` to `to` (YYYY-MM-DD). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

export function agingOf(dueDate: string | null, today: string): Aging {
  const due = String(dueDate ?? "").slice(0, 10);
  if (!due || due >= today) return "not_due";
  const late = daysBetween(due, today);
  return late <= 30 ? "late_1_30" : late <= 60 ? "late_31_60" : "late_61_plus";
}

export function financeSummary(input: {
  invoices: Row[];
  projects: Project[];
  clients: Client[];
  toInvoice: ToInvoiceRow[];
  toInvoiceMonth: string;
  today: string;
}): FinanceSummary {
  const { invoices, today } = input;
  const month = today.slice(0, 7);
  const live = invoices.filter((i) => i.status !== "canceled");

  const issued = live.filter((i) => (i.status === "finalized" || i.status === "paid") && billingMonth(i) === month);
  const drafts = live.filter((i) => i.status === "draft");

  const pending = input.toInvoice.filter((r) => r.status === "not_invoiced");
  const ready = pending.filter((r) => r.blockers.length === 0);
  const blocked = pending.filter((r) => r.blockers.length > 0);
  const blockers: Record<string, number> = {};
  for (const r of blocked) for (const b of r.blockers) blockers[b] = (blockers[b] ?? 0) + 1;

  const project = new Map(input.projects.map((p) => [p.id, p]));
  const clientName = new Map(input.clients.map((c) => [c.id, c.name]));
  const unpaid = live.filter((i) => i.status === "finalized");
  type Acc = Omit<ClientReceivable, "via" | "daysLate"> & { via: Map<string, number>; oldestLate: string };
  const byClient = new Map<string, Acc>();
  const totals = emptyBuckets();
  for (const i of unpaid) {
    const billed: string | null = i.billed_client_id ?? null;
    const end: string | null = project.get(i.project_id)?.client_id ?? billed;
    const key = end ?? "";
    let entry = byClient.get(key);
    if (!entry) {
      entry = {
        clientId: end, name: (end && clientName.get(end)) || "", count: 0, ttc: 0, overdueTtc: 0,
        buckets: emptyBuckets(), via: new Map(), oldestLate: "",
      };
      byClient.set(key, entry);
    }
    const ttc = num(i.total_ttc);
    const aging = agingOf(i.due_date, today);
    entry.count += 1;
    entry.ttc += ttc;
    entry.buckets[aging] += ttc;
    totals[aging] += ttc;
    if (aging !== "not_due") {
      entry.overdueTtc += ttc;
      const due = String(i.due_date).slice(0, 10);
      if (!entry.oldestLate || due < entry.oldestLate) entry.oldestLate = due;
    }
    if (billed && billed !== end) entry.via.set(billed, (entry.via.get(billed) ?? 0) + ttc);
  }

  const clients: ClientReceivable[] = [...byClient.values()]
    .map(({ via, oldestLate, ...c }) => ({
      ...c,
      ttc: cents(c.ttc),
      overdueTtc: cents(c.overdueTtc),
      buckets: Object.fromEntries(AGING.map((a) => [a, cents(c.buckets[a])])) as Buckets,
      daysLate: oldestLate ? daysBetween(oldestLate, today) : 0,
      via: [...via].map(([clientId, ttc]) => ({ clientId, name: clientName.get(clientId) ?? "", ttc: cents(ttc) }))
        .sort((a, b) => b.ttc - a.ttc),
    }))
    // Most overdue money first, then the oldest delay, then what is owed.
    .sort((a, b) => b.overdueTtc - a.overdueTtc || b.daysLate - a.daysLate || b.ttc - a.ttc || a.name.localeCompare(b.name));

  const sumHt = (rows: Row[]) => cents(rows.reduce((s, i) => s + num(i.total_ht), 0));
  const receivableTtc = AGING.reduce((s, a) => s + totals[a], 0);
  return {
    today,
    month,
    invoiced: { count: issued.length, ht: sumHt(issued) },
    drafts: { count: drafts.length, ht: sumHt(drafts) },
    toInvoice: {
      month: input.toInvoiceMonth,
      ready: { count: ready.length, ht: cents(ready.reduce((s, r) => s + num(r.amountHt), 0)) },
      blocked: { count: blocked.length, blockers },
      drafted: input.toInvoice.filter((r) => r.status === "draft").length,
    },
    receivables: {
      count: unpaid.length,
      ttc: cents(receivableTtc),
      overdueTtc: cents(receivableTtc - totals.not_due),
      buckets: Object.fromEntries(AGING.map((a) => [a, cents(totals[a])])) as Buckets,
      clients,
    },
  };
}
