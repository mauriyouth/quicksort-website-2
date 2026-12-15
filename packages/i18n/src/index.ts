/**
 * French/English for Quicksort OS.
 *
 * The English text in the code is the key: `t("Sign out")` renders
 * "Sign out" in English and the French dictionary's "Se déconnecter" in
 * French. A string with no French entry falls back to English, so pages can
 * be translated one at a time. `tests/i18n.test.mjs` fails on any t() key
 * that has no French entry.
 *
 * The language is fixed for the life of the page: switching it stores the
 * choice and reloads. That keeps t() usable anywhere — module-level
 * constants, plain helpers, not just components — with no provider.
 *
 *   t("Saved {count} rows", { count })     placeholders in {braces}
 *   tn(n, "{count} day", "{count} days")    singular/plural, count is passed
 *   t("Open||status")                       "||context" separates homonyms;
 *                                           English shows the part before it
 *   tNode("Read {link}", { link: <a/> })    placeholders that are elements
 */
import { Fragment, createElement, type ReactNode } from "react";

export type Lang = "en" | "fr";
export const LANGS: readonly Lang[] = ["en", "fr"];
export const LANG_KEY = "qs-lang";

function detect(): Lang {
  // Only in a browser: Node (tests) has `navigator.language` too, and the
  // machine's locale must not change what tests see.
  if (typeof document === "undefined") return "en";
  try {
    const stored = localStorage.getItem(LANG_KEY);
    if (stored === "en" || stored === "fr") return stored;
  } catch { /* storage blocked */ }
  const preferred = typeof navigator !== "undefined" ? navigator.languages ?? [navigator.language] : [];
  for (const tag of preferred) {
    const base = tag?.toLowerCase().split("-")[0];
    if (base === "fr") return "fr";
    if (base === "en") return "en";
  }
  return "en";
}

/** The page's language, decided once at load. */
export const lang: Lang = detect();
/** BCP 47 locale for Intl formatting. English uses en-GB (day-first dates). */
export const locale = lang === "fr" ? "fr-FR" : "en-GB";

if (typeof document !== "undefined") document.documentElement.lang = lang;

const french: Record<string, string> = {};

/** Registers French strings. Call before the code that uses them runs. */
export function addTranslations(fr: Record<string, string>) {
  Object.assign(french, fr);
}

/** Stores the language and reloads the page in it. */
export function setLang(next: Lang) {
  try { localStorage.setItem(LANG_KEY, next); } catch { /* not persisted */ }
  if (next !== lang) location.reload();
}

type Vars = Record<string, string | number | null | undefined>;

function lookup(text: string): string {
  if (lang === "fr") {
    const fr = french[text];
    if (fr !== undefined && fr !== "") return fr;
  }
  const bar = text.indexOf("||");
  return bar === -1 ? text : text.slice(0, bar);
}

function fill(text: string, vars?: Vars): string {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name] ?? "") : match,
  );
}

/** Translates `text`, then fills its {placeholders} from `vars`. */
export function t(text: string, vars?: Vars): string {
  return fill(lookup(text), vars);
}

/** Picks the singular or plural form by `count`, translates it, fills {count} and `vars`. */
export function tn(count: number, one: string, other: string, vars?: Vars): string {
  // French treats 0 and 1 as singular; English only 1.
  const singular = lang === "fr" ? Math.abs(count) < 2 : Math.abs(count) === 1;
  return t(singular ? one : other, { count: formatNumber(count), ...vars });
}

/** Like t(), but placeholders may be React elements. */
export function tNode(text: string, vars: Record<string, ReactNode>): ReactNode {
  const parts = lookup(text).split(/\{(\w+)\}/g);
  return createElement(
    Fragment,
    null,
    ...parts.map((part, i) => (i % 2 === 1 ? createElement(Fragment, { key: i }, part in vars ? vars[part] : `{${part}}`) : part)),
  );
}

// ---- Formatting in the page's language -----------------------------------

type DateInput = Date | string | number;
const toDate = (value: DateInput) => (value instanceof Date ? value : new Date(value));

/** A date, e.g. "15 Dec 2026" / "15 déc. 2026". */
export function formatDate(value: DateInput, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) {
  return toDate(value).toLocaleDateString(locale, options);
}

/** A date and time. */
export function formatDateTime(value: DateInput, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) {
  return toDate(value).toLocaleString(locale, options);
}

/** A number with the language's separators. */
export function formatNumber(value: number, options?: Intl.NumberFormatOptions) {
  return value.toLocaleString(locale, options);
}

/** An amount in euros, e.g. "€1,250.00" / "1 250,00 €". */
export function formatMoney(value: number, options?: Intl.NumberFormatOptions) {
  return value.toLocaleString(locale, { style: "currency", currency: "EUR", ...options });
}
