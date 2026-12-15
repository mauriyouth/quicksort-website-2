import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, RefreshCw } from "lucide-react";
import { locale, t } from "@quicksort/i18n";
import { Badge, Button, Card, CardContent, CardHeader } from "@quicksort-sas/ui";
import { PageAlerts } from "../../ui";
import { SearchCombobox } from "../../SearchCombobox";
import { errorText, type InvoicingApi } from "./api";
import { money, shortDate } from "./format";
import type { Credit, PaymentCandidate, PaymentInvoice, PaymentsResponse } from "./types";

const WHY_LABEL: Record<PaymentCandidate["why"], string> = {
  reference: t("reference"),
  name: t("payer name"),
  amount: t("amount only — check the payer"),
};

const dayMonth = (iso: string) => {
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  return Number.isNaN(d.getTime()) ? "—" : new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "Europe/Paris" }).format(d);
};

function CreditLine({ credit }: { credit: Credit }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="min-w-0 truncate text-sm">
        <span className="text-muted-foreground">{dayMonth(credit.settledAt)}</span>
        <span className="mx-1.5 text-muted-foreground">·</span>
        <span className="font-medium">{credit.counterparty || t("Unknown payer")}</span>
        {credit.label && <span className="text-muted-foreground"> · {credit.label}</span>}
      </span>
      <span className="num shrink-0 text-sm font-medium">+{money(credit.amountCents / 100, credit.currency)}</span>
    </div>
  );
}

const invoiceLine = (inv: PaymentInvoice) =>
  `${inv.number ?? t("No number")} · ${inv.clientName || t("Unknown client")} · ${t("due {date}", { date: shortDate(inv.dueDate) })}`;

