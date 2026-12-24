import { test } from "node:test";
import assert from "node:assert/strict";
import { createInvoicingHandler } from "../apps/admin/api/invoicing.ts";
import { encryptCredentials, INVOICING_AAD } from "../apps/admin/server/invoicing/settings.ts";
import { decryptSecret } from "../apps/admin/server/ai-settings.ts";
import { providersFromSettings } from "../apps/admin/server/invoicing/settings.ts";
import { ProviderError } from "../apps/admin/server/invoicing/provider.ts";

process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_PUBLISHABLE_KEY = "test-public-key";
process.env.AI_SETTINGS_ENCRYPTION_KEY = "ab".repeat(32);
const SECRET = "super-secret-qonto-key";
const PROJECT = "11111111-1111-4111-8111-111111111111";

const EMP = "22222222-2222-4222-8222-222222222222";
const CLIENT = "33333333-3333-4333-8333-333333333333";
const P2 = "44444444-4444-4444-8444-444444444444";

// First 18 weekdays of September 2026 (no French holiday in that range).
function septemberDays(count = 18) {
  const out = [];
  for (let d = 1; out.length < count; d++) {
    const day = `2026-09-${String(d).padStart(2, "0")}`;
    const dow = new Date(`${day}T00:00:00Z`).getUTCDay();
    if (dow !== 0 && dow !== 6) out.push(day);
  }
  return out;
}

function remoteInvoice(overrides = {}) {
  return {
    id: "q-1", number: null, status: "draft", clientId: "qc-1", clientEmails: ["billing@acme.test"],
    issueDate: "2026-10-28", dueDate: "2026-11-27", periodStart: "2026-09-01", periodEnd: "2026-09-30",
    currency: "EUR", totalHt: "11700.00", totalVat: "2340.00", totalTtc: "14040.00",
    paidAt: null, finalizedAt: null, invoiceUrl: "https://qonto.test/i/q-1", purchaseOrder: "", lines: [],
    ...overrides,
  };
}

// In-memory Supabase: tables are arrays, filters are applied, writes are logged in `ops`.
function memoryClient(tables, ops, { failures = {}, hooks = {}, reads = [] } = {}) {
  let seq = 0;
  const copy = (r) => ({ ...r });
  return {
    rpc: async () => ({ data: "user-1", error: null }),
    from(table) {
      const filters = [];
      const used = []; // filters applied, as [op, column, value]: lets tests check a select is bounded
      let mode = "select", payload, options, returning = false, single = null, orderBy = null, window = null;
      const cmp = (op, fn) => (c, v) => { used.push([op, c, v]); filters.push((r) => fn(r[c], v)); return q; };
      const q = {
        select() { if (mode !== "select") returning = true; return q; },
        eq: cmp("eq", (a, b) => a === b), neq: cmp("neq", (a, b) => a !== b), in: cmp("in", (a, b) => b.includes(a)),
        gte: cmp("gte", (a, b) => a != null && a >= b), lte: cmp("lte", (a, b) => a != null && a <= b),
        gt: cmp("gt", (a, b) => a != null && a > b), lt: cmp("lt", (a, b) => a != null && a < b),
        is: cmp("is", (a, b) => (a ?? null) === b),
        order(c, o = {}) { orderBy = { c, asc: o.ascending !== false }; return q; },
        limit() { return q; },
        range(from, to) { window = [from, to + 1]; return q; },
        insert(v) { mode = "insert"; payload = v; return q; },
        update(v) { mode = "update"; payload = v; return q; },
        upsert(v, o) { mode = "upsert"; payload = v; options = o; return q; },
        delete() { mode = "delete"; return q; },
        single() { single = "one"; return q; },
        maybeSingle() { single = "maybe"; return q; },
        then(resolve, reject) { try { resolve(run()); } catch (e) { reject(e); } },
      };
      function shape(list) {
        if (!single) return { data: list, error: null };
        if (list.length === 1) return { data: list[0], error: null };
        if (single === "maybe" && list.length === 0) return { data: null, error: null };
        return { data: null, error: { message: "single row expected", code: "PGRST116" } };
      }
      function run() {
        const rows = (tables[table] ??= []);
        const match = (r) => filters.every((f) => f(r));
        if (mode !== "select") ops.push({ op: mode, table, value: payload, options });
        const failure = failures[`${table}.${mode}`];
        if (failure) return { data: null, error: failure };
        if (mode === "select") {
          reads.push({ table, filters: used, range: window });
          const list = rows.filter(match).map(copy);
          if (orderBy) list.sort((a, b) => ((a[orderBy.c] ?? "") < (b[orderBy.c] ?? "") ? -1 : (a[orderBy.c] ?? "") > (b[orderBy.c] ?? "") ? 1 : 0) * (orderBy.asc ? 1 : -1));
          return shape(window ? list.slice(...window) : list);
        }
        if (mode === "insert") {
          hooks[`${table}.insert`]?.(tables);
          const added = [];
          for (const v of Array.isArray(payload) ? payload : [payload]) {
            const row = { id: `${table}-${++seq}`, created_at: new Date(Date.UTC(2026, 9, 28, 0, 0, seq)).toISOString(), ...v };
            if (table === "invoices") {
              Object.assign(row, { ignored: false, sent_at: null, ...row });
              const clash = rows.some((r) => row.source === "cra" && r.source === "cra" && r.status !== "canceled" && row.status !== "canceled" &&
                r.project_id === row.project_id && r.employee_id === row.employee_id && r.period_month === row.period_month);
              if (clash) return { data: null, error: { message: "duplicate key value violates unique constraint", code: "23505" } };
            }
            rows.push(row);
            added.push(copy(row));
          }
          return returning ? shape(added) : { data: null, error: null };
        }
        if (mode === "update") {
          const changed = rows.filter(match);
          for (const r of changed) Object.assign(r, payload);
          return returning ? shape(changed.map(copy)) : { data: null, error: null };
        }
        if (mode === "upsert") {
          const keys = (options?.onConflict ?? "id").split(",");
          for (const v of Array.isArray(payload) ? payload : [payload]) {
            const found = rows.find((r) => keys.every((k) => r[k] === v[k]));
            if (found) { if (!options?.ignoreDuplicates) Object.assign(found, v); }
            else rows.push({ id: `${table}-${++seq}`, ...v });
          }
          return { data: null, error: null };
        }
        const gone = rows.filter(match);
        tables[table] = rows.filter((r) => !match(r));
        if (table === "invoices") {
          const ids = new Set(gone.map((r) => r.id));
          for (const child of ["invoice_lines", "invoice_events"]) tables[child] = (tables[child] ?? []).filter((r) => !ids.has(r.invoice_id));
        }
        return { data: null, error: null };
      }
      return q;
    },
  };
}

function fixture({ admin = true, saved = true, pennylaneToken = null, secret = SECRET, issueWith, accountsError = null, productLinked = true, invoices = [], provider: overrides = {}, pennylane: plOverrides = {}, failures, hooks, lastSyncedAt = null } = {}) {
  const tables = {
    user_roles: [{ user_id: "user-1", role: admin ? "admin" : "member" }],
    invoicing_settings: saved ? [{ id: "default", provider: "qonto", encrypted_credentials: encryptCredentials({ secret, stagingToken: null, pennylaneToken }), options: { login: "org", iban: "FR76", staging: false, due_days: 30, ...(issueWith ? { issue_with: issueWith } : {}) }, start_month: "2026-01-01", last_synced_at: lastSyncedAt }] : [],
    employees: [{ id: EMP, person_id: "per-1", start_date: "2024-01-01", end_date: null }],
    hr_people: [{ id: "per-1", full_name: "Jane Doe" }],
    sales_projects: [
      { id: PROJECT, title: "Data platform", client_id: CLIENT, intermediary_client_id: null, pricing_model: "regie", currency: "EUR", tjm_profiles: [{ name: "Data Engineer", tjm: 650, end_date: null }], start_date: "2026-08-01", end_date: null },
      { id: P2, title: "Other", client_id: CLIENT, intermediary_client_id: null, pricing_model: "regie", currency: "EUR", tjm_profiles: [], start_date: "2026-01-01", end_date: null },
    ],
    sales_project_extensions: [],
    sales_clients: [{ id: CLIENT, name: "Acme" }],
    invoicing_client_links: [{ client_id: CLIENT, provider: "qonto", provider_client_id: "qc-1", provider_client_name: "Acme" }],
    invoicing_product_links: productLinked ? [{ project_id: PROJECT, pricing_line: "Data Engineer", provider: "qonto", provider_product_id: "prod-1", title: "Prestation de conseil", description: "Assistance technique", unit: "jour", vat_rate: 0.2 }] : [],
    employee_project_assignments: [{ employee_id: EMP, project_id: PROJECT, pricing_line: "Data Engineer", start_date: "2026-08-01", end_date: null, status: "active" }],
    cra_months: [{ employee_id: EMP, month: "2026-09-01", version: 3, validated_at: "2026-10-01T09:00:00Z" }],
    cra_entries: septemberDays().map((day) => ({ employee_id: EMP, month: "2026-09-01", day, part: "full", status: "client_project", project_id: PROJECT })),
    invoices: invoices.map((r) => ({ provider: "qonto", ignored: false, sent_at: null, currency: "EUR", total_ht: 0, total_vat: 0, total_ttc: 0, purchase_order: "", ...r })),
    invoice_lines: [],
    invoice_events: [],
  };
  const ops = [];
  const calls = [];
  const reads = [];
  const client = memoryClient(tables, ops, { failures, hooks, reads });
  const base = {
    id: "qonto", canCancel: true, name: "qonto",
    listPaymentAccounts: async () => { if (accountsError) throw accountsError; return [{ iban: "FR76", name: "Main" }]; },
    listClients: async () => [], listProducts: async () => [],
    listInvoices: async () => [],
    getInvoice: async (id) => remoteInvoice({ id }),
    createDraft: async (draft) => remoteInvoice({ id: "q-1", lines: draft.lines }),
    updateDraft: async (id, draft) => remoteInvoice({ id, lines: draft.lines }),
    deleteDraft: async () => {},
    finalize: async (id) => remoteInvoice({ id, status: "finalized", number: "F-2026-0042", finalizedAt: "2026-10-28T09:00:00Z" }),
    send: async () => {},
    cancel: async (id) => remoteInvoice({ id, status: "canceled", number: "F-2026-0042" }),
    listCredits: async () => ({ credits: [], truncated: false }),
    getCredit: async () => null,
    markPaid: async (id) => remoteInvoice({ id, status: "paid", paidAt: "2026-11-12" }),
    ...overrides,
  };
  // The Pennylane fake: its own ids and URLs, so a test can tell which provider was called.
  const pl = (o = {}) => remoteInvoice({ id: "pl-inv-1", clientId: "pl-1", invoiceUrl: null, ...o });
  const plBase = {
    ...base, id: "pennylane", canCancel: false, name: "pennylane",
    listPaymentAccounts: async () => [], listClients: async () => [], listProducts: async () => [], listInvoices: async () => [],
    getInvoice: async (id) => pl({ id, status: "finalized", number: "PL-1" }),
    createDraft: async (draft) => pl({ lines: draft.lines }),
    updateDraft: async (id, draft) => pl({ id, lines: draft.lines }),
    finalize: async (id) => pl({ id, status: "finalized", number: "PL-1", finalizedAt: "2026-10-28" }),
    cancel: async () => { throw new ProviderError("Cancel this invoice in Pennylane with a credit note.", 409); },
    markPaid: async () => { throw new ProviderError("Pennylane invoices turn paid through sync only.", 409); },
    ...plOverrides,
  };
  const wrap = (fake) => Object.fromEntries(Object.entries(fake).map(([k, v]) => [k, typeof v === "function" ? (...args) => { calls.push({ name: k, provider: fake.id, args }); return v(...args); } : v]));
  const provider = wrap(base);
  const pennylane = wrap(plBase);
  const count = (name, id) => calls.filter((c) => c.name === name && (!id || c.provider === id)).length;
  const created = [];
  const handler = createInvoicingHandler({ createClient: () => client, createProviders: (s) => {
    created.push(s);
    return { ...(s.secret ? { qonto: provider } : {}), ...(s.pennylaneToken ? { pennylane } : {}) };
  }, now: () => new Date("2026-10-28T09:00:00Z") });
  return { ops, tables, calls, created, reads, count, async request(method, { query, body } = {}) {
    const response = { code: 0, body: null, setHeader() {}, status(code) { this.code = code; return this; }, json(b) { this.body = b; } };
    await handler({ method, query, body, headers: { authorization: "Bearer t" } }, response);
    return response;
  } };
}

