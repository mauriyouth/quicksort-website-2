/**
 * P&L view — the business plan read as a margin cascade (pure, unit-tested
 * from tests/business-plan-pl.test.mjs). Spec:
 * docs/superpowers/specs/2026-11-13-business-plan-pl-marges-design.md
 *
 *   CA − direct costs (DC)            = production margin
 *      − indirect costs (IDC, bench)  = gross margin
 *      − business development (BDC)
 *      − structure costs (SFC)        = EBITDA cash
 *
 * Built on the Plan's figures (`computePlan`), never recomputed: salaried
 * consultants' loaded cost (salary + charges + paid-leave provision) is split
 * by their days — client_project → prod, internal → biz dev, the rest of the
 * non-leave working days → bench, each valued at a CJM smoothed on the
 * forfait (loaded cost ÷ forfait days / 12, prorated on presence); the rest
 * of the cost (leave vs the forfait) and the paid-leave provision → leave
 * line in indirect costs. Closed months split it person by person (CRA),
 * forecast months split the Plan's average consultant (TACI + `pctBizdev`). EBITDA cash = Plan EBITDA − depreciation.
 */

import { t } from "@quicksort/i18n";
import { socialChargesOf, type ClientWork, type FreelanceLine, type InvoiceLine, type PersonTime, type SalaryLine } from "./actuals.ts";
import { chargesTotal, type Hypotheses, type PlanResult, type PlanRow, type RowKind } from "./model.ts";

/** A salaried consultant of a closed month: weight = loaded cost + employer charges (Σ = sal + cotc). */
export type PersonMonth = { employeeId: string; weight: number; time: PersonTime };

type ChargeRates = Pick<Hypotheses, "tauxCharges" | "mutuelle" | "ticketsResto" | "medecine">;

export function personMonths(lines: SalaryLine[], h: ChargeRates): PersonMonth[] {
  return lines.map((l) => ({
    employeeId: l.employeeId,
    weight: l.cost + chargesTotal(socialChargesOf(l, h)),
    time: l.time ?? { work: 0, client: 0, internal: 0, leave: 0 },
  }));
}

/** Salaried time cost of a month, € and days, by destination. */
export type TimeSplit = {
  prod: number; bench: number; bizdev: number;
  /** Leave: loaded cost not carried by worked days (leave taken vs the forfait) + paid-leave provision. */
  conges: number;
  dProd: number; dBench: number; dBizdev: number;
  /** Closed months: each consultant's daily cost on the forfait (0 when not present). */
  cjmByEmployee: Record<string, number>;
};

/** One consultant's share of a closed month (drill-down of the time lines). */
export type PersonSplit = Omit<TimeSplit, "cjmByEmployee"> & {
  employeeId: string;
  /** Loaded cost of the month (salary + employer charges). */
  cost: number;
  /** Working days minus leave. */
  avail: number;
  /** Forfait days of the month: forfait / 12, prorated on presence. */
  std: number;
  /** Daily cost = cost ÷ forfait days (0 when not present). */
  cjm: number;
};

/** Forfait days of a full month (218 / 12 ≈ 18.17). */
export const forfaitMonth = (h: Pick<Hypotheses, "joursForfait">) => h.joursForfait / 12;

/**
 * Closed month, person by person. CJM = loaded cost ÷ forfait days of the
 * month (prorated on presence: working days present ÷ working days of the
 * month), so it does not move with leave or the month's length. Worked days
 * are valued at that CJM; what is left of the cost (leave taken this month
 * vs the forfait) goes to `conges`.
 */
export function splitPeople(people: PersonMonth[], monthJo: number, fm: number): PersonSplit[] {
  return people.map((p) => {
    const { work, client, internal, leave } = p.time;
    const avail = Math.max(0, work - leave);
    const cost = p.weight;
    const std = monthJo > 0 ? (fm * work) / monthJo : 0;
    const base = { employeeId: p.employeeId, cost, avail, std };
    if (std <= 0) return { ...base, cjm: 0, prod: 0, bizdev: 0, bench: 0, conges: cost, dProd: 0, dBizdev: 0, dBench: 0 };
    const cjm = cost / std;
    const dBench = Math.max(0, avail - client - internal);
    const prod = cjm * client, bizdev = cjm * internal, bench = cjm * dBench;
    return { ...base, cjm, prod, bizdev, bench, conges: cost - prod - bizdev - bench, dProd: client, dBizdev: internal, dBench };
  });
}

