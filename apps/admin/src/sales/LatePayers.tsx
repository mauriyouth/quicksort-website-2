import { useEffect, useState } from "react";
import { Badge, Button, Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemTitle } from "@quicksort-sas/ui";
import { ArrowUpRight } from "lucide-react";
import { t, tn } from "@quicksort/i18n";
import { useInvoicingApi } from "./invoicing/api";
import { money } from "./invoicing/format";
import type { ClientReceivable, FinanceSummary } from "../ops/finance/types";

/**
 * Sales dashboard, Needs attention: clients with invoices past due, most
 * overdue money first. Worth knowing before pitching them more work. The
 * full aged view lives in Operations → Finance.
 */
export function LatePayers({ onOpenClient, limit = 5 }: { onOpenClient: (id: string) => void; limit?: number }) {
  const api = useInvoicingApi();
  const [late, setLate] = useState<ClientReceivable[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    api.get<FinanceSummary>({ resource: "finance" })
      .then((s) => !cancelled && setLate(s.receivables.clients.filter((c) => c.overdueTtc > 0)))
      // The dashboard works without it: no list rather than an error.
      .catch(() => !cancelled && setLate([]));
    return () => { cancelled = true; };
  }, [api]);
  if (!late?.length) return null;
  return (
    <div className="mt-2 flex flex-col gap-2">
      <h3 className="label-mono pt-2">{t("Late payers")}</h3>
      <ItemGroup aria-label={t("Late payers")}>
        {late.slice(0, limit).map((c) => (
          <Item key={c.clientId ?? "none"} variant="outline" size="sm">
            <ItemContent className="min-w-0">
              <ItemTitle>{c.name || t("No client")}</ItemTitle>
              <ItemDescription className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>
                  {t("{amount} incl. VAT overdue", { amount: money(c.overdueTtc) })}
                  {c.via.length > 0 && ` · ${t("via {names}", { names: c.via.map((v) => v.name).join(", ") })}`}
                </span>
                <Badge variant={c.daysLate > 60 ? "destructive" : "warning"}>{tn(c.daysLate, "{count} day late", "{count} days late")}</Badge>
              </ItemDescription>
            </ItemContent>
            {c.clientId && (
              <ItemActions>
                <Button variant="outline" size="sm" onClick={() => onOpenClient(c.clientId!)}>
                  {t("Open")}
                  <ArrowUpRight data-icon="inline-end" />
                </Button>
              </ItemActions>
            )}
          </Item>
        ))}
      </ItemGroup>
    </div>
  );
}
