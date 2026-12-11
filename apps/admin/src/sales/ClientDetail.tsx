import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, CalendarDays, Copy, ExternalLink, FileText, Mail, MessageSquare, Paperclip, Pencil, Phone, Plus, Sparkles, Star, StickyNote, Trash2 } from "lucide-react";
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
  AvatarGroup,
  Badge,
  Button,
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  Input,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
  NativeSelect,
  NativeSelectOption,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Textarea,
  buttonVariants,
} from "@quicksort-sas/ui";
import { cn } from "cn";
import { useAssistant } from "../assistant/AssistantProvider.tsx";
import { EmptyState, PageAlerts } from "../ui";
import {
  ACTIVITY_TYPES,
  HEALTH_META,
  INFLUENCE_META,
  STAGES,
  amountDetail,
  daysSince,
  isOpen,
  money,
  stageLabel,
  useSales,
  type SalesActivity,
  type SalesClient,
  type SalesContact,
} from "./data";
import { DateField } from "../DateField";
import { DocumentsPanel } from "../documents/DocumentsPanel";

type Sales = ReturnType<typeof useSales>;

/**
 * Client 360 (sales.md §8.4): company info, health, people inside the
 * client, linked opportunities with régie/forfait labels and sponsor
 * influence, plus the activity timeline with a composer. People and
 * opportunities can be added in context.
 */
