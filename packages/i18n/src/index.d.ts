/** Types for index.js: keep the two in step. */
import { type ReactNode } from "react";
export type Lang = "en" | "fr";
export declare const LANGS: readonly Lang[];
export declare const LANG_KEY = "qs-lang";
/** The page's language, decided once at load. */
export declare const lang: Lang;
/** BCP 47 locale for Intl formatting. English uses en-GB (day-first dates). */
export declare const locale: string;
/** Registers French strings. Call before the code that uses them runs. */
export declare function addTranslations(fr: Record<string, string>): void;
/** Stores the language and reloads the page in it. */
export declare function setLang(next: Lang): void;
type Vars = Record<string, string | number | null | undefined>;
/** Translates `text`, then fills its {placeholders} from `vars`. */
export declare function t(text: string, vars?: Vars): string;
/** Picks the singular or plural form by `count`, translates it, fills {count} and `vars`. */
export declare function tn(count: number, one: string, other: string, vars?: Vars): string;
/** Like t(), but placeholders may be React elements. */
export declare function tNode(text: string, vars: Record<string, ReactNode>): ReactNode;
type DateInput = Date | string | number;
/** A date, e.g. "15 Dec 2026" / "15 déc. 2026". */
export declare function formatDate(value: DateInput, options?: Intl.DateTimeFormatOptions): string;
/** A date and time. */
export declare function formatDateTime(value: DateInput, options?: Intl.DateTimeFormatOptions): string;
/** A number with the language's separators. */
export declare function formatNumber(value: number, options?: Intl.NumberFormatOptions): string;
/** An amount in euros, e.g. "€1,250.00" / "1 250,00 €". */
export declare function formatMoney(value: number, options?: Intl.NumberFormatOptions): string;
export {};
