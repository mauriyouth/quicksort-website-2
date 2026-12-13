import { ProviderError } from "./provider.ts";
import type {
  Credit, DraftLine, InvoiceDraft, InvoiceStatus, InvoicingProvider, PaymentAccount,
  ProviderClient, ProviderInvoice, ProviderProduct,
} from "./provider.ts";

export type PennylaneConfig = { token: string };

const BASE_URL = "https://app.pennylane.com/api/external/v2";
const MAX_RETRIES = 3;

type Json = any;

const RATES: Record<string, string> = {
  FR_200: "0.2", FR_100: "0.1", FR_85: "0.085", FR_55: "0.055", FR_21: "0.021",
};
// Zero-rate codes read in the vat_rate enum of the Company API v2 (update customer invoice).
const ZERO_CODES = new Set([
  "exempt", "extracom", "crossborder",
  "ES_intracom_sales_goods", "ES_intracom_sales_services",
  "DE_intracom_exempt_BU0011", "DE_intracom_exempt_BU0047", "DE_intracom_exempt_BU0233",
  "DE_exempt_BU0001", "DE_exempt_BU0181", "DE_exempt_BU0490",
  "DE_extracom_BU0173", "DE_extracom_BU0191",
]);

export function vatRateForCode(code: string): string | null {
  if (Object.hasOwn(RATES, code)) return RATES[code];
  if (ZERO_CODES.has(code)) return "0";
  return null;
}

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

function periodText(start: string, end: string): string {
  if (!start || !end) return "";
  const [sy, sm, sd] = start.split("-").map(Number);
  const [ey, em, ed] = end.split("-").map(Number);
  if (!sy || !ey) return "";
  if (sy === ey && sm === em) return `Période : ${sd}–${ed} ${MONTHS[em - 1]} ${ey}`;
  return `Période : ${sd} ${MONTHS[sm - 1]} ${sy} – ${ed} ${MONTHS[em - 1]} ${ey}`;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v ? v : null;
}

function fixed(v: unknown): string {
  return v != null && v !== "" ? String(v) : "0.00";
}

function mapStatus(s: string): InvoiceStatus {
  if (s === "draft") return "draft";
  if (s === "paid") return "paid";
  if (s === "cancelled" || s === "partially_cancelled") return "canceled";
  return "finalized"; // upcoming, late, partially_paid, ...
}

function isNative(inv: Json): boolean {
  const s = String(inv?.status ?? "");
  if (["archived", "incomplete", "credit_note", "proforma", "shipping_order", "purchasing_order"].includes(s)) return false;
  if (s.startsWith("estimate")) return false;
  return true;
}

function mapLine(l: Json): DraftLine {
  const code = typeof l?.vat_rate === "string" ? l.vat_rate : "";
  return {
    title: l?.label ?? "",
    description: l?.description ?? "",
    quantity: String(l?.quantity ?? ""),
    unit: l?.unit ?? "",
    unitPrice: fixed(l?.raw_currency_unit_price),
    vatRate: vatRateForCode(code) ?? "0",
    vatCode: code || undefined,
  };
}

// The API embeds an array, or only a link ({ url }) to the lines endpoint: null when not embedded.
function embeddedLines(inv: Json): Json[] | null {
  if (Array.isArray(inv?.invoice_lines)) return inv.invoice_lines;
  if (Array.isArray(inv?.invoice_lines?.items)) return inv.invoice_lines.items;
  return null;
}

