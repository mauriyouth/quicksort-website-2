export { usePortalRoute, resolvePortalRoute } from './routes';
// Design-system library — re-exported so portal apps depend on one package.
export {
  ThemeToggle,
  Logo,
  LogoMark,
  getTheme,
  setTheme,
  restoreTheme,
  type QuicksortTheme,
} from "@quicksort/design-system";
import {
  ThemeToggle,
} from "@quicksort/design-system";
import { SignIn, useClerk } from "@clerk/react";
import { useEffect, useState, type ReactNode } from "react";
import {
  LogOut,
  ShieldCheck,
  CircleHelp,
  PanelLeftClose,
  PanelLeftOpen,
  type LucideIcon,
} from "lucide-react";
import { db, configured, errorMessage } from "@quicksort/hr-db";
import type { AuthState } from "@quicksort/hr-db/auth";
import { formatDate as formatLocaleDate, t } from "@quicksort/i18n";
export function Brand() {
  return (
    <a className="brand" href="/" aria-label={t("Quicksort OS home")}>
      {/* Exact geometry and lettering from the live Quicksort.fr header. */}
      <span className="brand-word">Quicksort</span>
      <span className="brand-symbol" aria-hidden="true">
        <span className="brand-disc" />
        <span className="brand-cut" />
        <span className="brand-dot" />
      </span>
    </a>
  );
}
export function Notice({
  error,
  children,
}: {
  error?: boolean;
  children: ReactNode;
}) {
  return children ? (
    <div
      className={`notice ${error ? "error" : ""}`}
      role={error ? "alert" : "status"}
    >
      {children}
    </div>
  ) : null;
}
export function Empty({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <CircleHelp size={28} />
      <h3>{title}</h3>
      <p>{children}</p>
      {action}
    </div>
  );
}
/** Display labels for record statuses and roles. The stored value stays
 *  as is (English shows it unchanged); unknown values show raw. */