const DRAFT_REQUEST = { action: "create_draft", projectId: PROJECT, employeeId: EMP, month: "2026-09" };
const craInvoice = (overrides = {}) => ({ id: "inv-1", provider_invoice_id: "q-1", source: "cra", status: "draft", project_id: PROJECT, employee_id: EMP, period_month: "2026-09-01", cra_version: 3, billed_client_id: CLIENT, provider_client_id: "qc-1", issue_date: "2026-10-28", due_date: "2026-11-27", number: null, ...overrides });

test("non-admin gets 403", async () => {
  const r = await fixture({ admin: false }).request("GET", { query: { resource: "settings" } });
  assert.equal(r.code, 403);
});
test("settings never returns the secret", async () => {
  const r = await fixture().request("GET", { query: { resource: "settings" } });
  assert.equal(r.code, 200);
  assert.equal(r.body.qonto.configured, true);
  assert.equal(r.body.pennylane.configured, false);
  assert.equal(r.body.issueWith, "qonto");
  assert.equal(r.body.startMonth, "2026-01");
  const json = JSON.stringify(r.body);
  assert.ok(!json.includes(SECRET) && !json.includes("encrypted"));
});
test("save_settings rejects bad credentials", async () => {
  const f = fixture({ accountsError: new ProviderError("Unauthorized", 401) });
  const r = await f.request("POST", { body: { action: "save_settings", login: "org", secret: "bad", iban: "FR76", staging: false, dueDays: 30, startMonth: "2026-01" } });
  assert.equal(r.code, 400);
  assert.equal(r.body.error, "Unauthorized");
  assert.equal(f.ops.length, 0);
});
test("save_settings without secret keeps stored credentials", async () => {
  const f = fixture();
  const r = await f.request("POST", { body: { action: "save_settings", login: "org", iban: "FR76", staging: false, dueDays: 45, startMonth: "2026-02" } });
  assert.equal(r.code, 200);
  assert.ok(!("encrypted_credentials" in f.ops[0].value));
  assert.equal(f.ops[0].value.start_month, "2026-02-01");
});
test("unconfigured provider returns 409 and unknown action 400", async () => {
  const f = fixture({ saved: false });
  const r = await f.request("GET", { query: { resource: "provider-products" } });
  assert.equal(r.code, 409);
  assert.equal(r.body.error, "Connect Qonto in Invoicing settings first.");
  assert.equal((await fixture().request("POST", { body: { action: "nope" } })).code, 400);
});
test("link_product copies product fields", async () => {
  const f = fixture();
  const r = await f.request("POST", { body: { action: "link_product", projectId: PROJECT, pricingLine: "Data Engineer", product: { id: "prod-1", title: "Prestation de conseil", description: "Assistance technique", unit: "jour", unitPrice: "600.00", vatRate: "0.2" } } });
  assert.equal(r.code, 200);
  assert.deepEqual(f.ops[0].value, { project_id: PROJECT, pricing_line: "Data Engineer", provider: "qonto", provider_product_id: "prod-1", title: "Prestation de conseil", description: "Assistance technique", unit: "jour", vat_rate: 0.2 });
});
const SETTINGS_BASE = { issueWith: "qonto", qonto: { login: "", iban: "", staging: false, configured: false }, pennylane: { configured: false }, dueDays: 30, startMonth: null, lastSyncedAt: null };
test("providersFromSettings builds only connected providers", () => {
  assert.deepEqual(providersFromSettings({ ...SETTINGS_BASE, secret: null, stagingToken: null, pennylaneToken: null }), {});
  const both = providersFromSettings({ ...SETTINGS_BASE, secret: "s", stagingToken: null, pennylaneToken: "p" });
  assert.deepEqual(Object.keys(both).sort(), ["pennylane", "qonto"]);
});
test("settings never exposes the Pennylane token", async () => {
  const r = await fixture({ pennylaneToken: "pl-secret-token" }).request("GET", { query: { resource: "settings" } });
  assert.equal(r.code, 200);
  assert.equal(r.body.pennylane.configured, true);
  assert.ok(!JSON.stringify(r.body).includes("pl-secret-token"));
});
test("save_settings tests and stores a Pennylane token", async () => {
  const f = fixture();
  const r = await f.request("POST", { body: { action: "save_settings", login: "org", pennylaneToken: "pl-new", issueWith: "pennylane", iban: "FR76", staging: false, dueDays: 30, startMonth: "2026-01" } });
  assert.equal(r.code, 200);
  assert.equal(f.count("listClients"), 1);
  assert.equal(f.ops[0].value.options.issue_with, "pennylane");
  const stored = JSON.parse(decryptSecret(f.ops[0].value.encrypted_credentials, INVOICING_AAD));
  assert.deepEqual(stored, { secret: SECRET, stagingToken: null, pennylaneToken: "pl-new" });
});
test("save_settings refuses issueWith pennylane without a token", async () => {
  const f = fixture();
  const r = await f.request("POST", { body: { action: "save_settings", login: "org", issueWith: "pennylane", iban: "FR76", staging: false, dueDays: 30, startMonth: "2026-01" } });
  assert.equal(r.code, 400);
  assert.equal(r.body.error, "Connect Pennylane first.");
  assert.equal(f.ops.length, 0);
});
test("save_settings refuses issueWith qonto without a secret", async () => {
  const f = fixture({ secret: null, pennylaneToken: "p" });
  const r = await f.request("POST", { body: { action: "save_settings", login: "org", issueWith: "qonto", iban: "FR76", staging: false, dueDays: 30, startMonth: "2026-01" } });
  assert.equal(r.code, 400);
  assert.equal(r.body.error, "Connect Qonto first.");
});
test("issueWith defaults to pennylane once connected", async () => {
  const r = await fixture({ pennylaneToken: "p" }).request("GET", { query: { resource: "settings" } });
  assert.equal(r.body.issueWith, "pennylane");
});
test("staging without a staging token is rejected and fails closed", async () => {
  const f = fixture();
  const r = await f.request("POST", { body: { action: "save_settings", login: "org", secret: "new", iban: "FR76", staging: true, dueDays: 30, startMonth: "2026-01" } });
  assert.equal(r.code, 400);
  assert.equal(r.body.error, "Add the Qonto staging token to use the sandbox.");
  assert.equal(f.ops.length, 0);
  assert.throws(() => providersFromSettings({ ...SETTINGS_BASE, qonto: { ...SETTINGS_BASE.qonto, staging: true }, secret: "s", stagingToken: null, pennylaneToken: null }), /staging token/);
});
test("link_product rejects an invalid vatRate", async () => {
  const f = fixture();
  const r = await f.request("POST", { body: { action: "link_product", projectId: PROJECT, pricingLine: "X", product: { id: "p", title: "t", description: "", unit: null, vatRate: "abc" } } });
  assert.equal(r.code, 400);
  assert.equal(f.ops.length, 0);
});

