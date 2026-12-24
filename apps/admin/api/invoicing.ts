import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { PROVIDER_NAMES, ProviderError } from "../server/invoicing/provider.ts";
import type { InvoicingProvider, ProviderId } from "../server/invoicing/provider.ts";
import { encryptCredentials, loadInvoicingSettings, isConfigured, providersFromSettings } from "../server/invoicing/settings.ts";
import * as lifecycle from "../server/invoicing/lifecycle.ts";
import { HttpError } from "../server/invoicing/lifecycle.ts";
import * as payments from "../server/invoicing/payments.ts";
import { INVOICE_SORTS, STATUS_FILTERS } from "../server/invoicing/list.ts";
import type { LifecycleCtx } from "../server/invoicing/lifecycle.ts";

type Request = { method?: string; query?: Record<string, string | string[] | undefined>; headers: Record<string, string | string[] | undefined>; body: unknown };
type Response = { setHeader(name: string, value: string): void; status(code: number): Response; json(body: unknown): void };
type Deps = { createClient: typeof createClient; createProviders: typeof providersFromSettings; now?: () => Date };
type Ctx = {
  client: SupabaseClient; userId: string; deps: Deps; settings: Awaited<ReturnType<typeof loadInvoicingSettings>>;
  provider: (id?: ProviderId) => InvoicingProvider; query: Record<string, string | undefined>; life: LifecycleCtx;
};
type Result = { status: number; body: unknown };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const listQuery = z.object({
  tab: z.enum(["invoices", "unassigned"]).default("invoices"),
  q: z.string().max(200).default(""),
  status: z.enum(["", ...STATUS_FILTERS]).default(""),
  client: z.string().max(100).default(""),
  month: z.union([z.literal(""), z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)]).default(""),
  from: z.union([z.literal(""), z.string().regex(DAY)]).default(""),
  to: z.union([z.literal(""), z.string().regex(DAY)]).default(""),
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(25),
  group: z.enum(["month", "client"]).default("month"),
  sort: z.enum(["", ...INVOICE_SORTS]).default(""),
  dir: z.enum(["asc", "desc"]).default("asc"),
});

const notConfigured = (id: ProviderId) => `Connect ${PROVIDER_NAMES[id]} in Invoicing settings first.`;
const providerId = z.enum(["qonto", "pennylane"]);

const saveSettings = z.object({
  action: z.literal("save_settings"),
  login: z.string().trim().max(200),
  secret: z.string().trim().min(1).max(500).optional(),
  pennylaneToken: z.string().trim().min(1).max(500).optional(),
  issueWith: z.enum(["qonto", "pennylane"]).optional(),
  stagingToken: z.string().trim().min(1).max(500).optional(),
  iban: z.string().trim().max(60),
  staging: z.boolean(),
  dueDays: z.number().int().min(1).max(120),
  startMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
});
const linkClient = z.object({
  action: z.literal("link_client"),
  provider: providerId.optional(),
  clientId: z.uuid(),
  providerClientId: z.string().trim().min(1).max(200).nullable(),
  providerClientName: z.string().trim().max(300).default(""),
});
const product = z.object({
  id: z.string().min(1).max(200), title: z.string().max(500), description: z.string().max(5000),
  unit: z.string().max(50).nullable(), unitPrice: z.string().nullable().optional(),
  // null: a Pennylane VAT code we have no rate for.
  vatRate: z.string().regex(/^(0(\.\d+)?|1(\.0+)?)$/).nullable(), vatCode: z.string().trim().min(1).max(50).optional(),
});
const linkProduct = z.object({
  action: z.literal("link_product"),
  provider: providerId.optional(),
  projectId: z.uuid(),
  pricingLine: z.string().trim().min(1).max(300),
  product: product.nullable(),
});
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const invoiceRef = { invoiceId: z.string().min(1).max(100) };
const createDraft = z.object({ action: z.literal("create_draft"), projectId: z.uuid(), employeeId: z.uuid(), month: z.string().regex(MONTH) });
const draftLineEdit = z.object({
  id: z.string().min(1).max(100),
  quantity: z.coerce.string().trim().regex(/^\d{1,6}(\.\d{1,4})?$/).refine((q) => Number(q) > 0, "Quantity must be positive."),
  unitPrice: z.coerce.string().trim().regex(/^\d{1,9}(\.\d{1,2})?$/).transform((p) => Number(p).toFixed(2)),
  description: z.string().max(5000),
});
const updateDraft = z.object({
  action: z.literal("update_draft"), ...invoiceRef,
  dueDate: z.string().regex(DATE), purchaseOrder: z.string().trim().max(200), lines: z.array(draftLineEdit).max(100),
});
const regenerateDraft = z.object({ action: z.literal("regenerate_draft"), ...invoiceRef });
const deleteDraft = z.object({ action: z.literal("delete_draft"), ...invoiceRef });
const finalize = z.object({ action: z.literal("finalize"), ...invoiceRef });
const send = z.object({ action: z.literal("send"), ...invoiceRef, resend: z.boolean().optional() });
const cancel = z.object({ action: z.literal("cancel"), ...invoiceRef });
const assign = z.object({ action: z.literal("assign"), ...invoiceRef, projectId: z.uuid().nullable(), ignored: z.boolean().optional() });
const setPeriod = z.object({ action: z.literal("set_period"), ...invoiceRef, month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).nullable() });
const assignConsultant = z.object({ action: z.literal("assign_consultant"), ...invoiceRef, employeeId: z.uuid().nullable() });
const linkInvoice = z.object({
  action: z.literal("link_invoice"), ...invoiceRef, projectId: z.uuid(), employeeId: z.uuid(), month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
});
const markPaidFromCredit = z.object({ action: z.literal("mark_paid_from_credit"), ...invoiceRef, creditId: z.string().min(1).max(200) });
const actionSchema = z.discriminatedUnion("action", [
  saveSettings, linkClient, linkProduct, createDraft, updateDraft, regenerateDraft, deleteDraft, finalize, send, cancel, assign, setPeriod, assignConsultant, linkInvoice, markPaidFromCredit,
]);

