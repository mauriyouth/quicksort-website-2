import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregateActuals } from "../apps/admin/src/ops/business-plan/actuals.ts";

const emp = (id, over = {}) => ({ id, contract_type: "CDI", start_date: "2025-01-01", end_date: null, planned_exit_date: null, status: "active", ...over });
const asg = (employee_id, project_id, start_date, end_date = null, over = {}) =>
  ({ id: `${employee_id}-${project_id}`, employee_id, project_id, pricing_line: "Data", allocation_pct: 100, start_date, end_date, status: "active", ...over });
const sal = (employee_id, over) => ({ id: `s-${employee_id}`, employee_id, rate_kind: "monthly", salary_monthly: null, daily_rate: null, start_date: "2025-01-01", end_date: null, ...over });

function sources(over = {}) {
  return {
    employees: [emp("a"), emp("b"), emp("f", { contract_type: "Freelance" }), emp("boss")],
    salaries: [sal("a", { salary_monthly: 4000 }), sal("b", { salary_monthly: 5000 }), sal("f", { rate_kind: "daily", daily_rate: 500 }), sal("boss", { salary_monthly: 6000 })],
    assignments: [asg("a", "p1", "2026-01-05"), asg("f", "p1", "2026-02-02"), asg("b", "p2", "2026-03-01", "2026-03-31", { status: "completed" })],
    projects: [{ id: "p1", client_id: "c1", tjm_profiles: [{ name: "Data", tjm: 700, end_date: "2027-12-31" }] }, { id: "p2", client_id: "c2", tjm_profiles: [] }],
    clients: [{ id: "c1", name: "Client 1" }, { id: "c2", name: "Client 2" }],
    extensions: [],
    invoices: [],
    cra: [],
    cjmMultiplier: 1,
    structureStaff: [{ employee_id: "boss" }],
    ...over,
  };
}

/** `n` consecutive weekdays of CRA from `start`. */
function days(employee_id, start, n, status, project_id = null) {
  const out = [];
  for (const d = new Date(`${start}T12:00:00`); out.length < n; d.setDate(d.getDate() + 1)) {
    if (d.getDay() === 0 || d.getDay() === 6) continue;
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    out.push({ employee_id, day, part: "full", status, project_id });
  }
  return out;
}

const JAN_CRA = [
  ...days("a", "2026-01-05", 10, "client_project", "p1"),
  ...days("a", "2026-01-19", 3, "internal"),
  ...days("a", "2026-01-22", 2, "paid_leave"),
];

test("salary lines carry the month's time split", () => {
  const agg = aggregateActuals(sources({ cra: JAN_CRA }), 2026, 1, new Date("2026-02-10"));
  const a = agg.salaryLines[0].find((l) => l.employeeId === "a");
  // January 2026: 21 working days (1 January is a holiday).
  assert.deepEqual(a.time, { work: 21, client: 10, internal: 3, leave: 2 });
  const b = agg.salaryLines[0].find((l) => l.employeeId === "b");
  assert.deepEqual(b.time, { work: 21, client: 0, internal: 0, leave: 0 });
});

test("internal days inside a structure period are not biz dev", () => {
  const cra = [...days("boss", "2026-01-12", 2, "internal"), ...days("boss", "2026-01-19", 2, "internal")];
  const agg = aggregateActuals(
    sources({ cra, structureStaff: [{ employee_id: "boss", start_date: "2026-01-16" }] }),
    2026, 1, new Date("2026-02-10"),
  );
  const boss = agg.salaryLines[0].find((l) => l.employeeId === "boss");
  assert.equal(boss.time.internal, 2);
});

test("invoice lines carry employee, client and freelance flag", () => {
  const invoices = [
    { id: "i1", status: "finalized", period_month: "2026-02-01", issue_date: "2026-03-01", paid_at: null, total_ht: 750, project_id: "p1", employee_id: "f" },
    { id: "i2", status: "finalized", period_month: "2026-02-01", issue_date: "2026-03-01", paid_at: null, total_ht: 100, billed_client_id: "c2" },
  ];
  const agg = aggregateActuals(sources({ invoices }), 2026, 2, new Date("2026-03-10"));
  const byId = Object.fromEntries(agg.invoiceLines[1].map((l) => [l.id, l]));
  assert.deepEqual([byId.i1.employeeId, byId.i1.clientId, byId.i1.freelance], ["f", "c1", true]);
  assert.deepEqual([byId.i2.employeeId, byId.i2.clientId, byId.i2.freelance], [null, "c2", false]);
});

test("client work: CRA days by client, freelancers without CRA by assignment", () => {
  const cra = [...JAN_CRA, ...days("f", "2026-02-03", 3, "client_project", "p1")];
  const agg = aggregateActuals(sources({ cra }), 2026, 3, new Date("2026-04-10"));
  assert.deepEqual(agg.clientWork[0], [{ employeeId: "a", clientId: "c1", client: "Client 1", days: 10, freelance: false, estimated: false }]);
  const febF = agg.clientWork[1].find((w) => w.employeeId === "f");
  assert.deepEqual(febF, { employeeId: "f", clientId: "c1", client: "Client 1", days: 3, freelance: true, estimated: false });
  // March: no CRA for f → its assignment, 22 open days at 100 %.
  const marF = agg.clientWork[2].find((w) => w.employeeId === "f");
  assert.deepEqual(marF, { employeeId: "f", clientId: "c1", client: "Client 1", days: 22, freelance: true, estimated: true });
  assert.equal(agg.clientWork[3], null);
});

test("pctBizdev is seeded from closed months", () => {
  const agg = aggregateActuals(sources({ cra: JAN_CRA }), 2026, 1, new Date("2026-02-10"));
  // a: 3 internal days; a + b: 42 working days → 7,1 % → 7 (rounded to 0,5).
  assert.equal(agg.seeds.pctBizdev, 7);
});