test("create_draft twice makes one provider call", async () => {
  const f = fixture();
  const first = await f.request("POST", { body: DRAFT_REQUEST });
  assert.equal(first.code, 200);
  const second = await f.request("POST", { body: DRAFT_REQUEST });
  assert.equal(second.code, 200);
  assert.equal(second.body.invoice.id, first.body.invoice.id);
  assert.equal(f.count("createDraft"), 1);
  const [draft] = f.calls.find((c) => c.name === "createDraft").args;
  assert.deepEqual({ ...draft, lines: undefined }, { clientId: "qc-1", issueDate: "2026-10-28", dueDate: "2026-11-27", currency: "EUR", periodStart: "2026-09-01", periodEnd: "2026-09-30", purchaseOrder: "", lines: undefined });
  assert.deepEqual(draft.lines, [{ title: "Prestation de conseil", description: "Assistance technique", quantity: "18", unit: "jour", unitPrice: "650.00", vatRate: "0.2", productId: "prod-1" }]);
  const [row] = f.tables.invoices;
  assert.equal(row.provider_invoice_id, "q-1");
  assert.equal(row.status, "draft");
  assert.equal(row.cra_version, 3);
  assert.equal(row.total_ttc, "14040.00");
  assert.equal(f.tables.invoice_lines.length, 1);
  assert.equal(f.tables.invoice_lines[0].computed_quantity, 18);
  assert.equal(f.tables.invoice_lines[0].computed_unit_price, 650);
  assert.deepEqual(f.tables.invoice_events.map((e) => [e.kind, e.actor]), [["create_draft", "user-1"]]);
});
test("create_draft returns the row a concurrent request inserted", async () => {
  const f = fixture({ hooks: { "invoices.insert": (t) => { if (!t.invoices.length) t.invoices.push({ ...craInvoice({ id: "inv-race" }), provider: "qonto" }); } } });
  const r = await f.request("POST", { body: DRAFT_REQUEST });
  assert.equal(r.code, 200);
  assert.equal(r.body.invoice.id, "inv-race");
  assert.equal(f.count("createDraft"), 0);
});
test("create_draft rolls back on provider failure", async () => {
  const f = fixture({ provider: { createDraft: async () => { throw new ProviderError("client_id is invalid", 422); } } });
  const r = await f.request("POST", { body: DRAFT_REQUEST });
  assert.equal(r.code, 502);
  assert.equal(r.body.error, "client_id is invalid");
  assert.equal(f.tables.invoices.length, 0);
});
test("blocked draft returns 422", async () => {
  const f = fixture({ productLinked: false });
  const r = await f.request("POST", { body: DRAFT_REQUEST });
  assert.equal(r.code, 422);
  assert.equal(r.body.blocker, "product_not_linked");
  assert.equal(f.count("createDraft"), 0);
  assert.equal(f.tables.invoices.length, 0);
});
test("draft for a CRA not validated returns 422 and calls no provider", async () => {
  const f = fixture();
  f.tables.cra_months[0].validated_at = null;
  const r = await f.request("POST", { body: DRAFT_REQUEST });
  assert.equal(r.code, 422);
  assert.equal(r.body.blocker, "cra_not_validated");
  assert.equal(f.count("createDraft"), 0);
  assert.equal(f.tables.invoices.length, 0);
});
test("send refuses client without email", async () => {
  const f = fixture({ invoices: [craInvoice({ status: "finalized", number: "F-2026-0041" })], provider: { getInvoice: async (id) => remoteInvoice({ id, status: "finalized", number: "F-2026-0041", clientEmails: [] }) } });
  const r = await f.request("POST", { body: { action: "send", invoiceId: "inv-1" } });
  assert.equal(r.code, 422);
  assert.equal(r.body.error, "This client has no invoice email in Qonto.");
  assert.equal(f.count("send"), 0);
});
test("send emails the client and records sent_at", async () => {
  const f = fixture({ invoices: [craInvoice({ status: "finalized", number: "F-2026-0041" })], provider: { getInvoice: async (id) => remoteInvoice({ id, status: "finalized", number: "F-2026-0041" }) } });
  const r = await f.request("POST", { body: { action: "send", invoiceId: "inv-1" } });
  assert.equal(r.code, 200);
  const [, message] = f.calls.find((c) => c.name === "send").args;
  assert.deepEqual(message, { to: ["billing@acme.test"], subject: "Facture F-2026-0041 — Quicksort", body: "Bonjour,\n\nVeuillez trouver ci-joint la facture F-2026-0041 pour la période septembre 2026.\n\nCordialement,\nQuicksort" });
  assert.equal(f.tables.invoices[0].sent_at, "2026-10-28T09:00:00.000Z");
});
test("send still succeeds with a warning when sent_at cannot be saved", async () => {
  const f = fixture({ invoices: [craInvoice({ status: "finalized", number: "F-2026-0041" })], failures: { "invoices.update": { message: "boom" } } });
  const r = await f.request("POST", { body: { action: "send", invoiceId: "inv-1" } });
  assert.equal(r.code, 200);
  assert.equal(r.body.sent, true);
  assert.match(r.body.warning, /sent/);
  assert.equal(f.count("send"), 1);
});
test("finalize stores number and status", async () => {
  const f = fixture({ invoices: [craInvoice()] });
  const r = await f.request("POST", { body: { action: "finalize", invoiceId: "inv-1" } });
  assert.equal(r.code, 200);
  const [row] = f.tables.invoices;
  assert.equal(row.status, "finalized");
  assert.equal(row.number, "F-2026-0042");
  assert.equal(row.finalized_at, "2026-10-28T09:00:00Z");
  assert.equal(row.invoice_url, "https://qonto.test/i/q-1");
  assert.ok(f.tables.invoice_events.some((e) => e.kind === "finalize" && e.actor === "user-1" && e.invoice_id === "inv-1"));
});
test("finalize falls back to getInvoice when the response is unusable", async () => {
  const f = fixture({ invoices: [craInvoice()], provider: {
    finalize: async () => { throw new ProviderError("Qonto returned an unexpected response.", 502); },
    getInvoice: async (id) => remoteInvoice({ id, status: "finalized", number: "F-2026-0043" }),
  } });
  const r = await f.request("POST", { body: { action: "finalize", invoiceId: "inv-1" } });
  assert.equal(r.code, 200);
  assert.equal(f.tables.invoices[0].number, "F-2026-0043");
  assert.equal(f.tables.invoices[0].status, "finalized");
});
test("finalize surfaces the provider error when the invoice is still a draft", async () => {
  const f = fixture({ invoices: [craInvoice()], provider: { finalize: async () => { throw new ProviderError("Client address is missing", 422); } } });
  const r = await f.request("POST", { body: { action: "finalize", invoiceId: "inv-1" } });
  assert.equal(r.code, 502);
  assert.equal(r.body.error, "Client address is missing");
  assert.equal(f.tables.invoices[0].status, "draft");
});
test("cancel only applies to finalized invoices and releases the triple", async () => {
  const f = fixture({ invoices: [craInvoice()] });
  assert.equal((await f.request("POST", { body: { action: "cancel", invoiceId: "inv-1" } })).code, 409);
  f.tables.invoices[0].status = "finalized";
  const r = await f.request("POST", { body: { action: "cancel", invoiceId: "inv-1" } });
  assert.equal(r.code, 200);
  assert.equal(f.tables.invoices[0].status, "canceled");
  assert.equal(f.count("cancel"), 1);
});
test("update_draft sends all lines to the provider and saves them", async () => {
  const f = fixture();
  await f.request("POST", { body: DRAFT_REQUEST });
  const line = f.tables.invoice_lines[0];
  const r = await f.request("POST", { body: { action: "update_draft", invoiceId: f.tables.invoices[0].id, dueDate: "2026-12-15", purchaseOrder: "PO-7", lines: [{ id: line.id, quantity: "17.5", unitPrice: "650.00", description: "Edited" }] } });
  assert.equal(r.code, 200);
  const [, draft] = f.calls.find((c) => c.name === "updateDraft").args;
  assert.equal(draft.dueDate, "2026-12-15");
  assert.equal(draft.purchaseOrder, "PO-7");
  assert.deepEqual(draft.lines.map((l) => [l.quantity, l.unitPrice, l.description]), [["17.5", "650.00", "Edited"]]);
  assert.equal(f.tables.invoice_lines[0].quantity, 17.5);
  assert.equal(f.tables.invoices[0].purchase_order, "PO-7");
});
test("update_draft and delete_draft refuse validated invoices", async () => {
  const f = fixture({ invoices: [craInvoice({ status: "finalized" })] });
  assert.equal((await f.request("POST", { body: { action: "update_draft", invoiceId: "inv-1", dueDate: "2026-12-15", purchaseOrder: "", lines: [] } })).code, 409);
  assert.equal((await f.request("POST", { body: { action: "delete_draft", invoiceId: "inv-1" } })).code, 409);
  assert.equal(f.count("updateDraft") + f.count("deleteDraft"), 0);
});
test("delete_draft removes the provider draft and our row", async () => {
  const f = fixture({ invoices: [craInvoice()] });
  const r = await f.request("POST", { body: { action: "delete_draft", invoiceId: "inv-1" } });
  assert.equal(r.code, 200);
  assert.equal(f.count("deleteDraft"), 1);
  assert.equal(f.tables.invoices.length, 0);
});
test("assign only applies to imported invoices", async () => {
  const f = fixture({ invoices: [craInvoice(), { id: "inv-imp", provider_invoice_id: "q-9", source: "imported", status: "paid", project_id: null }] });
  assert.equal((await f.request("POST", { body: { action: "assign", invoiceId: "inv-1", projectId: P2 } })).code, 409);
  const r = await f.request("POST", { body: { action: "assign", invoiceId: "inv-imp", projectId: P2 } });
  assert.equal(r.code, 200);
  assert.equal(f.tables.invoices.find((i) => i.id === "inv-imp").project_id, P2);
});
test("set_period moves an imported invoice to another month, never a CRA one", async () => {
  const f = fixture({ invoices: [craInvoice(), { id: "inv-imp", provider_invoice_id: "q-9", source: "imported", status: "paid", project_id: null, issue_date: "2026-10-03" }] });
  assert.equal((await f.request("POST", { body: { action: "set_period", invoiceId: "inv-1", month: "2026-07" } })).code, 409);
  assert.equal((await f.request("POST", { body: { action: "set_period", invoiceId: "inv-imp", month: "2026-13" } })).code, 400);
  assert.equal((await f.request("POST", { body: { action: "set_period", invoiceId: "inv-imp", month: "2026-09" } })).code, 200);
  assert.equal(f.tables.invoices.find((i) => i.id === "inv-imp").period_month, "2026-09-01");
  assert.equal((await f.request("POST", { body: { action: "set_period", invoiceId: "inv-imp", month: null } })).code, 200);
  assert.equal(f.tables.invoices.find((i) => i.id === "inv-imp").period_month, null);
});
test("assign_consultant picks a consultant staffed on the imported invoice's project", async () => {
  const OTHER = "55555555-5555-4555-8555-555555555555";
  const f = fixture({ invoices: [craInvoice(), { id: "inv-imp", provider_invoice_id: "q-9", source: "imported", status: "paid", project_id: PROJECT, employee_id: null }] });
  const detail = await f.request("GET", { query: { resource: "invoice", id: "inv-imp" } });
  assert.deepEqual(detail.body.consultants, [{ id: EMP, name: "Jane Doe" }]);
  assert.equal((await f.request("POST", { body: { action: "assign_consultant", invoiceId: "inv-1", employeeId: EMP } })).code, 409);
  assert.equal((await f.request("POST", { body: { action: "assign_consultant", invoiceId: "inv-imp", employeeId: OTHER } })).code, 400);
  const r = await f.request("POST", { body: { action: "assign_consultant", invoiceId: "inv-imp", employeeId: EMP } });
  assert.equal(r.code, 200);
  assert.equal(r.body.invoice.consultant_name, "Jane Doe");
  assert.equal((await f.request("POST", { body: { action: "assign", invoiceId: "inv-imp", projectId: P2 } })).code, 200);
  assert.equal(f.tables.invoices.find((i) => i.id === "inv-imp").employee_id, null);
});
test("link_invoice makes a Qonto import cover a CRA consultant-month", async () => {
  const f = fixture({ invoices: [{ id: "inv-imp", provider_invoice_id: "q-9", source: "imported", status: "paid", project_id: null, employee_id: null, ignored: true, billed_client_id: CLIENT }] });
  const link = (over = {}) => f.request("POST", { body: { action: "link_invoice", invoiceId: "inv-imp", projectId: PROJECT, employeeId: EMP, month: "2026-09", ...over } });
  assert.equal((await link({ employeeId: "55555555-5555-4555-8555-555555555555" })).code, 400);
  assert.equal((await link()).code, 200);
  const row = f.tables.invoices.find((i) => i.id === "inv-imp");
  assert.deepEqual([row.project_id, row.employee_id, row.period_month, row.ignored], [PROJECT, EMP, "2026-09-01", false]);
  f.tables.invoices.push(craInvoice({ id: "inv-2", period_month: "2026-10-01" }));
  assert.equal((await link({ month: "2026-10" })).code, 409);
});

