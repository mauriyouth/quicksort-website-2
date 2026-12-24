import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, FileClock, HandCoins, ReceiptText, RefreshCw, type LucideIcon } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Stat,
  StatGroup,
  StatLabel,
  StatUnit,
  StatValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@quicksort-sas/ui";
import { formatNumber, t, tn } from "@quicksort/i18n";
import { EmptyState, PageAlerts, PageHeading, linkButton } from "../../ui";
import { useInvoicingApi, errorText } from "../../sales/invoicing/api";
import { useFreelancerInvoicesApi } from "../../sales/freelancer-invoices/api";
import { blockerLabel, dateTime, money, monthLabel, shortDate } from "../../sales/invoicing/format";
import { AGING, type Aging, type FinanceSummary, type Outstanding } from "./types";

const AGING_LABELS: Record<Aging, string> = {
  not_due: t("Not due"),
  late_1_30: t("1–30 days late"),
  late_31_60: t("31–60 days late"),
  late_61_plus: t("Over 60 days late"),
};

/** KPI figure without the currency sign: StatUnit sets the € apart. */
const figure = (value: number) => formatNumber(value || 0, { maximumFractionDigits: 0 });
const UNPAID_INVOICES = "/finance/invoicing/invoices?status=Unpaid&range=all";
const OVERDUE_INVOICES = "/finance/invoicing/invoices?status=Overdue&range=all";
const monthPath = (month: string) => `/finance/invoicing/${month.replace("-", "/")}`;

/**
 * Operations → Finance: the cash side of the business. What was invoiced
 * this month, what is ready to invoice, what clients owe (aged, by end
 * client) and which freelancer bills are waiting to be paid. Invoices and
 * payments come from the local copy; Invoicing's Refresh pulls new ones.
 */
