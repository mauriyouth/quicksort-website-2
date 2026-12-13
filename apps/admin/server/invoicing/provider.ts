export type ProviderId = "qonto" | "pennylane";
export const PROVIDER_NAMES: Record<ProviderId, string> = { qonto: "Qonto", pennylane: "Pennylane" };
export type InvoiceStatus = "draft" | "finalized" | "paid" | "canceled";
export type ProviderClient = { id: string; name: string; emails: string[]; vatNumber: string | null; taxId: string | null; currency: string };
export type ProviderProduct = { id: string; title: string; description: string; unit: string | null; unitPrice: string | null; vatRate: string | null; vatCode?: string };
export type PaymentAccount = { iban: string; name: string };
export type DraftLine = { title: string; description: string; quantity: string; unit: string; unitPrice: string; vatRate: string; vatCode?: string;
  /** The linked provider service (Pennylane sends it as product_id; the line fields override it). */
  productId?: string;
};
export type InvoiceDraft = { clientId: string; issueDate: string; dueDate: string; currency: string; periodStart: string; periodEnd: string; purchaseOrder: string; lines: DraftLine[] };
export type ProviderInvoice = {
  id: string; number: string | null; status: InvoiceStatus; clientId: string | null; clientEmails: string[];
  issueDate: string | null; dueDate: string | null; periodStart: string | null; periodEnd: string | null;
  currency: string; totalHt: string; totalVat: string; totalTtc: string;
  paidAt: string | null; finalizedAt: string | null; invoiceUrl: string | null; purchaseOrder: string; lines: DraftLine[]; emailSent?: boolean;
  /** false: lines were deliberately not fetched (Pennylane list, known paid invoice); `lines` is then empty and stored lines must be kept. Absent = fetched. */
  linesFetched?: boolean;
};

export type Credit = {
  id: string; settledAt: string; amountCents: number; currency: string;
  counterparty: string; label: string; reference: string | null; note: string | null;
};

export class ProviderError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ProviderError";
    this.status = status;
  }
}

export interface InvoicingProvider {
  readonly id: ProviderId;
  readonly canCancel: boolean;
  readonly name: string;
  listPaymentAccounts(): Promise<PaymentAccount[]>;
  listClients(): Promise<ProviderClient[]>;
  listProducts(): Promise<ProviderProduct[]>;
  /** knownPaid: provider ids already stored as paid with a date; an adapter may skip their payment lookup (paidAt null). */
  listInvoices(opts?: { knownPaid?: Set<string> }): Promise<ProviderInvoice[]>;
  getInvoice(id: string): Promise<ProviderInvoice>;
  createDraft(draft: InvoiceDraft): Promise<ProviderInvoice>;
  updateDraft(id: string, draft: InvoiceDraft): Promise<ProviderInvoice>;
  deleteDraft(id: string): Promise<void>;
  finalize(id: string): Promise<ProviderInvoice>;
  send(id: string, message: { to: string[]; subject: string; body: string }, opts?: { resend?: boolean }): Promise<void>;
  cancel(id: string): Promise<ProviderInvoice>;
  listCredits(fromDay: string): Promise<{ credits: Credit[]; truncated: boolean }>;
  getCredit(id: string): Promise<Credit | null>;
  markPaid(id: string, paidAt: string): Promise<ProviderInvoice>;
}