test("sync keeps manual project assignment", async () => {
  const f = fixture({
    invoices: [{ id: "inv-imp", provider_invoice_id: "q-9", source: "imported", status: "finalized", project_id: "p2", number: "F-1" }],
    provider: { listInvoices: async () => [remoteInvoice({ id: "q-9", status: "paid", number: "F-1", paidAt: "2026-10-20T00:00:00Z" })] },
  });
  const r = await f.request("GET", { query: { resource: "invoices", refresh: "1" } });
  assert.equal(r.code, 200);
  const row = f.tables.invoices.find((i) => i.id === "inv-imp");
  assert.equal(row.project_id, "p2");
  assert.equal(row.status, "paid");
  assert.equal(f.tables.invoicing_settings[0].last_synced_at, "2026-10-28T09:00:00.000Z");
  assert.equal(r.body.lastSyncedAt, "2026-10-28T09:00:00.000Z");
  assert.equal(r.body.invoices.length, 1);
});
test("listing invoices without refresh never calls Qonto, even when the last sync is old", async () => {
  let calls = 0;
  const f = fixture({
    invoices: [craInvoice({ id: "inv-1", provider_invoice_id: "q-1" })],
    provider: { listInvoices: async () => { calls += 1; return []; } },
  });
  f.tables.invoicing_settings[0].last_synced_at = null;
  const r = await f.request("GET", { query: { resource: "invoices" } });
  assert.equal(r.code, 200);
  assert.equal(calls, 0);
  assert.equal(r.body.invoices.length, 1);
});
test("canceled imports never need a project", async () => {
  const base = { source: "imported", project_id: null, billed_client_id: CLIENT, issue_date: "2026-09-01", due_date: "2026-12-31", total_ttc: 100 };
  const f = fixture({ invoices: [
    { ...base, id: "imp-1", provider_invoice_id: "q-1", number: "F-1", status: "finalized" },
    { ...base, id: "imp-2", provider_invoice_id: "q-2", number: "F-2", status: "canceled" },
  ] });
  const r = await f.request("GET", { query: { resource: "invoices", tab: "unassigned" } });
  assert.equal(r.code, 200);
  assert.deepEqual(r.body.invoices.map((i) => i.number), ["F-1"]);
  assert.deepEqual(r.body.counts, { invoices: 2, unassigned: 1 });
});
test("invoices returns one filtered page with aggregates over the whole filtered set", async () => {
  const imported = (n, over = {}) => ({ id: `imp-${n}`, provider_invoice_id: `q-${n}`, source: "imported", status: "finalized", project_id: null, billed_client_id: CLIENT,
    number: `F-${n}`, issue_date: `2026-09-${String(n).padStart(2, "0")}`, period_month: "2026-09-01", due_date: "2026-12-31", total_ttc: 100, ...over });
  const f = fixture({ invoices: [
    ...Array.from({ length: 5 }, (_, k) => imported(k + 1)),
    imported(6, { status: "paid", project_id: PROJECT, period_month: "2026-08-01", issue_date: "2026-08-20" }),
    imported(7, { due_date: "2026-10-01", billed_client_id: null }),
  ] });
  const r = await f.request("GET", { query: { resource: "invoices", perPage: "2", page: "2" } });
  assert.equal(r.code, 200);
  assert.equal(r.body.total, 7);
  assert.equal(r.body.pages, 4);
  assert.deepEqual(r.body.invoices.map((i) => i.number), ["F-4", "F-3"]);
  assert.equal(r.body.invoices[0].client_name, "Acme");
  assert.deepEqual(r.body.groups, { "2026-09": { count: 6, ttc: 600 } });
  assert.equal(r.body.statusCounts.all, 7);
  assert.equal(r.body.statusCounts.Overdue, 1);
  assert.equal(r.body.statusCounts.Paid, 1);
  assert.deepEqual(r.body.kpis.unpaid, { count: 6, ttc: 600 });
  assert.deepEqual(r.body.counts, { invoices: 7, unassigned: 6 });
  assert.deepEqual(r.body.options.months, ["2026-09", "2026-08"]);

  const unassigned = await f.request("GET", { query: { resource: "invoices", tab: "unassigned", status: "Overdue" } });
  assert.deepEqual(unassigned.body.invoices.map((i) => i.number), ["F-7"]);
  // "Unpaid" (the Not paid KPI) is Validated + Overdue: everything but the paid one.
  const unpaid = await f.request("GET", { query: { resource: "invoices", status: "Unpaid" } });
  assert.equal(unpaid.body.total, 6);
  assert.ok(!unpaid.body.invoices.some((i) => i.number === "F-6"));
  assert.equal((await f.request("GET", { query: { resource: "invoices", status: "Bogus" } })).code, 400);
  const search = await f.request("GET", { query: { resource: "invoices", q: "data platform" } });
  assert.deepEqual(search.body.invoices.map((i) => i.number), ["F-6"]);
  const noClient = await f.request("GET", { query: { resource: "invoices", client: "none", from: "2026-09-07", to: "2026-09-01" } });
  assert.deepEqual(noClient.body.invoices.map((i) => i.number), ["F-7"]);
  const pastEnd = await f.request("GET", { query: { resource: "invoices", perPage: "25", page: "9" } });
  assert.equal(pastEnd.body.page, 1);
  assert.equal(pastEnd.body.invoices.length, 7);
  assert.equal((await f.request("GET", { query: { resource: "invoices", perPage: "500" } })).code, 400);
  // By client: the client's invoices (newest first), then those without a client; headers carry each group's total.
  const byClient = await f.request("GET", { query: { resource: "invoices", group: "client", perPage: "3", page: "3" } });
  assert.equal(byClient.body.group, "client");
  assert.deepEqual(byClient.body.invoices.map((i) => i.number), ["F-7"]);
  assert.deepEqual(byClient.body.groups, { "": { count: 1, ttc: 100 } });
  const allByClient = await f.request("GET", { query: { resource: "invoices", group: "client" } });
  assert.deepEqual(allByClient.body.invoices.map((i) => i.number), ["F-5", "F-4", "F-3", "F-2", "F-1", "F-6", "F-7"]);
  assert.deepEqual(allByClient.body.groups, { [CLIENT]: { count: 6, ttc: 600 }, "": { count: 1, ttc: 100 } });
  assert.equal((await f.request("GET", { query: { resource: "invoices", group: "year" } })).code, 400);
  // A column sort replaces the grouping: one flat list, no group headers.
  const byAmount = await f.request("GET", { query: { resource: "invoices", sort: "amount", dir: "desc" } });
  assert.deepEqual(byAmount.body.sort, { by: "amount", dir: "desc" });
  assert.deepEqual(byAmount.body.groups, {});
  assert.equal(byAmount.body.invoices.length, 7);
  const byIssued = await f.request("GET", { query: { resource: "invoices", sort: "issued", dir: "asc", perPage: "2" } });
  assert.deepEqual(byIssued.body.invoices.map((i) => i.number), ["F-6", "F-1"]);
  const byNumber = await f.request("GET", { query: { resource: "invoices", sort: "number", dir: "desc", perPage: "2" } });
  assert.deepEqual(byNumber.body.invoices.map((i) => i.number), ["F-7", "F-6"]);
  const byStatus = await f.request("GET", { query: { resource: "invoices", sort: "status", perPage: "1" } });
  assert.deepEqual(byStatus.body.invoices.map((i) => i.number), ["F-7"]); // overdue first
  const byProject = await f.request("GET", { query: { resource: "invoices", sort: "project", dir: "desc", perPage: "1" } });
  assert.deepEqual(byProject.body.invoices.map((i) => i.number), ["F-6"]); // no project stays last
  assert.equal((await f.request("GET", { query: { resource: "invoices", sort: "client" } })).code, 400);
  assert.equal((await f.request("GET", { query: { resource: "invoices", status: "Lost" } })).code, 400);
});
test("link-candidates lists unclaimed imports, same project first", async () => {
  const f = fixture({ invoices: [
    { id: "a", source: "imported", status: "finalized", project_id: null, billed_client_id: CLIENT, employee_id: null, period_month: "2026-09-01", issue_date: "2026-09-30" },
    { id: "b", source: "imported", status: "finalized", project_id: PROJECT, billed_client_id: CLIENT, employee_id: null, period_month: "2026-08-01", issue_date: "2026-08-31" },
    { id: "c", source: "imported", status: "canceled", project_id: PROJECT, billed_client_id: CLIENT, employee_id: null },
    { id: "d", source: "imported", status: "finalized", project_id: PROJECT, billed_client_id: CLIENT, employee_id: EMP },
    { id: "e", source: "imported", status: "finalized", project_id: P2, billed_client_id: CLIENT, employee_id: null },
  ] });
  const r = await f.request("GET", { query: { resource: "link-candidates", projectId: PROJECT, billedClientId: CLIENT, month: "2026-09" } });
  assert.equal(r.code, 200);
  assert.deepEqual(r.body.invoices.map((i) => i.id), ["b", "a"]);
});
test("sync imports unknown invoices with the provider and removes vanished drafts", async () => {
  const f = fixture({
    invoices: [craInvoice({ id: "inv-gone", provider_invoice_id: "q-gone" })],
    provider: { listInvoices: async () => [remoteInvoice({ id: "q-new", status: "finalized", number: "F-9", periodStart: "2026-09-01" })] },
  });
  const r = await f.request("GET", { query: { resource: "invoices", refresh: "1" } });
  assert.equal(r.code, 200);
  assert.deepEqual(f.tables.invoices.map((i) => [i.provider_invoice_id, i.provider, i.source, i.period_month]), [["q-new", "qonto", "imported", "2026-09-01"]]);
  assert.equal(r.body.invoices[0].client_name, "Acme");
});
test("sync stores imported invoice lines, links by line title and leaves CRA lines alone", async () => {
  const line = (title, description = "") => ({ title, description, quantity: "2", unit: "jour", unitPrice: "650.00", vatRate: "0.2" });
  let remoteLines = [line("Mission Data Platform – Octobre", "Assistance technique")];
  const f = fixture({
    invoices: [craInvoice()],
    provider: { listInvoices: async () => [remoteInvoice(), remoteInvoice({ id: "q-new", status: "finalized", number: "F-9", lines: remoteLines })] },
  });
  f.tables.invoice_lines.push({ id: "cra-line", invoice_id: "inv-1", position: 0, title: "Ours", description: "", quantity: 18, unit: "jour", unit_price: 650, vat_rate: 0.2 });
  await f.request("GET", { query: { resource: "invoices", refresh: "1" } });
  const imported = f.tables.invoices.find((i) => i.provider_invoice_id === "q-new");
  assert.equal(imported.project_id, PROJECT);
  const linesOf = (id) => f.tables.invoice_lines.filter((l) => l.invoice_id === id).map((l) => [l.position, l.title, l.description, l.quantity, l.unit_price]);
  assert.deepEqual(linesOf(imported.id), [[0, "Mission Data Platform – Octobre", "Assistance technique", 2, 650]]);
  assert.deepEqual(linesOf("inv-1"), [[0, "Ours", "", 18, 650]]);
  remoteLines = [line("Data Platform – revised")];
  await f.request("GET", { query: { resource: "invoices", refresh: "1" } });
  assert.deepEqual(linesOf(imported.id), [[0, "Data Platform – revised", "", 2, 650]]);
});
test("a Qonto draft absent from Pennylane's list is not removed", async () => {
  const f = fixture({
    pennylaneToken: "pl",
    invoices: [craInvoice(), plInvoice({ id: "inv-pl-gone", provider_invoice_id: "pl-gone" })],
    provider: { listInvoices: async () => [remoteInvoice({ id: "q-1" })] },
    pennylane: { listInvoices: async () => [], getInvoice: async () => { throw new ProviderError("Not found", 404); } },
  });
  const r = await f.request("GET", { query: { resource: "invoices", refresh: "1" } });
  assert.equal(r.code, 200);
  assert.deepEqual(f.tables.invoices.map((i) => i.id), ["inv-1"]);
  assert.equal(f.count("listInvoices", "qonto"), 1);
  assert.equal(f.count("listInvoices", "pennylane"), 1);
});
test("one provider failing does not block the other", async () => {
  const f = fixture({
    pennylaneToken: "pl",
    invoices: [craInvoice()],
    provider: { listInvoices: async () => [remoteInvoice({ id: "q-1", number: "F-7", status: "finalized" })] },
    pennylane: { listInvoices: async () => { throw new ProviderError("Unauthorized", 401); } },
  });
  const r = await f.request("GET", { query: { resource: "invoices", refresh: "1" } });
  assert.equal(r.code, 200);
  assert.equal(r.body.syncError, "Pennylane: Unauthorized");
  assert.equal(f.tables.invoices.find((i) => i.id === "inv-1").number, "F-7");
  assert.equal(f.tables.invoicing_settings[0].last_synced_at, "2026-10-28T09:00:00.000Z");
});
test("imported Pennylane invoices are stored with provider pennylane and auto-linked by client link", async () => {
  const f = fixture({
    pennylaneToken: "pl", issueWith: "pennylane",
    pennylane: { listInvoices: async () => [remoteInvoice({ id: "q-1", clientId: "pl-1", status: "finalized", number: "PL-9", invoiceUrl: "https://pl.test/file?sig=1", lines: [{ title: "Mission", description: "", quantity: "1", unit: "jour", unitPrice: "650.00", vatRate: "0.2" }] })] },
    provider: { listInvoices: async () => [remoteInvoice({ id: "q-1" })] },
  });
  f.tables.invoicing_client_links.push({ ...plClientLink });
  const r = await f.request("GET", { query: { resource: "invoices", refresh: "1" } });
  assert.equal(r.code, 200);
  const rows = f.tables.invoices.map((i) => [i.provider, i.provider_invoice_id, i.billed_client_id, i.invoice_url]);
  assert.deepEqual(rows.sort(), [["pennylane", "q-1", CLIENT, null], ["qonto", "q-1", CLIENT, "https://qonto.test/i/q-1"]].sort());
  const pl = f.tables.invoices.find((i) => i.provider === "pennylane");
  assert.deepEqual(f.tables.invoice_lines.map((l) => l.invoice_id), [pl.id]);
});
test("invoices list skips sync when it ran less than 5 minutes ago", async () => {
  const f = fixture({ lastSyncedAt: "2026-10-28T08:57:00Z" });
  const r = await f.request("GET", { query: { resource: "invoices" } });
  assert.equal(r.code, 200);
  assert.equal(f.count("listInvoices"), 0);
});
test("month and project resources list consultant months to invoice", async () => {
  const f = fixture();
  const month = await f.request("GET", { query: { resource: "month", month: "2026-09" } });
  assert.equal(month.code, 200);
  assert.equal(month.body.rows.length, 1);
  assert.equal(month.body.rows[0].consultantName, "Jane Doe");
  assert.equal(month.body.rows[0].amountHt, "11700.00");
  const project = await f.request("GET", { query: { resource: "project", projectId: PROJECT } });
  assert.equal(project.code, 200);
  assert.deepEqual(project.body.rows.map((r) => [r.employeeId, r.status, r.profile]), [[EMP, "not_invoiced", "Data Engineer"]]);
  assert.deepEqual(project.body.totals, { invoicedHt: "0.00", paidTtc: "0.00", outstandingTtc: "0.00" });
});
test("project totals sum validated and paid invoices", async () => {
  const f = fixture({ invoices: [
    craInvoice({ status: "finalized", total_ht: 100.1, total_ttc: 120.12 }),
    craInvoice({ id: "inv-2", period_month: "2026-08-01", status: "paid", total_ht: 200.2, total_ttc: 240.24 }),
    craInvoice({ id: "inv-3", period_month: "2026-07-01", status: "draft", total_ht: 999, total_ttc: 999 }),
  ] });
  const r = await f.request("GET", { query: { resource: "project", projectId: PROJECT } });
  assert.deepEqual(r.body.totals, { invoicedHt: "300.30", paidTtc: "240.24", outstandingTtc: "120.12" });
  assert.equal(r.body.rows.length, 0);
  assert.deepEqual(r.body.consultants, [{ id: EMP, name: "Jane Doe" }]);
});
test("project resource tags invoices and pending months with their TJM profile", async () => {
  const f = fixture({ invoices: [
    craInvoice({ status: "finalized", total_ht: 100 }),
    craInvoice({ id: "inv-imp", source: "imported", period_month: null, issue_date: "2026-09-05", status: "paid" }),
    craInvoice({ id: "inv-none", source: "imported", employee_id: null, period_month: null, issue_date: "2026-09-05" }),
  ] });
  f.tables.invoice_lines.push({ id: "l-1", invoice_id: "inv-1", position: 0, pricing_line: "Lead Data Engineer" });
  const r = await f.request("GET", { query: { resource: "project", projectId: PROJECT } });
  assert.equal(r.code, 200);
  assert.deepEqual(r.body.profiles, ["Data Engineer"]);
  // Lines win; else the consultant's staffing for the month before issue; else none.
  assert.deepEqual(Object.fromEntries(r.body.invoices.map((i) => [i.id, i.profile])), { "inv-1": "Lead Data Engineer", "inv-imp": "Data Engineer", "inv-none": null });
});
test("invoice resource returns lines and events", async () => {
  const f = fixture();
  const created = await f.request("POST", { body: DRAFT_REQUEST });
  const r = await f.request("GET", { query: { resource: "invoice", id: created.body.invoice.id } });
  assert.equal(r.code, 200);
  assert.equal(r.body.invoice.id, created.body.invoice.id);
  assert.equal(r.body.lines.length, 1);
  assert.equal(r.body.events[0].kind, "create_draft");
});

