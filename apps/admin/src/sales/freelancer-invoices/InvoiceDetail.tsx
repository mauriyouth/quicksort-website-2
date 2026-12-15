import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Check, CircleAlert, CreditCard, ExternalLink, Eye, EyeOff, FileText, Mail, Pencil, Upload, X } from "lucide-react";
import { cn } from "cn";
import { formatDate, t, tn } from "@quicksort/i18n";
import {
  Badge,
  Button,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  Textarea,
} from "@quicksort-sas/ui";
import { PageAlerts } from "../../ui";
import { errorText, FreelancerInvoicesError } from "./api";
import type { Billing, FreelancerInvoicesApi, InvoiceEvent, InvoiceView, MonthRow, Payment } from "./api";
import { centsInput, craCheck, dayCount, dayMonth, euro, EVENT_LABELS, FLAG_LABELS, parseEuros, statusCell } from "./format";
import type { Tone } from "./format";

const PAID_ELSEWHERE = t("This payment is already linked to another invoice. Unlink it there, or record it as one payment for several invoices.");
const NOTE_MIN = 3;

const MATCHED_BY: Record<Payment["matchedBy"], string> = { automatic: t("Automatically (exact amount and payee)"), confirmed: t("Suggestion confirmed"), manual: t("Linked by hand") };
const WHY: Record<string, string> = { name_fuzzy: t("payee name close"), amount_differs: t("amount differs"), ambiguous: t("several possible"), probable: t("suggested") };

/** "IBAN FR76 3000 … 5477" when the transfer has no payee name, which is common for freelancer transfers. */
function payee(d: { counterparty: string; iban: string | null }): string {
  const iban = d.iban ? `IBAN ${d.iban.slice(0, 4)} … ${d.iban.slice(-4)}` : "";
  return [d.counterparty, iban].filter(Boolean).join(" · ") || t("Unknown payee");
}
const fullDate = (iso: string | null | undefined) =>
  iso ? formatDate(iso, { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Paris" }) : "—";
/** The API's cap (apps/admin/api/freelancer-invoices.ts). */
const MAX_PDF_BYTES = 3 * 1024 * 1024;

/** The file as base64, without the data-URL prefix. */
function toBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1] ?? "");
    reader.onerror = () => reject(new Error(t("The file could not be read.")));
    reader.readAsDataURL(file);
  });
}

export const toneClass: Record<Tone, string> = {
  ok: "text-success",
  warning: "text-warning",
  danger: "text-destructive",
  muted: "text-muted-foreground",
};

type FieldEdit = {
  number: string; issueDate: string; dueDate: string; periodMonth: string;
  amountHt: string; vat: string; amountTtc: string; isCreditNote: boolean;
};
const toEdit = (i: InvoiceView): FieldEdit => ({
  number: i.number ?? "",
  issueDate: i.issueDate ?? "",
  dueDate: i.dueDate ?? "",
  periodMonth: (i.periodMonth ?? "").slice(0, 7),
  amountHt: centsInput(i.amountHtCents),
  vat: centsInput(i.vatCents),
  amountTtc: centsInput(i.amountTtcCents),
  isCreditNote: i.isCreditNote,
});

/** Only what changed, in the API's field names; null when an amount does not parse. */
function changedFields(inv: InvoiceView, e: FieldEdit): Record<string, unknown> | null {
  const out: Record<string, unknown> = {};
  const orNull = (s: string) => (s.trim() ? s.trim() : null);
  if (e.number.trim() !== (inv.number ?? "")) out.number = e.number.trim();
  if (orNull(e.issueDate) !== inv.issueDate) out.issueDate = orNull(e.issueDate);
  if (orNull(e.dueDate) !== inv.dueDate) out.dueDate = orNull(e.dueDate);
  const period = e.periodMonth ? `${e.periodMonth}-01` : null;
  if (period !== inv.periodMonth) out.periodMonth = period;
  for (const [key, text, current] of [
    ["amountHtCents", e.amountHt, inv.amountHtCents],
    ["vatCents", e.vat, inv.vatCents],
    ["amountTtcCents", e.amountTtc, inv.amountTtcCents],
  ] as const) {
    const cents = parseEuros(text);
    if (cents === undefined) return null;
    if (cents !== current) out[key] = cents;
  }
  if (e.isCreditNote !== inv.isCreditNote) out.isCreditNote = e.isCreditNote;
  return out;
}

/**
 * Freelancer invoices → detail panel. One invoice (or, for a missing invoice,
 * just the freelancer's month): the PDF, its editable fields, the CRA
 * breakdown, suggested payments, the review, billing details and history.
 */