export function ClientDetail({
  client,
  sales,
  actorEmail,
  onBack,
}: {
  client: SalesClient;
  sales: Sales;
  actorEmail: string;
  onBack: () => void;
}) {
  const { data, busy, action, logActivity } = sales;
  const [editing, setEditing] = useState(false);
  const [showPerson, setShowPerson] = useState(false);
  const [showOpportunity, setShowOpportunity] = useState(false);
  const [pricingModel, setPricingModel] = useState("regie");
  const [newDecisionMaker, setNewDecisionMaker] = useState(false);
  const [opportunityError, setOpportunityError] = useState("");
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const [openPersonId, setOpenPersonId] = useState<string | null>(null);
  const [activityFilter, setActivityFilter] = useState<string>("all");
  const [composerType, setComposerType] = useState<string>("note");
  const assistant = useAssistant();

  // Decision-makers first, then by name.
  const people = data.people
    .filter((p) => p.client_id === client.id)
    .sort((a, b) => Number(b.is_decision_maker) - Number(a.is_decision_maker) || a.name.localeCompare(b.name));
  const opportunities = data.opportunities.filter((o) => o.client_id === client.id);
  const activities = data.activities.filter((a) => a.client_id === client.id);
  const now = Date.now();
  // The next meeting is the earliest meeting activity dated in the future.
  const nextMeeting = useMemo(
    () =>
      activities
        .filter((a) => a.type === "meeting" && new Date(a.created_at).getTime() > now)
        .sort((a, b) => a.created_at.localeCompare(b.created_at))[0],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.activities, client.id],
  );
  const openOpportunities = opportunities.filter(isOpen);
  const openPipeline = openOpportunities.reduce((sum, o) => sum + Number(o.amount || 0), 0);
  const decisionMakers = people.filter((p) => p.is_decision_maker);
  const openPerson = people.find((p) => p.id === openPersonId) || null;
  const personName = (id: string | null) => (id ? data.people.find((p) => p.id === id)?.name : undefined);
  const visibleActivities = activities.filter((a) => activityFilter === "all" || a.type === activityFilter);
  const activityGroups = groupActivities(visibleActivities, now);
  const furthestStage = Math.max(-1, ...openOpportunities.map((o) => STAGES.findIndex((s) => s.key === o.stage)));

  function saveClient(e: FormEvent<HTMLFormElement>) {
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
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 20),
      health: String(f.get("health")),
      owner_email: String(f.get("owner_email")).trim(),
      notes: String(f.get("notes")).trim(),
      updated_at: new Date().toISOString(),
    };
    void action(async () => {
      const result = await db()
        .from("sales_clients")
        .update(values)
        .eq("id", client.id)
        .select("id")
        .single();
      if (result.error) throw result.error;
      setEditing(false);
    }, "Client updated.");
  }

  function addPerson(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const name = String(f.get("name")).trim();
    if (!name) return;
    void action(async () => {
      const result = await db()
        .from("sales_contacts")
        .insert({
          name,
          role: String(f.get("role")).trim(),
          client_id: client.id,
          email: String(f.get("email")).trim(),
          phone: String(f.get("phone")).trim(),
          linkedin: String(f.get("linkedin")).trim(),
          is_decision_maker: newDecisionMaker,
        })
        .select("id")
        .single();
      if (result.error) throw result.error;
      const note = await db()
        .from("sales_activities")
        .insert({
          client_id: client.id,
          type: "note",
          text: `Added ${name} (${String(f.get("role")).trim() || "contact"}) to the relationship map.`,
          author_email: actorEmail,
        });
      if (note.error) throw note.error;
      setShowPerson(false);
      setNewDecisionMaker(false);
    }, `${name} added to ${client.name}.`);
  }

  function addOpportunity(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const pricingModel = String(f.get("pricing_model"));
    const values = {
      title: String(f.get("title")).trim(),
      client_id: client.id,
      pricing_model: pricingModel,
      tjm: pricingModel === "regie" ? Number(f.get("tjm")) : null,
      estimated_days: pricingModel === "regie" ? Number(f.get("estimated_days")) : null,
      fixed_price: pricingModel === "forfait" ? Number(f.get("fixed_price")) : null,
      expected_close: String(f.get("expected_close") || "") || null,
      owner_email: String(f.get("owner_email")).trim() || actorEmail,
      notes: "",
      updated_at: new Date().toISOString(),
    };
    if (pricingModel === "regie" && (!values.tjm || !values.estimated_days)) {
      setOpportunityError("A régie opportunity needs a TJM and an estimated number of days.");
      return;
    }
    if (pricingModel === "forfait" && !values.fixed_price) {
      setOpportunityError("A forfait opportunity needs a fixed price.");
      return;
    }
    setOpportunityError("");
    void action(async () => {
      const result = await db().from("sales_opportunities").insert(values).select("id").single();
      if (result.error) throw result.error;
      const note = await db()
        .from("sales_activities")
        .insert({
          client_id: client.id,
          opportunity_id: (result.data as { id: string }).id,
          type: "note",
          text: `Opportunity "${values.title}" created (${pricingModel === "regie" ? "régie" : "forfait"}).`,
          author_email: actorEmail,
        });
      if (note.error) throw note.error;
      setShowOpportunity(false);
    }, "Opportunity created.");
  }

  function log(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Keep the element: React clears e.currentTarget once the handler returns.
    const form = e.currentTarget;
    const f = new FormData(form);
    const text = String(f.get("text")).trim();
    if (!text) return;
    void logActivity(
      {
        client_id: client.id,
        opportunity_id: null,
        person_id: String(f.get("person_id") || "") || null,
        type: composerType,
        text,
      },
      "Activity logged.",
    ).then(() => form.reset());
  }

  const idle = daysSince(client.last_activity_at);
  const health = HEALTH_META[client.health];
  const healthTone = client.health === "risk" ? "text-destructive" : client.health === "warning" ? "text-warning" : "text-success";

  const meetingAttendee = nextMeeting ? personName(nextMeeting.person_id) : undefined;
  const meetingDays = nextMeeting ? Math.ceil((new Date(nextMeeting.created_at).getTime() - now) / 86_400_000) : null;

  function scrollTo(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft data-icon="inline-start" />
          Clients
        </Button>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setEditing((v) => !v)}>
            <Pencil data-icon="inline-start" />
            {editing ? "Close editor" : "Edit"}
          </Button>
          <Button variant="outline" size="sm" onClick={() => scrollTo("client-activity")}>
            Log activity
          </Button>
          <Button size="sm" onClick={() => { setOpportunityError(""); setShowOpportunity(true); }}>
            <Plus data-icon="inline-start" />
            New opportunity
          </Button>
        </div>
      </div>

      <header className="flex flex-wrap items-start gap-5">
        <div className="flex size-16 shrink-0 items-center justify-center rounded-xl bg-foreground font-mono text-sm font-medium text-background">
          {initials(client.name, 3)}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          <span className="label-mono">Client 360</span>
          <h1 className="m-0 text-4xl font-medium tracking-tight">{client.name}</h1>
          <div className="flex flex-wrap items-center gap-2">
            <Chip>
              <span className={cn("size-1.5 rounded-full", healthTone.replace("text-", "bg-"))} />
              Health: {(health?.label || client.health).toLowerCase()}
            </Chip>
            {client.industry && <Chip>{client.industry}</Chip>}
            {client.location && <Chip>{client.location}</Chip>}
            {client.website && (
              <a href={client.website} target="_blank" rel="noopener noreferrer" className="no-underline">
                <Chip>
                  {client.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}
                  <ExternalLink className="size-3" />
                </Chip>
              </a>
            )}
          </div>
        </div>
      </header>
      <PageAlerts error={sales.error} message={sales.message} />

      <AlertDialog open={!!removing} onOpenChange={(open) => { if (!open) setRemoving(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removing?.name}?</AlertDialogTitle>
            <AlertDialogDescription>They will also be removed from opportunity sponsors.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const target = removing;
                setRemoving(null);
                setOpenPersonId(null);
                if (!target) return;
                void action(async () => {
                  const result = await db().from("sales_contacts").delete().eq("id", target.id);
                  if (result.error) throw result.error;
                }, `${target.name} removed.`);
              }}
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {editing && (
        <Card>
          <CardHeader>
            <CardTitle>Edit company information</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={saveClient}>
              <FieldGroup>
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField id="cd-name" name="name" label="Company name" defaultValue={client.name} required maxLength={200} />
                  <TextField id="cd-industry" name="industry" label="Industry" defaultValue={client.industry} maxLength={200} />
                  <Field>
                    <FieldLabel htmlFor="cd-size">Size</FieldLabel>
                    <NativeSelect id="cd-size" name="size" defaultValue={client.size}>
                      <NativeSelectOption value="">Unknown</NativeSelectOption>
                      {["1-50", "51-200", "201-1000", "1000+"].map((v) => (
                        <NativeSelectOption key={v} value={v}>{v}</NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </Field>
                  <TextField id="cd-location" name="location" label="Location" defaultValue={client.location} maxLength={200} />
                  <TextField id="cd-website" name="website" label="Website" type="url" defaultValue={client.website} maxLength={300} />
                  <TextField id="cd-revenue" name="revenue" label="Revenue" defaultValue={client.revenue} maxLength={100} />
                  <Field>
                    <FieldLabel htmlFor="cd-health">Health</FieldLabel>
                    <NativeSelect id="cd-health" name="health" defaultValue={client.health}>
                      <NativeSelectOption value="good">Good</NativeSelectOption>
                      <NativeSelectOption value="warning">Warning</NativeSelectOption>
                      <NativeSelectOption value="risk">At risk</NativeSelectOption>
                    </NativeSelect>
                  </Field>
                  <TextField id="cd-owner" name="owner_email" label="Owner" type="email" defaultValue={client.owner_email} maxLength={200} />
                </div>
                <TextField id="cd-tags" name="tags" label="Tags (comma-separated)" defaultValue={(client.tags || []).join(", ")} maxLength={300} />
                <Field>
                  <FieldLabel htmlFor="cd-notes">Notes</FieldLabel>
                  <Textarea id="cd-notes" name="notes" defaultValue={client.notes} rows={3} maxLength={5000} />
                </Field>
                <div>
                  <Button type="submit" disabled={busy}>Save client</Button>
                </div>
              </FieldGroup>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Key figures */}
      <section className="grid overflow-hidden rounded-xl border border-border bg-card [grid-template-columns:repeat(auto-fit,minmax(10.5rem,1fr))]">
        <Kpi label="Next meeting" value={nextMeeting ? new Date(nextMeeting.created_at).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" }) : "—"}>
          {nextMeeting
            ? `${new Date(nextMeeting.created_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} · in ${meetingDays} day${meetingDays === 1 ? "" : "s"}`
            : "None planned"}
        </Kpi>
        <Kpi label="Open pipeline" value={money(openPipeline)}>
          {openOpportunities.length} open {openOpportunities.length === 1 ? "opportunity" : "opportunities"}
        </Kpi>
        <Kpi label="People" value={String(people.length)}>
          {decisionMakers.length} decision-maker{decisionMakers.length === 1 ? "" : "s"}
        </Kpi>
        <Kpi label="Last activity" value={idle === null ? "—" : `${idle} d`}>
          {activities[0] ? activities[0].type.replace("_", " ") : "No activity yet"}
        </Kpi>
        <Kpi label="Revenue" value={client.revenue || "—"}>
          {client.size ? `${client.size} employees` : "Size unknown"}
        </Kpi>
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {/* Left column */}
        <div className="flex min-w-0 flex-col gap-6">
          {/* Next step */}
          <Card>
            <CardHeader>
              <span className="label-mono">Next step</span>
              {meetingDays !== null && (
                <CardAction>
                  <span className="rounded border border-border px-2 py-0.5 font-mono text-xs text-muted-foreground">J−{meetingDays}</span>
                </CardAction>
              )}
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              {nextMeeting ? (
                <>
                  <div className="flex flex-wrap items-start gap-5">
                    <CalendarTile iso={nextMeeting.created_at} />
                    <div className="flex min-w-0 flex-1 basis-72 flex-col gap-2">
                      <h2 className="m-0 text-2xl font-medium leading-tight tracking-tight">{nextMeeting.text}</h2>
                      <p className="m-0 text-sm text-muted-foreground">
                        Meeting · <span className="font-mono">{new Date(nextMeeting.created_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</span>
                        {meetingAttendee && ` · with ${meetingAttendee}`}
                      </p>
                      {!!people.length && (
                        <div className="flex flex-wrap items-center gap-2.5 pt-1">
                          <AvatarGroup>
                            {people.slice(0, 5).map((p) => (
                              <Avatar key={p.id} size="sm">
                                <AvatarFallback className="font-mono text-[10px]">{initials(p.name)}</AvatarFallback>
                              </Avatar>
                            ))}
                          </AvatarGroup>
                          <span className="text-xs text-muted-foreground">{people.map((p) => p.name).join(", ")}</span>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col gap-2.5 border-t border-border pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="label-mono">Meeting documents</span>
                      <Button variant="outline" size="sm" onClick={() => scrollTo("client-documents")}>
                        <Paperclip data-icon="inline-start" />
                        Attach file
                      </Button>
                    </div>
                    <p className="m-0 text-xs text-muted-foreground">Agenda, presentation deck, proposal or NDA: file them under Documents so they stay with {client.name}.</p>
                  </div>
                  <div className="flex flex-wrap gap-2 border-t border-border pt-4">
                    {assistant.enabled && (
                      <Button
                        variant="pivot"
                        onClick={() =>
                          assistant.ask(
                            `Prepare a brief for my meeting "${nextMeeting.text}" with ${client.name} on ${new Date(nextMeeting.created_at).toLocaleString("fr-FR", { dateStyle: "full", timeStyle: "short" })}. Use the client's notes, people and activity history.`,
                          )
                        }
                      >
                        <Sparkles data-icon="inline-start" />
                        Prepare the meeting brief
                      </Button>
                    )}
                    <Button variant="outline" onClick={() => { setOpportunityError(""); setShowOpportunity(true); }}>
                      Create opportunity from it
                    </Button>
                  </div>
                </>
              ) : (
                <EmptyState
                  title="No meeting planned"
                  action={
                    <Button variant="outline" size="sm" onClick={() => { setComposerType("meeting"); scrollTo("client-activity"); }}>
                      <CalendarDays data-icon="inline-start" />
                      Log a meeting
                    </Button>
                  }
                >
                  Book the next meeting with {client.name} to keep the deal moving.
                </EmptyState>
              )}
            </CardContent>
          </Card>

          {/* People */}
          <Card>
            <CardHeader>
              <CardTitle>
                People <span className="font-mono text-sm text-muted-foreground">{people.length}</span>
              </CardTitle>
              <CardAction>
                <Button variant="outline" size="sm" onClick={() => setShowPerson(true)}>
                  <Plus data-icon="inline-start" />
                  Add person
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent>
              {people.length ? (
                <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(15rem,1fr))]">
                  {people.map((p) => (
                    <PersonCard
                      key={p.id}
                      person={p}
                      activities={activities.filter((a) => a.person_id === p.id)}
                      now={now}
                      onOpen={() => setOpenPersonId(p.id)}
                      onLog={() => scrollTo("client-activity")}
                    />
                  ))}
                </div>
              ) : (
                <EmptyState title="No people yet">Add the contacts inside {client.name} to build the relationship map.</EmptyState>
              )}
            </CardContent>
          </Card>

          {/* Activity */}
          <Card id="client-activity" className="scroll-mt-6">
            <CardHeader>
              <CardTitle>Activity</CardTitle>
              <CardAction className="flex flex-wrap gap-1">
                {["all", ...ACTIVITY_TYPES].map((t) => (
                  <Button
                    key={t}
                    size="xs"
                    variant={activityFilter === t ? "default" : "outline"}
                    className="rounded-full capitalize"
                    aria-pressed={activityFilter === t}
                    onClick={() => setActivityFilter(t)}
                  >
                    {t === "all" ? `All ${activities.length}` : `${t}s`}
                  </Button>
                ))}
              </CardAction>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <form className="flex flex-col rounded-lg border border-border bg-background" onSubmit={log}>
                <Input
                  name="text"
                  required
                  maxLength={5000}
                  placeholder="Log a call, email, meeting or note…"
                  aria-label="Activity"
                  className="h-12 border-0 bg-transparent shadow-none focus-visible:ring-0"
                />
                <div className="flex flex-wrap items-center gap-2 border-t border-border p-2">
                  <div className="flex overflow-hidden rounded-md border border-border" role="group" aria-label="Activity type">
                    {ACTIVITY_TYPES.map((t) => (
                      <button
                        key={t}
                        type="button"
                        aria-pressed={composerType === t}
                        onClick={() => setComposerType(t)}
                        className={cn(
                          "h-8 px-2.5 text-xs capitalize",
                          composerType === t ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                  <NativeSelect name="person_id" defaultValue="" aria-label="Related person" size="sm">
                    <NativeSelectOption value="">With: no one</NativeSelectOption>
                    {people.map((p) => (
                      <NativeSelectOption key={p.id} value={p.id}>{p.name}</NativeSelectOption>
                    ))}
                  </NativeSelect>
                  <span className="flex-1" />
                  <Button type="submit" size="sm" disabled={busy}>Log</Button>
                </div>
              </form>
              {activityGroups.length ? (
                <div className="flex flex-col gap-1">
                  {activityGroups.map((group) => (
                    <div key={group.label} className="flex flex-col">
                      <span className="label-mono pb-2 pt-1">{group.label}</span>
                      <ol className="m-0 flex list-none flex-col p-0">
                        {group.items.map((a, i) => (
                          <TimelineItem
                            key={a.id}
                            activity={a}
                            upcoming={group.upcoming}
                            last={i === group.items.length - 1}
                            person={personName(a.person_id)}
                            onAttach={a.type === "meeting" && group.upcoming ? () => scrollTo("client-documents") : undefined}
                          />
                        ))}
                      </ol>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState title={activities.length ? "Nothing in this filter" : "No activity yet"}>
                  Log calls, emails and meetings to keep the relationship history.
                </EmptyState>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right column */}
        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>
                Opportunities <span className="font-mono text-sm text-muted-foreground">{opportunities.length}</span>
              </CardTitle>
              <CardAction>
                <Button variant="outline" size="sm" onClick={() => { setOpportunityError(""); setShowOpportunity(true); }}>
                  <Plus data-icon="inline-start" />
                  Add
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="grid grid-cols-5 gap-1.5" aria-label="Furthest open stage">
                {STAGES.filter((s) => s.key !== "lost" && s.key !== "qualified").map((s) => {
                  const index = STAGES.findIndex((x) => x.key === s.key);
                  const reached = index <= furthestStage;
                  const current = index === furthestStage;
                  return (
                    <div key={s.key} className="flex min-w-0 flex-col gap-1.5">
                      <div className={cn("h-1.5 rounded-full", reached ? "bg-foreground" : "bg-border")} />
                      <span className={cn("break-words text-[11px] leading-tight", current ? "font-medium text-foreground" : "text-muted-foreground")}>{s.label}</span>
                    </div>
                  );
                })}
              </div>
              {opportunities.length ? (
                <ItemGroup>
                  {opportunities.map((o) => {
                    const sponsors = data.sponsors.filter((s) => s.opportunity_id === o.id);
                    return (
                      <Item key={o.id} variant="outline" size="sm">
                        <ItemContent className="min-w-0 gap-1.5">
                          <ItemTitle className="flex-wrap">
                            {o.title}
                            <Badge variant="outline">{o.pricing_model === "regie" ? "Régie" : "Forfait"}</Badge>
                            <Badge variant={o.stage === "won" ? "success" : o.stage === "lost" ? "destructive" : "secondary"}>{stageLabel(o.stage)}</Badge>
                          </ItemTitle>
                          <ItemDescription>
                            <span className="font-mono">{money(Number(o.amount), o.currency)}</span> ({amountDetail(o)}) · <span className="font-mono">{o.probability}%</span>
                            {o.expected_close ? ` · closes ${o.expected_close}` : ""}
                          </ItemDescription>
                          {!!sponsors.length && (
                            <div className="flex flex-wrap gap-1">
                              {sponsors.map((s) => {
                                const person = data.people.find((p) => p.id === s.person_id);
                                return (
                                  <InfluenceBadge key={s.person_id} influence={s.influence} primary={s.is_primary} title={`${INFLUENCE_META[s.influence]?.label} on "${o.title}"`}>
                                    {person?.name || "?"} · {INFLUENCE_META[s.influence]?.label}
                                  </InfluenceBadge>
                                );
                              })}
                            </div>
                          )}
                          {o.lost_reason && <p className="m-0 text-xs text-muted-foreground">Lost: {o.lost_reason}</p>}
                        </ItemContent>
                      </Item>
                    );
                  })}
                </ItemGroup>
              ) : (
                <p className="m-0 rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
                  No opportunity yet.{nextMeeting ? " The next meeting is the natural place to open the first one: scope, estimated value and target close date." : " Create the first one to start the funnel."}
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Company</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <dl className="m-0 grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-sm">
                <Row label="Industry" value={client.industry} />
                <Row label="Size" value={client.size} mono />
                <Row label="Revenue" value={client.revenue} mono />
                <Row label="Location" value={client.location} />
                <Row
                  label="Website"
                  value={
                    client.website ? (
                      <a className="underline underline-offset-4" href={client.website} target="_blank" rel="noopener noreferrer">
                        {client.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}
                      </a>
                    ) : (
                      ""
                    )
                  }
                />
                <Row label="Owner" value={client.owner_email} />
              </dl>
              {!!client.tags?.length && (
                <div className="flex flex-wrap gap-1">
                  {client.tags.map((t) => (
                    <Badge key={t} variant="secondary" className="font-mono normal-case">{t}</Badge>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {client.notes && (
            <Card>
              <CardHeader>
                <CardTitle>About</CardTitle>
              </CardHeader>
              <CardContent>
                <ClampedText text={client.notes} />
              </CardContent>
            </Card>
          )}

          {/* Dossier de référencement, contrat-cadre, NDA… in <clients root>/<Client>/_Societe. */}
          <Card id="client-documents" className="scroll-mt-6">
            <CardHeader>
              <CardTitle>Documents</CardTitle>
            </CardHeader>
            <CardContent>
              <DocumentsPanel owner={{ kind: "client", id: client.id }} title="" />
            </CardContent>
          </Card>
        </div>
      </div>

      <PersonSheet
        person={openPerson}
        client={client}
        activities={openPerson ? activities.filter((a) => a.person_id === openPerson.id) : []}
        colleagues={openPerson ? people.filter((p) => p.id !== openPerson.id) : []}
        sponsorLabels={
          openPerson
            ? data.sponsors
                .filter((s) => s.person_id === openPerson.id)
                .map((s) => `${data.opportunities.find((o) => o.id === s.opportunity_id)?.title || "Opportunity"} · ${INFLUENCE_META[s.influence]?.label}`)
            : []
        }
        now={now}
        busy={busy}
        onClose={() => setOpenPersonId(null)}
        onLog={() => { setOpenPersonId(null); scrollTo("client-activity"); }}
        onRemove={(p) => setRemoving({ id: p.id, name: p.name })}
        onSaveNotes={(p, notes) =>
          void action(async () => {
            const result = await db()
              .from("sales_contacts")
              .update({ notes, updated_at: new Date().toISOString() })
              .eq("id", p.id)
              .select("id")
              .single();
            if (result.error) throw result.error;
          }, `Notes on ${p.name} saved.`)
        }
      />

      <Dialog open={showPerson} onOpenChange={setShowPerson}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Add a person</DialogTitle>
            <DialogDescription>A contact inside {client.name}.</DialogDescription>
          </DialogHeader>
          <form onSubmit={addPerson}>
            <FieldGroup>
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField id="ap-name" name="name" label="Name" required maxLength={200} />
                <TextField id="ap-role" name="role" label="Role" maxLength={200} placeholder="e.g. CTO" />
                <TextField id="ap-email" name="email" label="Email" type="email" maxLength={200} />
                <TextField id="ap-phone" name="phone" label="Phone" maxLength={40} />
                <TextField id="ap-linkedin" name="linkedin" label="LinkedIn" type="url" maxLength={300} placeholder="https://linkedin.com/in/…" />
              </div>
              <Field orientation="horizontal">
                <Checkbox id="ap-dm" checked={newDecisionMaker} onCheckedChange={(v) => setNewDecisionMaker(v === true)} />
                <FieldLabel htmlFor="ap-dm" className="font-normal">Decision-maker</FieldLabel>
              </Field>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setShowPerson(false)}>Cancel</Button>
                <Button type="submit" disabled={busy}>Add</Button>
              </DialogFooter>
            </FieldGroup>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={showOpportunity} onOpenChange={setShowOpportunity}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Add an opportunity</DialogTitle>
            <DialogDescription>For {client.name}.</DialogDescription>
          </DialogHeader>
          <form onSubmit={addOpportunity}>
            <FieldGroup>
              <PageAlerts error={opportunityError} />
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField id="ao-title" name="title" label="Title" required maxLength={200} />
                <Field>
                  <FieldLabel htmlFor="ao-model">Pricing model</FieldLabel>
                  <NativeSelect id="ao-model" name="pricing_model" value={pricingModel} onChange={(e) => { setPricingModel(e.target.value); setOpportunityError(""); }}>
                    <NativeSelectOption value="regie">Régie</NativeSelectOption>
                    <NativeSelectOption value="forfait">Forfait</NativeSelectOption>
                  </NativeSelect>
                </Field>
                {pricingModel === "regie" && (
                  <>
                    <TextField id="ao-tjm" name="tjm" label="TJM (€ / day)" type="number" min="0" step="10" />
                    <TextField id="ao-days" name="estimated_days" label="Estimated days" type="number" min="0" step="1" />
                  </>
                )}
                {pricingModel === "forfait" && (
                  <TextField id="ao-fixed" name="fixed_price" label="Forfait (€)" type="number" min="0" step="100" />
                )}
                <Field>
                  <FieldLabel>Expected close</FieldLabel>
                  <DateField name="expected_close" aria-label="Expected close" />
                </Field>
                <TextField id="ao-owner" name="owner_email" label="Owner" type="email" defaultValue={actorEmail} maxLength={200} />
              </div>
              <FieldDescription>
                {pricingModel === "regie" ? "Régie is priced as TJM × estimated days." : "Forfait is a lump-sum price."} The amount is derived automatically.
              </FieldDescription>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setShowOpportunity(false)}>Cancel</Button>
                <Button type="submit" disabled={busy}>Add</Button>
              </DialogFooter>
            </FieldGroup>
          </form>
        </DialogContent>
      </Dialog>

    </div>
  );
}

const INFLUENCE_VARIANT: Record<string, "success" | "secondary" | "outline" | "destructive"> = {
  champion: "success",
  supporter: "secondary",
  neutral: "outline",
  blocker: "destructive",
};

function InfluenceBadge({ influence, primary, title, children }: { influence: string; primary?: boolean; title?: string; children: ReactNode }) {
  return (
    <Badge variant={INFLUENCE_VARIANT[influence] ?? "outline"} title={title} className="gap-1 normal-case">
      {primary && <Star className="size-3" aria-label="Primary" />}
      {children}
    </Badge>
  );
}

function TextField({ id, label, ...props }: { id: string; label: string } & React.ComponentProps<typeof Input>) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input id={id} {...props} />
    </Field>
  );
}



const ACTIVITY_ICON: Record<string, typeof Mail> = {
  call: Phone,
  email: Mail,
  meeting: CalendarDays,
  note: StickyNote,
};

function initials(name: string, max = 2) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (max > 2 && words[0] && words[0].length <= max && words[0] === words[0].toUpperCase()) return words[0];
  return words.slice(0, 2).map((w) => w[0]?.toUpperCase() || "").join("") || "?";
}


/** Upcoming items first (soonest first), then past items by month, newest first. */
function groupActivities(items: SalesActivity[], now: number) {
  const upcoming = items
    .filter((a) => new Date(a.created_at).getTime() > now)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const past = items
    .filter((a) => new Date(a.created_at).getTime() <= now)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const groups: { label: string; upcoming: boolean; items: SalesActivity[] }[] = [];
  if (upcoming.length) groups.push({ label: "Upcoming", upcoming: true, items: upcoming });
  for (const a of past) {
    const label = new Date(a.created_at).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    const last = groups[groups.length - 1];
    if (last && !last.upcoming && last.label === label) last.items.push(a);
    else groups.push({ label, upcoming: false, items: [a] });
  }
  return groups;
}

function Chip({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border px-2.5 text-xs text-muted-foreground">
      {children}
    </span>
  );
}

function Kpi({ label, value, children }: { label: string; value: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 border-border p-4 [&:not(:last-child)]:border-r">
      <span className="label-mono">{label}</span>
      <span className="truncate font-mono text-lg font-medium">{value}</span>
      <span className="truncate text-xs text-muted-foreground">{children}</span>
    </div>
  );
}

function CalendarTile({ iso }: { iso: string }) {
  const d = new Date(iso);
  return (
    <div className="w-20 shrink-0 overflow-hidden rounded-lg border border-border text-center">
      <div className="bg-muted py-1 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
        {d.toLocaleDateString("en-GB", { month: "short" })}
      </div>
      <div className="pt-2.5 font-mono text-3xl font-medium leading-none">{String(d.getDate()).padStart(2, "0")}</div>
      <div className="pb-2 pt-1 text-xs text-muted-foreground">{d.toLocaleDateString("en-GB", { weekday: "long" })}</div>
    </div>
  );
}

function Row({ label, value, mono }: { label: string; value: ReactNode; mono?: boolean }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn("m-0 min-w-0 [overflow-wrap:anywhere]", mono && "font-mono text-xs leading-5")}>{value || "—"}</dd>
    </>
  );
}

function ClampedText({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const long = text.length > 280;
  return (
    <div className="flex flex-col gap-2">
      <p className={cn("m-0 whitespace-pre-wrap text-sm text-muted-foreground", !expanded && long && "line-clamp-5")}>{text}</p>
      {long && (
        <Button variant="link" size="xs" className="self-start px-0" onClick={() => setExpanded((v) => !v)}>
          {expanded ? "Show less" : "Read more"}
        </Button>
      )}
    </div>
  );
}

function contactStatus(person: SalesContact, activities: SalesActivity[], now: number) {
  const past = activities.filter((a) => new Date(a.created_at).getTime() <= now);
  const next = activities.find((a) => new Date(a.created_at).getTime() > now);
  const last = [...past].sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const lastAt = last?.created_at || person.last_contact_at;
  return { past, next, last, lastAt };
}

function PersonCard({
  person,
  activities,
  now,
  onOpen,
  onLog,
}: {
  person: SalesContact;
  activities: SalesActivity[];
  now: number;
  onOpen: () => void;
  onLog: () => void;
}) {
  const { next, last, lastAt } = contactStatus(person, activities, now);
  return (
    <article className="flex flex-col gap-3.5 rounded-lg border border-border bg-background p-4">
      <div className="flex items-start gap-3">
        <Avatar size="lg" className={person.is_decision_maker ? "ring-1 ring-foreground" : undefined}>
          <AvatarFallback className="font-mono text-xs">{initials(person.name)}</AvatarFallback>
        </Avatar>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={onOpen} className="text-left text-base font-medium underline decoration-border underline-offset-4 hover:decoration-foreground">
              {person.name}
            </button>
            {person.is_decision_maker && <Badge variant="outline">Decision-maker</Badge>}
          </div>
          <span className="text-sm text-muted-foreground">{person.role || "Role not set"}</span>
        </div>
      </div>
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span className={cn("size-1.5 rounded-full", lastAt ? "bg-foreground" : "bg-muted-foreground/50")} />
        {lastAt ? `Last contact ${new Date(lastAt).toLocaleDateString("fr-FR")}${last ? ` · ${last.type}` : ""}` : "Never contacted"}
        {next && ` · next ${next.type} ${new Date(next.created_at).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" })}`}
      </div>
      <div className="flex flex-col gap-1 text-sm">
        <ContactLine icon={Mail} value={person.email} href={person.email ? `mailto:${person.email}` : undefined} copy />
        <ContactLine icon={Phone} value={person.phone} href={person.phone ? `tel:${person.phone}` : undefined} />
        <ContactLine icon={ExternalLink} value={person.linkedin.replace(/^https?:\/\/(www\.)?/, "")} href={person.linkedin || undefined} label="LinkedIn" />
      </div>
      <div className="grid grid-cols-3 rounded-md border border-border">
        <MiniStat label="Activities" value={String(activities.length)} />
        <MiniStat label="Last" value={lastAt ? new Date(lastAt).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" }) : "—"} />
        <MiniStat label="Next" value={next ? new Date(next.created_at).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" }) : "—"} />
      </div>
      {(last || person.notes) && (
        <div className="flex flex-col gap-1">
          <span className="label-mono text-[10px]">{person.notes ? "Notes" : "Last interaction"}</span>
          <p className="m-0 line-clamp-2 text-xs text-muted-foreground">{person.notes || last?.text}</p>
        </div>
      )}
      <div className="flex gap-2 border-t border-border pt-3">
        <Button size="sm" onClick={onOpen}>View details</Button>
        <Button size="sm" variant="outline" onClick={onLog}>Log activity</Button>
      </div>
    </article>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 border-border px-3 py-2 [&:not(:last-child)]:border-r">
      <span className="label-mono text-[10px]">{label}</span>
      <span className="truncate font-mono text-sm">{value}</span>
    </div>
  );
}

function ContactLine({
  icon: Icon,
  value,
  href,
  copy,
  label,
}: {
  icon: typeof Mail;
  value: string;
  href?: string;
  copy?: boolean;
  label?: string;
}) {
  return (
    <div className="flex min-h-8 items-center gap-2.5">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted">
        <Icon className="size-3.5 text-muted-foreground" />
      </span>
      {value ? (
        <a href={href} target={href?.startsWith("http") ? "_blank" : undefined} rel="noopener noreferrer" className="min-w-0 flex-1 break-all no-underline hover:underline">
          {value}
        </a>
      ) : (
        <span className="flex-1 text-muted-foreground">No {label || (Icon === Phone ? "phone" : "email")}</span>
      )}
      {copy && value && (
        <Button variant="ghost" size="icon-xs" aria-label={`Copy ${value}`} title="Copy" onClick={() => void navigator.clipboard?.writeText(value)}>
          <Copy />
        </Button>
      )}
    </div>
  );
}

function TimelineItem({
  activity,
  upcoming,
  last,
  person,
  onAttach,
}: {
  activity: SalesActivity;
  upcoming: boolean;
  last: boolean;
  person?: string;
  onAttach?: () => void;
}) {
  const Icon = ACTIVITY_ICON[activity.type] || MessageSquare;
  return (
    <li className="flex gap-3.5">
      <div className="flex shrink-0 flex-col items-center">
        <span className={cn("flex size-8 items-center justify-center rounded-full border", upcoming ? "border-foreground" : "border-border")}>
          <Icon className="size-4" />
        </span>
        {!last && <span className="min-h-4 w-px flex-1 bg-border" />}
      </div>
      <div className={cn("flex min-w-0 flex-1 flex-col gap-1", !last && "pb-5")}>
        <span className="text-sm font-medium">{activity.text}</span>
        <span className="text-xs text-muted-foreground">
          <span className="capitalize">{activity.type.replace("_", " ")}</span>
          {person && ` · with ${person}`} · <span className="font-mono">{new Date(activity.created_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</span> · {activity.author_email}
        </span>
        {onAttach && (
          <Button variant="outline" size="xs" className="mt-1 self-start" onClick={onAttach}>
            <Paperclip data-icon="inline-start" />
            Attach documents
          </Button>
        )}
      </div>
    </li>
  );
}

function PersonSheet({
  person,
  client,
  activities,
  colleagues,
  sponsorLabels,
  now,
  busy,
  onClose,
  onLog,
  onRemove,
  onSaveNotes,
}: {
  person: SalesContact | null;
  client: SalesClient;
  activities: SalesActivity[];
  colleagues: SalesContact[];
  sponsorLabels: string[];
  now: number;
  busy: boolean;
  onClose: () => void;
  onLog: () => void;
  onRemove: (p: SalesContact) => void;
  onSaveNotes: (p: SalesContact, notes: string) => void;
}) {
  const [notes, setNotes] = useState<{ id: string; value: string } | null>(null);
  const draft = person && notes?.id === person.id ? notes.value : person?.notes || "";
  const stats = person ? contactStatus(person, activities, now) : null;
  const sorted = [...activities].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const first = [...activities].sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
  const count = (type: string) => activities.filter((a) => a.type === type).length;
  return (
    <Sheet open={!!person} onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 sm:max-w-lg">
        {person && stats && (
          <>
            <SheetHeader className="gap-4 border-b border-border p-6">
              <span className="label-mono">Person · {client.name}</span>
              <div className="flex items-center gap-4">
                <Avatar size="lg" className="size-16">
                  <AvatarFallback className="font-mono text-base">{initials(person.name)}</AvatarFallback>
                </Avatar>
                <div className="flex min-w-0 flex-col gap-1.5">
                  <SheetTitle className="text-2xl font-medium tracking-tight">{person.name}</SheetTitle>
                  <div className="flex flex-wrap items-center gap-2">
                    {person.is_decision_maker && <Badge variant="outline">Decision-maker</Badge>}
                    <SheetDescription className="m-0 text-sm">{person.role || "Role not set"}</SheetDescription>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2.5 text-sm text-muted-foreground">
                <span className={cn("size-1.5 shrink-0 rounded-full", stats.lastAt ? "bg-foreground" : "bg-muted-foreground/50")} />
                <span>
                  {stats.lastAt ? `Last contact ${new Date(stats.lastAt).toLocaleDateString("fr-FR")}` : "Never contacted"}
                  {stats.next && ` · next ${stats.next.type} on ${new Date(stats.next.created_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}`}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {person.email && (
                  <a href={`mailto:${person.email}`} className={cn(buttonVariants({ size: "sm" }), "no-underline")}>
                    <Mail data-icon="inline-start" />
                    Email {person.name.split(" ")[0]}
                  </a>
                )}
                <Button size="sm" variant="outline" onClick={onLog}>Log activity</Button>
                <Button size="sm" variant="ghost" className="text-destructive" disabled={busy} onClick={() => onRemove(person)}>
                  <Trash2 data-icon="inline-start" />
                  Remove
                </Button>
              </div>
            </SheetHeader>

            <div className="flex flex-col gap-7 p-6">
              <section className="flex flex-col gap-2.5">
                <h3 className="label-mono m-0">Contact</h3>
                <div className="flex flex-col gap-1 rounded-lg border border-border p-2 text-sm">
                  <ContactLine icon={Mail} value={person.email} href={person.email ? `mailto:${person.email}` : undefined} copy />
                  <ContactLine icon={Phone} value={person.phone} href={person.phone ? `tel:${person.phone}` : undefined} copy />
                  <ContactLine icon={ExternalLink} value={person.linkedin.replace(/^https?:\/\/(www\.)?/, "")} href={person.linkedin || undefined} label="LinkedIn" />
                </div>
              </section>

              <section className="flex flex-col gap-2.5">
                <h3 className="label-mono m-0">Engagement</h3>
                <div className="grid grid-cols-4 rounded-md border border-border">
                  <MiniStat label="Activities" value={String(activities.length)} />
                  <MiniStat label="Emails" value={String(count("email"))} />
                  <MiniStat label="Meetings" value={String(count("meeting"))} />
                  <MiniStat label="First" value={first ? new Date(first.created_at).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" }) : "—"} />
                </div>
              </section>

              {!!sponsorLabels.length && (
                <section className="flex flex-col gap-2.5">
                  <h3 className="label-mono m-0">On opportunities</h3>
                  <div className="flex flex-wrap gap-1">
                    {sponsorLabels.map((l) => <Badge key={l} variant="secondary" className="normal-case">{l}</Badge>)}
                  </div>
                </section>
              )}

              <section className="flex flex-col gap-2.5">
                <h3 className="label-mono m-0">History with {person.name.split(" ")[0]} <span className="font-mono">· {activities.length}</span></h3>
                {sorted.length ? (
                  <ol className="m-0 flex list-none flex-col p-0">
                    {sorted.map((a, i) => (
                      <TimelineItem key={a.id} activity={a} upcoming={new Date(a.created_at).getTime() > now} last={i === sorted.length - 1} />
                    ))}
                  </ol>
                ) : (
                  <p className="m-0 text-sm text-muted-foreground">No activity logged with {person.name} yet.</p>
                )}
              </section>

              {!!colleagues.length && (
                <section className="flex flex-col gap-2.5">
                  <h3 className="label-mono m-0">Around {person.name.split(" ")[0]}</h3>
                  <ul className="m-0 flex list-none flex-col gap-2 p-0">
                    {colleagues.map((c) => (
                      <li key={c.id} className="flex items-center gap-2.5 text-sm">
                        <Avatar size="sm"><AvatarFallback className="font-mono text-[10px]">{initials(c.name)}</AvatarFallback></Avatar>
                        <span>{c.name}</span>
                        <span className="truncate text-muted-foreground">{c.role ? `· ${c.role}` : ""}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section className="flex flex-col gap-2.5">
                <FieldLabel htmlFor="ps-notes" className="label-mono">Notes</FieldLabel>
                <Textarea
                  id="ps-notes"
                  rows={4}
                  maxLength={5000}
                  value={draft}
                  placeholder={`What matters to ${person.name.split(" ")[0]}, priorities, objections…`}
                  onChange={(e) => setNotes({ id: person.id, value: e.target.value })}
                />
                <Button
                  size="sm"
                  variant="outline"
                  className="self-start"
                  disabled={busy || draft === (person.notes || "")}
                  onClick={() => onSaveNotes(person, draft.trim())}
                >
                  <FileText data-icon="inline-start" />
                  Save notes
                </Button>
              </section>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
