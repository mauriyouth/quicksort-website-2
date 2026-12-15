import { cn } from "cn";
import { t } from "@quicksort/i18n";

/**
 * Small building blocks shared by the overview's right panels
 * (turnover month, sales vs churn).
 */

export const MONTHS = [
  t("January"),
  t("February"),
  t("March"),
  t("April"),
  t("May"),
  t("June"),
  t("July"),
  t("August"),
  t("September"),
  t("October"),
  t("November"),
  t("December"),
];

export const MONTHS_SHORT = [
  t("Jan"),
  t("Feb"),
  t("Mar"),
  t("Apr"),
  t("May||short month"),
  t("Jun"),
  t("Jul"),
  t("Aug"),
  t("Sep"),
  t("Oct"),
  t("Nov"),
  t("Dec"),
];

/** "AICHA BOUZID" / "Amadou Ngam" → "Aicha Bouzid". */
export function displayName(name: string): string {
  return name
    .toLocaleLowerCase("fr")
    .replace(
      /(^|[\s'-])(\p{L})/gu,
      (_, sep: string, c: string) => sep + c.toLocaleUpperCase("fr"),
    );
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (
    (parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")
  ).toUpperCase();
}

const hatch = (c: string) =>
  `repeating-linear-gradient(135deg, ${c} 0 2px, transparent 2px 4px)`;

/**
 * Twelve clickable mini bars, one per month: navigation and the year's shape
 * in one strip. Closed months are solid, open (projected) ones hatched; the
 * selected month is highlighted. Months without a value can be disabled.
 */
export function MonthStrip({
  values,
  actual,
  selected,
  onSelect,
  label,
  disableEmpty = false,
}: {
  values: number[];
  actual: boolean[];
  selected: number | null;
  onSelect: (m: number) => void;
  /** Accessible label for one month, e.g. "October: 206 k€". */
  label: (m: number) => string;
  disableEmpty?: boolean;
}) {
  const max = Math.max(1, ...values.map((v) => Math.abs(v)));
  return (
    <div role="group" aria-label={t("Months")} className="grid grid-cols-12 gap-1">
      {MONTHS.map((name, m) => {
        const v = Math.abs(values[m] ?? 0);
        const on = m === selected;
        const empty = v === 0;
        const color = on ? "var(--foreground)" : "var(--muted-foreground)";
        return (
          <button
            key={name}
            type="button"
            aria-label={label(m)}
            aria-pressed={on}
            disabled={disableEmpty && empty}
            onClick={() => onSelect(m)}
            className={cn(
              "flex flex-col items-center gap-1 rounded-md px-0.5 pt-1.5 pb-1 transition-colors focus-visible:outline-2 focus-visible:outline-ring",
              on
                ? "bg-accent"
                : "hover:bg-accent/50 disabled:hover:bg-transparent",
              disableEmpty && empty && "cursor-default",
            )}
          >
            <span
              className="flex h-8 w-full items-end justify-center"
              aria-hidden="true"
            >
              <span
                className={cn(
                  "w-3/5 max-w-3 rounded-t-[2px]",
                  !on && "opacity-70",
                )}
                style={{
                  height: empty ? 2 : Math.max(3, Math.round((v / max) * 32)),
                  ...(empty
                    ? { background: "var(--border)" }
                    : actual[m]
                      ? { background: color }
                      : {
                          background: hatch(color),
                          boxShadow: `inset 0 0 0 1px ${color}`,
                        }),
                }}
              />
            </span>
            <span
              className={cn(
                "text-[11px] leading-none",
                on ? "font-medium text-foreground" : "text-muted-foreground",
              )}
            >
              {name[0].toUpperCase()}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** A horizontal bar split into parts, with a legend row underneath. */
export function SplitBar({
  parts,
  format,
}: {
  parts: {
    key: string;
    label: string;
    value: number;
    color: string;
    hatched?: boolean;
  }[];
  format: (v: number) => string;
}) {
  const shown = parts.filter((p) => p.value > 0);
  const total = shown.reduce((a, p) => a + p.value, 0);
  if (!total) return null;
  const pct = (v: number) => Math.round((v / total) * 100);
  return (
    <div className="flex flex-col gap-2">
      <div
        className="flex h-2 gap-0.5 overflow-hidden rounded-full"
        aria-hidden="true"
      >
        {shown.map((p) => (
          <span
            key={p.key}
            className="h-full first:rounded-l-full last:rounded-r-full"
            style={{
              width: `${(p.value / total) * 100}%`,
              ...(p.hatched
                ? {
                    background: hatch(p.color),
                    boxShadow: `inset 0 0 0 1px ${p.color}`,
                  }
                : { background: p.color }),
            }}
          />
        ))}
      </div>
      <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-xs">
        {shown.map((p) => (
          <li key={p.key} className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-block size-2.5 rounded-[2px]"
              style={
                p.hatched
                  ? {
                      background: hatch(p.color),
                      boxShadow: `inset 0 0 0 1px ${p.color}`,
                    }
                  : { background: p.color }
              }
            />
            <span className="text-muted-foreground">{p.label}</span>
            <span className="tabular-nums text-foreground">
              {format(p.value)}
            </span>
            <span className="tabular-nums text-muted-foreground">
              {pct(p.value)} %
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** KPI cell for a panel header. `note` sits under the label in a tone of its own. */
export function PanelStat({
  value,
  label,
  note,
  tone,
}: {
  value: string;
  label: string;
  note?: string;
  tone?: "up" | "down" | "warning";
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-lg border border-border bg-card px-3.5 py-2.5">
      <dd className="m-0 truncate text-xl font-medium tracking-[-0.02em] tabular-nums text-foreground">
        {value}
      </dd>
      <dt className="truncate text-xs text-muted-foreground">{label}</dt>
      {note && (
        <span
          className={cn(
            "truncate text-xs tabular-nums",
            tone === "up"
              ? "text-success"
              : tone === "down" || tone === "warning"
                ? "text-warning"
                : "text-muted-foreground",
          )}
        >
          {note}
        </span>
      )}
    </div>
  );
}
