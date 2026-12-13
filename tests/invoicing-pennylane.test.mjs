import { test } from "node:test";
import assert from "node:assert/strict";
import { createPennylaneProvider, vatRateForCode } from "../apps/admin/server/invoicing/pennylane.ts";
import { ProviderError } from "../apps/admin/server/invoicing/provider.ts";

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
const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const BASE = "https://app.pennylane.com/api/external/v2";
const mk = (responses, sleep = async () => {}) => {
  const f = fakeFetch(responses);
  return { ...f, p: createPennylaneProvider({ token: "tok" }, f.impl, sleep) };
};

const draft = {
  clientId: "c1", issueDate: "2026-10-01", dueDate: "2026-10-31", currency: "EUR",
  periodStart: "2026-09-01", periodEnd: "2026-09-30", purchaseOrder: "",
  lines: [{ title: "Dev", description: "Sept", quantity: "10", unit: "day", unitPrice: "650.00", vatRate: "0", vatCode: "intracom_21" }],
};
const inv = (o = {}) => ({ id: 1, status: "upcoming", invoice_number: "F-1", currency: "EUR", currency_amount_before_tax: "100.00", currency_tax: "20.00", currency_amount: "120.00", date: "2026-10-01", deadline: "2026-10-31", customer: { id: 5 }, email_status: "not_sent", ...o });

test("createDraft posts a draft with product lines and the stored VAT code", async () => {
  const { p, calls } = mk([json(inv({ status: "draft" }), 201)]);
  await p.createDraft(draft);
  const c = calls[0];
  assert.equal(c.url, `${BASE}/customer_invoices`);
  assert.equal(c.method, "POST");
  assert.equal(c.headers.authorization, "Bearer tok");
  const b = JSON.parse(c.body);
  assert.equal(b.draft, true);
  assert.equal(b.customer_id, "c1");
  assert.equal(b.date, "2026-10-01");
  assert.equal(b.deadline, "2026-10-31");
  assert.equal(b.invoice_lines[0].vat_rate, "intracom_21");
  assert.equal(b.invoice_lines[0].raw_currency_unit_price, "650.00");
  assert.ok(b.pdf_invoice_free_text.includes("Période : 1–30 septembre 2026"));
  assert.equal("purchase_order_reference" in b, false);
});

test("createDraft refuses a line without vatCode", async () => {
  const { p, calls } = mk([]);
  await assert.rejects(
    p.createDraft({ ...draft, lines: [{ ...draft.lines[0], vatCode: undefined }] }),
    (e) => e instanceof ProviderError && e.status === 422 && e.message === "This service has no Pennylane VAT code. Link it again.",
  );
  assert.equal(calls.length, 0);
});

test("listInvoices pages with cursor and keeps only invoices created in Pennylane", async () => {
  const { p, calls } = mk([
    json({ items: [inv({ id: 1 }), inv({ id: 2, status: "incomplete" }), inv({ id: 3, status: "credit_note" })], has_more: true, next_cursor: "c2" }),
    json({ items: [inv({ id: 4, status: "archived" })], has_more: false, next_cursor: null }),
  ]);
  const out = await p.listInvoices();
  assert.deepEqual(out.map((i) => i.id), ["1"]);
  const u1 = new URL(calls[0].url), u2 = new URL(calls[1].url);
  assert.equal(u2.searchParams.get("cursor"), "c2");
  assert.equal(u1.searchParams.get("filter"), u2.searchParams.get("filter"));
  assert.deepEqual(JSON.parse(u1.searchParams.get("filter")), [{ field: "credit_note", operator: "eq", value: "false" }]);
  assert.equal(u1.searchParams.get("limit"), "100");
});

test("listInvoices retries after 429", async () => {
  const slept = [];
  const { p } = mk([
    json({ error: "rate" }, 429, { "retry-after": "1" }),
    json({ items: [inv()], has_more: false, next_cursor: null }),
  ], async (ms) => { slept.push(ms); });
  assert.equal((await p.listInvoices()).length, 1);
  assert.deepEqual(slept, [1000]);
});

test("maps statuses and amounts", async () => {
  const cases = { upcoming: "finalized", late: "finalized", partially_paid: "finalized", paid: "paid", cancelled: "canceled", partially_cancelled: "canceled", draft: "draft" };
  for (const [from, to] of Object.entries(cases)) {
    const responses = [json(inv({ status: from }))];
    if (from === "paid") responses.push(json({ items: [], has_more: false, next_cursor: null }));
    responses.push(json({ id: 5, emails: [] }));
    const { p } = mk(responses);
    const r = await p.getInvoice("1");
    assert.equal(r.status, to, from);
    assert.equal(r.invoiceUrl, null);
    assert.equal(r.number, "F-1");
    assert.equal(r.totalHt, "100.00");
    assert.equal(r.totalVat, "20.00");
    assert.equal(r.totalTtc, "120.00");
  }
});

