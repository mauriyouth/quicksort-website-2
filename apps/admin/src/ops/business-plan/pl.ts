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
 * non-leave working days → bench, leave absorbed in the CJM. Closed months
 * split it person by person (CRA), forecast months split the Plan's average
 * consultant (TACI + `pctBizdev`). EBITDA cash = Plan EBITDA − depreciation.
 */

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
  dProd: number; dBench: number; dBizdev: number;
  /** Closed months: each consultant's daily cost, paid-leave provision included (0 when no available day). */
  cjmByEmployee: Record<string, number>;
};

/** Spreads `extra` (the paid-leave provision) over prod / bench / biz dev pro rata; all to bench when they are 0. */
function withExtra(s: TimeSplit, extra: number): TimeSplit {
  const base = s.prod + s.bench + s.bizdev;
  if (base > 0) {
    const k = 1 + extra / base;
    return { ...s, prod: s.prod * k, bench: s.bench * k, bizdev: s.bizdev * k };
  }
  return { ...s, bench: s.bench + extra };
}

/** Closed month: each consultant's weight split by their CRA days, then the provision `cpc` pro rata. */
export function splitClosed(people: PersonMonth[], cpc: number): TimeSplit {
  const s: TimeSplit = { prod: 0, bench: 0, bizdev: 0, dProd: 0, dBench: 0, dBizdev: 0, cjmByEmployee: {} };
  const daily: Record<string, number> = {};
  let weight = 0;
  for (const p of people) {
    weight += p.weight;
    const { work, client, internal, leave } = p.time;
    const avail = work - leave;
    // Days actually spread over: client + internal can exceed work − leave (CRA on a
    // weekend or holiday, leave prorated on a structure share): the cost is never split more than once.
    const spread = Math.max(avail, client + internal);
    if (spread <= 0) {
      s.bench += p.weight;
      daily[p.employeeId] = 0;
      continue;
    }
    const bench = Math.max(0, avail - client - internal);
    const cjm = p.weight / spread;
    s.prod += cjm * client; s.bizdev += cjm * internal; s.bench += cjm * bench;
    s.dProd += client; s.dBizdev += internal; s.dBench += bench;
    daily[p.employeeId] = cjm;
  }
  const k = weight > 0 ? 1 + cpc / weight : 1;
  for (const [id, v] of Object.entries(daily)) s.cjmByEmployee[id] = v * k;
  return withExtra(s, cpc);
}

/** Forecast month: the Plan's average consultant (cost = sal + cotc + cpc). */
export function splitForecast(cost: number, jo: number, jfs: number, abs: number, pctBizdev: number): TimeSplit {
  const avail = jo - abs;
  const empty = { prod: 0, bizdev: 0, dProd: 0, dBench: 0, dBizdev: 0, cjmByEmployee: {} };
  if (avail <= 0) return { ...empty, bench: cost };
  const dProd = Math.min(jfs, avail);
  const dBizdev = Math.min((pctBizdev / 100) * jo, Math.max(0, avail - dProd));
  const dBench = Math.max(0, avail - dProd - dBizdev);
  const cjm = cost / avail;
  return { prod: cjm * dProd, bizdev: cjm * dBizdev, bench: cjm * dBench, dProd, dBizdev, dBench, cjmByEmployee: {} };
}

