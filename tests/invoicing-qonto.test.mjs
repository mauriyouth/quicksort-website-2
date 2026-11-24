import { test } from "node:test";
import assert from "node:assert/strict";
import { createQontoProvider } from "../apps/admin/server/invoicing/qonto.ts";
import { ProviderError } from "../apps/admin/server/invoicing/provider.ts";

const config = { login: "acme-1234", secretKey: "sk-SECRET-XYZ", iban: "FR7600000000000000000000000" };

function fakeFetch(responses) {
  const calls = [];
  const queue = [...responses];
  const impl = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method ?? "GET", headers: init.headers ?? {}, body: init.body });
    const next = queue.shift();
    if (!next) throw new Error("no queued response");
    return next;
  };
  return { impl, calls };
}
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const draft = {
  clientId: "c1", issueDate: "2026-10-01", dueDate: "2026-10-31", currency: "EUR",
  periodStart: "2026-09-01", periodEnd: "2026-09-30", purchaseOrder: "",
  lines: [{ title: "Dev", description: "Sept", quantity: "10", unit: "day", unitPrice: "650.00", vatRate: "0.2" }],
};

test("createDraft sends draft payload with iban and auth header", async () => {
  const { impl, calls } = fakeFetch([json({ client_invoice: { id: "i1", status: "draft", currency: "EUR", total_amount: { value: "1.00" }, vat_amount: { value: "0.00" } } }, 201)]);
  const p = createQontoProvider(config, impl);
  await p.createDraft(draft);
  const c = calls[0];
  assert.equal(c.url, "https://thirdparty.qonto.com/v2/client_invoices");
  assert.equal(c.method, "POST");
  assert.equal(c.headers.authorization, "acme-1234:sk-SECRET-XYZ");
  const body = JSON.parse(c.body);
  assert.equal(body.status, "draft");
  assert.deepEqual(body.items[0].unit_price, { value: "650.00", currency: "EUR" });
  assert.deepEqual(body.payment_methods, { iban: config.iban });
  assert.equal("purchase_order" in body, false);
});

test("staging config uses sandbox url and staging header", async () => {
  const { impl, calls } = fakeFetch([json({ organization: { bank_accounts: [{ iban: "FR1", name: "Main" }] } })]);
  const p = createQontoProvider({ ...config, stagingToken: "stg" }, impl);
  const accounts = await p.listPaymentAccounts();
  assert.deepEqual(accounts, [{ iban: "FR1", name: "Main" }]);
  assert.equal(calls[0].url, "https://thirdparty-sandbox.staging.qonto.co/v2/organization");
  assert.equal(calls[0].headers["X-Qonto-Staging-Token"], "stg");
});

test("listClients follows pagination and merges extra emails", async () => {
  const { impl, calls } = fakeFetch([
    json({ clients: [{ id: "1", name: "A", email: "a@x.fr", extra_emails: ["b@x.fr", "a@x.fr"], currency: "EUR" }, { id: "2", name: "B", email: "", currency: "EUR" }], meta: { next_page: 2 } }),
    json({ clients: [{ id: "3", name: "C", email: "c@x.fr", tax_identification_number: "T1", vat_number: "V1", currency: "EUR" }], meta: { next_page: null } }),
  ]);
  const clients = await createQontoProvider(config, impl).listClients();
  assert.equal(clients.length, 3);
  assert.deepEqual(clients[0].emails, ["a@x.fr", "b@x.fr"]);
  assert.deepEqual(clients[1].emails, []);
  assert.equal(clients[2].taxId, "T1");
  assert.match(calls[1].url, /page=2/);
});

test("listInvoices maps unpaid to finalized and computes HT", async () => {
  const { impl } = fakeFetch([
    json({ client_invoices: [{ id: "i1", number: "F-1", status: "unpaid", currency: "EUR", total_amount: { value: "1200.00", currency: "EUR" }, vat_amount: { value: "200.00", currency: "EUR" }, client: { id: "c1", email: "a@x.fr" }, items: [] }], meta: { next_page: null } }),
  ]);
  const [inv] = await createQontoProvider(config, impl).listInvoices();
  assert.equal(inv.status, "finalized");
  assert.equal(inv.totalHt, "1000.00");
  assert.equal(inv.totalTtc, "1200.00");
  assert.deepEqual(inv.clientEmails, ["a@x.fr"]);
});

test("listInvoices maps empty date strings to null", async () => {
  const { impl } = fakeFetch([
    json({ client_invoices: [{ id: "i1", status: "unpaid", total_amount: { value: "120.00" }, vat_amount: { value: "20.00" }, issue_date: "2026-10-01", due_date: "", performance_start_date: "", performance_end_date: "", paid_at: "", finalized_at: "", items: [] }], meta: { next_page: null } }),
  ]);
  const [inv] = await createQontoProvider(config, impl).listInvoices();
  assert.equal(inv.issueDate, "2026-10-01");
  assert.equal(inv.dueDate, null);
  assert.equal(inv.periodStart, null);
  assert.equal(inv.periodEnd, null);
  assert.equal(inv.paidAt, null);
  assert.equal(inv.finalizedAt, null);
});

