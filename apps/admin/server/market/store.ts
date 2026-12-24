import type { SupabaseClient } from "@supabase/supabase-js";
import { monthsAgo, type MarketStore, type StoredPerson } from "./sync.ts";

const PAGE = 1000;
const PERSON_COLUMNS = "id, clay_profile_id, name, title, linkedin_url, linkedin_key, role_family, role_group, level, start_month, end_month, status, review_reason, last_seen_at";

function check(error: { message: string } | null, what: string): void {
  if (error) throw new Error(`Market store: ${what} failed: ${error.message}`);
}

/** Reads every row of a query, past PostgREST's 1000-row page. */
export async function allRows<T>(query: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>, what: string): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query(from, from + PAGE - 1);
    check(error, what);
    const page = (data ?? []) as T[];
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}

export function createSupabaseMarketStore(client: SupabaseClient): MarketStore {
  return {
    async tryLock(clientId, untilIso, nowIso) {
      const { data, error } = await client.from("market_accounts")
        .update({ locked_until: untilIso, last_attempt_at: nowIso })
        .eq("client_id", clientId)
        .or(`locked_until.is.null,locked_until.lt."${nowIso}"`)
        .select("domain, second_domain");
      check(error, "lock account");
      return data?.[0] ? { domains: [data[0].domain, data[0].second_domain].filter(Boolean) as string[] } : null;
    },
    async people(clientId) {
      return allRows<StoredPerson>((from, to) =>
        client.from("market_people").select(PERSON_COLUMNS).eq("client_id", clientId).order("id").range(from, to), "read people");
    },
    async apply(clientId, plan) {
      const { rekey, people, moves } = plan;
      const { error } = await client.rpc("market_apply_sync", { p_client: clientId, p_plan: { rekey, people, moves } });
      check(error, "write refresh");
    },
    async purge(now, clientId) {
      const cutoff = monthsAgo(now, 12);
      for (const column of ["end_month", "last_seen_at"]) {
        let query = client.from("market_people").delete().lt(column, cutoff);
        if (clientId) query = query.eq("client_id", clientId);
        check((await query).error, "delete expired people");
      }
    },
    async release(clientId, { syncedAt, truncated, error: code }) {
      const { error } = await client.from("market_accounts").update({
        locked_until: null, last_error: code,
        ...(syncedAt ? { last_synced_at: syncedAt, truncated: truncated ?? false } : {}),
      }).eq("client_id", clientId);
      check(error, "release account");
    },
    async due(beforeIso, retryBeforeIso, limit) {
      const { data, error } = await client.from("market_accounts").select("client_id")
        .eq("watched", true)
        .or(`last_synced_at.is.null,last_synced_at.lt."${beforeIso}"`)
        .or(`last_attempt_at.is.null,last_attempt_at.lt."${retryBeforeIso}"`)
        .order("last_attempt_at", { ascending: true, nullsFirst: true })
        .limit(limit);
      check(error, "list due accounts");
      return (data ?? []).map((r) => r.client_id as string);
    },
  };
}