export function Finance() {
  const invoicing = useInvoicingApi();
  const freelancers = useFreelancerInvoicesApi();
  const [summary, setSummary] = useState<FinanceSummary | null>(null);
  const [bills, setBills] = useState<Outstanding | null>(null);
  const [errors, setErrors] = useState<{ summary?: string; bills?: string }>({});
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const [s, b] = await Promise.allSettled([
      invoicing.get<FinanceSummary>({ resource: "finance" }),
      freelancers.get<Outstanding>({ resource: "outstanding" }),
    ]);
    setSummary(s.status === "fulfilled" ? s.value : null);
    setBills(b.status === "fulfilled" ? b.value : null);
    setErrors({
      summary: s.status === "rejected" ? errorText(s.reason) : undefined,
      bills: b.status === "rejected" ? errorText(b.reason) : undefined,
    });
    setLoading(false);
  }, [invoicing, freelancers]);
  useEffect(() => { void load(); }, [load]);

  const error = [errors.summary, errors.bills].filter(Boolean).join(" · ");
  return (
    <div className="flex flex-col gap-6">
      <PageHeading
        title={t("Overview")}
        action={(
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw data-icon="inline-start" className={loading ? "animate-spin" : undefined} />
            {t("Reload")}
          </Button>
        )}
      >
        {summary?.lastSyncedAt
          ? t("Invoices and payments as of the last Invoicing refresh, {when}.", { when: dateTime(summary.lastSyncedAt) })
          : t("Invoices and payments as of the last Invoicing refresh.")}
      </PageHeading>
      <PageAlerts error={error} />

      <Card>
        <CardContent>
          <StatGroup>
            <Stat pivot>
              <StatValue>{summary ? figure(summary.invoiced.ht) : "—"}<StatUnit>€</StatUnit></StatValue>
              <StatLabel>{summary ? t("Invoiced in {month}, excl. VAT", { month: monthLabel(summary.month) }) : t("Invoiced this month")}</StatLabel>
            </Stat>
            <Stat>
              <StatValue>{summary ? figure(summary.receivables.overdueTtc) : "—"}<StatUnit>€</StatUnit></StatValue>
              <StatLabel>{summary ? t("Overdue incl. VAT, of {total} unpaid", { total: money(summary.receivables.ttc) }) : t("Overdue client invoices incl. VAT")}</StatLabel>
            </Stat>
            <Stat>
              <StatValue>{bills ? figure(bills.toPay.ttcCents / 100) : "—"}<StatUnit>€</StatUnit></StatValue>
              <StatLabel>{bills?.overdue.count ? tn(bills.overdue.count, "Freelancer bills to pay incl. VAT, {count} overdue", "Freelancer bills to pay incl. VAT, {count} overdue") : t("Freelancer bills to pay incl. VAT")}</StatLabel>
            </Stat>
          </StatGroup>
        </CardContent>
      </Card>

      <Panel
        icon={HandCoins}
        title={t("Unpaid client invoices")}
        description={t("Amounts incl. VAT, grouped by end client; invoices billed through an intermediary count for the client they serve.")}
        action={<Link className={linkButton({ variant: "outline", size: "sm" })} to={UNPAID_INVOICES}>{t("All unpaid invoices")}<ArrowUpRight data-icon="inline-end" /></Link>}
      >
        {!summary ? (
          <p className="muted small-text m-0">{loading ? t("Loading…") : errors.summary}</p>
        ) : !summary.receivables.clients.length ? (
          <EmptyState title={t("Nothing unpaid")}>{t("Every validated invoice has been paid.")}</EmptyState>
        ) : (
          <>
            <AgingBar buckets={summary.receivables.buckets} total={summary.receivables.ttc} />
            <Table aria-label={t("Unpaid client invoices")}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Client")}</TableHead>
                  <TableHead className="text-right max-sm:hidden">{t("Not due incl. VAT")}</TableHead>
                  <TableHead className="text-right">{t("Overdue incl. VAT")}</TableHead>
                  <TableHead className="text-right">{t("Total incl. VAT")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {summary.receivables.clients.map((c) => (
                  <TableRow key={c.clientId ?? "none"}>
                    <TableCell className="min-w-0 whitespace-normal">
                      <div className="flex flex-col gap-0.5">
                        {c.clientId ? (
                          <Link to={`/sales/clients/${encodeURIComponent(c.clientId)}`} className="font-medium">{c.name || "—"}</Link>
                        ) : (
                          <span className="font-medium">{t("No client")}</span>
                        )}
                        <span className="muted small-text">
                          {tn(c.count, "{count} invoice", "{count} invoices")}
                          {c.via.length > 0 && ` · ${t("via {names}", { names: c.via.map((v) => v.name).join(", ") })}`}
                        </span>
                        {c.daysLate > 0 && (
                          <span><Badge variant={c.daysLate > 60 ? "destructive" : "warning"}>{tn(c.daysLate, "{count} day late", "{count} days late")}</Badge></span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className={`num text-right max-sm:hidden ${c.buckets.not_due ? "" : "text-muted-foreground"}`}>
                      {c.buckets.not_due ? money(c.buckets.not_due) : "—"}
                    </TableCell>
                    <TableCell className={`num text-right ${c.overdueTtc ? "" : "text-muted-foreground"}`}>
                      {c.overdueTtc ? money(c.overdueTtc) : "—"}
                    </TableCell>
                    <TableCell className="num text-right font-medium">{money(c.ttc)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </>
        )}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          icon={FileClock}
          title={summary ? t("To invoice for {month}", { month: monthLabel(summary.toInvoice.month) }) : t("To invoice")}
          description={t("Consultant-months from validated CRAs, not invoiced yet.")}
          action={summary && <Link className={linkButton({ variant: "outline", size: "sm" })} to={monthPath(summary.toInvoice.month)}>{t("Open")}<ArrowUpRight data-icon="inline-end" /></Link>}
        >
          {!summary ? (
            <p className="muted small-text m-0">{loading ? t("Loading…") : errors.summary}</p>
          ) : (
            <dl className="m-0 flex flex-col">
              <Line label={t("Ready to invoice")} value={summary.toInvoice.ready.count ? `${tn(summary.toInvoice.ready.count, "{count} consultant-month", "{count} consultant-months")} · ${t("{amount} excl. VAT", { amount: money(summary.toInvoice.ready.ht) })}` : t("None")} />
              <Line label={t("Drafted, not validated")} value={summary.toInvoice.drafted ? tn(summary.toInvoice.drafted, "{count} invoice", "{count} invoices") : t("None")} />
              <Line
                label={t("Blocked")}
                value={summary.toInvoice.blocked.count ? tn(summary.toInvoice.blocked.count, "{count} consultant-month", "{count} consultant-months") : t("None")}
              >
                {Object.entries(summary.toInvoice.blocked.blockers).sort(([, a], [, b]) => b - a).map(([b, n]) => (
                  <span key={b} className="muted small-text">{n} · {blockerLabel(b)}</span>
                ))}
              </Line>
              <Line label={t("All drafts, any month")} value={summary.drafts.count ? `${tn(summary.drafts.count, "{count} invoice", "{count} invoices")} · ${t("{amount} excl. VAT", { amount: money(summary.drafts.ht) })}` : t("None")} />
            </dl>
          )}
        </Panel>

        <Panel
          icon={ReceiptText}
          title={t("Freelancer bills")}
          description={t("Bills received and not paid yet, most urgent first. Amounts incl. VAT.")}
          action={<Link className={linkButton({ variant: "outline", size: "sm" })} to="/finance/freelancer-invoices">{t("Open")}<ArrowUpRight data-icon="inline-end" /></Link>}
        >
          {!bills ? (
            <p className="muted small-text m-0">{loading ? t("Loading…") : errors.bills}</p>
          ) : !bills.bills.length ? (
            <EmptyState title={t("Nothing to pay")}>{t("Every freelancer bill has been paid.")}</EmptyState>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <MiniStat label={t("To check")} sum={bills.toCheck} />
                <MiniStat label={t("To pay")} sum={bills.toPay} />
                <MiniStat label={t("Overdue")} sum={bills.overdue} tone={bills.overdue.count ? "destructive" : undefined} />
                <MiniStat label={t("Due within 7 days")} sum={bills.dueSoon} />
              </div>
              <ul className="m-0 flex list-none flex-col p-0" aria-label={t("Freelancer bills")}>
                {bills.bills.slice(0, 8).map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-3 border-t border-border py-2 first:border-t-0">
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate font-medium">{b.name || "—"}</span>
                      <span className="muted small-text truncate">
                        {[b.number, b.periodMonth && monthLabel(b.periodMonth), b.dueDate && t("due {date}", { date: shortDate(b.dueDate) })].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      {b.overdue ? <Badge variant="destructive">{t("Overdue")}</Badge> : b.status === "to_check" ? <Badge variant="secondary">{t("To check")}</Badge> : null}
                      <span className="num">{b.amountTtcCents == null ? "—" : money(b.amountTtcCents / 100)}</span>
                    </span>
                  </li>
                ))}
              </ul>
              {bills.bills.length > 8 && (
                <p className="muted small-text m-0">{tn(bills.bills.length - 8, "{count} more bill", "{count} more bills")}</p>
              )}
            </>
          )}
        </Panel>
      </div>
      <p className="muted small-text m-0">
        <Link to={OVERDUE_INVOICES}>{t("Chase overdue invoices from Invoicing")}</Link>
      </p>
    </div>
  );
}

function Panel({ icon: Icon, title, description, action, children }: {
  icon: LucideIcon; title: string; description?: string; action?: ReactNode; children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-nowrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <CardTitle className="flex items-center gap-2">
            <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
            {title}
          </CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </div>
        {action}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">{children}</CardContent>
    </Card>
  );
}

/** How the unpaid total splits by delay, as one stacked bar with its legend. */
function AgingBar({ buckets, total }: { buckets: Record<Aging, number>; total: number }) {
  const tone: Record<Aging, string> = {
    not_due: "bg-muted-foreground/30",
    late_1_30: "bg-warning/70",
    late_31_60: "bg-warning",
    late_61_plus: "bg-destructive",
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
        {AGING.map((a) => total > 0 && buckets[a] > 0 && (
          <span key={a} className={tone[a]} style={{ width: `${(buckets[a] / total) * 100}%` }} />
        ))}
      </div>
      <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1 p-0 text-sm">
        {AGING.map((a) => (
          <li key={a} className="flex items-center gap-1.5">
            <span className={`size-2 rounded-full ${tone[a]}`} aria-hidden />
            <span className="muted">{AGING_LABELS[a]}</span>
            <span className="num">{money(buckets[a])}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Line({ label, value, children }: { label: string; value: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 border-t border-border py-2.5 first:border-t-0 first:pt-0">
      <div className="flex items-baseline justify-between gap-3">
        <dt className="text-sm">{label}</dt>
        <dd className="m-0 text-right text-sm font-medium">{value}</dd>
      </div>
      {children}
    </div>
  );
}

function MiniStat({ label, sum, tone }: { label: string; sum: { count: number; ttcCents: number }; tone?: "destructive" }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-md border border-border px-3 py-2">
      <span className="label-mono">{label}</span>
      <span className={`num text-lg ${tone === "destructive" ? "text-destructive" : ""}`}>{sum.count}</span>
      <span className="muted small-text num">{money(sum.ttcCents / 100)}</span>
    </div>
  );
}