test("listInvoices treats an empty amount value as zero", async () => {
  // Imported PDFs Qonto could not parse come back with total_amount { value: "", currency: "" }.
  const { impl } = fakeFetch([
    json({ client_invoices: [{ id: "i1", status: "unpaid", currency: "EUR", total_amount: { value: "", currency: "" }, vat_amount: { value: "" }, items: [] }], meta: { next_page: null } }),
  ]);
  const [inv] = await createQontoProvider(config, impl).listInvoices();
  assert.equal(inv.totalTtc, "0.00");
  assert.equal(inv.totalVat, "0.00");
  assert.equal(inv.totalHt, "0.00");
});

test("422 surfaces detail without secret", async () => {
  const { impl } = fakeFetch([json({ errors: [{ status: "422", code: "x", detail: "due_date must be after issue_date" }] }, 422)]);
  await assert.rejects(createQontoProvider(config, impl).createDraft(draft), (e) => {
    assert.ok(e instanceof ProviderError);
    assert.equal(e.message, "due_date must be after issue_date");
    assert.equal(e.status, 422);
    assert.ok(!e.message.includes("sk-SECRET-XYZ"));
    return true;
  });
});

test("empty login sends bare secret as authorization", async () => {
  const { impl, calls } = fakeFetch([json({ organization: { bank_accounts: [] } })]);
  await createQontoProvider({ ...config, login: "" }, impl).listPaymentAccounts();
  assert.equal(calls[0].headers.authorization, "sk-SECRET-XYZ");
});

test("missing vat_rate defaults to 0.2 for products and invoice lines", async () => {
  const { impl } = fakeFetch([
    json({ products: [{ id: "p1", title: "T" }], meta: { next_page: null } }),
    json({ client_invoices: [{ id: "i1", status: "draft", total_amount: { value: "1.00" }, vat_amount: { value: "0.00" }, items: [{ title: "x", vat_rate: null }] }], meta: { next_page: null } }),
  ]);
  const p = createQontoProvider(config, impl);
  assert.equal((await p.listProducts())[0].vatRate, "0.2");
  assert.equal((await p.listInvoices())[0].lines[0].vatRate, "0.2");
});

const tx = { id: "t1", amount_cents: 720000, settled_at: "2026-11-12T10:00:00Z", clean_counterparty_name: "TEAMWILL", label: "VIR F-2026-041", reference: "F-2026-041", note: null, currency: "EUR", side: "credit", status: "completed" };

test("listCredits queries completed credits since the day, newest first", async () => {
  const { impl, calls } = fakeFetch([json({ transactions: [tx, { id: "t0", side: "credit" }], meta: { next_page: null } })]);
  const res = await createQontoProvider(config, impl).listCredits("2026-09-17");
  const url = calls[0].url;
  for (const part of [
    "/v2/transactions?", "iban=FR7600000000000000000000000", "side=credit", "status%5B%5D=completed",
    "settled_at_from=2026-09-17T00%3A00%3A00.000Z", "sort_by=settled_at%3Adesc", "per_page=100", "current_page=1",
  ]) assert.ok(url.includes(part), `${part} in ${url}`);
  assert.deepEqual(res.credits, [{
    id: "t1", settledAt: "2026-11-12T10:00:00Z", amountCents: 720000, currency: "EUR",
    counterparty: "TEAMWILL", label: "VIR F-2026-041", reference: "F-2026-041", note: null,
  }]);
  assert.equal(res.truncated, false);
});

test("listCredits stops after 3 pages and reports truncation", async () => {
  const page = () => json({ transactions: [tx], meta: { next_page: 9 } });
  const { impl, calls } = fakeFetch([page(), page(), page(), page()]);
  const res = await createQontoProvider(config, impl).listCredits("2026-09-17");
  assert.equal(calls.length, 3);
  assert.equal(res.truncated, true);
});

test("getCredit returns null for a debit or a pending credit", async () => {
  const get = async (t) => {
    const { impl, calls } = fakeFetch([json({ transaction: t })]);
    const r = await createQontoProvider(config, impl).getCredit("t1");
    assert.ok(calls[0].url.endsWith("/v2/transactions/t1"));
    return r;
  };
  assert.equal(await get({ ...tx, side: "debit" }), null);
  assert.equal(await get({ ...tx, status: "pending" }), null);
  assert.equal((await get(tx)).id, "t1");
});

test("markPaid posts paid_at", async () => {
  const { impl, calls } = fakeFetch([json({ client_invoice: { id: "i1", status: "paid", currency: "EUR", total_amount: { value: "1.00" }, vat_amount: { value: "0.00" } } })]);
  const inv = await createQontoProvider(config, impl).markPaid("i1", "2026-11-12");
  assert.equal(calls[0].method, "POST");
  assert.ok(calls[0].url.endsWith("/v2/client_invoices/i1/mark_as_paid"));
  assert.equal(calls[0].body, '{"paid_at":"2026-11-12"}');
  assert.equal(inv.status, "paid");
});
