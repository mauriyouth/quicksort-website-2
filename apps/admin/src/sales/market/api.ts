import { useCallback, useEffect, useMemo, useRef } from "react";
import { useSession } from "@clerk/react";
import { t } from "@quicksort/i18n";

export type Group = "decider" | "buyer" | "none";
export type Family = "data_ai" | "it" | "purchasing";
export type ReviewReason = "missing" | "duplicate" | "also_left" | "same_role";
export type MarketPerson = {
  id: string;
  name: string;
  title: string;
  linkedin_url: string;
  role_family: Family | null;
  role_group: Group;
  level: "executive" | "director" | "head" | "manager" | "staff";
  start_month: string | null;
  end_month: string | null;
  status: "current" | "left";
  review_reason: ReviewReason | null;
  review_ok: string | null;
  manual_group: Group | null;
  contact_id: string | null;
  suggested_contact_id: string | null;
  last_seen_at: string;
};
export type MarketMove = { id: string; person_id: string; kind: "arrival" | "departure" | "role_change"; title: string; month: string };
export type MarketAccount = {
  domain: string;
  second_domain: string | null;
  watched: boolean;
  last_synced_at: string | null;
  last_error: string | null;
  truncated: boolean;
  refreshing: boolean;
};
export type MarketData = { configured: boolean; account: MarketAccount | null; people: MarketPerson[]; moves: MarketMove[] };

/** What each error code from /api/market means to the person reading it. */
export function marketErrorText(code: string): string {
  switch (code) {
    case "bad_domain": return t("Enter a web domain, such as example.com.");
    case "not_configured": return t("Clay is not connected. Add the Clay API key on the server.");
    case "refreshing": return t("A refresh is already running. Try again in a few minutes.");
    case "quota": return t("The Clay search quota is used up. Saved people stay as they are.");
    case "auth": return t("Clay refused the API key. Check it on the server.");
    case "unavailable": return t("Clay did not answer. Saved people stay as they are.");
    case "already_linked": return t("This person is already a contact.");
    case "not_found": return t("This person or account no longer exists. Reload the page.");
    case "signed_out": return t("Your session has expired. Sign in again.");
    default: return t("The request failed. Try again.");
  }
}

/** Client for /api/market, authenticated with the Clerk session's Supabase token. */
export function useMarketApi() {
  const { session } = useSession();
  const sessionRef = useRef(session);
  useEffect(() => { sessionRef.current = session; }, [session]);
  const request = useCallback(async <T,>(query: string, body?: object): Promise<T> => {
    const token = await sessionRef.current?.getToken({ template: "supabase" });
    if (!token) throw new Error(marketErrorText("signed_out"));
    let result: { code?: string };
    let ok = false;
    try {
      const response = await fetch(`/api/market${query}`, {
        method: body ? "POST" : "GET",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      ok = response.ok;
      result = await response.json();
    } catch {
      throw new Error(marketErrorText("failed"));
    }
    if (!ok) throw new Error(marketErrorText(result.code ?? "failed"));
    return result as T;
  }, []);
  return useMemo(() => ({
    load: (clientId: string) => request<MarketData>(`?client=${encodeURIComponent(clientId)}`),
    run: (body: { action: string } & Record<string, unknown>) => request<object>("", body),
  }), [request]);
}
