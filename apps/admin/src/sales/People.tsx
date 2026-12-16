import { useState, type FormEvent, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, CalendarPlus, Check, Trash2, ExternalLink, MessageSquarePlus, Pencil, Plus, RefreshCw, Search, Star, X } from "lucide-react";
import { db } from "@quicksort/hr-db";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Avatar,
  AvatarFallback,
  Badge,
  Button,
  Card,
  CardContent,
  Checkbox,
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
  Textarea,
} from "@quicksort-sas/ui";
import { cn } from "cn";
import { EmptyState, PageAlerts } from "../ui";
import {
  ACTIVITY_TYPES,
  INFLUENCE_META,
  amountDetail,
  daysSince,
  isOpen,
  isStaleContact,
  money,
  stageLabel,
  useSales,
  type SalesClient,
  type SalesContact,
} from "./data";
import { ActivityWhenField } from "./ActivityWhenField";
import { activityTimestamp, isUpcoming, type ActivityWhen } from "./activity-time";
import { ClientPicker } from "./ClientPicker";
import { SearchCombobox } from "../SearchCombobox";
import "./sales.css"; // ClientPicker styles

/**
 * People directory (sales.md §8.5): every contact across all clients,
 * searchable by name, role, client, email and notes. Champions and sponsors
 * are highlighted. /sales/people?focus=<personId> swaps the list for the
 * contact sheet: exchanges (composer stamps last-contact), linked
 * opportunities (influence + primary champion) and a details sidebar.
 */
