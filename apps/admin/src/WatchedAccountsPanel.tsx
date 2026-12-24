import { useEffect, useState } from "react";
import { ArrowDownRight, ArrowRightLeft, ArrowUpRight, ChevronRight } from "lucide-react";
import { Badge, Tabs, TabsList, TabsTrigger } from "@quicksort-sas/ui";
import type { SupabaseClient } from "@supabase/supabase-js";
import { db, errorMessage } from "@quicksort/hr-db";
import { formatDate, t, tn } from "@quicksort/i18n";

// The market tables are not in the generated types yet.
const untyped = () => db() as unknown as SupabaseClient;

/** Moves older than this do not count as news on the overview. */
const RECENT_DAYS = 90;

type Group = "decider" | "buyer" | "none";
type MoveKind = "arrival" | "departure" | "role_change";
type PersonRow = {
  id: string;
  client_id: string;
  name: string;
  status: "current" | "left";
  role_group: Group;
  manual_group: Group | null;
  review_reason: string | null;
  review_ok: string | null;
};
type MoveRow = { id: string; person_id: string; kind: MoveKind; title: string; month: string };
type AccountRow = {
  client_id: string;
  domain: string;
  last_synced_at: string | null;
  last_error: string | null;
  sales_clients: { name: string; industry: string } | null;
};
export type WatchedAccount = {
  clientId: string;
  name: string;
  industry: string;
  domain: string;
  lastSyncedAt: string | null;
  failed: boolean;
  deciders: number;
  toReview: number;
  moves: Record<MoveKind, number>;
  latest: { name: string; kind: MoveKind; title: string; month: string } | null;
};

const MOVE_META: Record<MoveKind, { label: string; icon: typeof ArrowUpRight }> = {
  arrival: { label: t("Arrived"), icon: ArrowDownRight },
  departure: { label: t("Left||company"), icon: ArrowUpRight },
  role_change: { label: t("Changed role"), icon: ArrowRightLeft },
};

// Same reading as the client's account map (sales/market/AccountMap.tsx).
const groupOf = (p: PersonRow): Group => p.manual_group ?? p.role_group;
const needsReview = (p: PersonRow) =>
  p.status === "current" && groupOf(p) !== "none" && !!p.review_reason && p.review_reason !== p.review_ok;

async function pages<T>(query: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const size = 1000;
  const rows: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await query(from, from + size - 1);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as T[];
    rows.push(...page);
    if (page.length < size) return rows;
  }
}

/** Watched accounts with their decision-makers and recent moves, busiest first. */
export async function loadWatchedAccounts(now = new Date()): Promise<WatchedAccount[]> {
  const accounts = await pages<AccountRow>((from, to) =>
    untyped().from("market_accounts")
      .select("client_id, domain, last_synced_at, last_error, sales_clients(name, industry)")
      .eq("watched", true).order("client_id").range(from, to));
  if (!accounts.length) return [];
  const ids = accounts.map((a) => a.client_id);
  const since = new Date(now.getTime() - RECENT_DAYS * 86400000).toISOString().slice(0, 10);
  const [people, moves] = await Promise.all([
    pages<PersonRow>((from, to) =>
      untyped().from("market_people")
        .select("id, client_id, name, status, role_group, manual_group, review_reason, review_ok")
        .in("client_id", ids).order("id").range(from, to)),
    pages<MoveRow>((from, to) =>
      untyped().from("market_moves")
        .select("id, person_id, kind, title, month, market_people!inner(client_id)")
        .in("market_people.client_id", ids).gte("month", since)
        .order("month", { ascending: false }).order("id").range(from, to)),
  ]);
  const byId = new Map(people.map((p) => [p.id, p]));
  return accounts
    .map((a): WatchedAccount => {
      const own = people.filter((p) => p.client_id === a.client_id);
      // Moves of decision-makers only, as on the account map; newest first.
      const ownMoves = moves.filter((m) => {
        const p = byId.get(m.person_id);
        return p?.client_id === a.client_id && groupOf(p) === "decider";
      });
      const first = ownMoves[0];
      return {
        clientId: a.client_id,
        name: a.sales_clients?.name ?? a.domain,
        industry: a.sales_clients?.industry.trim() ?? "",
        domain: a.domain,
        lastSyncedAt: a.last_synced_at,
        failed: !!a.last_error,
        deciders: own.filter((p) => p.status === "current" && groupOf(p) === "decider").length,
        toReview: own.filter(needsReview).length,
        moves: {
          arrival: ownMoves.filter((m) => m.kind === "arrival").length,
          departure: ownMoves.filter((m) => m.kind === "departure").length,
          role_change: ownMoves.filter((m) => m.kind === "role_change").length,
        },
        latest: first ? { name: byId.get(first.person_id)!.name, kind: first.kind, title: first.title, month: first.month } : null,
      };
    })
    .sort((a, b) =>
      (b.latest?.month ?? "").localeCompare(a.latest?.month ?? "") ||
      b.toReview - a.toReview ||
      a.name.localeCompare(b.name));
}

const totalMoves = (a: WatchedAccount) => a.moves.arrival + a.moves.departure + a.moves.role_change;