/** Closed month: the sum of `splitPeople`, plus the paid-leave provision `cpc` in `conges`. */
export function splitClosed(people: PersonMonth[], cpc: number, monthJo: number, fm: number): TimeSplit {
  const s: TimeSplit = { prod: 0, bench: 0, bizdev: 0, conges: cpc, dProd: 0, dBench: 0, dBizdev: 0, cjmByEmployee: {} };
  for (const r of splitPeople(people, monthJo, fm)) {
    s.prod += r.prod; s.bench += r.bench; s.bizdev += r.bizdev; s.conges += r.conges;
    s.dProd += r.dProd; s.dBench += r.dBench; s.dBizdev += r.dBizdev;
    s.cjmByEmployee[r.employeeId] = r.cjm;
  }
  return s;
}

/**
 * Forecast month: the Plan's average consultant. `cost` = sal + cotc, `jo`
 * the salaried working days (→ full-time equivalents over `monthJo`).
 */
export function splitForecast(
  cost: number, cpc: number, jo: number, monthJo: number, jfs: number, abs: number, pctBizdev: number, fm: number,
): TimeSplit {
  const std = monthJo > 0 ? (fm * jo) / monthJo : 0;
  const empty = { prod: 0, bizdev: 0, bench: 0, dProd: 0, dBench: 0, dBizdev: 0, cjmByEmployee: {} };
  if (std <= 0) return { ...empty, conges: cost + cpc };
  const avail = Math.max(0, jo - abs);
  const dProd = Math.min(jfs, avail);
  const dBizdev = Math.min((pctBizdev / 100) * jo, Math.max(0, avail - dProd));
  const dBench = Math.max(0, avail - dProd - dBizdev);
  const cjm = cost / std;
  const prod = cjm * dProd, bizdev = cjm * dBizdev, bench = cjm * dBench;
  return { prod, bizdev, bench, conges: cost + cpc - prod - bizdev - bench, dProd, dBizdev, dBench, cjmByEmployee: {} };
}

export type PlSeries = {
  ca: number[];
  /** Direct costs: salaried prod time, freelances, travel. */
  tProd: number[]; free: number[]; fdp: number[]; dc: number[]; mp: number[]; mpp: number[];
  /** Indirect costs: salaried bench time, leave (vs the forfait) and paid-leave provision. */
  tBench: number[]; tConges: number[]; idc: number[]; mb: number[]; mbp: number[];
  /** Business development: salaried internal time, marketing, IC and headhunter bonuses. */
  tBiz: number[]; fm: number[]; pic: number[]; ch: number[]; bdc: number[];
  /** Structure: loaded structure salaries (+ CP provision), president, rent, fees, tools, misc, factoring, depreciation. */
  fs: number[]; fpr: number[]; fl: number[]; fh: number[]; fo: number[]; fd: number[]; fac: number[]; da: number[]; sfc: number[];
  ebc: number[]; ebcp: number[];
  dProd: number[]; dBench: number[]; dBiz: number[]; cjm: number[]; tjmR: number[];
};

export type PlResult = {
  series: PlSeries;
  actual: boolean[];
  craIncomplete: boolean[];
  totals: Record<keyof PlSeries, number>;
  /** Closed months: each consultant's daily cost (for the client margins). */
  cjm: (Record<string, number> | null)[];
};

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const ratio = (a: number, b: number) => (b > 0 ? a / b : 0);
const PCT: (keyof PlSeries)[] = ["mpp", "mbp", "ebcp", "cjm", "tjmR"];