test("paid invoice gets paidAt from its latest payment", async () => {
  const { p, calls } = mk([
    json(inv({ status: "paid" })),
    json({ items: [
      { id: 1, status: "confirmed", created_at: "2026-10-10T10:00:00Z" },
      { id: 2, status: "confirmed", created_at: "2026-10-20T10:00:00Z" },
      { id: 3, status: "failed", created_at: "2026-10-25T10:00:00Z" },
    ], has_more: false, next_cursor: null }),
    json({ id: 5, emails: [] }),
  ]);
  const r = await p.getInvoice("1");
  assert.equal(r.paidAt, "2026-10-20");
  assert.ok(calls[1].url.startsWith(`${BASE}/customer_invoices/1/payments`));
});

test("send refuses when email_status is already sent, resend sends", async () => {
  const a = mk([json(inv({ email_status: "sent" }))]);
  await assert.rejects(a.p.send("1", { to: ["a@x.fr"], subject: "s", body: "b" }),
    (e) => e instanceof ProviderError && e.status === 409 && e.message === "This invoice was already sent.");
  const b = mk([json(inv({ email_status: "sent" })), new Response(null, { status: 204 })]);
  await b.p.send("1", { to: ["a@x.fr"], subject: "s", body: "b" }, { resend: true });
  assert.equal(b.calls[1].url, `${BASE}/customer_invoices/1/send_by_email`);
  assert.equal(b.calls[1].method, "POST");
  assert.deepEqual(JSON.parse(b.calls[1].body), { recipients: ["a@x.fr"] });
});

test("finalize, deleteDraft use the documented methods", async () => {
  const { p, calls } = mk([json(inv()), new Response(null, { status: 204 })]);
  await p.finalize("1");
  await p.deleteDraft("1");
  assert.equal(calls[0].method, "PUT");
  assert.equal(calls[0].url, `${BASE}/customer_invoices/1/finalize`);
  assert.equal(calls[1].method, "DELETE");
});

test("cancel and markPaid throw 409; canCancel is false", async () => {
  const { p } = mk([]);
  assert.equal(p.canCancel, false);
  assert.equal(p.id, "pennylane");
  await assert.rejects(p.cancel("1"), (e) => e.status === 409 && e.message === "Cancel this invoice in Pennylane with a credit note.");
  await assert.rejects(p.markPaid("1", "2026-10-01"), (e) => e.status === 409);
  await assert.rejects(p.listCredits("2026-01-01"), (e) => e.status === 501);
});

test("listClients maps company and individual customers", async () => {
  const { p } = mk([json({ items: [
    { id: 1, customer_type: "company", name: "Acme", emails: ["a@x.fr"], vat_number: "FR1" },
    { id: 2, customer_type: "individual", first_name: "Jane", last_name: "Doe", name: "ignored", emails: [] },
  ], has_more: false, next_cursor: null })]);
  const c = await p.listClients();
  assert.equal(c[0].name, "Acme");
  assert.deepEqual(c[0].emails, ["a@x.fr"]);
  assert.equal(c[1].name, "Jane Doe");
  assert.equal(c[1].id, "2");
});

test("listProducts carries vatCode and vatRate", async () => {
  const { p } = mk([json({ items: [
    { id: 1, label: "Dev", price_before_tax: "650.00", vat_rate: "FR_200", unit: "day" },
    { id: 2, label: "X", price_before_tax: "1.00", vat_rate: "XX_999" },
  ], has_more: false, next_cursor: null })]);
  const [a, b] = await p.listProducts();
  assert.equal(a.vatCode, "FR_200");
  assert.equal(a.vatRate, "0.2");
  assert.equal(b.vatRate, null);
});

test("vatRateForCode", () => {
  assert.equal(vatRateForCode("FR_200"), "0.2");
  assert.equal(vatRateForCode("FR_55"), "0.055");
  assert.equal(vatRateForCode("exempt"), "0");
  assert.equal(vatRateForCode("nope"), null);
  assert.equal(vatRateForCode("toString"), null);
});