// ---------- routing by provider ----------
const plClientLink = { client_id: CLIENT, provider: "pennylane", provider_client_id: "pl-1", provider_client_name: "Acme PL" };
const plProductLink = { project_id: PROJECT, pricing_line: "Data Engineer", provider: "pennylane", provider_product_id: "plp-1", title: "Conseil Pennylane", description: "Assistance PL", unit: "jour", vat_rate: 0.2, vat_code: "FR_200" };
const plInvoice = (o = {}) => craInvoice({ provider: "pennylane", provider_invoice_id: "pl-inv-1", provider_client_id: "pl-1", ...o });

test("new draft goes to Pennylane with the Pennylane customer and VAT code", async () => {
  const f = fixture({ pennylaneToken: "pl" });
  f.tables.invoicing_client_links.push({ ...plClientLink });
  f.tables.invoicing_product_links.push({ ...plProductLink });
  const r = await f.request("POST", { body: DRAFT_REQUEST });
  assert.equal(r.code, 200, JSON.stringify(r.body));
  assert.equal(f.count("createDraft", "pennylane"), 1);
  assert.equal(f.count("createDraft", "qonto"), 0);
  const [draft] = f.calls.find((c) => c.name === "createDraft").args;
  assert.equal(draft.clientId, "pl-1");
  assert.equal(draft.lines[0].vatCode, "FR_200");
  assert.equal(draft.lines[0].title, "Conseil Pennylane");
  const [row] = f.tables.invoices;
  assert.equal(row.provider, "pennylane");
  assert.equal(row.provider_invoice_id, "pl-inv-1");
  assert.equal(row.invoice_url, null);
  assert.equal(f.tables.invoice_lines[0].vat_code, "FR_200");
});
test("client linked in Qonto only blocks a Pennylane draft", async () => {
  const f = fixture({ pennylaneToken: "pl" });
  f.tables.invoicing_product_links.push({ ...plProductLink });
  const r = await f.request("POST", { body: DRAFT_REQUEST });
  assert.equal(r.code, 422);
  assert.equal(r.body.error, "Link this client to Pennylane first.");
  assert.equal(f.calls.length, 0);
  assert.equal(f.tables.invoices.length, 0);
});
test("pricing line linked in Qonto only blocks a Pennylane draft", async () => {
  const f = fixture({ pennylaneToken: "pl" });
  f.tables.invoicing_client_links.push({ ...plClientLink });
  const r = await f.request("POST", { body: DRAFT_REQUEST });
  assert.equal(r.code, 422);
  assert.equal(r.body.error, "Link this pricing line to a Pennylane service first.");
  assert.equal(f.calls.length, 0);
});
test("existing Qonto draft finalizes in Qonto when issuing with Pennylane", async () => {
  const f = fixture({ pennylaneToken: "pl", invoices: [craInvoice()] });
  const r = await f.request("POST", { body: { action: "finalize", invoiceId: "inv-1" } });
  assert.equal(r.code, 200);
  assert.equal(f.count("finalize", "qonto"), 1);
  assert.equal(f.calls.filter((c) => c.provider === "pennylane").length, 0);
  assert.equal(f.tables.invoices[0].invoice_url, "https://qonto.test/i/q-1");
});
test("existing Qonto draft regenerates from its Qonto service when issuing with Pennylane", async () => {
  const f = fixture({ pennylaneToken: "pl", invoices: [craInvoice()] });
  f.tables.invoicing_product_links.push({ ...plProductLink });
  const r = await f.request("POST", { body: { action: "regenerate_draft", invoiceId: "inv-1" } });
  assert.equal(r.code, 200, JSON.stringify(r.body));
  assert.equal(f.count("updateDraft", "qonto"), 1);
  const [, draft] = f.calls.find((c) => c.name === "updateDraft").args;
  assert.equal(draft.lines[0].title, "Prestation de conseil");
  assert.equal(draft.lines[0].vatCode, undefined);
});
test("finalizing a Pennylane draft never stores its file URL", async () => {
  const f = fixture({ pennylaneToken: "pl", invoices: [plInvoice()], pennylane: {
    finalize: async (id) => remoteInvoice({ id, status: "finalized", number: "PL-1", invoiceUrl: "https://pl.test/file?sig=1" }),
  } });
  const r = await f.request("POST", { body: { action: "finalize", invoiceId: "inv-1" } });
  assert.equal(r.code, 200);
  assert.equal(f.count("finalize", "pennylane"), 1);
  assert.equal(f.tables.invoices[0].invoice_url, null);
});
test("an invoice of an unconnected provider asks to connect it", async () => {
  const f = fixture({ secret: null, pennylaneToken: "pl", invoices: [craInvoice()] });
  const r = await f.request("POST", { body: { action: "finalize", invoiceId: "inv-1" } });
  assert.equal(r.code, 409);
  assert.equal(r.body.error, "Connect Qonto in Invoicing settings first.");
  assert.equal(f.calls.length, 0);
});
test("cancel on a Pennylane invoice returns 409 without calling Pennylane", async () => {
  const f = fixture({ pennylaneToken: "pl", invoices: [plInvoice({ status: "finalized", number: "PL-1" })] });
  const r = await f.request("POST", { body: { action: "cancel", invoiceId: "inv-1" } });
  assert.equal(r.code, 409);
  assert.equal(r.body.error, "Cancel this invoice in Pennylane with a credit note.");
  assert.equal(f.calls.length, 0);
  assert.equal(f.tables.invoices[0].status, "finalized");
});
test("send of a Pennylane invoice already emailed returns 409; resend goes through", async () => {
  const f = fixture({ pennylaneToken: "pl", invoices: [plInvoice({ status: "finalized", number: "PL-1" })], pennylane: {
    send: async (_id, _m, opts) => { if (!opts?.resend) throw new ProviderError("This invoice was already sent.", 409); },
  } });
  const first = await f.request("POST", { body: { action: "send", invoiceId: "inv-1" } });
  assert.equal(first.code, 409);
  assert.equal(first.body.error, "This invoice was already sent.");
  assert.equal(f.tables.invoices[0].sent_at, null);
  const again = await f.request("POST", { body: { action: "send", invoiceId: "inv-1", resend: true } });
  assert.equal(again.code, 200);
  const sends = f.calls.filter((c) => c.name === "send");
  assert.ok(sends.every((c) => c.provider === "pennylane"));
  assert.deepEqual(sends[1].args[2], { resend: true });
  assert.equal(f.tables.invoices[0].sent_at, "2026-10-28T09:00:00.000Z");
});
test("link_client keeps the Qonto link when linking Pennylane", async () => {
  const f = fixture({ pennylaneToken: "pl" });
  const r = await f.request("POST", { body: { action: "link_client", provider: "pennylane", clientId: CLIENT, providerClientId: "pl-1", providerClientName: "Acme PL" } });
  assert.equal(r.code, 200);
  assert.equal(f.ops[0].options.onConflict, "client_id,provider");
  assert.deepEqual(f.tables.invoicing_client_links.map((l) => [l.provider, l.provider_client_id]).sort(), [["pennylane", "pl-1"], ["qonto", "qc-1"]]);
  const qonto = await f.request("GET", { query: { resource: "provider-clients", provider: "qonto" } });
  assert.deepEqual(qonto.body.links.map((l) => l.provider_client_id), ["qc-1"]);
  assert.equal(f.count("listClients", "qonto"), 1);
  const unlink = await f.request("POST", { body: { action: "link_client", provider: "pennylane", clientId: CLIENT, providerClientId: null } });
  assert.equal(unlink.code, 200);
  assert.deepEqual(f.tables.invoicing_client_links.map((l) => l.provider), ["qonto"]);
});
test("link_product stores the Pennylane VAT code beside the Qonto link and refuses unknown codes", async () => {
  const f = fixture({ pennylaneToken: "pl" });
  const product = { id: "plp-1", title: "Conseil", description: "", unit: "jour", unitPrice: "600.00", vatRate: "0.2", vatCode: "FR_200" };
  const r = await f.request("POST", { body: { action: "link_product", projectId: PROJECT, pricingLine: "Data Engineer", product } });
  assert.equal(r.code, 200);
  assert.equal(f.ops[0].options.onConflict, "project_id,pricing_line,provider");
  const links = f.tables.invoicing_product_links;
  assert.deepEqual(links.map((l) => [l.provider, l.vat_code ?? null]).sort(), [["pennylane", "FR_200"], ["qonto", null]]);
  const bad = await f.request("POST", { body: { action: "link_product", projectId: PROJECT, pricingLine: "Data Engineer", product: { ...product, vatRate: null, vatCode: "FR_XX" } } });
  assert.equal(bad.code, 422);
  assert.equal(bad.body.error, "Pennylane VAT code FR_XX isn't supported yet.");
  const unlink = await f.request("POST", { body: { action: "link_product", provider: "pennylane", projectId: PROJECT, pricingLine: "Data Engineer", product: null } });
  assert.equal(unlink.code, 200);
  assert.deepEqual(f.tables.invoicing_product_links.map((l) => l.provider), ["qonto"]);
});
test("invoice-pdf returns a fresh Pennylane URL", async () => {
  const f = fixture({ pennylaneToken: "pl", invoices: [plInvoice({ status: "finalized" }), craInvoice({ id: "inv-q", invoice_url: "https://qonto.test/i/q-1" })], pennylane: {
    getInvoice: async (id) => remoteInvoice({ id, status: "finalized", invoiceUrl: "https://pl.test/file?sig=fresh" }),
  } });
  const r = await f.request("GET", { query: { resource: "invoice-pdf", id: "inv-1" } });
  assert.equal(r.code, 200);
  assert.deepEqual(r.body, { url: "https://pl.test/file?sig=fresh" });
  assert.equal(f.count("getInvoice", "pennylane"), 1);
  assert.equal(f.tables.invoices[0].invoice_url ?? null, null);
  const q = await f.request("GET", { query: { resource: "invoice-pdf", id: "inv-q" } });
  assert.deepEqual(q.body, { url: "https://qonto.test/i/q-1" });
  assert.equal(f.count("getInvoice", "qonto"), 0);
});

