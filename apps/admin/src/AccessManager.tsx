import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Crown, History, RefreshCw, ShieldCheck, UserPlus } from "lucide-react";
import { db, errorMessage, type Row } from "@quicksort/hr-db";
import { formatDate } from "@quicksort/hr-ui";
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
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Field,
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
} from "@quicksort-sas/ui";
import { t, tn, tNode } from "@quicksort/i18n";
import { cn } from "cn";
import { EmptyState, PageAlerts, StatusBadge } from "./ui";

type Confirmation = { email: string; decision: string };

const CONFIRM_LABEL: Record<string, string> = {
  approved: t("Confirm approval"),
  revoked: t("Confirm revocation"),
  rejected: t("Confirm rejection"),
};

/** An access decision as it reads in a sentence ("approved"). */
const DECISION_LABEL: Record<string, string> = {
  approved: t("approved||access"),
  revoked: t("revoked||access"),
  rejected: t("rejected||access"),
};
const decisionLabel = (decision: string) => DECISION_LABEL[decision] ?? decision;

export function AccessManager() {
  const [requests, setRequests] = useState<Row<"admin_access_requests">[]>([]),
    [profiles, setProfiles] = useState<Row<"profiles">[]>([]),
    [roles, setRoles] = useState<Row<"user_roles">[]>([]),
    [owners, setOwners] = useState<Row<"portal_owners">[]>([]),
    [audit, setAudit] = useState<Row<"admin_access_audit">[]>([]);
  const [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [grantRole, setGrantRole] = useState("employee");
  const [teamFilter, setTeamFilter] = useState("all");
  const [showPast, setShowPast] = useState(false);
  const load = useCallback(async () => {
    try {
      const results = await Promise.all([
        db().from("admin_access_requests").select("*").order("created_at", { ascending: false }),
        db().from("profiles").select("*"),
        db().from("user_roles").select("*"),
        db().from("portal_owners").select("*"),
        db().from("admin_access_audit").select("*").order("created_at", { ascending: false }).limit(50),
      ]);
      for (const r of results) if (r.error) throw r.error;
      setRequests(results[0].data || []);
      setProfiles(results[1].data || []);
      setRoles(results[2].data || []);
      setOwners(results[3].data || []);
      setAudit(results[4].data || []);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const email = (id: string) => profiles.find((p) => p.id === id)?.email || id;
  const isOwner = (id: string) => owners.some((o) => o.user_id === id);
  async function decide() {
    if (!confirmation) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const { error } = await db().rpc("review_admin_access", { target_email: confirmation.email, decision: confirmation.decision });
      if (error) throw error;
      setMessage(t("Access {decision} for {email}.", { decision: decisionLabel(confirmation.decision), email: confirmation.email }));
      setConfirmation(null);
      await load();
    } catch (e) {
      setError(errorMessage(e));
      setConfirmation(null);
    } finally {
      setBusy(false);
    }
  }
  async function assignRole(target: string, role: string, form: HTMLFormElement) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const { error } = await db().rpc("assign_workspace_role", { target_email: target, role });
      if (error) throw error;
      setMessage(t("{role} rights assigned for {email}.", { role: ROLE_META[role]?.label ?? role, email: target }));
      form.reset();
      setGrantRole("employee");
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function removeRole(userId: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const { error } = await db().rpc("assign_workspace_role", { target_email: email(userId), role: "candidate" });
      if (error) throw error;
      setMessage(t("Workspace rights removed for {email}.", { email: email(userId) }));
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  function grant(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const target = String(f.get("email")).trim();
    if (!target) return;
    // Admin goes through the reviewed approval flow; staff rights are direct.
    if (grantRole === "admin") setConfirmation({ email: target, decision: "approved" });
    else void assignRole(target, grantRole, form);
  }
  const staffRoles = (["employee", "hr", "sales"] as const).flatMap((r) => roles.filter((x) => x.role === r));
  const admins = roles.filter((r) => r.role === "admin");
  const pending = requests.filter((r) => r.status === "pending");
  const pastRequests = requests.filter((r) => r.status !== "pending");
  const members = [
    ...admins.map((r) => ({ user_id: r.user_id, role: isOwner(r.user_id) ? "owner" : "admin" })),
    ...staffRoles.map((r) => ({ user_id: r.user_id, role: r.role as string })),
  ];
  const visibleMembers = members.filter((m) => teamFilter === "all" || m.role === teamFilter || (teamFilter === "admin" && m.role === "owner"));
  const teamTabs = [
    { key: "all", label: t("All"), count: members.length },
    { key: "admin", label: t("Admins"), count: admins.length },
    { key: "hr", label: t("HR"), count: roles.filter((r) => r.role === "hr").length },
    { key: "sales", label: t("Sales||role"), count: roles.filter((r) => r.role === "sales").length },
    { key: "employee", label: t("Employees"), count: roles.filter((r) => r.role === "employee").length },
  ];
  return (
    <div className="flex flex-col gap-6">
      <PageAlerts error={error} message={message} />

      <AlertDialog open={!!confirmation} onOpenChange={(open) => { if (!open && !busy) setConfirmation(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Confirm access change")}</AlertDialogTitle>
            <AlertDialogDescription>
              {tNode("{email} will have their admin access {decision}.", {
                email: <strong className="text-foreground">{confirmation?.email}</strong>,
                decision: <strong className="text-foreground">{decisionLabel(confirmation?.decision ?? "")}</strong>,
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{t("Cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant={confirmation?.decision === "approved" ? "default" : "destructive"}
              disabled={busy}
              onClick={() => void decide()}
            >
              {CONFIRM_LABEL[confirmation?.decision ?? ""] ?? t("Confirm {decision}", { decision: confirmation?.decision })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <span className="label-mono">{t("Administration")}</span>
          <h1 className="m-0 text-3xl font-medium tracking-tight">{t("Admin access")}</h1>
          <p className="m-0 text-sm text-muted-foreground">{t("Who can sign in to Quicksort OS, and what they can see.")}</p>
        </div>
        <Button variant="outline" disabled={loading} onClick={() => void load()}>
          <RefreshCw data-icon="inline-start" className={cn(loading && "animate-spin")} />
          {t("Refresh")}
        </Button>
      </header>

      <section className="grid overflow-hidden rounded-xl border border-border bg-card [grid-template-columns:repeat(auto-fit,minmax(10rem,1fr))]" aria-label={t("Summary")}>
        <Stat label={t("Pending requests")} value={pending.length} hint={pending.length ? t("waiting for your review") : t("nothing to review")} pivot={pending.length > 0} />
        <Stat label={t("Administrators")} value={admins.length} hint={tn(owners.length, "{count} owner, protected", "{count} owners, protected")} />
        <Stat label={t("Staff rights")} value={staffRoles.length} hint={t("employee, HR or sales")} />
        <Stat label={t("Recent changes")} value={audit.length} hint={audit[0] ? t("last {date}", { date: formatDate(audit[0].created_at) }) : t("none yet")} />
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          <Section
            title={t("Access requests")}
            count={pending.length}
            description={t("People who signed in and asked for admin access.")}
          >
            {loading ? (
              <p role="status" className="m-0 text-sm text-muted-foreground">{t("Loading access requests…")}</p>
            ) : pending.length === 0 ? (
              <EmptyState title={t("You're all caught up")}>{t("New requests appear here after someone signs in and asks for access.")}</EmptyState>
            ) : (
              <ItemGroup>
                {pending.map((r) => (
                  <PersonRow
                    key={r.user_id}
                    title={email(r.user_id)}
                    status={r.status}
                    detail={t("Requested {date}", { date: formatDate(r.created_at) })}
                    actions={
                      <>
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirmation({ email: email(r.user_id), decision: "rejected" })}>
                          {t("Reject||access")}
                        </Button>
                        <Button size="sm" disabled={busy} onClick={() => setConfirmation({ email: email(r.user_id), decision: "approved" })}>
                          {t("Approve")}
                        </Button>
                      </>
                    }
                  />
                ))}
              </ItemGroup>
            )}
            {pastRequests.length > 0 && (
              <div className="flex flex-col gap-2 border-t border-border pt-3">
                <Button variant="link" size="xs" className="self-start px-0" aria-expanded={showPast} onClick={() => setShowPast((v) => !v)}>
                  {showPast ? t("Hide past requests ({count})", { count: pastRequests.length }) : t("Show past requests ({count})", { count: pastRequests.length })}
                </Button>
                {showPast && (
                  <ItemGroup>
                    {pastRequests.map((r) => (
                      <PersonRow
                        key={r.user_id}
                        title={email(r.user_id)}
                        status={r.status}
                        detail={t("Requested {date}", { date: formatDate(r.created_at) })}
                        muted
                        actions={
                          r.status !== "approved" && (
                            <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirmation({ email: email(r.user_id), decision: "approved" })}>
                              {t("Approve")}
                            </Button>
                          )
                        }
                      />
                    ))}
                  </ItemGroup>
                )}
              </div>
            )}
          </Section>

          <Section
            title={t("Team")}
            count={members.length}
            description={t("Everyone with admin or staff rights. Owner accounts can't be removed here.")}
          >
            <div className="flex flex-wrap gap-1" role="group" aria-label={t("Filter by role")}>
              {teamTabs.map((tab) => (
                <Button
                  key={tab.key}
                  size="xs"
                  variant={teamFilter === tab.key ? "default" : "outline"}
                  className="rounded-full"
                  aria-pressed={teamFilter === tab.key}
                  onClick={() => setTeamFilter(tab.key)}
                >
                  {tab.label} <span className="font-mono">{tab.count}</span>
                </Button>
              ))}
            </div>
            {visibleMembers.length ? (
              <ItemGroup>
                {visibleMembers.map((m) => (
                  <PersonRow
                    key={`${m.user_id}-${m.role}`}
                    title={email(m.user_id)}
                    status={m.role}
                    detail={ROLE_META[m.role]?.description}
                    actions={
                      m.role === "owner" ? (
                        <span className="flex items-center gap-1 text-xs text-muted-foreground"><Crown className="size-3.5" aria-hidden="true" /> {t("Protected")}</span>
                      ) : m.role === "admin" ? (
                        <Button size="sm" variant="ghost" className="text-destructive" disabled={busy} onClick={() => setConfirmation({ email: email(m.user_id), decision: "revoked" })}>
                          {t("Revoke admin")}
                        </Button>
                      ) : (
                        <Button size="sm" variant="ghost" className="text-destructive" disabled={busy} onClick={() => void removeRole(m.user_id)}>
                          {t("Remove rights")}
                        </Button>
                      )
                    }
                  />
                ))}
              </ItemGroup>
            ) : (
              <p className="m-0 text-sm text-muted-foreground">{t("No one with this role yet.")}</p>
            )}
          </Section>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <Section title={t("Give access")} icon={<UserPlus className="size-4" aria-hidden="true" />} description={t("The person must have signed in once with this email.")}>
            <form onSubmit={grant}>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="grant-email">{t("Email address")}</FieldLabel>
                  <Input id="grant-email" name="email" type="email" required placeholder="colleague@quicksort.fr" />
                </Field>
                <Field>
                  <FieldLabel htmlFor="grant-role">{t("Access")}</FieldLabel>
                  <NativeSelect id="grant-role" name="role" value={grantRole} onChange={(e) => setGrantRole(e.target.value)}>
                    {GRANTABLE.map((r) => (
                      <NativeSelectOption key={r} value={r}>{ROLE_META[r].label}</NativeSelectOption>
                    ))}
                  </NativeSelect>
                  <p className="m-0 text-xs text-muted-foreground">{ROLE_META[grantRole]?.description}</p>
                </Field>
                <Button type="submit" disabled={busy} className="w-full">
                  {grantRole === "admin" ? <ShieldCheck data-icon="inline-start" /> : <UserPlus data-icon="inline-start" />}
                  {grantRole === "admin" ? t("Review admin approval") : t("Give {role} rights", { role: ROLE_META[grantRole]?.label })}
                </Button>
              </FieldGroup>
            </form>
          </Section>

          <Section title={t("Recent changes")} icon={<History className="size-4" aria-hidden="true" />}>
            {audit.length === 0 ? (
              <p className="m-0 text-sm text-muted-foreground">{t("No access changes yet.")}</p>
            ) : (
              <ol className="m-0 flex list-none flex-col p-0">
                {audit.slice(0, 12).map((item, i, all) => (
                  <li key={item.id} className="flex gap-3">
                    <span className="flex shrink-0 flex-col items-center pt-1.5">
                      <span className={cn("size-2 rounded-full", AUDIT_DOT[item.action] ?? "bg-muted-foreground")} aria-hidden="true" />
                      {i < all.length - 1 && <span className="mt-1 w-px flex-1 bg-border" />}
                    </span>
                    <span className={cn("flex min-w-0 flex-col gap-0.5 text-sm", i < all.length - 1 && "pb-4")}>
                      <span className="[overflow-wrap:anywhere]">
                        {auditSentence(item.action, {
                          actor: <span className="text-muted-foreground">{shortEmail(email(item.actor_id))}</span>,
                          target: <span className="font-medium">{email(item.target_id)}</span>,
                        })}
                      </span>
                      <span className="num font-mono text-xs text-muted-foreground">{formatDate(item.created_at)}</span>
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </Section>
        </div>
      </div>
    </div>
  );
}

const GRANTABLE = ["employee", "hr", "sales", "admin"] as const;

const ROLE_META: Record<string, { label: string; description: string }> = {
  owner: { label: t("Owner||access"), description: t("Full control, including admin access.") },
  admin: { label: t("Admin"), description: t("Everything in Quicksort OS. Reviewed with a confirmation.") },
  hr: { label: t("HR"), description: t("People, contracts, onboarding and HR documents.") },
  sales: { label: t("Sales||role"), description: t("Clients, pipeline, projects and invoicing.") },
  employee: { label: t("Employee"), description: t("Their own space: documents, timesheets, requests.") },
};

const AUDIT_DOT: Record<string, string> = {
  approved: "bg-success",
  created: "bg-success",
  rejected: "bg-muted-foreground",
  revoked: "bg-destructive",
  impersonated: "bg-warning",
};

function auditSentence(action: string, who: { actor: ReactNode; target: ReactNode }) {
  if (action === "impersonated") return tNode("{actor} impersonated {target}", who);
  if (action === "created") return tNode("{actor} created an account for {target}", who);
  return tNode("{actor} {action} access for {target}", { ...who, action: decisionLabel(action) });
}

function shortEmail(value: string) {
  return value.includes("@") ? value.split("@")[0] : value;
}

function initials(value: string) {
  const local = value.split("@")[0] || value;
  const parts = local.split(/[._-]+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || parts[0]?.[1] || "")).toUpperCase() || "?";
}

function Stat({ label, value, hint, pivot }: { label: string; value: number; hint: string; pivot?: boolean }) {
  return (
    <div className="flex flex-col gap-1 border-border p-4 [&:not(:last-child)]:border-r">
      <span className="label-mono flex items-center gap-1.5">
        {pivot && <span className="size-1.5 rounded-full bg-pivot" aria-hidden="true" />}
        {label}
      </span>
      <span className="font-mono text-2xl font-medium">{value}</span>
      <span className="truncate text-xs text-muted-foreground">{hint}</span>
    </div>
  );
}

function Section({
  title,
  description,
  action,
  count,
  icon,
  children,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  count?: number;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {icon}
          {title}
          {count !== undefined && <span className="font-mono text-sm font-normal text-muted-foreground">{count}</span>}
        </CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
        {action && <CardAction>{action}</CardAction>}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">{children}</CardContent>
    </Card>
  );
}

function PersonRow({ title, status, detail, actions, muted }: { title: string; status: string; detail?: string; actions?: ReactNode; muted?: boolean }) {
  return (
    <Item variant="outline" size="sm" className={cn(muted && "opacity-75")}>
      <Avatar size="sm">
        <AvatarFallback className="font-mono text-[10px]">{initials(title)}</AvatarFallback>
      </Avatar>
      <ItemContent className="min-w-0">
        <ItemTitle className="min-w-0 flex-wrap">
          <span className="truncate">{title}</span>
          {status === "owner" ? <Badge variant="outline">{t("Owner||access")}</Badge> : <StatusBadge status={status} />}
        </ItemTitle>
        {detail && <ItemDescription>{detail}</ItemDescription>}
      </ItemContent>
      {actions && <ItemActions>{actions}</ItemActions>}
    </Item>
  );
}
