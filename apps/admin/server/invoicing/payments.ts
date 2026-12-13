// Client payments: Qonto credits suggested against open invoices, and the mark-paid action.
import { ProviderError } from "./provider.ts";
import type { Credit } from "./provider.ts";
import { cents, confirmed, loadInvoice, many, updateInvoice, withWarnings } from "./lifecycle.ts";
import type { LifecycleCtx, Result } from "./lifecycle.ts";
import { isConfigured } from "./settings.ts";
import { matchCredits, parisDay } from "./payment-match.ts";
import type { Candidate, MatchInvoice } from "./payment-match.ts";

export type PaymentInvoice = {
  id: string; number: string | null; clientName: string; totalTtc: string;
  issueDate: string | null; dueDate: string | null;
};
export type PaymentsResponse = {
  matched: { credit: Credit; candidates: (Candidate & { invoice: PaymentInvoice })[]; topClaimed: boolean }[];
  unmatched: Credit[];
  openInvoices: PaymentInvoice[];
  truncated: boolean;
  windowStart: string;
  note?: string;
};

type Row = Record<string, any>;
const WINDOW_DAYS = 60;
const DAY_MS = 86_400_000;

const READ_BATCH = 1000; // PostgREST caps a response at 1000 rows
const PAID_BY_HAND_DAYS = 5; // matches payment-match.ts

const dayBefore = (iso: string, days = 1) => new Date(Date.parse(iso) - days * DAY_MS).toISOString();
const shiftDay = (day: string, days: number) => dayBefore(`${day}T00:00:00Z`, days).slice(0, 10);

// Credits already linked by a marked_paid event created since `since` (ISO), and the invoices they
// paid. A credit is only linked after it settled, so callers bound `since` by the credit's
// settlement (with a day of slack).
async function linkedPayments(ctx: LifecycleCtx, since: string): Promise<{ credits: Set<string>; invoices: Set<string> }> {
  const credits = new Set<string>();
  const invoices = new Set<string>();
  for (let from = 0; ; from += READ_BATCH) {
    const events = await many(
      ctx.client.from("invoice_events").select("id,invoice_id,detail").eq("kind", "marked_paid").gte("created_at", since)
        .order("id").range(from, from + READ_BATCH - 1),
      "Could not read the invoice history.",
    );
    for (const e of events) {
      if (typeof e.detail?.creditId !== "string") continue;
      credits.add(e.detail.creditId);
      if (typeof e.invoice_id === "string") invoices.add(e.invoice_id);
    }
    if (events.length < READ_BATCH) return { credits, invoices };
  }
}

async function openInvoiceRows(ctx: LifecycleCtx): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; ; from += READ_BATCH) {
    const rows = await many(
      ctx.client.from("invoices").select("*").eq("provider", "qonto").eq("status", "finalized").eq("ignored", false).order("id").range(from, from + READ_BATCH - 1),
      "Could not read invoices.",
    );
    out.push(...rows);
    if (rows.length < READ_BATCH) return out;
  }
}