const ALL = "all";
const NO_INDUSTRY = "none";
/** The industries in use, most accounts first; clients without one come last. */
function industryTabs(accounts: WatchedAccount[]): { value: string; label: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const a of accounts) counts.set(a.industry, (counts.get(a.industry) ?? 0) + 1);
  const named = [...counts].filter(([name]) => name)
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
    .map(([name, count]) => ({ value: `industry:${name}`, label: name, count }));
  const none = counts.get("") ?? 0;
  return [
    { value: ALL, label: t("All||accounts"), count: accounts.length },
    ...named,
    ...(none && named.length ? [{ value: NO_INDUSTRY, label: t("No industry"), count: none }] : []),
  ];
}
const inTab = (a: WatchedAccount, tab: string) =>
  tab === ALL || (tab === NO_INDUSTRY ? !a.industry : tab === `industry:${a.industry}`);

/**
 * Overview panel: every account watched from its client's Market tab, with
 * who decides there and who arrived, left or changed role lately.
 */
export function WatchedAccountsPanel({ headingId, onOpenClient }: { headingId: string; onOpenClient: (clientId: string) => void }) {
  const [accounts, setAccounts] = useState<WatchedAccount[] | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState(ALL);
  useEffect(() => {
    let cancelled = false;
    loadWatchedAccounts()
      .then((rows) => !cancelled && setAccounts(rows))
      .catch((e) => !cancelled && setError(t("Unavailable: {error}", { error: errorMessage(e) })));
    return () => { cancelled = true; };
  }, []);

  const tabs = accounts ? industryTabs(accounts) : [];
  const current = tabs.some((x) => x.value === tab) ? tab : ALL;
  const shown = accounts?.filter((a) => inTab(a, current)) ?? [];
  const moving = shown.filter((a) => totalMoves(a) > 0).length;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={headingId} className="m-0">{t("Watched accounts")}</h2>
        {shown.length > 0 && (
          <span className="muted small-text">
            {tn(shown.length, "{count} account", "{count} accounts")}
            {" · "}
            {tn(moving, "{count} with moves in the last 90 days", "{count} with moves in the last 90 days")}
          </span>
        )}
      </div>
      {!accounts ? (
        <p className="muted small-text">{error || t("Loading…")}</p>
      ) : !accounts.length ? (
        <p className="muted small-text">{t("No account is watched yet. Open a client, then its Market tab, to watch who decides there.")}</p>
      ) : (
        <>
        {tabs.length > 2 && (
          <Tabs value={current} onValueChange={setTab} className="mb-2">
            <TabsList variant="line" aria-label={t("Industries")} className="h-10 w-full justify-start gap-5 overflow-x-auto border-b border-border">
              {tabs.map((x) => (
                <TabsTrigger key={x.value} value={x.value} className="flex-none group-data-horizontal/tabs:after:bottom-0">
                  {x.label} <span className="muted tabular-nums">{x.count}</span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}
        <ul className="m-0 flex list-none flex-col p-0" aria-labelledby={headingId}>
          {shown.map((a) => {
            const Latest = a.latest ? MOVE_META[a.latest.kind].icon : null;
            return (
              <li key={a.clientId} className="border-t border-border first:border-t-0">
                <button
                  type="button"
                  className="-mx-2 grid w-[calc(100%+1rem)] grid-cols-[minmax(0,1fr)_minmax(0,1.8fr)_minmax(0,11rem)_1rem] items-center gap-4 rounded-md bg-transparent px-2 py-3 text-left hover:bg-muted/50 max-md:grid-cols-[minmax(0,1fr)_auto_1rem]"
                  onClick={() => onOpenClient(a.clientId)}
                >
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate font-medium">{a.name}</span>
                    <span className="muted small-text truncate">
                      {tn(a.deciders, "{count} decision-maker", "{count} decision-makers")}
                      {!a.lastSyncedAt && ` · ${t("never updated")}`}
                    </span>
                  </span>
                  <span className="flex min-w-0 flex-col gap-0.5 max-md:hidden">
                    {a.latest && Latest ? (
                      <>
                        <span className="flex min-w-0 items-center gap-1.5 text-sm">
                          <Latest size={14} aria-hidden className="shrink-0" />
                          <span className="truncate">
                            {a.latest.name} · {MOVE_META[a.latest.kind].label.toLocaleLowerCase()}
                            {a.latest.title && ` · ${a.latest.title}`}
                          </span>
                        </span>
                        <span className="muted small-text">
                          {formatDate(a.latest.month, { month: "short", year: "numeric" })}
                          {totalMoves(a) > 1 && ` · ${tn(totalMoves(a) - 1, "{count} other move", "{count} other moves")}`}
                        </span>
                      </>
                    ) : (
                      <span className="muted small-text">{t("No move in the last 90 days")}</span>
                    )}
                  </span>
                  <span className="flex flex-wrap items-center justify-end gap-1.5">
                    {a.toReview > 0 && <Badge variant="warning">{tn(a.toReview, "{count} to review", "{count} to review")}</Badge>}
                    {a.failed && <Badge variant="destructive">{t("Refresh failed")}</Badge>}
                  </span>
                  <ChevronRight size={16} aria-hidden className="text-muted-foreground" />
                </button>
              </li>
            );
          })}
        </ul>
        </>
      )}
    </>
  );
}