// ---------- client payments ----------
const credit = (o = {}) => ({ id: "t1", settledAt: "2026-11-12T10:00:00Z", amountCents: 720000, currency: "EUR", counterparty: "Acme", label: "VIR", reference: null, note: null, ...o });
const openInvoice = (o = {}) => craInvoice({ status: "finalized", number: "F-2026-041", issue_date: "2026-10-31", total_ttc: 7200, ...o });
const payFixture = (o = {}) => fixture({
  invoices: o.invoices ?? [openInvoice(o.invoice ?? {})],
  failures: o.failures,
  provider: { listCredits: async () => ({ credits: [credit()], truncated: false }), getCredit: async () => credit(), ...(o.provider ?? {}) },
});
const PAY = { action: "mark_paid_from_credit", invoiceId: "inv-1", creditId: "t1" };

test("payments lists credits with ranked candidates", async () => {
  const f = payFixture();
  const r = await f.request("GET", { query: { resource: "payments" } });
  assert.equal(r.code, 200);
  const c = r.body.matched[0].candidates[0];
  assert.equal(c.invoiceId, "inv-1");
  assert.equal(c.why, "name");
  assert.equal(c.invoice.number, "F-2026-041");
  assert.equal(c.invoice.clientName, "Acme");
  assert.equal(r.body.windowStart, "2026-08-29");
  assert.equal(r.body.openInvoices.length, 1);
  assert.deepEqual(f.calls.find((x) => x.name === "listCredits").args, ["2026-08-29"]);
});
test("payments never suggests Pennylane invoices", async () => {
  const f = payFixture({ invoices: [openInvoice(), openInvoice({ id: "inv-pl", provider: "pennylane", provider_invoice_id: "pl-inv-1", number: "PL-1" })], pennylaneToken: undefined });
  const r = await f.request("GET", { query: { resource: "payments" } });
  assert.equal(r.code, 200);
  assert.deepEqual(r.body.openInvoices.map((i) => i.id), ["inv-1"]);
  assert.deepEqual(r.body.matched[0].candidates.map((c) => c.invoiceId), ["inv-1"]);
});
test("payments reads Qonto credits even when Pennylane issues new invoices", async () => {
  const f = fixture({ pennylaneToken: "pl", issueWith: "pennylane", invoices: [openInvoice()], provider: { listCredits: async () => ({ credits: [credit()], truncated: false }) } });
  const r = await f.request("GET", { query: { resource: "payments" } });
  assert.equal(r.code, 200);
  assert.equal(f.count("listCredits", "qonto"), 1);
  assert.equal(f.count("listCredits", "pennylane"), 0);
});
test("payments without Qonto returns no suggestions and a note", async () => {
  const f = fixture({ secret: null, pennylaneToken: "pl", invoices: [openInvoice()] });
  const r = await f.request("GET", { query: { resource: "payments" } });
  assert.equal(r.code, 200);
  assert.equal(r.body.note, "Connect Qonto to match bank payments.");
  assert.deepEqual([r.body.matched, r.body.unmatched, r.body.openInvoices], [[], [], []]);
  assert.equal(f.calls.length, 0);
});
test("payment-accounts always lists Qonto accounts, and is empty without Qonto", async () => {
  const both = fixture({ pennylaneToken: "pl", issueWith: "pennylane" });
  assert.deepEqual((await both.request("GET", { query: { resource: "payment-accounts" } })).body, { accounts: [{ iban: "FR76", name: "Main" }] });
  assert.equal(both.count("listPaymentAccounts", "pennylane"), 0);
  const none = fixture({ secret: null, pennylaneToken: "pl" });
  const r = await none.request("GET", { query: { resource: "payment-accounts" } });
  assert.equal(r.code, 200);
  assert.deepEqual(r.body, { accounts: [] });
});
test("payments skips credits already used in a marked_paid event", async () => {
  const f = payFixture();
  f.tables.invoice_events.push({ invoice_id: "inv-x", kind: "marked_paid", created_at: "2026-11-13T09:00:00.000Z", detail: { creditId: "t1" } });
  const r = await f.request("GET", { query: { resource: "payments" } });
  assert.equal(r.body.matched.length, 0);
  assert.equal(r.body.unmatched.length, 0);
});
test("mark_paid_from_credit marks paid in Qonto and records the credit", async () => {
  const f = payFixture();
  const r = await f.request("POST", { body: PAY });
  assert.equal(r.code, 200);
  assert.deepEqual(f.calls.find((x) => x.name === "markPaid").args, ["q-1", "2026-11-12"]);
  assert.equal(f.tables.invoices[0].status, "paid");
  assert.ok(f.tables.invoices[0].paid_at.startsWith("2026-11-12"));
  const events = f.tables.invoice_events.filter((e) => e.kind === "marked_paid");
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].detail, { creditId: "t1", paidAt: "2026-11-12", counterparty: "Acme", amount: "7200.00" });
});
test("mark paid refuses a Pennylane invoice", async () => {
  const f = payFixture({ invoice: { provider: "pennylane", provider_invoice_id: "pl-inv-1" } });
  const r = await f.request("POST", { body: PAY });
  assert.equal(r.code, 409);
  assert.equal(r.body.error, "Pennylane marks this invoice paid from its own bank matching. Refresh the invoices list.");
  assert.equal(f.calls.length, 0);
  assert.equal(f.tables.invoices[0].status, "finalized");
});
test("mark paid uses Qonto even when Pennylane issues new invoices", async () => {
  const f = fixture({ pennylaneToken: "pl", issueWith: "pennylane", invoices: [openInvoice()], provider: { getCredit: async () => credit() } });
  const r = await f.request("POST", { body: PAY });
  assert.equal(r.code, 200);
  assert.equal(f.count("markPaid", "qonto"), 1);
  assert.equal(f.count("markPaid", "pennylane"), 0);
});
test("mark_paid_from_credit sends the Paris day", async () => {
  const f = payFixture({ provider: { getCredit: async () => credit({ settledAt: "2026-10-31T23:30:00Z" }) } });
  await f.request("POST", { body: PAY });
  assert.equal(f.calls.find((x) => x.name === "markPaid").args[1], "2026-11-01");
});
test("mark_paid_from_credit succeeds from the re-read when markPaid is unusable", async () => {
  const f = payFixture({ provider: {
    markPaid: async (id) => remoteInvoice({ id, status: "finalized" }),
    getInvoice: async (id) => remoteInvoice({ id, status: "paid", paidAt: "2026-11-12" }),
  } });
  const r = await f.request("POST", { body: PAY });
  assert.equal(r.code, 200);
  assert.equal(f.tables.invoices[0].status, "paid");
});
test("mark_paid_from_credit: a Qonto error changes nothing", async () => {
  const f = payFixture({ provider: {
    markPaid: async () => { throw new ProviderError("nope", 422); },
    getInvoice: async (id) => remoteInvoice({ id, status: "finalized" }),
  } });
  const r = await f.request("POST", { body: PAY });
  assert.equal(r.code, 502);
  assert.equal(f.tables.invoices[0].status, "finalized");
  assert.equal(f.tables.invoice_events.length, 0);
});
test("mark_paid_from_credit needs a finalized invoice", async () => {
  for (const status of ["paid", "draft"]) {
    const f = payFixture({ invoice: { status } });
    const r = await f.request("POST", { body: PAY });
    assert.equal(r.code, 409);
    assert.equal(f.count("markPaid"), 0);
  }
});
test("mark_paid_from_credit refuses a credit already used", async () => {
  const f = payFixture();
  f.tables.invoice_events.push({ invoice_id: "inv-x", kind: "marked_paid", created_at: "2026-11-13T09:00:00.000Z", detail: { creditId: "t1" } });
  const r = await f.request("POST", { body: PAY });
  assert.equal(r.code, 409);
  assert.equal(f.count("markPaid"), 0);
});
test("mark_paid_from_credit requires the exact invoice amount", async () => {
  const f = payFixture({ provider: { getCredit: async () => credit({ amountCents: 700000 }) } });
  const r = await f.request("POST", { body: PAY });
  assert.equal(r.code, 409);
  assert.equal(r.body.error, "The payment amount does not match this invoice.");
  assert.equal(f.count("markPaid"), 0);
});
test("mark_paid_from_credit: unknown or non-completed credit is 404", async () => {
  for (const getCredit of [async () => null, async () => { throw new ProviderError("missing", 404); }]) {
    const f = payFixture({ provider: { getCredit } });
    const r = await f.request("POST", { body: PAY });
    assert.equal(r.code, 404);
    assert.equal(r.body.error, "Payment not found in Qonto.");
  }
});

