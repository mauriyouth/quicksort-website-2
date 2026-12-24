import { test } from "node:test";
import assert from "node:assert/strict";
import { agingOf, financeSummary } from "../apps/admin/server/invoicing/finance.ts";
import { outstandingBills } from "../apps/admin/server/freelancer-invoices/outstanding.ts";

const today = "2026-12-23";
const clients = [
  { id: "bnp", name: "BNP CIB" }, { id: "teamwill", name: "Teamwill" },
  { id: "edf", name: "EDF" }, { id: "mc2i", name: "MC2I" },
];
const projects = [
  { id: "p-bnp", client_id: "bnp", intermediary_client_id: "teamwill" },
  { id: "p-bnp2", client_id: "bnp", intermediary_client_id: "mc2i" },
  { id: "p-edf", client_id: "edf", intermediary_client_id: null },
];
const inv = (over) => ({ id: Math.random().toString(36), status: "finalized", source: "cra", total_ht: 1000, total_ttc: 1200, due_date: null, ...over });

test("agingOf buckets by days past due", () => {
  assert.equal(agingOf(null, today), "not_due");
  assert.equal(agingOf("2026-12-23", today), "not_due");
  assert.equal(agingOf("2026-12-22", today), "late_1_30");
  assert.equal(agingOf("2026-11-23", today), "late_1_30");
  assert.equal(agingOf("2026-11-22", today), "late_31_60");
  assert.equal(agingOf("2026-10-23", today), "late_61_plus");
});

test("this month's invoicing counts issued invoices only, in HT", () => {
  const s = financeSummary({
    today, projects, clients, toInvoice: [], toInvoiceMonth: "2026-11",
    invoices: [
      inv({ period_month: "2026-12", status: "paid", total_ht: 500 }),
      inv({ period_month: "2026-12", total_ht: 700 }),
      inv({ issue_date: "2026-12-05", total_ht: 100 }), // imported, no period: issue month
      inv({ period_month: "2026-12", status: "draft", total_ht: 900 }),
      inv({ period_month: "2026-12", status: "canceled", total_ht: 9999 }),
      inv({ period_month: "2026-11", total_ht: 300 }),
    ],
  });
  assert.deepEqual(s.invoiced, { count: 3, ht: 1300 });
  assert.deepEqual(s.drafts, { count: 1, ht: 900 });
  assert.equal(s.month, "2026-12");
});

test("unpaid invoices group by end client, intermediaries as a breakdown", () => {
  const s = financeSummary({
    today, projects, clients, toInvoice: [], toInvoiceMonth: "2026-11",
    invoices: [
      inv({ project_id: "p-bnp", billed_client_id: "teamwill", total_ttc: 1000, due_date: "2026-10-01" }),
      inv({ project_id: "p-bnp2", billed_client_id: "mc2i", total_ttc: 500, due_date: "2027-01-10" }),
      inv({ project_id: "p-edf", billed_client_id: "edf", total_ttc: 300, due_date: "2026-12-10" }),
      inv({ billed_client_id: "edf", total_ttc: 200, due_date: null }), // no project: billed client
      inv({ project_id: "p-edf", billed_client_id: "edf", status: "paid", total_ttc: 9999, due_date: "2026-01-01" }),
    ],
  });
  assert.equal(s.receivables.count, 4);
  assert.equal(s.receivables.ttc, 2000);
  assert.equal(s.receivables.overdueTtc, 1300);
  assert.deepEqual(s.receivables.buckets, { not_due: 700, late_1_30: 300, late_31_60: 0, late_61_plus: 1000 });
  const [bnp, edf] = s.receivables.clients;
  assert.equal(bnp.name, "BNP CIB");
  assert.equal(bnp.ttc, 1500);
  assert.equal(bnp.overdueTtc, 1000);
  assert.equal(bnp.daysLate, 83);
  assert.deepEqual(bnp.via.map((v) => v.name), ["Teamwill", "MC2I"]);
  assert.equal(edf.name, "EDF");
  assert.equal(edf.ttc, 500);
  assert.equal(edf.daysLate, 13);
  assert.deepEqual(edf.via, []);
});

test("to invoice splits ready rows from blocked ones", () => {
  const row = (over) => ({ status: "not_invoiced", blockers: [], amountHt: "1000", ...over });
  const s = financeSummary({
    today, projects, clients, invoices: [], toInvoiceMonth: "2026-11",
    toInvoice: [
      row({}), row({ amountHt: "500.5" }),
      row({ blockers: ["cra_not_validated"], amountHt: null }),
      row({ blockers: ["cra_not_validated", "no_rate"] }),
      row({ status: "draft" }), row({ status: "finalized" }),
    ],
  });
  assert.deepEqual(s.toInvoice.ready, { count: 2, ht: 1500.5 });
  assert.deepEqual(s.toInvoice.blocked, { count: 2, blockers: { cra_not_validated: 2, no_rate: 1 } });
  assert.equal(s.toInvoice.drafted, 1);
});

test("outstanding freelancer bills: to check, to pay, overdue, due soon", () => {
  const bill = (over) => ({ id: Math.random().toString(36), employee_id: "e1", number: "F1", issue_date: null, period_month: "2026-11-01", due_date: null,
    amount_ht_cents: 0, vat_cents: 0, amount_ttc_cents: "120000", is_credit_note: false, flags: [], review: "ok", review_note: null,
    paid_at: null, paid_by_transaction_id: null, source: "portal", created_at: "", version: 1, ...over });
  const o = outstandingBills([
    bill({ due_date: "2026-12-01" }),
    bill({ due_date: "2026-12-28", employee_id: "e2" }),
    bill({ due_date: "2027-02-01" }),
    bill({ review: "to_check", due_date: "2026-11-01" }),
    bill({ is_credit_note: true }),
    bill({ review: "rejected" }),
    bill({ paid_at: "2026-12-02" }),
  ], new Map([["e1", "Jane Doe"], ["e2", "Sam Roe"]]), today);
  assert.deepEqual(o.toPay, { count: 3, ttcCents: 360000 });
  assert.deepEqual(o.toCheck, { count: 1, ttcCents: 120000 });
  assert.deepEqual(o.overdue, { count: 1, ttcCents: 120000 });
  assert.deepEqual(o.dueSoon, { count: 1, ttcCents: 120000 });
  assert.equal(o.bills.length, 4);
  assert.equal(o.bills[0].overdue, true);
  assert.equal(o.bills[1].name, "Jane Doe"); // to check, due 2026-11-01: earliest date, not overdue
});