export function People({ actorEmail }: { actorEmail: string }) {
  const sales = useSales(actorEmail);
  const { data, loading, busy, error, message } = sales;
  const [search, setSearch] = useState("");
  const [clientFilter, setClientFilter] = useState("");
  const [segment, setSegment] = useState<Segment>("all");
  const [sort, setSort] = useState<Sort>("recent");
  const [showNew, setShowNew] = useState(false);
  const [newClientId, setNewClientId] = useState("");
  const [newDecisionMaker, setNewDecisionMaker] = useState(false);

  // The focused contact lives in the URL (?focus=<id>).
  const location = useLocation();
  const navigate = useNavigate();
  const focusId = new URLSearchParams(location.search).get("focus") || "";
  const setFocus = (id: string) => {
    const params = new URLSearchParams(location.search);
    if (id) params.set("focus", id);
    else params.delete("focus");
    const search = params.toString();
    navigate(location.pathname + (search ? `?${search}` : ""));
  };
  const openPerson = (id: string) => setFocus(id);
  const closePerson = () => setFocus("");

  const clientName = (id: string) => data.clients.find((c) => c.id === id)?.name || "";
  const sponsorPersonIds = new Set(data.sponsors.map((s) => s.person_id));

  // Only clients that have people, alphabetical, for the client filter.
  const peoplePerClient = new Map<string, number>();
  for (const p of data.people) peoplePerClient.set(p.client_id, (peoplePerClient.get(p.client_id) || 0) + 1);
  const peopleClients = data.clients.filter((c) => peoplePerClient.has(c.id)).sort((a, b) => a.name.localeCompare(b.name));

  const term = search.toLowerCase();
  const visible = data.people.filter((p) => {
    if (clientFilter && p.client_id !== clientFilter) return false;
    if (segment === "decision" && !p.is_decision_maker) return false;
    if (segment === "sponsor" && !sponsorPersonIds.has(p.id)) return false;
    if (segment === "stale" && !(p.last_contact_at && isStaleContact(p))) return false;
    if (segment === "never" && p.last_contact_at) return false;
    if (
      term &&
      ![p.name, p.role, p.email, p.notes, clientName(p.client_id)]
        .join(" ")
        .toLowerCase()
        .includes(term)
    )
      return false;
    return true;
  });
  const sorted = [...visible].sort((a, b) => {
    if (sort === "name") return a.name.localeCompare(b.name);
    if (sort === "client") return clientName(a.client_id).localeCompare(clientName(b.client_id)) || a.name.localeCompare(b.name);
    // Most recent contact first; never-contacted last.
    return (b.last_contact_at || "").localeCompare(a.last_contact_at || "") || a.name.localeCompare(b.name);
  });

  function addPerson(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const name = String(f.get("name")).trim();
    const clientId = String(f.get("client_id"));
    if (!name || !clientId) return;
    void sales.action(async () => {
      const result = await db()
        .from("sales_contacts")
        .insert({
          name,
          role: String(f.get("role")).trim(),
          client_id: clientId,
          email: String(f.get("email")).trim(),
          phone: String(f.get("phone")).trim(),
          linkedin: String(f.get("linkedin")).trim(),
          is_decision_maker: newDecisionMaker,
          notes: String(f.get("notes")).trim(),
        })
        .select("id")
        .single();
      if (result.error) throw result.error;
      setShowNew(false);
      setNewClientId("");
      setNewDecisionMaker(false);
    }, `${name} added.`);
  }

  const focused = data.people.find((p) => p.id === focusId);

  const counts = {
    all: data.people.length,
    decision: data.people.filter((p) => p.is_decision_maker).length,
    sponsor: data.people.filter((p) => sponsorPersonIds.has(p.id)).length,
    stale: data.people.filter((p) => p.last_contact_at && isStaleContact(p)).length,
    never: data.people.filter((p) => !p.last_contact_at).length,
  };
  const segments: { key: Segment; label: string; count: number; hint: string }[] = [
    { key: "all", label: "People", count: counts.all, hint: `across ${new Set(data.people.map((p) => p.client_id)).size} clients` },
    { key: "decision", label: "Decision-makers", count: counts.decision, hint: "sign or approve" },
    { key: "sponsor", label: "Sponsors", count: counts.sponsor, hint: "on an opportunity" },
    { key: "stale", label: "Going cold", count: counts.stale, hint: "90+ days since contact" },
    { key: "never", label: "Never contacted", count: counts.never, hint: "no activity logged" },
  ];

  if (focused)
    return (
      <div className="flex flex-col gap-6">
        <PageAlerts error={error} message={message} />
        <PersonPage
          key={focused.id}
          person={focused}
          sales={sales}
          actorEmail={actorEmail}
          client={data.clients.find((c) => c.id === focused.client_id)}
          onBack={closePerson}
          onOpenClient={() => navigate(`/sales/clients/${focused.client_id}`)}
          onOpenPerson={openPerson}
        />
      </div>
    );

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <span className="label-mono">Sales · Contacts</span>
          <h1 className="m-0 text-3xl font-medium tracking-tight">People</h1>
          <p className="m-0 text-sm text-muted-foreground">Everyone you know inside your clients, and when you last spoke.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" disabled={loading} onClick={() => void sales.load()} aria-label="Refresh" title="Refresh">
            <RefreshCw className={cn(loading && "animate-spin")} />
          </Button>
          <Button variant="pivot" onClick={() => setShowNew(true)}>
            <Plus data-icon="inline-start" />
            New person
          </Button>
        </div>
      </header>
      <PageAlerts error={error} message={message} />

      {/* Segments double as filters */}
      <section className="grid overflow-hidden rounded-xl border border-border bg-card [grid-template-columns:repeat(auto-fit,minmax(9.5rem,1fr))]" aria-label="Segments">
        {segments.map((s) => (
          <button
            key={s.key}
            type="button"
            aria-pressed={segment === s.key}
            onClick={() => setSegment(s.key)}
            className={cn(
              "flex flex-col gap-1 border-border p-4 text-left transition-colors [&:not(:last-child)]:border-r",
              segment === s.key ? "bg-accent" : "hover:bg-accent/40",
            )}
          >
            <span className="label-mono">{s.label}</span>
            <span className="font-mono text-2xl font-medium">{s.count}</span>
            <span className="text-xs text-muted-foreground">{s.hint}</span>
          </button>
        ))}
      </section>

      <Dialog open={showNew} onOpenChange={setShowNew}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <span className="label-mono">Contacts</span>
            <DialogTitle>Create a person</DialogTitle>
          </DialogHeader>
          <form onSubmit={addPerson}>
            <FieldGroup>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="person-name">Name</FieldLabel>
                  <Input id="person-name" name="name" required maxLength={200} />
                </Field>
                <Field>
                  <FieldLabel>Client</FieldLabel>
                  <ClientPicker clients={data.clients} value={newClientId} onChange={setNewClientId} required />
                </Field>
                <Field>
                  <FieldLabel htmlFor="person-role">Role</FieldLabel>
                  <Input id="person-role" name="role" maxLength={200} placeholder="e.g. Head of Data" />
                </Field>
                <Field>
                  <FieldLabel htmlFor="person-email">Email</FieldLabel>
                  <Input id="person-email" name="email" type="email" maxLength={200} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="person-phone">Phone</FieldLabel>
                  <Input id="person-phone" name="phone" maxLength={40} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="person-linkedin">LinkedIn</FieldLabel>
                  <Input id="person-linkedin" name="linkedin" type="url" maxLength={300} placeholder="https://linkedin.com/in/…" />
                </Field>
              </div>
              <Field>
                <FieldLabel htmlFor="person-notes">Notes</FieldLabel>
                <Textarea id="person-notes" name="notes" rows={3} maxLength={5000} />
              </Field>
              <Field orientation="horizontal">
                <Checkbox id="person-dm" checked={newDecisionMaker} onCheckedChange={(v) => setNewDecisionMaker(v === true)} />
                <FieldLabel htmlFor="person-dm" className="font-normal">Decision-maker</FieldLabel>
              </Field>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setShowNew(false)}>Cancel</Button>
                <Button type="submit" disabled={busy}>Save person</Button>
              </DialogFooter>
            </FieldGroup>
          </form>
        </DialogContent>
      </Dialog>

      <Card className="gap-0 py-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-4">
          <InputGroup className="min-w-56 flex-1">
            <InputGroupAddon><Search /></InputGroupAddon>
            <InputGroupInput aria-label="Search people" placeholder="Search names, roles, clients, emails, notes…" value={search} onChange={(e) => setSearch(e.target.value)} />
            {search && (
              <InputGroupAddon align="inline-end">
                <Button variant="ghost" size="icon-xs" aria-label="Clear search" onClick={() => setSearch("")}><X /></Button>
              </InputGroupAddon>
            )}
          </InputGroup>
          <SearchCombobox
            className="w-full sm:w-60"
            aria-label="Filter by client"
            items={peopleClients}
            getId={clientIdOf}
            getLabel={clientNameOf}
            matches={(c, q) => c.name.toLowerCase().includes(q)}
            value={clientFilter}
            onPick={setClientFilter}
            onClear={() => setClientFilter("")}
            clearLabel="Show all clients"
            renderItem={(c) => (
              <span className="flex w-full items-center justify-between gap-3">
                <span className="truncate">{c.name}</span>
                <span className="font-mono text-xs text-muted-foreground">{peoplePerClient.get(c.id)}</span>
              </span>
            )}
            placeholder="All clients"
            emptyText={(q) => `No client with people matches “${q}”`}
            selectOnFocus
          />
          <NativeSelect aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <NativeSelectOption value="recent">Recently contacted</NativeSelectOption>
            <NativeSelectOption value="name">Name A–Z</NativeSelectOption>
            <NativeSelectOption value="client">Client</NativeSelectOption>
          </NativeSelect>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs text-muted-foreground">
          <span>
            Showing <span className="font-mono text-foreground">{sorted.length}</span> of <span className="font-mono">{data.people.length}</span>
          </span>
          {(segment !== "all" || clientFilter || search) && (
            <Button variant="link" size="xs" className="h-auto px-0" onClick={() => { setSegment("all"); setClientFilter(""); setSearch(""); }}>
              Clear filters
            </Button>
          )}
        </div>
        <CardContent className="px-0 pb-0">
          {!data.people.length && !loading && (
            <div className="p-4"><EmptyState title="No people yet">Add contacts from a client page or with "New person" above.</EmptyState></div>
          )}
          {data.people.length > 0 && !sorted.length && (
            <div className="p-4"><EmptyState title="No people match">Try a different search or clear the filters.</EmptyState></div>
          )}
          {!!sorted.length && (
            <ul className="m-0 list-none divide-y divide-border border-t border-border p-0" aria-label="People">
              {sorted.map((p) => {
                const links = data.sponsors.filter((s) => s.person_id === p.id);
                const days = daysSince(p.last_contact_at);
                const tone = days === null ? "never" : days >= 90 ? "cold" : days >= 30 ? "warm" : "hot";
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => openPerson(p.id)}
                      className="grid w-full items-center gap-x-4 gap-y-1 px-4 py-3 text-left transition-colors hover:bg-accent/40 focus-visible:bg-accent/40 focus-visible:outline-none sm:grid-cols-[minmax(0,2.2fr)_minmax(0,1.4fr)_minmax(0,1.6fr)_8.5rem]"
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <Avatar className={cn(p.is_decision_maker && "ring-1 ring-foreground")}>
                          <AvatarFallback className="font-mono text-xs">{initials(p.name)}</AvatarFallback>
                        </Avatar>
                        <span className="flex min-w-0 flex-col">
                          <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                            <span className="truncate font-medium">{p.name}</span>
                            <ContactBadges isPrimary={links.some((s) => s.is_primary)} isSponsor={!!links.length} isDecisionMaker={p.is_decision_maker} />
                          </span>
                          <span className="truncate text-xs text-muted-foreground">{p.role || "Role not set"}</span>
                        </span>
                      </span>
                      <span className="truncate pl-13 text-sm sm:pl-0">{clientName(p.client_id) || "—"}</span>
                      <span className="hidden truncate text-sm text-muted-foreground sm:block">{p.email || "No email"}</span>
                      <span className="flex items-center gap-2 pl-13 text-xs sm:justify-end sm:pl-0">
                        <span className={cn("size-1.5 shrink-0 rounded-full", TONE_DOT[tone])} aria-hidden="true" />
                        <span className={cn(tone === "cold" ? "text-warning" : "text-muted-foreground")}>
                          {days === null ? "Never contacted" : days === 0 ? "Today" : <><span className="font-mono">{days}</span> d ago</>}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

    </div>
  );
}

const clientIdOf = (c: SalesClient) => c.id;
const clientNameOf = (c: SalesClient) => c.name;

type Segment = "all" | "decision" | "sponsor" | "stale" | "never";
type Sort = "recent" | "name" | "client";

const TONE_DOT: Record<string, string> = {
  hot: "bg-success",
  warm: "bg-foreground",
  cold: "bg-warning",
  never: "bg-muted-foreground/40",
};

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || "").join("") || "?";
}

