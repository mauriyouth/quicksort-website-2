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
import { formatDate, formatDateTime, locale, t, tn } from "@quicksort/i18n";
import { useAssistant } from "../assistant/AssistantProvider.tsx";
import { EmptyState, PageAlerts } from "../ui";
import {
  ACTIVITY_LABELS,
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
        .map((tag) => tag.trim())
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
    }, t("Client updated."));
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
    }, t("{name} added to {client}.", { name, client: client.name }));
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
      setOpportunityError(t("A régie opportunity needs a TJM and an estimated number of days."));
      return;
    }
    if (pricingModel === "forfait" && !values.fixed_price) {
      setOpportunityError(t("A forfait opportunity needs a fixed price."));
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
    }, t("Opportunity created."));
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
      t("Activity logged."),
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
          {t("Clients")}
        </Button>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setEditing((v) => !v)}>
            <Pencil data-icon="inline-start" />
            {editing ? t("Close editor") : t("Edit")}
          </Button>
          <Button variant="outline" size="sm" onClick={() => scrollTo("client-activity")}>
            {t("Log activity")}
          </Button>
          <Button size="sm" onClick={() => { setOpportunityError(""); setShowOpportunity(true); }}>
            <Plus data-icon="inline-start" />
            {t("New opportunity")}
          </Button>
        </div>
      </div>

      <header className="flex flex-wrap items-start gap-5">
        <div className="flex size-16 shrink-0 items-center justify-center rounded-xl bg-foreground font-mono text-sm font-medium text-background">
          {initials(client.name, 3)}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          <span className="label-mono">{t("Client 360")}</span>
          <h1 className="m-0 text-4xl font-medium tracking-tight">{client.name}</h1>
          <div className="flex flex-wrap items-center gap-2">
            <Chip>
              <span className={cn("size-1.5 rounded-full", healthTone.replace("text-", "bg-"))} />
              {t("Health: {health}", { health: (health?.label || client.health).toLowerCase() })}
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
            <AlertDialogTitle>{t("Remove {name}?", { name: removing?.name })}</AlertDialogTitle>
            <AlertDialogDescription>{t("They will also be removed from opportunity sponsors.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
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
                }, t("{name} removed.", { name: target.name }));
              }}
            >
              {t("Remove")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {editing && (
        <Card>
          <CardHeader>
            <CardTitle>{t("Edit company information")}</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={saveClient}>
              <FieldGroup>
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField id="cd-name" name="name" label={t("Company name")} defaultValue={client.name} required maxLength={200} />
                  <TextField id="cd-industry" name="industry" label={t("Industry")} defaultValue={client.industry} maxLength={200} />
                  <Field>
                    <FieldLabel htmlFor="cd-size">{t("Size")}</FieldLabel>
                    <NativeSelect id="cd-size" name="size" defaultValue={client.size}>
                      <NativeSelectOption value="">{t("Unknown")}</NativeSelectOption>
                      {["1-50", "51-200", "201-1000", "1000+"].map((v) => (
                        <NativeSelectOption key={v} value={v}>{v}</NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </Field>
                  <TextField id="cd-location" name="location" label={t("Location")} defaultValue={client.location} maxLength={200} />
                  <TextField id="cd-website" name="website" label={t("Website")} type="url" defaultValue={client.website} maxLength={300} />
                  <TextField id="cd-revenue" name="revenue" label={t("Revenue")} defaultValue={client.revenue} maxLength={100} />
                  <Field>
                    <FieldLabel htmlFor="cd-health">{t("Health")}</FieldLabel>
                    <NativeSelect id="cd-health" name="health" defaultValue={client.health}>
                      <NativeSelectOption value="good">{t("Good")}</NativeSelectOption>
                      <NativeSelectOption value="warning">{t("Warning")}</NativeSelectOption>
                      <NativeSelectOption value="risk">{t("At risk")}</NativeSelectOption>
                    </NativeSelect>
                  </Field>
                  <TextField id="cd-owner" name="owner_email" label={t("Owner")} type="email" defaultValue={client.owner_email} maxLength={200} />
                </div>
                <TextField id="cd-tags" name="tags" label={t("Tags (comma-separated)")} defaultValue={(client.tags || []).join(", ")} maxLength={300} />
                <Field>
                  <FieldLabel htmlFor="cd-notes">{t("Notes")}</FieldLabel>
                  <Textarea id="cd-notes" name="notes" defaultValue={client.notes} rows={3} maxLength={5000} />
                </Field>
                <div>
                  <Button type="submit" disabled={busy}>{t("Save client")}</Button>
                </div>
              </FieldGroup>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Key figures */}
      <section className="grid overflow-hidden rounded-xl border border-border bg-card [grid-template-columns:repeat(auto-fit,minmax(10.5rem,1fr))]">
        <Kpi label={t("Next meeting")} value={nextMeeting ? formatDate(nextMeeting.created_at, { day: "2-digit", month: "2-digit" }) : "—"}>
          {nextMeeting
            ? `${new Date(nextMeeting.created_at).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })} · ${tn(meetingDays ?? 0, "in {count} day", "in {count} days")}`
            : t("None planned")}
        </Kpi>
        <Kpi label={t("Open pipeline")} value={money(openPipeline)}>
          {tn(openOpportunities.length, "{count} open opportunity", "{count} open opportunities")}
        </Kpi>
        <Kpi label={t("People||contacts")} value={String(people.length)}>
          {tn(decisionMakers.length, "{count} decision-maker", "{count} decision-makers")}
        </Kpi>
        <Kpi label={t("Last activity")} value={idle === null ? "—" : t("{days} d", { days: idle })}>
          {activities[0] ? ACTIVITY_LABELS[activities[0].type] ?? activities[0].type.replace("_", " ") : t("No activity yet")}
        </Kpi>
        <Kpi label={t("Revenue")} value={client.revenue || "—"}>
          {client.size ? t("{size} employees", { size: client.size }) : t("Size unknown")}
        </Kpi>
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {/* Left column */}
        <div className="flex min-w-0 flex-col gap-6">
          {/* Next step */}
          <Card>
            <CardHeader>
              <span className="label-mono">{t("Next step")}</span>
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
                        {t("Meeting")} · <span className="font-mono">{formatDateTime(nextMeeting.created_at, { dateStyle: "short", timeStyle: "short" })}</span>
                        {meetingAttendee && ` · ${t("with {name}", { name: meetingAttendee })}`}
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
                      <span className="label-mono">{t("Meeting documents")}</span>
                      <Button variant="outline" size="sm" onClick={() => scrollTo("client-documents")}>
                        <Paperclip data-icon="inline-start" />
                        {t("Attach file")}
                      </Button>
                    </div>
                    <p className="m-0 text-xs text-muted-foreground">{t("Agenda, presentation deck, proposal or NDA: file them under Documents so they stay with {client}.", { client: client.name })}</p>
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
                        {t("Prepare the meeting brief")}
                      </Button>
                    )}
                    <Button variant="outline" onClick={() => { setOpportunityError(""); setShowOpportunity(true); }}>
                      {t("Create opportunity from it")}
                    </Button>
                  </div>
                </>
              ) : (
                <EmptyState
                  title={t("No meeting planned")}
                  action={
                    <Button variant="outline" size="sm" onClick={() => { setComposerType("meeting"); scrollTo("client-activity"); }}>
                      <CalendarDays data-icon="inline-start" />
                      {t("Log a meeting")}
                    </Button>
                  }
                >
                  {t("Book the next meeting with {client} to keep the deal moving.", { client: client.name })}
                </EmptyState>
              )}
            </CardContent>
          </Card>

          {/* People */}
          <Card>
            <CardHeader>
              <CardTitle>
                {t("People||contacts")} <span className="font-mono text-sm text-muted-foreground">{people.length}</span>
              </CardTitle>
              <CardAction>
                <Button variant="outline" size="sm" onClick={() => setShowPerson(true)}>
                  <Plus data-icon="inline-start" />
                  {t("Add person")}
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
                <EmptyState title={t("No people yet")}>{t("Add the contacts inside {client} to build the relationship map.", { client: client.name })}</EmptyState>
              )}
            </CardContent>
          </Card>

          {/* Activity */}
          <Card id="client-activity" className="scroll-mt-6">
            <CardHeader>
              <CardTitle>{t("Activity")}</CardTitle>
              <CardAction className="flex flex-wrap gap-1">
                {["all", ...ACTIVITY_TYPES].map((type) => (
                  <Button
                    key={type}
                    size="xs"
                    variant={activityFilter === type ? "default" : "outline"}
                    className="rounded-full capitalize"
                    aria-pressed={activityFilter === type}
                    onClick={() => setActivityFilter(type)}
                  >
                    {type === "all" ? t("All {count}||activities", { count: activities.length }) : ACTIVITY_PLURALS[type]}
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
                  placeholder={t("Log a call, email, meeting or note…")}
                  aria-label={t("Activity")}
                  className="h-12 border-0 bg-transparent shadow-none focus-visible:ring-0"
                />
                <div className="flex flex-wrap items-center gap-2 border-t border-border p-2">
                  <div className="flex overflow-hidden rounded-md border border-border" role="group" aria-label={t("Activity type")}>
                    {ACTIVITY_TYPES.map((type) => (
                      <button
                        key={type}
                        type="button"
                        aria-pressed={composerType === type}
                        onClick={() => setComposerType(type)}
                        className={cn(
                          "h-8 px-2.5 text-xs capitalize",
                          composerType === type ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {ACTIVITY_LABELS[type]}
                      </button>
                    ))}
                  </div>
                  <NativeSelect name="person_id" defaultValue="" aria-label={t("Related person")} size="sm">
                    <NativeSelectOption value="">{t("With: no one")}</NativeSelectOption>
                    {people.map((p) => (
                      <NativeSelectOption key={p.id} value={p.id}>{p.name}</NativeSelectOption>
                    ))}
                  </NativeSelect>
                  <span className="flex-1" />
                  <Button type="submit" size="sm" disabled={busy}>{t("Log")}</Button>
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
                <EmptyState title={activities.length ? t("Nothing in this filter") : t("No activity yet")}>
                  {t("Log calls, emails and meetings to keep the relationship history.")}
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
                {t("Opportunities")} <span className="font-mono text-sm text-muted-foreground">{opportunities.length}</span>
              </CardTitle>
              <CardAction>
                <Button variant="outline" size="sm" onClick={() => { setOpportunityError(""); setShowOpportunity(true); }}>
                  <Plus data-icon="inline-start" />
                  {t("Add")}
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="grid grid-cols-5 gap-1.5" aria-label={t("Furthest open stage")}>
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
                            {o.expected_close ? ` · ${t("closes {date}", { date: o.expected_close })}` : ""}
                          </ItemDescription>
                          {!!sponsors.length && (
                            <div className="flex flex-wrap gap-1">
                              {sponsors.map((s) => {
                                const person = data.people.find((p) => p.id === s.person_id);
                                return (
                                  <InfluenceBadge key={s.person_id} influence={s.influence} primary={s.is_primary} title={t("{influence} on \"{title}\"", { influence: INFLUENCE_META[s.influence]?.label, title: o.title })}>
                                    {person?.name || "?"} · {INFLUENCE_META[s.influence]?.label}
                                  </InfluenceBadge>
                                );
                              })}
                            </div>
                          )}
                          {o.lost_reason && <p className="m-0 text-xs text-muted-foreground">{t("Lost: {reason}", { reason: o.lost_reason })}</p>}
                        </ItemContent>
                      </Item>
                    );
                  })}
                </ItemGroup>
              ) : (
                <p className="m-0 rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
                  {t("No opportunity yet.")} {nextMeeting ? t("The next meeting is the natural place to open the first one: scope, estimated value and target close date.") : t("Create the first one to start the funnel.")}
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("Company")}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <dl className="m-0 grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-sm">
                <Row label={t("Industry")} value={client.industry} />
                <Row label={t("Size")} value={client.size} mono />
                <Row label={t("Revenue")} value={client.revenue} mono />
                <Row label={t("Location")} value={client.location} />
                <Row
                  label={t("Website")}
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
                <Row label={t("Owner")} value={client.owner_email} />
              </dl>
              {!!client.tags?.length && (
                <div className="flex flex-wrap gap-1">
                  {client.tags.map((tag) => (
                    <Badge key={tag} variant="secondary" className="font-mono normal-case">{tag}</Badge>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {client.notes && (
            <Card>
              <CardHeader>
                <CardTitle>{t("About")}</CardTitle>
              </CardHeader>
              <CardContent>
                <ClampedText text={client.notes} />
              </CardContent>
            </Card>
          )}

          {/* Dossier de référencement, contrat-cadre, NDA… in <clients root>/<Client>/_Societe. */}
          <Card id="client-documents" className="scroll-mt-6">
            <CardHeader>
              <CardTitle>{t("Documents")}</CardTitle>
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
                .map((s) => `${data.opportunities.find((o) => o.id === s.opportunity_id)?.title || t("Opportunity")} · ${INFLUENCE_META[s.influence]?.label}`)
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
          }, t("Notes on {name} saved.", { name: p.name }))
        }
      />

      <Dialog open={showPerson} onOpenChange={setShowPerson}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("Add a person")}</DialogTitle>
            <DialogDescription>{t("A contact inside {client}.", { client: client.name })}</DialogDescription>
          </DialogHeader>
          <form onSubmit={addPerson}>
            <FieldGroup>
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField id="ap-name" name="name" label={t("Name")} required maxLength={200} />
                <TextField id="ap-role" name="role" label={t("Role")} maxLength={200} placeholder={t("e.g. CTO")} />
                <TextField id="ap-email" name="email" label={t("Email")} type="email" maxLength={200} />
                <TextField id="ap-phone" name="phone" label={t("Phone")} maxLength={40} />
                <TextField id="ap-linkedin" name="linkedin" label="LinkedIn" type="url" maxLength={300} placeholder="https://linkedin.com/in/…" />
              </div>
              <Field orientation="horizontal">
                <Checkbox id="ap-dm" checked={newDecisionMaker} onCheckedChange={(v) => setNewDecisionMaker(v === true)} />
                <FieldLabel htmlFor="ap-dm" className="font-normal">{t("Decision-maker")}</FieldLabel>
              </Field>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setShowPerson(false)}>{t("Cancel")}</Button>
                <Button type="submit" disabled={busy}>{t("Add")}</Button>
              </DialogFooter>
            </FieldGroup>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={showOpportunity} onOpenChange={setShowOpportunity}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("Add an opportunity")}</DialogTitle>
            <DialogDescription>{t("For {client}.", { client: client.name })}</DialogDescription>
          </DialogHeader>
          <form onSubmit={addOpportunity}>
            <FieldGroup>
              <PageAlerts error={opportunityError} />
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField id="ao-title" name="title" label={t("Title")} required maxLength={200} />
                <Field>
                  <FieldLabel htmlFor="ao-model">{t("Pricing model")}</FieldLabel>
                  <NativeSelect id="ao-model" name="pricing_model" value={pricingModel} onChange={(e) => { setPricingModel(e.target.value); setOpportunityError(""); }}>
                    <NativeSelectOption value="regie">Régie</NativeSelectOption>
                    <NativeSelectOption value="forfait">Forfait</NativeSelectOption>
                  </NativeSelect>
                </Field>
                {pricingModel === "regie" && (
                  <>
                    <TextField id="ao-tjm" name="tjm" label={t("TJM (€ / day)")} type="number" min="0" step="10" />
                    <TextField id="ao-days" name="estimated_days" label={t("Estimated days")} type="number" min="0" step="1" />
                  </>
                )}
                {pricingModel === "forfait" && (
                  <TextField id="ao-fixed" name="fixed_price" label="Forfait (€)" type="number" min="0" step="100" />
                )}
                <Field>
                  <FieldLabel>{t("Expected close")}</FieldLabel>
                  <DateField name="expected_close" aria-label={t("Expected close")} />
                </Field>
                <TextField id="ao-owner" name="owner_email" label={t("Owner")} type="email" defaultValue={actorEmail} maxLength={200} />
              </div>
              <FieldDescription>
                {pricingModel === "regie" ? t("Régie is priced as TJM × estimated days.") : t("Forfait is a lump-sum price.")} {t("The amount is derived automatically.")}
              </FieldDescription>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setShowOpportunity(false)}>{t("Cancel")}</Button>
                <Button type="submit" disabled={busy}>{t("Add")}</Button>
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
      {primary && <Star className="size-3" aria-label={t("Primary")} />}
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



