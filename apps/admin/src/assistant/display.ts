/**
 * Cards and tool errors are built on the server in English (the model reads
 * them too). This puts the known card texts in the page's language for
 * display; anything it does not recognise (names, notes, server copy) is
 * shown as it came.
 */
import { formatDate, formatNumber, lang, t, tn } from "@quicksort/i18n";
import type { Proposal } from "./proposal.ts";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const VERB_LABELS: Record<Proposal["verb"], string> = {
  "Add leave": t("Add leave"),
  Assign: t("Assign"),
  Update: t("Update||assignment"),
  End: t("End||assignment"),
};

const FIELD_LABELS: Record<string, string> = {
  Employee: t("Employee"),
  Type: t("Type"),
  Days: t("Days"),
  Month: t("Month"),
  Person: t("Person"),
  Project: t("Project||staffing card"),
  "Pricing line": t("Pricing line"),
  Role: t("Role||staffing card"),
  Allocation: t("Allocation"),
  "Start date": t("Start date"),
  "End date": t("End date"),
  Rationale: t("Rationale"),
};
export const fieldLabel = (label: string) => FIELD_LABELS[label] ?? label;

const EXACT: Record<string, string> = {
  "Counts in CRA and margins": t("Counts in CRA and margins"),
  "Counts in capacity and margins": t("Counts in capacity and margins"),
  "Frees capacity after this date": t("Frees capacity after this date"),
  "Pick the pricing line this person is billed on.": t("Pick the pricing line this person is billed on."),
  "This profile line already has someone assigned.": t("This profile line already has someone assigned."),
  "Open-ended": t("Open-ended"),
  "Freelancers only take Absence (unpaid).": t("Freelancers only take Absence (unpaid)."),
  "This contract has no CP or RTT balance; only unpaid leave is available.": t("This contract has no CP or RTT balance; only unpaid leave is available."),
  "The start date is after the end date.": t("The start date is after the end date."),
  "No working days in that range.": t("No working days in that range."),
  "Allocation must be a whole number between 1 and 100.": t("Allocation must be a whole number between 1 and 100."),
  "The end date is before the start date.": t("The end date is before the start date."),
  "Assignment dates must be within the project window.": t("Assignment dates must be within the project window."),
  "Assignment dates must fit employment dates.": t("Assignment dates must fit employment dates."),
};

const MONTH_RE = `(${MONTHS.join("|")}) (\\d{4})`;
const DAY_RE = new RegExp(`\\b(\\d{1,2}) (${SHORT.join("|")})\\b( \\d{4})?`, "g");
const month = (name: string, year: string) => formatDate(new Date(Number(year), MONTHS.indexOf(name), 1), { month: "long", year: "numeric" });
/** "3 Dec" / "3 Dec 2026" in the page's language. */
const days = (text: string) =>
  text.replace(DAY_RE, (_all, d: string, m: string, y?: string) =>
    formatDate(new Date(y ? Number(y) : 2000, SHORT.indexOf(m), Number(d)), y ? { day: "numeric", month: "short", year: "numeric" } : { day: "numeric", month: "short" }),
  );
const num = (value: string) => formatNumber(Number(value));

const PATTERNS: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^Leave · (.+)$/, (m) => t("Leave · {name}", { name: m[1] })],
  [/^Assignment · (.+)$/, (m) => t("Assignment · {name}", { name: m[1] })],
  [/^Balance (CP|RTT) (-?[\d.]+) → (-?[\d.]+)$/, (m) => t("Balance {kind} {from} → {to}", { kind: m[1], from: num(m[2]), to: num(m[3]) })],
  [/^Balance goes negative \(−([\d.]+)\)$/, (m) => t("Balance goes negative (−{amount})", { amount: num(m[1]) })],
  [/^Replaces ([\d.]+) days? on (.+)$/, (m) =>
    tn(Number(m[1]), "Replaces {count} day on {project}", "Replaces {count} days on {project}", { project: m[2] === "a client project" ? t("a client project") : m[2] })],
  [/^Skips ([\d.]+) days? outside employment\.$/, (m) => tn(Number(m[1]), "Skips {count} day outside employment.", "Skips {count} days outside employment.")],
  [new RegExp(`^${MONTH_RE} is already invoiced\\.$`), (m) => t("{month} is already invoiced.", { month: month(m[1], m[2]) })],
  [new RegExp(`^The CRA for ${MONTH_RE} was not loaded\\.$`), (m) => t("The CRA for {month} was not loaded.", { month: month(m[1], m[2]) })],
  [/^Over capacity: (\d+)% on (.+)$/, (m) => t("Over capacity: {pct}% on {day}", { pct: m[1], day: days(m[2]) })],
  [/^Outside (.+)'s employment \((.+) onwards\)\.$/, (m) => t("Outside {name}'s employment (from {start}).", { name: m[1], start: days(m[2]) })],
  [/^Outside (.+)'s employment \((.+)\)\.$/, (m) => t("Outside {name}'s employment ({period}).", { name: m[1], period: days(m[2]) })],
  [new RegExp(`^${MONTH_RE}$`), (m) => month(m[1], m[2])],
  // The Days field: "3 Dec – 5 Dec · 3 days (AM)".
  [/^(.+) · ([\d.]+) days?(?: \((AM|PM)\))?$/, (m) =>
    [days(m[1]), tn(Number(m[2]), "{count} day", "{count} days") + (m[3] ? ` (${m[3] === "AM" ? t("morning") : t("afternoon")})` : "")].join(" · ")],
  [new RegExp(`^\\d{1,2} (${SHORT.join("|")})$`), (m) => days(m[0])],
];

/** A card or tool text from the server, in the page's language when it is one we know. */
export function localise(text: string): string {
  if (lang === "en") return text;
  if (EXACT[text]) return EXACT[text];
  for (const [re, render] of PATTERNS) {
    const m = text.match(re);
    if (m) return render(m);
  }
  return text;
}

/** Field values worth localising: the rest are names, notes and pricing lines. */
const LOCALISED_FIELDS = new Set(["Days", "Month", "Start date", "End date"]);
export const fieldValue = (label: string, value: string) => (LOCALISED_FIELDS.has(label) ? localise(value) : value);
