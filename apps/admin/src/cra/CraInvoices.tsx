import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Check, ExternalLink, FileText, TriangleAlert } from 'lucide-react';
import { Button } from '@quicksort-sas/ui';
import { db } from '@quicksort/hr-db';
import { t, tn } from '@quicksort/i18n';
import { linkButton } from '../ui';
import { useInvoicingApi } from '../sales/invoicing/api';
import { InvoiceDraftPanel } from '../sales/invoicing/InvoiceDraftPanel';
import { InvoiceStatusBadge } from '../sales/invoicing/InvoiceStatusBadge';
import { invoiceRowLabel, money, shortDate } from '../sales/invoicing/format';
import { fmtDays } from './balances';
import type { Entry } from './domain';
import { providerName } from '../sales/invoicing/format';
import type { ProviderId } from '../sales/invoicing/types';

type CraInvoice = {
  id: string;
  number: string | null;
  status: 'draft' | 'finalized' | 'paid' | 'canceled';
  provider: ProviderId;
  provider_invoice_id: string | null;
  due_date: string | null;
  issue_date: string | null;
  total_ht: number | string;
  currency: string;
  invoice_url: string | null;
  project_id: string | null;
  invoice_lines: { quantity: number | string; unit: string }[];
  sales_projects: { title: string } | null;
};

// Lines billed per day (Qonto "jour", "jours", "day", "j", "jh"…); anything else is not days.
const DAY_UNIT = /jour|day|^j$|^jh$/i;

/** Days the invoice bills, or null when no line is priced per day. */
function invoicedDays(invoice: CraInvoice): number | null {
  const lines = invoice.invoice_lines.filter(line => DAY_UNIT.test(line.unit.trim()));
  return lines.length ? lines.reduce((sum, line) => sum + Number(line.quantity), 0) : null;
}

/** Saved CRA days on the invoice's project (same count as the draft builder). */
function craDays(entries: Entry[], projectId: string | null): number {
  return entries.reduce((sum, entry) => entry.status === 'client_project' && entry.project_id === projectId ? sum + (entry.part === 'full' ? 1 : 0.5) : sum, 0);
}

function DaysCheck({ invoice, entries }: { invoice: CraInvoice; entries: Entry[] }) {
  const billed = invoicedDays(invoice);
  const worked = craDays(entries, invoice.project_id);
  if (billed === null) return <span className="text-muted-foreground">{t('{days} CRA days · no day lines on the invoice', { days: fmtDays(worked) })}</span>;
  // Compare in half-days so 0.1 float noise never reads as a mismatch.
  if (Math.round(billed * 2) === Math.round(worked * 2)) return <span className="inline-flex items-center gap-1 text-success">
    <Check aria-hidden="true" className="size-4" />{t('{days} days, matches the CRA', { days: fmtDays(billed) })}
  </span>;
  return <span className="inline-flex items-center gap-1 text-warning">
    <TriangleAlert aria-hidden="true" className="size-4" />{t('{billed} days invoiced, {worked} in the CRA', { billed: fmtDays(billed), worked: fmtDays(worked) })}
  </span>;
}

/**
 * Invoices that bill this consultant-month (one per project), shown above the
 * admin CRA. Opening one reuses the Invoicing page's panel. Invoices are
 * admin-only (RLS): anyone else simply gets an empty list and no strip.
 */
export default function CraInvoices({ employeeId, month, entries }: { employeeId: string; month: string; /** Saved CRA entries (not the unsaved draft). */ entries: Entry[] }) {
  const api = useInvoicingApi();
  const [invoices, setInvoices] = useState<CraInvoice[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  const load = useCallback(async () => {
    // invoices is not in the generated Database types yet; read it untyped.
    const result = await (db() as unknown as SupabaseClient)
      .from('invoices')
      .select('id,number,status,provider,provider_invoice_id,due_date,issue_date,total_ht,currency,invoice_url,project_id,invoice_lines(quantity,unit),sales_projects(title)')
      .eq('employee_id', employeeId)
      .eq('period_month', `${month}-01`)
      .neq('status', 'canceled')
      .order('issue_date', { ascending: true, nullsFirst: false });
    if (result.error) throw result.error;
    return (result.data ?? []) as unknown as CraInvoice[];
  }, [employeeId, month]);

  useEffect(() => {
    let cancelled = false;
    setInvoices([]);
    load().then(rows => { if (!cancelled) setInvoices(rows); }).catch(() => { /* No access or no invoicing: no strip. */ });
    return () => { cancelled = true; };
  }, [load, tick]);

  if (!invoices.length) return null;
  return <section className="flex flex-col gap-2 rounded-lg border border-border px-4 py-3" aria-label={t('Invoices for this month')}>
    <h3 className="m-0 text-sm font-medium">{tn(invoices.length, 'Invoice for this month', 'Invoices for this month')}</h3>
    <ul className="m-0 flex list-none flex-col gap-1 p-0">
      {invoices.map(invoice => <li key={invoice.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <FileText aria-hidden="true" className="size-4 text-muted-foreground" />
        <span className="font-medium">{invoice.number || t('Draft||invoice')}</span>
        <InvoiceStatusBadge label={invoiceRowLabel(invoice)} />
        {invoice.sales_projects?.title && <span className="text-muted-foreground">{invoice.sales_projects.title}</span>}
        {invoice.issue_date && <span className="text-muted-foreground">{shortDate(invoice.issue_date)}</span>}
        <span className="tabular-nums">{t('{amount} HT', { amount: money(invoice.total_ht, invoice.currency) })}</span>
        <DaysCheck invoice={invoice} entries={entries} />
        <span className="ml-auto flex items-center gap-1">
          {invoice.invoice_url && <a className={linkButton({ variant: 'ghost', size: 'sm' })} href={invoice.invoice_url} target="_blank" rel="noreferrer">
            <ExternalLink data-icon="inline-start" aria-hidden="true" />{providerName(invoice.provider)}
          </a>}
          <Button variant="outline" size="sm" onClick={() => setOpen(invoice.id)}>{t('Open||verb')}</Button>
        </span>
      </li>)}
    </ul>
    {open && <InvoiceDraftPanel api={api} invoiceId={open} onClose={() => setOpen(null)} onChanged={() => setTick(value => value + 1)} />}
  </section>;
}