/** Filter chips: the activity types in the plural. */
const ACTIVITY_PLURALS: Record<string, string> = {
  call: t("calls"),
  email: t("emails"),
  meeting: t("meetings"),
  note: t("notes"),
};

const activityLabel = (type: string) => ACTIVITY_LABELS[type] ?? type.replace("_", " ");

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
  if (upcoming.length) groups.push({ label: t("Upcoming"), upcoming: true, items: upcoming });
  for (const a of past) {
    const label = formatDate(a.created_at, { month: "long", year: "numeric" });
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
        {formatDate(d, { month: "short" })}
      </div>
      <div className="pt-2.5 font-mono text-3xl font-medium leading-none">{String(d.getDate()).padStart(2, "0")}</div>
      <div className="pb-2 pt-1 text-xs text-muted-foreground">{formatDate(d, { weekday: "long" })}</div>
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
          {expanded ? t("Show less") : t("Read more")}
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
            {person.is_decision_maker && <Badge variant="outline">{t("Decision-maker")}</Badge>}
          </div>
          <span className="text-sm text-muted-foreground">{person.role || t("Role not set")}</span>
        </div>
      </div>
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span className={cn("size-1.5 rounded-full", lastAt ? "bg-foreground" : "bg-muted-foreground/50")} />
        {lastAt ? `${t("Last contact {date}", { date: formatDate(lastAt, { day: "2-digit", month: "2-digit", year: "numeric" }) })}${last ? ` · ${activityLabel(last.type)}` : ""}` : t("Never contacted")}
        {next && ` · ${t("next {type} {date}", { type: activityLabel(next.type), date: formatDate(next.created_at, { day: "2-digit", month: "2-digit" }) })}`}
      </div>
      <div className="flex flex-col gap-1 text-sm">
        <ContactLine icon={Mail} value={person.email} href={person.email ? `mailto:${person.email}` : undefined} copy />
        <ContactLine icon={Phone} value={person.phone} href={person.phone ? `tel:${person.phone}` : undefined} />
        <ContactLine icon={ExternalLink} value={person.linkedin.replace(/^https?:\/\/(www\.)?/, "")} href={person.linkedin || undefined} label="LinkedIn" />
      </div>
      <div className="grid grid-cols-3 rounded-md border border-border">
        <MiniStat label={t("Activities")} value={String(activities.length)} />
        <MiniStat label={t("Last||contact")} value={lastAt ? formatDate(lastAt, { day: "2-digit", month: "2-digit" }) : "—"} />
        <MiniStat label={t("Next||contact")} value={next ? formatDate(next.created_at, { day: "2-digit", month: "2-digit" }) : "—"} />
      </div>
      {(last || person.notes) && (
        <div className="flex flex-col gap-1">
          <span className="label-mono text-[10px]">{person.notes ? t("Notes") : t("Last interaction")}</span>
          <p className="m-0 line-clamp-2 text-xs text-muted-foreground">{person.notes || last?.text}</p>
        </div>
      )}
      <div className="flex gap-2 border-t border-border pt-3">
        <Button size="sm" onClick={onOpen}>{t("View details")}</Button>
        <Button size="sm" variant="outline" onClick={onLog}>{t("Log activity")}</Button>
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
        <span className="flex-1 text-muted-foreground">{label ? t("No {label}", { label }) : Icon === Phone ? t("No phone") : t("No email")}</span>
      )}
      {copy && value && (
        <Button variant="ghost" size="icon-xs" aria-label={t("Copy {value}", { value })} title={t("Copy")} onClick={() => void navigator.clipboard?.writeText(value)}>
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
          <span className="capitalize">{activityLabel(activity.type)}</span>
          {person && ` · ${t("with {name}", { name: person })}`} · <span className="font-mono">{formatDateTime(activity.created_at, { dateStyle: "short", timeStyle: "short" })}</span> · {activity.author_email}
        </span>
        {onAttach && (
          <Button variant="outline" size="xs" className="mt-1 self-start" onClick={onAttach}>
            <Paperclip data-icon="inline-start" />
            {t("Attach documents")}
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
              <span className="label-mono">{t("Person · {client}", { client: client.name })}</span>
              <div className="flex items-center gap-4">
                <Avatar size="lg" className="size-16">
                  <AvatarFallback className="font-mono text-base">{initials(person.name)}</AvatarFallback>
                </Avatar>
                <div className="flex min-w-0 flex-col gap-1.5">
                  <SheetTitle className="text-2xl font-medium tracking-tight">{person.name}</SheetTitle>
                  <div className="flex flex-wrap items-center gap-2">
                    {person.is_decision_maker && <Badge variant="outline">{t("Decision-maker")}</Badge>}
                    <SheetDescription className="m-0 text-sm">{person.role || t("Role not set")}</SheetDescription>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2.5 text-sm text-muted-foreground">
                <span className={cn("size-1.5 shrink-0 rounded-full", stats.lastAt ? "bg-foreground" : "bg-muted-foreground/50")} />
                <span>
                  {stats.lastAt ? t("Last contact {date}", { date: formatDate(stats.lastAt, { day: "2-digit", month: "2-digit", year: "numeric" }) }) : t("Never contacted")}
                  {stats.next && ` · ${t("next {type} on {date}", { type: activityLabel(stats.next.type), date: formatDateTime(stats.next.created_at, { dateStyle: "short", timeStyle: "short" }) })}`}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {person.email && (
                  <a href={`mailto:${person.email}`} className={cn(buttonVariants({ size: "sm" }), "no-underline")}>
                    <Mail data-icon="inline-start" />
                    {t("Email {name}", { name: person.name.split(" ")[0] })}
                  </a>
                )}
                <Button size="sm" variant="outline" onClick={onLog}>{t("Log activity")}</Button>
                <Button size="sm" variant="ghost" className="text-destructive" disabled={busy} onClick={() => onRemove(person)}>
                  <Trash2 data-icon="inline-start" />
                  {t("Remove")}
                </Button>
              </div>
            </SheetHeader>

            <div className="flex flex-col gap-7 p-6">
              <section className="flex flex-col gap-2.5">
                <h3 className="label-mono m-0">{t("Contact")}</h3>
                <div className="flex flex-col gap-1 rounded-lg border border-border p-2 text-sm">
                  <ContactLine icon={Mail} value={person.email} href={person.email ? `mailto:${person.email}` : undefined} copy />
                  <ContactLine icon={Phone} value={person.phone} href={person.phone ? `tel:${person.phone}` : undefined} copy />
                  <ContactLine icon={ExternalLink} value={person.linkedin.replace(/^https?:\/\/(www\.)?/, "")} href={person.linkedin || undefined} label="LinkedIn" />
                </div>
              </section>

              <section className="flex flex-col gap-2.5">
                <h3 className="label-mono m-0">{t("Engagement")}</h3>
                <div className="grid grid-cols-4 rounded-md border border-border">
                  <MiniStat label={t("Activities")} value={String(activities.length)} />
                  <MiniStat label={t("Emails")} value={String(count("email"))} />
                  <MiniStat label={t("Meetings")} value={String(count("meeting"))} />
                  <MiniStat label={t("First||contact")} value={first ? formatDate(first.created_at, { day: "2-digit", month: "2-digit" }) : "—"} />
                </div>
              </section>

              {!!sponsorLabels.length && (
                <section className="flex flex-col gap-2.5">
                  <h3 className="label-mono m-0">{t("On opportunities")}</h3>
                  <div className="flex flex-wrap gap-1">
                    {sponsorLabels.map((l) => <Badge key={l} variant="secondary" className="normal-case">{l}</Badge>)}
                  </div>
                </section>
              )}

              <section className="flex flex-col gap-2.5">
                <h3 className="label-mono m-0">{t("History with {name}", { name: person.name.split(" ")[0] })} <span className="font-mono">· {activities.length}</span></h3>
                {sorted.length ? (
                  <ol className="m-0 flex list-none flex-col p-0">
                    {sorted.map((a, i) => (
                      <TimelineItem key={a.id} activity={a} upcoming={new Date(a.created_at).getTime() > now} last={i === sorted.length - 1} />
                    ))}
                  </ol>
                ) : (
                  <p className="m-0 text-sm text-muted-foreground">{t("No activity logged with {name} yet.", { name: person.name })}</p>
                )}
              </section>

              {!!colleagues.length && (
                <section className="flex flex-col gap-2.5">
                  <h3 className="label-mono m-0">{t("Around {name}", { name: person.name.split(" ")[0] })}</h3>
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
                <FieldLabel htmlFor="ps-notes" className="label-mono">{t("Notes")}</FieldLabel>
                <Textarea
                  id="ps-notes"
                  rows={4}
                  maxLength={5000}
                  value={draft}
                  placeholder={t("What matters to {name}, priorities, objections…", { name: person.name.split(" ")[0] })}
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
                  {t("Save notes")}
                </Button>
              </section>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