test("paid invoice with no confirmed payment has paidAt null", async () => {
  const { p } = mk([
    json(inv({ status: "paid" })),
    json({ items: [{ id: 1, status: "pending", created_at: "2026-10-10T10:00:00Z" }], has_more: false, next_cursor: null }),
    json({ id: 5, emails: [] }),
  ]);
  assert.equal((await p.getInvoice("1")).paidAt, null);
});

test("listInvoices with many paid invoices looks payments up one at a time and survives a 429", async () => {
  const n = 30;
  const items = Array.from({ length: n }, (_, i) => inv({ id: i + 1, status: "paid" }));
  let inFlight = 0, maxInFlight = 0, calls = 0;
  const impl = async (url) => {
    calls++;
    inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, 1));
    inFlight--;
    if (String(url).includes("/payments")) {
      if (calls === 12) return json({ error: "rate" }, 429, { "retry-after": "1" });
      return json({ items: [{ id: 1, status: "confirmed", created_at: "2026-10-10T10:00:00Z" }], has_more: false, next_cursor: null });
    }
    return json({ items, has_more: false, next_cursor: null });
  };
  const slept = [];
  const p = createPennylaneProvider({ token: "t" }, impl, async (ms) => { slept.push(ms); });
  const out = await p.listInvoices();
  assert.equal(out.length, n);
  assert.ok(out.every((i) => i.paidAt === "2026-10-10"));
  assert.equal(maxInFlight, 1);
  assert.deepEqual(slept, [1000]);
});

test("getInvoice fills clientEmails from the customer", async () => {
  const { p, calls } = mk([json(inv()), json({ id: 5, emails: ["a@x.fr", "b@x.fr", "a@x.fr"] })]);
  const r = await p.getInvoice("1");
  assert.deepEqual(r.clientEmails, ["a@x.fr", "b@x.fr"]);
  assert.equal(calls[1].url, `${BASE}/customers/5`);
});

test("getInvoice uses emails embedded in the invoice customer", async () => {
  const { p, calls } = mk([json(inv({ customer: { id: 5, emails: ["e@x.fr"] } }))]);
  assert.deepEqual((await p.getInvoice("1")).clientEmails, ["e@x.fr"]);
  assert.equal(calls.length, 1);
});

test("getInvoice exposes the fresh public_file_url, listInvoices never does", async () => {
  const { p } = mk([json(inv({ public_file_url: "https://pl.test/f?sig=1", customer: { id: 5, emails: [] } }))]);
  assert.equal((await p.getInvoice("1")).invoiceUrl, "https://pl.test/f?sig=1");
  const list = mk([json({ items: [inv({ public_file_url: "https://pl.test/f?sig=1" })], has_more: false, next_cursor: null })]);
  assert.equal((await list.p.listInvoices())[0].invoiceUrl, null);
});

test("updateDraft replaces lines with a PUT", async () => {
  const { p, calls } = mk([
    json(inv({ status: "draft", invoice_lines: [{ id: 11 }, { id: 12 }] })),
    json(inv({ status: "draft" })),
  ]);
  await p.updateDraft("1", draft);
  assert.equal(calls[0].method, "GET");
  assert.equal(calls[1].method, "PUT");
  assert.equal(calls[1].url, `${BASE}/customer_invoices/1`);
  const b = JSON.parse(calls[1].body);
  assert.equal(b.customer_id, "c1");
  assert.equal(b.invoice_lines.create[0].vat_rate, "intracom_21");
  assert.deepEqual(b.invoice_lines.delete, [{ id: 11 }, { id: 12 }]);
  assert.ok(b.pdf_invoice_free_text.includes("Période"));
});

test("listInvoices skips the payment lookup for invoices already known as paid", async () => {
  const { p, calls } = mk([
    json({ items: [inv({ id: 1, status: "paid" }), inv({ id: 2, status: "paid" })], has_more: false, next_cursor: null }),
    json({ items: [{ id: 9, status: "confirmed", created_at: "2026-10-12T10:00:00Z" }], has_more: false, next_cursor: null }),
  ]);
  const out = await p.listInvoices({ knownPaid: new Set(["1"]) });
  assert.deepEqual(out.map((i) => [i.id, i.paidAt]), [["1", null], ["2", "2026-10-12"]]);
  const lookups = calls.filter((c) => c.url.includes("/payments")).map((c) => c.url);
  assert.deepEqual(lookups.map((u) => new URL(u).pathname), ["/api/external/v2/customer_invoices/2/payments"]);
});