export function Payments({ api, onCount }: { api: InvoicingApi; onCount?: (n: number) => void }) {
  const [data, setData] = useState<PaymentsResponse | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [skipped, setSkipped] = useState<Record<string, string[]>>({});
  const [also, setAlso] = useState<Record<string, boolean>>({});
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [showUnmatched, setShowUnmatched] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError(""); setMessage("");
    try {
      setData(await api.get<PaymentsResponse>({ resource: "payments" }));
      setSkipped({});
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }, [api]);
  useEffect(() => { void load(); }, [load]);

  const markPaid = async (creditId: string, invoice: PaymentInvoice) => {
    setBusy(creditId); setError(""); setMessage("");
    try {
      const res = await api.post<{ warning?: string }>("mark_paid_from_credit", { invoiceId: invoice.id, creditId });
      setData((d) => d && ({
        ...d,
        matched: d.matched.filter((m) => m.credit.id !== creditId).map((m) => ({ ...m, candidates: m.candidates.filter((c) => c.invoiceId !== invoice.id) })),
        unmatched: d.unmatched.filter((c) => c.id !== creditId),
        openInvoices: d.openInvoices.filter((i) => i.id !== invoice.id),
      }));
      setMessage(`${invoice.number ? t("{number} marked as paid in Qonto.", { number: invoice.number }) : t("Invoice marked as paid in Qonto.")}${res.warning ? ` ${res.warning}` : ""}`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => { if (data) onCount?.(data.matched.length); }, [data, onCount]);

  const openInvoices = useMemo(() => data?.openInvoices ?? [], [data]);
  const sameAmount = (credit: Credit) => openInvoices.filter((i) => Math.round(Number(i.totalTtc) * 100) === credit.amountCents);

  const locked = busy !== null || loading;

  const manualPicker = (credit: Credit) => {
    const options = sameAmount(credit);
    if (options.length === 0) return <p className="m-0 text-sm text-muted-foreground">{t("No open invoice for this amount.")}</p>;
    const chosen = options.find((i) => i.id === picked[credit.id]);
    return (
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-64 flex-1">
          <SearchCombobox
            items={options}
            getId={(i) => i.id}
            getLabel={(i) => `${i.number ?? t("No number")} · ${i.clientName}`}
            matches={(i, q) => `${i.number ?? ""} ${i.clientName}`.toLowerCase().includes(q)}
            value={picked[credit.id] ?? ""}
            onPick={(id) => setPicked((p) => ({ ...p, [credit.id]: id }))}
            onClear={() => setPicked((p) => ({ ...p, [credit.id]: "" }))}
            clearLabel={t("Clear invoice")}
            placeholder={t("Link to an invoice…")}
            emptyText={() => t("No matching invoice")}
            disabled={locked}
            aria-label={t("Link to an invoice")}
          />
        </div>
        <Button size="sm" disabled={!chosen || locked} onClick={() => chosen && void markPaid(credit.id, chosen)}>
          {t("Mark invoice as paid")}
        </Button>
      </div>
    );
  };

  const matched = (data?.matched ?? []).map((m) => ({ ...m, left: m.candidates.filter((c) => !(skipped[m.credit.id] ?? []).includes(c.invoiceId)) }));

  return (
    <Card aria-label={t("Payments")}>
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <h2 className="m-0 text-base font-medium">{t("Payments received since {date}", { date: data ? shortDate(data.windowStart) : "…" })}</h2>
          {data?.truncated && <span className="text-xs text-muted-foreground">{t("Showing the latest 300 payments.")}</span>}
        </div>
        <Button variant="outline" size="sm" disabled={loading || busy !== null} onClick={() => void load()}>
          <RefreshCw data-icon="inline-start" className={loading ? "animate-spin" : undefined} /> {t("Refresh")}
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <PageAlerts error={error} message={message} />
        {data?.note && <p role="status" className="m-0 text-sm text-muted-foreground">{data.note}</p>}
        {!data ? (
          !error && <p role="status" className="m-0 text-sm text-muted-foreground">{t("Loading payments…")}</p>
        ) : (
          <>
            {matched.length === 0 && <p className="m-0 text-sm text-muted-foreground">{t("No payment waiting to be matched.")}</p>}
            {matched.map(({ credit, left, topClaimed }) => {
              // topClaimed: every candidate is another payment's suggestion, so offer them only as alternatives.
              const current = topClaimed ? undefined : left[0];
              const rest = topClaimed ? left : left.slice(1);
              const isOpen = also[credit.id];
              return (
                <div key={credit.id} className="flex flex-col gap-2 border-t border-border pt-4 first:border-t-0 first:pt-0">
                  <CreditLine credit={credit} />
                  {current || rest.length > 0 ? (
                    <>
                      {current ? (
                        <>
                          <div className="flex flex-wrap items-center gap-2 pl-4 text-sm">
                            <span aria-hidden="true">→</span>
                            <span>{invoiceLine(current.invoice)}</span>
                            <Badge variant={current.why === "amount" ? "outline" : "secondary"}>{WHY_LABEL[current.why]}</Badge>
                          </div>
                          <div className="flex flex-wrap gap-2 pl-4">
                            <Button size="sm" disabled={locked} onClick={() => void markPaid(credit.id, current.invoice)}>{t("Mark invoice as paid")}</Button>
                            <Button size="sm" variant="ghost" disabled={locked}
                              onClick={() => setSkipped((s) => ({ ...s, [credit.id]: [...(s[credit.id] ?? []), current.invoiceId] }))}>
                              {t("Not this one")}
                            </Button>
                          </div>
                        </>
                      ) : (
                        <p className="m-0 pl-4 text-sm text-muted-foreground">{t("Every invoice for this amount is already suggested for another payment.")}</p>
                      )}
                      {rest.length > 0 && (
                        <div className="pl-4">
                          <button type="button" aria-expanded={!!isOpen} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
                            onClick={() => setAlso((a) => ({ ...a, [credit.id]: !a[credit.id] }))}>
                            {isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />} {t("Also possible ({count})", { count: rest.length })}
                          </button>
                          {isOpen && (
                            <ul className="m-0 mt-2 flex list-none flex-col gap-2 p-0">
                              {rest.map((c) => (
                                <li key={c.invoiceId} className="flex flex-wrap items-center gap-2 text-sm">
                                  <span>{invoiceLine(c.invoice)}</span>
                                  <Badge variant="outline">{WHY_LABEL[c.why]}</Badge>
                                  <Button size="sm" variant="outline" disabled={locked} onClick={() => void markPaid(credit.id, c.invoice)}>{t("Mark as paid")}</Button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="pl-4">{manualPicker(credit)}</div>
                  )}
                </div>
              );
            })}

            <div className="border-t border-border pt-4">
              <button type="button" aria-expanded={showUnmatched} className="inline-flex items-center gap-1 text-sm font-medium"
                onClick={() => setShowUnmatched((v) => !v)}>
                {showUnmatched ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />} {t("No matching invoice ({count})", { count: data.unmatched.length })}
              </button>
              {showUnmatched && (
                <div className="mt-3 flex flex-col gap-4">
                  {data.unmatched.map((credit) => (
                    <div key={credit.id} className="flex flex-col gap-2">
                      <CreditLine credit={credit} />
                      <div className="pl-4">{manualPicker(credit)}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