// ?provider= on the link resources; defaults to the provider new invoices are issued with.
function queryProvider(query: Record<string, string | undefined>, fallback: ProviderId): ProviderId {
  if (!query.provider) return fallback;
  const parsed = providerId.safeParse(query.provider);
  if (!parsed.success) throw new HttpError("Unknown invoicing provider.", 400);
  return parsed.data;
}

function fail(error: { message?: string } | null | undefined, fallback: string): never {
  if (error) throw new Error(error.message || fallback);
  throw new Error(fallback);
}

// GET ?resource=<name>
const resources: Record<string, (ctx: Ctx) => Promise<unknown>> = {
  async settings({ settings }) {
    const { secret: _s, stagingToken: _t, pennylaneToken: _p, ...visible } = settings;
    return visible;
  },
  async "provider-clients"({ client, provider, settings, query }) {
    const id = queryProvider(query, settings.issueWith);
    const [clients, links] = await Promise.all([provider(id).listClients(), client.from("invoicing_client_links").select("*").eq("provider", id)]);
    if (links.error) fail(links.error, "Could not read client links.");
    return { clients, links: links.data ?? [] };
  },
  async "provider-products"({ provider, settings, query }) { return { products: await provider(queryProvider(query, settings.issueWith)).listProducts() }; },
  // Bank accounts for the IBAN picker are always Qonto's, whichever provider issues invoices.
  async "payment-accounts"({ provider, settings }) { return { accounts: isConfigured(settings, "qonto") ? await provider("qonto").listPaymentAccounts() : [] }; },
  async month({ life, query }) {
    if (!MONTH.test(query.month ?? "")) throw new HttpError("Choose a month (YYYY-MM).", 400);
    return lifecycle.monthRows(life, query.month as string);
  },
  async invoices({ life, query }) {
    const parsed = listQuery.safeParse(query);
    if (!parsed.success) throw new HttpError("Invalid invoice filters.", 400);
    return lifecycle.listInvoices(life, query.refresh === "1", parsed.data);
  },
  async "link-candidates"({ life, query }) {
    if (!z.uuid().safeParse(query.projectId).success) throw new HttpError("Choose a project.", 400);
    if (!MONTH.test(query.month ?? "")) throw new HttpError("Choose a month (YYYY-MM).", 400);
    return lifecycle.invoiceLinkCandidates(life, { projectId: query.projectId as string, billedClientId: query.billedClientId || null, month: query.month as string });
  },
  async invoice({ life, query }) {
    if (!query.id) throw new HttpError("Choose an invoice.", 400);
    return lifecycle.invoiceDetail(life, query.id);
  },
  async "invoice-pdf"({ life, query }) {
    if (!query.id) throw new HttpError("Choose an invoice.", 400);
    return lifecycle.invoicePdf(life, query.id);
  },
  async payments({ life }) { return payments.paymentsOverview(life); },
  async finance({ life }) { return lifecycle.financeOverview(life); },
  async project({ life, query }) {
    if (!z.uuid().safeParse(query.projectId).success) throw new HttpError("Choose a project.", 400);
    return lifecycle.projectSummary(life, query.projectId as string);
  },
};

