import { createHash } from "node:crypto";
import { classifyTitle, normalizeText, type RoleFamily, type RoleGroup, type RoleLevel } from "./classify.ts";
import { ClayError, queriesFor, type ClayExperience, type ClayPerson, type PeopleSearch, type SearchResult } from "./clay.ts";

export type PersonStatus = "current" | "left";
export type ReviewReason = "missing" | "duplicate" | "also_left" | "same_role";
export type MoveKind = "arrival" | "departure" | "role_change";

/** What a sync writes. The user's own columns (manual_group, contact_id, review_ok) are never here. */
export type PersonRow = {
  clay_profile_id: number;
  name: string;
  title: string;
  linkedin_url: string;
  linkedin_key: string | null;
  role_family: RoleFamily | null;
  role_group: RoleGroup;
  level: RoleLevel;
  start_month: string | null;
  end_month: string | null;
  status: PersonStatus;
  review_reason: ReviewReason | null;
  last_seen_at: string;
};
export type StoredPerson = PersonRow & { id: string };
export type MoveRow = { clay_profile_id: number; kind: MoveKind; title: string; month: string };
export type Fetched = { current: SearchResult; departures: SearchResult; arrivals: SearchResult };
export type SyncPlan = {
  /** Same LinkedIn address under a new Clay id: the stored person takes the new id. */
  rekey: { id: string; clay_profile_id: number }[];
  people: PersonRow[];
  moves: MoveRow[];
  truncated: boolean;
};

const MAX_RESULTS = 3000;
const ACCOUNT_BUDGET_MS = 90_000;
export const LOCK_MS = 5 * 60_000;

/** Canonical public LinkedIn profile address, or "" for anything else. */
export function linkedinUrl(value: string): string {
  const slug = /^https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/in\/([^/?#\s]+)/i.exec(value.trim())?.[1];
  if (!slug) return "";
  let clean = slug;
  try { clean = decodeURIComponent(slug); } catch { /* keep the raw slug */ }
  return `https://www.linkedin.com/in/${encodeURIComponent(clean.toLowerCase())}`;
}
/** Stable key for a LinkedIn address: lets a removed person stay out without keeping the address. */
export function linkedinKey(value: string): string | null {
  const url = linkedinUrl(value);
  return url ? createHash("sha256").update(url).digest("hex") : null;
}

/** First day of the month `months` before `now`. */
export function monthsAgo(now: Date, months: number): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, 1)).toISOString().slice(0, 10);
}
const day = (month: string | null) => (month ? `${month}-01` : null);

const GROUP_RANK: Record<RoleGroup, number> = { decider: 2, buyer: 1, none: 0 };

/** The experience that says most about the person: their leading post, then the latest one. */
function mainPost(person: ClayPerson, domains: string[], current: boolean): { post: ClayExperience; role: ReturnType<typeof classifyTitle> } | null {
  const date = (e: ClayExperience) => (current ? e.start : e.end) ?? "";
  const posts = person.experiences
    .filter((e) => e.current === current && domains.includes(e.domain) && e.title)
    .map((post) => ({ post, role: classifyTitle(post.title) }))
    .sort((a, b) => {
      const rank = GROUP_RANK[b.role.group] - GROUP_RANK[a.role.group];
      const recent = date(b.post).localeCompare(date(a.post));
      return current ? rank || recent : recent || rank;
    });
  return posts[0] ?? null;
}

/**
 * Turns three searches into rows to write. Pure, so every rule is testable.
 * Only called when all three searches answered.
 */
