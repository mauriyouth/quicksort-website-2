import { Fragment, useCallback, useEffect, useState, type FormEvent, type KeyboardEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowUpDown, LayoutGrid, List, Plus, RefreshCw, Search } from "lucide-react";
import { db, type Row } from "@quicksort/hr-db";
import { cn } from "cn";
import { formatMoney, t, tn } from "@quicksort/i18n";
import {
  Avatar as UiAvatar,
  AvatarFallback,
  AvatarGroup,
  AvatarGroupCount,
  Badge,
  Button,
  Card,
  CardContent,
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxValue,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldGroup,
  FieldLabel,
  Input,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  NativeSelect,
  NativeSelectOption,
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
  Textarea,
  Toggle,
  ToggleGroup,
  ToggleGroupItem,
  useComboboxAnchor,
} from "@quicksort-sas/ui";
import { ClientDetail } from "./ClientDetail";
import { ClientPicker } from "./ClientPicker";
import { HEALTH_META, STAGES, daysSince, isOpen, stageLabel, useSales, type SalesClient } from "./data";
import { EmptyState, PageAlerts } from "../ui";
import "./sales.css"; // ClientDetail / pickers still use it

/**
 * Clients directory (sales.md §8.3) + Client 360 host (§8.4). The router
 * resolves "/sales/clients", "/sales/clients/:id" and ":id/market" here; the
 * id is read from the URL so deep links stay shareable.
 *
 * Built on @quicksort-sas/ui: stat rail, search + filters, a table or card
 * grid, initials avatars and semantic health dots.
 */
const DETAIL_RE = /^\/sales\/clients\/([\w-]+)(?:\/(market))?$/;

const HEALTH_SCORE: Record<string, number> = { good: 100, warning: 55, risk: 15 };
const SORTS = [
  { value: "hot", label: t("Hottest leads") },
  { value: "name", label: t("Name A-Z") },
  { value: "pipeline", label: t("Pipeline value") },
  { value: "activity", label: t("Last activity") },
  { value: "health", label: t("Health") },
] as const;

const moneyCompact = (value: number) =>
  formatMoney(value || 0, { notation: "compact", maximumFractionDigits: 1 });

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (parts[0]?.[0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "");
}

const HEALTH_DOT: Record<string, string> = { good: "bg-success", warning: "bg-warning", risk: "bg-destructive" };

function HealthDot({ health, className }: { health: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      title={HEALTH_META[health]?.label || health}
      className={cn("inline-block size-2 shrink-0 rounded-full", HEALTH_DOT[health] ?? "bg-faint", className)}
    />
  );
}

function Avatar({ name, size = "default" }: { name: string; size?: "sm" | "default" | "lg" }) {
  const letters = (initials(name || "?") || "?").toUpperCase();
  return (
    <UiAvatar size={size} aria-hidden="true">
      {/* Two letters do not fit the small size. */}
      <AvatarFallback>{size === "sm" ? letters[0] : letters}</AvatarFallback>
    </UiAvatar>
  );
}

function AvatarStack({ names }: { names: string[] }) {
  if (!names.length) return <span className="text-muted-foreground">—</span>;
  const shown = names.slice(0, 3);
  const extra = names.length - shown.length;
  return (
    <AvatarGroup title={names.join(", ")}>
      {shown.map((n) => (
        <Avatar key={n} name={n} size="sm" />
      ))}
      {extra > 0 && <AvatarGroupCount>+{extra}</AvatarGroupCount>}
    </AvatarGroup>
  );
}

function ownerName(email: string) {
  const local = (email || "").split("@")[0].replace(/[._-]+/g, " ").trim();
  if (!local) return "—";
  return local.replace(/\b\w/g, (m) => m.toUpperCase());
}

