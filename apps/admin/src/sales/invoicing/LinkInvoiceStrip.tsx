import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { t, tNode } from "@quicksort/i18n";
import { Button, NativeSelect, NativeSelectOption } from "@quicksort-sas/ui";
import { errorText, type InvoicingApi } from "./api";
import { money, monthLabel, shortDate } from "./format";
import type { Invoice } from "./types";

type Target = { projectId: string; employeeId: string; billedClientId: string; consultantName: string };

/**
 * Inline strip under a CRA consultant-month that is not invoiced yet: pick a
 * imported invoice (no consultant yet, same project or same client) that already
 * bills it, so the month stops showing as "to invoice".
 */
export function LinkInvoiceStrip({
  api,
  target,
  month,
  disabled = false,
  onLinked,
  onClose,
}: {
  api: InvoicingApi;
  target: Target;
  month: string;
  disabled?: boolean;
  onLinked: (invoice: Invoice) => void;
  onClose: () => void;
}) {
  const [invoices, setInvoices] = useState<Invoice[] | null>(null);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    api.get<{ invoices: Invoice[] }>({ resource: "link-candidates", projectId: target.projectId, billedClientId: target.billedClientId ?? "", month })
      .then((r) => { if (live) setInvoices(r.invoices); })
      .catch((e) => { if (live) setError(errorText(e, t("Could not load the invoices."))); });
    return () => { live = false; };
  }, [api, target.projectId, target.billedClientId, month]);

  // Already filtered and ordered by the server: same project first, then the client's unassigned imports.
  const candidates = invoices ?? [];

  async function link() {
    if (!choice || busy) return;
    setBusy(true); setError("");
    try {
      const r = await api.post<{ invoice: Invoice }>("link_invoice", { invoiceId: choice, projectId: target.projectId, employeeId: target.employeeId, month });
      onLinked(r.invoice);
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }

  const locked = disabled || busy;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md bg-muted/60 px-3 py-2 text-sm">
      <span className="text-muted-foreground">
        {tNode("Already billed outside the CRA? Link {who} · {month} to", {
          who: target.consultantName ? <strong className="font-medium text-foreground">{target.consultantName}</strong> : t("this CRA"),
          month: monthLabel(month),
        })}
      </span>
      {invoices === null ? (
        !error && <span className="text-xs text-muted-foreground">{t("Loading invoices…")}</span>
      ) : candidates.length === 0 ? (
        <span className="text-xs text-muted-foreground">{t("No imported invoice without a consultant for this client.")}</span>
      ) : (
        <>
          <NativeSelect size="sm" className="max-w-full" aria-label={t("Invoice to link")} autoFocus value={choice} disabled={locked} onChange={(e) => setChoice(e.target.value)}>
            <NativeSelectOption value="">{t("Choose an invoice")}</NativeSelectOption>
            {candidates.map((i) => (
              <NativeSelectOption key={i.id} value={i.id}>
                {i.number || t("Draft||invoice")} · {shortDate(i.issue_date)} · {t("{amount} TTC", { amount: money(i.total_ttc, i.currency) })}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <Button size="sm" disabled={locked || !choice} onClick={() => void link()}>
            {busy ? t("Linking…") : t("Link||verb")}
          </Button>
        </>
      )}
      {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
      <Button variant="ghost" size="icon-sm" className="ml-auto" aria-label={t("Close")} disabled={busy} onClick={onClose}><X /></Button>
    </div>
  );
}
