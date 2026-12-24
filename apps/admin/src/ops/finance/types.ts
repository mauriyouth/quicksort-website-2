// Browser-side copies of the finance response shapes
// (server/invoicing/finance.ts, server/freelancer-invoices/outstanding.ts),
// so the server modules never land in the browser bundle.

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
  daysLate: number;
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
  lastSyncedAt: string | null;
};

export type OutstandingBill = {
  id: string;
  employeeId: string;
  name: string;
  number: string;
  periodMonth: string | null;
  dueDate: string | null;
  amountTtcCents: number | null;
  status: "to_check" | "to_pay";
  overdue: boolean;
};
type Sum = { count: number; ttcCents: number };
export type Outstanding = { today: string; toCheck: Sum; toPay: Sum; overdue: Sum; dueSoon: Sum; bills: OutstandingBill[] };
