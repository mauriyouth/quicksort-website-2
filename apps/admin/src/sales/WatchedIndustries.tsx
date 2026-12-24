import { useEffect, useState } from "react";
import { Badge } from "@quicksort-sas/ui";
import { errorMessage } from "@quicksort/hr-db";
import { t, tn } from "@quicksort/i18n";
import { loadWatchedAccounts, type WatchedAccount } from "../WatchedAccountsPanel";

type IndustryGroup = {
  industry: string;
  accounts: WatchedAccount[];
  deciders: number;
  moves: number;
  toReview: number;
};

const movesOf = (a: WatchedAccount) => a.moves.arrival + a.moves.departure + a.moves.role_change;

/** Watched accounts by industry, most accounts first; clients without one come last. */
export function groupByIndustry(accounts: WatchedAccount[]): IndustryGroup[] {
  const groups = new Map<string, WatchedAccount[]>();
  for (const a of accounts) groups.set(a.industry, [...(groups.get(a.industry) ?? []), a]);
  return [...groups]
    .map(([industry, list]) => ({
      industry,
      accounts: [...list].sort((a, b) => movesOf(b) - movesOf(a) || a.name.localeCompare(b.name)),
      deciders: list.reduce((sum, a) => sum + a.deciders, 0),
      moves: list.reduce((sum, a) => sum + movesOf(a), 0),
      toReview: list.reduce((sum, a) => sum + a.toReview, 0),
    }))
    .sort((a, b) =>
      Number(!a.industry) - Number(!b.industry) ||
      b.accounts.length - a.accounts.length ||
      a.industry.localeCompare(b.industry));
}

/**
 * Sales dashboard: the accounts watched from a client's Market tab, summed
 * per industry — how many, who decides there, and what moved in 90 days.
 */
export function WatchedIndustries({ onOpenClient }: { onOpenClient: (clientId: string) => void }) {
  const [accounts, setAccounts] = useState<WatchedAccount[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    loadWatchedAccounts()
      .then((rows) => !cancelled && setAccounts(rows))
      .catch((e) => !cancelled && setError(t("Unavailable: {error}", { error: errorMessage(e) })));
    return () => { cancelled = true; };
  }, []);

  if (!accounts) return <p className="muted small-text">{error || t("Loading…")}</p>;
  if (!accounts.length) {
    return <p className="muted small-text">{t("No account is watched yet. Open a client, then its Market tab, to watch who decides there.")}</p>;
  }
  const groups = groupByIndustry(accounts);
  return (
    <>
      <p className="muted small-text m-0">
        {tn(accounts.length, "{count} account", "{count} accounts")}
        {" · "}
        {tn(groups.filter((g) => g.industry).length, "{count} industry", "{count} industries")}
      </p>
      <ul className="m-0 flex list-none flex-col p-0" aria-label={t("Watched accounts by industry")}>
        {groups.map((g) => (
          <li
            key={g.industry || "none"}
            className="grid grid-cols-[minmax(0,14rem)_minmax(0,1fr)] gap-x-6 gap-y-2 border-t border-border py-3 first:border-t-0 max-md:grid-cols-1"
          >
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="flex items-baseline gap-2">
                <span className="truncate font-medium">{g.industry || t("No industry")}</span>
                <span className="num text-muted-foreground">{g.accounts.length}</span>
              </span>
              <span className="muted small-text">
                {tn(g.deciders, "{count} decision-maker", "{count} decision-makers")}
                {" · "}
                {tn(g.moves, "{count} move in 90 days", "{count} moves in 90 days")}
              </span>
              {g.toReview > 0 && (
                <span>
                  <Badge variant="warning">{tn(g.toReview, "{count} to review", "{count} to review")}</Badge>
                </span>
              )}
            </div>
            <div className="flex min-w-0 flex-wrap content-start items-center gap-1.5">
              {g.accounts.map((a) => (
                <button
                  key={a.clientId}
                  type="button"
                  onClick={() => onOpenClient(a.clientId)}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-border bg-transparent px-2 py-1 text-sm hover:bg-muted/50"
                  title={movesOf(a) ? `${a.domain} · ${tn(movesOf(a), "{count} move in 90 days", "{count} moves in 90 days")}` : a.domain}
                >
                  <span className="truncate">{a.name}</span>
                  {movesOf(a) > 0 && (
                    <span className="num text-xs text-muted-foreground">
                      <span aria-hidden>{movesOf(a)}</span>
                      <span className="sr-only">{tn(movesOf(a), "{count} move in 90 days", "{count} moves in 90 days")}</span>
                    </span>
                  )}
                  {a.failed && <span className="size-1.5 shrink-0 rounded-full bg-destructive" aria-label={t("Refresh failed")} />}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