/** `closed[m]`: the consultants of closed month m (null on forecast months, or when unknown). */
export function computePl(plan: PlanResult, h: Hypotheses, closed: (PersonMonth[] | null)[]): PlResult {
  const P = plan.series;
  const keys: (keyof PlSeries)[] = [
    "ca", "tProd", "free", "fdp", "dc", "mp", "mpp", "tBench", "tConges", "idc", "mb", "mbp", "tBiz", "fm", "pic", "ch", "bdc",
    "fs", "fpr", "fl", "fh", "fo", "fd", "fac", "da", "sfc", "ebc", "ebcp", "dProd", "dBench", "dBiz", "cjm", "tjmR",
  ];
  const S = Object.fromEntries(keys.map((k) => [k, [] as number[]])) as PlSeries;
  const cjm: (Record<string, number> | null)[] = [];
  P.ca.forEach((ca, m) => {
    const people = plan.actual[m] ? closed[m] : null;
    const fm = forfaitMonth(h), monthJo = plan.calendar.jo[m] ?? 0;
    const t = people
      ? splitClosed(people, P.cpc[m], monthJo, fm)
      : splitForecast(P.sal[m] + P.cotc[m], P.cpc[m], P.jo[m], monthJo, P.jfs[m], P.abs[m], h.pctBizdev, fm);
    cjm.push(people ? t.cjmByEmployee : null);
    // Closed months show real costs only: what comes from the hypotheses
    // (factor commission, bonuses, depreciation, fixed charges without Qonto)
    // is left out. The president's salary is not in the payroll data, so the
    // hypothesis applies to every month.
    const real = plan.actual[m];
    const hyp = (v: number) => (real ? 0 : v);
    const fx = (v: number) => (real && !plan.fixedReal[m] ? 0 : v);
    const fdp = fx(P.fdp[m]), fmk = fx(P.fm[m]), fl = fx(P.fl[m]), fh = fx(P.fh[m]), fo = fx(P.fo[m]), fd = fx(P.fd[m]);
    const pic = hyp(P.pic[m]), ch = hyp(P.ch[m]), fpr = P.fpr[m], fac = hyp(P.fac[m]), da = hyp(P.da[m]);
    const dc = t.prod + P.free[m] + fdp;
    const mp = ca - dc;
    const idc = t.bench + t.conges;
    const mb = mp - idc;
    const bdc = t.bizdev + fmk + pic + ch;
    const fs = P.fs[m] + P.cots[m] + P.cps[m];
    const sfc = fs + fpr + fl + fh + fo + fd + fac + da;
    const ebc = mb - bdc - sfc;
    const push = (k: keyof PlSeries, v: number) => S[k].push(v);
    push("ca", ca); push("tProd", t.prod); push("free", P.free[m]); push("fdp", fdp); push("dc", dc);
    push("mp", mp); push("mpp", ratio(mp, ca));
    push("tBench", t.bench); push("tConges", t.conges); push("idc", idc); push("mb", mb); push("mbp", ratio(mb, ca));
    push("tBiz", t.bizdev); push("fm", fmk); push("pic", pic); push("ch", ch); push("bdc", bdc);
    push("fs", fs); push("fpr", fpr); push("fl", fl); push("fh", fh); push("fo", fo); push("fd", fd);
    push("fac", fac); push("da", da); push("sfc", sfc);
    push("ebc", ebc); push("ebcp", ratio(ebc, ca));
    push("dProd", t.dProd); push("dBench", t.dBench); push("dBiz", t.dBizdev);
    push("cjm", ratio(t.prod + t.bench + t.bizdev, t.dProd + t.dBench + t.dBizdev));
    push("tjmR", ratio(ca, P.jf[m]));
  });
  const totals = Object.fromEntries(keys.map((k) => [k, PCT.includes(k) ? 0 : sum(S[k])])) as Record<keyof PlSeries, number>;
  totals.mpp = ratio(totals.mp, totals.ca);
  totals.mbp = ratio(totals.mb, totals.ca);
  totals.ebcp = ratio(totals.ebc, totals.ca);
  totals.cjm = ratio(totals.tProd + totals.tBench + totals.tBiz, totals.dProd + totals.dBench + totals.dBiz);
  totals.tjmR = ratio(totals.ca, sum(P.jf));
  return { series: S, actual: plan.actual, craIncomplete: plan.craIncomplete, totals, cjm };
}