function mapInvoice(inv: Json, paidAt: string | null = null): ProviderInvoice {
  const status = mapStatus(String(inv.status ?? ""));
  return {
    id: String(inv.id),
    number: str(inv.invoice_number),
    status,
    clientId: inv.customer?.id != null ? String(inv.customer.id) : null,
    clientEmails: [],
    issueDate: str(inv.date),
    dueDate: str(inv.deadline),
    periodStart: null,
    periodEnd: null,
    currency: inv.currency ?? "EUR",
    totalHt: fixed(inv.currency_amount_before_tax),
    totalVat: fixed(inv.currency_tax),
    totalTtc: fixed(inv.currency_amount),
    paidAt,
    // Unconfirmed: Pennylane has no finalized_at; the invoice date stands in.
    finalizedAt: status === "draft" ? null : str(inv.date),
    invoiceUrl: null, // public_file_url expires after 30 minutes: never stored.
    purchaseOrder: inv.purchase_order_reference ?? "",
    lines: (embeddedLines(inv) ?? []).map(mapLine),
    emailSent: inv.email_status === "sent" || inv.email_status === "opened",
  };
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function createPennylaneProvider(
  config: PennylaneConfig,
  fetchImpl: typeof fetch = fetch,
  sleep: (ms: number) => Promise<void> = defaultSleep,
): InvoicingProvider {
  async function request(method: string, path: string, body?: unknown): Promise<Json> {
    for (let attempt = 0; ; attempt++) {
      const headers: Record<string, string> = {
        // Unconfirmed: the reference pages do not show the header; company tokens use Bearer.
        authorization: `Bearer ${config.token}`,
        accept: "application/json",
      };
      if (body !== undefined) headers["content-type"] = "application/json";
      const res = await fetchImpl(`${BASE_URL}${path}`, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (res.status === 429) {
        if (attempt >= MAX_RETRIES) throw new ProviderError("Pennylane rate limit exceeded.", 429);
        const secs = Number(res.headers.get("retry-after") ?? res.headers.get("ratelimit-reset"));
        await sleep(Number.isFinite(secs) && secs > 0 ? secs * 1000 : 5000);
        continue;
      }
      const raw = await res.text();
      let data: Json = null;
      if (raw) { try { data = JSON.parse(raw); } catch { data = null; } }
      if (!res.ok) {
        const msg = str(data?.error) ?? str(data?.message) ?? `Pennylane request failed (${res.status}).`;
        throw new ProviderError(msg, res.status);
      }
      return data;
    }
  }

  async function paged(path: string, params: Record<string, string> = {}): Promise<Json[]> {
    const out: Json[] = [];
    let cursor: string | null = null;
    do {
      const qs = new URLSearchParams({ limit: "100", ...params });
      if (cursor) qs.set("cursor", cursor);
      const data: Json = await request("GET", `${path}?${qs.toString()}`);
      out.push(...(Array.isArray(data?.items) ? data.items : []));
      cursor = data?.has_more && data?.next_cursor ? String(data.next_cursor) : null;
    } while (cursor);
    return out;
  }

  async function paidAtOf(id: string): Promise<string | null> {
    const payments = await paged(`/customer_invoices/${encodeURIComponent(id)}/payments`);
    // Unconfirmed: payments carry no dedicated date in the schema; created_at (the record date) is the closest.
    const dates = payments.filter((p) => p?.status === "confirmed").map((p) => str(p?.created_at)).filter((d): d is string => !!d).map((d) => d.slice(0, 10));
    return dates.length ? dates.sort().at(-1)! : null;
  }

  // No confirmed payment leaves paidAt null: sync then keeps the stored date or uses the sync time.
  async function withPayment(inv: Json, skipLookup = false): Promise<ProviderInvoice> {
    return mapInvoice(inv, inv.status === "paid" && !skipLookup ? await paidAtOf(String(inv.id)) : null);
  }

  // Lines of one invoice: embedded when the payload carries them, else read from the lines endpoint.
  async function linesOf(inv: Json): Promise<Json[]> {
    const embedded = embeddedLines(inv);
    if (embedded) return embedded;
    if (typeof inv?.invoice_lines?.url !== "string") return [];
    return paged(`/customer_invoices/${encodeURIComponent(String(inv.id))}/invoice_lines`);
  }

  async function withLines(inv: Json, mapped: ProviderInvoice): Promise<ProviderInvoice> {
    if (embeddedLines(inv) || typeof inv?.invoice_lines?.url !== "string") return mapped;
    return { ...mapped, lines: (await linesOf(inv)).map(mapLine) };
  }

  function numericId(id: string): number | string {
    return /^\d+$/.test(id) ? Number(id) : id;
  }

  function lineBody(l: DraftLine) {
    if (!l.vatCode) throw new ProviderError("This service has no Pennylane VAT code. Link it again.", 422);
    return {
      ...(l.productId ? { product_id: numericId(l.productId) } : {}),
      label: l.title,
      description: l.description,
      quantity: Number(l.quantity),
      unit: l.unit,
      raw_currency_unit_price: l.unitPrice,
      vat_rate: l.vatCode,
    };
  }

  function draftBody(d: InvoiceDraft): Record<string, unknown> {
    const lines = d.lines.map(lineBody);
    const body: Record<string, unknown> = {
      customer_id: numericId(d.clientId),
      date: d.issueDate,
      deadline: d.dueDate,
      currency: d.currency,
      invoice_lines: lines,
    };
    const free = periodText(d.periodStart, d.periodEnd);
    if (free) body.pdf_invoice_free_text = free;
    if (d.purchaseOrder) body.purchase_order_reference = d.purchaseOrder;
    return body;
  }

  const path = (id: string) => `/customer_invoices/${encodeURIComponent(id)}`;

  async function fetchInvoice(id: string): Promise<Json> {
    return request("GET", `${path(id)}?include=invoice_lines`);
  }

  const provider: InvoicingProvider = {
    id: "pennylane",
    canCancel: false,
    name: "pennylane",
    async listPaymentAccounts() { return [] as PaymentAccount[]; },
    async listClients() {
      return (await paged("/customers")).map((c): ProviderClient => {
        const person = [c.first_name, c.last_name].filter((x) => typeof x === "string" && x).join(" ");
        const emails: string[] = [];
        for (const e of Array.isArray(c.emails) ? c.emails : [c.email]) {
          if (typeof e === "string" && e.trim() && !emails.includes(e.trim())) emails.push(e.trim());
        }
        return {
          id: String(c.id),
          name: c.customer_type === "individual" ? person || (c.name ?? "") : c.name ?? person,
          emails,
          vatNumber: c.vat_number || null,
          // Unconfirmed: field name for the registration number (reg_no).
          taxId: c.reg_no || null,
          currency: c.currency ?? "EUR",
        };
      });
    },
    async listProducts() {
      return (await paged("/products")).map((p): ProviderProduct => {
        const code = typeof p.vat_rate === "string" ? p.vat_rate : "";
        return {
          id: String(p.id),
          title: p.label ?? "",
          description: p.description ?? "",
          unit: p.unit ?? null,
          unitPrice: p.price_before_tax != null ? String(p.price_before_tax) : null,
          vatRate: code ? vatRateForCode(code) : null,
          vatCode: code || undefined,
        };
      });
    },
    async listInvoices(opts) {
      const items = await paged("/customer_invoices", {
        filter: JSON.stringify([{ field: "credit_note", operator: "eq", value: "false" }]), // a string: the API rejects the boolean
      });
      // Unconfirmed: the API has no import marker field; imported copies show status "incomplete".
      // Sequential: parallel payment lookups would blow the 25 req / 5 s budget.
      const out: ProviderInvoice[] = [];
      // Invoices already stored as paid with a date are not looked up again on every refresh.
      for (const it of items.filter(isNative)) {
        const known = opts?.knownPaid?.has(String(it.id)) ?? false;
        const mapped = await withPayment(it, known);
        // Lines come from their own endpoint; a known paid invoice's lines don't change, so they are not fetched.
        out.push(known && !embeddedLines(it) ? { ...mapped, linesFetched: false } : await withLines(it, mapped));
      }
      return out;
    },
    async getInvoice(id) {
      const invRaw: Json = await fetchInvoice(id);
      const inv = await withLines(invRaw, await withPayment(invRaw));
      const cid = invRaw?.customer?.id;
      // Fresh on every read, valid 30 minutes: for opening the PDF now, never stored.
      const url = typeof invRaw?.public_file_url === "string" && invRaw.public_file_url ? invRaw.public_file_url : null;
      if (cid == null) return { ...inv, invoiceUrl: url };
      const embedded = Array.isArray(invRaw.customer.emails) ? invRaw.customer.emails : null;
      // Emails are best effort: an unreadable customer must not block reading the invoice (or its PDF).
      let customer: Json = invRaw.customer;
      if (!embedded) {
        try { customer = await request("GET", `/customers/${encodeURIComponent(String(cid))}`); } catch { customer = null; }
      }
      const emails: string[] = [];
      for (const e of Array.isArray(customer?.emails) ? customer.emails : []) {
        if (typeof e === "string" && e.trim() && !emails.includes(e.trim())) emails.push(e.trim());
      }
      return { ...inv, clientEmails: emails, invoiceUrl: url };
    },
    async createDraft(d) {
      const inv = await request("POST", "/customer_invoices", { draft: true, ...draftBody(d) });
      return withPayment(inv);
    },
    async updateDraft(id, d) {
      const existing = await fetchInvoice(id);
      const old = await linesOf(existing);
      const body = draftBody(d);
      // Unconfirmed: PUT takes {create, delete}; replace all lines.
      body.invoice_lines = { create: body.invoice_lines, delete: old.map((l) => ({ id: l.id })) };
      return withPayment(await request("PUT", path(id), body));
    },
    async deleteDraft(id) {
      await request("DELETE", path(id));
    },
    async finalize(id) {
      return withPayment(await request("PUT", `${path(id)}/finalize`));
    },
    // Pennylane's send_by_email accepts only recipients (and email_template_id): subject and body come
    // from the company's billing email template, so message.subject/body are ignored.
    async send(id, m, opts) {
      const inv = await fetchInvoice(id);
      if ((inv.email_status === "sent" || inv.email_status === "opened") && !opts?.resend) {
        throw new ProviderError("This invoice was already sent.", 409);
      }
      await request("POST", `${path(id)}/send_by_email`, { recipients: m.to });
    },
    async cancel() {
      throw new ProviderError("Cancel this invoice in Pennylane with a credit note.", 409);
    },
    async listCredits(): Promise<{ credits: Credit[]; truncated: boolean }> {
      throw new ProviderError("Pennylane has no bank credits here.", 501);
    },
    async getCredit() {
      throw new ProviderError("Pennylane has no bank credits here.", 501);
    },
    async markPaid() {
      throw new ProviderError("Pennylane invoices turn paid through sync only.", 409);
    },
  };
  return provider;
}