test("createDraft sends the linked product id with the line overrides", async () => {
  const { p, calls } = mk([json(inv({ status: "draft" }), 201)]);
  await p.createDraft({ ...draft, lines: [{ ...draft.lines[0], productId: "42" }] });
  const line = JSON.parse(calls[0].body).invoice_lines[0];
  assert.equal(line.product_id, 42);
  assert.equal(line.label, "Dev");
  assert.equal(line.unit, "day");
  assert.equal(line.raw_currency_unit_price, "650.00");
  assert.equal(line.vat_rate, "intracom_21");
  const none = mk([json(inv({ status: "draft" }), 201)]);
  await none.p.createDraft(draft);
  assert.equal("product_id" in JSON.parse(none.calls[0].body).invoice_lines[0], false);
});

test("getInvoice falls back to no emails when the customer cannot be read", async () => {
  const { p } = mk([json(inv({ public_file_url: "https://pl.test/f?sig=2" })), json({ error: "boom" }, 500)]);
  const r = await p.getInvoice("1");
  assert.deepEqual(r.clientEmails, []);
  assert.equal(r.invoiceUrl, "https://pl.test/f?sig=2");
});

test("imported lines keep an unknown VAT code", async () => {
  const { p } = mk([json({ items: [inv({ invoice_lines: [{ label: "X", quantity: 1, raw_currency_unit_price: "1.00", vat_rate: "XX_999" }] })], has_more: false, next_cursor: null })]);
  const [i] = await p.listInvoices();
  assert.equal(i.lines[0].vatCode, "XX_999");
  assert.equal(i.lines[0].vatRate, "0");
});

const LINES_URL = (id) => `${BASE}/customer_invoices/${id}/invoice_lines`;
const live = { id: 4898512064512, label: "TWCF2026QSFA0626", unit: "day", quantity: "4.0", amount: "3120.0", vat_rate: "FR_200", raw_currency_unit_price: "650.0", description: "Frimpong ADOTRI novembre 2026" };

test("listInvoices reads {url} lines from the lines endpoint, paged", async () => {
  const { p, calls } = mk([
    json({ items: [inv({ id: 7, invoice_lines: { url: LINES_URL(7) } })], has_more: false, next_cursor: null }),
    json({ items: [live], has_more: true, next_cursor: "n2" }),
    json({ items: [{ ...live, label: "B" }], has_more: false, next_cursor: null }),
  ]);
  const [i] = await p.listInvoices();
  assert.equal(new URL(calls[0].url).searchParams.get("include"), null);
  assert.equal(new URL(calls[1].url).pathname, "/api/external/v2/customer_invoices/7/invoice_lines");
  assert.equal(new URL(calls[2].url).searchParams.get("cursor"), "n2");
  assert.equal(i.lines.length, 2);
  assert.deepEqual(i.lines[0], { title: "TWCF2026QSFA0626", description: "Frimpong ADOTRI novembre 2026", quantity: "4.0", unit: "day", unitPrice: "650.0", vatRate: "0.2", vatCode: "FR_200" });
  assert.notEqual(i.linesFetched, false);
});

test("listInvoices does not fetch lines of known paid invoices and flags them", async () => {
  const { p, calls } = mk([
    json({ items: [inv({ id: 1, status: "paid", invoice_lines: { url: LINES_URL(1) } })], has_more: false, next_cursor: null }),
  ]);
  const [i] = await p.listInvoices({ knownPaid: new Set(["1"]) });
  assert.equal(calls.length, 1);
  assert.equal(i.linesFetched, false);
  assert.deepEqual(i.lines, []);
});

test("getInvoice reads {url} lines from the lines endpoint", async () => {
  const { p, calls } = mk([json(inv({ customer: { id: 5, emails: [] }, invoice_lines: { url: LINES_URL(1) } })), json({ items: [live], has_more: false, next_cursor: null })]);
  const r = await p.getInvoice("1");
  assert.equal(calls[1].url.split("?")[0], LINES_URL(1));
  assert.equal(r.lines[0].title, "TWCF2026QSFA0626");
});

test("updateDraft with {url} lines gets the ids to delete from the lines endpoint", async () => {
  const { p, calls } = mk([
    json(inv({ status: "draft", invoice_lines: { url: LINES_URL(1) } })),
    json({ items: [{ id: 21 }, { id: 22 }], has_more: false, next_cursor: null }),
    json(inv({ status: "draft" })),
  ]);
  await p.updateDraft("1", draft);
  assert.equal(calls[1].url.split("?")[0], LINES_URL(1));
  assert.equal(calls[2].method, "PUT");
  assert.deepEqual(JSON.parse(calls[2].body).invoice_lines.delete, [{ id: 21 }, { id: 22 }]);
});
