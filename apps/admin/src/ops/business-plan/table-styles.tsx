/** Shared styling of the business plan's monthly grids (Plan and P&L tabs). */
import type { ReactNode } from "react";
import { cn } from "cn";
import { TableRow } from "@quicksort-sas/ui";

/* ── P&L table styling ──────────────────────────────────────────────── */

export type RowKind = "line" | "sub" | "total" | "key" | "pct";
/** Closed ("Réel") months: a light overlay that works on every row tint. */
export const ACTUAL = "bg-foreground/[0.035]";
export const CELL = "h-auto px-2 py-2 first:pl-2 last:pr-2";
export const TOT = "h-auto border-l border-border px-3 py-2 font-medium first:pl-3 last:pr-3";
/** Sticky first column; its background must be opaque (see LAB_BG). */
export const LAB = "sticky left-0 z-10 border-r border-border px-3 py-2 text-left text-[13px] whitespace-nowrap";
export const TINT = "bg-[color-mix(in_srgb,var(--muted)_55%,var(--card))]";
export const ROW: Record<RowKind, string> = {
  line: "bg-card hover:bg-card",
  sub: "bg-card italic text-muted-foreground hover:bg-card",
  total: cn(TINT, "font-medium hover:bg-[color-mix(in_srgb,var(--muted)_55%,var(--card))]"),
  key: "bg-muted font-semibold hover:bg-muted [&_td]:text-[14px]",
  pct: "bg-card text-muted-foreground hover:bg-card [&_td]:text-xs",
};
export const LAB_BG: Record<RowKind, string> = { line: "bg-card font-normal", sub: "bg-card font-normal", total: cn(TINT, "font-medium"), key: "bg-muted text-sm font-semibold", pct: "bg-card text-xs font-normal" };
export const DRILL =
  "block w-full cursor-pointer py-2 text-[13px] text-inherit transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";

export function SectionRow({ label }: { label: string }) {
  return (
    <TableRow className="bg-secondary hover:bg-secondary">
      <th scope="rowgroup" className={cn(LAB, "label-mono bg-secondary py-2.5 text-foreground")}>{label}</th>
      <td colSpan={13} />
    </TableRow>
  );
}

export function SectionTitle({ id, title, children }: { id: string; title: string; children?: ReactNode }) {
  return (
    <div className="flex max-w-[72ch] flex-col gap-1.5">
      <h2 id={id} className="m-0 text-2xl font-medium tracking-tight">{title}</h2>
      {children && <p className="m-0 text-sm text-muted-foreground">{children}</p>}
    </div>
  );
}
