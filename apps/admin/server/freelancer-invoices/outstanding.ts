// Operations → Finance: every freelancer bill not paid yet, across months.
// Credit notes and rejected bills are left out: nothing is owed on them.
// "To check" bills still wait for a review; "to pay" ones are accepted.
import type { InvoiceRow } from "./run.ts";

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
export type Outstanding = {
  today: string;
  toCheck: Sum;
  toPay: Sum;
  overdue: Sum;
  /** To pay, due between today and 7 days from now. */
  dueSoon: Sum;
  bills: OutstandingBill[];
};

const plusDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const sum = (bills: OutstandingBill[]): Sum => ({ count: bills.length, ttcCents: bills.reduce((s, b) => s + (b.amountTtcCents ?? 0), 0) });

export function outstandingBills(rows: InvoiceRow[], names: Map<string, string>, today: string): Outstanding {
  const bills = rows
    .filter((r) => r.paid_at == null && r.review !== "rejected" && !r.is_credit_note)
    .map((r): OutstandingBill => {
      const status = r.review === "to_check" ? "to_check" : "to_pay";
      return {
        id: r.id,
        employeeId: r.employee_id,
        name: names.get(r.employee_id) ?? "",
        number: r.number ?? "",
        periodMonth: r.period_month,
        dueDate: r.due_date,
        amountTtcCents: r.amount_ttc_cents == null ? null : Number(r.amount_ttc_cents),
        status,
        overdue: status === "to_pay" && r.due_date != null && r.due_date < today,
      };
    })
    // Most urgent first: overdue, then by due date; bills without one last.
    .sort((a, b) =>
      Number(b.overdue) - Number(a.overdue) ||
      Number(!a.dueDate) - Number(!b.dueDate) ||
      String(a.dueDate ?? "").localeCompare(String(b.dueDate ?? "")) ||
      a.name.localeCompare(b.name));
  const toPay = bills.filter((b) => b.status === "to_pay");
  const soon = plusDays(today, 7);
  return {
    today,
    toCheck: sum(bills.filter((b) => b.status === "to_check")),
    toPay: sum(toPay),
    overdue: sum(toPay.filter((b) => b.overdue)),
    dueSoon: sum(toPay.filter((b) => !b.overdue && b.dueDate != null && b.dueDate <= soon)),
    bills,
  };
}
