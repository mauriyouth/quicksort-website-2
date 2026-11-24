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
  assert.deepEqual(agg.clientWork[0], [{ employeeId: "a", clientId: "c1", client: "Client 1", days: 10, freelance: false, estimated: false, via: null }]);
  const febF = agg.clientWork[1].find((w) => w.employeeId === "f");
  assert.deepEqual(febF, { employeeId: "f", clientId: "c1", client: "Client 1", days: 3, freelance: true, estimated: false, via: null });
  // March: no CRA for f → its assignment, 22 open days at 100 %.
  const marF = agg.clientWork[2].find((w) => w.employeeId === "f");
  assert.deepEqual(marF, { employeeId: "f", clientId: "c1", client: "Client 1", days: 22, freelance: true, estimated: true, via: null });
  assert.equal(agg.clientWork[3], null);
});

test("pctBizdev is seeded from closed months", () => {
  const agg = aggregateActuals(sources({ cra: JAN_CRA }), 2026, 1, new Date("2026-02-10"));
  // a: 3 internal days; a + b: 42 working days → 7,1 % → 7 (rounded to 0,5).
  assert.equal(agg.seeds.pctBizdev, 7);
});

/* ── Task 2: margin cascade ─────────────────────────────────────────── */

import { computePlan, DEFAULT_HYPOTHESES } from "../apps/admin/src/ops/business-plan/model.ts";
import { socialCharges } from "../apps/admin/src/ops/business-plan/actuals.ts";
import { computePl, personMonths, plRows, splitClosed, splitForecast, splitPeople } from "../apps/admin/src/ops/business-plan/pl.ts";

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg ?? ""} ${a} ≠ ${b}`);
const H = { ...DEFAULT_HYPOTHESES, fAmort: 800 };
const forecastMonths = () =>
  Array.from({ length: 12 }, (_, i) => ({ actual: null, ventes: i % 3 === 0 ? 2 : 1, departs: i % 4 === 0 ? 1 : 0, structure: 30000 }));

test("P&L reconciles with Plan every month (all forecast)", () => {
  const plan = computePlan(H, forecastMonths(), 18, 2026);
  const pl = computePl(plan, H, Array(12).fill(null));
  pl.series.ebc.forEach((v, m) => near(v, plan.series.eb[m] - plan.series.da[m], `month ${m}`));
  near(pl.totals.ebc, plan.totals.ex);
});

test("P&L reconciles on closed months built from aggregateActuals", () => {
  const cra = [...JAN_CRA, ...days("f", "2026-02-03", 3, "client_project", "p1"), ...days("b", "2026-02-02", 4, "internal")];
  const invoices = [{ id: "i1", status: "finalized", period_month: "2026-01-01", issue_date: "2026-02-01", paid_at: null, total_ht: 7000, project_id: "p1", employee_id: "a" }];
  const agg = aggregateActuals(sources({ cra, invoices }), 2026, 2, new Date("2026-03-10"));
  const months = agg.months.map((actual, m) => ({
    actual, ventes: 1, departs: 0, structure: agg.structure[m],
    cotConsultants: agg.salaryLines[m] ? socialCharges(agg.salaryLines[m], H) : undefined,
    cotStructure: socialCharges(agg.structureLines[m], H),
  }));
  const plan = computePlan(H, months, 2, 2026);
  const pl = computePl(plan, H, agg.salaryLines.map((l) => (l ? personMonths(l, H) : null)));
  const S = plan.series;
  // Closed months leave out the hypothesis costs (no Qonto here: fixed charges too), except the president.
  const hyp = (m) => S.fac[m] + S.pic[m] + S.ch[m] + S.fl[m] + S.fo[m] + S.fm[m] + S.fh[m] + S.fdp[m] + S.fd[m];
  pl.series.ebc.forEach((v, m) => near(v, pl.actual[m] ? S.eb[m] + hyp(m) : S.eb[m] - S.da[m], `month ${m}`));
  assert.deepEqual(pl.actual.slice(0, 3), [true, true, false]);
  // January: a has 10 prod days and 3 biz dev days, b none.
  assert.equal(pl.series.dProd[0], 10);
  assert.equal(pl.series.dBiz[0], 3);
});

test("time split: CJM on the forfait, leave days to the leave line", () => {
  // 21 working days, forfait 20 days a month → CJM = 2000 / 20.
  const s = splitClosed([{ employeeId: "a", weight: 2000, time: { work: 21, client: 10, internal: 3, leave: 2 } }], 0, 21, 20);
  near(s.cjmByEmployee.a, 100);
  near(s.prod, 1000); near(s.bizdev, 300); near(s.bench, 600); near(s.conges, 100);
  assert.deepEqual([s.dProd, s.dBizdev, s.dBench], [10, 3, 6]);
});

test("the CJM does not move with leave or the month's length", () => {
  const cjm = (work, leave, monthJo) =>
    splitClosed([{ employeeId: "a", weight: 5500, time: { work, client: work - leave, internal: 0, leave } }], 0, monthJo, 218 / 12).cjmByEmployee.a;
  near(cjm(22, 0, 22), cjm(22, 10, 22));
  near(cjm(22, 0, 22), cjm(19, 0, 19));
  near(cjm(22, 0, 22), 5500 / (218 / 12));
});

test("a month fully on leave goes to the leave line", () => {
  const s = splitClosed([{ employeeId: "a", weight: 500, time: { work: 20, client: 0, internal: 0, leave: 20 } }], 0, 20, 20);
  assert.deepEqual([s.prod, s.bizdev, s.bench], [0, 0, 0]);
  near(s.conges, 500);
  near(s.cjmByEmployee.a, 25);
});

test("missing CRA days fall into bench", () => {
  const s = splitClosed([{ employeeId: "a", weight: 2000, time: { work: 20, client: 5, internal: 0, leave: 0 } }], 0, 20, 20);
  near(s.bench, 1500);
});

test("cp provision goes to the leave line", () => {
  const s = splitClosed([{ employeeId: "a", weight: 1000, time: { work: 10, client: 5, internal: 0, leave: 0 } }], 100, 10, 10);
  near(s.prod, 500); near(s.bench, 500); near(s.conges, 100);
  near(s.cjmByEmployee.a, 100);
});

test("forecast biz dev is capped by availability", () => {
  const s = splitForecast(3000, 0, 20, 20, 18, 2, 50, 20);
  assert.equal(s.dBizdev, 0); assert.equal(s.dBench, 0); near(s.prod, 2700); near(s.conges, 300);
  const t = splitForecast(2000, 50, 20, 20, 10, 0, 10, 20);
  assert.deepEqual([t.dProd, t.dBizdev, t.dBench], [10, 2, 8]);
  near(t.prod, 1000); near(t.bizdev, 200); near(t.bench, 800); near(t.conges, 50);
});

test("P&L rows: order and labels", () => {
  const plan = computePlan(H, forecastMonths(), 18, 2026);
  const labels = plRows(computePl(plan, H, Array(12).fill(null))).map((r) => r.label);
  assert.deepEqual(labels.slice(0, 3), ["Chiffre d’affaires", "Coûts directs (DC)", "Temps collaborateurs en prod"]);
  for (const l of ["Marge de production", "Coûts indirects (IDC)", "Marge brute", "Business development (BDC)", "Coûts de structure (SFC)", "EBITDA cash"])
    assert.ok(labels.includes(l), l);
});

/* ── Task 3: production margin by client ────────────────────────────── */

import { clientMargins } from "../apps/admin/src/ops/business-plan/pl.ts";

/** Plan + P&L + client margins over the fixture, `closed` months closed. */
function marginsOf(over, closed) {
  const agg = aggregateActuals(sources(over), 2026, closed, new Date(2026, closed, 10));
  const months = agg.months.map((actual, m) => ({
    actual, ventes: 0, departs: 0, structure: agg.structure[m],
    cotConsultants: agg.salaryLines[m] ? socialCharges(agg.salaryLines[m], H) : undefined,
    cotStructure: socialCharges(agg.structureLines[m], H),
  }));
  const plan = computePlan(H, months, 2, 2026);
  const pl = computePl(plan, H, agg.salaryLines.map((l) => (l ? personMonths(l, H) : null)));
  const idx = [...Array(closed).keys()];
  const margins = clientMargins({
    invoices: idx.map((m) => agg.invoiceLines[m]),
    freelances: idx.map((m) => agg.freelanceLines[m]),
    work: idx.map((m) => agg.clientWork[m]),
    cjm: idx.map((m) => pl.cjm[m]),
  });
  return { agg, pl, margins, idx };
}
const inv = (id, period, amount, over = {}) => ({ id, status: "finalized", period_month: period, issue_date: period, paid_at: null, total_ht: amount, ...over });

test("client margins split interne / externe and sum to the cascade", () => {
  const cra = [...JAN_CRA, ...days("f", "2026-02-03", 3, "client_project", "p1"), ...days("a", "2026-02-02", 15, "client_project", "p1")];
  const invoices = [
    inv("i1", "2026-01-01", 7000, { project_id: "p1", employee_id: "a" }),
    inv("i2", "2026-02-01", 2100, { project_id: "p1", employee_id: "f" }),
    inv("i3", "2026-02-01", 10500, { project_id: "p1", employee_id: "a" }),
  ];
  const { pl, margins, idx } = marginsOf({ cra, invoices }, 2);
  assert.equal(margins.months, 2);
  const c1 = margins.rows.find((r) => r.clientId === "c1");
  assert.equal(c1.interne.ca, 17500); assert.equal(c1.externe.ca, 2100);
  assert.equal(c1.interne.days, 25); assert.equal(c1.externe.days, 3);
  near(c1.externe.cost, 1500); // 3 CRA days × 500
  near(margins.total.total.ca, idx.reduce((t, m) => t + pl.series.ca[m], 0));
  near(margins.total.total.cost, idx.reduce((t, m) => t + pl.series.tProd[m] + pl.series.free[m], 0));
});

test("a worked client without invoice keeps its row with a negative margin", () => {
  const cra = days("a", "2026-01-05", 10, "client_project", "p2");
  const { margins, pl } = marginsOf({ cra }, 1);
  const c2 = margins.rows.find((r) => r.clientId === "c2");
  assert.equal(c2.total.ca, 0);
  assert.equal(c2.interne.days, 10);
  near(c2.interne.cost, pl.series.tProd[0]);
  assert.ok(c2.total.ca - c2.total.cost < 0);
});

test("freelancer costed without CRA goes to its assignment's client", () => {
  const { margins, pl } = marginsOf({}, 3); // f: no CRA, staffed on p1 from February
  const c1 = margins.rows.find((r) => r.clientId === "c1");
  near(c1.externe.cost, pl.series.free[1] + pl.series.free[2]);
  assert.ok(c1.externe.days > 0);
});

test("invoices without employee go to 'Non affecté'", () => {
  const { margins } = marginsOf({ invoices: [inv("i9", "2026-01-01", 1200, { billed_client_id: "c2" })] }, 1);
  const c2 = margins.rows.find((r) => r.clientId === "c2");
  assert.equal(c2.nonAffecte, 1200);
  assert.equal(c2.total.ca, 1200);
  assert.equal(c2.interne.ca + c2.externe.ca, 0);
});

test("unknown client is kept and listed last", () => {
  const invoices = [inv("i1", "2026-01-01", 300), inv("i2", "2026-01-01", 5000, { project_id: "p1", employee_id: "a" })];
  const cra = days("a", "2026-01-05", 2, "client_project"); // no project
  const { margins } = marginsOf({ invoices, cra }, 1);
  const last = margins.rows[margins.rows.length - 1];
  assert.equal(last.clientId, null);
  assert.equal(last.client, "Client inconnu");
  assert.equal(last.nonAffecte, 300);
  assert.equal(last.interne.days, 2);
});

/* ── Task 5: Excel export ───────────────────────────────────────────── */

test("businessPlanXlsx adds a P&L sheet with the cascade and the client margins", async () => {
  const { businessPlanXlsx } = await import("../apps/admin/src/ops/business-plan/export-xlsx.ts");
  const { unzipSync, strFromU8 } = await import("../apps/admin/node_modules/fflate/esm/index.mjs");
  const cra = [...JAN_CRA, ...days("a", "2026-02-02", 15, "client_project", "p1")];
  const invoices = [inv("i1", "2026-01-01", 7000, { project_id: "p1", employee_id: "a" })];
  const { pl, margins } = marginsOf({ cra, invoices }, 2);
  const plan = computePlan(H, forecastMonths(), 18, 2026);
  const files = unzipSync(businessPlanXlsx([{ year: 2026, plan, h: H, pl, margins }], [{ title: "Activité", fields: [{ key: "tjm", label: "TJM", unit: "€" }] }]));
  const names = [...strFromU8(files["xl/workbook.xml"]).matchAll(/name="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(names, ["Synthèse", "Business plan 2026", "P&amp;L 2026", "Hypothèses"]);
  const sheet = strFromU8(files["xl/worksheets/sheet3.xml"]);
  assert.match(sheet, /EBITDA cash/);
  assert.match(sheet, /Marge de production par client · 2 mois/);
  assert.match(sheet, /Client 1/);
  assert.ok(sheet.includes(`<v>${pl.totals.ebc}</v>`), "EBITDA cash total exported as a number");
});

/* ── Final review fixes ─────────────────────────────────────────────── */

test("client + internal days beyond availability: the month still adds up to the cost", () => {
  // Structure-period share or client days on a weekend: client 17 > work 21 − leave 5.
  const s = splitClosed([{ employeeId: "a", weight: 6000, time: { work: 21, client: 17, internal: 0, leave: 5 } }], 300, 21, 20);
  near(s.prod + s.bench + s.bizdev + s.conges, 6300);
  near(s.prod, 5100);
  near(s.cjmByEmployee.a * 17, s.prod, "client table cost = prod");
  const t = splitClosed([{ employeeId: "a", weight: 1000, time: { work: 10, client: 6, internal: 4, leave: 2 } }], 0, 10, 10);
  near(t.prod + t.bizdev + t.bench + t.conges, 1000);
  near(t.prod, 600); near(t.bizdev, 400);
});

test("an invoice billed to an intermediary counts for the project's end client", () => {
  const clients = [{ id: "c1", name: "BNP" }, { id: "c2", name: "Client 2" }, { id: "t", name: "Teamwill" }, { id: "s", name: "Softeam" }];
  const cra = days("a", "2026-01-05", 10, "client_project", "p1");
  const invoices = [
    inv("i1", "2026-01-01", 4000, { project_id: "p1", employee_id: "a", billed_client_id: "t" }),
    inv("i2", "2026-01-01", 3000, { project_id: "p1", employee_id: "a", billed_client_id: "s" }),
  ];
  const { margins } = marginsOf({ clients, cra, invoices }, 1);
  assert.deepEqual(margins.rows.map((r) => r.client), ["BNP"]);
  const bnp = margins.rows[0];
  assert.equal(bnp.interne.ca, 7000);
  assert.equal(bnp.interne.days, 10);
  assert.deepEqual(bnp.via, ["Softeam", "Teamwill"]);
});

test("client margins break down by intermediary: revenue and cost follow the project's intermediary", () => {
  const clients = [{ id: "c1", name: "BNP" }, { id: "c2", name: "Client 2" }, { id: "t", name: "Teamwill" }, { id: "s", name: "Softeam" }];
  const projects = [
    { id: "p1", client_id: "c1", tjm_profiles: [] },
    { id: "p3", client_id: "c1", tjm_profiles: [] },
    { id: "p4", client_id: "c1", tjm_profiles: [] },
    { id: "p2", client_id: "c2", tjm_profiles: [] },
  ];
  const assignments = [asg("a", "p1", "2026-01-01"), asg("b", "p3", "2026-01-01"), asg("f", "p4", "2026-01-01")];
  const cra = [
    ...days("a", "2026-01-05", 10, "client_project", "p1"),
    ...days("b", "2026-01-05", 8, "client_project", "p3"),
    ...days("f", "2026-01-05", 4, "client_project", "p4"),
  ];
  const invoices = [
    inv("i1", "2026-01-01", 7000, { project_id: "p1", employee_id: "a", billed_client_id: "t" }),
    inv("i2", "2026-01-01", 5600, { project_id: "p3", employee_id: "b", billed_client_id: "s" }),
    inv("i3", "2026-01-01", 2800, { project_id: "p4", employee_id: "f" }),
  ];
  const projectIntermediary = { p1: "t", p3: "s" };
  const { margins } = marginsOf({ clients, projects, assignments, cra, invoices, projectIntermediary }, 1);
  const bnp = margins.rows.find((r) => r.client === "BNP");
  assert.deepEqual(bnp.channels.map((c) => c.via), [null, "Softeam", "Teamwill"]);
  const by = Object.fromEntries(bnp.channels.map((c) => [c.via ?? "direct", c]));
  assert.equal(by.Teamwill.interne.ca, 7000); assert.equal(by.Teamwill.interne.days, 10);
  assert.equal(by.Softeam.interne.ca, 5600); assert.equal(by.Softeam.interne.days, 8);
  assert.equal(by.direct.externe.ca, 2800); assert.equal(by.direct.externe.days, 4);
  // Channels add up to the client's row.
  for (const k of ["ca", "cost", "days"])
    near(bnp.channels.reduce((t, c) => t + c.total[k], 0), bnp.total[k], k);
  assert.ok(by.Teamwill.interne.cost > 0 && by.Softeam.interne.cost > 0);
});

test("per-person split (drill-down) adds up to the month's split", () => {
  const people = [
    { employeeId: "a", weight: 1900, time: { work: 21, client: 10, internal: 3, leave: 2 } },
    { employeeId: "b", weight: 500, time: { work: 20, client: 0, internal: 0, leave: 20 } },
    { employeeId: "c", weight: 6000, time: { work: 21, client: 17, internal: 0, leave: 5 } },
  ];
  const rows = splitPeople(people, 21, 20);
  const s = splitClosed(people, 300, 21, 20);
  const tot = (k) => rows.reduce((t, r) => t + r[k], 0);
  near(tot("prod"), s.prod); near(tot("bench"), s.bench); near(tot("bizdev"), s.bizdev); near(tot("conges") + 300, s.conges);
  near(tot("dProd"), s.dProd); near(tot("dBench"), s.dBench); near(tot("dBizdev"), s.dBizdev);
  for (const r of rows) near(r.cjm, s.cjmByEmployee[r.employeeId], r.employeeId);
  const a = rows.find((r) => r.employeeId === "a");
  near(a.prod, a.cjm * a.dProd, "prod = CJM × client days");
  assert.equal(a.avail, 19);
});

/* ── CJM smoothed on the forfait ────────────────────────────────────── */

test("arrival mid-month: salary prorated on presence, CJM unchanged", () => {
  // January 2026: 21 working days; arrival on Friday 16 → 11 working days present.
  const employees = [...sources().employees, emp("n", { start_date: "2026-01-16" })];
  const salaries = [...sources().salaries, sal("n", { salary_monthly: 4200, start_date: "2026-01-16" })];
  const agg = aggregateActuals(sources({ employees, salaries }), 2026, 1, new Date("2026-02-10"));
  const n = agg.salaryLines[0].find((l) => l.employeeId === "n");
  assert.equal(n.time.work, 11);
  near(n.cost, (4200 * 11) / 21);
  const [r] = splitPeople([{ employeeId: "n", weight: n.cost, time: n.time }], 21, 218 / 12);
  near(r.cjm, 4200 / (218 / 12));
});

test("forecast CJM indicator is the same every month at constant headcount", () => {
  const months = Array.from({ length: 12 }, () => ({ actual: null, ventes: 0, departs: 0, structure: 30000 }));
  const plan = computePlan(H, months, 10, 2026);
  for (const v of plan.series.cjm) near(v, plan.series.cjm[0]);
  near(plan.totals.cjm, plan.series.cjm[0]);
});

test("P&L has a leave line in indirect costs", () => {
  const plan = computePlan(H, forecastMonths(), 18, 2026);
  const pl = computePl(plan, H, Array(12).fill(null));
  const labels = plRows(pl).map((r) => r.label);
  assert.equal(labels[labels.indexOf("Temps collaborateurs en bench") + 1], "Congés et provision CP");
  pl.series.idc.forEach((v, m) => near(v, pl.series.tBench[m] + pl.series.tConges[m]));
});

test("exit mid-month: salary prorated, CJM unchanged, gone the month after", () => {
  // October 2026: 22 working days; planned exit Friday 16 → 12 working days present.
  const employees = [...sources().employees, emp("m", { planned_exit_date: "2026-10-16" })];
  const salaries = [...sources().salaries, sal("m", { salary_monthly: 4400 })];
  const agg = aggregateActuals(sources({ employees, salaries }), 2026, 11, new Date("2026-12-10"));
  const m = agg.salaryLines[9].find((l) => l.employeeId === "m");
  assert.equal(m.time.work, 12);
  near(m.cost, (4400 * 12) / 22);
  const [r] = splitPeople([{ employeeId: "m", weight: m.cost, time: m.time }], 22, 218 / 12);
  near(r.cjm, 4400 / (218 / 12));
  assert.equal(agg.salaryLines[10].find((l) => l.employeeId === "m"), undefined);
});

test("revenueByEmployee: the month's invoices by consultant, unassigned ones left out", async () => {
  const { revenueByEmployee } = await import("../apps/admin/src/ops/business-plan/pl.ts");
  const invoices = [
    inv("i1", "2026-01-01", 7000, { project_id: "p1", employee_id: "a" }),
    inv("i2", "2026-01-01", 500, { project_id: "p1", employee_id: "a" }),
    inv("i3", "2026-01-01", 2100, { project_id: "p1", employee_id: "f" }),
    inv("i4", "2026-01-01", 900, { billed_client_id: "c2" }),
  ];
  const agg = aggregateActuals(sources({ invoices }), 2026, 1, new Date("2026-02-10"));
  assert.deepEqual(revenueByEmployee(agg.invoiceLines[0]), { a: 7500, f: 2100 });
  assert.deepEqual(revenueByEmployee(null), {});
});

test("P&L closed months: hypothesis costs left out, Qonto fixed charges kept", () => {
  const Hx = { ...H, commFactor: 2, fPresident: 9000, fAmort: 800 };
  const actual = { cons: 2, ca: 20000, free: 0, sal: 8000, inter: 0, ventes: 1, departs: 0, enc: 0 };
  const fixed = { loyer: 1200, outils: 300, marketing: 0, honoraires: 500, deplacements: 90, divers: 10 };
  const months = Array.from({ length: 12 }, (_, i) => ({
    actual: i < 2 ? actual : null, fixed: i === 0 ? fixed : undefined, ventes: 1, departs: 0, structure: 5000,
  }));
  const pl = computePl(computePlan(Hx, months, 2, 2026), Hx, Array(12).fill(null));
  const S = pl.series;
  for (const m of [0, 1]) for (const k of ["fac", "pic", "ch", "da"]) assert.equal(S[k][m], 0, `${k} month ${m}`);
  // The president is outside payroll: the hypothesis applies on closed months too.
  assert.deepEqual([S.fpr[0], S.fpr[1]], [9000, 9000]);
  // January: real fixed charges from Qonto; February: none known, so none.
  assert.deepEqual([S.fl[0], S.fo[0], S.fh[0], S.fdp[0], S.fd[0]], [1200, 300, 500, 90, 10]);
  assert.deepEqual([S.fl[1], S.fo[1], S.fh[1], S.fdp[1], S.fd[1], S.fm[1]], [0, 0, 0, 0, 0, 0]);
  // Forecast months keep the hypotheses.
  assert.equal(S.fpr[2], 9000); assert.equal(S.da[2], 800); assert.equal(S.fl[2], Hx.fLoyer);
  assert.ok(S.fac[2] > 0 && S.pic[2] > 0);
});
