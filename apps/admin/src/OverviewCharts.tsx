import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { cn } from "cn";
import { formatNumber, t } from "@quicksort/i18n";
import type { Workspace } from "./hr/domain";
import { kEur } from "./ops/business-plan/model";
import type { Turnover } from "./ops/business-plan/turnover";

/**
 * Overview charts, each with two views behind a toggle:
 * - turnover: cumulative for the year (invoiced, then the business plan's
 *   projection to year-end) or per month;
 * - team: net change since January per contract type, or arrivals and
 *   departures per month.
 * SVG on the chart / status tokens, so all follow the light and dark themes.
 */

const MONTHS = [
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
const MONTH_NAMES = [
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

/** "janvier" → "Janvier": French month names are lowercase mid-sentence. */
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** 1, 2, 2.5 or 5 × 10ⁿ: the smallest round step that splits `max` into at most `ticks` intervals. */
function niceStep(max: number, ticks = 3): number {
  const raw = max / ticks;
  const pow = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 2.5, 5, 10].find((f) => f * pow >= raw) ?? 10) * pow;
}

function Legend({
  items,
  aside,
}: {
  items: { key: string; swatch: React.CSSProperties; label: string }[];
  aside?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {items.map((i) => (
          <span key={i.key} className="inline-flex items-center gap-1.5">
            <i
              className="inline-block size-3 rounded-[3px]"
              style={i.swatch}
              aria-hidden="true"
            />
            {i.label}
          </span>
        ))}
      </div>
      {aside && <div className="text-xs text-muted-foreground">{aside}</div>}
    </div>
  );
}

/**
 * Width of an element, kept current as it resizes. A callback ref, so it
 * starts observing whenever the element mounts — also when it first renders
 * after a loading state, which a mount-only effect would miss.
 */
function useWidth<T extends HTMLElement>(): [(el: T | null) => void, number] {
  const [width, setWidth] = useState(0);
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: T | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!el) return;
    setWidth(Math.round(el.getBoundingClientRect().width));
    observer.current = new ResizeObserver(([entry]) =>
      setWidth(Math.round(entry.contentRect.width)),
    );
    observer.current.observe(el);
  }, []);
  useEffect(() => () => observer.current?.disconnect(), []);
  return [ref, width];
}

/** "2 204 k€" → "2,20 M€"; axis ticks drop trailing zeros ("0,5 M€", "1 M€"). */
const mEur = (v: number) =>
  v === 0
    ? "0"
    : `${formatNumber(v / 1e6, { maximumFractionDigits: 2 })} M€`;

const CUM_H = 200;
const M = { top: 22, right: 64, bottom: 24, left: 52 };

/**
 * Cumulative turnover for the year: invoiced months as a solid line, the
 * business plan's projection for open months dashed up to the year-end figure.
 */