export type PlSeries = {
  ca: number[];
  /** Direct costs: salaried prod time, freelances, travel. */
  tProd: number[]; free: number[]; fdp: number[]; dc: number[]; mp: number[]; mpp: number[];
  /** Indirect costs: salaried bench time. */
  tBench: number[]; idc: number[]; mb: number[]; mbp: number[];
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
    "ca", "tProd", "free", "fdp", "dc", "mp", "mpp", "tBench", "idc", "mb", "mbp", "tBiz", "fm", "pic", "ch", "bdc",
    "fs", "fpr", "fl", "fh", "fo", "fd", "fac", "da", "sfc", "ebc", "ebcp", "dProd", "dBench", "dBiz", "cjm", "tjmR",
  ];
  const S = Object.fromEntries(keys.map((k) => [k, [] as number[]])) as PlSeries;
  const cjm: (Record<string, number> | null)[] = [];
  P.ca.forEach((ca, m) => {
    const people = plan.actual[m] ? closed[m] : null;
    const t = people
      ? splitClosed(people, P.cpc[m])
      : splitForecast(P.sal[m] + P.cotc[m] + P.cpc[m], P.jo[m], P.jfs[m], P.abs[m], h.pctBizdev);
    cjm.push(people ? t.cjmByEmployee : null);
    const dc = t.prod + P.free[m] + P.fdp[m];
    const mp = ca - dc;
    const mb = mp - t.bench;
    const bdc = t.bizdev + P.fm[m] + P.pic[m] + P.ch[m];
    const fs = P.fs[m] + P.cots[m] + P.cps[m];
    const sfc = fs + P.fpr[m] + P.fl[m] + P.fh[m] + P.fo[m] + P.fd[m] + P.fac[m] + P.da[m];
    const ebc = mb - bdc - sfc;
    const push = (k: keyof PlSeries, v: number) => S[k].push(v);
    push("ca", ca); push("tProd", t.prod); push("free", P.free[m]); push("fdp", P.fdp[m]); push("dc", dc);
    push("mp", mp); push("mpp", ratio(mp, ca));
    push("tBench", t.bench); push("idc", t.bench); push("mb", mb); push("mbp", ratio(mb, ca));
    push("tBiz", t.bizdev); push("fm", P.fm[m]); push("pic", P.pic[m]); push("ch", P.ch[m]); push("bdc", bdc);
    push("fs", fs); push("fpr", P.fpr[m]); push("fl", P.fl[m]); push("fh", P.fh[m]); push("fo", P.fo[m]); push("fd", P.fd[m]);
    push("fac", P.fac[m]); push("da", P.da[m]); push("sfc", sfc);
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
    line("key", "Chiffre d’affaires", "ca", { key: "ca" }),
    sec("Coûts directs (DC)"),
    line("line", "Temps collaborateurs en prod", "tProd"),
    line("line", "Freelances", "free", { key: "free" }),
    line("line", "Déplacements", "fdp", { key: "deplacements" }),
    line("total", "Total coûts directs", "dc"),
    line("key", "Marge de production", "mp"),
    line("pct", "Taux de marge de production", "mpp"),
    sec("Coûts indirects (IDC)"),
    line("line", "Temps collaborateurs en bench", "tBench"),
    line("total", "Total coûts indirects", "idc"),
    line("key", "Marge brute", "mb"),
    line("pct", "Taux de marge brute", "mbp"),
    sec("Business development (BDC)"),
    line("line", "Temps collaborateurs en biz dev", "tBiz"),
    line("line", "Marketing", "fm", { key: "marketing" }),
    line("line", "Primes IC", "pic"),
    line("line", "Primes chasseurs", "ch"),
    line("total", "Total business development", "bdc"),
    sec("Coûts de structure (SFC)"),
    line("line", "Salaires chargés structure", "fs"),
    line("line", "Salaire chargé président", "fpr"),
    line("line", "Loyer et locaux", "fl", { key: "loyer" }),
    line("line", "Honoraires", "fh", { key: "honoraires" }),
    line("line", "Outils, cloud et licences IA", "fo", { key: "outils" }),
    line("line", "Divers", "fd", { key: "divers" }),
    line("line", "Commission factor", "fac"),
    line("line", "Amortissements", "da"),
    line("total", "Total coûts de structure", "sfc"),
    line("key", "EBITDA cash", "ebc"),
    line("pct", "Taux d’EBITDA cash", "ebcp"),
    sec("Indicateurs"),
    line("line", "Jours en prod", "dProd", ind),
    line("line", "Jours en bench", "dBench", ind),
    line("line", "Jours en biz dev", "dBiz", ind),
    line("line", "CJM moyen", "cjm", ind),
    line("line", "TJM moyen réalisé", "tjmR", ind),
  ];
}

