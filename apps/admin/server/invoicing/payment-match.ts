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
export type CreditMatch = { credit: Credit; candidates: Candidate[] }; // candidates[0] = top suggestion

const RANK: Record<Why, number> = { reference: 0, name: 1, amount: 2 };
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

const normalize = (s: string | null | undefined) => (s ?? "").toUpperCase().replace(/[\s\-/_.]/g, "");

function rankOf(credit: Credit, inv: MatchInvoice, texts: string[]): Why {
  const number = normalize(inv.number);
  if (number.length >= 4 && texts.some((t) => t.includes(number))) return "reference";
  return nameMatches(credit.counterparty, inv.names) !== "none" ? "name" : "amount";
}

function byRank(a: { why: Why; due: string | null; id: string }, b: { why: Why; due: string | null; id: string }) {
  if (RANK[a.why] !== RANK[b.why]) return RANK[a.why] - RANK[b.why];
  if (a.due !== b.due) return a.due === null ? 1 : b.due === null ? -1 : a.due.localeCompare(b.due);
  return a.id.localeCompare(b.id);
}

export function matchCredits(
  credits: Credit[],
  invoices: MatchInvoice[],
  usedCreditIds: Set<string>,
): { matched: CreditMatch[]; unmatched: Credit[] } {
  const open = invoices.filter((i) => i.status === "finalized");
  const paid = invoices.filter((i) => i.status === "paid" && i.paidAt);

  const oldestFirst = credits
    .filter((c) => !usedCreditIds.has(c.id))
    .sort((a, b) => Date.parse(a.settledAt) - Date.parse(b.settledAt) || a.id.localeCompare(b.id));

  const claimed = new Set<string>();
  const matched: CreditMatch[] = [];
  const unmatched: Credit[] = [];

  for (const credit of oldestFirst) {
    const day = dayIndex(parisDay(credit.settledAt));
    const texts = [credit.label, credit.reference, credit.note].map(normalize).filter(Boolean);

    const ranked = open
      .filter((i) => i.totalTtcCents === credit.amountCents
        && (i.issueDate === null || dayIndex(i.issueDate) <= day + ISSUE_SLACK_DAYS))
      .map((i) => ({ id: i.id, due: i.dueDate, why: rankOf(credit, i, texts) }))
      .sort(byRank);

    if (ranked.length === 0) {
      const byHand = paid.filter((i) => i.totalTtcCents === credit.amountCents
        && Math.abs(dayIndex(dayOf(i.paidAt as string)) - day) <= PAID_BY_HAND_DAYS);
      if (byHand.length !== 1) unmatched.push(credit);
      continue;
    }

    const ordered = [...ranked.filter((c) => !claimed.has(c.id)), ...ranked.filter((c) => claimed.has(c.id))];
    claimed.add(ordered[0].id);
    matched.push({ credit, candidates: ordered.map((c) => ({ invoiceId: c.id, why: c.why })) });
  }

  return { matched: matched.reverse(), unmatched: unmatched.reverse() };
}
