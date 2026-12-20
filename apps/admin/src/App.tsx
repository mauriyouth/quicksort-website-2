import { EventsManager } from "./EventsManager";
import { BlogManager } from "./BlogManager";
import { AccessManager } from "./AccessManager";
import { AdminSettings } from "./AdminSettings";
import { SpotlightSearch, type SpotlightSalesContact } from "./SpotlightSearch";
import { HrWorkspace } from "./hr/HrWorkspace";
import { loadWorkspace } from "./hr/data";
import type { Workspace } from "./hr/domain";
import { POSITIONS_LIST, positionUrl } from "./hr/positions";
import { Projects } from "./sales/Projects";
import { Invoicing } from "./sales/invoicing/Invoicing";
import { FreelancerInvoices } from "./sales/freelancer-invoices/FreelancerInvoices";
import { DocumentAlerts } from "./documents/DocumentAlerts";
import { OpsBoard } from "./ops/OpsBoard";
import { CompanyAdmin } from "./ops/CompanyAdmin";
import { PipelineBoard } from "./sales/PipelineBoard";
import { SalesDashboard } from "./sales/SalesDashboard";
import { AdminShell } from "./AdminShell";
import { AssistantProvider } from "./assistant/AssistantProvider";
import { SectionHeader, SALES_TABS, HR_TABS, OPS_TABS, type SectionTab } from "./SectionHeader";
import { SettingsPage } from "./SettingsPage";
import { Clients } from "./sales/Clients";
import { People } from "./sales/People";
import { CreateAccountPanel } from "./CreateAccount";
import { ImpersonatePanel, ImpersonationBanner, useImpersonationTicket } from "./Impersonation";

import { lazy, Suspense, useCallback, useEffect, useState, type FormEvent } from "react";
import { useSession } from "@clerk/react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  Users,
  FileText,
  KeyRound,
  LayoutDashboard,
  CalendarDays,
  Plus,
  Search,
  ArrowUpRight,
  Settings,
  RefreshCw,
  UsersRound,
  Target,
  BadgeEuro,
  DoorOpen,
  Briefcase,
  KanbanSquare,
  TrendingUp,
  Euro,
  UserCheck,
  ArrowLeftRight,
} from "lucide-react";
import { kEur } from "./ops/business-plan/model";
import type { Turnover } from "./ops/business-plan/turnover";
import { OnMissionPanel, onMission, type MissionContract } from "./OnMissionPanel";
import { MovesChart, SalesChurnStat, TurnoverChart } from "./OverviewCharts";
import { SalesChurnPanel } from "./SalesChurnPanel";
import { TurnoverMonthPanel } from "./TurnoverMonthPanel";
import { Sheet } from "@quicksort-sas/ui";
import { t, tn } from "@quicksort/i18n";

// Loaded on demand so each audience only downloads its own shell.
const HrPortal = lazy(() =>
  import("./portal/HrPortal").then((m) => ({ default: m.HrPortal })),
);
// pdf.js is large; only the payslip import page needs it.
const PayslipImport = lazy(() =>
  import("./payslips/PayslipImport").then((m) => ({ default: m.PayslipImport })),
);
const PayslipsMonth = lazy(() =>
  import("./payslips/PayslipsMonth").then((m) => ({ default: m.PayslipsMonth })),
);
const Checks = lazy(() => import("./ops/checks/Checks.tsx").then((m) => ({ default: m.Checks })));
const BusinessPlan = lazy(() =>
  import("./ops/business-plan/BusinessPlan").then((m) => ({ default: m.BusinessPlan })),
);
import {
  db,
  downloadFile,
  errorMessage,
  type Job,
  type Row,
} from "@quicksort/hr-db";
import { setSessionToken as setCandidateSessionToken } from "@quicksort/candidate-db";
import { isLinkedInUrl, slugify } from "@quicksort/hr-db/validation";
import { useAuth } from "@quicksort/hr-db/auth";
import {
  resolvePortalRoute,
  AuthGate,
  Stat,
  Notice,
  Empty,
  Pill,
  AccountSecurity,
  formatDate,
} from "@quicksort/hr-ui";
const nav = [
  { id: "overview", href: "/overview", label: t("Overview"), icon: LayoutDashboard },
  {
    id: "sales",
    href: "/sales",
    label: t("Sales"),
    icon: Briefcase,
    children: [
      { id: "sales-dashboard", href: "/sales", label: t("Dashboard") },
      { id: "sales-pipeline", href: "/sales/pipeline", label: t("Pipeline") },
      { id: "sales-clients", href: "/sales/clients", label: t("Clients") },
      { id: "sales-people", href: "/sales/people", label: t("Contacts") },
      { id: "sales-projects", href: "/sales/projects", label: t("Projects") },
      { id: "sales-invoicing", href: "/sales/invoicing", label: t("Invoicing") },
      { id: "sales-freelancer-invoices", href: "/sales/freelancer-invoices", label: t("Freelancer invoices") },
    ],
  },
  {
    id: "operations",
    href: "/operations",
    label: t("Operations"),
    icon: KanbanSquare,
    children: [
      { id: "operations", href: "/operations", label: t("Board") },
      { id: "ops-business-plan", href: "/operations/business-plan", label: t("Business plan") },
      { id: "ops-checks", href: "/operations/checks", label: t("Checks") },
      { id: "ops-admin", href: "/operations/admin", label: t("Admin") },
    ],
  },
  {
    id: "hr",
    href: "/hr",
    label: t("HR"),
    icon: UsersRound,
    children: [
      { id: "hr-overview", href: "/hr", label: t("Overview") },
      { id: "recruiting", href: "/hr/recruiting", label: t("Recruiting") },
      { id: "hr-opportunities", href: POSITIONS_LIST, label: t("Opportunities") },
      { id: "hr-people", href: "/hr/people", label: t("People") },
      { id: "journeys", href: "/hr/journeys", label: t("Journeys") },
      { id: "hr-documents", href: "/hr/documents", label: t("Documents") },
      { id: "hr-payslips", href: "/hr/payslips", label: t("Payslips") },
      { id: "jobs", href: "/hr/jobs", label: t("Job posts") },
    ],
  },
  { id: "events", href: "/events", label: t("Events"), icon: CalendarDays },
  { id: "blogs", href: "/blog-posts", label: t("Blog posts"), icon: FileText },
  { id: "requests", href: "/tool-requests", label: t("Tool requests"), icon: KeyRound },
  { id: "account", href: "/settings", label: t("Settings"), icon: Settings },
];
/* Settings sub-screens, shown as the top-menu tabs when /settings is
 * active (same label + divider + tabs pattern as Sales / HR / Ops).
 * Administration, Accounts and Admin access live here too (one page for
 * everything about the workspace and who can reach it). */