// POST { action }
const actions: Record<string, (ctx: Ctx, input: any) => Promise<Result>> = {
  async save_settings({ client, userId, deps, settings }, input: z.infer<typeof saveSettings>) {
    const secret = input.secret ?? settings.secret;
    const stagingToken = input.stagingToken ?? settings.stagingToken;
    const pennylaneToken = input.pennylaneToken ?? settings.pennylaneToken;
    if (input.staging && !stagingToken) return { status: 400, body: { error: "Add the Qonto staging token to use the sandbox." } };
    // The save that connects Pennylane for the first time makes it the issuer, unless the input chose one.
    const firstPennylane = !!input.pennylaneToken && !settings.pennylane.configured;
    const issueWith: ProviderId = input.issueWith ?? (firstPennylane ? "pennylane" : settings.issueWith);
    if (issueWith === "pennylane" && !pennylaneToken) return { status: 400, body: { error: "Connect Pennylane first." } };
    if (issueWith === "qonto" && !secret) return { status: 400, body: { error: "Connect Qonto first." } };
    const base = { ...settings, qonto: { ...settings.qonto, login: input.login, iban: input.iban, staging: input.staging } };
    try {
      if (input.secret) {
        const qonto = deps.createProviders({ ...base, secret: input.secret, stagingToken, pennylaneToken: null }).qonto;
        await qonto?.listPaymentAccounts();
      }
      if (input.pennylaneToken) {
        const pennylane = deps.createProviders({ ...base, secret: null, stagingToken: null, pennylaneToken: input.pennylaneToken }).pennylane;
        await pennylane?.listClients();
      }
    } catch (error) {
      if (error instanceof ProviderError) return { status: 400, body: { error: error.message } };
      throw error;
    }
    const now = (deps.now?.() ?? new Date()).toISOString();
    const row: Record<string, unknown> = {
      id: "default", provider: "qonto",
      options: { login: input.login, iban: input.iban, staging: input.staging, due_days: input.dueDays, issue_with: issueWith },
      start_month: `${input.startMonth}-01`, updated_by: userId, updated_at: now,
    };
    if (input.secret || input.stagingToken || input.pennylaneToken) row.encrypted_credentials = encryptCredentials({ secret: secret ?? null, stagingToken, pennylaneToken });
    const result = await client.from("invoicing_settings").upsert(row, { onConflict: "id" });
    if (result.error) fail(result.error, "Could not save invoicing settings.");
    return { status: 200, body: { saved: true } };
  },
  async link_client({ client, userId, deps, settings, provider }, input: z.infer<typeof linkClient>) {
    const id = input.provider ?? settings.issueWith;
    provider(id); // refuses an unconnected provider
    if (input.providerClientId === null) {
      const result = await client.from("invoicing_client_links").delete().eq("client_id", input.clientId).eq("provider", id);
      if (result.error) fail(result.error, "Could not remove the client link.");
      return { status: 200, body: { linked: false } };
    }
    const result = await client.from("invoicing_client_links").upsert({
      client_id: input.clientId, provider: id, provider_client_id: input.providerClientId,
      provider_client_name: input.providerClientName, linked_by: userId, linked_at: (deps.now?.() ?? new Date()).toISOString(),
    }, { onConflict: "client_id,provider" });
    if (result.error) fail(result.error, "Could not save the client link.");
    return { status: 200, body: { linked: true } };
  },
  async link_product({ client, settings, provider }, input: z.infer<typeof linkProduct>) {
    const id = input.provider ?? settings.issueWith;
    provider(id); // refuses an unconnected provider
    if (input.product === null) {
      const result = await client.from("invoicing_product_links").delete()
        .eq("project_id", input.projectId).eq("pricing_line", input.pricingLine).eq("provider", id);
      if (result.error) fail(result.error, "Could not remove the product link.");
      return { status: 200, body: { linked: false } };
    }
    const p = input.product;
    // Pennylane drafts send the service's VAT code: a service without one cannot be invoiced.
    if (id === "pennylane" && !p.vatCode) return { status: 422, body: { error: "This Pennylane service has no VAT code." } };
    if (p.vatRate === null) {
      if (id === "pennylane") return { status: 422, body: { error: `Pennylane VAT code ${p.vatCode ?? "(none)"} isn't supported yet.` } };
      return { status: 400, body: { error: "Invalid invoicing request." } };
    }
    const result = await client.from("invoicing_product_links").upsert({
      project_id: input.projectId, pricing_line: input.pricingLine, provider: id, provider_product_id: p.id,
      title: p.title, description: p.description, unit: p.unit, vat_rate: Number(p.vatRate),
      // The VAT code drafts send to Pennylane (Pennylane links only): never derived from the rate.
      ...(id === "pennylane" ? { vat_code: p.vatCode ?? null } : {}),
    }, { onConflict: "project_id,pricing_line,provider" });
    if (result.error) fail(result.error, "Could not save the product link.");
    return { status: 200, body: { linked: true } };
  },
  create_draft: ({ life }, input: z.infer<typeof createDraft>) => lifecycle.createDraft(life, input),
  update_draft: ({ life }, input: z.infer<typeof updateDraft>) => lifecycle.updateDraft(life, input),
  regenerate_draft: ({ life }, input: z.infer<typeof regenerateDraft>) => lifecycle.regenerateDraft(life, input),
  delete_draft: ({ life }, input: z.infer<typeof deleteDraft>) => lifecycle.deleteDraft(life, input),
  finalize: ({ life }, input: z.infer<typeof finalize>) => lifecycle.finalizeInvoice(life, input),
  send: ({ life }, input: z.infer<typeof send>) => lifecycle.sendInvoice(life, input),
  cancel: ({ life }, input: z.infer<typeof cancel>) => lifecycle.cancelInvoice(life, input),
  assign: ({ life }, input: z.infer<typeof assign>) => lifecycle.assignInvoice(life, input),
  set_period: ({ life }, input: z.infer<typeof setPeriod>) => lifecycle.setInvoicePeriod(life, input),
  link_invoice: ({ life }, input: z.infer<typeof linkInvoice>) => lifecycle.linkInvoice(life, input),
  mark_paid_from_credit: ({ life }, input: z.infer<typeof markPaidFromCredit>) => payments.markPaidFromCredit(life, input),
  assign_consultant: ({ life }, input: z.infer<typeof assignConsultant>) => lifecycle.assignConsultant(life, input),
};
// Actions that work before a provider is connected.
const worksUnconfigured = new Set(["save_settings"]);

