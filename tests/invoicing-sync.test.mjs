import { test } from "node:test";
import assert from "node:assert/strict";
import { autoLinkProject, reconcile } from "../apps/admin/server/invoicing/sync.ts";

const proj = (id, over = {}) => ({ id, pricing_model: "regie", client_id: "c1", intermediary_client_id: null, start_date: "2026-01-01", end_date: null, extension_end_dates: [], ...over });
const remote = (over = {}) => ({
  id: "r1", number: "F-1", status: "finalized", clientId: "q1", clientEmails: [],
  issueDate: "2026-11-05", dueDate: "2026-12-05", periodStart: "2026-11-01", periodEnd: "2026-11-30",
  currency: "EUR", totalHt: "100.00", totalVat: "20.00", totalTtc: "120.00",
  paidAt: null, finalizedAt: null, invoiceUrl: null, purchaseOrder: "", lines: [], ...over,
});
const links = [{ client_id: "c1", provider_client_id: "q1" }];

test("auto-links when exactly one active project", () => {
  assert.equal(autoLinkProject(remote(), { clientLinks: links, projects: [proj("p1")] }), "p1");
});

test("leaves unassigned when two active projects", () => {
  assert.equal(autoLinkProject(remote(), { clientLinks: links, projects: [proj("p1"), proj("p2")] }), null);
  const ctx = { clientLinks: links, projects: [proj("p1"), proj("p2")] };
  const { inserts } = reconcile([], [remote()], ctx);
  assert.equal(inserts[0].project_id, null);
});

test("update keeps manual assignment", () => {
  const ctx = { clientLinks: links, projects: [proj("p1")] };
  const { updates, inserts } = reconcile([{ id: "x", provider_invoice_id: "r1", status: "finalized", project_id: "p2" }], [remote({ status: "paid" })], ctx);
  assert.equal(inserts.length, 0);
  assert.equal(updates[0].patch.status, "paid");
  assert.ok(!("project_id" in updates[0].patch));
});

test("draft deleted remotely is removed", () => {
  const ctx = { clientLinks: links, projects: [] };
  const r = reconcile([
    { id: "d1", provider_invoice_id: "gone", status: "draft", project_id: null },
    { id: "f1", provider_invoice_id: "gone2", status: "finalized", project_id: null },
  ], [], ctx);
  assert.deepEqual(r.removedDraftIds, ["d1"]);
});

const line = (title) => ({ title, description: "", quantity: "1", unit: "jour", unitPrice: "100.00", vatRate: "0.2" });

test("line title containing the project title wins over the date rule", () => {
  const ctx = { clientLinks: links, projects: [proj("p1", { title: "Data Platform" }), proj("p2", { title: "Other" })] };
  assert.equal(autoLinkProject(remote({ lines: [line("Mission data platform – Octobre 2026")] }), ctx), "p1");
});

test("title match ignores case, accents and extra spaces", () => {
  const ctx = { clientLinks: links, projects: [proj("p1", { title: "Équipe  Paiement" }), proj("p2", { title: "Other" })] };
  assert.equal(autoLinkProject(remote({ lines: [line("MISSION EQUIPE PAIEMENT")] }), ctx), "p1");
});

test("longest matching title wins, an exact tie stays unassigned", () => {
  const longest = { clientLinks: links, projects: [proj("p1", { title: "Data" }), proj("p2", { title: "Data Platform" })] };
  assert.equal(autoLinkProject(remote({ lines: [line("Data Platform - Octobre")] }), longest), "p2");
  const tie = { clientLinks: links, projects: [proj("p1", { title: "Data" }), proj("p2", { title: "data" })] };
  assert.equal(autoLinkProject(remote({ lines: [line("Data - Octobre")] }), tie), null);
});

test("linked client restricts title matches to its projects, including as intermediary", () => {
  const ctx = { clientLinks: links, projects: [
    proj("other", { title: "Data Platform", client_id: "c2", pricing_model: "forfait" }),
    proj("via", { title: "Data Platform", client_id: "c9", intermediary_client_id: "c1", pricing_model: "forfait" }),
  ] };
  assert.equal(autoLinkProject(remote({ lines: [line("Data Platform")] }), ctx), "via");
});

test("a line titled with an unknown project reference is not linked by date", () => {
  const ctx = { clientLinks: links, projects: [proj("p1", { title: "TWCF2025QSMB1025" })] };
  assert.equal(autoLinkProject(remote({ lines: [line("TWCF2025QSFXD1025")] }), ctx), null);
  assert.equal(autoLinkProject(remote({ lines: [line("Mission conseil")] }), ctx), "p1");
});

test("unlinked client matches on title alone", () => {
  const ctx = { clientLinks: [], projects: [proj("p1", { title: "Data Platform", client_id: "c2" })] };
  assert.equal(autoLinkProject(remote({ lines: [line("Data Platform")] }), ctx), "p1");
});

test("sync links already imported unassigned invoices, never ignored or assigned ones", () => {
  const ctx = { clientLinks: links, projects: [proj("p1", { title: "Data Platform" }), proj("p2", { title: "Other" })] };
  const r = remote({ lines: [line("Data Platform")] });
  const row = (id, over) => ({ id, provider_invoice_id: "r1", status: "finalized", project_id: null, source: "imported", ignored: false, ...over });
  assert.equal(reconcile([row("a")], [r], ctx).updates[0].patch.project_id, "p1");
  assert.ok(!("project_id" in reconcile([row("b", { ignored: true })], [r], ctx).updates[0].patch));
  assert.ok(!("project_id" in reconcile([row("c", { project_id: "p2" })], [r], ctx).updates[0].patch));
  assert.ok(!("project_id" in reconcile([row("d", { source: "cra" })], [r], ctx).updates[0].patch));
});

test("a paid invoice with no remote payment date keeps the stored one, or takes the sync time", () => {
  const ctx = { clientLinks: links, projects: [] };
  const now = "2026-10-28T09:00:00.000Z";
  const { updates, inserts } = reconcile([
    { id: "a", provider_invoice_id: "r1", status: "paid", paid_at: "2026-10-01T00:00:00Z", project_id: null },
    { id: "b", provider_invoice_id: "r2", status: "finalized", paid_at: null, project_id: null },
  ], [remote({ id: "r1", status: "paid" }), remote({ id: "r2", status: "paid" }), remote({ id: "r3", status: "paid" }), remote({ id: "r4", status: "paid", paidAt: "2026-10-05" })], ctx, now);
  assert.ok(!("paid_at" in updates.find((u) => u.id === "a").patch));
  assert.equal(updates.find((u) => u.id === "b").patch.paid_at, now);
  assert.equal(inserts.find((i) => i.provider_invoice_id === "r3").paid_at, now);
  assert.equal(inserts.find((i) => i.provider_invoice_id === "r4").paid_at, "2026-10-05");
});