export function ContactBadges({ isPrimary, isSponsor, isDecisionMaker }: { isPrimary?: boolean; isSponsor?: boolean; isDecisionMaker?: boolean }) {
  return (
    <>
      {isPrimary && <Badge variant="success" className="gap-1"><Star className="size-3" aria-hidden="true" /> Primary champion</Badge>}
      {isSponsor && !isPrimary && <Badge variant="secondary">Sponsor</Badge>}
      {isDecisionMaker && <Badge variant="outline">Decision-maker</Badge>}
    </>
  );
}

type ContactPatch = Partial<Omit<SalesContact, "id" | "client_id" | "created_at" | "updated_at" | "last_contact_at">>;
type ContactKey = keyof ContactPatch;

/** One editable field of the contact sheet. */
type FieldSpec = {
  name: ContactKey;
  label: string;
  kind: "text" | "textarea" | "select" | "date" | "email" | "tel" | "url" | "bool" | "person";
  options?: [string, string][];
  /** kind "person": the contacts to search. */
  people?: SalesContact[];
  placeholder?: string;
  max?: number;
  fallback?: string;
};

const NULLABLE = new Set<ContactKey>(["manager_id", "in_role_since", "next_action_due"]);

export const POSTURE_META: Record<string, string> = {
  champion: "Champion",
  favorable: "Favorable",
  neutral: "Neutral",
  skeptical: "Skeptical",
  opposed: "Opposed",
};
const INFLUENCE_LEVEL: Record<string, string> = { high: "High influence", medium: "Medium influence", low: "Low influence" };
const AI_MATURITY: Record<string, string> = {
  none: "None yet",
  exploring: "Exploring",
  experimenting: "Experimenting",
  deploying: "Deploying",
  scaling: "Scaling",
};
const CHANNELS: Record<string, string> = { email: "Email", phone: "Phone", linkedin: "LinkedIn", meeting: "In person", teams: "Teams" };
const ORIGINS: Record<string, string> = {
  event: "Event",
  referral: "Referral",
  inbound: "Inbound",
  outbound: "Outbound",
  network: "Personal network",
  existing_client: "Existing client",
  other: "Other",
};
const opts = (m: Record<string, string>) => Object.entries(m) as [string, string][];
const fmtDate = (d: string | null) => (d ? new Date(d).toLocaleDateString("fr-FR") : "");