function domainOf(website: string) {
  return (website || "").replace(/^https?:\/\//, "").replace(/\/.*$/, "");
}

type View = "list" | "grid";

export function Clients({ actorEmail }: { actorEmail: string }) {
  const sales = useSales(actorEmail);
  const { data, loading, busy, error, message, action } = sales;
  const [search, setSearch] = useState("");
  const [health, setHealth] = useState("");
  const [selectedIndustries, setSelectedIndustries] = useState<string[]>([]);
  const industryAnchor = useComboboxAnchor();
  const [size, setSize] = useState("");
  const [openOnly, setOpenOnly] = useState(false);
  const [sort, setSort] = useState<string>("hot");
  const [view, setView] = useState<View>("list");
  const [editing, setEditing] = useState<SalesClient | null | undefined>(undefined);
  const [parentId, setParentId] = useState("");

  // The open client lives in the URL (/sales/clients/<id>).
  const location = useLocation();
  const navigate = useNavigate();
  const [, selectedId = "", section] = location.pathname.match(DETAIL_RE) ?? [];

  useEffect(() => {
    document.title = t("Clients · Quicksort Admin");
  }, []);

  const openClient = useCallback((id: string) => {
    navigate(`/sales/clients/${id}`);
    setEditing(undefined);
    window.scrollTo(0, 0);
  }, [navigate]);

  const closeClient = useCallback(() => {
    navigate("/sales/clients");
  }, [navigate]);

  const client = data.clients.find((c) => c.id === selectedId);
  if (selectedId) {
    return (
      <>
        <PageAlerts error={sales.error} message={sales.message} />
        {client ? (
          <ClientDetail
            key={client.id}
            client={client}
            sales={sales}
            actorEmail={actorEmail}
            section={section === "market" ? "market" : "relationship"}
            onBack={closeClient}
          />
        ) : (
          !loading && (
            <EmptyState title={t("Client not found")} action={<Button onClick={closeClient}>{t("Back to clients")}</Button>}>
              {t("This client may have been removed. Return to the directory.")}
            </EmptyState>
          )
        )}
      </>
    );
  }

  const industries = [...new Set(data.clients.map((c) => c.industry).filter(Boolean))].sort();
  const sizes = [...new Set(data.clients.map((c) => c.size).filter(Boolean))].sort();
  const term = search.toLowerCase();
  const clientById = new Map(data.clients.map((c) => [c.id, c]));
  const parentName = (c: SalesClient) => (c.parent_client_id ? clientById.get(c.parent_client_id)?.name || "" : "");

  const rows = data.clients
    .filter((c) => {
      if (health && c.health !== health) return false;
      if (selectedIndustries.length && !selectedIndustries.includes(c.industry)) return false;
      if (size && c.size !== size) return false;
      const open = data.opportunities.some((o) => o.client_id === c.id && isOpen(o));
      if (openOnly && !open) return false;
      if (
        term &&
        ![c.name, parentName(c), c.industry, c.location, c.notes, ...(c.tags || [])]
          .join(" ")
          .toLowerCase()
          .includes(term)
      )
        return false;
      return true;
    })
    .map((c) => {
      const openOpps = data.opportunities.filter((o) => o.client_id === c.id && isOpen(o));
      const people = data.people.filter((p) => p.client_id === c.id);
      const best = openOpps.reduce<string | null>((acc, o) => {
        if (acc === null) return o.stage;
        const rank = (s: string) => STAGES.findIndex((x) => x.key === s);
        return rank(o.stage) > rank(acc) ? o.stage : acc;
      }, null);
      return {
        client: c,
        openPipeline: openOpps.reduce((sum, o) => sum + Number(o.amount), 0),
        // Heat: open pipeline weighted by each deal's stage probability.
        heat: openOpps.reduce(
          (sum, o) => sum + Number(o.amount) * ((STAGES.find((s) => s.key === o.stage)?.probability ?? 0) / 100),
          0,
        ),
        openDeals: openOpps.length,
        people,
        bestStage: best,
        idle: daysSince(c.last_activity_at),
      };
    })
    .sort((a, b) => {
      if (sort === "hot")
        return (
          b.heat - a.heat ||
          b.openDeals - a.openDeals ||
          String(b.client.last_activity_at || "").localeCompare(String(a.client.last_activity_at || ""))
        );
      if (sort === "pipeline") return b.openPipeline - a.openPipeline;
      if (sort === "activity")
        return String(b.client.last_activity_at || "").localeCompare(
          String(a.client.last_activity_at || ""),
        );
      if (sort === "health")
        return (HEALTH_SCORE[a.client.health] ?? 0) - (HEALTH_SCORE[b.client.health] ?? 0);
      return a.client.name.localeCompare(b.client.name);
    });

  const openDealCount = data.opportunities.filter(isOpen).length;
  const combinedPipeline = data.opportunities
    .filter(isOpen)
    .reduce((sum, o) => sum + Number(o.amount), 0);
  const avgHealth = data.clients.length
    ? Math.round(
        data.clients.reduce((sum, c) => sum + (HEALTH_SCORE[c.health] ?? 0), 0) / data.clients.length,
      )
    : 0;
  const avgHealthKey = avgHealth >= 70 ? "good" : avgHealth >= 40 ? "warning" : "risk";

  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const values = {
      name: String(f.get("name")).trim(),
      industry: String(f.get("industry")).trim(),
      size: String(f.get("size")).trim(),
      website: String(f.get("website")).trim(),
      location: String(f.get("location")).trim(),
      revenue: String(f.get("revenue")).trim(),
      tags: String(f.get("tags"))
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean)
        .slice(0, 20),
      health: String(f.get("health")),
      owner_email: String(f.get("owner_email")).trim(),
      notes: String(f.get("notes")).trim(),
      parent_client_id: parentId || null,
      updated_at: new Date().toISOString(),
    };
    void action(async () => {
      const result = editing
        ? await db().from("sales_clients").update(values).eq("id", editing.id).select("id").single()
        : await db().from("sales_clients").insert(values).select("id").single();
      if (result.error) throw result.error;
      if (!editing && result.data) openClient((result.data as Row<"sales_clients">).id);
      setEditing(undefined);
    }, editing ? t("Client updated.") : t("Client created."));
  }

  const openRow = (id: string) => () => openClient(id);
  const rowKeys = (id: string) => (e: KeyboardEvent) => {
    if (e.key === "Enter") openClient(id);
  };

  const healthOptions = [
    ["good", t("Good")],
    ["warning", t("Warning")],
    ["risk", t("At risk")],
  ] as const;
  return (
    <div className="flex flex-col gap-6">
      <PageAlerts error={error} message={message} />

      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-6">
          <StatGroup className="flex-1">
            <Stat size="sm">
              <StatValue>{data.clients.length}</StatValue>
              <StatLabel>{t("Total clients")}</StatLabel>
            </Stat>
            <Stat size="sm">
              <StatValue>{openDealCount}</StatValue>
              <StatLabel>{t("Active deals")}</StatLabel>
            </Stat>
            <Stat size="sm">
              <StatValue>{moneyCompact(combinedPipeline)}</StatValue>
              <StatLabel>{t("Combined pipeline")}</StatLabel>
            </Stat>
            <Stat size="sm">
              <StatValue className="items-center gap-2">
                {data.clients.length > 0 && <HealthDot health={avgHealthKey} className="size-2.5" />}
                {data.clients.length ? `${avgHealth}%` : "—"}
              </StatValue>
              <StatLabel>{t("Avg. health")}</StatLabel>
            </Stat>
          </StatGroup>
          <Button variant="pivot" onClick={() => { setParentId(""); setEditing(null); }}>
            <Plus data-icon="inline-start" />
            {t("New client")}
          </Button>
        </CardContent>
      </Card>

      <Dialog open={editing !== undefined} onOpenChange={(open) => { if (!open) setEditing(undefined); }}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing ? t("Edit {name}", { name: editing.name }) : t("Create a client")}</DialogTitle>
          </DialogHeader>
          <form key={editing?.id || "new"} onSubmit={save}>
            <FieldGroup>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="client-name">{t("Company name")}</FieldLabel>
                  <Input id="client-name" name="name" defaultValue={editing?.name} required maxLength={200} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="client-industry">{t("Industry")}</FieldLabel>
                  <Input id="client-industry" name="industry" defaultValue={editing?.industry} maxLength={200} placeholder={t("e.g. Banking")} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="client-size">{t("Size")}</FieldLabel>
                  <NativeSelect id="client-size" name="size" defaultValue={editing?.size}>
                    <NativeSelectOption value="">{t("Unknown")}</NativeSelectOption>
                    {["1-50", "51-200", "201-1000", "1000+"].map((v) => (
                      <NativeSelectOption key={v} value={v}>{v}</NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>
                <Field>
                  <FieldLabel htmlFor="client-location">{t("Location")}</FieldLabel>
                  <Input id="client-location" name="location" defaultValue={editing?.location} maxLength={200} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="client-website">{t("Website")}</FieldLabel>
                  <Input id="client-website" name="website" type="url" defaultValue={editing?.website} maxLength={300} placeholder="https://…" />
                </Field>
                <Field>
                  <FieldLabel htmlFor="client-revenue">{t("Revenue")}</FieldLabel>
                  <Input id="client-revenue" name="revenue" defaultValue={editing?.revenue} maxLength={100} placeholder={t("e.g. €50M")} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="client-health">{t("Health")}</FieldLabel>
                  <NativeSelect id="client-health" name="health" defaultValue={editing?.health || "good"}>
                    {healthOptions.map(([v, label]) => <NativeSelectOption key={v} value={v}>{label}</NativeSelectOption>)}
                  </NativeSelect>
                </Field>
                <Field>
                  <FieldLabel htmlFor="client-owner">{t("Owner")}</FieldLabel>
                  <Input id="client-owner" name="owner_email" type="email" defaultValue={editing?.owner_email || actorEmail} maxLength={200} />
                </Field>
              </div>
              <Field>
                <FieldLabel>{t("Parent group")}</FieldLabel>
                <ClientPicker clients={data.clients} value={parentId} onChange={setParentId} name="parent_client_id" />
                <p className="m-0 text-xs text-muted-foreground">{t("Leave empty for a standalone client. A subsidiary such as La Banque Postale sits under La Poste.")}</p>
              </Field>
              <Field>
                <FieldLabel htmlFor="client-tags">{t("Tags (comma-separated)")}</FieldLabel>
                <Input id="client-tags" name="tags" defaultValue={(editing?.tags || []).join(", ")} maxLength={300} placeholder={t("strategic, framework agreement…")} />
              </Field>
              <Field>
                <FieldLabel htmlFor="client-notes">{t("Notes")}</FieldLabel>
                <Textarea id="client-notes" name="notes" defaultValue={editing?.notes} rows={3} maxLength={5000} />
              </Field>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setEditing(undefined)}>{t("Cancel")}</Button>
                <Button type="submit" disabled={busy}>{t("Save client")}</Button>
              </DialogFooter>
            </FieldGroup>
          </form>
        </DialogContent>
      </Dialog>

      <Card>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <InputGroup className="min-w-56 flex-1">
              <InputGroupAddon><Search /></InputGroupAddon>
              <InputGroupInput aria-label={t("Search clients")} placeholder={t("Search clients by name, industry, tag…")} value={search} onChange={(e) => setSearch(e.target.value)} />
            </InputGroup>
            <Button variant="outline" size="icon" aria-label={t("Refresh")} title={t("Refresh")} disabled={loading} onClick={() => void sales.load()}>
              <RefreshCw />
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Combobox multiple items={industries} value={selectedIndustries} onValueChange={(v) => setSelectedIndustries(v as string[])}>
              <ComboboxChips ref={industryAnchor} className="min-h-8 min-w-56 max-w-xl py-0.5 text-sm">
                <ComboboxValue>
                  {(values: string[]) => (
                    <Fragment>
                      {values.map((v) => <ComboboxChip key={v}>{v}</ComboboxChip>)}
                      <ComboboxChipsInput
                        aria-label={t("Industry")}
                        placeholder={values.length ? "" : t("All industries")}
                        className="h-6 w-auto rounded-none border-0 p-0 pl-1 shadow-none focus-visible:shadow-none md:text-sm"
                      />
                    </Fragment>
                  )}
                </ComboboxValue>
              </ComboboxChips>
              <ComboboxContent anchor={industryAnchor}>
                <ComboboxEmpty>{t("No industry found")}</ComboboxEmpty>
                <ComboboxList>
                  {(i: string) => <ComboboxItem key={i} value={i}>{i}</ComboboxItem>}
                </ComboboxList>
              </ComboboxContent>
            </Combobox>
            <NativeSelect size="sm" aria-label={t("Size")} value={size} onChange={(e) => setSize(e.target.value)}>
              <NativeSelectOption value="">{t("Any size")}</NativeSelectOption>
              {sizes.map((v) => <NativeSelectOption key={v} value={v}>{v}</NativeSelectOption>)}
            </NativeSelect>
            <NativeSelect size="sm" aria-label={t("Health")} value={health} onChange={(e) => setHealth(e.target.value)}>
              <NativeSelectOption value="">{t("Any health")}</NativeSelectOption>
              {healthOptions.map(([v, label]) => <NativeSelectOption key={v} value={v}>{label}</NativeSelectOption>)}
            </NativeSelect>
            <Toggle variant="outline" size="sm" pressed={openOnly} onPressedChange={setOpenOnly}>
              {t("Has open deals")}
            </Toggle>
            <div className="ml-auto flex items-center gap-2">
              <ArrowUpDown className="size-4 text-muted-foreground" aria-hidden="true" />
              <NativeSelect size="sm" aria-label={t("Sort clients")} value={sort} onChange={(e) => setSort(e.target.value)}>
                {SORTS.map((s) => <NativeSelectOption key={s.value} value={s.value}>{s.label}</NativeSelectOption>)}
              </NativeSelect>
              <ToggleGroup variant="outline" size="sm" aria-label={t("Directory view")} value={[view]} onValueChange={(v) => { if (v[0]) setView(v[0] as View); }}>
                <ToggleGroupItem value="list" aria-label={t("List view")}><List /></ToggleGroupItem>
                <ToggleGroupItem value="grid" aria-label={t("Grid view")}><LayoutGrid /></ToggleGroupItem>
              </ToggleGroup>
            </div>
          </div>

          <p className="m-0 text-xs text-muted-foreground">{t("{shown} of {total} clients", { shown: rows.length, total: data.clients.length })}</p>

          {!data.clients.length && !loading && (
            <EmptyState title={t("No clients yet")}>{t("Create the first client to start mapping relationships.")}</EmptyState>
          )}
          {!!data.clients.length && !rows.length && (
            <EmptyState title={t("No clients match")}>{t("Try a different search or clear the filters.")}</EmptyState>
          )}

          {!!rows.length && view === "list" && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Client")}</TableHead>
                  <TableHead className="hidden xl:table-cell">{t("Industry")}</TableHead>
                  <TableHead>{t("Contacts")}</TableHead>
                  <TableHead>{t("Open deals")}</TableHead>
                  <TableHead>{t("Pipeline value")}</TableHead>
                  <TableHead>{t("Health")}</TableHead>
                  <TableHead>{t("Owner")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(({ client: c, openPipeline, openDeals, people, bestStage, idle }) => (
                  <TableRow key={c.id} className="cursor-pointer" tabIndex={0} onClick={openRow(c.id)} onKeyDown={rowKeys(c.id)}>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <Avatar name={c.name} />
                        <div className="min-w-0">
                          <div className="font-medium">{c.name}</div>
                          <div className="text-xs text-muted-foreground">
                            {parentName(c) ? t("Subsidiary of {name}", { name: parentName(c) }) : domainOf(c.website) || "—"}
                          </div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="hidden xl:table-cell">{c.industry ? <Badge variant="secondary" className="normal-case">{c.industry}</Badge> : <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell><AvatarStack names={people.map((p) => p.name)} /></TableCell>
                    <TableCell>
                      <span className="num">{openDeals}</span>
                      {bestStage && <span className="ml-2 text-xs text-muted-foreground" title={t("Most advanced open deal")}>{stageLabel(bestStage)}</span>}
                    </TableCell>
                    <TableCell className="num">{moneyCompact(openPipeline)}</TableCell>
                    <TableCell>
                      <span className="flex items-center gap-2 text-xs text-muted-foreground">
                        <HealthDot health={c.health} />
                        {idle === null ? t("No activity yet") : t("Active {days}d ago", { days: idle })}
                      </span>
                    </TableCell>
                    <TableCell>
                      <span className="flex items-center gap-2">
                        <Avatar name={ownerName(c.owner_email)} size="sm" />
                        {ownerName(c.owner_email)}
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}

          {!!rows.length && view === "grid" && (
            <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(15rem,1fr))]">
              {rows.map(({ client: c, openPipeline, openDeals, people, idle }) => (
                <Card
                  key={c.id}
                  size="sm"
                  role="link"
                  tabIndex={0}
                  onClick={openRow(c.id)}
                  onKeyDown={rowKeys(c.id)}
                  className="cursor-pointer transition-colors hover:border-foreground/40"
                >
                  <CardContent className="flex flex-col gap-3">
                    <div className="flex items-center gap-3">
                      <Avatar name={c.name} size="lg" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{c.name}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          {parentName(c) ? t("Subsidiary of {name}", { name: parentName(c) }) : domainOf(c.website) || c.industry || "—"}
                        </div>
                      </div>
                      <HealthDot health={c.health} className="size-2.5" />
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {c.industry && <Badge variant="secondary" className="normal-case">{c.industry}</Badge>}
                      {c.size && <Badge variant="outline" className="normal-case">{t("{size} employees", { size: c.size })}</Badge>}
                      {!c.industry && !c.size && <span className="text-xs text-muted-foreground">—</span>}
                    </div>
                    <div className="grid grid-cols-3 gap-2 border-y border-border py-2 text-center">
                      <div><div className="num text-sm">{moneyCompact(openPipeline)}</div><div className="text-[11px] text-muted-foreground">{t("pipeline")}</div></div>
                      <div><div className="num text-sm">{openDeals}</div><div className="text-[11px] text-muted-foreground">{openDeals === 1 ? t("open deal") : t("open deals")}</div></div>
                      <div><div className="num text-sm">{people.length}</div><div className="text-[11px] text-muted-foreground">{people.length === 1 ? t("person") : t("people")}</div></div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <AvatarStack names={people.map((p) => p.name)} />
                      <span className="text-xs text-muted-foreground">{idle === null ? t("No activity yet") : t("Active {days}d ago", { days: idle })}</span>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
