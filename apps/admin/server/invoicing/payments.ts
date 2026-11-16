// Client payments: Qonto credits suggested against open invoices, and the mark-paid action.
import { ProviderError } from "./provider.ts";
import type { Credit } from "./provider.ts";
import { cents, confirmed, HttpError, loadInvoice, many, record, updateInvoice, withWarnings } from "./lifecycle.ts";
import type { LifecycleCtx, Result } from "./lifecycle.ts";
import { matchCredits, parisDay } from "./payment-match.ts";
import type { Candidate, MatchInvoice } from "./payment-match.ts";

export type PaymentInvoice = {
  id: string; number: string | null; clientName: string; totalTtc: string;
  issueDate: string | null; dueDate: string | null;
};
export type PaymentsResponse = {
  matched: { credit: Credit; candidates: (Candidate & { invoice: PaymentInvoice })[] }[];
  unmatched: Credit[];
  openInvoices: PaymentInvoice[];
  truncated: boolean;
  windowStart: string;
};

type Row = Record<string, any>;
const WINDOW_DAYS = 60;
const DAY_MS = 86_400_000;

async function usedCreditIds(ctx: LifecycleCtx): Promise<Set<string>> {
  const events = await many(ctx.client.from("invoice_events").select("detail").eq("kind", "marked_paid"), "Could not read the invoice history.");
  return new Set(events.map((e) => e.detail?.creditId).filter((id): id is string => typeof id === "string"));
}

export async function paymentsOverview(ctx: LifecycleCtx): Promise<PaymentsResponse> {
  const windowStart = parisDay(new Date(ctx.now().getTime() - WINDOW_DAYS * DAY_MS).toISOString());
  const [invoices, clients, links, projects, used] = await Promise.all([
    many(ctx.client.from("invoices").select("*").in("status", ["finalized", "paid"]).eq("ignored", false), "Could not read invoices."),
    many(ctx.client.from("sales_clients").select("id,name"), "Could not read clients."),
    many(ctx.client.from("invoicing_client_links").select("client_id,provider_client_name"), "Could not read client links."),
    many(ctx.client.from("sales_projects").select("id,client_id,intermediary_client_id"), "Could not read projects."),
    usedCreditIds(ctx),
  ]);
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

  const { credits, truncated } = await ctx.provider().listCredits(windowStart);
  const { matched, unmatched } = matchCredits(credits, matchInvoices, used);
  const byId = new Map(invoices.map((r) => [r.id as string, r]));
  return {
    matched: matched.map((m) => ({
      credit: m.credit,
      candidates: m.candidates.map((c) => ({ ...c, invoice: toPaymentInvoice(byId.get(c.invoiceId) as Row) })),
    })),
    unmatched,
    openInvoices: invoices.filter((r) => r.status === "finalized").map(toPaymentInvoice),
    truncated,
    windowStart,
  };
}

export async function markPaidFromCredit(ctx: LifecycleCtx, input: { invoiceId: string; creditId: string }): Promise<Result> {
  const row = await loadInvoice(ctx, input.invoiceId);
  if (row.status !== "finalized" || !row.provider_invoice_id) return { status: 409, body: { error: "Only validated, unpaid invoices can be marked as paid." } };
  const p = ctx.provider();
  let credit: Credit | null;
  try { credit = await p.getCredit(input.creditId); } catch (error) {
    if (error instanceof ProviderError && error.status === 404) credit = null; else throw error;
  }
  if (!credit) return { status: 404, body: { error: "Payment not found in Qonto." } };
  if (credit.amountCents !== cents(row.total_ttc)) return { status: 409, body: { error: "The payment amount does not match this invoice." } };
  if ((await usedCreditIds(ctx)).has(credit.id)) return { status: 409, body: { error: "This payment is already linked to an invoice." } };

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
  await record(ctx, row.id, "marked_paid", {
    creditId: credit.id, paidAt: day, counterparty: credit.counterparty, amount: (credit.amountCents / 100).toFixed(2),
  }, warnings);
  return { status: 200, body: withWarnings({ invoice: saved ?? { ...row, status: "paid", paid_at: paidAt } }, warnings) };
}
