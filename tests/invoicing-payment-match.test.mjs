import { test } from "node:test";
import assert from "node:assert/strict";
import { matchCredits, parisDay } from "../apps/admin/server/invoicing/payment-match.ts";

const credit = (o = {}) => ({
  id: "c1", settledAt: "2026-11-12T10:00:00Z", amountCents: 720000, currency: "EUR",
  counterparty: "Unrelated Ltd", label: "VIR", reference: null, note: null, ...o,
});
const inv = (o = {}) => ({
  id: "i1", number: "F-2026-041", status: "finalized", totalTtcCents: 720000, issueDate: "2026-10-31",
  dueDate: "2026-11-30", paidAt: null, names: ["Teamwill"], ...o,
});
const none = new Set();

test("invoice number in the label ranks reference", () => {
  const r = matchCredits(
    [credit({ label: "VIR F 2026/041 OCT", counterparty: "Teamwill" })],
    [inv({ id: "n", number: "G-9999", dueDate: "2026-10-01" }), inv({ id: "ref" })],
    none,
  );
  assert.deepEqual(r.matched[0].candidates, [
    { invoiceId: "ref", why: "reference" },
    { invoiceId: "n", why: "name" },
  ]);
});

test("numbers shorter than 4 characters never rank reference", () => {
  let r = matchCredits([credit({ label: "VIR 12", counterparty: "Teamwill" })], [inv({ number: "12" })], none);
  assert.equal(r.matched[0].candidates[0].why, "name");
  r = matchCredits([credit({ label: "VIR 12" })], [inv({ number: "12" })], none);
  assert.equal(r.matched[0].candidates[0].why, "amount");
});

test("counterparty matching any payer name ranks name", () => {
  const r = matchCredits([credit({ counterparty: "TEAMWILL SAS" })], [inv({ names: ["BNP Paribas", "Teamwill"] })], none);
  assert.equal(r.matched[0].candidates[0].why, "name");
});

test("amount must match to the cent", () => {
  const r = matchCredits([credit({ amountCents: 720001 })], [inv()], none);
  assert.equal(r.matched.length, 0);
  assert.equal(r.unmatched.length, 1);
});

test("invoice issued more than 7 days after the credit is not a candidate", () => {
  let r = matchCredits([credit()], [inv({ issueDate: "2026-11-20" })], none);
  assert.equal(r.unmatched.length, 1);
  r = matchCredits([credit()], [inv({ issueDate: "2026-11-19" })], none);
  assert.equal(r.matched.length, 1);
});

test("Paris day is used", () => {
  assert.equal(parisDay("2026-10-31T23:30:00Z"), "2026-11-01");
  const r = matchCredits([credit({ settledAt: "2026-10-31T23:30:00Z" })], [inv({ issueDate: "2026-11-08" })], none);
  assert.equal(r.matched.length, 1);
});

test("oldest due date first within a rank, null last", () => {
  const r = matchCredits([credit()], [
    inv({ id: "nov", dueDate: "2026-11-30" }), inv({ id: "nul", dueDate: null }), inv({ id: "oct", dueDate: "2026-10-31" }),
  ], none);
  assert.deepEqual(r.matched[0].candidates.map((c) => c.invoiceId), ["oct", "nov", "nul"]);
});

test("an invoice is the top suggestion of only one credit, oldest credit first", () => {
  const r = matchCredits(
    [credit({ id: "late", settledAt: "2026-11-12T10:00:00Z" }), credit({ id: "early", settledAt: "2026-11-05T10:00:00Z" })],
    [inv()], none,
  );
  assert.deepEqual(r.matched.map((m) => m.credit.id), ["late", "early"]);
  assert.equal(r.matched[1].candidates[0].invoiceId, "i1");
  assert.deepEqual(r.matched[0].candidates, [{ invoiceId: "i1", why: "amount" }]);
});

test("unclaimed candidates come before claimed ones", () => {
  const r = matchCredits(
    [credit({ id: "a", settledAt: "2026-11-05T10:00:00Z" }), credit({ id: "b", settledAt: "2026-11-12T10:00:00Z" })],
    [inv({ id: "x", dueDate: "2026-10-01" }), inv({ id: "y", dueDate: "2026-11-01" })], none,
  );
  const byId = Object.fromEntries(r.matched.map((m) => [m.credit.id, m.candidates.map((c) => c.invoiceId)]));
  assert.deepEqual(byId, { a: ["x", "y"], b: ["y", "x"] });
});

test("used credits are dropped", () => {
  const r = matchCredits([credit()], [inv()], new Set(["c1"]));
  assert.deepEqual(r, { matched: [], unmatched: [] });
});

test("only finalized invoices are candidates", () => {
  const r = matchCredits([credit()], [inv({ status: "paid", paidAt: "2026-11-30" })], none);
  assert.equal(r.matched.length, 0);
});