function PersonPage({
  person,
  sales,
  actorEmail,
  client,
  onBack,
  onOpenClient,
  onOpenPerson,
}: {
  person: SalesContact;
  sales: ReturnType<typeof useSales>;
  actorEmail: string;
  client: SalesClient | undefined;
  onBack: () => void;
  onOpenClient: () => void;
  onOpenPerson: (id: string) => void;
}) {
  const { data, busy, action, logActivity } = sales;
  const [editing, setEditing] = useState(false);
  const [editDecisionMaker, setEditDecisionMaker] = useState(person.is_decision_maker);
  const [channel, setChannel] = useState<string>("meeting");
  const [when, setWhen] = useState<ActivityWhen | null>(null);
  const [planning, setPlanning] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const clientName = client?.name || "";
  const clientOpportunities = data.opportunities.filter((o) => o.client_id === person.client_id);
  const colleagues = data.people.filter((p) => p.client_id === person.client_id && p.id !== person.id);
  const manager = person.manager_id ? data.people.find((p) => p.id === person.manager_id) : undefined;
  const reports = data.people.filter((p) => p.manager_id === person.id);
  const links = data.sponsors.filter((s) => s.person_id === person.id);
  const isPrimary = links.some((s) => s.is_primary);
  const history = [...data.activities.filter((a) => a.person_id === person.id)].sort((x, y) => y.created_at.localeCompare(x.created_at));
  const days = daysSince(person.last_contact_at);
  const tone = days === null ? "never" : days >= 90 ? "cold" : days >= 30 ? "warm" : "hot";
  const dueIn = person.next_action_due ? Math.round((new Date(person.next_action_due).getTime() - new Date(new Date().toDateString()).getTime()) / 864e5) : null;

  // Completeness: the fields a usable contact sheet needs.
  const required: { label: string; ok: boolean }[] = [
    { label: "role", ok: !!person.role },
    { label: "email", ok: !!person.email },
    { label: "phone", ok: !!person.phone },
    { label: "LinkedIn", ok: !!person.linkedin },
    { label: "posture towards us", ok: !!person.posture },
    { label: "influence", ok: !!person.influence },
    { label: "a role on an opportunity", ok: links.length > 0 || !clientOpportunities.length },
  ];
  const missing = required.filter((r) => !r.ok);

  function save(patch: ContactPatch, success = "Contact saved.") {
    return action(async () => {
      const result = await db().from("sales_contacts").update(patch).eq("id", person.id).select("id").single();
      if (result.error) throw result.error;
    }, success);
  }

  function completeNextAction() {
    const done = person.next_action;
    void action(async () => {
      const note = await db().from("sales_activities").insert({
        client_id: person.client_id,
        person_id: person.id,
        type: "note",
        text: `Done: ${done}`,
        author_email: actorEmail,
      });
      if (note.error) throw note.error;
      const result = await db()
        .from("sales_contacts")
        .update({ next_action: "", next_action_due: null, next_action_owner: "" })
        .eq("id", person.id)
        .select("id")
        .single();
      if (result.error) throw result.error;
    }, "Next action done.");
  }

  function setSponsor(opportunityId: string, influence: string) {
    void action(async () => {
      const result = await db()
        .from("sales_sponsors")
        .upsert({ opportunity_id: opportunityId, person_id: person.id, influence })
        .select("opportunity_id")
        .single();
      if (result.error) throw result.error;
      const note = await db()
        .from("sales_activities")
        .insert({
          client_id: person.client_id,
          opportunity_id: opportunityId,
          person_id: person.id,
          type: "note",
          text: `${person.name} marked as ${INFLUENCE_META[influence]?.label || influence} on "${
            data.opportunities.find((o) => o.id === opportunityId)?.title || "opportunity"
          }".`,
          author_email: actorEmail,
        });
      if (note.error) throw note.error;
    }, "Sponsor updated.");
  }

  function setPrimary(opportunityId: string, primary: boolean) {
    void action(async () => {
      // Only one primary champion per opportunity.
      await db()
        .from("sales_sponsors")
        .update({ is_primary: false })
        .eq("opportunity_id", opportunityId);
      const result = await db()
        .from("sales_sponsors")
        .update({ is_primary: primary })
        .eq("opportunity_id", opportunityId)
        .eq("person_id", person.id)
        .select("opportunity_id")
        .single();
      if (result.error) throw result.error;
    }, primary ? "Marked as primary champion." : "Primary champion removed.");
  }

  function removeSponsor(opportunityId: string) {
    void action(async () => {
      const result = await db()
        .from("sales_sponsors")
        .delete()
        .eq("opportunity_id", opportunityId)
        .eq("person_id", person.id)
        .select("opportunity_id")
        .single();
      if (result.error) throw result.error;
    }, "Removed from the opportunity.");
  }

  function removePerson() {
    setConfirmRemove(false);
    setEditing(false);
    void action(async () => {
      const result = await db().from("sales_contacts").delete().eq("id", person.id).select("id").single();
      if (result.error) throw result.error;
    }, `${person.name} removed.`).then((ok) => ok && onBack());
  }

  function savePerson(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const name = String(f.get("name")).trim();
    if (!name) return;
    void save({
      name,
      role: String(f.get("role")).trim(),
      email: String(f.get("email")).trim(),
      phone: String(f.get("phone")).trim(),
      linkedin: String(f.get("linkedin")).trim(),
      is_decision_maker: editDecisionMaker,
    }).then((ok) => ok && setEditing(false));
  }

  function log(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Keep the element: React clears e.currentTarget once the handler returns.
    const form = e.currentTarget;
    const f = new FormData(form);
    const text = String(f.get("text")).trim();
    const createdAt = activityTimestamp(when, new Date());
    if (!text || !createdAt) return;
    void logActivity(
      {
        client_id: person.client_id,
        opportunity_id: String(f.get("opportunity_id") || "") || null,
        person_id: person.id,
        type: channel,
        text,
        created_at: createdAt,
      },
      "Exchange logged.",
    ).then((ok) => {
      if (!ok) return;
      form.reset();
      setWhen(null);
    });
  }

  const composerId = `log-${person.id}`;
  const openEdit = () => { setEditDecisionMaker(person.is_decision_maker); setEditing(true); };
  const cardProps = { person, busy, onSave: save };

  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 font-mono text-xs text-muted-foreground">
        <button type="button" onClick={onBack} className="flex items-center gap-1 hover:text-foreground">
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Contacts
        </button>
        <span aria-hidden="true">/</span>
        {clientName ? (
          <button type="button" onClick={onOpenClient} className="hover:text-foreground">{clientName}</button>
        ) : (
          <span>No client</span>
        )}
        <span aria-hidden="true">/</span>
        <span className="text-foreground">{person.name}</span>
      </nav>

      <header className="flex flex-wrap items-end justify-between gap-6">
        <div className="flex min-w-0 flex-col gap-2.5">
          <span className="label-mono">
            Contact{clientName ? ` · ${clientName}` : ""}{person.scope ? ` · ${person.scope}` : client?.industry ? ` · ${client.industry}` : ""}
          </span>
          <h1 className="m-0 text-4xl font-medium leading-none tracking-tight">{person.name}</h1>
          <p className="m-0 text-lg text-muted-foreground">{person.role || "Role not set"}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <ContactBadges isPrimary={isPrimary} isSponsor={!!links.length} isDecisionMaker={person.is_decision_maker} />
            {person.influence && <Badge variant="outline">{INFLUENCE_LEVEL[person.influence]}</Badge>}
            <Badge variant="outline" className="gap-1.5">
              <span className={cn("size-1.5 rounded-full", TONE_DOT[tone])} aria-hidden="true" />
              {TONE_LABEL[tone]}
            </Badge>
            {person.posture ? (
              <Badge variant="outline">{POSTURE_META[person.posture]}</Badge>
            ) : (
              <a href="#buying-decision" className="rounded-md border border-dashed border-border px-2 py-0.5 text-xs text-muted-foreground no-underline hover:text-foreground">
                Posture not set
              </a>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={openEdit}>
            <Pencil data-icon="inline-start" />
            Edit
          </Button>
          <Button variant="outline" onClick={() => setPlanning(true)}>
            <CalendarPlus data-icon="inline-start" />
            Plan an action
          </Button>
          <Button variant="pivot" onClick={() => document.getElementById(composerId)?.focus()}>
            <MessageSquarePlus data-icon="inline-start" />
            Log an exchange
          </Button>
        </div>
      </header>

      {missing.length > 0 && (
        <section aria-label="Contact completeness" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-4 py-3">
          <p className="m-0 text-sm">
            <span className="font-mono text-xs">{required.length - missing.length}/{required.length}</span> fields filled. Missing {missing.map((m) => m.label).join(", ")}.
          </p>
          <Button variant="link" size="sm" className="h-auto px-0" onClick={openEdit}>
            Complete the contact
          </Button>
        </section>
      )}

      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[999_1_26rem] flex-col gap-6">
          <Card className="gap-4 p-6">
            {planning ? (
              <FieldsForm
                person={person}
                busy={busy}
                fields={[
                  { name: "next_action", label: "Next action", kind: "text", max: 500, placeholder: "e.g. Send the scoping estimate" },
                  { name: "next_action_owner", label: "Owner", kind: "text", max: 200, fallback: actorEmail },
                  { name: "next_action_due", label: "Due", kind: "date" },
                ]}
                onSave={(patch) => save(patch, "Next action saved.")}
                onDone={() => setPlanning(false)}
              />
            ) : person.next_action ? (
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex min-w-0 flex-col gap-1.5">
                  <span className="label-mono">Next action</span>
                  <p className="m-0 text-xl leading-snug">{person.next_action}</p>
                  <p className="m-0 text-sm text-muted-foreground">
                    {person.next_action_owner && <>Owner: {person.next_action_owner}</>}
                    {person.next_action_due && (
                      <>
                        {person.next_action_owner && " · "}due <span className="font-mono text-xs text-foreground">{fmtDate(person.next_action_due)}</span>
                        {dueIn !== null && (
                          <span className={cn(dueIn < 0 && "text-warning")}>
                            {" · "}{dueIn === 0 ? "today" : dueIn > 0 ? <>in <span className="font-mono text-xs">{dueIn}</span> days</> : <><span className="font-mono text-xs">{-dueIn}</span> days late</>}
                          </span>
                        )}
                      </>
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="ghost" size="icon-sm" aria-label="Edit next action" title="Edit next action" onClick={() => setPlanning(true)}><Pencil /></Button>
                  <Button variant="outline" disabled={busy} onClick={completeNextAction}><Check data-icon="inline-start" />Mark as done</Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-col gap-1.5">
                  <span className="label-mono">Next action</span>
                  <p className="m-0 text-sm text-muted-foreground">Nothing planned with {person.name}.</p>
                </div>
                <Button variant="outline" onClick={() => setPlanning(true)}><CalendarPlus data-icon="inline-start" />Plan an action</Button>
              </div>
            )}
          </Card>

          <Card className="gap-5 p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="m-0 text-2xl font-medium tracking-tight">Exchanges</h2>
              <span className="text-sm text-muted-foreground">
                {days === null ? "No exchange yet" : days === 0 ? "Last exchange today" : <>Last exchange <span className="font-mono text-xs text-foreground">{days}</span> days ago</>}
              </span>
            </div>

            <form onSubmit={log} className="flex flex-col gap-3 rounded-lg border border-border p-3.5">
              <FieldLabel htmlFor={composerId} className="font-normal text-muted-foreground">New exchange: what was said, decided, promised</FieldLabel>
              <Textarea id={composerId} name="text" required rows={2} maxLength={5000} placeholder="Dated facts, no judgement" />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div role="group" aria-label="Channel" className="flex flex-wrap gap-1.5">
                  {ACTIVITY_TYPES.map((t) => (
                    <Button
                      key={t}
                      type="button"
                      size="sm"
                      variant={channel === t ? "default" : "outline"}
                      aria-pressed={channel === t}
                      className="rounded-full capitalize"
                      onClick={() => setChannel(t)}
                    >
                      {t}
                    </Button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <ActivityWhenField value={when} onChange={setWhen} />
                  {!!clientOpportunities.length && (
                    <NativeSelect size="sm" name="opportunity_id" aria-label="Related opportunity" defaultValue="">
                      <NativeSelectOption value="">No opportunity</NativeSelectOption>
                      {clientOpportunities.map((o) => (
                        <NativeSelectOption key={o.id} value={o.id}>{o.title}</NativeSelectOption>
                      ))}
                    </NativeSelect>
                  )}
                  <Button type="submit" size="sm" disabled={busy}>Save</Button>
                </div>
              </div>
            </form>

            {history.length ? (
              <ol className="m-0 flex list-none flex-col p-0">
                {history.slice(0, 20).map((a) => {
                  const opp = a.opportunity_id ? data.opportunities.find((o) => o.id === a.opportunity_id) : undefined;
                  return (
                    <li key={a.id} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-4 border-t border-border py-4">
                      <span className="flex flex-col gap-1">
                        <span className="font-mono text-xs">{fmtDate(a.created_at)}</span>
                        <span className="font-mono text-xs text-muted-foreground">
                          {new Date(a.created_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}
                        </span>
                        {isUpcoming(a, Date.now()) && <span className="text-xs font-medium">Upcoming</span>}
                        <span className="label-mono">{a.type.replace("_", " ")}</span>
                      </span>
                      <span className="flex min-w-0 flex-col gap-1.5">
                        <span className="whitespace-pre-wrap">{a.text}</span>
                        <span className="text-xs text-muted-foreground">
                          {a.author_email}{opp ? ` · linked to “${opp.title}”` : ""}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className="m-0 text-sm text-muted-foreground">No exchange logged with {person.name} yet.</p>
            )}
          </Card>

          <Card className="gap-1.5 p-6">
            <h2 className="m-0 mb-2.5 text-2xl font-medium tracking-tight">Linked opportunities</h2>
            {links.map((s) => {
              const opp = data.opportunities.find((o) => o.id === s.opportunity_id);
              return (
                <div key={s.opportunity_id} className="flex flex-wrap items-center justify-between gap-3 border-t border-border py-3.5">
                  <div className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2 font-medium">
                      {opp?.title || "Opportunity"}
                      {s.is_primary && <Badge variant="success" className="gap-1"><Star className="size-3" aria-hidden="true" /> Primary</Badge>}
                    </span>
                    <p className="m-0 mt-0.5 text-xs text-muted-foreground">
                      {opp ? `${stageLabel(opp.stage)}${isOpen(opp) ? "" : " (closed)"} · ${money(Number(opp.amount), opp.currency)} · ${amountDetail(opp)}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <NativeSelect size="sm" aria-label="Influence" value={s.influence} disabled={busy} onChange={(e) => setSponsor(s.opportunity_id, e.target.value)}>
                      {Object.entries(INFLUENCE_META).map(([key, meta]) => (
                        <NativeSelectOption key={key} value={key}>{meta.label}</NativeSelectOption>
                      ))}
                    </NativeSelect>
                    <Button
                      variant={s.is_primary ? "default" : "outline"}
                      size="icon-sm"
                      disabled={busy}
                      aria-pressed={s.is_primary}
                      aria-label={s.is_primary ? "Unmark primary champion" : "Mark as primary champion"}
                      title={s.is_primary ? "Unmark primary champion" : "Mark as primary champion"}
                      onClick={() => setPrimary(s.opportunity_id, !s.is_primary)}
                    >
                      <Star />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="text-destructive"
                      disabled={busy}
                      aria-label="Remove from opportunity"
                      title="Remove from opportunity"
                      onClick={() => removeSponsor(s.opportunity_id)}
                    >
                      <X />
                    </Button>
                  </div>
                </div>
              );
            })}
            {!links.length && (
              <p className="m-0 border-t border-border pt-3.5 text-sm text-muted-foreground">
                {clientOpportunities.length ? "Not on any opportunity yet." : `${clientName || "This client"} has no opportunity yet.`}
              </p>
            )}
            {clientOpportunities.some((o) => !links.some((s) => s.opportunity_id === o.id)) && (
              <form
                className="mt-2 flex flex-wrap items-end gap-2 border-t border-border pt-3.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  const id = String(f.get("opportunity_id"));
                  if (id) setSponsor(id, "neutral");
                }}
              >
                <Field className="min-w-48 flex-1 gap-1">
                  <FieldLabel htmlFor="sponsor-on" className="text-xs font-normal text-muted-foreground">Add to an opportunity…</FieldLabel>
                  <NativeSelect id="sponsor-on" size="sm" name="opportunity_id" defaultValue="" required>
                    <NativeSelectOption value="" disabled>Select an opportunity…</NativeSelectOption>
                    {clientOpportunities
                      .filter((o) => !links.some((s) => s.opportunity_id === o.id))
                      .map((o) => (
                        <NativeSelectOption key={o.id} value={o.id}>
                          {o.title} ({o.pricing_model === "regie" ? "Régie" : "Forfait"})
                        </NativeSelectOption>
                      ))}
                  </NativeSelect>
                </Field>
                <Button type="submit" variant="outline" size="sm" disabled={busy}>
                  <Plus data-icon="inline-start" />
                  Add
                </Button>
              </form>
            )}
          </Card>
        </div>

        <aside className="flex min-w-0 flex-[1_1_17rem] flex-col gap-6">
          <EditableCard
            {...cardProps}
            title="Contact details"
            fields={[
              { name: "email", label: "Email", kind: "email", max: 200 },
              { name: "phone", label: "Phone", kind: "tel", max: 40 },
              { name: "linkedin", label: "LinkedIn", kind: "url", max: 300, placeholder: "https://linkedin.com/in/…" },
              { name: "language", label: "Language", kind: "text", max: 50, placeholder: "e.g. French" },
              { name: "preferred_channel", label: "Preferred channel", kind: "select", options: opts(CHANNELS) },
            ]}
          >
            <SideRow label="Email" stack>
              {person.email ? <a href={`mailto:${person.email}`} className="break-all">{person.email}</a> : <Missing />}
            </SideRow>
            <SideRow label="Phone">
              {person.phone ? <a href={`tel:${person.phone}`} className="font-mono text-xs">{person.phone}</a> : <Missing />}
            </SideRow>
            <SideRow label="LinkedIn">
              {person.linkedin ? (
                <a href={person.linkedin} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1">
                  View profile <ExternalLink className="size-3 text-muted-foreground" aria-hidden="true" />
                </a>
              ) : <Missing />}
            </SideRow>
            <SideRow label="Language">{person.language || <Missing />}</SideRow>
            <SideRow label="Preferred channel">{CHANNELS[person.preferred_channel] || <Missing />}</SideRow>
          </EditableCard>

          <EditableCard
            {...cardProps}
            title="Organisation"
            fields={[
              { name: "manager_id", label: "Reports to (N+1)", kind: "person", people: colleagues },
              { name: "in_role_since", label: "In role since", kind: "date" },
              { name: "scope", label: "Scope", kind: "text", max: 500, placeholder: "e.g. Transformation programme, 40 people" },
            ]}
          >
            <div className="flex flex-col gap-2 border-t border-border py-3">
              {manager ? (
                <OrgBox caption="N+1" onClick={() => onOpenPerson(manager.id)}>{manager.name}{manager.role ? `, ${manager.role}` : ""}</OrgBox>
              ) : (
                <span className="rounded-md border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">N+1 not set</span>
              )}
              <div className="ml-4 rounded-md border border-foreground px-3 py-2 text-sm">
                <span className="block text-xs text-muted-foreground">This contact</span>
                {person.name}
              </div>
              {reports.map((r) => (
                <OrgBox key={r.id} caption="N-1" className="ml-8" onClick={() => onOpenPerson(r.id)}>{r.name}{r.role ? `, ${r.role}` : ""}</OrgBox>
              ))}
            </div>
            <SideRow label="Client">
              {clientName ? <button type="button" onClick={onOpenClient} className="text-left underline underline-offset-2">{clientName}</button> : <Missing />}
            </SideRow>
            <SideRow label="In role since">{person.in_role_since ? <span className="font-mono text-xs">{fmtDate(person.in_role_since)}</span> : <Missing />}</SideRow>
            <SideRow label="Scope" stack>{person.scope || <Missing />}</SideRow>
          </EditableCard>

          <EditableCard
            {...cardProps}
            id="buying-decision"
            title="Buying decision"
            fields={[
              { name: "is_decision_maker", label: "Decision-maker (signs or approves)", kind: "bool" },
              { name: "posture", label: "Posture towards us", kind: "select", options: opts(POSTURE_META) },
              { name: "influence", label: "Influence", kind: "select", options: [["high", "High"], ["medium", "Medium"], ["low", "Low"]] },
              { name: "signing_authority", label: "Signature", kind: "text", max: 500, placeholder: "e.g. No, approved by their N+1" },
              { name: "decision_criteria", label: "Decision criteria", kind: "textarea", max: 2000 },
            ]}
          >
            <SideRow label="Decision-maker">{person.is_decision_maker ? "Yes, signs or approves" : "No"}</SideRow>
            <SideRow label="Posture">{POSTURE_META[person.posture] || <Missing />}</SideRow>
            <SideRow label="Influence">{INFLUENCE_LEVEL[person.influence]?.replace(" influence", "") || <Missing />}</SideRow>
            <SideRow label="Signature" stack>{person.signing_authority || <Missing />}</SideRow>
            <SideRow label="Decision criteria" stack><Multiline value={person.decision_criteria} /></SideRow>
            <SideRow label="On opportunities">
              {links.length
                ? links.map((s) => INFLUENCE_META[s.influence]?.label || s.influence).filter((v, i, all) => all.indexOf(v) === i).join(", ")
                : <Missing />}
            </SideRow>
          </EditableCard>

          <EditableCard
            {...cardProps}
            title="Stakes"
            fields={[
              { name: "priorities", label: "Priorities", kind: "textarea", max: 2000 },
              { name: "pain_points", label: "Pain points", kind: "textarea", max: 2000 },
              { name: "ai_maturity", label: "AI maturity", kind: "select", options: opts(AI_MATURITY) },
              { name: "objections", label: "Objections", kind: "textarea", max: 2000 },
            ]}
          >
            <SideRow label="Priorities" stack><Multiline value={person.priorities} /></SideRow>
            <SideRow label="Pain points" stack><Multiline value={person.pain_points} /></SideRow>
            <SideRow label="AI maturity">{AI_MATURITY[person.ai_maturity] || <Missing />}</SideRow>
            <SideRow label="Objections" stack><Multiline value={person.objections} /></SideRow>
          </EditableCard>

          <EditableCard
            {...cardProps}
            title="Relationship"
            fields={[
              { name: "origin", label: "Origin", kind: "select", options: opts(ORIGINS) },
              { name: "known_by", label: "Also knows them", kind: "text", max: 500, placeholder: "Who else at Quicksort" },
            ]}
          >
            <SideRow label="Owner">{client?.owner_email || <Missing />}</SideRow>
            <SideRow label="Origin">{ORIGINS[person.origin] || <Missing />}</SideRow>
            <SideRow label="Also knows them">{person.known_by || <Missing />}</SideRow>
            <SideRow label="Last contact">
              {person.last_contact_at ? <span className="font-mono text-xs">{fmtDate(person.last_contact_at)}</span> : "Never"}
            </SideRow>
            <SideRow label="Exchanges"><span className="font-mono text-xs">{history.length}</span></SideRow>
            <SideRow label="Added"><span className="font-mono text-xs">{fmtDate(person.created_at)}</span></SideRow>
          </EditableCard>

          <EditableCard {...cardProps} title="Notes" fields={[{ name: "notes", label: "Notes", kind: "textarea", max: 5000 }]}>
            <p className="m-0 whitespace-pre-wrap border-t border-border pt-2.5 text-sm">{person.notes || <Missing />}</p>
          </EditableCard>
        </aside>
      </div>

      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <span className="label-mono">Contacts</span>
            <DialogTitle>Edit {person.name}</DialogTitle>
          </DialogHeader>
          <form onSubmit={savePerson}>
            <FieldGroup>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="edit-name">Name</FieldLabel>
                  <Input id="edit-name" name="name" required maxLength={200} defaultValue={person.name} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="edit-role">Role</FieldLabel>
                  <Input id="edit-role" name="role" maxLength={200} defaultValue={person.role} placeholder="e.g. Head of Data" />
                </Field>
                <Field>
                  <FieldLabel htmlFor="edit-email">Email</FieldLabel>
                  <Input id="edit-email" name="email" type="email" maxLength={200} defaultValue={person.email} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="edit-phone">Phone</FieldLabel>
                  <Input id="edit-phone" name="phone" maxLength={40} defaultValue={person.phone} />
                </Field>
                <Field className="sm:col-span-2">
                  <FieldLabel htmlFor="edit-linkedin">LinkedIn</FieldLabel>
                  <Input id="edit-linkedin" name="linkedin" type="url" maxLength={300} defaultValue={person.linkedin} placeholder="https://linkedin.com/in/…" />
                </Field>
              </div>
              <Field orientation="horizontal">
                <Checkbox id="edit-dm" checked={editDecisionMaker} onCheckedChange={(v) => setEditDecisionMaker(v === true)} />
                <FieldLabel htmlFor="edit-dm" className="font-normal">Decision-maker</FieldLabel>
              </Field>
              <p className="m-0 text-xs text-muted-foreground">Posture, influence, organisation and stakes are edited on their own cards with the pencil.</p>
              <DialogFooter className="sm:justify-between">
                <Button type="button" variant="ghost" className="text-destructive" disabled={busy} onClick={() => setConfirmRemove(true)}>
                  <Trash2 data-icon="inline-start" />
                  Remove contact
                </Button>
                <div className="flex flex-col-reverse gap-2 sm:flex-row">
                  <Button type="button" variant="outline" onClick={() => setEditing(false)}>Cancel</Button>
                  <Button type="submit" disabled={busy}>Save contact</Button>
                </div>
              </DialogFooter>
            </FieldGroup>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmRemove} onOpenChange={setConfirmRemove}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {person.name}?</AlertDialogTitle>
            <AlertDialogDescription>They will also be removed from opportunity sponsors.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={removePerson}>Remove</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

const TONE_LABEL: Record<string, string> = {
  hot: "Warm relationship",
  warm: "Cooling",
  cold: "Going cold",
  never: "Never contacted",
};

/** A sidebar card that swaps its rows for a form when the pencil is pressed. */
function EditableCard({
  id,
  title,
  fields,
  person,
  busy,
  onSave,
  children,
}: {
  id?: string;
  title: string;
  fields: FieldSpec[];
  person: SalesContact;
  busy: boolean;
  onSave: (patch: ContactPatch) => Promise<boolean>;
  children: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <Card id={id} className="scroll-mt-6 gap-0 p-6">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="label-mono m-0 font-normal">{title}</h2>
        {!editing && (
          <Button variant="ghost" size="icon-xs" aria-label={`Edit ${title.toLowerCase()}`} title={`Edit ${title.toLowerCase()}`} onClick={() => setEditing(true)}>
            <Pencil />
          </Button>
        )}
      </div>
      {editing ? <FieldsForm person={person} busy={busy} fields={fields} onSave={onSave} onDone={() => setEditing(false)} /> : children}
    </Card>
  );
}

function FieldsForm({
  person,
  busy,
  fields,
  onSave,
  onDone,
}: {
  person: SalesContact;
  busy: boolean;
  fields: FieldSpec[];
  onSave: (patch: ContactPatch) => Promise<boolean>;
  onDone: () => void;
}) {
  const [flags, setFlags] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(fields.filter((f) => f.kind === "bool").map((f) => [f.name, Boolean(person[f.name])])),
  );
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const patch: Record<string, unknown> = {};
    for (const spec of fields) {
      if (spec.kind === "bool") { patch[spec.name] = !!flags[spec.name]; continue; }
      const value = String(f.get(spec.name) ?? "").trim();
      patch[spec.name] = NULLABLE.has(spec.name) && !value ? null : value;
    }
    void onSave(patch as ContactPatch).then((ok) => ok && onDone());
  }
  return (
    <form onSubmit={submit}>
      <FieldGroup className="gap-3.5">
        {fields.map((spec) => {
          const inputId = `cf-${spec.name}`;
          const current = person[spec.name];
          const value = current === null || current === undefined || current === "" ? spec.fallback ?? "" : String(current);
          if (spec.kind === "bool")
            return (
              <Field key={spec.name} orientation="horizontal">
                <Checkbox id={inputId} checked={!!flags[spec.name]} onCheckedChange={(v) => setFlags((s) => ({ ...s, [spec.name]: v === true }))} />
                <FieldLabel htmlFor={inputId} className="font-normal">{spec.label}</FieldLabel>
              </Field>
            );
          return (
            <Field key={spec.name} className="gap-1.5">
              <FieldLabel htmlFor={inputId} className="text-xs font-normal text-muted-foreground">{spec.label}</FieldLabel>
              {spec.kind === "person" ? (
                <PersonSearchField label={spec.label} name={spec.name} people={spec.people || []} defaultValue={value} />
              ) : spec.kind === "select" ? (
                <NativeSelect id={inputId} name={spec.name} size="sm" defaultValue={value}>
                  <NativeSelectOption value="">Not set</NativeSelectOption>
                  {spec.options?.map(([key, label]) => (
                    <NativeSelectOption key={key} value={key}>{label}</NativeSelectOption>
                  ))}
                </NativeSelect>
              ) : spec.kind === "textarea" ? (
                <Textarea id={inputId} name={spec.name} rows={3} maxLength={spec.max} defaultValue={value} placeholder={spec.placeholder} />
              ) : (
                <Input id={inputId} name={spec.name} type={spec.kind} maxLength={spec.max} defaultValue={value} placeholder={spec.placeholder} />
              )}
            </Field>
          );
        })}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onDone}>Cancel</Button>
          <Button type="submit" size="sm" disabled={busy}>Save</Button>
        </div>
      </FieldGroup>
    </form>
  );
}

/** Searchable contact picker for a form; the id travels in a hidden input. */
function PersonSearchField({ label, name, people, defaultValue }: { label: string; name: string; people: SalesContact[]; defaultValue: string }) {
  const [value, setValue] = useState(defaultValue);
  const sorted = [...people].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <>
      <SearchCombobox
        aria-label={label}
        items={sorted}
        getId={personIdOf}
        getLabel={personNameOf}
        matches={(p, q) => `${p.name} ${p.role}`.toLowerCase().includes(q)}
        value={value}
        onPick={setValue}
        onClear={() => setValue("")}
        clearLabel="Clear"
        renderItem={(p) => (
          <span className="flex min-w-0 flex-col">
            <span className="truncate">{p.name}</span>
            {p.role && <span className="truncate text-xs text-muted-foreground">{p.role}</span>}
          </span>
        )}
        placeholder={people.length ? "Search a contact…" : "No other contact at this client"}
        emptyText={(q) => `No contact matches “${q}”`}
        disabled={!people.length}
        selectOnFocus
      />
      <input type="hidden" name={name} value={value} />
    </>
  );
}

const personIdOf = (p: SalesContact) => p.id;
const personNameOf = (p: SalesContact) => p.name;

function OrgBox({ caption, className, onClick, children }: { caption: string; className?: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={cn("rounded-md border border-border px-3 py-2 text-left text-sm transition-colors hover:bg-accent/40", className)}>
      <span className="block text-xs text-muted-foreground">{caption}</span>
      {children}
    </button>
  );
}

function SideRow({ label, stack, children }: { label: string; stack?: boolean; children: ReactNode }) {
  return (
    <div className={cn("grid gap-3 border-t border-border py-2.5 text-sm", stack ? "gap-1" : "grid-cols-[6.5rem_minmax(0,1fr)]")}>
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0">{children}</span>
    </div>
  );
}

function Multiline({ value }: { value: string }) {
  return value ? <span className="whitespace-pre-wrap">{value}</span> : <Missing />;
}

function Missing() {
  return <span className="text-muted-foreground">Not set</span>;
}