export function planSync({ domains, fetched, stored, now }: { domains: string[]; fetched: Fetched; stored: StoredPerson[]; now: Date }): SyncPlan {
  const seen = now.toISOString();
  const since = monthsAgo(now, 12);
  const byId = new Map(stored.map((p) => [p.clay_profile_id, p]));
  const byKey = new Map(stored.filter((p) => p.linkedin_key).map((p) => [p.linkedin_key as string, p]));
  const rekey: SyncPlan["rekey"] = [];
  const rows = new Map<number, PersonRow>();
  const keys = new Set<string>();
  const soleRoles = new Map<number, string>();
  const moves: MoveRow[] = [];
  const matched = new Set<string>();

  const add = (person: ClayPerson, status: PersonStatus): PersonRow | null => {
    const main = mainPost(person, domains, status === "current");
    if (!main || rows.has(person.profileId)) return null;
    const { post, role } = main;
    if (status === "left" && (!post.end || `${post.end}-01` < since)) return null;
    const key = linkedinKey(person.linkedinUrl);
    if (key && keys.has(key)) return null;
    let known = byId.get(person.profileId);
    if (!known && key) {
      known = byKey.get(key);
      // Only when the old id is not also in these results under another row.
      if (known && !matched.has(known.id)) rekey.push({ id: known.id, clay_profile_id: person.profileId });
      else known = undefined;
    }
    const wanted = status === "current" ? role.group !== "none" : role.group === "decider";
    if (!wanted && !known) return null;
    if (known) matched.add(known.id);
    if (key) keys.add(key);
    const row: PersonRow = {
      clay_profile_id: person.profileId,
      name: person.name,
      title: post.title,
      linkedin_url: linkedinUrl(person.linkedinUrl),
      linkedin_key: key,
      role_family: role.family,
      role_group: role.group,
      level: role.level,
      start_month: day(post.start),
      end_month: status === "left" ? day(post.end) : null,
      status,
      review_reason: null,
      last_seen_at: seen,
    };
    rows.set(row.clay_profile_id, row);
    if (status === "current" && role.soleRole) soleRoles.set(row.clay_profile_id, role.soleRole);
    return row;
  };

  const arrived = new Set(fetched.arrivals.people.map((p) => p.profileId));
  // People Clay already knows by id go first, so a duplicate profile cannot take their place.
  const knownFirst = (a: ClayPerson, b: ClayPerson) => Number(byId.has(b.profileId)) - Number(byId.has(a.profileId));
  for (const person of [...fetched.current.people].sort(knownFirst)) {
    const row = add(person, "current");
    if (!row || row.role_group === "none" || !row.start_month || row.start_month < since || row.start_month > seen.slice(0, 10)) continue;
    // Without the full arrivals list, an arrival and an internal move look the same.
    if (arrived.has(person.profileId)) moves.push({ clay_profile_id: row.clay_profile_id, kind: "arrival", title: row.title, month: row.start_month });
    else if (fetched.arrivals.complete) moves.push({ clay_profile_id: row.clay_profile_id, kind: "role_change", title: row.title, month: row.start_month });
  }
  for (const person of [...fetched.departures.people].sort(knownFirst)) {
    const row = add(person, "left");
    if (row?.end_month) moves.push({ clay_profile_id: row.clay_profile_id, kind: "departure", title: row.title, month: row.end_month });
  }

  const current = [...rows.values()].filter((r) => r.status === "current" && r.role_group !== "none");
  const groups = <K,>(list: PersonRow[], of: (r: PersonRow) => K | undefined) => {
    const map = new Map<K, PersonRow[]>();
    for (const r of list) { const k = of(r); if (k !== undefined) map.set(k, [...(map.get(k) ?? []), r]); }
    return map;
  };
  // Strongest reason last, so it wins.
  for (const same of groups(current, (r) => soleRoles.get(r.clay_profile_id)).values()) if (same.length > 1) for (const r of same) r.review_reason = "same_role";
  const leaverNames = new Set([...rows.values()].filter((r) => r.status === "left").map((r) => normalizeText(r.name)));
  for (const r of current) if (leaverNames.has(normalizeText(r.name))) r.review_reason = "also_left";
  for (const same of groups(current, (r) => normalizeText(r.name)).values()) if (same.length > 1) for (const r of same) r.review_reason = "duplicate";

  // Absent from complete searches: ask, never assume they left.
  if (fetched.current.complete && fetched.departures.complete) {
    for (const p of stored) {
      if (p.status !== "current" || matched.has(p.id)) continue;
      const { id: _id, ...row } = p;
      rows.set(p.clay_profile_id, { ...row, review_reason: "missing" });
    }
  }
  return { rekey, people: [...rows.values()], moves, truncated: !fetched.current.complete || !fetched.departures.complete || !fetched.arrivals.complete };
}