const SETTINGS_TABS: SectionTab[] = [
  { id: "account", href: "/settings", label: t("Account") },
  { id: "ai", href: "/settings/ai", label: t("AI configuration") },
  { id: "drive", href: "/settings/drive", label: t("Google Drive contracts") },
  { id: "signatures", href: "/settings/signatures", label: t("Signatures") },
  { id: "settings-administration", href: "/settings/administration", label: t("Administration") },
  { id: "settings-accounts", href: "/settings/accounts", label: t("Accounts") },
  { id: "settings-access", href: "/settings/access", label: t("Admin access") },
];
// Pipeline stages shown on the overview, labelled as before ("hr interview").
const STAGE_LABELS: Record<string, string> = {
  application: t("application||stage"),
  screening: t("screening||stage"),
  hr_interview: t("hr interview||stage"),
  technical_interview: t("technical interview||stage"),
  offer: t("offer||stage"),
};
// Candidate rights request kinds, labelled as before ("human review").
const REQUEST_KIND_LABELS: Record<string, string> = {
  human_review: t("human review||request"),
  rectification: t("rectification||request"),
  erasure: t("erasure||request"),
  portability: t("portability||request"),
  viewpoint: t("viewpoint||request"),
};
// Job post contract types: the stored value stays English.
const CONTRACT_TYPES: { value: string; label: string }[] = [
  { value: "Permanent (CDI)", label: t("Permanent (CDI)") },
  { value: "Fixed-term (CDD)", label: t("Fixed-term (CDD)") },
  { value: "Contract", label: t("Contract||job") },
  { value: "Internship", label: t("Internship") },
  { value: "Apprenticeship", label: t("Apprenticeship") },
];
const ADMIN_ONLY_SETTINGS = new Set(["signatures", "settings-administration", "settings-accounts"]);
/** Settings tabs a role sees: HR keeps its own account, AI and Drive;
 *  admins add the workspace tabs; Admin access is the owner's alone. */
function settingsTabsFor(role: "hr" | "admin", isOwner: boolean) {
  return SETTINGS_TABS.filter((s) =>
    s.id === "settings-access" ? role === "admin" && isOwner
      : ADMIN_ONLY_SETTINGS.has(s.id) ? role === "admin" : true);
}
/** The active Settings tab, from the URL (longest matching href wins). */
function settingsTabFor(pathname: string) {
  const path = pathname.replace(/\/+$/, "");
  return SETTINGS_TABS.filter((s) => path === s.href || path.startsWith(s.href + "/"))
    .sort((a, b) => b.href.length - a.href.length)[0]?.id ?? "account";
}
// Pre-merge HR screens, kept as redirects so old links and bookmarks work.
const LEGACY_RECRUITING_PATHS = [
  "/hr/pipeline",
  "/hr/candidates",
  "/hr/interviews",
  "/hr/offers",
  "/hr/cv-analyzer",
  "/hr/analysis-history",
];

