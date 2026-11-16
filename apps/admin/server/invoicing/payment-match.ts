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
      const byHand = paid.filter((i) => i.totalTtcCents === credit.amountCents
        && Math.abs(dayIndex(dayOf(i.paidAt as string)) - day) <= PAID_BY_HAND_DAYS);
      if (byHand.length !== 1) unmatched.push(credit);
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
