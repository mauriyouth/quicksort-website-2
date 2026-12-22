import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowDownRight, ArrowUpRight, ArrowRightLeft, Check, Ellipsis, ExternalLink, RefreshCw } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  Stat,
  StatGroup,
  StatLabel,
  StatValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@quicksort-sas/ui";
import { formatDate, t } from "@quicksort/i18n";
import { EmptyState, PageAlerts } from "../../ui";
import { daysSince, type SalesClient, type SalesContact } from "../data";
import { marketErrorText, useMarketApi, type Family, type Group, type MarketData, type MarketMove, type MarketPerson, type ReviewReason } from "./api";

type View = "decider" | "buyer" | "review" | "none" | "left";

const LEVELS: Record<MarketPerson["level"], string> = {
  executive: t("Executive"),
  director: t("Director"),
  head: t("Head||role level"),
  manager: t("Manager"),
  staff: t("Team member"),
};
const LEVEL_ORDER = ["executive", "director", "head", "manager", "staff"];
const FAMILIES: Record<Family, string> = { data_ai: t("Data & AI"), it: t("IT"), purchasing: t("Purchasing") };
const VIEWS: Record<View, string> = {
  decider: t("Decision-makers"),
  buyer: t("Purchasing contacts"),
  review: t("To review"),
  none: t("Set aside"),
  left: t("Former"),
};
const REASONS: Record<ReviewReason, string> = {
  missing: t("No longer found in these roles. They may have left or changed title."),
  duplicate: t("Two profiles share this name."),
  also_left: t("Another profile with this name left the company."),
  same_role: t("Several people are listed in this same position."),
};
const MOVES: Record<MarketMove["kind"], { label: string; icon: typeof ArrowUpRight }> = {
  arrival: { label: t("Arrived"), icon: ArrowDownRight },
  departure: { label: t("Left||company"), icon: ArrowUpRight },
  role_change: { label: t("Changed role"), icon: ArrowRightLeft },
};