// Every invoices / invoice_events read made by the payments code must be bounded (PostgREST caps at 1000 rows).
const bounded = (read) => read.range !== null
  || read.filters.some(([op, c]) => (op === "gte" || op === "gt") && ["created_at", "paid_at"].includes(c));
test("payments reads only bounded slices of invoices and events", async () => {
  const f = payFixture();
  await f.request("GET", { query: { resource: "payments" } });
  const reads = f.reads.filter((r) => r.table === "invoices" || r.table === "invoice_events");
  assert.ok(reads.length >= 2);
  for (const read of reads) assert.ok(bounded(read), `unbounded read of ${read.table}: ${JSON.stringify(read.filters)}`);
  const events = reads.find((r) => r.table === "invoice_events");
  assert.ok(events.filters.some(([op, c, v]) => op === "gte" && c === "created_at" && v <= "2026-08-29"));
});
test("payments: an old marked_paid event before the window changes nothing", async () => {
  const f = payFixture();
  f.tables.invoice_events.push({ invoice_id: "inv-old", kind: "marked_paid", created_at: "2025-01-10T09:00:00.000Z", detail: { creditId: "ancient" } });
  const r = await f.request("GET", { query: { resource: "payments" } });
  assert.equal(r.code, 200);
  assert.equal(r.body.matched.length, 1);
  assert.equal(r.body.matched[0].credit.id, "t1");
});
test("payments: paid invoices are read only near the window, open ones in pages", async () => {
  const f = payFixture({ invoices: [
    openInvoice(),
    openInvoice({ id: "inv-paid-old", status: "paid", paid_at: "2025-03-01", total_ttc: 1 }),
  ] });
  const r = await f.request("GET", { query: { resource: "payments" } });
  assert.equal(r.body.openInvoices.length, 1);
  const invoiceReads = f.reads.filter((x) => x.table === "invoices");
  assert.ok(invoiceReads.some((x) => x.filters.some(([op, c, v]) => op === "eq" && c === "status" && v === "finalized") && x.range));
  assert.ok(invoiceReads.some((x) => x.filters.some(([op, c, v]) => op === "gte" && c === "paid_at" && v === "2026-08-24")));
});
test("payments: a credit with every candidate claimed elsewhere has topClaimed", async () => {
  const f = payFixture({ provider: { listCredits: async () => ({ credits: [credit(), credit({ id: "t0", settledAt: "2026-11-01T10:00:00Z" })], truncated: false }) } });
  const r = await f.request("GET", { query: { resource: "payments" } });
  const byId = Object.fromEntries(r.body.matched.map((m) => [m.credit.id, m]));
  assert.equal(byId.t0.topClaimed, false);
  assert.equal(byId.t1.topClaimed, true);
});
test("mark_paid_from_credit reads only events since the credit settled", async () => {
  const f = payFixture();
  await f.request("POST", { body: PAY });
  const events = f.reads.filter((r) => r.table === "invoice_events");
  assert.equal(events.length, 1);
  assert.ok(events[0].filters.some(([op, c, v]) => op === "eq" && c === "kind" && v === "marked_paid"));
  const since = events[0].filters.find(([op, c]) => op === "gte" && c === "created_at");
  assert.ok(since && since[2] <= "2026-11-12T10:00:00.000Z" && since[2] >= "2026-11-10");
});
test("mark_paid_from_credit still refuses a used credit among many old events", async () => {
  const f = payFixture();
  for (let i = 0; i < 1200; i++) f.tables.invoice_events.push({ invoice_id: `old-${i}`, kind: "marked_paid", created_at: "2025-06-01T09:00:00.000Z", detail: { creditId: `c-${i}` } });
  f.tables.invoice_events.push({ invoice_id: "inv-x", kind: "marked_paid", created_at: "2026-11-12T11:00:00.000Z", detail: { creditId: "t1" } });
  const r = await f.request("POST", { body: PAY });
  assert.equal(r.code, 409);
  assert.equal(r.body.error, "This payment is already linked to an invoice.");
  assert.equal(f.count("markPaid"), 0);
});
test("mark_paid_from_credit warns specifically when the payment link cannot be saved", async () => {
  const f = payFixture({ failures: { "invoice_events.insert": { message: "boom" } } });
  const r = await f.request("POST", { body: PAY });
  assert.equal(r.code, 200);
  assert.equal(f.tables.invoices[0].status, "paid");
  assert.equal(r.body.warning, "The invoice is marked paid, but the payment link could not be saved; this payment may reappear in Payments — don't link it again.");
});