/** The P&L grid rows, in the order of the margin spreadsheet. */
export function plRows(r: PlResult): PlanRow[] {
  const S = r.series, T = r.totals;
  const line = (kind: RowKind, label: string, k: keyof PlSeries, extra: Partial<PlanRow> = {}): PlanRow =>
    ({ kind, label, values: S[k], total: T[k], ...extra });
  const sec = (label: string): PlanRow => ({ kind: "section", label, values: [], total: null });
  const ind = { indicator: true };
  return [
    line("key", t("Revenue"), "ca", { key: "ca" }),
    sec(t("Direct costs (DC)")),
    line("line", t("Staff time on client work"), "tProd", { key: "tProd" }),
    line("line", t("Freelancers"), "free", { key: "free" }),
    line("line", t("Travel"), "fdp", { key: "deplacements" }),
    line("total", t("Total direct costs"), "dc"),
    line("key", t("Production margin"), "mp"),
    line("pct", t("Production margin rate"), "mpp"),
    sec(t("Indirect costs (IDC)")),
    line("line", t("Staff time on the bench"), "tBench", { key: "tBench" }),
    line("line", t("Leave and paid-leave provision"), "tConges", { key: "tConges" }),
    line("total", t("Total indirect costs"), "idc"),
    line("key", t("Gross margin"), "mb"),
    line("pct", t("Gross margin rate"), "mbp"),
    sec(t("Business development (BDC)")),
    line("line", t("Staff time on biz dev"), "tBiz", { key: "tBiz" }),
    line("line", t("Marketing"), "fm", { key: "marketing" }),
    line("line", t("Sales rep bonuses"), "pic"),
    line("line", t("Recruiter bonuses"), "ch"),
    line("total", t("Total business development"), "bdc"),
    sec(t("Overhead costs (SFC)")),
    line("line", t("Overhead loaded salaries"), "fs", { key: "fsCharged" }),
    line("line", t("President's loaded salary"), "fpr"),
    line("line", t("Rent and premises"), "fl", { key: "loyer" }),
    line("line", t("Fees"), "fh", { key: "honoraires" }),
    line("line", t("Tools, cloud and AI licences"), "fo", { key: "outils" }),
    line("line", t("Miscellaneous"), "fd", { key: "divers" }),
    line("line", t("Factoring commission"), "fac"),
    line("line", t("Depreciation"), "da"),
    line("total", t("Total overhead costs"), "sfc"),
    line("key", t("Cash EBITDA"), "ebc"),
    line("pct", t("Cash EBITDA margin"), "ebcp"),
    sec(t("Indicators")),
    line("line", t("Days on client work"), "dProd", ind),
    line("line", t("Days on the bench"), "dBench", ind),
    line("line", t("Days on biz dev"), "dBiz", ind),
    line("line", t("Average CJM"), "cjm", ind),
    line("line", t("Average realised daily rate"), "tjmR", ind),
  ];
}

/** Revenue of a closed month by consultant billed (invoices tied to no one are left out). */
export function revenueByEmployee(invoices: InvoiceLine[] | null | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const inv of invoices ?? []) if (inv.employeeId) out[inv.employeeId] = (out[inv.employeeId] ?? 0) + inv.amount;
  return out;
}

/* ── Production margin by client (closed months) ────────────────────── */

/** Days, revenue and production cost; TJM, CJM and margin are derived when shown. */
export type MarginCell = { days: number; ca: number; cost: number };
type Margin = {
  /** Salaried consultants. */
  interne: MarginCell;
  /** Freelancers. */
  externe: MarginCell;
  /** Revenue of invoices tied to no consultant (no cost). */
  nonAffecte: number;
  total: MarginCell;
};
/** One way the end client is reached: through an intermediary, or direct (`via` null). */
export type MarginChannel = Margin & { via: string | null };
export type ClientMargin = Margin & {
  clientId: string | null;
  client: string;
  /** Intermediaries the end client was reached through (sorted). */
  via: string[];
  /** Breakdown by intermediary, direct first then by name; empty on the total row. */
  channels: MarginChannel[];
};
/** One element per closed month. */
export type ClientMarginInput = {
  invoices: (InvoiceLine[] | null)[];
  freelances: (FreelanceLine[] | null)[];
  work: (ClientWork[] | null)[];
  cjm: (Record<string, number> | null)[];
};
export type ClientMargins = { rows: ClientMargin[]; total: ClientMargin; months: number };