export function createInvoicingHandler(deps: Deps = { createClient, createProviders: providersFromSettings }) {
  return async function handler(req: Request, res: Response) {
    res.setHeader("Cache-Control", "no-store");
    if (!["GET", "POST"].includes(req.method || "")) { res.setHeader("Allow", "GET, POST"); return res.status(405).json({ error: "Use GET or POST." }); }
    const token = req.headers.authorization;
    if (typeof token !== "string" || !token.startsWith("Bearer ")) return res.status(401).json({ error: "Sign in to manage invoicing." });
    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) return res.status(503).json({ error: "The invoicing module needs its portal connection configured." });
    try {
      const client = deps.createClient(url, key, { accessToken: async () => token.slice(7) });
      const identity = await client.rpc("sync_clerk_profile");
      if (identity.error || !identity.data) return res.status(401).json({ error: "Your session expired. Sign in again." });
      const role = await client.from("user_roles").select("role").eq("user_id", identity.data).single();
      if (role.error || role.data?.role !== "admin") return res.status(403).json({ error: "Admin access is required." });

      const settings = await loadInvoicingSettings(client);
      const userId = String(identity.data);
      let cached: Partial<Record<ProviderId, InvoicingProvider>> | null = null;
      // No id: the provider new invoices are issued with. An existing invoice passes its own.
      const provider = (id: ProviderId = settings.issueWith) => {
        if (!isConfigured(settings, id)) throw new HttpError(notConfigured(id), 409);
        const found = (cached ??= deps.createProviders(settings))[id];
        if (!found) throw new HttpError(notConfigured(id), 409);
        return found;
      };
      const query: Record<string, string | undefined> = {};
      for (const [k, v] of Object.entries(req.query ?? {})) query[k] = Array.isArray(v) ? v[0] : v;
      const ctx: Ctx = {
        client, userId, deps, settings, provider, query,
        life: { client, provider, actor: userId, now: () => deps.now?.() ?? new Date(), settings },
      };
      if (req.method === "GET") {
        const name = query.resource;
        const load = name && Object.hasOwn(resources, name) ? resources[name] : undefined;
        if (!load) return res.status(400).json({ error: "Unknown resource." });
        return res.status(200).json(await load(ctx));
      }
      const parsed = actionSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Invalid invoicing request." });
      const act = parsed.data.action;
      const anyConfigured = isConfigured(settings, "qonto") || isConfigured(settings, "pennylane");
      if (!worksUnconfigured.has(act) && !anyConfigured) return res.status(409).json({ error: notConfigured(settings.issueWith) });
      const result = await actions[act](ctx, parsed.data);
      return res.status(result.status).json(result.body);
    } catch (error) {
      if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
      if (error instanceof ProviderError) return res.status(502).json({ error: error.message });
      return res.status(502).json({ error: "The invoicing request failed. Please try again." });
    }
  };
}
export default createInvoicingHandler();