/* ── Production margin by client (closed months) ────────────────────── */

/** Days, revenue and production cost; TJM, CJM and margin are derived when shown. */
export type MarginCell = { days: number; ca: number; cost: number };
export type ClientMargin = {
  clientId: string | null;
  client: string;
  /** Salaried consultants. */
  interne: MarginCell;
  /** Freelancers. */
  externe: MarginCell;
  /** Revenue of invoices tied to no consultant (no cost). */
  nonAffecte: number;
  total: MarginCell;
};
/** One element per closed month. */
export type ClientMarginInput = {
  invoices: (InvoiceLine[] | null)[];
  freelances: (FreelanceLine[] | null)[];
  work: (ClientWork[] | null)[];
  cjm: (Record<string, number> | null)[];
};
export type ClientMargins = { rows: ClientMargin[]; total: ClientMargin; months: number };

export const UNKNOWN_CLIENT = "Client inconnu";
const cell = (): MarginCell => ({ days: 0, ca: 0, cost: 0 });

/**
 * Revenue by billed client (salaried / freelance by the invoice's consultant),
 * cost where the work was done: salaried client days × their CJM, freelance
 * cost spread over their days by client (CRA, else assignments). A client
 * worked for but not invoiced keeps its row, with a negative margin.
 */
export function clientMargins(input: ClientMarginInput): ClientMargins {
  const rows = new Map<string, ClientMargin>();
  const row = (clientId: string | null, name: string) => {
    const k = clientId ?? "";
    let r = rows.get(k);
    if (!r) {
      r = { clientId, client: clientId ? name || UNKNOWN_CLIENT : UNKNOWN_CLIENT, interne: cell(), externe: cell(), nonAffecte: 0, total: cell() };
      rows.set(k, r);
    }
    if (clientId && name && r.client === UNKNOWN_CLIENT) r.client = name;
    return r;
  };
  const months = input.invoices.length;
  for (let m = 0; m < months; m++) {
    for (const inv of input.invoices[m] ?? []) {
      const r = row(inv.clientId, inv.client);
      if (!inv.employeeId) r.nonAffecte += inv.amount;
      else (inv.freelance ? r.externe : r.interne).ca += inv.amount;
    }
    const work = input.work[m] ?? [];
    const cjm = input.cjm[m] ?? {};
    for (const w of work) {
      if (w.freelance) continue;
      const r = row(w.clientId, w.client);
      r.interne.days += w.days;
      r.interne.cost += w.days * (cjm[w.employeeId] ?? 0);
    }
    for (const f of input.freelances[m] ?? []) {
      const mine = work.filter((w) => w.freelance && w.employeeId === f.employeeId);
      const total = mine.reduce((t, w) => t + w.days, 0);
      if (total <= 0) {
        row(null, "").externe.cost += f.cost;
        continue;
      }
      for (const w of mine) {
        const r = row(w.clientId, w.client);
        r.externe.days += w.days;
        r.externe.cost += (f.cost * w.days) / total;
      }
    }
  }
  const all: ClientMargin = { clientId: null, client: "Total", interne: cell(), externe: cell(), nonAffecte: 0, total: cell() };
  const add = (a: MarginCell, b: MarginCell) => { a.days += b.days; a.ca += b.ca; a.cost += b.cost; };
  for (const r of rows.values()) {
    add(r.total, r.interne);
    add(r.total, r.externe);
    r.total.ca += r.nonAffecte;
    add(all.interne, r.interne);
    add(all.externe, r.externe);
    all.nonAffecte += r.nonAffecte;
    add(all.total, r.total);
  }
  const sorted = [...rows.values()].sort(
    (a, b) => Number(a.clientId === null) - Number(b.clientId === null) || b.total.ca - a.total.ca || a.client.localeCompare(b.client),
  );
  return { rows: sorted, total: all, months };
}