const STATUS_LABELS: Record<string, string> = {
  published: t("published||status"),
  draft: t("draft||status"),
  pending: t("pending||status"),
  approved: t("approved||status"),
  declined: t("declined||status"),
  rejected: t("rejected||status"),
  revoked: t("revoked||status"),
  submitted: t("submitted||status"),
  pending_approval: t("pending_approval||status"),
  filled: t("filled||status"),
  cancelled: t("cancelled||status"),
  closed: t("closed||status"),
  open: t("open||status"),
  resolved: t("resolved||status"),
  active: t("active||status"),
  "in review": t("in review||status"),
  owner: t("owner||status"),
  admin: t("admin||status"),
  hr: t("hr||status"),
  sales: t("sales||status"),
  employee: t("employee||status"),
  candidate: t("candidate||status"),
  alumni: t("alumni||status"),
  pending_direction: t("pending_direction||status"),
  shared: t("shared||status"),
  accepted: t("accepted||status"),
  expired: t("expired||status"),
  completed: t("completed||status"),
  hired: t("hired||status"),
  withdrawn: t("withdrawn||status"),
  preboarding: t("preboarding||status"),
  offboarding: t("offboarding||status"),
  ended: t("ended||status"),
  proposed: t("proposed||status"),
  reserved: t("reserved||status"),
  confirmed: t("confirmed||status"),
  // Hiring pipeline stages
  application: t("application||status"),
  screening: t("screening||status"),
  hr_interview: t("hr_interview||status"),
  technical_interview: t("technical_interview||status"),
  offer: t("offer||status"),
};
/** A status or role value as shown to people. */
export function statusLabel(status: string) {
  return STATUS_LABELS[status] ?? status;
}
export function Pill({ status }: { status: string }) {
  return <span className={`pill ${status}`}>{statusLabel(status)}</span>;
}
export function Stat({
  label,
  value,
  detail,
  icon: Icon,
}: {
  label: string;
  value: number;
  detail: string;
  icon: LucideIcon;
}) {
  return (
    <div className="stat">
      <div className="stat-top">
        {label}
        <Icon size={18} />
      </div>
      <strong>{value.toString().padStart(2, "0")}</strong>
      <small>{detail}</small>
    </div>
  );
}
export type ShellNavItem = {
  id: string;
  href: string;
  label: string;
  icon: LucideIcon;
  children?: { id: string; href: string; label: string }[];
};
function currentLabel(nav: ShellNavItem[], current: string) {
  const top = nav.find((n) => n.id === current);
  if (top) return top.label;
  const child = nav.flatMap((n) => n.children ?? []).find((c) => c.id === current);
  return child?.label ?? t("Page not found");
}
export function Shell({
  portal,
  email,
  nav,
  current,
  onNavigate,
  children,
  hideSubmenu = false,
  hideTopbar = false,
  sidebarAction,
}: {
  portal: string;
  email: string;
  nav: ShellNavItem[];
  current: string;
  onNavigate: (id: string) => void;
  children: ReactNode;
  /** Suppress the automatic section submenu (screens that render their own). */
  hideSubmenu?: boolean;
  /** Suppress the breadcrumb top bar (screens styled without one). */
  hideTopbar?: boolean;
  /** Optional control rendered in the sidebar under the portal label. */
  sidebarAction?: ReactNode;
}) {
  const [error, setError] = useState("");
  const clerk = useClerk();
  const [collapsed, setCollapsed] = useState(
    () => {
      try { return localStorage.getItem("qs-shell-collapsed") === "1"; } catch { return false; }
    },
  );
  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      try { localStorage.setItem("qs-shell-collapsed", next ? "1" : "0"); } catch {}
      return next;
    });
  }
  // Section page (e.g. "/hr") shows its horizontal submenu, including when
  // the section landing route itself is the current page (e.g. "/sales").
  const submenu = hideSubmenu
    ? undefined
    : nav.find((item) =>
    item.children &&
    (item.children.some((child) => child.id === current) || item.id === current),
  );
  async function signOut() {
    try { await clerk.signOut(); } catch (error) { setError(errorMessage(error)); }
  }
  return (
    <div className={`shell ${collapsed ? "shell-collapsed" : ""}`}>
      <aside className="sidebar">
        <div className="sidebar-top">
          <Brand />
          <button
            type="button"
            className="sidebar-toggle"
            onClick={toggleCollapsed}
            aria-expanded={!collapsed}
            aria-label={collapsed ? t("Expand menu") : t("Collapse menu")}
            title={collapsed ? t("Expand menu") : t("Collapse menu")}
          >
            {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </button>
        </div>
        <div className="portal-label">{t("{portal} workspace", { portal })}</div>
        {sidebarAction}
        <nav className="nav" aria-label={t("Main navigation")}>
          {nav.map((item) => {
            const sectionActive = !!item.children?.some(
              (child) => child.id === current,
            );
            const active = current === item.id || sectionActive;
            return (
              <a href={item.href}
                key={item.id}
                className={active ? "active" : ""}
                aria-current={active ? "page" : undefined}
                title={item.label}
                onClick={(event) => {
                  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  event.preventDefault();
                  onNavigate(item.id);
                }}
              >
                <item.icon size={18} />
                <span className="nav-label">{item.label}</span>
              </a>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <ShieldCheck size={22} />
          <p className="sidebar-bottom-text">
            {t("Your Quicksort workspace.")}
            <br />
            {t("Connected, from day one.")}
          </p>
          <p className="sidebar-bottom-text">{email}</p>
          <button onClick={signOut}>
            <LogOut size={15} />
            <span className="sidebar-bottom-text">{t("Sign out")}</span>
          </button>
        </div>
      </aside>
      <div className="workspace">
        {!hideTopbar && (
        <header className="topbar">
          <strong>
            {portal} / {currentLabel(nav, current)}
          </strong>
          <div className="topbar-actions">
            <ThemeToggle size="sm" />
            <button className="link-button" onClick={signOut}>
              {t("Sign out")}
            </button>
          </div>
        </header>
        )}
        <main className="content">
          <Notice error>{error}</Notice>
          {submenu && (
            <nav className="submenu" aria-label={t("{label} sections", { label: submenu.label })}>
              {submenu.children!.map((child) => (
                <a
                  href={child.href}
                  key={child.id}
                  className={current === child.id ? "active" : ""}
                  aria-current={current === child.id ? "page" : undefined}
                  onClick={(event) => {
                    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                    event.preventDefault();
                    onNavigate(child.id);
                  }}
                >
                  {child.label}
                </a>
              ))}
            </nav>
          )}
          {current === 'not-found' ? <Empty title={t("Page not found")} action={<a href={nav[0].href}>{t("Return to your workspace")}</a>}>{t("Choose a section from the navigation.")}</Empty> : children}
        </main>
      </div>
    </div>
  );
}
export function Heading({
  eyebrow,
  title,
  children,
  action,
}: {
  eyebrow: string;
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="heading">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{children}</p>
      </div>
      {action}
    </div>
  );
}
export function AuthGate({
  auth,
  admin = false,
  children,
}: {
  auth: AuthState;
  admin?: boolean;
  children: ReactNode;
}) {
  const clerk = useClerk();
  if (!configured)
    return (
      <AuthLayout admin={admin}>
        <h2>{t("Workspace coming online")}</h2>
        <p className="muted">
          {t("This portal is not connected yet. Please contact Quicksort to complete setup.")}
        </p>
      </AuthLayout>
    );
  if (auth.loading)
    return (
      <div className="loading" role="status">
        {t("Opening your workspace…")}
      </div>
    );
  if (auth.error)
    return (
      <AuthLayout admin={admin}>
        {/* sync_clerk_profile() rejects a sign-in that no admin has linked to a workspace account yet. */}
        <Notice error>
          {auth.error.includes("workspace user id (uuid)")
            ? t("Your account is not set up yet. Ask a Quicksort administrator to create your portal account, then retry.")
            : auth.error}
        </Notice>
        <button className="btn" onClick={() => location.reload()}>
          {t("Retry")}
        </button>
        <button className="link-button" onClick={() => clerk.signOut()}>{t("Sign out")}</button>
      </AuthLayout>
    );
  if (!auth.session) return <AuthLayout admin={admin}><AuthForm admin={admin} /></AuthLayout>;
  if (admin && auth.role !== "admin") return <AuthLayout admin><AdminAccessPending userId={auth.session.user.id} /></AuthLayout>;
  return <>{children}</>;
}
function AuthLayout({
  admin,
  children,
}: {
  admin?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="auth-layout">
      <section className="auth-story">
        <Brand />
        <div>
          <div className="eyebrow">{t("Human + AI. Better, together.")}</div>
          <h1>
            {admin ? t("Great teams.") : t("Your next chapter.")}
            <br />
            <span>{admin ? t("Start here.") : t("Starts here.")}</span>
          </h1>
          <p>
            {admin
              ? t("Bring the right people on board. Manage opportunities, documents and access from your team’s workspace.")
              : t("Get ready for your first day. Share your documents, review your contracts and get the tools you need.")}
          </p>
        </div>
        <div className="eyebrow">{t("Quicksort · Paris, France")}</div>
      </section>
      <section className="auth-main">
        <div className="auth-box">{children}</div>
      </section>
    </div>
  );
}
function AuthForm({ admin }: { admin: boolean }) {
  return <><div className="eyebrow">{admin ? t("Admin portal") : t("HR portal")}</div>
    <h2>{t("Welcome to Quicksort.")}</h2><p className="muted">{admin ? t("Continue with Google. Workspace access requires owner approval.") : t("Continue with Google to follow your application, view your contracts and start onboarding.")}</p>
    <SignIn routing="hash" forceRedirectUrl={location.origin + location.pathname + location.search} signUpForceRedirectUrl={location.origin + location.pathname + location.search} />
  </>;
}
export function AccountSecurity() {
  const clerk = useClerk();
  return <><h2>{t("Your account")}</h2><p className="muted">{t("Manage your Google connection and active sessions.")}</p><button className="btn" onClick={() => clerk.openUserProfile()}>{t("Manage account")}</button></>;
}
/** A date in the page's language, e.g. "15 Dec 2026" / "15 déc. 2026". */
export function formatDate(value: string) {
  return formatLocaleDate(value, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function AdminAccessPending({userId}:{userId:string}){
  const clerk = useClerk();
  const [status,setStatus]=useState<string|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  useEffect(()=>{let active=true;db().from("admin_access_requests").select("status").eq("user_id",userId).maybeSingle().then(({data,error})=>{if(active){setStatus(data?.status??null);if(error)setError(error.message)}});return()=>{active=false}},[userId]);
  async function request(){setBusy(true);setError("");const {error}=await db().from("admin_access_requests").insert({user_id:userId});if(error&&error.code!=="23505")setError(error.message);else setStatus("pending");setBusy(false)}
  return <><div className="eyebrow">{t("Admin access")}</div><h2>{status==="pending"?t("Awaiting approval."):status==="revoked"?t("Access revoked."):status==="rejected"?t("Request not approved."):t("Approval required.")}</h2><p className="muted">{t("You are signed in. Only accounts approved by Quicksort’s owners can enter the admin workspace.")}</p><Notice error>{error}</Notice>{status?<p className="muted">{status==="pending"?t("Your request is with the owners. This page checks for approval automatically."):t("Contact a workspace owner to discuss your access.")}</p>:<button className="btn" disabled={busy} onClick={request}>{busy?t("Sending…"):t("Request admin access")}</button>}<button className="link-button" style={{marginTop:24,display:"block"}} onClick={()=>clerk.signOut()}>{t("Sign out")}</button></>;
}