/** Redirect that keeps the query string — legacy list links carry filters. */
function PreserveSearchRedirect({ to }: { to: string }) {
  const location = useLocation();
  return <Navigate to={to + location.search} replace />;
}
export default function App() {
  const auth = useAuth();
  const { session: clerkSession } = useSession();
  // Candidate capability tables (candidate_profiles/skills/projects) are
  // queried through @quicksort/candidate-db; give it the same Clerk-issued
  // Supabase token as hr-db so PostgREST resolves the authenticated role
  // instead of anon (which has no grants on those tables).
  useEffect(() => {
    setCandidateSessionToken(async () => clerkSession?.getToken({ template: "supabase" }) ?? null);
    return () => setCandidateSessionToken(async () => null);
  }, [clerkSession?.id]);
  const staff = !auth.loading && !!auth.session && (auth.role === "admin" || auth.role === "hr");
  const impersonationError = useImpersonationTicket();
  return (
    <BrowserRouter>
      <ImpersonationBanner />
      {impersonationError && <Notice error>{impersonationError}</Notice>}
      {!auth.loading && auth.session && auth.role === "sales" ? (
        <AuthGate auth={auth}>
          <StaffingWorkspace email={auth.session.user.email || ""} />
        </AuthGate>
      ) : staff ? (
        <AuthGate auth={auth}>
          {auth.session && <Admin email={auth.session.user.email || ""} userId={auth.session.user.id} isOwner={auth.isOwner} role={auth.role === "hr" ? "hr" : "admin"} />}
        </AuthGate>
      ) : (
        <AuthGate auth={auth}>
          {auth.session && (
            <Suspense
              fallback={<p className="muted" role="status">{t("Opening your workspace…")}</p>}
            >
              <HrPortal
                userId={auth.session.user.id}
                email={auth.session.user.email || ""}
              />
            </Suspense>
          )}
        </AuthGate>
      )}
    </BrowserRouter>
  );
}
function StaffingWorkspace({ email }: { email: string }) {
  const staffingNav = [{ id: "people", href: "/hr/people", label: t("People"), icon: Users }, { id: "account", href: "/settings", label: t("Settings"), icon: Settings }];
  const location = useLocation();
  const routerNavigate = useNavigate();
  const tab = resolvePortalRoute(staffingNav, location.pathname);
  function navigate(id: string) {
    const item = staffingNav.find(n => n.id === id);
    if (item) routerNavigate(item.href);
  }
  return <AdminShell portal={t("Staffing")} email={email} nav={staffingNav} current={tab} onNavigate={navigate}
    header={<SectionHeader label={tab === "account" ? t("Settings") : t("People")} current={tab} onNavigate={navigate} />}>
    <Routes>
      <Route path="/" element={<Navigate to="/hr/people" replace />} />
      <Route path="/settings" element={<AccountSecurity />} />
      <Route path="/hr/people/*" element={<HrWorkspace view="people" actorEmail={email} role="sales" />} />
    </Routes>
  </AdminShell>;
}
function Admin({ email, userId, isOwner, role }: { email: string; userId: string; isOwner: boolean; role: "hr" | "admin" }) {
  const workspaceNav = role === "hr" ? nav.filter(item => item.id === "hr" || item.id === "account") : nav;
  const settingsTabs = settingsTabsFor(role, isOwner);
  // Legacy (pre-merge) paths resolve to their new section, so the redirect
  // routes below render instead of falling into the not-found state.
  const allRoutes = [
    ...workspaceNav.flatMap((item) =>
      item.children ? [item, ...item.children] : [item],
    ),
    { id: "hr-people", href: "/hr/staffing" },
    { id: "hr-people", href: "/hr/cra" },
    { id: "hr-people", href: "/hr/employees" },
    ...LEGACY_RECRUITING_PATHS.map((href) => ({ id: "recruiting", href })),
    { id: "journeys", href: "/hr/onboarding" },
    { id: "journeys", href: "/hr/offboarding" },
    // Opportunities moved to HR as hiring needs.
    { id: "hr-opportunities", href: "/sales/opportunities" },
    // Administration, Accounts and Admin access moved under Settings.
    ...(role === "admin" ? [
      { id: "account", href: "/administration" },
      { id: "account", href: "/accounts" },
      ...(isOwner ? [{ id: "account", href: "/admin-access" }] : []),
    ] : []),
  ];
  const location = useLocation();
  const routerNavigate = useNavigate();
  // The active section is derived from the URL — react-router owns history.
  const tab = resolvePortalRoute(allRoutes, location.pathname);
  const
    [jobs, setJobs] = useState<Job[]>([]),
    [people, setPeople] = useState<Row<"profiles">[]>([]),
    [salesPeople, setSalesPeople] = useState<SpotlightSalesContact[]>([]),
    [userRoles, setUserRoles] = useState<Row<"user_roles">[]>([]),
    [documents, setDocuments] = useState<Row<"candidate_documents">[]>([]),
    [requests, setRequests] = useState<Row<"tool_requests">[]>([]),
    [opportunities, setOpportunities] = useState<Row<"opportunities">[]>([]),
    [hr, setHr] = useState<Workspace | null>(null),
    [turnover, setTurnover] = useState<Turnover | null>(null),
    [turnoverError, setTurnoverError] = useState(""),
    [missionPanel, setMissionPanel] = useState<MissionContract | null>(null),
    [movesPanel, setMovesPanel] = useState(false),
    [turnoverMonth, setTurnoverMonth] = useState<number | null>(null),
    [candidateRequests, setCandidateRequests] = useState<Row<"candidate_requests">[]>([]),
    [projects, setProjects] = useState<
      { id: string; title: string; status: string; clientName: string }[]
    >([]);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [editing, setEditing] = useState<Job | null | undefined>(undefined),
    [search, setSearch] = useState(""),
    [person, setPerson] = useState(""),
    [accountQuery, setAccountQuery] = useState(""),
    [rightsFilter, setRightsFilter] = useState(""),
    [spotlightOpen, setSpotlightOpen] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const results = await Promise.all([
        db().from("jobs").select("*").order("created_at", { ascending: false }),
        db()
          .from("profiles")
          .select("*")
          .order("created_at", { ascending: false }),
        db()
          .from("candidate_documents")
          .select("*")
          .order("created_at", { ascending: false }),
        db()
          .from("tool_requests")
          .select("*")
          .order("created_at", { ascending: false }),
        db().from("opportunities").select("*").order("created_at", { ascending: false }),
        loadWorkspace(),
        db().from("candidate_requests").select("*").order("created_at", { ascending: false }),
        db().from("user_roles").select("*"),
      ]);
      for (const r of results) if ("error" in r && r.error) throw r.error;
      setJobs(results[0].data || []);
      setPeople(results[1].data || []);
      setDocuments(results[2].data || []);
      setRequests(results[3].data || []);
      setOpportunities(results[4].data || []);
      setHr(results[5]);
      setCandidateRequests(results[6].data || []);
      setUserRoles(results[7].data || []);
      // Delivery projects back the Spotlight "Projects" group. The table
      // arrives with its own migration, so a missing table must never block
      // the whole workspace — degrade to an empty list instead.
      try {
        const r = await db()
          .from("sales_projects")
          .select("id, title, status, client_id")
          .order("updated_at", { ascending: false });
        if (r.error) throw r.error;
        const clients = await db().from("sales_clients").select("id, name");
        const names = new Map((clients.data || []).map((c) => [c.id, c.name]));
        setProjects(
          (r.data || []).map((p) => ({
            id: p.id,
            title: p.title,
            status: p.status,
            clientName: names.get(p.client_id) || "",
          })),
        );
      } catch {
        setProjects([]);
      }
      // Client contacts back the Spotlight "Contacts" group (sales_contacts is
      // a different table than accounts/profiles). Degrade to empty if the
      // table is unavailable, same as projects above.
      try {
        const r = await db().from("sales_contacts").select("*").order("name");
        if (r.error) throw r.error;
        const clients = await db().from("sales_clients").select("id, name");
        const names = new Map(
          (clients.data || []).map((c) => [c.id, c.name]),
        );
        setSalesPeople(
          (r.data || []).map((p) => ({
            id: p.id,
            name: p.name,
            email: p.email,
            clientName: names.get(p.client_id || "") || "",
          })),
        );
      } catch {
        setSalesPeople([]);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    document.title = "Quicksort Admin";
    void load();
  }, [load]);
  async function action(work: () => Promise<void>, success = t("Saved.")) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await work();
      setMessage(success);
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  const name = (id: string) =>
    people.find((p) => p.id === id)?.full_name ||
    people.find((p) => p.id === id)?.email ||
    t("Candidate");
  // Accounts page helpers: rights come from user_roles (managed in the
  // Access manager) and only render here — assignment stays fine-grained.
  const roleOf = (id: string) =>
    userRoles.find((r) => r.user_id === id)?.role || "candidate";
  const visibleAccounts = people.filter((p) => {
    const q = accountQuery.trim().toLowerCase();
    return (
      (!person || p.id === person) &&
      (!q ||
        (p.full_name || "").toLowerCase().includes(q) ||
        (p.email || "").toLowerCase().includes(q)) &&
      (!rightsFilter || roleOf(p.id) === rightsFilter)
    );
  });
  const accountsScoped =
    !!person || !!accountQuery.trim() || !!rightsFilter;
  const visibleAccountIds = new Set(visibleAccounts.map((p) => p.id));
  const docVisible = (candidateId: string) =>
    !accountsScoped || visibleAccountIds.has(candidateId);
  const pipeline = hr?.applications.filter(a => a.status === "active") || [];
  const hrPeople = hr?.people || [];
  const pipelineBreaches = pipeline.filter(a => (Date.now() - Date.parse(a.stage_entered_at)) / 86400000 > 14);
  const offersToMove = hr?.offers.filter(o => ["draft", "pending_approval", "pending_direction", "shared"].includes(o.status)) || [];
  const exits = hr?.exits.filter(e => e.status === "open") || [];
  const cdiOnMission = onMission(hr, "CDI").length;
  const freelancersOnMission = onMission(hr, "Freelance").length;
  // Turnover KPIs: loaded once, the first time the overview opens (the
  // business-plan loaders are split out of the main bundle).
  const onOverview = location.pathname === "/overview";
  useEffect(() => {
    if (!onOverview || turnover) return;
    let cancelled = false;
    import("./ops/business-plan/turnover")
      .then((m) => m.loadTurnover())
      .then((loaded) => !cancelled && setTurnover(loaded))
      .catch((e) => !cancelled && setTurnoverError(t("Unavailable: {error}", { error: errorMessage(e) })));
    return () => {
      cancelled = true;
    };
  }, [onOverview, turnover]);
  useEffect(() => {
    setEditing(undefined);
    setError("");
    setMessage("");
    setSearch("");
    setAccountQuery("");
    setRightsFilter("");
    // The accounts page can be deep-linked: /settings/accounts?account=<id>.
    setPerson(new URLSearchParams(location.search).get("account") || "");
  }, [location.pathname]);
  // Same-page moves (back/forward, a Spotlight deep link) change only the
  // ?account= query; follow it.
  useEffect(() => {
    if (!location.pathname.startsWith("/settings/accounts")) return;
    setPerson(new URLSearchParams(location.search).get("account") || "");
    setAccountQuery("");
    setRightsFilter("");
  }, [location.search]);
  function navigate(id: string) {
    const route =
      allRoutes.find((item) => item.id === id) ??
      settingsTabs.find((s) => s.id === id);
    if (!route) return;
    routerNavigate(route.href);
    setEditing(undefined);
    setError("");
    setMessage("");
    setSearch("");
    window.scrollTo(0, 0);
  }
  // Settings sub-screens live under /settings/*; the active section is
  // derived from the route, so /settings/ai and /settings/drive deep-link.
  const settingsSection = settingsTabFor(location.pathname);
  // Spotlight deep-links: open a page pointed at an exact record
  // (?candidate=, ?account=, or a person record under /hr/people/<id>/<tab>).
  // Pages follow the router location, so navigating suffices whether or not
  // the target page is already open.
  function spotlightNavigate(id: string, params?: Record<string, string>) {
    if (!params) return navigate(id);
    const route = [...allRoutes, ...settingsTabs].find((item) => item.id === id);
    if (!route) return navigate(id);
    const url = new URL(route.href, window.location.origin);
    const { person, application, employment, need, ...rest } = params;
    if (need) url.pathname = positionUrl(need);
    if (person) {
      // Person records route as paths, not query params:
      // /hr/people/<id>[/tab], /hr/people/<id>/employments/<employmentId>.
      const tab = application ? 'applications' : employment ? `employments/${encodeURIComponent(employment)}` : '';
      url.pathname = `${route.href}/${person}${tab ? `/${tab}` : ''}`;
      if (application) url.searchParams.set('application', application);
    }
    for (const [key, value] of Object.entries(rest))
      url.searchParams.set(key, value);
    const target = url.pathname + url.search + url.hash;
    routerNavigate(target);
    setEditing(undefined);
    setError("");
    setMessage("");
    setSearch("");
    window.scrollTo(0, 0);
  }
  // HR person records link to the Sales project behind an assignment.
  function openProject(projectId: string) {
    routerNavigate(`/sales/projects/${encodeURIComponent(projectId)}`);
    setEditing(undefined);
    setError("");
    setMessage("");
    setSearch("");
    window.scrollTo(0, 0);
  }
  async function saveJob(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const linkedin_url = String(f.get("linkedin_url")).trim();
    if (!isLinkedInUrl(linkedin_url)) {
      setError(t("Enter an HTTPS linkedin.com application link."));
      return;
    }
    const values = {
      title: String(f.get("title")).trim(),
      slug: slugify(String(f.get("slug"))),
      department: String(f.get("department")).trim(),
      location: String(f.get("location")).trim(),
      employment_type: String(f.get("employment_type")),
      description: String(f.get("description")).trim(),
      linkedin_url,
      published: f.get("published") === "on",
      updated_at: new Date().toISOString(),
    };
    await action(async () => {
      const result = editing
        ? await db()
            .from("jobs")
            .update(values)
            .eq("id", editing.id)
            .select("id")
            .single()
        : await db().from("jobs").insert(values).select("id").single();
      if (result.error) throw result.error;
      setEditing(undefined);
    }, t("Job saved. Published jobs are available on the website."));
  }
  const salesTabIds = [
    "sales",
    "sales-dashboard",
    "sales-pipeline",
    "sales-clients",
    "sales-people",
    "sales-projects",
    "sales-invoicing",
    "sales-freelancer-invoices",
  ];
  const isSales = salesTabIds.includes(tab);
  const hrTabIds = [
    "hr",
    "hr-overview", "recruiting", "hr-opportunities", "hr-people", "journeys",
    "hr-documents", "hr-payslips", "jobs",
  ];
  const isHr = hrTabIds.includes(tab);
  const isOps = tab === "operations" || tab === "ops-business-plan" || tab === "ops-checks" || tab === "ops-admin";
  // One shared top menu on every page: the section name plus its screens
  // as tabs. Section landing routes resolve to their first screen
  // ("/sales" → Dashboard, "/hr" → Pipeline); single-screen pages show the
  // page name without tabs.
  const headerCurrent =
    tab === "sales" ? "sales-dashboard" : tab === "hr" ? "hr-overview" : tab;
  const headerLabel = isSales
    ? t("Sales")
    : isHr
      ? t("HR")
      : isOps
        ? t("Operations")
        : (workspaceNav.find((item) => item.id === tab)?.label ??
          t("Page"));
  const headerTabs = isSales
    ? SALES_TABS
    : isHr
      ? HR_TABS
      : isOps
        ? OPS_TABS
        : tab === "account"
          ? settingsTabs
          : [];
  const spotlightEmployees = (hr?.employees || []).map(e => ({ id: e.id, person_id: e.person_id, full_name: hrPeople.find(p => p.id === e.person_id)?.full_name || t("Person"), email: hrPeople.find(p => p.id === e.person_id)?.email || "", stage: e.status, status: e.status, start_date: e.start_date }));
  return (
    <AssistantProvider enabled={role === "admin" || role === "hr"} employees={spotlightEmployees} projects={projects}>
    <AdminShell
      portal={t("Admin||portal")}
      email={email}
      nav={workspaceNav}
      current={tab}
      onNavigate={navigate}
      onSearch={() => setSpotlightOpen(true)}
      header={
        <SectionHeader
          label={headerLabel}
          tabs={headerTabs}
          current={tab === "account" ? settingsSection : headerCurrent}
          onNavigate={navigate}
        />
      }
    >
      <SpotlightSearch
        open={spotlightOpen}
        onOpenChange={setSpotlightOpen}
        onNavigate={spotlightNavigate}
        nav={workspaceNav.map((item) => item.id === "account" ? { ...item, children: settingsTabs } : item)}
        salesPeople={salesPeople}
        candidates={pipeline.map(a => ({ id: a.id, person_id: a.person_id, full_name: hrPeople.find(p => p.id === a.person_id)?.full_name || t("Person"), email: hrPeople.find(p => p.id === a.person_id)?.email || "", stage: a.stage }))}
        employees={spotlightEmployees}
        opportunities={opportunities}
        jobs={jobs}
        requests={requests}
        projects={projects}
      />
      <Notice error>{error}</Notice>
      <Notice>{message}</Notice>
      {/* Pages render only for routes the current role can see; unknown
          paths fall through to the shell's not-found state (tab resolution). */}
      {tab !== "not-found" && (
      <Routes>
        <Route path="/" element={<Navigate to={workspaceNav[0].href} replace />} />
        {/* Legacy links and bookmarks keep working after the HR merge. */}
        <Route path="/hr/staffing/*" element={<Navigate to="/hr/people" replace />} />
        <Route path="/hr/cra/*" element={<Navigate to="/hr/people" replace />} />
        <Route path="/hr/employees/*" element={<Navigate to="/hr/people" replace />} />
        {LEGACY_RECRUITING_PATHS.map((p) => (
          <Route key={p} path={`${p}/*`} element={<PreserveSearchRedirect to="/hr/recruiting" />} />
        ))}
        <Route path="/hr/onboarding/*" element={<PreserveSearchRedirect to="/hr/journeys" />} />
        <Route path="/hr/offboarding/*" element={<PreserveSearchRedirect to="/hr/journeys" />} />
        {role === "admin" && isOwner && <Route path="/settings/access" element={<AccessManager />} />}
        {role === "admin" && isOwner && <Route path="/admin-access" element={<Navigate to="/settings/access" replace />} />}
        <Route path="/events" element={<EventsManager />} />
        <Route path="/hr" element={<HrWorkspace view="overview" actorEmail={email} role={role} openProject={openProject} />} />
        <Route path="/hr/recruiting/*" element={<HrWorkspace view="recruiting" actorEmail={email} role={role} openProject={openProject} />} />
        <Route path="/hr/people/*" element={<HrWorkspace view="people" actorEmail={email} role={role} openProject={openProject} />} />
        <Route path="/hr/journeys" element={<HrWorkspace view="journeys" actorEmail={email} role={role} openProject={openProject} />} />
        <Route path="/hr/documents" element={<DocumentAlerts />} />
        <Route path="/hr/payslips" element={<Suspense fallback={null}><PayslipsMonth /></Suspense>} />
        <Route path="/hr/payslips/import" element={<Suspense fallback={null}><PayslipImport /></Suspense>} />
        <Route path="/sales" element={<SalesDashboard actorEmail={email} onOpenClient={(id) => routerNavigate(`/sales/clients/${id}`)} />} />
        <Route path="/sales/pipeline" element={<PipelineBoard />} />
        <Route path="/sales/clients/*" element={<Clients actorEmail={email} />} />
        <Route path="/sales/people" element={<People actorEmail={email} />} />
        <Route path="/sales/opportunities" element={<Navigate to={POSITIONS_LIST} replace />} />
        <Route path="/sales/projects" element={<Projects actorEmail={email} />} />
        <Route path="/sales/projects/:projectId" element={<Projects actorEmail={email} />} />
        <Route path="/sales/invoicing/*" element={<Invoicing />} />
        <Route path="/sales/freelancer-invoices/*" element={<FreelancerInvoices />} />
        <Route path="/operations" element={<OpsBoard actorEmail={email} actorId={userId} isAdmin={role === "admin"} />} />
        {/* Employees reach their boards at /operations/board in the portal. */}
        <Route path="/operations/board" element={<Navigate to="/operations" replace />} />
        <Route
          path="/operations/business-plan"
          element={<Suspense fallback={null}><BusinessPlan actorEmail={email} /></Suspense>}
        />
        <Route path="/operations/checks" element={<Suspense fallback={null}><Checks /></Suspense>} />
        {role === "admin" && <Route path="/operations/admin" element={<CompanyAdmin />} />}
        <Route path="/blog-posts" element={<BlogManager />} />
        {role === "admin" && <Route path="/settings/administration" element={<AdminSettings />} />}
        {role === "admin" && <Route path="/administration" element={<Navigate to="/settings/administration" replace />} />}
        {role === "admin" && <Route path="/accounts" element={<PreserveSearchRedirect to="/settings/accounts" />} />}
        <Route path="/overview" element={(
          <>
          <div className="heading">
            <div />
            <button
              className="btn"
              onClick={() => {
                navigate("jobs");
                setEditing(null);
              }}
            >
              <Plus size={16} />
              {t("Create a job")}
            </button>
          </div>
          <div className="stats" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
            <div className="stat">
              <div className="stat-top">
                {t("Turnover to date")}
                <Euro size={18} />
              </div>
              <strong>{turnover ? kEur(turnover.toDate) : "—"}</strong>
              <small>
                {turnover ? t("Invoiced in {year}, finalized or paid", { year: turnover.year }) : turnoverError || t("Loading…")}
              </small>
            </div>
            <div className="stat">
              <div className="stat-top">
                {t("Projected turnover")}
                <TrendingUp size={18} />
              </div>
              <strong>{turnover ? kEur(turnover.projected) : "—"}</strong>
              <small>
                {turnover ? t("End of {year}, from the business plan", { year: turnover.year }) : turnoverError || t("Loading…")}
              </small>
            </div>
            <SalesChurnStat
              turnover={turnover}
              error={turnoverError}
              icon={<ArrowLeftRight size={18} />}
              onOpen={() => setMovesPanel(true)}
            />
            {([
              ["CDI", t("CDI on mission"), cdiOnMission, UserCheck],
              ["Freelance", t("Freelancers on mission"), freelancersOnMission, Briefcase],
            ] as const).map(([contract, label, value, Icon]) => (
              <button
                key={contract}
                type="button"
                className="stat stat-button"
                onClick={() => setMissionPanel(contract)}
                aria-haspopup="dialog"
              >
                <div className="stat-top">
                  {label}
                  <Icon size={18} />
                </div>
                <strong>{value.toString().padStart(2, "0")}</strong>
                <small>{t("On a client project today · see who")}</small>
              </button>
            ))}
          </div>
          <div className="grid-two" style={{ marginBottom: 26 }}>
            <section className="panel" aria-labelledby="overview-turnover">
              <TurnoverChart
                turnover={turnover}
                error={turnoverError}
                headingId="overview-turnover"
                onOpenMonth={setTurnoverMonth}
              />
            </section>
            <section className="panel" aria-labelledby="overview-moves">
              <MovesChart hr={hr} year={new Date().getFullYear()} currentMonth={new Date().getMonth()} headingId="overview-moves" />
            </section>
          </div>
          <Sheet
            open={turnoverMonth !== null && !!turnover}
            onOpenChange={(open) => {
              if (!open) setTurnoverMonth(null);
            }}
          >
            {turnoverMonth !== null && turnover && (
              <TurnoverMonthPanel turnover={turnover} initialMonth={turnoverMonth} />
            )}
          </Sheet>
          <Sheet open={movesPanel && !!turnover} onOpenChange={setMovesPanel}>
            {movesPanel && turnover && (
              <SalesChurnPanel
                turnover={turnover}
                onOpenProject={(id) => {
                  setMovesPanel(false);
                  openProject(id);
                }}
              />
            )}
          </Sheet>
          <Sheet open={!!missionPanel && !!hr} onOpenChange={(open) => { if (!open) setMissionPanel(null); }}>
            {missionPanel && hr && (
              <OnMissionPanel
                hr={hr}
                contract={missionPanel}
                onOpenPerson={(id) => {
                  setMissionPanel(null);
                  routerNavigate(`/hr/people/${encodeURIComponent(id)}`);
                }}
                onOpenProject={(id) => {
                  setMissionPanel(null);
                  openProject(id);
                }}
              />
            )}
          </Sheet>
          <div className="stats">
            <Stat
              label={t("In the funnel")}
              value={pipeline.length}
              detail={
                pipelineBreaches.length
                  ? tn(pipelineBreaches.length, "{count} waiting over 14 days", "{count} waiting over 14 days")
                  : t("No applications waiting over 14 days")
              }
              icon={Users}
            />
            <Stat
              label={t("Offers to move")}
              value={offersToMove.length}
              detail={t("Approvals and signatures in flight")}
              icon={BadgeEuro}
            />
            <Stat
              label={t("Open opportunities")}
              value={opportunities.filter((r) => ["pending_approval", "approved", "published"].includes(r.status)).length}
              detail={t("Hiring demand being worked")}
              icon={Target}
            />
            <Stat
              label={t("Exits in progress")}
              value={exits.length}
              detail={t("Offboarding workflows open")}
              icon={DoorOpen}
            />
          </div>
          <div className="hero">
            <p>
              {t("Opportunities, AI-assisted screening, interviews, offers, onboarding, probation and offboarding. One record per person, every decision logged.")}
            </p>
            <button className="btn lime" onClick={() => navigate("recruiting")}>
              {t("Open recruiting")}
              <ArrowUpRight size={16} />
            </button>
          </div>
          <div className="grid-two">
            <section className="panel">
              <div className="panel-head">
                <h2>{t("Latest opportunities")}</h2>
                <button className="link-button" onClick={() => routerNavigate(POSITIONS_LIST)}>
                  {t("View all")}
                </button>
              </div>
              {opportunities.length ? (
                opportunities.slice(0, 4).map((r) => (
                  <div className="list-row" key={r.id}>
                    <div>
                      <h3>{r.title}</h3>
                      <p className="muted small-text">
                        {r.hiring_mode === "sur_mission" ? t("Sur mission") : t("Sur profil")}
                      </p>
                    </div>
                    <Pill status={r.status} />
                  </div>
                ))
              ) : (
                <Empty title={t("No opportunities yet")}>
                  {t("Open an opportunity to start the funnel.")}
                </Empty>
              )}
            </section>
            <section className="panel">
              <h2>{t("Pipeline health")}</h2>
              {["application", "screening", "hr_interview", "technical_interview", "offer"].map((stage) => {
                const count = pipeline.filter((c) => c.stage === stage).length;
                const total = Math.max(1, pipeline.length);
                return (
                  <div className="step" key={stage}>
                    <span className="step-num">{count}</span>
                    <div style={{ flex: 1 }}>
                      <h3>{STAGE_LABELS[stage] ?? stage.replaceAll("_", " ")}</h3>
                      <div className="meter" aria-hidden="true">
                        <span style={{ width: `${Math.min(100, (count / total) * 100)}%` }} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </section>
          </div>
        </>
        )} />
        <Route path="/hr/jobs" element={(
          <>
          {editing !== undefined && (
            <section className="panel">
              <h2>{editing ? t("Edit job post") : t("Create a job post")}</h2>
              <form
                className="form"
                key={editing?.id || "new"}
                onSubmit={saveJob}
              >
                <div className="form-columns">
                  <label>
                    {t("Job title")}
                    <input
                      name="title"
                      defaultValue={editing?.title}
                      required
                      maxLength={200}
                    />
                  </label>
                  <label>
                    {t("URL slug")}
                    <input
                      name="slug"
                      defaultValue={editing?.slug}
                      required
                      pattern="[a-z0-9]+(-[a-z0-9]+)*"
                      placeholder="senior-ai-engineer"
                    />
                  </label>
                  <label>
                    {t("Department")}
                    <input
                      name="department"
                      defaultValue={editing?.department || "Engineering"}
                      required
                    />
                  </label>
                  <label>
                    {t("Location")}
                    <input
                      name="location"
                      defaultValue={editing?.location || "Paris, France"}
                      required
                    />
                  </label>
                </div>
                <label>
                  {t("Contract type")}
                  <select
                    name="employment_type"
                    defaultValue={editing?.employment_type || "Permanent (CDI)"}
                  >
                    {CONTRACT_TYPES.map((v) => (
                      <option key={v.value} value={v.value}>{v.label}</option>
                    ))}
                  </select>
                </label>
                <label>
                  {t("Job description")}
                  <textarea
                    name="description"
                    defaultValue={editing?.description}
                    rows={8}
                    maxLength={20000}
                    required
                    placeholder={t("The role, responsibilities and what you're looking for…")}
                  />
                </label>
                <label>
                  {t("LinkedIn application URL")}
                  <input
                    type="url"
                    name="linkedin_url"
                    defaultValue={editing?.linkedin_url}
                    placeholder="https://www.linkedin.com/jobs/view/…"
                    required
                  />
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    name="published"
                    defaultChecked={editing?.published}
                  />
                  {t("Publish on the website")}
                </label>
                <div className="actions">
                  <button className="btn" disabled={busy}>
                    {t("Save job")}
                  </button>
                  <button
                    type="button"
                    className="btn secondary"
                    onClick={() => setEditing(undefined)}
                  >
                    {t("Cancel")}
                  </button>
                </div>
              </form>
            </section>
          )}
          <section className="panel">
            <div className="toolbar">
              <Search size={18} />
              <input
                aria-label={t("Search jobs")}
                placeholder={t("Search job posts…")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <button
                className="btn secondary small"
                disabled={loading}
                onClick={() => void load()}
              >
                <RefreshCw size={14} />
                {t("Refresh")}
              </button>
              <div className="toolbar-right">
                <button className="btn" onClick={() => setEditing(null)}>
                  <Plus size={16} />
                  {t("Create a job")}
                </button>
              </div>
            </div>
            {!jobs.length && !loading && (
              <Empty title={t("No job posts yet")}>
                {t("Your published opportunities will appear on the careers page.")}
              </Empty>
            )}
            {jobs
              .filter((j) =>
                j.title.toLowerCase().includes(search.toLowerCase()),
              )
              .map((j) => (
                <div className="list-row" key={j.id}>
                  <div>
                    <h3>{j.title}</h3>
                    <p className="muted">
                      {j.department} · {j.location}
                    </p>
                    <Pill status={j.published ? "published" : "draft"} />
                  </div>
                  <div className="actions">
                    <a
                      className="btn secondary small"
                      href={j.linkedin_url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      LinkedIn
                      <ArrowUpRight size={14} />
                    </a>
                    <button
                      className="btn secondary small"
                      onClick={() => setEditing(j)}
                    >
                      {t("Edit")}
                    </button>
                    <button
                      className="btn secondary small"
                      disabled={busy}
                      onClick={() =>
                        void action(
                          async () => {
                            const r = await db()
                              .from("jobs")
                              .update({
                                published: !j.published,
                                updated_at: new Date().toISOString(),
                              })
                              .eq("id", j.id)
                              .select("id")
                              .single();
                            if (r.error) throw r.error;
                          },
                          j.published ? t("Job unpublished.") : t("Job published."),
                        )
                      }
                    >
                      {j.published ? t("Unpublish") : t("Publish")}
                    </button>
                    <button
                      className="btn danger small"
                      disabled={busy}
                      onClick={() => {
                        if (
                          confirm(
                            t("Delete \"{title}\"? This removes it from the website.", { title: j.title }),
                          )
                        )
                          void action(async () => {
                            const r = await db()
                              .from("jobs")
                              .delete()
                              .eq("id", j.id)
                              .select("id")
                              .single();
                            if (r.error) throw r.error;
                          }, t("Job deleted."));
                      }}
                    >
                      {t("Delete")}
                    </button>
                  </div>
                </div>
              ))}
          </section>
        </>
        )} />
        {role === "admin" && <Route path="/settings/accounts" element={(
          <>
          {role === "admin" && <CreateAccountPanel onCreated={load} />}
          {role === "admin" && <ImpersonatePanel people={people} roleOf={roleOf} selfEmail={email} />}
          <section className="panel">
            <div className="panel-head">
              <label className="form">
                {t("Search accounts")}
                <input
                  type="search"
                  value={accountQuery}
                  onChange={(e) => {
                    setAccountQuery(e.target.value);
                    setPerson("");
                  }}
                  placeholder={t("Name or email…")}
                />
              </label>
              <label className="form">
                {t("Rights")}
                <select
                  value={rightsFilter}
                  onChange={(e) => setRightsFilter(e.target.value)}
                >
                  <option value="">{t("All rights")}</option>
                  <option value="employee">{t("Employee")}</option>
                  <option value="hr">{t("HR")}</option>
                  <option value="sales">{t("Sales||role")}</option>
                  <option value="admin">{t("Admin")}</option>
                  <option value="candidate">{t("Candidate")}</option>
                </select>
              </label>
            </div>
            <p className="muted small-text">
              {t("Rights are assigned in the Access manager. This list is read-only.")}
            </p>
            {visibleAccounts.map((p) => (
              <div className="list-row" key={p.id}>
                <div>
                  <h3>{p.full_name || t("New account")}</h3>
                  <p className="muted">{p.email}</p>
                </div>
                <div className="actions">
                  <Pill status={roleOf(p.id)} />
                  <span className="muted small-text">
                    {t("Joined {date}", { date: formatDate(p.created_at) })}
                  </span>
                </div>
              </div>
            ))}
            {visibleAccounts.length === 0 && (
              <Empty title={t("No accounts match")}>
                {t("Try a different name, email, or rights type.")}
              </Empty>
            )}
          </section>
          <section className="panel">
            <h2>{t("Onboarding documents")}</h2>
            {documents.filter((d) => docVisible(d.candidate_id)).length ? (
              documents
                .filter((d) => docVisible(d.candidate_id))
                .map((d) => (
                  <div className="list-row" key={d.id}>
                    <div>
                      <h3 className="document-name">{d.name}</h3>
                      <p className="muted">
                        {name(d.candidate_id)} · {d.category} ·{" "}
                        {formatDate(d.created_at)}
                      </p>
                    </div>
                    <button
                      className="btn secondary small"
                      disabled={busy}
                      onClick={() =>
                        void action(
                          () =>
                            downloadFile(
                              "candidate-documents",
                              d.storage_path,
                              d.name,
                            ),
                          t("Document downloaded."),
                        )
                      }
                    >
                      {t("Download")}
                    </button>
                  </div>
                ))
            ) : (
              <Empty title={t("No documents yet")}>
                {t("Candidate uploads will appear here, ready for review.")}
              </Empty>
            )}
          </section>
          <section className="panel">
            <h2>{t("Candidate rights requests")}</h2>
            {candidateRequests.length ? (
              candidateRequests.map((r) => (
                <div className="list-row" key={r.id}>
                  <div>
                    <h3>{REQUEST_KIND_LABELS[r.kind] ?? r.kind.replace("_", " ")}</h3>
                    <p className="muted">
                      {r.email} · {formatDate(r.created_at)}
                    </p>
                    {r.message && <p className="wrap">{r.message}</p>}
                    <Pill status={r.status} />
                    {r.admin_note && <p className="small-text">{t("Response: {note}", { note: r.admin_note })}</p>}
                  </div>
                  {r.status === "open" && (
                    <form
                      className="form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const f = new FormData(e.currentTarget);
                        void action(async () => {
                          const result = await db()
                            .from("candidate_requests")
                            .update({
                              status: "resolved",
                              admin_note: String(f.get("note")).trim(),
                            })
                            .eq("id", r.id)
                            .select("id")
                            .single();
                          if (result.error) throw result.error;
                        }, t("Request resolved."));
                      }}
                    >
                      <label>
                        {t("Response")}
                        <input name="note" maxLength={2000} placeholder={t("What HR did about it")} />
                      </label>
                      <button className="btn secondary small" disabled={busy}>
                        {t("Resolve")}
                      </button>
                    </form>
                  )}
                </div>
              ))
            ) : (
              <Empty title={t("No requests yet")}>
                {t("Human re-review and GDPR requests from the HR portal land here.")}
              </Empty>
            )}
          </section>
        </>
        )} />}
        <Route path="/tool-requests" element={(
          <>
          <section className="panel">
            {!requests.length && (
              <Empty title={t("All clear")}>
                {t("New access requests will appear here for review.")}
              </Empty>
            )}
            {requests.map((r) => (
              <div className="list-row" key={r.id}>
                <div>
                  <h3>{r.tool_name}</h3>
                  <p className="muted">
                    {name(r.candidate_id)} · {formatDate(r.created_at)}
                  </p>
                  <p className="wrap">{r.reason}</p>
                  <Pill status={r.status} />
                  {r.admin_note && (
                    <p className="small-text">{t("Your response: {note}", { note: r.admin_note })}</p>
                  )}
                </div>
                <form
                  className="form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    void action(async () => {
                      const result = await db()
                        .from("tool_requests")
                        .update({
                          status: String(f.get("status")),
                          admin_note: String(f.get("note")),
                        })
                        .eq("id", r.id)
                        .select("id")
                        .single();
                      if (result.error) throw result.error;
                    }, t("Request updated."));
                  }}
                >
                  <label>
                    {t("Decision")}
                    <select name="status" defaultValue={r.status}>
                      <option value="pending">{t("Pending")}</option>
                      <option value="approved">{t("Approved")}</option>
                      <option value="declined">{t("Declined")}</option>
                    </select>
                  </label>
                  <label>
                    {t("Response to candidate")}
                    <input
                      name="note"
                      defaultValue={r.admin_note}
                      maxLength={1000}
                      placeholder={t("Next steps or a short explanation")}
                    />
                  </label>
                  <button className="btn secondary small" disabled={busy}>
                    {t("Save response")}
                  </button>
                </form>
              </div>
            ))}
          </section>
        </>
        )} />
        <Route path="/settings" element={<SettingsPage section="account" isOwner={isOwner} email={email} />} />
        <Route path="/settings/ai" element={<SettingsPage section="ai" isOwner={isOwner} email={email} />} />
        <Route path="/settings/drive" element={<SettingsPage section="drive" isOwner={isOwner} email={email} />} />
        {role === "admin" && <Route path="/settings/signatures" element={<SettingsPage section="signatures" isOwner={isOwner} isAdmin email={email} />} />}
      </Routes>
      )}
      {loading && (
        <p className="muted" role="status">
          {t("Refreshing workspace…")}
        </p>
      )}
    </AdminShell>
    </AssistantProvider>
  );
}
