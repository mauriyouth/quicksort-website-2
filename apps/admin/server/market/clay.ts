// Clay people search (Public API, query mode). Server-side only.

import { setTimeout as wait } from "node:timers/promises";

const BASE = "https://api.clay.com/public/v0";
const PAGE = 500;
const TIMEOUT_MS = 30_000;
const MAX_429_RETRIES = 3;
const MAX_WAIT_MS = 30_000;

export type ClayErrorCode = "quota" | "auth" | "unavailable";
export class ClayError extends Error {
  code: ClayErrorCode;
  constructor(code: ClayErrorCode, message: string) {
    super(message);
    this.name = "ClayError";
    this.code = code;
  }
}

/** Dates are "YYYY-MM". Only experiences that match the query are returned by Clay. */
export type ClayExperience = { domain: string; current: boolean; title: string; start: string | null; end: string | null };
export type ClayPerson = { profileId: number; name: string; linkedinUrl: string; experiences: ClayExperience[] };
export type SearchResult = { people: ClayPerson[]; complete: boolean };
export type PeopleSearch = (query: string, cap: number, signal?: AbortSignal) => Promise<SearchResult>;

/** "https://www.CEA.fr/x" -> "cea.fr"; null when it is not a plain domain. */
export function normalizeDomain(value: string): string | null {
  const host = value.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "").replace(/^www\./, "");
  return host.length <= 200 && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : null;
}

// French and English: role similarity search alone missed most French titles on CEA.
const KEYWORDS = [
  "data", "donnée", "données", "AI", "IA", "intelligence artificielle", "artificial intelligence", "machine learning",
  "numérique", "digital", "informatique", "IT", "DSI", "CIO", "CTO", "CDO", "CISO", "RSSI", "SI", "chief information officer", "chief technology officer",
  "systèmes d'information", "information systems", "logiciel", "software", "HPC", "cloud", "cybersécurité", "cybersecurity",
  "achats", "achat", "acheteur", "acheteuse", "purchasing", "procurement", "buyer",
];

/** One or two domains of the same company: people at either one count. */
export function queriesFor(domains: string | string[]): { current: string; departures: string; arrivals: string } {
  const list = [domains].flat();
  if (!list.length || list.length > 2 || list.some((d) => normalizeDomain(d) !== d)) throw new Error("Invalid company domain.");
  const company = list.length === 1 ? `company.domain = "${list[0]}"` : `(${list.map((d) => `company.domain = "${d}"`).join(" or ")})`;
  const roles = `job_title contains (${KEYWORDS.map((k) => `"${k}"`).join(", ")})`;
  const year = "today() - interval 12 months";
  const here = `clay.filter_to_companies((${list.map((d) => `"${d}"`).join(", ")}))`;
  return {
    current: `select from people where ${here} and experiences.any(is_current = true and ${company} and ${roles})`,
    // Left the company, not just a post inside it.
    departures: `select from people where experiences.any(is_current = false and ${company} and ${roles} and end_date >= ${year}) and not experiences.any(is_current = true and ${company})`,
    // New to the company: no earlier post there. The others moved internally.
    arrivals: `select from people where ${here} and experiences.any(is_current = true and ${company} and ${roles} and start_date >= ${year}) and not experiences.any(is_current = false and ${company}) and not experiences.any(is_current = true and ${company} and start_date < ${year})`,
  };
}

const month = (value: unknown): string | null => (typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])/.test(value) ? value.slice(0, 7) : null);

function toPerson(raw: any): ClayPerson | null {
  if (!Number.isSafeInteger(raw?.clay_profile_id)) return null;
  const name = String(raw.name || [raw.first_name, raw.last_name].filter(Boolean).join(" ")).trim().slice(0, 200);
  if (!name) return null;
  return {
    profileId: raw.clay_profile_id,
    name,
    linkedinUrl: typeof raw.linkedin_url === "string" ? raw.linkedin_url : "",
    experiences: (Array.isArray(raw.matched_experiences) ? raw.matched_experiences : []).map((e: any) => ({
      domain: String(e?.company_domain ?? "").toLowerCase(),
      current: e?.is_current === true,
      title: String(e?.title ?? "").trim().slice(0, 300),
      start: month(e?.start_date),
      end: month(e?.end_date),
    })),
  };
}

export type ClayDeps = { apiKey: string; fetch?: typeof fetch; sleep?: (ms: number, signal?: AbortSignal) => Promise<unknown> };

export function createClaySearch({ apiKey, fetch: fetchImpl = fetch, sleep = (ms, signal) => wait(ms, undefined, { signal }) }: ClayDeps): { search: PeopleSearch } {
  async function post(path: string, body: object, signal?: AbortSignal): Promise<any> {
    for (let attempt = 0; ; attempt++) {
      const timeout = AbortSignal.timeout(TIMEOUT_MS);
      let res: Response;
      try {
        res = await fetchImpl(`${BASE}${path}`, {
          method: "POST",
          headers: { "clay-api-key": apiKey, "content-type": "application/json" },
          body: JSON.stringify(body),
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
        if (res.ok) return await res.json();
      } catch {
        throw new ClayError("unavailable", "Clay could not be reached.");
      }
      if (res.status === 402) throw new ClayError("quota", "The Clay search quota is used up.");
      if (res.status === 401 || res.status === 403) throw new ClayError("auth", "Clay refused the API key.");
      // Only a rate-limited call is safe to repeat: any other failure may have consumed the page.
      if (res.status !== 429 || attempt >= MAX_429_RETRIES || signal?.aborted) throw new ClayError("unavailable", `Clay answered ${res.status}.`);
      const after = Number(res.headers.get("retry-after"));
      try {
        await sleep(Math.min(MAX_WAIT_MS, after > 0 ? after * 1000 : 2000 * 2 ** attempt), signal);
      } catch {
        throw new ClayError("unavailable", "Clay took too long.");
      }
    }
  }

  return {
    async search(query, cap, signal) {
      const created = await post("/search/query-mode", { query }, signal);
      if (typeof created?.search_id !== "string") throw new ClayError("unavailable", "Clay did not open the search.");
      const path = `/search/query-mode/${encodeURIComponent(created.search_id)}/run`;
      const people: ClayPerson[] = [];
      let received = 0;
      while (received < cap) {
        const page = await post(path, { limit: Math.min(PAGE, cap - received) }, signal);
        if (!Array.isArray(page?.data) || typeof page.has_more !== "boolean" || (page.has_more && !page.data.length)) {
          throw new ClayError("unavailable", "Clay sent an unexpected answer.");
        }
        received += page.data.length;
        for (const raw of page.data) {
          const person = toPerson(raw);
          if (person) people.push(person);
        }
        if (!page.has_more) return { people, complete: true };
      }
      return { people, complete: false };
    },
  };
}
