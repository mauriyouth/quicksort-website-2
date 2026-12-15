/**
 * Admin workspace shell, built on @quicksort-sas/ui: a collapsible sidebar
 * (icons-only when collapsed, a sheet on mobile) and a sticky top bar that
 * carries the section header and the theme switch. Replaces the shared
 * hr-ui <Shell> for both the admin workspace and the employee portal
 * (HrPortal); the other apps keep theirs.
 *
 * Page content still renders inside `.content` (max-width, padding) so pages
 * not yet migrated to components keep their layout.
 */
import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { useClerk } from "@clerk/react";
import { LogOut, Moon, Search, Sparkles, Sun } from "lucide-react";
import {
  Button,
  Kbd,
  QuicksortLogo,
  QuicksortMark,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarSeparator,
  SidebarTrigger,
  useSidebar,
} from "@quicksort-sas/ui";
import { Empty, Notice, getTheme, setTheme, type ShellNavItem } from "@quicksort/hr-ui";
import { errorMessage } from "@quicksort/hr-db";
import { lang, setLang, t } from "@quicksort/i18n";
import { useAssistantInternal } from "./assistant/AssistantProvider.tsx";
import { AssistantPanel } from "./assistant/AssistantPanel.tsx";

const COLLAPSED_KEY = "qs-shell-collapsed";

/** Plain left-click → client-side navigation; modified clicks keep the link. */
function routeClick(event: MouseEvent<HTMLAnchorElement>, go: () => void) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  go();
}

export function AdminShell({
  portal,
  email,
  nav,
  current,
  onNavigate,
  header,
  onSearch,
  children,
}: {
  portal: string;
  email: string;
  nav: ShellNavItem[];
  current: string;
  onNavigate: (id: string) => void;
  /** Rendered in the sticky top bar (the page's SectionHeader). */
  header?: ReactNode;
  /** Shows the workspace search entry in the sidebar when set. */
  onSearch?: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem(COLLAPSED_KEY) !== "1"; } catch { return true; }
  });
  function changeOpen(next: boolean) {
    setOpen(next);
    try { localStorage.setItem(COLLAPSED_KEY, next ? "0" : "1"); } catch { /* not persisted */ }
  }
  return (
    <SidebarProvider open={open} onOpenChange={changeOpen}>
      <AdminSidebar portal={portal} email={email} nav={nav} current={current} onNavigate={onNavigate} onSearch={onSearch} />
      <SidebarInset className="admin-workspace min-w-0">
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-3 border-b border-border bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/80">
          <SidebarTrigger className="-ml-1 text-muted-foreground" />
          <div className="min-w-0 flex-1 self-stretch">{header}</div>
          <AskButton />
          <LanguageSwitch />
          <ThemeSwitch />
        </header>
        {/* The assistant docks as a right column beside the page. */}
        <div className="flex min-w-0 flex-1">
          {/* my-0: legacy .content uses `margin: auto`, which would centre short
              pages vertically inside the flex-column inset. */}
          <main className="content admin-content my-0 w-full min-w-0">
            {current === "not-found" ? (
              <Empty title={t("Page not found")} action={<a href={nav[0].href}>{t("Return to your workspace")}</a>}>
                {t("Choose a section from the navigation.")}
              </Empty>
            ) : (
              children
            )}
          </main>
          <AssistantPanel />
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}

function AdminSidebar({
  portal,
  email,
  nav,
  current,
  onNavigate,
  onSearch,
}: {
  portal: string;
  email: string;
  nav: ShellNavItem[];
  current: string;
  onNavigate: (id: string) => void;
  onSearch?: () => void;
}) {
  const clerk = useClerk();
  const { isMobile, setOpenMobile } = useSidebar();
  const [error, setError] = useState("");
  function go(id: string) {
    onNavigate(id);
    if (isMobile) setOpenMobile(false);
  }
  async function signOut() {
    try { await clerk.signOut(); } catch (err) { setError(errorMessage(err)); }
  }
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="gap-3 px-3 pt-4">
        <a
          href="/"
          aria-label={t("Quicksort OS home")}
          className="flex h-8 items-center px-1 text-sidebar-foreground"
        >
          <QuicksortLogo className="group-data-[collapsible=icon]:hidden" />
          <QuicksortMark className="hidden h-5 group-data-[collapsible=icon]:block" />
        </a>
        {onSearch && (
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton variant="outline" tooltip={t("Search (⌘P)")} onClick={onSearch} className="text-muted-foreground">
                <Search />
                <span className="flex-1">{t("Search")}</span>
                <Kbd className="group-data-[collapsible=icon]:hidden">⌘P</Kbd>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        )}
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel className="label-mono">{t("{portal} workspace", { portal })}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {nav.map((item) => {
                const active = current === item.id || !!item.children?.some((child) => child.id === current);
                return (
                  <SidebarMenuItem key={item.id}>
                    <SidebarMenuButton
                      isActive={active}
                      tooltip={item.label}
                      render={
                        <a
                          href={item.href}
                          aria-current={active ? "page" : undefined}
                          onClick={(event) => routeClick(event, () => go(item.id))}
                        />
                      }
                    >
                      <item.icon />
                      <span>{item.label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarSeparator className="data-horizontal:w-auto" />
      <SidebarFooter className="pb-4">
        {error && <Notice error>{error}</Notice>}
        <p className="truncate px-2 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden" title={email}>
          {email}
        </p>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton tooltip={t("Sign out")} onClick={signOut}>
              <LogOut />
              <span>{t("Sign out")}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

/** Opens the assistant (⌘J); only rendered when the assistant is enabled for this role. */
function AskButton() {
  const assistant = useAssistantInternal();
  if (!assistant?.enabled) return null;
  return (
    <Button
      ref={assistant.triggerRef}
      variant="outline"
      size="sm"
      aria-pressed={assistant.open}
      onClick={assistant.toggle}
      className={assistant.open ? "bg-accent" : undefined}
    >
      <Sparkles />
      {t("Ask")}
      <Kbd className="hidden sm:inline-flex">⌘J</Kbd>
    </Button>
  );
}

/** Light/dark switch. Writes data-theme (main.tsx mirrors it to `.dark`). */
function ThemeSwitch() {
  const [theme, setThemeState] = useState(() => getTheme());
  useEffect(() => {
    const root = document.documentElement;
    const observer = new MutationObserver(() => setThemeState(getTheme()));
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);
  const next = theme === "dark" ? "light" : "dark";
  const label = next === "light" ? t("Switch to light mode") : t("Switch to dark mode");
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      title={label}
      onClick={() => setTheme(next)}
      className="text-muted-foreground"
    >
      {theme === "dark" ? <Sun /> : <Moon />}
    </Button>
  );
}

/**
 * FR/EN switch. Shows the language it switches to; the label is written in
 * that language so someone who can't read the current one still finds it.
 */
function LanguageSwitch() {
  const next = lang === "fr" ? "en" : "fr";
  const label = next === "fr" ? "Passer en français" : "Switch to English";
  return (
    <Button
      variant="ghost"
      size="sm"
      lang={next}
      aria-label={label}
      title={label}
      onClick={() => setLang(next)}
      className="label-mono px-2 text-muted-foreground"
    >
      {next.toUpperCase()}
    </Button>
  );
}