function TurnoverCumulative({
  turnover,
  error,
}: {
  turnover: Turnover | null;
  error: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [ref, width] = useWidth<HTMLDivElement>();
  if (!turnover)
    return <p className="muted small-text">{error || t("Loading…")}</p>;
  const { monthly, actual, year } = turnover;

  const cum: number[] = [];
  monthly.reduce((sum, v, m) => (cum[m] = sum + v), 0);
  const yearEnd = cum[11] ?? 0;
  const lastActual = actual.lastIndexOf(true);
  const toDate = lastActual >= 0 ? cum[lastActual] : 0;
  const reached = yearEnd > 0 ? Math.round((toDate / yearEnd) * 100) : 0;

  const step = niceStep(Math.max(1, yearEnd), 5);
  const top = Math.max(step, Math.ceil(yearEnd / step) * step);
  const ticks = Array.from(
    { length: Math.round(top / step) + 1 },
    (_, k) => k * step,
  );

  const pw = Math.max(0, width - M.left - M.right);
  const ph = CUM_H - M.top - M.bottom;
  const x = (m: number) => M.left + (pw * (m + 0.5)) / 12;
  const y = (v: number) => M.top + ph - (Math.max(0, v) / top) * ph;
  const path = (ms: number[]) =>
    ms
      .map(
        (m, k) => `${k ? "L" : "M"}${x(m).toFixed(1)},${y(cum[m]).toFixed(1)}`,
      )
      .join(" ");
  const solid = Array.from({ length: lastActual + 1 }, (_, m) => m);
  const dashed = Array.from(
    { length: 12 - Math.max(0, lastActual) },
    (_, k) => Math.max(0, lastActual) + k,
  );
  const area =
    solid.length > 1
      ? `${path(solid)} L${x(lastActual)},${M.top + ph} L${x(0)},${M.top + ph} Z`
      : "";
  const splitX =
    lastActual >= 0 && lastActual < 11
      ? M.left + (pw * (lastActual + 1)) / 12
      : null;

  const tipLeft = hover === null ? 0 : x(hover);
  return (
    <div className="flex flex-col gap-4">
      <Legend
        items={[
          {
            key: "real",
            swatch: { background: "var(--chart-1)" },
            label: t("Invoiced"),
          },
          ...(lastActual < 11
            ? [
                {
                  key: "proj",
                  swatch: {
                    height: 0,
                    borderTop: "2px dashed var(--chart-1)",
                    borderRadius: 0,
                  },
                  label: t("Projected"),
                },
              ]
            : []),
          {
            key: "end",
            swatch: { background: "var(--pivot)", borderRadius: "50%" },
            label: t("Year-end"),
          },
        ]}
        aside={
          lastActual >= 0 && lastActual < 11 ? (
            <span className="num">{t("{percent} % reached", { percent: reached })}</span>
          ) : undefined
        }
      />
      <div
        ref={ref}
        className="relative"
        style={{ height: CUM_H }}
        onMouseLeave={() => setHover(null)}
      >
        {width > 0 && (
          <svg
            width={width}
            height={CUM_H}
            role="img"
            aria-label={t("Cumulative turnover {year}: {invoiced} invoiced, {projected} projected by year-end", { year, invoiced: kEur(toDate), projected: mEur(yearEnd) })}
            className="block overflow-visible"
          >
            {ticks.map((tick) => (
              <g key={tick}>
                <line
                  x1={M.left}
                  x2={width - M.right}
                  y1={y(tick)}
                  y2={y(tick)}
                  stroke="var(--chart-3)"
                  strokeDasharray={tick ? "3 4" : undefined}
                />
                <text
                  x={M.left - 8}
                  y={y(tick) + 3}
                  textAnchor="end"
                  className="num fill-muted-foreground text-[10px]"
                >
                  {mEur(tick)}
                </text>
              </g>
            ))}
            {splitX !== null && (
              <g>
                <line
                  x1={splitX}
                  x2={splitX}
                  y1={M.top - 14}
                  y2={M.top + ph}
                  stroke="var(--chart-2)"
                  strokeDasharray="3 3"
                />
                <text
                  x={splitX + 6}
                  y={M.top - 6}
                  className="label-mono fill-muted-foreground text-[9px]"
                >
                  {t("FORECAST")}
                </text>
              </g>
            )}
            {area && <path d={area} fill="var(--chart-1)" fillOpacity={0.07} />}
            {solid.length > 1 && (
              <path
                d={path(solid)}
                fill="none"
                stroke="var(--chart-1)"
                strokeWidth={2}
                strokeLinejoin="round"
              />
            )}
            {dashed.length > 1 && (
              <path
                d={path(dashed)}
                fill="none"
                stroke="var(--chart-1)"
                strokeWidth={2}
                strokeDasharray="5 4"
                strokeLinejoin="round"
              />
            )}
            {hover !== null && (
              <line
                x1={x(hover)}
                x2={x(hover)}
                y1={M.top}
                y2={M.top + ph}
                stroke="var(--chart-2)"
                aria-hidden="true"
              />
            )}
            {lastActual >= 0 && lastActual < 11 && (
              <g>
                <circle
                  cx={x(lastActual)}
                  cy={y(toDate)}
                  r={5}
                  fill="var(--chart-1)"
                  stroke="var(--card)"
                  strokeWidth={2}
                />
                <text
                  x={x(lastActual) - 10}
                  y={y(toDate) - 12}
                  textAnchor="end"
                  className="num fill-foreground text-[12px] font-medium"
                >
                  {t("{amount} invoiced", { amount: kEur(toDate) })}
                </text>
              </g>
            )}
            <circle
              cx={x(11)}
              cy={y(yearEnd)}
              r={6}
              fill="var(--pivot)"
              stroke="var(--chart-1)"
              strokeWidth={1.5}
            />
            <text
              x={x(11) + 12}
              y={y(yearEnd) + 4}
              textAnchor="start"
              className="num fill-foreground text-[12px] font-semibold"
            >
              {kEur(yearEnd)}
            </text>
            {hover !== null && hover !== lastActual && hover !== 11 && (
              <circle
                cx={x(hover)}
                cy={y(cum[hover])}
                r={4}
                fill="var(--chart-1)"
                stroke="var(--card)"
                strokeWidth={2}
              />
            )}
            {MONTHS.map((n, m) => (
              <text
                key={n}
                x={x(m)}
                y={CUM_H - 6}
                textAnchor="middle"
                className={cn(
                  "text-[11px]",
                  m === lastActual
                    ? "fill-foreground font-medium"
                    : "fill-muted-foreground",
                )}
              >
                {n[0].toUpperCase()}
              </text>
            ))}
            {/* Hover / focus targets: one full-height column per month, wider than the line. */}
            {MONTHS.map((n, m) => (
              <rect
                key={n}
                x={M.left + (pw * m) / 12}
                y={0}
                width={pw / 12}
                height={CUM_H}
                fill="transparent"
                tabIndex={0}
                aria-label={t("{month}: {cumulative} cumulative, {amount} in the month, {basis}", { month: MONTH_NAMES[m], cumulative: mEur(cum[m]), amount: kEur(monthly[m]), basis: actual[m] ? t("invoiced") : t("projected") })}
                className="outline-none focus-visible:stroke-ring"
                onMouseEnter={() => setHover(m)}
                onFocus={() => setHover(m)}
                onBlur={() => setHover(null)}
              />
            ))}
          </svg>
        )}
        {hover !== null && (
          <div
            role="tooltip"
            className={cn(
              "pointer-events-none absolute z-10 rounded-md border border-border bg-popover px-2.5 py-1.5 text-xs whitespace-nowrap text-popover-foreground shadow-md",
              hover < 3
                ? ""
                : hover > 8
                  ? "-translate-x-full"
                  : "-translate-x-1/2",
            )}
            style={{
              left:
                hover < 3 ? tipLeft - 12 : hover > 8 ? tipLeft + 12 : tipLeft,
              bottom: CUM_H - y(cum[hover]) + 12,
            }}
          >
            <div className="font-medium">
              {t("End of {month}", { month: MONTH_NAMES[hover] })} ·{" "}
              {actual[hover] ? t("invoiced") : t("projected")}
            </div>
            <div className="num">{t("{amount} cumulative", { amount: kEur(cum[hover]) })}</div>
            <div className="num text-muted-foreground">
              {t("+{amount} in {month}", { amount: kEur(monthly[hover]), month: MONTHS[hover] })}
              {yearEnd > 0
                ? ` · ${t("{percent} % of year", { percent: Math.round((cum[hover] / yearEnd) * 100) })}`
                : ""}
            </div>
          </div>
        )}
      </div>
      <SrTable
        caption={t("Cumulative turnover, {year}", { year })}
        head={[t("Month"), t("In the month"), t("Cumulative"), t("Basis")]}
        rows={monthly.map((v, m) => [
          MONTHS[m],
          kEur(v),
          mEur(cum[m]),
          actual[m] ? t("Invoiced") : t("Projected"),
        ])}
      />
    </div>
  );
}

export type Moves = {
  cdiIn: number[];
  freeIn: number[];
  cdiOut: number[];
  freeOut: number[];
};

/**
 * CDI and freelancer arrivals (employment start) and departures (end date,
 * else planned exit date) per month of `year`. Future months hold the ones
 * already planned.
 */
export function teamMoves(hr: Workspace | null, year: number): Moves {
  const z = () => Array<number>(12).fill(0);
  const out: Moves = { cdiIn: z(), freeIn: z(), cdiOut: z(), freeOut: z() };
  for (const e of hr?.employees ?? []) {
    const cdi = e.contract_type === "CDI";
    if (!cdi && e.contract_type !== "Freelance") continue;
    const monthOf = (d: string | null) =>
      d && d.startsWith(`${year}-`) ? Number(d.slice(5, 7)) - 1 : -1;
    const start = monthOf(e.start_date);
    if (start >= 0) (cdi ? out.cdiIn : out.freeIn)[start]++;
    const end = monthOf(e.end_date || e.planned_exit_date);
    if (end >= 0) (cdi ? out.cdiOut : out.freeOut)[end]++;
  }
  return out;
}

const signed = (n: number) =>
  n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0";

/**
 * Team summary for the chart legends: per contract, net change since
 * January 1 up to `now`, then the headcount at the end of that month
 * (started by then, not yet gone).
 */
function TeamSummary({
  hr,
  year,
  now,
}: {
  hr: Workspace;
  year: number;
  now: number;
}) {
  const mv = teamMoves(hr, year);
  const net = (ins: number[], outs: number[]) =>
    ins.slice(0, now + 1).reduce((a, v, m) => a + v - outs[m], 0);
  const monthEnd = `${year}-${String(now + 1).padStart(2, "0")}-31`;
  const headcount = (type: string) =>
    hr.employees.filter((e) => {
      const exit = e.end_date || e.planned_exit_date;
      return (
        e.contract_type === type &&
        !!e.start_date &&
        e.start_date <= monthEnd &&
        (!exit || exit > monthEnd)
      );
    }).length;
  const rows = [
    {
      key: "cdi",
      label: "CDI",
      net: net(mv.cdiIn, mv.cdiOut),
      count: headcount("CDI"),
    },
    {
      key: "free",
      label: t("Freelancers"),
      net: net(mv.freeIn, mv.freeOut),
      count: headcount("Freelance"),
    },
  ];
  rows.push({
    key: "all",
    label: t("net"),
    net: rows[0].net + rows[1].net,
    count: rows[0].count + rows[1].count,
  });
  return (
    <span className="num inline-flex flex-wrap gap-x-3">
      {rows.map((r) => (
        <span key={r.key} title={t("Net since January 1 / headcount now")}>
          {r.label}{" "}
          <b className="font-medium text-foreground">{signed(r.net)}</b> /{" "}
          {r.count}
        </span>
      ))}
    </span>
  );
}

/**
 * Net team change since January 1 (arrivals − departures), one step line for
 * CDI and one for freelancers: solid up to the current month, dashed over
 * the months whose moves are only planned. Departures are marked.
 */
function TeamGrowth({
  hr,
  year,
  currentMonth,
}: {
  hr: Workspace | null;
  year: number;
  currentMonth: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [ref, width] = useWidth<HTMLDivElement>();
  if (!hr) return <p className="muted small-text">{t("Loading…")}</p>;
  const mv = teamMoves(hr, year);
  const running = (ins: number[], outs: number[]) => {
    const out: number[] = [];
    ins.reduce((sum, v, m) => (out[m] = sum + v - outs[m]), 0);
    return out;
  };
  const now = Math.min(11, Math.max(0, currentMonth));
  const series = [
    {
      key: "cdi",
      label: "CDI",
      color: "var(--chart-1)",
      net: running(mv.cdiIn, mv.cdiOut),
      ins: mv.cdiIn,
      outs: mv.cdiOut,
    },
    {
      key: "free",
      label: t("Freelancers"),
      color: "var(--chart-2)",
      net: running(mv.freeIn, mv.freeOut),
      ins: mv.freeIn,
      outs: mv.freeOut,
    },
  ];

  const all = series.flatMap((s) => s.net);
  const lo = Math.min(0, ...all);
  const hi = Math.max(1, ...all);
  const step = niceStep(hi - lo, 3);
  const top = Math.ceil(hi / step) * step;
  const bottom = Math.floor(lo / step) * step;
  const ticks = Array.from(
    { length: Math.round((top - bottom) / step) + 1 },
    (_, k) => bottom + k * step,
  );

  const pw = Math.max(0, width - M.left - M.right);
  const ph = CUM_H - M.top - M.bottom;
  const xb = (m: number) => M.left + (pw * m) / 12; // band edge
  const xc = (m: number) => M.left + (pw * (m + 0.5)) / 12; // band centre
  const y = (v: number) =>
    M.top + ph - ((v - bottom) / (top - bottom || 1)) * ph;
  /** Step path over months [from, to]: a riser at each band's left edge, then flat across it. */
  const steps = (net: number[], from: number, to: number) => {
    let d = `M${xb(from).toFixed(1)},${y(from ? net[from - 1] : 0).toFixed(1)}`;
    for (let m = from; m <= to; m++)
      d += ` V${y(net[m]).toFixed(1)} H${xb(m + 1).toFixed(1)}`;
    return d;
  };
  // End labels: CDI above its line; freelancers below theirs when the two ends are close.
  const [cdiEnd, freeEnd] = series.map((s) => y(s.net[now]));
  const close = Math.abs(cdiEnd - freeEnd) < 22;
  const tipLeft = hover === null ? 0 : xc(hover);
  const tipY =
    hover === null ? 0 : Math.min(...series.map((s) => y(s.net[hover])));

  return (
    <div className="flex flex-col gap-4">
      <Legend
        items={[
          ...series.map((s) => ({
            key: s.key,
            swatch: { background: s.color },
            label: s.label,
          })),
          ...(now < 11
            ? [
                {
                  key: "plan",
                  swatch: {
                    height: 0,
                    borderTop: "2px dashed var(--chart-2)",
                    borderRadius: 0,
                  },
                  label: t("Planned"),
                },
              ]
            : []),
          {
            key: "out",
            swatch: { background: "var(--destructive)", borderRadius: "50%" },
            label: t("Departure"),
          },
        ]}
        aside={<TeamSummary hr={hr} year={year} now={now} />}
      />
      <div
        ref={ref}
        className="relative"
        style={{ height: CUM_H }}
        onMouseLeave={() => setHover(null)}
      >
        {width > 0 && (
          <svg
            width={width}
            height={CUM_H}
            role="img"
            aria-label={t("Net team change in {year} by {month}: CDI {cdi}, freelancers {freelancers}", { year, month: MONTH_NAMES[now], cdi: signed(series[0].net[now]), freelancers: signed(series[1].net[now]) })}
            className="block overflow-visible"
          >
            {ticks.map((tick) => (
              <g key={tick}>
                <line
                  x1={M.left}
                  x2={width - M.right}
                  y1={y(tick)}
                  y2={y(tick)}
                  stroke="var(--chart-3)"
                  strokeDasharray={tick ? "3 4" : undefined}
                />
                <text
                  x={M.left - 8}
                  y={y(tick) + 3}
                  textAnchor="end"
                  className="num fill-muted-foreground text-[10px]"
                >
                  {signed(tick)}
                </text>
              </g>
            ))}
            {now < 11 && (
              <g>
                <line
                  x1={xb(now + 1)}
                  x2={xb(now + 1)}
                  y1={M.top - 14}
                  y2={M.top + ph}
                  stroke="var(--chart-2)"
                  strokeDasharray="3 3"
                />
                <text
                  x={xb(now + 1) + 6}
                  y={M.top - 6}
                  className="label-mono fill-muted-foreground text-[9px]"
                >
                  {t("PLANNED")}
                </text>
              </g>
            )}
            {hover !== null && (
              <rect
                x={xb(hover)}
                y={M.top}
                width={pw / 12}
                height={ph}
                fill="var(--foreground)"
                fillOpacity={0.05}
                aria-hidden="true"
              />
            )}
            {/* Freelancers drawn first so the CDI line sits on top where they overlap. */}
            {[...series].reverse().map((s) => (
              <g key={s.key}>
                <path
                  d={steps(s.net, 0, now)}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={2}
                  strokeLinejoin="round"
                />
                {now < 11 && (
                  <path
                    d={steps(s.net, now + 1, 11)}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={2}
                    strokeDasharray="5 4"
                  />
                )}
                {s.outs.map((n, m) =>
                  n > 0 ? (
                    <g key={m} className={m > now ? "opacity-60" : undefined}>
                      <circle
                        cx={xc(m)}
                        cy={y(s.net[m])}
                        r={4}
                        fill="var(--destructive)"
                        stroke="var(--card)"
                        strokeWidth={2}
                      />
                      <text
                        x={xc(m)}
                        y={y(s.net[m]) + 16}
                        textAnchor="middle"
                        className="num fill-muted-foreground text-[10px]"
                      >
                        {signed(-n)}
                      </text>
                    </g>
                  ) : null,
                )}
                <circle
                  cx={xb(now + 1)}
                  cy={y(s.net[now])}
                  r={4.5}
                  fill={s.color}
                  stroke="var(--card)"
                  strokeWidth={2}
                />
              </g>
            ))}
            <text
              x={xb(now + 1) - 10}
              y={cdiEnd - 10}
              textAnchor="end"
              className="num fill-foreground text-[12px] font-medium"
            >
              CDI {signed(series[0].net[now])}
            </text>
            <text
              x={xb(now + 1) - 10}
              y={close ? freeEnd + 18 : freeEnd - 10}
              textAnchor="end"
              className="num fill-muted-foreground text-[12px] font-medium"
            >
              {t("Freelancers")} {signed(series[1].net[now])}
            </text>
            {MONTHS.map((n, m) => (
              <text
                key={n}
                x={xc(m)}
                y={CUM_H - 6}
                textAnchor="middle"
                className={cn(
                  "text-[11px]",
                  m === now
                    ? "fill-foreground font-medium"
                    : "fill-muted-foreground",
                )}
              >
                {n[0].toUpperCase()}
              </text>
            ))}
            {MONTHS.map((n, m) => (
              <rect
                key={n}
                x={xb(m)}
                y={0}
                width={pw / 12}
                height={CUM_H}
                fill="transparent"
                tabIndex={0}
                aria-label={t("{month}: CDI {cdiIn} in, {cdiOut} out; freelancers {freeIn} in, {freeOut} out", { month: MONTH_NAMES[m], cdiIn: mv.cdiIn[m], cdiOut: mv.cdiOut[m], freeIn: mv.freeIn[m], freeOut: mv.freeOut[m] })}
                className="outline-none"
                onMouseEnter={() => setHover(m)}
                onFocus={() => setHover(m)}
                onBlur={() => setHover(null)}
              />
            ))}
          </svg>
        )}
        {hover !== null && (
          <div
            role="tooltip"
            className={cn(
              "pointer-events-none absolute z-10 rounded-md border border-border bg-popover px-2.5 py-1.5 text-xs whitespace-nowrap text-popover-foreground shadow-md",
              hover < 3
                ? ""
                : hover > 8
                  ? "-translate-x-full"
                  : "-translate-x-1/2",
            )}
            style={{
              left:
                hover < 3 ? tipLeft - 12 : hover > 8 ? tipLeft + 12 : tipLeft,
              bottom: CUM_H - tipY + 14,
            }}
          >
            <div className="font-medium">
              {cap(MONTH_NAMES[hover])} {year}
              {hover > now ? ` · ${t("planned")}` : ""}
            </div>
            {series.map((s) => (
              <div key={s.key} className="num flex items-center gap-1.5">
                <i
                  className="inline-block size-2 rounded-full"
                  style={{ background: s.color }}
                  aria-hidden="true"
                />
                {s.label}: +{s.ins[hover]} / −{s.outs[hover]} ·{" "}
                {t("{net} since Jan 1", { net: signed(s.net[hover]) })}
              </div>
            ))}
          </div>
        )}
      </div>
      <SrTable
        caption={t("CDI and freelancer moves per month, {year}", { year })}
        head={[
          t("Month"),
          t("CDI in"),
          t("CDI out"),
          t("CDI net since January"),
          t("Freelancers in"),
          t("Freelancers out"),
          t("Freelancers net since January"),
        ]}
        rows={MONTHS.map((n, m) => [
          n,
          String(mv.cdiIn[m]),
          String(mv.cdiOut[m]),
          signed(series[0].net[m]),
          String(mv.freeIn[m]),
          String(mv.freeOut[m]),
          signed(series[1].net[m]),
        ])}
      />
    </div>
  );
}

/* ---------- Toggle and panels ---------- */

type ViewOption<V extends string> = { value: V; label: string; title: string };

/** View choice for one chart, remembered in this browser. */
function useView<V extends string>(
  key: string,
  options: ViewOption<V>[],
): [V, (v: V) => void] {
  const [view, setView] = useState<V>(() => {
    try {
      const saved = localStorage.getItem(key);
      if (options.some((o) => o.value === saved)) return saved as V;
    } catch {
      /* storage unavailable */
    }
    return options[0].value;
  });
  const set = (v: V) => {
    setView(v);
    try {
      localStorage.setItem(key, v);
    } catch {
      /* storage unavailable */
    }
  };
  return [view, set];
}

function ChartHeader<V extends string>({
  headingId,
  options,
  view,
  onView,
}: {
  headingId: string;
  options: ViewOption<V>[];
  view: V;
  onView: (v: V) => void;
}) {
  const current = options.find((o) => o.value === view) ?? options[0];
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <h2 id={headingId} className="m-0">
        {current.title}
      </h2>
      <div
        role="radiogroup"
        aria-label={t("Chart view")}
        className="flex gap-0.5 rounded-lg border border-border bg-muted p-0.5"
      >
        {options.map((o) => {
          const on = o.value === view;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onView(o.value)}
              className={cn(
                "h-7 rounded-md px-2.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                on
                  ? "bg-background font-medium text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const TURNOVER_VIEWS: ViewOption<"cumulative" | "monthly">[] = [
  {
    value: "cumulative",
    label: t("Cumulative"),
    title: t("Turnover to date vs year-end"),
  },
  { value: "monthly", label: t("Monthly"), title: t("Turnover per month") },
];
const TEAM_VIEWS: ViewOption<"growth" | "people">[] = [
  { value: "growth", label: t("Growth"), title: t("Team growth since January") },
  { value: "people", label: t("People"), title: t("Who joined and who left") },
];

/** Turnover panel body: heading with a Cumulative / Monthly toggle, then the chart. */
export function TurnoverChart({
  turnover,
  error,
  headingId,
  onOpenMonth,
}: {
  turnover: Turnover | null;
  error: string;
  headingId: string;
  /** Opens the month's detail (monthly view: click a bar). */
  onOpenMonth?: (month: number) => void;
}) {
  const [view, setView] = useView("qs.overview.turnover-view", TURNOVER_VIEWS);
  return (
    <>
      <ChartHeader
        headingId={headingId}
        options={TURNOVER_VIEWS}
        view={view}
        onView={setView}
      />
      {!turnover ? (
        <p className="muted small-text">{error || t("Loading…")}</p>
      ) : view === "cumulative" ? (
        <TurnoverCumulative turnover={turnover} error={error} />
      ) : (
        <TurnoverMonthly turnover={turnover} onOpenMonth={onOpenMonth} />
      )}
    </>
  );
}

/** Team panel body: heading with a Growth / People toggle, then the chart. */
export function MovesChart({
  hr,
  year,
  currentMonth,
  headingId,
}: {
  hr: Workspace | null;
  year: number;
  currentMonth: number;
  headingId: string;
}) {
  const [view, setView] = useView("qs.overview.team-view", TEAM_VIEWS);
  return (
    <>
      <ChartHeader
        headingId={headingId}
        options={TEAM_VIEWS}
        view={view}
        onView={setView}
      />
      {!hr ? (
        <p className="muted small-text">{t("Loading…")}</p>
      ) : view === "growth" ? (
        <TeamGrowth hr={hr} year={year} currentMonth={currentMonth} />
      ) : (
        <TeamPeopleDots hr={hr} year={year} currentMonth={currentMonth} />
      )}
    </>
  );
}

/* ---------- Shared bits for the bar views ---------- */

/** Rectangle with only the data end rounded (top for upward bars, bottom for downward). */
function barPath(
  x: number,
  yTop: number,
  w: number,
  h: number,
  round: "top" | "bottom" | "none",
  r = 4,
) {
  if (h <= 0) return "";
  const rr = Math.min(r, h, w / 2);
  const yB = yTop + h;
  if (round === "top")
    return `M${x},${yB} V${yTop + rr} Q${x},${yTop} ${x + rr},${yTop} H${x + w - rr} Q${x + w},${yTop} ${x + w},${yTop + rr} V${yB} Z`;
  if (round === "bottom")
    return `M${x},${yTop} V${yB - rr} Q${x},${yB} ${x + rr},${yB} H${x + w - rr} Q${x + w},${yB} ${x + w},${yB - rr} V${yTop} Z`;
  return `M${x},${yTop} H${x + w} V${yB} H${x} Z`;
}

function Hatch({ id, color }: { id: string; color: string }) {
  return (
    <pattern
      id={id}
      width={4}
      height={4}
      patternUnits="userSpaceOnUse"
      patternTransform="rotate(45)"
    >
      <rect width={2} height={4} fill={color} />
    </pattern>
  );
}

function ChartTip({
  x,
  bottom,
  month,
  children,
}: {
  x: number;
  bottom: number;
  month: number;
  children: ReactNode;
}) {
  return (
    <div
      role="tooltip"
      className={cn(
        "pointer-events-none absolute z-10 rounded-md border border-border bg-popover px-2.5 py-1.5 text-xs whitespace-nowrap text-popover-foreground shadow-md",
        month < 3 ? "" : month > 8 ? "-translate-x-full" : "-translate-x-1/2",
      )}
      style={{ left: month < 3 ? x - 12 : month > 8 ? x + 12 : x, bottom }}
    >
      {children}
    </div>
  );
}

const hatchSwatch = (c: string) => ({
  background: `repeating-linear-gradient(135deg, ${c} 0 2px, transparent 2px 4px)`,
  boxShadow: `inset 0 0 0 1px ${c}`,
});

/* ---------- Turnover per month (bars) ---------- */

const SEGMENTS = [
  { key: "cdi", label: "CDI", color: "var(--chart-1)" },
  { key: "free", label: t("Freelance"), color: "var(--chart-2)" },
  // Hollow: drawn as an outline so it never reads as a third shade of grey.
  { key: "none", label: t("No consultant"), color: "var(--chart-2)" },
] as const;

function TurnoverMonthly({
  turnover,
  onOpenMonth,
}: {
  turnover: Turnover;
  onOpenMonth?: (month: number) => void;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [ref, width] = useWidth<HTMLDivElement>();
  const hatchBase = useId().replace(/:/g, "");
  const { monthly, actual, year } = turnover;
  // Stacked from the axis up: salaried, freelance, then invoices with no consultant.
  const segs = SEGMENTS.map((s) => ({
    ...s,
    hatch: `${hatchBase}-${s.key}`,
    values: monthly.map((v, m) => {
      const free = turnover.monthlyFree?.[m] ?? 0, none = turnover.monthlyNone?.[m] ?? 0;
      return s.key === "free" ? free : s.key === "none" ? none : Math.max(0, v - free - none);
    }),
  })).filter((s) => s.key !== "none" || s.values.some((v) => v > 0));
  const mixed = actual.some(Boolean) && actual.some((a) => !a);
  const firstProjected = mixed ? actual.indexOf(false) : -1;
  const lastActual = actual.lastIndexOf(true);
  const invoiced = monthly.filter((_, m) => actual[m]);
  const avg = invoiced.length
    ? invoiced.reduce((a, b) => a + b, 0) / invoiced.length
    : 0;
  const max = Math.max(1, ...monthly);
  const step = niceStep(max, 3);
  const top = Math.max(step, Math.ceil(max / step) * step);
  const ticks = Array.from(
    { length: Math.round(top / step) + 1 },
    (_, k) => k * step,
  );
  const labelled = new Set(
    [lastActual, 11].filter((m) => m >= 0 && monthly[m] > 0),
  );

  const pw = Math.max(0, width - M.left - M.right);
  const ph = CUM_H - M.top - M.bottom;
  const band = pw / 12;
  const bw = Math.min(28, band * 0.6);
  const xb = (m: number) => M.left + band * m;
  const xc = (m: number) => xb(m) + band / 2;
  const y = (v: number) => M.top + ph - (Math.max(0, v) / top) * ph;

  return (
    <div className="flex flex-col gap-4">
      <Legend
        items={[
          ...segs.map((s) => ({
            key: s.key,
            swatch: s.key === "none" ? { boxShadow: `inset 0 0 0 1px ${s.color}` } : { background: s.color },
            label: s.label,
          })),
          ...(mixed
            ? [
                {
                  key: "proj",
                  swatch: hatchSwatch("var(--muted-foreground)"),
                  label: t("Projected"),
                },
              ]
            : []),
          ...(avg
            ? [
                {
                  key: "avg",
                  swatch: {
                    height: 0,
                    borderTop: "2px dashed var(--muted-foreground)",
                    borderRadius: 0,
                  },
                  label: t("Monthly average {amount}", { amount: kEur(avg) }),
                },
              ]
            : []),
        ]}
      />
      <div
        ref={ref}
        className="relative"
        style={{ height: CUM_H }}
        onMouseLeave={() => setHover(null)}
      >
        {width > 0 && (
          <svg
            width={width}
            height={CUM_H}
            role="img"
            aria-label={t("Turnover per month in {year}", { year })}
            className="block overflow-visible"
          >
            <defs>
              {segs.map((s) => (
                <Hatch key={s.key} id={s.hatch} color={s.color} />
              ))}
            </defs>
            {ticks.map((tick) => (
              <g key={tick}>
                <line
                  x1={M.left}
                  x2={width - M.right}
                  y1={y(tick)}
                  y2={y(tick)}
                  stroke="var(--chart-3)"
                  strokeDasharray={tick ? "3 4" : undefined}
                />
                <text
                  x={M.left - 8}
                  y={y(tick) + 3}
                  textAnchor="end"
                  className="num fill-muted-foreground text-[10px]"
                >
                  {tick ? kEur(tick) : "0"}
                </text>
              </g>
            ))}
            {firstProjected > 0 && (
              <g>
                <line
                  x1={xb(firstProjected)}
                  x2={xb(firstProjected)}
                  y1={M.top - 14}
                  y2={M.top + ph}
                  stroke="var(--chart-2)"
                  strokeDasharray="3 3"
                />
                <text
                  x={xb(firstProjected) + 6}
                  y={M.top - 6}
                  className="label-mono fill-muted-foreground text-[9px]"
                >
                  {t("FORECAST")}
                </text>
              </g>
            )}
            {hover !== null && (
              <rect
                x={xb(hover)}
                y={M.top}
                width={band}
                height={ph}
                fill="var(--foreground)"
                fillOpacity={0.05}
              />
            )}
            {avg > 0 && (
              <line
                x1={M.left}
                x2={width - M.right}
                y1={y(avg)}
                y2={y(avg)}
                stroke="var(--muted-foreground)"
                strokeWidth={2}
                strokeDasharray="5 4"
              />
            )}
            {monthly.map((v, m) => {
              const projected = mixed && !actual[m];
              const topSeg = segs.reduce((top, s, k) => (s.values[m] > 0 ? k : top), -1);
              let base = 0;
              return (
                <g key={m}>
                  {segs.map((s, k) => {
                    const sv = s.values[m];
                    const from = base;
                    base += sv;
                    if (sv <= 0) return null;
                    return (
                      <path
                        key={s.key}
                        d={barPath(xc(m) - bw / 2, y(from + sv), bw, y(from) - y(from + sv), k === topSeg ? "top" : "none")}
                        fill={s.key === "none" ? "var(--card)" : projected ? `url(#${s.hatch})` : s.color}
                        stroke={projected || s.key === "none" ? s.color : undefined}
                      />
                    );
                  })}
                  {labelled.has(m) && (
                    <text
                      x={xc(m)}
                      y={y(v) - 6}
                      textAnchor="middle"
                      className="num fill-foreground text-[10px] font-medium"
                    >
                      {Math.round(v / 1000)}k
                    </text>
                  )}
                </g>
              );
            })}
            {MONTHS.map((n, m) => (
              <text
                key={n}
                x={xc(m)}
                y={CUM_H - 6}
                textAnchor="middle"
                className={cn(
                  "text-[11px]",
                  m === lastActual
                    ? "fill-foreground font-medium"
                    : "fill-muted-foreground",
                )}
              >
                {n[0].toUpperCase()}
              </text>
            ))}
            {MONTHS.map((n, m) => (
              <rect
                key={n}
                x={xb(m)}
                y={0}
                width={band}
                height={CUM_H}
                fill="transparent"
                tabIndex={0}
                aria-label={`${t("{month}: {amount} {basis}", { month: MONTH_NAMES[m], amount: kEur(monthly[m]), basis: actual[m] ? t("invoiced") : t("projected") })}${onOpenMonth ? t(", show details") : ""}`}
                role={onOpenMonth ? "button" : undefined}
                className={cn("outline-none", onOpenMonth && "cursor-pointer")}
                onClick={onOpenMonth ? () => onOpenMonth(m) : undefined}
                onKeyDown={
                  onOpenMonth
                    ? (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onOpenMonth(m);
                        }
                      }
                    : undefined
                }
                onMouseEnter={() => setHover(m)}
                onFocus={() => setHover(m)}
                onBlur={() => setHover(null)}
              />
            ))}
          </svg>
        )}
        {hover !== null && (
          <ChartTip
            x={xc(hover)}
            bottom={CUM_H - y(monthly[hover]) + 12}
            month={hover}
          >
            <div className="font-medium">
              {cap(MONTH_NAMES[hover])} {year} ·{" "}
              {actual[hover] ? t("invoiced") : t("projected")}
            </div>
            <div className="num">{kEur(monthly[hover])}</div>
            {segs.filter((s) => s.values[hover] > 0).map((s) => (
              <div key={s.key} className="flex items-center gap-1.5 text-muted-foreground">
                <span
                  aria-hidden
                  className="inline-block size-2 rounded-[2px]"
                  style={s.key === "none" ? { boxShadow: `inset 0 0 0 1px ${s.color}` } : { background: s.color }}
                />
                {s.label} <span className="num text-foreground">{kEur(s.values[hover])}</span>
                {monthly[hover] > 0 && <span className="num">({Math.round((s.values[hover] / monthly[hover]) * 100)} %)</span>}
              </div>
            ))}
            {hover > 0 && monthly[hover - 1] > 0 && (
              <div className="num text-muted-foreground">
                {signed(
                  Math.round(
                    ((monthly[hover] - monthly[hover - 1]) /
                      monthly[hover - 1]) *
                      100,
                  ),
                )}{" "}
                {t("% vs {month}", { month: MONTHS[hover - 1] })}
              </div>
            )}
            {onOpenMonth && (
              <div className="text-muted-foreground">{t("Click for details")}</div>
            )}
          </ChartTip>
        )}
      </div>
      <SrTable
        caption={t("Turnover per month, {year}", { year })}
        head={[t("Month"), t("Turnover"), ...segs.map((s) => s.label), t("Basis")]}
        rows={monthly.map((v, m) => [
          MONTHS[m],
          kEur(v),
          ...segs.map((s) => kEur(s.values[m])),
          actual[m] ? t("Invoiced") : t("Projected"),
        ])}
      />
    </div>
  );
}

/* ---------- One dot per person ---------- */

type Mover = { name: string; cdi: boolean };

/** Who arrived and who left in each month of `year`: same rules as teamMoves, with names. */
function teamMovers(hr: Workspace, year: number) {
  const names = new Map(
    hr.people.map((p) => [p.id, displayName(p.full_name || t("Unknown person"))]),
  );
  const months = Array.from({ length: 12 }, () => ({
    in: [] as Mover[],
    out: [] as Mover[],
  }));
  const monthOf = (d: string | null) =>
    d && d.startsWith(`${year}-`) ? Number(d.slice(5, 7)) - 1 : -1;
  for (const e of hr.employees) {
    const cdi = e.contract_type === "CDI";
    if (!cdi && e.contract_type !== "Freelance") continue;
    const who = { name: names.get(e.person_id) ?? t("Unknown person"), cdi };
    const start = monthOf(e.start_date);
    if (start >= 0) months[start].in.push(who);
    const end = monthOf(e.end_date || e.planned_exit_date);
    if (end >= 0) months[end].out.push(who);
  }
  // CDI first so filled dots sit next to the zero line, then by name.
  const order = (a: Mover, b: Mover) =>
    Number(b.cdi) - Number(a.cdi) || a.name.localeCompare(b.name, "fr");
  for (const m of months) {
    m.in.sort(order);
    m.out.sort(order);
  }
  return months;
}

/** "AICHA BOUZID" → "Aicha Bouzid". */
function displayName(name: string): string {
  return name
    .toLocaleLowerCase("fr")
    .replace(
      /(^|[\s'-])(\p{L})/gu,
      (_, sep: string, c: string) => sep + c.toLocaleUpperCase("fr"),
    );
}

function TeamPeopleDots({
  hr,
  year,
  currentMonth,
}: {
  hr: Workspace;
  year: number;
  currentMonth: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [ref, width] = useWidth<HTMLDivElement>();
  const months = teamMovers(hr, year);
  const now = Math.min(11, Math.max(0, currentMonth));
  const totalIn = months.reduce((a, m) => a + m.in.length, 0);
  const totalOut = months.reduce((a, m) => a + m.out.length, 0);
  const maxIn = Math.max(0, ...months.map((m) => m.in.length));
  const maxOut = Math.max(0, ...months.map((m) => m.out.length));

  const pw = Math.max(0, width - M.left - M.right);
  const ph = CUM_H - M.top - M.bottom;
  const band = pw / 12;
  const xb = (m: number) => M.left + band * m;
  const xc = (m: number) => xb(m) + band / 2;
  const GAP = 3;
  const LBL = 6;
  const slots = Math.max(1, maxIn + maxOut);
  // Dots as large as the band and the busiest month allow, capped at 7px radius.
  const r = Math.max(
    3,
    Math.min(7, band * 0.3, ((ph - 2 * LBL) / slots - GAP) / 2),
  );
  const pitch = 2 * r + GAP;
  const zero =
    M.top +
    LBL +
    Math.max(maxIn, 0) * pitch +
    (ph - 2 * LBL - slots * pitch) / 2;
  const dotY = (k: number, dir: -1 | 1) =>
    zero + dir * (GAP / 2 + r + k * pitch);
  const tipTop =
    hover === null
      ? 0
      : months[hover].in.length
        ? dotY(months[hover].in.length - 1, -1) - r
        : zero;

  const dot = (
    who: Mover,
    cx: number,
    cy: number,
    color: string,
    key: string,
  ) =>
    who.cdi ? (
      <circle key={key} cx={cx} cy={cy} r={r} fill={color} />
    ) : (
      <circle
        key={key}
        cx={cx}
        cy={cy}
        r={r - 1}
        fill="var(--card)"
        stroke={color}
        strokeWidth={2}
      />
    );

  return (
    <div className="flex flex-col gap-4">
      <Legend
        items={[
          {
            key: "cdi",
            swatch: { background: "var(--success)", borderRadius: "50%" },
            label: t("Arrival, CDI"),
          },
          {
            key: "free",
            swatch: {
              boxShadow: "inset 0 0 0 2px var(--success)",
              borderRadius: "50%",
            },
            label: t("Arrival, freelancer"),
          },
          {
            key: "out",
            swatch: { background: "var(--destructive)", borderRadius: "50%" },
            label: t("Departure"),
          },
        ]}
        aside={<TeamSummary hr={hr} year={year} now={now} />}
      />
      <div
        ref={ref}
        className="relative"
        style={{ height: CUM_H }}
        onMouseLeave={() => setHover(null)}
      >
        {width > 0 && (
          <svg
            width={width}
            height={CUM_H}
            role="img"
            aria-label={t("One dot per person: {arrivals} arrivals and {departures} departures in {year}", { arrivals: totalIn, departures: totalOut, year })}
            className="block overflow-visible"
          >
            {now < 11 && (
              <g>
                <line
                  x1={xb(now + 1)}
                  x2={xb(now + 1)}
                  y1={M.top - 14}
                  y2={M.top + ph}
                  stroke="var(--chart-2)"
                  strokeDasharray="3 3"
                />
                <text
                  x={xb(now + 1) + 6}
                  y={M.top - 6}
                  className="label-mono fill-muted-foreground text-[9px]"
                >
                  {t("PLANNED")}
                </text>
              </g>
            )}
            {hover !== null && (
              <rect
                x={xb(hover)}
                y={M.top}
                width={band}
                height={ph}
                fill="var(--foreground)"
                fillOpacity={0.05}
              />
            )}
            <line
              x1={M.left}
              x2={width - M.right}
              y1={zero}
              y2={zero}
              stroke="var(--chart-3)"
            />
            <text
              x={M.left - 8}
              y={zero - 6}
              textAnchor="end"
              className="label-mono fill-muted-foreground text-[9px]"
            >
              {t("IN")}
            </text>
            <text
              x={M.left - 8}
              y={zero + 13}
              textAnchor="end"
              className="label-mono fill-muted-foreground text-[9px]"
            >
              {t("OUT")}
            </text>
            {months.map((mo, m) => (
              <g key={m} className={m > now ? "opacity-60" : undefined}>
                {mo.in.map((who, k) =>
                  dot(who, xc(m), dotY(k, -1), "var(--success)", `i${k}`),
                )}
                {mo.out.map((who, k) =>
                  dot(who, xc(m), dotY(k, 1), "var(--destructive)", `o${k}`),
                )}
              </g>
            ))}
            {MONTHS.map((n, m) => (
              <text
                key={n}
                x={xc(m)}
                y={CUM_H - 6}
                textAnchor="middle"
                className={cn(
                  "text-[11px]",
                  m === now
                    ? "fill-foreground font-medium"
                    : "fill-muted-foreground",
                )}
              >
                {n[0].toUpperCase()}
              </text>
            ))}
            {MONTHS.map((n, m) => (
              <rect
                key={n}
                x={xb(m)}
                y={0}
                width={band}
                height={CUM_H}
                fill="transparent"
                tabIndex={0}
                aria-label={t("{month}: {arrivals} in, {departures} out", { month: MONTH_NAMES[m], arrivals: months[m].in.length, departures: months[m].out.length })}
                className="outline-none"
                onMouseEnter={() => setHover(m)}
                onFocus={() => setHover(m)}
                onBlur={() => setHover(null)}
              />
            ))}
          </svg>
        )}
        {hover !== null && (
          <ChartTip x={xc(hover)} bottom={CUM_H - tipTop + 10} month={hover}>
            <div className="font-medium">
              {cap(MONTH_NAMES[hover])} {year}
              {hover > now ? ` · ${t("planned")}` : ""}
            </div>
            {!months[hover].in.length && !months[hover].out.length && (
              <div className="text-muted-foreground">{t("No moves")}</div>
            )}
            {months[hover].in.map((w) => (
              <div key={`i${w.name}`}>
                <span className="text-success">+</span> {w.name}{" "}
                <span className="text-muted-foreground">
                  · {w.cdi ? "CDI" : t("freelancer")}
                </span>
              </div>
            ))}
            {months[hover].out.map((w) => (
              <div key={`o${w.name}`}>
                <span className="text-destructive">−</span> {w.name}{" "}
                <span className="text-muted-foreground">
                  · {w.cdi ? "CDI" : t("freelancer")}
                </span>
              </div>
            ))}
          </ChartTip>
        )}
      </div>
      <SrTable
        caption={t("Arrivals and departures by person, {year}", { year })}
        head={[t("Month"), t("Arrivals"), t("Departures")]}
        rows={months.map((mo, m) => [
          MONTHS[m],
          mo.in
            .map((w) => `${w.name} (${w.cdi ? "CDI" : t("freelancer")})`)
            .join(", ") || "—",
          mo.out
            .map((w) => `${w.name} (${w.cdi ? "CDI" : t("freelancer")})`)
            .join(", ") || "—",
        ])}
      />
    </div>
  );
}

/* ---------- Sales vs churn KPI tile ---------- */

/** One progress row of the Sales vs churn tile: done / target, with a tick at the expected pace. */
function PaceMeter({
  label,
  done,
  target,
  pace,
  kind,
}: {
  label: string;
  done: number;
  target: number;
  pace: number;
  kind: "sales" | "churn";
}) {
  const share = target > 0 ? done / target : done > 0 ? 1 : 0;
  // Sales behind pace, or churn above it, is the thing to look at.
  const alert =
    kind === "sales"
      ? target > 0 && share < pace - 0.05
      : share > Math.max(pace, 0) + 0.05 && done > 0;
  return (
    <div className="grid grid-cols-[2.75rem_minmax(2.5rem,1fr)_auto] items-center gap-2 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <div
        role="meter"
        aria-label={t("{label}: {done} of {target} planned for the year", { label, done, target })}
        aria-valuemin={0}
        aria-valuemax={Math.max(target, done)}
        aria-valuenow={done}
        className="relative h-1.5 rounded-full bg-accent"
      >
        <div
          className={cn(
            "absolute inset-y-0 left-0 rounded-full",
            alert
              ? "bg-warning"
              : kind === "sales"
                ? "bg-foreground"
                : "bg-muted-foreground",
          )}
          style={{ width: `${Math.min(1, share) * 100}%` }}
        />
        {pace > 0 && pace < 1 && (
          <div
            aria-hidden="true"
            className="absolute -top-1 -bottom-1 w-0.5 rounded-full bg-foreground/70"
            style={{ left: `calc(${pace * 100}% - 1px)` }}
          />
        )}
      </div>
      <span
        className={cn(
          "text-xs whitespace-nowrap tabular-nums",
          alert ? "text-warning" : "text-foreground",
        )}
      >
        {done}
        <span className="text-muted-foreground"> / {target}</span>
      </span>
    </div>
  );
}

/**
 * Overview tile: mission starts (sales) and exits (churn) on closed months,
 * headline = net so far, each against the business plan's full-year target,
 * with a tick at the share of the year already closed.
 */
export function SalesChurnStat({
  turnover,
  error,
  icon,
  onOpen,
}: {
  turnover: Turnover | null;
  error: string;
  icon: ReactNode;
  /** Opens the detail panel (who started, who left); the tile is a button once data is loaded. */
  onOpen?: () => void;
}) {
  const closed = turnover ? turnover.actual.filter(Boolean).length : 0;
  const pace = closed / 12;
  const mv = turnover?.moves;
  const net = mv ? mv.sales - mv.churn : 0;
  const netTarget = mv ? mv.salesTarget - mv.churnTarget : 0;
  const Tag = onOpen && turnover ? "button" : "div";
  return (
    <Tag
      {...(Tag === "button" ? { type: "button" as const, onClick: onOpen, "aria-haspopup": "dialog" as const } : {})}
      className={cn("stat", Tag === "button" && "stat-button")}
      title={
        turnover
          ? t("Mission starts and exits on the {closed} closed months of {year}. Tick: where the plan expects you to be by now.", { closed, year: turnover.year })
          : undefined
      }
    >
      <div className="stat-top">
        {t("Sales vs churn")}
        {icon}
      </div>
      {!turnover || !mv ? (
        <>
          <strong>—</strong>
          <small>{error || t("Loading…")}</small>
        </>
      ) : (
        <>
          <strong>{signed(net)}</strong>
          <small>
            {t("Net to date · plan {target} for {year}", { target: signed(netTarget), year: turnover.year })}
          </small>
          <div className="mt-3 flex flex-col gap-1.5">
            <PaceMeter
              label={t("Sales")}
              done={mv.sales}
              target={mv.salesTarget}
              pace={pace}
              kind="sales"
            />
            <PaceMeter
              label={t("Churn")}
              done={mv.churn}
              target={mv.churnTarget}
              pace={pace}
              kind="churn"
            />
          </div>
        </>
      )}
    </Tag>
  );
}

/** Data table for screen readers behind each chart. */
function SrTable({
  caption,
  head,
  rows,
}: {
  caption: string;
  head: string[];
  rows: string[][];
}) {
  return (
    <div className="sr-only">
      <table>
        <caption>{caption}</caption>
        <thead>
          <tr>
            {head.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r[0]}>
              {r.map((c, i) =>
                i === 0 ? (
                  <th key={i} scope="row">
                    {c}
                  </th>
                ) : (
                  <td key={i}>{c}</td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