export async function paymentsOverview(ctx: LifecycleCtx): Promise<PaymentsResponse> {
  const windowStart = parisDay(new Date(ctx.now().getTime() - WINDOW_DAYS * DAY_MS).toISOString());
  // Pennylane matches its own payments (the Qonto account is connected inside it): only Qonto invoices are matched here.
  if (!isConfigured(ctx.settings, "qonto")) {
    return { matched: [], unmatched: [], openInvoices: [], truncated: false, windowStart, note: "Connect Qonto to match bank payments." };
  }
  const [open, paid, clients, links, projects, linked] = await Promise.all([
    openInvoiceRows(ctx),
    // Only for "paid by hand" detection: paid within PAID_BY_HAND_DAYS of a credit in the window.
    many(ctx.client.from("invoices").select("*").eq("provider", "qonto").eq("status", "paid").eq("ignored", false)
      .gte("paid_at", shiftDay(windowStart, PAID_BY_HAND_DAYS)), "Could not read invoices."),
    many(ctx.client.from("sales_clients").select("id,name"), "Could not read clients."),
    many(ctx.client.from("invoicing_client_links").select("client_id,provider_client_name").eq("provider", "qonto"), "Could not read client links."),
    many(ctx.client.from("sales_projects").select("id,client_id,intermediary_client_id"), "Could not read projects."),
    // Day of slack: windowStart is a Paris day, created_at is UTC.
    linkedPayments(ctx, dayBefore(`${windowStart}T00:00:00Z`)),
  ]);
  const invoices = [...open, ...paid];
  const clientName = new Map(clients.map((c) => [c.id as string, String(c.name ?? "")]));
  const linkName = new Map(links.map((l) => [l.client_id as string, String(l.provider_client_name ?? "")]));
  const projectById = new Map(projects.map((p) => [p.id as string, p]));

  const display = (row: Row): string => {
    const billed = clientName.get(row.billed_client_id) ?? "";
    const inter = projectById.get(row.project_id)?.intermediary_client_id;
    const interName = inter ? clientName.get(inter) : "";
    return interName && interName !== billed ? `${billed} via ${interName}` : billed;
  };
  const toPaymentInvoice = (row: Row): PaymentInvoice => ({
    id: row.id, number: row.number ?? null, clientName: display(row), totalTtc: Number(row.total_ttc ?? 0).toFixed(2),
    issueDate: row.issue_date ?? null, dueDate: row.due_date ?? null,
  });
  const matchInvoices: MatchInvoice[] = invoices.map((row) => {
    const project = projectById.get(row.project_id);
    const names = [
      clientName.get(row.billed_client_id), linkName.get(row.billed_client_id),
      project?.client_id ? clientName.get(project.client_id) : undefined,
      project?.intermediary_client_id ? clientName.get(project.intermediary_client_id) : undefined,
    ].filter((n): n is string => !!n);
    return {
      id: row.id, number: row.number ?? null, status: row.status, totalTtcCents: cents(row.total_ttc),
      issueDate: row.issue_date ?? null, dueDate: row.due_date ?? null, paidAt: row.paid_at ?? null, names,
    };
  });

  const { credits, truncated } = await ctx.provider("qonto").listCredits(windowStart);
  const { matched, unmatched } = matchCredits(credits, matchInvoices, linked.credits, linked.invoices);
  const byId = new Map(invoices.map((r) => [r.id as string, r]));
  return {
    matched: matched.map((m) => ({
      credit: m.credit,
      candidates: m.candidates.map((c) => ({ ...c, invoice: toPaymentInvoice(byId.get(c.invoiceId) as Row) })),
      topClaimed: m.topClaimed,
    })),
    unmatched,
    openInvoices: open.map(toPaymentInvoice),
    truncated,
    windowStart,
  };
}

export async function markPaidFromCredit(ctx: LifecycleCtx, input: { invoiceId: string; creditId: string }): Promise<Result> {
  const row = await loadInvoice(ctx, input.invoiceId);
  if (row.provider !== "qonto") return { status: 409, body: { error: "Pennylane marks this invoice paid from its own bank matching. Refresh the invoices list." } };
  if (row.status !== "finalized" || !row.provider_invoice_id) return { status: 409, body: { error: "Only validated, unpaid invoices can be marked as paid." } };
  const p = ctx.provider("qonto");
  let credit: Credit | null;
  try { credit = await p.getCredit(input.creditId); } catch (error) {
    if (error instanceof ProviderError && error.status === 404) credit = null; else throw error;
  }
  if (!credit) return { status: 404, body: { error: "Payment not found in Qonto." } };
  if (credit.amountCents !== cents(row.total_ttc)) return { status: 409, body: { error: "The payment amount does not match this invoice." } };
  if ((await linkedPayments(ctx, dayBefore(credit.settledAt))).credits.has(credit.id)) return { status: 409, body: { error: "This payment is already linked to an invoice." } };

  const id = row.provider_invoice_id;
  const day = parisDay(credit.settledAt);
  const remote = await confirmed(
    () => p.markPaid(id, day), () => p.getInvoice(id), (r) => r.status === "paid",
    "Qonto did not confirm the payment. Refresh the invoices list before trying again.",
  );
  const paidAt = remote.paidAt ?? day;
  const warnings: string[] = [];
  const saved = await updateInvoice(ctx, row.id, { status: "paid", paid_at: paidAt });
  if (!saved) warnings.push("The invoice was marked paid in Qonto but could not be saved here. Refresh the invoices list.");
  const linked = await ctx.client.from("invoice_events").insert({
    invoice_id: row.id, kind: "marked_paid", actor: ctx.actor,
    detail: { creditId: credit.id, paidAt: day, counterparty: credit.counterparty, amount: (credit.amountCents / 100).toFixed(2) },
  });
  if (linked.error) warnings.push("The invoice is marked paid, but the payment link could not be saved; this payment may reappear in Payments — don't link it again.");
  return { status: 200, body: withWarnings({ invoice: saved ?? { ...row, status: "paid", paid_at: paidAt } }, warnings) };
}