export const UNKNOWN_CLIENT = t("Unknown client");
const cell = (): MarginCell => ({ days: 0, ca: 0, cost: 0 });
const margin = (): Margin => ({ interne: cell(), externe: cell(), nonAffecte: 0, total: cell() });
const add = (a: MarginCell, b: MarginCell) => { a.days += b.days; a.ca += b.ca; a.cost += b.cost; };
/** Fills `total` from interne + externe + non affecté. */
const close = (m: Margin) => {
  m.total = cell();
  add(m.total, m.interne);
  add(m.total, m.externe);
  m.total.ca += m.nonAffecte;
};

/**
 * Revenue by end client (the project's client, even when billed through an
 * intermediary), salaried / freelance by the invoice's consultant; cost where
 * the work was done: salaried client days × their CJM, freelance cost spread
 * over their days by client (CRA, else assignments). Each client breaks down
 * by intermediary (the invoice's billed intermediary; the project's for the
 * work). A client worked for but not invoiced keeps its row, with a negative margin.
 */
export function clientMargins(input: ClientMarginInput): ClientMargins {
  type Acc = { clientId: string | null; client: string; channels: Map<string, MarginChannel> };
  const rows = new Map<string, Acc>();
  const channel = (clientId: string | null, name: string, via: string | null) => {
    const k = clientId ?? "";
    let r = rows.get(k);
    if (!r) {
      r = { clientId, client: clientId ? name || UNKNOWN_CLIENT : UNKNOWN_CLIENT, channels: new Map() };
      rows.set(k, r);
    }
    if (clientId && name && r.client === UNKNOWN_CLIENT) r.client = name;
    let c = r.channels.get(via ?? "");
    if (!c) {
      c = { ...margin(), via };
      r.channels.set(via ?? "", c);
    }
    return c;
  };
  const months = input.invoices.length;
  for (let m = 0; m < months; m++) {
    for (const inv of input.invoices[m] ?? []) {
      const c = channel(inv.clientId, inv.endClient, inv.intermediary);
      if (!inv.employeeId) c.nonAffecte += inv.amount;
      else (inv.freelance ? c.externe : c.interne).ca += inv.amount;
    }
    const work = input.work[m] ?? [];
    const cjm = input.cjm[m] ?? {};
    for (const w of work) {
      if (w.freelance) continue;
      const c = channel(w.clientId, w.client, w.via);
      c.interne.days += w.days;
      c.interne.cost += w.days * (cjm[w.employeeId] ?? 0);
    }
    for (const f of input.freelances[m] ?? []) {
      const mine = work.filter((w) => w.freelance && w.employeeId === f.employeeId);
      const total = mine.reduce((t, w) => t + w.days, 0);
      if (total <= 0) {
        channel(null, "", null).externe.cost += f.cost;
        continue;
      }
      for (const w of mine) {
        const c = channel(w.clientId, w.client, w.via);
        c.externe.days += w.days;
        c.externe.cost += (f.cost * w.days) / total;
      }
    }
  }
  const all: ClientMargin = { ...margin(), clientId: null, client: t("Total"), via: [], channels: [] };
  const out: ClientMargin[] = [];
  for (const acc of rows.values()) {
    const channels = [...acc.channels.values()].sort(
      (a, b) => Number(a.via !== null) - Number(b.via !== null) || (a.via ?? "").localeCompare(b.via ?? ""),
    );
    const r: ClientMargin = { ...margin(), clientId: acc.clientId, client: acc.client, via: [], channels };
    for (const c of channels) {
      close(c);
      add(r.interne, c.interne);
      add(r.externe, c.externe);
      r.nonAffecte += c.nonAffecte;
      if (c.via) r.via.push(c.via);
    }
    close(r);
    add(all.interne, r.interne);
    add(all.externe, r.externe);
    all.nonAffecte += r.nonAffecte;
    out.push(r);
  }
  close(all);
  out.sort(
    (a, b) => Number(a.clientId === null) - Number(b.clientId === null) || b.total.ca - a.total.ca || a.client.localeCompare(b.client),
  );
  return { rows: out, total: all, months };
}