const groupOf = (p: MarketPerson): Group => p.manual_group ?? p.role_group;
const needsReview = (p: MarketPerson) => p.status === "current" && groupOf(p) !== "none" && !!p.review_reason && p.review_reason !== p.review_ok;
const monthLabel = (date: string | null) => (date ? formatDate(date, { month: "short", year: "numeric" }) : "—");
const domainOf = (website: string) => website.trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/[/?#].*$/, "");

/**
 * Who decides at this client, from public professional profiles (Clay),
 * refreshed weekly by /api/market-cron. Guesses stay visible as guesses:
 * conflicts and people no longer found go "to review".
 */
export function AccountMap({ client, contacts, onContactsChanged }: { client: SalesClient; contacts: SalesContact[]; onContactsChanged: () => Promise<void> }) {
  const api = useMarketApi();
  const navigate = useNavigate();
  const [data, setData] = useState<MarketData | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [view, setView] = useState<View>("decider");
  const [family, setFamily] = useState<Family | "all">("all");
  const [changingDomain, setChangingDomain] = useState(false);
  const [removing, setRemoving] = useState<MarketPerson | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(async () => {
    const next = await api.load(client.id);
    if (alive.current) setData(next);
    return next;
  }, [api, client.id]);
  const loadOrExplain = useCallback(() => {
    setError("");
    load().catch((e: Error) => { if (alive.current) setError(e.message); });
  }, [load]);
  useEffect(loadOrExplain, [loadOrExplain]);
  // A refresh started elsewhere (the weekly one, another tab): follow it until it ends.
  const refreshingElsewhere = !busy && !!data?.account?.refreshing;
  useEffect(() => {
    if (!refreshingElsewhere) return;
    const timer = setInterval(() => void load().catch(() => {}), 5000);
    return () => clearInterval(timer);
  }, [refreshingElsewhere, load]);

  async function act(key: string, body: { action: string } & Record<string, unknown>, success: string): Promise<boolean> {
    setBusy(key);
    setError("");
    setMessage("");
    try {
      await api.run(body);
      await load();
      if (alive.current) setMessage(success);
      return true;
    } catch (e) {
      if (alive.current) setError((e as Error).message);
      // A failed refresh is also recorded on the account: show its current state.
      if (body.action === "refresh") await load().catch(() => {});
      return false;
    } finally {
      if (alive.current) setBusy("");
    }
  }
  const refresh = () => act("refresh", { action: "refresh", clientId: client.id }, t("Account map updated."));

  async function watch(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const domain = String(form.get("domain"));
    const secondDomain = String(form.get("second_domain") ?? "");
    if (!await act("watch", { action: "watch", clientId: client.id, domain, secondDomain, watched: true }, t("{client} is now watched.", { client: client.name }))) return;
    setChangingDomain(false);
    if (data?.configured) await refresh();
  }

  if (!data) {
    return error
      ? <EmptyState title={t("The account map did not load")} action={<Button variant="outline" size="sm" onClick={loadOrExplain}>{t("Retry")}</Button>}>{error}</EmptyState>
      : <p className="m-0 text-sm text-muted-foreground" role="status">{t("Loading the account map…")}</p>;
  }

  const notConfigured = !data.configured && (
    <Alert variant="warning"><AlertDescription>{marketErrorText("not_configured")}</AlertDescription></Alert>
  );
  const { account } = data;
  if (!account || changingDomain) {
    return (
      <div className="flex flex-col gap-4">
        {notConfigured}
        <PageAlerts error={error} />
        <Card>
          <CardHeader><CardTitle>{t("See who decides at {client}", { client: client.name })}</CardTitle></CardHeader>
          <CardContent>
            <form className="flex flex-col gap-4" onSubmit={watch}>
              <p className="m-0 max-w-prose text-sm text-muted-foreground">
                {t("Lists the current leaders in Data, AI, IT and purchasing, and who arrived or left in the last 12 months. Refreshed every week from public professional profiles.")}
              </p>
              <Field className="max-w-sm">
                <FieldLabel htmlFor="market-domain">{t("Company web domain")}</FieldLabel>
                <Input id="market-domain" name="domain" required maxLength={300} defaultValue={account?.domain ?? domainOf(client.website)} placeholder="example.com" />
                <FieldDescription>
                  {t("People are found by the company this domain belongs to.")}
                  {account && ` ${t("A different domain clears this map and starts a new one.")}`}
                </FieldDescription>
              </Field>
              <Field className="max-w-sm">
                <FieldLabel htmlFor="market-second-domain">{t("Second domain (optional)")}</FieldLabel>
                <Input id="market-second-domain" name="second_domain" maxLength={300} defaultValue={account?.second_domain ?? ""} placeholder="example-group.com" />
                <FieldDescription>{t("Also searches people listed under this domain, such as the group's site or the email domain. Changing it keeps the map.")}</FieldDescription>
              </Field>
              <div className="flex gap-2">
                <Button type="submit" disabled={!!busy}>{busy ? t("Searching…") : t("Watch this account")}</Button>
                {account && <Button variant="outline" disabled={!!busy} onClick={() => setChangingDomain(false)}>{t("Cancel")}</Button>}
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    );
  }

  const byId = new Map(data.people.map((p) => [p.id, p]));
  const contactById = new Map(contacts.map((c) => [c.id, c]));
  const current = data.people.filter((p) => p.status === "current");
  const inView: Record<View, MarketPerson[]> = {
    decider: current.filter((p) => groupOf(p) === "decider"),
    buyer: current.filter((p) => groupOf(p) === "buyer"),
    review: current.filter(needsReview),
    none: current.filter((p) => groupOf(p) === "none"),
    left: data.people.filter((p) => p.status === "left"),
  };
  const moves = data.moves.filter((m) => { const p = byId.get(m.person_id); return p && groupOf(p) === "decider"; });
  const rows = inView[view]
    .filter((p) => family === "all" || p.role_family === family)
    .sort((a, b) => LEVEL_ORDER.indexOf(a.level) - LEVEL_ORDER.indexOf(b.level) || a.name.localeCompare(b.name));
  const refreshing = busy === "refresh" || account.refreshing;
  const openContact = (id: string) => navigate(`/sales/people?focus=${id}`);

  const setGroup = (p: MarketPerson, group: Group, success: string) => void act(p.id, { action: "set_group", personId: p.id, group }, success);
  async function addContact(p: MarketPerson) {
    if (await act(p.id, { action: "add_contact", personId: p.id }, t("{name} added to your contacts.", { name: p.name }))) await onContactsChanged();
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 text-sm text-muted-foreground">
          {account.watched ? t("Watched") : t("Not watched")}
          {` · ${account.domain}${account.second_domain ? ` + ${account.second_domain}` : ""} · `}
          {account.last_synced_at ? t("updated {date}", { date: formatDate(account.last_synced_at, { day: "numeric", month: "short", year: "numeric" }) }) : t("never updated")}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" size="sm" disabled={!!busy} onClick={() => setChangingDomain(true)}>{t("Change domain")}</Button>
          <Button variant="ghost" size="sm" disabled={!!busy} onClick={() => void act("watch", { action: "watch", clientId: client.id, domain: account.domain, watched: !account.watched }, account.watched ? t("Weekly refresh stopped.") : t("Weekly refresh started."))}>
            {account.watched ? t("Stop watching") : t("Watch again")}
          </Button>
          <Button variant="outline" size="sm" disabled={!!busy || refreshing || !data.configured} onClick={() => void refresh()}>
            <RefreshCw data-icon="inline-start" className={refreshing ? "animate-spin" : undefined} />
            {refreshing ? t("Searching…") : t("Refresh now")}
          </Button>
        </div>
      </div>

      {notConfigured}
      <PageAlerts error={error || (account.last_error ? t("Last refresh failed. {reason}", { reason: marketErrorText(account.last_error) }) : "")} message={message} />
      {account.truncated && (
        <Alert variant="warning"><AlertDescription>{t("This company has more people than one refresh can read, so the list may be incomplete.")}</AlertDescription></Alert>
      )}

      <Card>
        <CardContent>
          <StatGroup>
            <Stat size="sm"><StatValue>{inView.decider.length}</StatValue><StatLabel>{t("Decision-makers")}</StatLabel></Stat>
            <Stat size="sm"><StatValue>{inView.decider.filter((p) => p.contact_id).length}</StatValue><StatLabel>{t("Already known")}</StatLabel></Stat>
            <Stat size="sm"><StatValue>{moves.filter((m) => m.kind === "arrival").length}</StatValue><StatLabel>{t("Arrivals, 12 months")}</StatLabel></Stat>
            <Stat size="sm"><StatValue>{moves.filter((m) => m.kind === "departure").length}</StatValue><StatLabel>{t("Departures, 12 months")}</StatLabel></Stat>
          </StatGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{t("Who decides")}</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap justify-between gap-3">
            <Filters label={t("List")} value={view} onChange={setView} options={(Object.keys(VIEWS) as View[]).map((key) => ({ key, label: VIEWS[key], count: inView[key].length }))} />
            <Filters label={t("Field||expertise")} value={family} onChange={setFamily} options={[{ key: "all" as const, label: t("All") }, ...(Object.keys(FAMILIES) as Family[]).map((key) => ({ key, label: FAMILIES[key] }))]} />
          </div>
          {rows.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Person")}</TableHead>
                  <TableHead>{t("Level")}</TableHead>
                  <TableHead>{t("In role since")}</TableHead>
                  <TableHead>{t("Your contacts")}</TableHead>
                  <TableHead><span className="sr-only">{t("Actions")}</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((p) => {
                  const contact = p.contact_id ? contactById.get(p.contact_id) : undefined;
                  const suggested = p.suggested_contact_id ? contactById.get(p.suggested_contact_id) : undefined;
                  const last = contact ? daysSince(contact.last_contact_at) : null;
                  return (
                    <TableRow key={p.id}>
                      <TableCell className="min-w-56 whitespace-normal">
                        {p.linkedin_url ? (
                          <a href={p.linkedin_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground">
                            {p.name}<ExternalLink className="size-3" aria-label={t("LinkedIn profile")} />
                          </a>
                        ) : <span className="font-medium">{p.name}</span>}
                        <div className="text-xs text-muted-foreground">{p.title}</div>
                        {p.status === "left" && <div className="text-xs text-muted-foreground">{t("Left in {date}", { date: monthLabel(p.end_month) })}</div>}
                        {needsReview(p) && p.review_reason && (
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-warning">
                            {REASONS[p.review_reason]}
                            <Button size="xs" variant="outline" disabled={!!busy} onClick={() => void act(p.id, { action: "confirm_review", personId: p.id }, t("{name} confirmed.", { name: p.name }))}>
                              <Check data-icon="inline-start" />{t("Still correct")}
                            </Button>
                          </div>
                        )}
                      </TableCell>
                      <TableCell>{LEVELS[p.level]}</TableCell>
                      <TableCell className="num text-sm">{monthLabel(p.start_month)}</TableCell>
                      <TableCell className="whitespace-normal">
                        {contact ? (
                          <button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-left font-[inherit] text-sm text-foreground underline decoration-border underline-offset-4" onClick={() => openContact(contact.id)}>
                            {last === null ? t("Known, never contacted") : t("Known, last contact {days} d ago", { days: last })}
                          </button>
                        ) : p.contact_id ? (
                          // Their contact now belongs to another client.
                          <button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-left font-[inherit] text-sm text-foreground underline decoration-border underline-offset-4" onClick={() => openContact(p.contact_id!)}>
                            {t("Known, at another client")}
                          </button>
                        ) : p.status === "left" ? <span className="text-muted-foreground">—</span> : suggested ? (
                          <Button size="xs" variant="outline" disabled={!!busy} className="h-auto whitespace-normal py-1 text-left" onClick={() => void act(p.id, { action: "link", personId: p.id, contactId: suggested.id }, t("{name} linked to your contact.", { name: p.name }))}>
                            {t("Same as your contact {name}?", { name: suggested.name })}
                          </Button>
                        ) : (
                          <Button size="xs" variant="outline" disabled={!!busy} onClick={() => void addContact(p)}>{t("Add to contacts")}</Button>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" disabled={!!busy} aria-label={t("Actions for {name}", { name: p.name })} />}>
                            <Ellipsis />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-60">
                            {groupOf(p) !== "decider" && <DropdownMenuItem onClick={() => setGroup(p, "decider", t("{name} is now a decision-maker.", { name: p.name }))}>{t("Mark as decision-maker")}</DropdownMenuItem>}
                            {groupOf(p) !== "none" && <DropdownMenuItem onClick={() => setGroup(p, "none", t("{name} set aside.", { name: p.name }))}>{t("Not a decision-maker")}</DropdownMenuItem>}
                            {suggested && p.status === "current" && <DropdownMenuItem onClick={() => void addContact(p)}>{t("Add as a new contact")}</DropdownMenuItem>}
                            {p.contact_id && <DropdownMenuItem onClick={() => void act(p.id, { action: "link", personId: p.id, contactId: null }, t("{name} unlinked from your contact.", { name: p.name }))}>{t("Unlink from contact")}</DropdownMenuItem>}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="destructive" onClick={() => setRemoving(p)}>{t("Remove person")}</DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          ) : (
            <EmptyState title={view === "review" ? t("Nothing to review") : t("No one in this list")}>
              {account.last_synced_at ? t("Try another list or field.") : t("Refresh the account to find people.")}
            </EmptyState>
          )}
          <p className="m-0 text-xs text-muted-foreground">{t("Titles come from public professional profiles and can be out of date. Check before you write to someone.")}</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{t("Recent moves")}</CardTitle></CardHeader>
        <CardContent>
          {moves.length ? (
            <ul className="m-0 flex list-none flex-col divide-y divide-border p-0">
              {moves.map((m) => {
                const p = byId.get(m.person_id)!;
                const { icon: Icon, label } = MOVES[m.kind];
                return (
                  <li key={m.id} className="flex items-start gap-3 py-2.5 text-sm">
                    <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="w-28 shrink-0 text-muted-foreground">{label}</span>
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{p.name}</span>
                      {p.contact_id && <span className="text-muted-foreground"> · {t("in your contacts")}</span>}
                      <span className="block text-xs text-muted-foreground">{m.title}</span>
                    </span>
                    <span className="num shrink-0 text-sm text-muted-foreground">{monthLabel(m.month)}</span>
                  </li>
                );
              })}
            </ul>
          ) : <p className="m-0 text-sm text-muted-foreground">{t("No arrivals, departures or role changes among decision-makers in the last 12 months.")}</p>}
        </CardContent>
      </Card>

      <AlertDialog open={!!removing} onOpenChange={(open) => { if (!open) setRemoving(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Remove {name}?", { name: removing?.name ?? "" })}</AlertDialogTitle>
            <AlertDialogDescription>{t("Their details are deleted from every account map and they will not be added again. This cannot be undone. A contact you created for them stays in your contacts.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => { const p = removing; setRemoving(null); if (p) void act(p.id, { action: "remove", personId: p.id }, t("Person removed.")); }}>{t("Remove person")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Filters<K extends string>({ label, value, onChange, options }: { label: string; value: K; onChange: (key: K) => void; options: { key: K; label: string; count?: number }[] }) {
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label={label}>
      {options.map((o) => (
        <Button key={o.key} size="xs" className="rounded-full" variant={value === o.key ? "default" : "outline"} aria-pressed={value === o.key} onClick={() => onChange(o.key)}>
          {o.label}{o.count !== undefined && ` ${o.count}`}
        </Button>
      ))}
    </div>
  );
}
