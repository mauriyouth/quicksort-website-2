// Matches Qonto credits to open client invoices. Pure: no I/O.
import type { Credit } from "./provider.ts";
import { nameMatches } from "../freelancer-invoices/match.ts";

export type MatchInvoice = {
  id: string; number: string | null; status: "finalized" | "paid";
  totalTtcCents: number; issueDate: string | null; dueDate: string | null; paidAt: string | null;
  names: string[]; // payer names: billed client, Qonto client, end client, intermediary
};
export type Why = "reference" | "name" | "amount";
export type Candidate = { invoiceId: string; why: Why };
// candidates[0] is the top suggestion, unless topClaimed: every candidate is already the top suggestion of another credit.
export type CreditMatch = { credit: Credit; candidates: Candidate[]; topClaimed: boolean };

const RANK: Record<Why, number> = { reference: 0, name: 1, amount: 2 };
const PASSES: Why[] = ["reference", "name", "amount"];
const DAY = 86_400_000;
const ISSUE_SLACK_DAYS = 7;
const PAID_BY_HAND_DAYS = 5;

const formatter = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" });

// "YYYY-MM-DD" in Europe/Paris.
export function parisDay(iso: string): string {
  return formatter.format(new Date(iso));
}

function dayOf(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : parisDay(value);
}

function dayIndex(day: string): number {
  return Math.round(Date.parse(`${day}T00:00:00Z`) / DAY);
}

const SEPARATOR = /[\s\-/_.]/g;
const normalize = (s: string | null | undefined) => (s ?? "").toUpperCase().replace(SEPARATOR, "");
const escape = (c: string) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// The invoice number, separators allowed anywhere inside it, not running into a neighbouring
// digit ("F20261" is not in "F202610") nor, for a number starting with a digit, a preceding one.
function referencePattern(number: string): RegExp {
  const body = [...number].map(escape).join("[\\s\\-/_.]*");
  const before = /^\d/.test(number) ? "(?<!\\d)" : "";
  return new RegExp(`${before}${body}(?!\\d)`);
}

function rankOf(credit: Credit, inv: MatchInvoice, texts: string[]): Why {
  const number = normalize(inv.number);
  if (number.length >= 4) {
    const pattern = referencePattern(number);
    if (texts.some((t) => pattern.test(t))) return "reference";
  }
  return nameMatches(credit.counterparty, inv.names) !== "none" ? "name" : "amount";
}

function byRank(a: { why: Why; due: string | null; id: string }, b: { why: Why; due: string | null; id: string }) {
  if (RANK[a.why] !== RANK[b.why]) return RANK[a.why] - RANK[b.why];
  if (a.due !== b.due) return a.due === null ? 1 : b.due === null ? -1 : a.due.localeCompare(b.due);
  return a.id.localeCompare(b.id);
}

// How far apart a credit's settlement and an invoice's paid_at are, in ms. A date-only paid_at
// (set from a Paris day) is compared day to day.
function paidGap(credit: Credit, paidAt: string): number {
  if (/^\d{4}-\d{2}-\d{2}$/.test(paidAt)) return Math.abs(dayIndex(paidAt) - dayIndex(parisDay(credit.settledAt))) * DAY;
  return Math.abs(Date.parse(paidAt) - Date.parse(credit.settledAt));
}

// Credits that already paid an invoice outside this tool (marked paid by hand in Qonto, or by
// Qonto itself, which sets paid_at to the transfer's settlement time). Each paid invoice explains
// at most one credit: same amount, paid within PAID_BY_HAND_DAYS, closest payment time first.
function paidElsewhere(credits: Credit[], paid: MatchInvoice[]): Set<string> {
  const pairs: { credit: string; invoice: string; gap: number }[] = [];
  for (const credit of credits) {
    const day = dayIndex(parisDay(credit.settledAt));
    for (const inv of paid) {
      if (inv.totalTtcCents !== credit.amountCents) continue;
      if (Math.abs(dayIndex(dayOf(inv.paidAt as string)) - day) > PAID_BY_HAND_DAYS) continue;
      pairs.push({ credit: credit.id, invoice: inv.id, gap: paidGap(credit, inv.paidAt as string) });
    }
  }
  pairs.sort((a, b) => a.gap - b.gap || a.credit.localeCompare(b.credit) || a.invoice.localeCompare(b.invoice));
  const credited = new Set<string>();
  const used = new Set<string>();
  for (const p of pairs) {
    if (credited.has(p.credit) || used.has(p.invoice)) continue;
    credited.add(p.credit);
    used.add(p.invoice);
  }
  return credited;
}

/**
 * linkedInvoiceIds: invoices already paid through this tool (a marked_paid event). Their payment
 * is known, so they never explain another credit.
 */
export function matchCredits(
  credits: Credit[],
  invoices: MatchInvoice[],
  usedCreditIds: Set<string>,
  linkedInvoiceIds: Set<string> = new Set(),
): { matched: CreditMatch[]; unmatched: Credit[] } {
  const open = invoices.filter((i) => i.status === "finalized");
  const paid = invoices.filter((i) => i.status === "paid" && i.paidAt && !linkedInvoiceIds.has(i.id));

  const unused = credits.filter((c) => !usedCreditIds.has(c.id));
  const alreadyPaid = paidElsewhere(unused, paid);
  const oldestFirst = unused
    .filter((c) => !alreadyPaid.has(c.id))
    .sort((a, b) => Date.parse(a.settledAt) - Date.parse(b.settledAt) || a.id.localeCompare(b.id));

  type Ranked = { id: string; due: string | null; why: Why };
  const withCandidates: { credit: Credit; ranked: Ranked[] }[] = [];
  const unmatched: Credit[] = [];

  for (const credit of oldestFirst) {
    const day = dayIndex(parisDay(credit.settledAt));
    const texts = [credit.label, credit.reference, credit.note].map((t) => (t ?? "").toUpperCase()).filter(Boolean);

    const ranked = open
      .filter((i) => i.totalTtcCents === credit.amountCents
        && (i.issueDate === null || dayIndex(i.issueDate) <= day + ISSUE_SLACK_DAYS))
      .map((i) => ({ id: i.id, due: i.dueDate, why: rankOf(credit, i, texts) }))
      .sort(byRank);

    if (ranked.length === 0) {
      unmatched.push(credit);
      continue;
    }
    withCandidates.push({ credit, ranked });
  }

  // Each credit claims at most one invoice as its top suggestion. Strongest evidence first:
  // every reference match is claimed before any name match, then amount; oldest credit first within a pass.
  const claimed = new Set<string>();
  const top = new Map<string, string>(); // credit id -> invoice id
  for (const why of PASSES) {
    for (const { credit, ranked } of withCandidates) {
      if (top.has(credit.id)) continue;
      const pick = ranked.find((c) => c.why === why && !claimed.has(c.id));
      if (!pick) continue;
      claimed.add(pick.id);
      top.set(credit.id, pick.id);
    }
  }

  const matched: CreditMatch[] = withCandidates.map(({ credit, ranked }) => {
    const own = top.get(credit.id);
    const ordered = [
      ...ranked.filter((c) => c.id === own),
      ...ranked.filter((c) => c.id !== own && !claimed.has(c.id)),
      ...ranked.filter((c) => c.id !== own && claimed.has(c.id)),
    ];
    return { credit, candidates: ordered.map((c) => ({ invoiceId: c.id, why: c.why })), topClaimed: own === undefined };
  });

  return { matched: matched.reverse(), unmatched: unmatched.reverse() };
}
