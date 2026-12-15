import { formatDate, formatMoney, formatNumber, t } from "@quicksort/i18n";
import type { InvoiceView, MonthRow } from "./api";

/** Euros from cents, en-GB like the rest of the copy: €8,450, or €8,450.50 when there are cents. */
export function euro(cents: number | null | undefined): string {
  if (cents == null || !Number.isFinite(cents)) return "—";
  const value = cents / 100;
  return formatMoney(value, { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 });
}

/** "2 Nov" */
export function dayMonth(iso: string | null | undefined): string {
  if (!iso) return "—";
  // A plain date is a calendar day; a timestamp reads as the day in Paris, like the server.
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  return Number.isNaN(d.getTime()) ? "—"
    : formatDate(d, { day: "numeric", month: "short", timeZone: iso.length === 10 ? "UTC" : "Europe/Paris" });
}

export function dayCount(n: number): string {
  return t("{days} d", { days: formatNumber(n, { minimumFractionDigits: Number.isInteger(n) ? 0 : 1, maximumFractionDigits: Number.isInteger(n) ? 0 : 1 }) });
}

/** Euros typed by an admin ("8450", "8 450,50") to cents; "" is null, anything else undefined (invalid). */
export function parseEuros(text: string): number | null | undefined {
  const s = text.replace(/[\s  €]/g, "").replace(",", ".");
  if (!s) return null;
  if (!/^-?\d{1,9}(\.\d{1,2})?$/.test(s)) return undefined;
  return Math.round(Number(s) * 100);
}

export function centsInput(cents: number | null): string {
  return cents == null ? "" : (cents / 100).toFixed(2);
}

export type Tone = "ok" | "warning" | "danger" | "muted";

/** The CRA check cell of mockup A: "✓ 12 d × €700" or "⚠ CRA says €8,450 (13 d × €650)". */
export function craCheck(row: MonthRow | null): { text: string; tone: Tone } {
  if (!row) return { text: t("No period set"), tone: "muted" };
  if (row.missingRate) return { text: t("No TJM on file"), tone: "warning" };
  const { check, expected } = row;
  if (check.reason === "unreadable") return { text: t("Amount unreadable"), tone: "warning" };
  if (check.reason === "no_cra" || !expected) return { text: t("No CRA filed"), tone: "muted" };
  const single = new Set(row.rates.map((r) => r.dailyRate)).size === 1 ? row.rates[0].dailyRate : null;
  const days = dayCount(expected.days);
  if (check.ok) return { text: single != null ? `✓ ${days} × ${euro(single * 100)}` : `✓ ${days} · ${euro(expected.cents)}`, tone: "ok" };
  return { text: t("⚠ CRA says {amount} ({detail})", { amount: euro(expected.cents), detail: single != null ? `${days} × ${euro(single * 100)}` : days }), tone: "warning" };
}

/** The Status cell: "Paid 8 Nov", "To pay · due 4 Dec" (danger when overdue), "To check", "Rejected". */
export function statusCell(inv: InvoiceView): { text: string; tone: Tone } {
  const d = inv.display;
  if (d.status === "paid") return { text: t("Paid {date}", { date: dayMonth(inv.paidAt) }), tone: "ok" };
  if (d.status === "rejected") return { text: t("Rejected"), tone: "muted" };
  if (d.status === "to_check") return { text: t("To check"), tone: "warning" };
  return { text: inv.dueDate ? t("To pay · due {date}", { date: dayMonth(inv.dueDate) }) : t("To pay"), tone: d.overdue ? "danger" : "muted" };
}

export const FLAG_LABELS: Record<string, string> = {
  unreadable: t("Couldn't read the amount or period"),
  not_invoice: t("May not be an invoice"),
  iban_changed: t("IBAN differs from the billing details"),
};

export const EVENT_LABELS: Record<string, string> = {
  received: t("Received"),
  duplicate_received: t("Duplicate received"),
  fields_updated: t("Details edited"),
  difference_accepted: t("Difference accepted"),
  rejected: t("Rejected"),
  match_suggested: t("Payment suggested"),
  match_dismissed: t("Suggestion dismissed"),
  paid_confirmed: t("Payment confirmed"),
  paid_linked: t("Payment linked"),
  paid_unlinked: t("Payment unlinked"),
  paid_auto: t("Paid (matched automatically)"),
  review_auto_ok: t("Approved (CRA matches)"),
  billing_prefilled: t("Billing details filled from the payment"),
  billing_cleared: t("Billing details from the payment cleared"),
};