// ---------- final review fixes ----------
test("saving a first Pennylane token without issueWith makes Pennylane the issuer; an explicit qonto stays", async () => {
  const f = fixture({ issueWith: "qonto" });
  const body = { action: "save_settings", login: "org", pennylaneToken: "pl-new", iban: "FR76", staging: false, dueDays: 30, startMonth: "2026-01" };
  const r = await f.request("POST", { body });
  assert.equal(r.code, 200);
  assert.equal(f.ops[0].value.options.issue_with, "pennylane");
  const g = fixture({ issueWith: "qonto" });
  const kept = await g.request("POST", { body: { ...body, issueWith: "qonto" } });
  assert.equal(kept.code, 200);
  assert.equal(g.ops[0].value.options.issue_with, "qonto");
  // Replacing an already connected token keeps the stored choice.
  const h = fixture({ issueWith: "qonto", pennylaneToken: "pl-old" });
  await h.request("POST", { body });
  assert.equal(h.ops[0].value.options.issue_with, "qonto");
});

test("a second sync makes no payment lookups for invoices already paid and keeps their paid_at", async () => {
  const seen = [];
  const f = fixture({
    pennylaneToken: "pl",
    invoices: [
      plInvoice({ id: "inv-paid", provider_invoice_id: "pl-paid", source: "imported", status: "paid", paid_at: "2026-10-01T00:00:00Z" }),
      plInvoice({ id: "inv-open", provider_invoice_id: "pl-open", source: "imported", status: "finalized", paid_at: null }),
    ],
    pennylane: { listInvoices: async (opts) => {
      seen.push([...(opts?.knownPaid ?? [])]);
      return [remoteInvoice({ id: "pl-paid", status: "paid", paidAt: null }), remoteInvoice({ id: "pl-open", status: "paid", paidAt: null })];
    } },
  });
  const r = await f.request("GET", { query: { resource: "invoices", refresh: "1" } });
  assert.equal(r.code, 200);
  assert.deepEqual(seen, [["pl-paid"]]);
  const byId = (id) => f.tables.invoices.find((i) => i.id === id);
  assert.equal(byId("inv-paid").paid_at, "2026-10-01T00:00:00Z");
  assert.equal(byId("inv-open").paid_at, "2026-10-28T09:00:00.000Z");
  await f.request("GET", { query: { resource: "invoices", refresh: "1" } });
  assert.deepEqual(seen[1].sort(), ["pl-open", "pl-paid"]);
});

test("sync keeps stored lines of imported invoices whose lines were not fetched", async () => {
  const f = fixture({
    pennylaneToken: "pl",
    invoices: [
      plInvoice({ id: "inv-paid", provider_invoice_id: "pl-paid", source: "imported", status: "paid", paid_at: "2026-10-01T00:00:00Z" }),
      plInvoice({ id: "inv-open", provider_invoice_id: "pl-open", source: "imported", status: "finalized" }),
    ],
    pennylane: { listInvoices: async () => [
      remoteInvoice({ id: "pl-paid", status: "paid", paidAt: null, lines: [], linesFetched: false }),
      remoteInvoice({ id: "pl-open", lines: [{ title: "New", description: "", quantity: "1", unit: "day", unitPrice: "10", vatRate: "0.2" }] }),
    ] },
  });
  f.tables.invoice_lines.push({ id: "old", invoice_id: "inv-paid", position: 0, title: "Kept", description: "", quantity: 1, unit: "day", unit_price: 1, vat_rate: 0.2 });
  const r = await f.request("GET", { query: { resource: "invoices", refresh: "1" } });
  assert.equal(r.code, 200);
  assert.deepEqual(f.tables.invoice_lines.map((l) => [l.invoice_id, l.title]).sort(), [["inv-open", "New"], ["inv-paid", "Kept"]]);
});

test("a Pennylane draft missing from the list is removed only once Pennylane answers 404", async () => {
  const f = fixture({
    pennylaneToken: "pl", secret: null,
    invoices: [plInvoice({ id: "inv-there", provider_invoice_id: "pl-there" }), plInvoice({ id: "inv-gone", provider_invoice_id: "pl-gone" }), plInvoice({ id: "inv-err", provider_invoice_id: "pl-err" })],
    pennylane: {
      listInvoices: async () => [],
      getInvoice: async (id) => {
        if (id === "pl-gone") throw new ProviderError("Not found", 404);
        if (id === "pl-err") throw new ProviderError("Server error", 500);
        return remoteInvoice({ id, status: "draft" });
      },
    },
  });
  const r = await f.request("GET", { query: { resource: "invoices", refresh: "1" } });
  assert.equal(r.code, 200);
  assert.deepEqual(f.tables.invoices.map((i) => i.id).sort(), ["inv-err", "inv-there"]);
  assert.equal(f.count("getInvoice", "pennylane"), 3);
});

test("Pennylane draft lines carry the linked product id, on create and on update", async () => {
  const f = fixture({ pennylaneToken: "pl" });
  f.tables.invoicing_client_links.push({ ...plClientLink });
  f.tables.invoicing_product_links.push({ ...plProductLink });
  const r = await f.request("POST", { body: DRAFT_REQUEST });
  assert.equal(r.code, 200, JSON.stringify(r.body));
  const [draft] = f.calls.find((c) => c.name === "createDraft").args;
  assert.equal(draft.lines[0].productId, "plp-1");
  const line = f.tables.invoice_lines[0];
  const u = await f.request("POST", { body: { action: "update_draft", invoiceId: f.tables.invoices[0].id, dueDate: "2026-11-30", purchaseOrder: "", lines: [{ id: line.id, quantity: "10", unitPrice: "650", description: "x" }] } });
  assert.equal(u.code, 200, JSON.stringify(u.body));
  const [, updated] = f.calls.find((c) => c.name === "updateDraft").args;
  assert.equal(updated.lines[0].productId, "plp-1");
});

test("payments reads only Qonto client links for name matching", async () => {
  const f = payFixture();
  await f.request("GET", { query: { resource: "payments" } });
  const read = f.reads.find((x) => x.table === "invoicing_client_links");
  assert.ok(read.filters.some(([op, c, v]) => op === "eq" && c === "provider" && v === "qonto"), JSON.stringify(read.filters));
});

test("link_product refuses a Pennylane service with no VAT code", async () => {
  const f = fixture({ pennylaneToken: "pl" });
  const r = await f.request("POST", { body: { action: "link_product", provider: "pennylane", projectId: PROJECT, pricingLine: "Data Engineer", product: { id: "plp-1", title: "Conseil", description: "", unit: "jour", vatRate: "0.2" } } });
  assert.equal(r.code, 422);
  assert.equal(r.body.error, "This Pennylane service has no VAT code.");
  assert.equal(f.ops.length, 0);
});

test("imported Pennylane lines keep their VAT code", async () => {
  const f = fixture({
    pennylaneToken: "pl", secret: null,
    pennylane: { listInvoices: async () => [remoteInvoice({ id: "pl-9", status: "finalized", lines: [{ title: "Mission", description: "", quantity: "1", unit: "jour", unitPrice: "650.00", vatRate: "0", vatCode: "XX_999" }] })] },
  });
  await f.request("GET", { query: { resource: "invoices", refresh: "1" } });
  assert.deepEqual(f.tables.invoice_lines.map((l) => [l.vat_code, l.vat_rate]), [["XX_999", 0]]);
});

test("finance sums this month, last month to invoice and unpaid invoices by end client; admins only", async () => {
  const f = fixture({ invoices: [
    craInvoice({ status: "finalized", period_month: "2026-10-01", total_ht: 1000, total_ttc: 1200, due_date: "2026-09-01" }),
    craInvoice({ id: "inv-2", status: "paid", period_month: "2026-10-01", total_ht: 500, total_ttc: 600 }),
  ] });
  const r = await f.request("GET", { query: { resource: "finance" } });
  assert.equal(r.code, 200);
  assert.equal(r.body.month, "2026-10");
  assert.deepEqual(r.body.invoiced, { count: 2, ht: 1500 });
  assert.equal(r.body.toInvoice.month, "2026-09");
  assert.equal(r.body.receivables.ttc, 1200);
  assert.equal(r.body.receivables.clients[0].clientId, CLIENT);
  assert.equal(r.body.receivables.clients[0].daysLate, 57);
  assert.equal((await fixture({ admin: false }).request("GET", { query: { resource: "finance" } })).code, 403);
});