test("credit already paid by hand is hidden", () => {
  const paid = (o = {}) => inv({ id: "p", status: "paid", paidAt: "2026-11-09", ...o });
  assert.deepEqual(matchCredits([credit()], [paid()], none), { matched: [], unmatched: [] });
  // One credit, two paid invoices of that amount: the credit explains one of them, so it is hidden.
  assert.deepEqual(matchCredits([credit()], [paid(), paid({ id: "p2" })], none), { matched: [], unmatched: [] });
  assert.equal(matchCredits([credit()], [paid({ paidAt: "2026-11-06" })], none).unmatched.length, 1);
  assert.deepEqual(matchCredits([credit()], [paid({ paidAt: "2026-11-17" })], none), { matched: [], unmatched: [] });
});

test("a credit Qonto already paid an invoice with is hidden even when an open invoice has its amount", () => {
  // Real case, 16 Oct: Qonto marked F-2026-70 paid at the transfer's exact settlement time.
  const c = credit({ settledAt: "2026-10-16T03:08:38.710Z" });
  const open = inv({ id: "open", issueDate: "2026-10-04" });
  const paid = inv({ id: "paid", status: "paid", paidAt: "2026-10-16T03:08:38+00:00" });
  assert.deepEqual(matchCredits([c], [open, paid], none), { matched: [], unmatched: [] });
});

test("same-amount credits pair one-to-one with paid invoices, closest payment time first", () => {
  const a = credit({ id: "a", settledAt: "2026-10-16T03:08:38.710Z" });
  const b = credit({ id: "b", settledAt: "2026-10-16T03:08:42.200Z" });
  const open = inv({ id: "open", issueDate: "2026-10-04" });
  const pa = inv({ id: "pa", status: "paid", paidAt: "2026-10-16T03:08:38+00:00" });
  const pb = inv({ id: "pb", status: "paid", paidAt: "2026-10-16T03:08:42+00:00" });
  assert.deepEqual(matchCredits([a, b], [open, pa, pb], none), { matched: [], unmatched: [] });
  // Only one paid invoice: it pairs with the credit settled at its exact time; the other credit stays.
  const r = matchCredits([a, b], [open, pb], none);
  assert.deepEqual(r.matched.map((m) => [m.credit.id, m.candidates[0].invoiceId]), [["a", "open"]]);
});

test("a paid invoice already linked to a payment by the button is not paired again", () => {
  const c = credit({ id: "c", settledAt: "2026-11-16T04:14:17Z" });
  const linked = inv({ id: "linked", status: "paid", paidAt: "2026-11-16" });
  assert.equal(matchCredits([c], [linked], none, new Set(["linked"])).unmatched.length, 1);
});

test("claiming goes by rank first: a reference beats an older amount-only credit", () => {
  const r = matchCredits(
    [
      credit({ id: "A", settledAt: "2026-11-05T10:00:00Z", amountCents: 120000, label: "VIR SALARY" }),
      credit({ id: "B", settledAt: "2026-11-12T10:00:00Z", amountCents: 120000, label: "VIR F-2026-041" }),
    ],
    [
      inv({ id: "X", number: "F-2026-041", totalTtcCents: 120000, dueDate: "2026-10-01" }),
      inv({ id: "Y", number: "F-2026-077", totalTtcCents: 120000, dueDate: "2026-11-01" }),
    ],
    none,
  );
  const byId = Object.fromEntries(r.matched.map((m) => [m.credit.id, m]));
  assert.equal(byId.B.candidates[0].invoiceId, "X");
  assert.equal(byId.B.candidates[0].why, "reference");
  assert.equal(byId.A.candidates[0].invoiceId, "Y");
  assert.deepEqual(byId.A.candidates.map((c) => c.invoiceId), ["Y", "X"]);
  assert.equal(byId.A.topClaimed, false);
  assert.equal(byId.B.topClaimed, false);
});

test("a credit whose candidates are all claimed by others has no top suggestion", () => {
  const r = matchCredits(
    [credit({ id: "late", settledAt: "2026-11-12T10:00:00Z" }), credit({ id: "early", settledAt: "2026-11-05T10:00:00Z" })],
    [inv()], none,
  );
  const byId = Object.fromEntries(r.matched.map((m) => [m.credit.id, m]));
  assert.equal(byId.early.topClaimed, false);
  assert.equal(byId.late.topClaimed, true);
  assert.deepEqual(byId.late.candidates, [{ invoiceId: "i1", why: "amount" }]);
});

test("reference must not run into a following digit", () => {
  let r = matchCredits([credit({ label: "VIR F202610" })], [inv({ number: "F20261" })], none);
  assert.equal(r.matched[0].candidates[0].why, "amount");
  r = matchCredits([credit({ label: "VIR 12026041" })], [inv({ number: "2026041" })], none);
  assert.equal(r.matched[0].candidates[0].why, "amount");
  r = matchCredits([credit({ label: "VIR F20261 OCT" })], [inv({ number: "F20261" })], none);
  assert.equal(r.matched[0].candidates[0].why, "reference");
  r = matchCredits([credit({ label: "REF:F-2026-041." })], [inv()], none);
  assert.equal(r.matched[0].candidates[0].why, "reference");
});