export type SyncErrorCode = "quota" | "auth" | "unavailable" | "failed";
export interface MarketStore {
  tryLock(clientId: string, untilIso: string, nowIso: string): Promise<{ domains: string[] } | null>;
  people(clientId: string): Promise<StoredPerson[]>;
  apply(clientId: string, plan: SyncPlan): Promise<void>;
  purge(now: Date, clientId?: string): Promise<void>;
  release(clientId: string, result: { syncedAt?: string; truncated?: boolean; error: SyncErrorCode | null }): Promise<void>;
  due(beforeIso: string, retryBeforeIso: string, limit: number): Promise<string[]>;
}
export type SyncResult = { status: "ok" | "locked"; people: number; moves: number; truncated: boolean };
export type SyncDeps = { store: MarketStore; search: PeopleSearch; now: () => Date };

/** Refreshes one account. Nothing is written unless every search answered. */
export async function syncAccount(clientId: string, { store, search, now }: SyncDeps): Promise<SyncResult> {
  const startedAt = now();
  const account = await store.tryLock(clientId, new Date(startedAt.getTime() + LOCK_MS).toISOString(), startedAt.toISOString());
  if (!account) return { status: "locked", people: 0, moves: 0, truncated: false };
  let outcome: Parameters<MarketStore["release"]>[1] = { error: "failed" };
  try {
    const signal = AbortSignal.timeout(ACCOUNT_BUDGET_MS);
    const queries = queriesFor(account.domains);
    const current = await search(queries.current, MAX_RESULTS, signal);
    const departures = await search(queries.departures, MAX_RESULTS, signal);
    const arrivals = await search(queries.arrivals, MAX_RESULTS, signal);
    const plan = planSync({ domains: account.domains, fetched: { current, departures, arrivals }, stored: await store.people(clientId), now: startedAt });
    await store.apply(clientId, plan);
    await store.purge(startedAt, clientId);
    outcome = { syncedAt: startedAt.toISOString(), truncated: plan.truncated, error: null };
    return { status: "ok", people: plan.people.length, moves: plan.moves.length, truncated: plan.truncated };
  } catch (error) {
    outcome = { error: error instanceof ClayError ? error.code : "failed" };
    throw error;
  } finally {
    await store.release(clientId, outcome);
  }
}

const DAY = 86_400_000;
const PER_RUN = 5;
const RUN_BUDGET_MS = 180_000;
export type CycleResult = { refreshed: number; failed: number; stopped: "quota" | "auth" | "time" | null };

/** Daily pass: a few accounts at a time, each about once a week. */
export async function runMarketCycle(deps: SyncDeps): Promise<CycleResult> {
  const { store, now } = deps;
  const start = now();
  const result: CycleResult = { refreshed: 0, failed: 0, stopped: null };
  // Retention applies to every account, watched or not.
  await store.purge(start);
  // 6.5 days keeps the weekly rhythm although the cron never fires at the exact same second.
  const due = await store.due(new Date(start.getTime() - 6.5 * DAY).toISOString(), new Date(start.getTime() - 20 * 3_600_000).toISOString(), PER_RUN);
  for (const clientId of due) {
    if (now().getTime() - start.getTime() > RUN_BUDGET_MS) { result.stopped = "time"; break; }
    try {
      if ((await syncAccount(clientId, deps)).status === "ok") result.refreshed++;
    } catch (error) {
      result.failed++;
      console.error("Account map refresh failed:", error instanceof ClayError ? error.code : error);
      // Every other account would fail the same way.
      if (error instanceof ClayError && (error.code === "quota" || error.code === "auth")) { result.stopped = error.code; break; }
    }
  }
  return result;
}