export function InvoiceDetail({
  api, name, row, invoice, others = [], onClose, onChanged,
}: {
  api: FreelancerInvoicesApi;
  name: string;
  /** The freelancer's month; null for an invoice without a period. */
  row: MonthRow | null;
  /** Null when the invoice is missing. */
  invoice: InvoiceView | null;
  /** The same freelancer's other unpaid, non-rejected invoices: one debit may pay several. */
  others?: InvoiceView[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [note, setNote] = useState("");
  // Per suggested debit, the other invoices it also pays.
  const [alsoPays, setAlsoPays] = useState<Record<string, string[]>>({});
  const [edit, setEdit] = useState<FieldEdit | null>(invoice ? toEdit(invoice) : null);
  const [billing, setBilling] = useState<Billing | null>(row ? row.billing : null);
  const [emails, setEmails] = useState(row ? row.billing.extraEmails.join(", ") : "");
  const [events, setEvents] = useState<InvoiceEvent[] | null>(null);
  const [editingFields, setEditingFields] = useState(false);
  const [editingBilling, setEditingBilling] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [showIban, setShowIban] = useState(false);
  const pdfInput = useRef<HTMLInputElement>(null);
  const locked = busy !== null;

  // A reload brings a new version: start the form again from it.
  const version = invoice?.version;
  useEffect(() => { if (invoice) setEdit(toEdit(invoice)); }, [invoice?.id, version]); // eslint-disable-line react-hooks/exhaustive-deps

  const invoiceId = invoice?.id;
  const loadEvents = useCallback(async () => {
    if (!invoiceId) return;
    try { setEvents((await api.get<{ events: InvoiceEvent[] }>({ resource: "events", id: invoiceId })).events); }
    catch (e) { setError(errorText(e, t("Could not load the history."))); }
  }, [api, invoiceId]);
  useEffect(() => { void loadEvents(); }, [loadEvents, version]);

  /** Runs one action; true when it succeeded. */
  async function act(name: string, fn: () => Promise<unknown>, done: string | (() => string), pay = false): Promise<boolean> {
    if (busy) return false;
    setBusy(name); setError(""); setMessage("");
    try {
      await fn();
      if (name === "accept" || name === "reject") setNote("");
      setMessage(typeof done === "function" ? done() : done);
      onChanged();
      void loadEvents();
      return true;
    } catch (e) {
      setError(pay && e instanceof FreelancerInvoicesError && e.status === 409 ? PAID_ELSEWHERE : errorText(e));
      return false;
    } finally { setBusy(null); }
  }

  // An invoice the freelancer could not send (portal closed, mail missed), filed for them.
  async function uploadPdf(file: File) {
    if (!row) return;
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) { setError(t("Only PDF invoices are accepted.")); return; }
    if (file.size > MAX_PDF_BYTES) { setError(t("The invoice is larger than 3 MB.")); return; }
    let duplicate = false;
    await act("upload", async () => {
      const data = await toBase64(file);
      duplicate = (await api.post<{ duplicate: boolean }>("upload", { employeeId: row.employeeId, fileName: file.name, mimeType: "application/pdf", data })).duplicate;
    }, () => (duplicate ? t("This invoice is already on file.") : t("Invoice uploaded. It is read and checked like an emailed one.")));
  }

  async function openPdf() {
    if (!invoice || busy) return;
    // Opened before the request so the browser does not block it as a popup.
    const tab = window.open("", "_blank");
    setBusy("pdf"); setError("");
    try {
      const { url } = await api.get<{ url: string }>({ resource: "pdf", id: invoice.id });
      if (tab) { tab.opener = null; tab.location.href = url; } else window.location.assign(url);
    } catch (e) { tab?.close(); setError(errorText(e, t("Could not open the PDF."))); }
    finally { setBusy(null); }
  }

  const fields = invoice && edit ? changedFields(invoice, edit) : null;
  const fieldsInvalid = !!invoice && !!edit && fields === null;
  const fieldsDirty = !!fields && Object.keys(fields).length > 0;
  const noteOk = note.trim().length >= NOTE_MIN;
  const status = invoice ? statusCell(invoice) : { text: t("Missing"), tone: "danger" as Tone };
  const check = craCheck(row);
  const emailList = emails.split(/[,;\s]+/).map((e) => e.trim()).filter(Boolean);
  const billingDirty = !!row && !!billing && (
    billing.companyName !== row.billing.companyName || billing.siret !== row.billing.siret || billing.iban !== row.billing.iban
    || emailList.join(",") !== row.billing.extraEmails.join(","));
  const due = invoice ? dueSummary(invoice) : null;
  const cra = craSummary(row);
  const showReview = !!invoice && invoice.review !== "rejected";
  const reviewOpen = invoice?.review === "to_check" || rejecting;

  const uploadButton = (variant: "outline" | "ghost") => (
    <>
      <input ref={pdfInput} type="file" accept="application/pdf,.pdf" className="hidden"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (file) void uploadPdf(file);
        }} />
      <Button variant={variant} size="sm" disabled={locked} onClick={() => pdfInput.current?.click()}>
        <Upload data-icon="inline-start" /> {busy === "upload" ? t("Uploading…") : t("Upload invoice")}
      </Button>
    </>
  );

  return (
    <Sheet open onOpenChange={(open) => { if (!open && !locked) onClose(); }}>
      <SheetContent className="gap-0 data-[side=right]:sm:max-w-[640px]">
        <SheetHeader className="gap-3 py-5">
          <span className="label-mono flex items-center gap-1.5">
            {invoice ? <><Mail className="size-3" aria-hidden /> {t("{source} · received {date}", { source: invoice.source === "email" ? t("Email") : t("Portal"), date: dayMonth(invoice.createdAt) })}</> : t("No invoice received")}
            {invoice?.periodMonth && <span className="text-muted-foreground/70"> · {monthLabel(invoice.periodMonth)}</span>}
          </span>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1.5">
              <SheetTitle className="text-2xl">{name || t("Freelancer")}</SheetTitle>
              <SheetDescription render={<div />} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {invoice && <span className="num text-foreground">{invoice.number || t("No number")}</span>}
                {invoice?.issueDate && <><span aria-hidden>·</span><span>{t("Issued {date}", { date: dayMonth(invoice.issueDate) })}</span></>}
                {invoice?.isCreditNote && <Badge variant="outline">{t("Credit note")}</Badge>}
              </SheetDescription>
            </div>
            <Badge variant={badgeVariant[status.tone]} className="h-6 px-2 text-[11px]">{status.text}</Badge>
          </div>

          {invoice && (
            <dl className="m-0 grid grid-cols-3 divide-x divide-border overflow-hidden rounded-lg border border-border">
              <Figure label={invoice.isCreditNote ? t("Credit note") : t("Amount to pay")} value={euro(invoice.amountTtcCents)}
                sub={invoice.amountHtCents != null ? t("TTC · {amount} HT", { amount: euro(invoice.amountHtCents) }) : t("TTC")} />
              <Figure label={invoice.display.status === "paid" ? t("Paid||invoice") : t("Due")} value={due!.value} sub={due!.sub} tone={due!.tone} />
              <Figure label={t("CRA check")} value={cra.value} sub={cra.sub} tone={check.tone} />
            </dl>
          )}

          {invoice && <Progress invoice={invoice} />}
        </SheetHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-6 *:shrink-0">
          <PageAlerts error={error} message={message} />

          {invoice ? (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card p-3">
                <div aria-hidden className="flex h-12 w-10 items-center justify-center rounded-md bg-muted text-muted-foreground"><FileText className="size-5" /></div>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium">{invoice.number ? `${invoice.number}.pdf` : t("Invoice PDF")}</span>
                  <span className="text-xs text-muted-foreground">{invoice.documentId ? t("Fields read from the PDF") : t("No PDF on file")}</span>
                </div>
                {uploadButton("ghost")}
                <Button size="sm" disabled={locked || !invoice.documentId} onClick={() => void openPdf()}>
                  <ExternalLink data-icon="inline-start" /> {busy === "pdf" ? t("Opening…") : invoice.documentId ? t("Open PDF") : t("No PDF on file")}
                </Button>
              </div>
              {invoice.flags.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {invoice.flags.map((f) => <Badge key={f} variant="warning"><CircleAlert data-icon="inline-start" /> {FLAG_LABELS[f] ?? f}</Badge>)}
                </div>
              )}
            </div>
          ) : row && (
            <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-border p-5">
              <div className="flex flex-col gap-1">
                <span className="font-medium">{t("No invoice for this month yet")}</span>
                <span className="text-sm text-muted-foreground">{t("Upload a PDF the freelancer could not send, such as the last one after they left. It is read and checked like an emailed one.")}</span>
              </div>
              {uploadButton("outline")}
            </div>
          )}

          {row && (
            <section aria-labelledby="fi-cra" className={cn("flex flex-col gap-4 rounded-lg border bg-card p-4",
              check.tone === "warning" ? "border-warning/40" : check.tone === "danger" ? "border-destructive/40" : "border-border")}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 id="fi-cra" className="m-0 text-base font-medium">{t("CRA check")}</h3>
                <span className={cn("flex items-center gap-1.5 text-sm", toneClass[check.tone])}>
                  {check.tone === "ok" ? <Check className="size-4" aria-hidden /> : check.tone === "muted" ? null : <CircleAlert className="size-4" aria-hidden />}
                  {cra.headline}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <Term label={t("Days in CRA")} value={row.expected ? dayCount(row.expected.days) : "—"} />
                <Term label={t("× TJM")} value={row.missingRate ? t("No TJM") : row.rates.length === 1 ? euro(row.rates[0].dailyRate * 100) : row.rates.length ? tn(row.rates.length, "{count} rate", "{count} rates") : "—"}
                  tone={row.missingRate ? "warning" : undefined} />
                <Term label={t("= Expected HT")} value={euro(row.check.expectedCents)} />
              </div>
              {row.rates.length > 1 && (
                <p className="m-0 text-xs text-muted-foreground">
                  {row.rates.map((r) => t("{rate} from {date}", { rate: euro(r.dailyRate * 100), date: dayMonth(r.startDate) })).join(" · ")}
                </p>
              )}
              <dl className="m-0 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 rounded-md bg-muted/60 px-3 py-2.5 text-sm">
                <dt className="text-muted-foreground">{t("Expected HT")}</dt>
                <dd className="num m-0 text-right">{euro(row.check.expectedCents)}</dd>
                <dt className="text-muted-foreground">{t("Invoiced HT")} <span className="text-muted-foreground/70">{t("(credit notes deducted)")}</span></dt>
                <dd className="num m-0 text-right">{euro(row.check.invoicedHtCents)}</dd>
                <dt className="border-t border-border pt-2 font-medium">{t("Difference")}</dt>
                <dd className={cn("num m-0 border-t border-border pt-2 text-right font-medium", row.check.ok ? "text-success" : "text-warning")}>{row.check.diffCents == null ? "—" : euro(row.check.diffCents)}</dd>
              </dl>
            </section>
          )}

          {invoice && invoice.display.status !== "paid" && invoice.review !== "rejected" && (
            <Section title={t("Payment")} icon={<CreditCard className="size-4" />}
              description={invoice.suggestions.length ? t("Debits from Qonto that may pay this invoice.")
                : invoice.review === "ok" ? (row?.billing.iban
                  ? t("Waiting for a {amount} debit in Qonto to {iban}.", { amount: euro(invoice.amountTtcCents), iban: maskIban(row.billing.iban) })
                  : t("Waiting for a {amount} debit in Qonto.", { amount: euro(invoice.amountTtcCents) }))
                : t("No matching debit in Qonto yet.")}>
              {invoice.suggestions.map((s) => (
                <div key={s.transactionId} className="flex flex-col gap-2 rounded-md bg-muted/60 px-3 py-2.5 text-sm">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium">{payee(s)}</span>
                    <span className="text-xs text-muted-foreground">
                      <span className="num">{euro(s.amountCents)}</span> · {fullDate(s.settledAt)}{s.why ? ` · ${WHY[s.why] ?? s.why}` : ""}
                    </span>
                    {(s.label || s.reference) && <span className="text-xs break-words text-muted-foreground">{[s.label, s.reference].filter(Boolean).join(" · ")}</span>}
                  </div>
                  <div className="flex gap-2">
                    <Button variant="ghost" size="sm" disabled={locked}
                      onClick={() => void act(`dismiss:${s.transactionId}`, () => api.post("dismiss_match", { invoiceId: invoice.id, transactionId: s.transactionId }), t("Suggestion dismissed."))}>
                      {t("Dismiss")}
                    </Button>
                    <Button size="sm" disabled={locked}
                      onClick={() => {
                        const extra = alsoPays[s.transactionId] ?? [];
                        void act(`confirm:${s.transactionId}`, () => extra.length
                          ? api.post("link_debit", { invoiceIds: [invoice.id, ...extra], transactionId: s.transactionId })
                          : api.post("confirm_match", { invoiceId: invoice.id, transactionId: s.transactionId }),
                        extra.length ? t("Payment recorded for {count} invoices.", { count: extra.length + 1 }) : t("Payment confirmed."), true);
                      }}>
                      {busy === `confirm:${s.transactionId}` ? t("Confirming…") : (alsoPays[s.transactionId]?.length ? t("Confirm for {count} invoices", { count: alsoPays[s.transactionId].length + 1 }) : t("Confirm"))}
                    </Button>
                  </div>
                </div>
                {others.length > 0 && (
                  <fieldset className="m-0 flex flex-col gap-1.5 border-0 border-t border-border p-0 pt-2" aria-label={t("Also pays ({payee})", { payee: s.counterparty || t("this debit") })}>
                    <legend className="float-left mb-1 p-0 text-xs text-muted-foreground">{t("Also pays… (one payment for several invoices)")}</legend>
                    {others.map((o) => {
                      const picked = alsoPays[s.transactionId] ?? [];
                      return (
                        <label key={o.id} className="flex items-center gap-2 text-xs">
                          <Checkbox checked={picked.includes(o.id)} disabled={locked}
                            onCheckedChange={(v) => setAlsoPays((prev) => ({
                              ...prev,
                              [s.transactionId]: v === true ? [...picked.filter((id) => id !== o.id), o.id] : picked.filter((id) => id !== o.id),
                            }))} />
                          <span className="num">{o.number || t("No number")}</span>
                          <span className="text-muted-foreground">{t("{amount} TTC", { amount: euro(o.amountTtcCents) })}{o.periodMonth ? "" : ` · ${t("no period")}`}</span>
                        </label>
                      );
                    })}
                  </fieldset>
                )}
                </div>
              ))}
            </Section>
          )}

          {invoice?.display.status === "paid" && (
            <Section title={t("Payment")} icon={<CreditCard className="size-4" />} description={t("Paid {date} from Qonto.", { date: dayMonth(invoice.paidAt) })}
              action={
                <Button variant="ghost" size="sm" disabled={locked}
                  onClick={() => void act("unlink", () => api.post("unlink", { invoiceId: invoice.id }), t("Payment unlinked."))}>
                  {busy === "unlink" ? t("Unlinking…") : t("Unlink payment")}
                </Button>
              }>
              {invoice.payment && (
                <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 rounded-md bg-muted/60 px-3 py-2.5 text-sm">
                  <dt className="text-muted-foreground">{t("Amount")}</dt>
                  <dd className="m-0 num font-medium">{euro(invoice.payment.amountCents)}
                    {invoice.amountTtcCents != null && invoice.payment.amountCents !== invoice.amountTtcCents && (
                      <span className="font-normal text-warning"> · {t("invoice {amount} TTC", { amount: euro(invoice.amountTtcCents) })}</span>
                    )}
                  </dd>
                  <dt className="text-muted-foreground">{t("Settled")}</dt>
                  <dd className="m-0">{fullDate(invoice.payment.settledAt)}</dd>
                  <dt className="text-muted-foreground">{t("Paid to")}</dt>
                  <dd className="m-0">{payee(invoice.payment)}</dd>
                  {invoice.payment.label && <><dt className="text-muted-foreground">{t("Qonto label")}</dt><dd className="m-0 break-words">{invoice.payment.label}</dd></>}
                  {invoice.payment.reference && <><dt className="text-muted-foreground">{t("Reference")}</dt><dd className="m-0 break-words">{invoice.payment.reference}</dd></>}
                  <dt className="text-muted-foreground">{t("Matched")}</dt>
                  <dd className="m-0">{MATCHED_BY[invoice.payment.matchedBy]}{invoice.payment.decidedBy && invoice.payment.matchedBy !== "automatic" ? ` ${t("by {name}", { name: invoice.payment.decidedBy })}` : ""}</dd>
                  {invoice.payment.alsoPays.length > 0 && <><dt className="text-muted-foreground">{t("Also paid")}</dt><dd className="m-0 num">{invoice.payment.alsoPays.join(", ")}</dd></>}
                </dl>
              )}
            </Section>
          )}

          {invoice && edit && (
            <Section title={t("Invoice details")} description={editingFields ? t("Saving sends the invoice back to To check.") : t("Read from the PDF.")}
              action={!editingFields && <EditButton label={t("Edit invoice details")} disabled={locked} onClick={() => setEditingFields(true)} />}>
              {editingFields ? (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <TextField id="fi-number" label={t("Invoice number")} value={edit.number} disabled={locked} onChange={(v) => setEdit({ ...edit, number: v })} />
                    <TextField id="fi-period" label={t("Month worked")} type="month" value={edit.periodMonth} disabled={locked} onChange={(v) => setEdit({ ...edit, periodMonth: v })} />
                    <TextField id="fi-issue" label={t("Issue date")} type="date" value={edit.issueDate} disabled={locked} onChange={(v) => setEdit({ ...edit, issueDate: v })} />
                    <TextField id="fi-due" label={t("Due date")} type="date" value={edit.dueDate} disabled={locked} onChange={(v) => setEdit({ ...edit, dueDate: v })} />
                    <TextField id="fi-ht" label={t("Amount HT (€)")} inputMode="decimal" value={edit.amountHt} disabled={locked} onChange={(v) => setEdit({ ...edit, amountHt: v })} />
                    <TextField id="fi-vat" label={t("VAT (€)")} inputMode="decimal" value={edit.vat} disabled={locked} onChange={(v) => setEdit({ ...edit, vat: v })} />
                    <TextField id="fi-ttc" label={t("Amount TTC (€)")} inputMode="decimal" value={edit.amountTtc} disabled={locked} onChange={(v) => setEdit({ ...edit, amountTtc: v })} />
                    <label className="flex items-center gap-2 self-end pb-2 text-sm">
                      <Checkbox checked={edit.isCreditNote} disabled={locked} onCheckedChange={(v) => setEdit({ ...edit, isCreditNote: v === true })} />
                      {t("Credit note")}
                    </label>
                  </div>
                  {fieldsInvalid && <p role="alert" className="m-0 text-xs text-destructive">{t("Type amounts in euros, like 8450 or 8450.50.")}</p>}
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" disabled={locked || !fieldsDirty}
                      onClick={() => void act("fields", () => api.post("update_fields", { id: invoice.id, version: invoice.version, fields }), t("Details saved."))
                        .then((ok) => { if (ok) setEditingFields(false); })}>
                      {busy === "fields" ? t("Saving…") : t("Save details")}
                    </Button>
                    <Button variant="ghost" size="sm" disabled={locked} onClick={() => { setEdit(toEdit(invoice)); setEditingFields(false); }}>{t("Cancel")}</Button>
                  </div>
                </>
              ) : (
                <dl className="m-0 grid grid-cols-2 gap-x-6">
                  <Row label={t("Invoice number")} mono>{invoice.number || "—"}</Row>
                  <Row label={t("Month worked")}>{monthLabel(invoice.periodMonth, "long")}</Row>
                  <Row label={t("Issue date")}>{fullDate(invoice.issueDate)}</Row>
                  <Row label={t("Due date")}>{fullDate(invoice.dueDate)}</Row>
                  <Row label={t("Credit note")} last>{invoice.isCreditNote ? t("Yes") : t("No")}</Row>
                  <Row label={t("Amounts")} mono last>
                    <span className="block">{t("{amount} HT", { amount: euro(invoice.amountHtCents) })}</span>
                    <span className="block text-muted-foreground">+ {t("{amount} VAT", { amount: euro(invoice.vatCents) })}</span>
                    <span className="block">= {t("{amount} TTC", { amount: euro(invoice.amountTtcCents) })}</span>
                  </Row>
                </dl>
              )}
            </Section>
          )}

          {row && billing && (
            <Section title={t("Billing details")} description={t("Who we pay, for all this freelancer's invoices.")}
              action={!editingBilling && <EditButton label={t("Edit billing details")} disabled={locked} onClick={() => setEditingBilling(true)} />}>
              {editingBilling ? (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <TextField id="fi-company" label={t("Company name")} value={billing.companyName} disabled={locked} onChange={(v) => setBilling({ ...billing, companyName: v })} />
                    <TextField id="fi-siret" label="SIRET" value={billing.siret} disabled={locked} onChange={(v) => setBilling({ ...billing, siret: v })} />
                    <TextField id="fi-iban" label="IBAN" value={billing.iban} disabled={locked} onChange={(v) => setBilling({ ...billing, iban: v })} />
                    <TextField id="fi-emails" label={t("Extra emails")} value={emails} disabled={locked} onChange={setEmails} placeholder="billing@company.fr" />
                  </div>
                  <p className="m-0 text-xs text-muted-foreground">{t("Extra emails are other addresses this freelancer sends invoices from.")}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" disabled={locked || !billingDirty}
                      onClick={() => void act("billing", () => api.post("save_billing", {
                        employeeId: row.employeeId, companyName: billing.companyName.trim(), siret: billing.siret.trim(), iban: billing.iban.trim(), extraEmails: emailList,
                      }), t("Billing details saved.")).then((ok) => { if (ok) setEditingBilling(false); })}>
                      {busy === "billing" ? t("Saving…") : t("Save billing details")}
                    </Button>
                    <Button variant="ghost" size="sm" disabled={locked}
                      onClick={() => { setBilling(row.billing); setEmails(row.billing.extraEmails.join(", ")); setEditingBilling(false); }}>{t("Cancel")}</Button>
                  </div>
                </>
              ) : (
                <dl className="m-0 flex flex-col">
                  <Row inline label={t("Company")}>{row.billing.companyName || <Empty />}</Row>
                  <Row inline label="SIRET" mono>{row.billing.siret ? formatSiret(row.billing.siret) : <Empty />}</Row>
                  <Row inline label="IBAN" mono>
                    {row.billing.iban ? (
                      <span className="inline-flex items-center gap-1">
                        {showIban ? formatIban(row.billing.iban) : maskIban(row.billing.iban)}
                        <Button variant="ghost" size="icon-sm" aria-label={showIban ? t("Hide IBAN") : t("Show full IBAN")} onClick={() => setShowIban(!showIban)}>
                          {showIban ? <EyeOff /> : <Eye />}
                        </Button>
                      </span>
                    ) : <Empty />}
                  </Row>
                  <Row inline label={t("Extra sender emails")} last>{row.billing.extraEmails.length ? row.billing.extraEmails.join(", ") : <Empty text={t("None")} />}</Row>
                </dl>
              )}
            </Section>
          )}

          {invoice && (
            <section aria-labelledby="fi-history" className="flex flex-col gap-3 px-1">
              <h3 id="fi-history" className="label-mono m-0">{t("History")}</h3>
              {!events ? (
                <p role="status" className="m-0 text-sm text-muted-foreground">{t("Loading…")}</p>
              ) : events.length === 0 ? (
                <p className="m-0 text-sm text-muted-foreground">{t("Nothing yet.")}</p>
              ) : (
                <ol className="m-0 flex list-none flex-col p-0">
                  {events.map((ev, i) => (
                    <li key={ev.id} className="flex gap-3">
                      <div aria-hidden className="flex w-3 flex-col items-center">
                        <span className={cn("mt-1.5 size-2 rounded-full", i === 0 ? eventDot(ev.kind) : "bg-muted-foreground/40")} />
                        {i < events.length - 1 && <span className="mt-1 w-px flex-1 bg-border" />}
                      </div>
                      <div className={cn("flex min-w-0 flex-col", i < events.length - 1 && "pb-3")}>
                        <span className="text-sm">{EVENT_LABELS[ev.kind] ?? ev.kind}{typeof ev.detail?.note === "string" && ev.detail.note ? `: ${ev.detail.note}` : ""}</span>
                        <span className="text-xs text-muted-foreground">{dayMonth(ev.created_at)} · {ev.actor_email}</span>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          )}
        </div>

        {invoice?.review === "rejected" && (
          <SheetFooter className="sm:justify-start">
            <p className="m-0 flex items-center gap-2 text-sm text-muted-foreground"><X className="size-4 text-destructive" aria-hidden />{invoice.reviewNote ? t("Rejected: {note}", { note: invoice.reviewNote }) : t("Rejected.")}</p>
          </SheetFooter>
        )}

        {showReview && invoice && (
          <SheetFooter className="flex-col! items-stretch! gap-2.5 bg-card py-3">
            {invoice.review === "ok" && !rejecting && (
              <div className="flex flex-wrap items-center gap-3">
                <p className="m-0 flex min-w-0 flex-1 items-center gap-2 text-sm text-muted-foreground">
                  <Check className="size-4 shrink-0 text-success" aria-hidden />
                  {invoice.reviewNote ? t("Approved: {note}", { note: invoice.reviewNote }) : t("Approved.")}
                  {invoice.display.status === "to_pay" ? ` ${t("Paid when Qonto shows the debit.")}` : ""}
                </p>
                <Button variant="outline" className="text-destructive hover:text-destructive" disabled={locked} onClick={() => setRejecting(true)}>{t("Reject…")}</Button>
              </div>
            )}
            {reviewOpen && (
              <>
                <Field className="gap-1.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <FieldLabel htmlFor="fi-note">{t("Review note")}</FieldLabel>
                    <FieldDescription className="text-xs">{t("At least {count} characters.", { count: NOTE_MIN })}</FieldDescription>
                  </div>
                  <Textarea id="fi-note" rows={2} className="min-h-12 text-sm md:text-sm" value={note} maxLength={500} disabled={locked} onChange={(e) => setNote(e.target.value)}
                    placeholder={rejecting ? t("Why it is rejected") : invoice.display.warning ? t("Why the difference with the CRA is fine, or why you reject it") : t("Approve or reject, with a note")} />
                </Field>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" className="text-destructive hover:text-destructive" disabled={locked || !noteOk}
                    onClick={() => void act("reject", () => api.post("reject", { id: invoice.id, note: note.trim() }), t("Invoice rejected.")).then((ok) => { if (ok) setRejecting(false); })}>
                    {busy === "reject" ? t("Rejecting…") : t("Reject")}
                  </Button>
                  {rejecting && <Button variant="ghost" disabled={locked} onClick={() => { setRejecting(false); setNote(""); }}>{t("Cancel")}</Button>}
                  <span className="flex-1" />
                  {invoice.review === "to_check" && (
                    <Button disabled={locked || !noteOk}
                      onClick={() => void act("accept", () => api.post("accept_difference", { id: invoice.id, note: note.trim() }), t("Invoice approved."))}>
                      <Check data-icon="inline-start" /> {busy === "accept" ? t("Saving…") : invoice.display.warning ? t("Accept difference") : t("Approve")}
                    </Button>
                  )}
                </div>
              </>
            )}
          </SheetFooter>
        )}
      </SheetContent>
    </Sheet>
  );
}

const badgeVariant: Record<Tone, "success" | "warning" | "destructive" | "outline"> = {
  ok: "success", warning: "warning", danger: "destructive", muted: "outline",
};

const DAY_MS = 86_400_000;

/** The Due figure: "1 Dec · in 18 days", "overdue by 3 days", or the paid day. */
function dueSummary(inv: InvoiceView): { value: string; sub: string; tone?: Tone } {
  if (inv.display.status === "paid") return { value: dayMonth(inv.paidAt), sub: t("from Qonto"), tone: "ok" };
  if (!inv.dueDate) return { value: "—", sub: t("No due date read") };
  const today = new Date(); today.setHours(12, 0, 0, 0);
  const days = Math.round((new Date(`${inv.dueDate}T12:00:00`).getTime() - today.getTime()) / DAY_MS);
  if (inv.display.status === "rejected") return { value: dayMonth(inv.dueDate), sub: t("Rejected") };
  if (days < 0) return { value: dayMonth(inv.dueDate), sub: tn(-days, "Overdue by {count} day", "Overdue by {count} days"), tone: "danger" };
  return { value: dayMonth(inv.dueDate), sub: days === 0 ? t("Today") : tn(days, "In {count} day", "In {count} days") };
}

/** The CRA figure and the section's headline, from the same check as the table. */
function craSummary(row: MonthRow | null): { value: string; sub: string; headline: string } {
  const text = craCheck(row).text.replace(/^[✓⚠]\s*/, "");
  if (!row) return { value: "—", sub: text, headline: text };
  if (row.missingRate) return { value: t("No TJM"), sub: t("Add a TJM to check"), headline: t("No TJM on file") };
  const r = row.check.reason;
  if (r === "unreadable") return { value: t("Unreadable"), sub: t("Check the amounts"), headline: t("Amount unreadable") };
  if (r === "no_cra" || !row.expected) return { value: t("No CRA"), sub: t("Days can't be checked"), headline: t("No CRA filed for this month") };
  if (row.check.ok) return { value: t("Match||cra"), sub: text, headline: t("Invoice matches the CRA") };
  return { value: t("Differs"), sub: text, headline: t("Off by {amount}", { amount: euro(row.check.diffCents) }) };
}

function monthLabel(iso: string | null, month: "short" | "long" = "short"): string {
  if (!iso) return t("No period");
  const d = new Date(`${iso.slice(0, 7)}-15T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? t("No period") : formatDate(d, { month, year: "numeric", timeZone: "UTC" });
}

const compact = (s: string) => s.replace(/\s+/g, "").toUpperCase();
const formatIban = (iban: string) => compact(iban).replace(/(.{4})/g, "$1 ").trim();
const maskIban = (iban: string) => { const c = compact(iban); return c.length > 8 ? `${c.slice(0, 4)} •••• ${c.slice(-4)}` : c; };
const formatSiret = (siret: string) => { const c = siret.replace(/\s+/g, ""); return /^\d{14}$/.test(c) ? `${c.slice(0, 3)} ${c.slice(3, 6)} ${c.slice(6, 9)} ${c.slice(9)}` : siret; };

function eventDot(kind: string): string {
  if (kind === "rejected") return "bg-destructive";
  if (kind.startsWith("paid_") || kind === "review_auto_ok" || kind === "difference_accepted") return "bg-success";
  if (kind === "fields_updated" || kind === "match_suggested") return "bg-warning";
  return "bg-muted-foreground";
}

/** Received → Checked → Approved → Paid, or a single rejected line. */
function Progress({ invoice }: { invoice: InvoiceView }) {
  if (invoice.review === "rejected") return null;
  const paid = invoice.display.status === "paid";
  const steps = [
    { label: t("Received"), done: true },
    { label: invoice.review === "to_check" ? t("Check — needs you") : t("Checked"), done: invoice.review !== "to_check", current: invoice.review === "to_check" },
    { label: t("Approved"), done: invoice.review === "ok" },
    { label: t("Paid from Qonto"), done: paid, current: invoice.review === "ok" && !paid },
  ];
  return (
    <ol aria-label={t("Invoice progress")} className="m-0 grid list-none grid-cols-4 gap-1.5 p-0">
      {steps.map((s) => (
        <li key={s.label} aria-current={s.current ? "step" : undefined} className="flex flex-col gap-2">
          <span className={cn("h-1 rounded-full", s.done ? "bg-chart-4" : s.current && invoice.review === "to_check" ? "bg-warning" : "bg-border")} />
          <span className={cn("text-xs", s.done ? "text-foreground" : s.current && invoice.review === "to_check" ? "font-medium text-warning" : "text-muted-foreground")}>{s.label}</span>
        </li>
      ))}
    </ol>
  );
}

function Figure({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: Tone }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 px-4 py-2.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("num m-0 truncate text-lg font-medium", tone && tone !== "muted" && toneClass[tone])}>{value}</dd>
      <dd className="m-0 truncate text-xs text-muted-foreground">{sub}</dd>
    </div>
  );
}

function Term({ label, value, tone }: { label: string; value: string; tone?: Tone }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className={cn("num text-base", tone && toneClass[tone])}>{value}</span>
    </div>
  );
}

function Row({ label, children, mono, last, inline }: { label: string; children: ReactNode; mono?: boolean; last?: boolean; inline?: boolean }) {
  return (
    <div className={cn("flex gap-1 py-2.5", inline ? "items-center justify-between gap-4" : "flex-col", !last && "border-b border-border/70")}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("m-0 text-sm", mono && "num", inline && "text-right")}>{children}</dd>
    </div>
  );
}

function Empty({ text }: { text?: string }) {
  return <span className="text-muted-foreground">{text ?? t("Not set")}</span>;
}

function EditButton({ label, disabled, onClick }: { label: string; disabled?: boolean; onClick: () => void }) {
  return (
    <Button variant="outline" size="sm" aria-label={label} disabled={disabled} onClick={onClick}>
      <Pencil data-icon="inline-start" /> {t("Edit")}
    </Button>
  );
}

function Section({ title, description, icon, action, children }: { title: string; description?: ReactNode; icon?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">{icon && <span aria-hidden className="text-muted-foreground">{icon}</span>}{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
        {action && <CardAction>{action}</CardAction>}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">{children}</CardContent>
    </Card>
  );
}

function TextField({ id, label, value, onChange, disabled, type = "text", inputMode, placeholder }: {
  id: string; label: string; value: string; onChange: (v: string) => void; disabled?: boolean;
  type?: string; inputMode?: "decimal"; placeholder?: string;
}) {
  return (
    <Field className="gap-1.5">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input id={id} type={type} inputMode={inputMode} placeholder={placeholder} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}
