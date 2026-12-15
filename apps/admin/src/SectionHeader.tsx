/**
 * Unified section header — the same top menu on every page, rendered in the
 * AdminShell top bar. Shows the section name, a divider, then that section's
 * screens as tabs (pages without sub-screens render the name alone). The
 * active tab's 2px rule sits on the top bar's bottom hairline.
 */
import { cn } from "cn";
import { t } from "@quicksort/i18n";

export type SectionTab = { id: string; href: string; label: string };

export const SALES_TABS: SectionTab[] = [
  { id: "sales-dashboard", href: "/sales", label: t("Dashboard") },
  { id: "sales-pipeline", href: "/sales/pipeline", label: t("Pipeline") },
  { id: "sales-clients", href: "/sales/clients", label: t("Clients") },
  { id: "sales-people", href: "/sales/people", label: t("Contacts") },
  { id: "sales-projects", href: "/sales/projects", label: t("Projects") },
  { id: "sales-invoicing", href: "/sales/invoicing", label: t("Invoicing") },
  { id: "sales-freelancer-invoices", href: "/sales/freelancer-invoices", label: t("Freelancer invoices") },
];

export const HR_TABS: SectionTab[] = [
  { id: "hr-overview", href: "/hr", label: t("Overview") },
  { id: "recruiting", href: "/hr/recruiting", label: t("Recruiting") },
  { id: "hr-opportunities", href: "/hr/recruiting/needs", label: t("Opportunities") },
  { id: "hr-people", href: "/hr/people", label: t("People") },
  { id: "journeys", href: "/hr/journeys", label: t("Journeys") },
  { id: "hr-documents", href: "/hr/documents", label: t("Documents") },
  { id: "hr-payslips", href: "/hr/payslips", label: t("Payslips") },
  { id: "jobs", href: "/hr/jobs", label: t("Job posts") },
];

export const OPS_TABS: SectionTab[] = [
  { id: "operations", href: "/operations", label: t("Board") },
  { id: "ops-business-plan", href: "/operations/business-plan", label: t("Business plan") },
  { id: "ops-checks", href: "/operations/checks", label: t("Checks") },
  { id: "ops-admin", href: "/operations/admin", label: t("Admin") },
];

export function SectionHeader({
  label,
  tabs = [],
  current,
  onNavigate,
}: {
  label: string;
  tabs?: SectionTab[];
  current: string;
  onNavigate: (id: string) => void;
}) {
  return (
    <nav
      aria-label={t("{label} sections", { label })}
      className="-mb-px flex h-full items-stretch gap-6 overflow-x-auto [scrollbar-width:none]"
    >
      <span className="flex shrink-0 items-center text-sm font-medium text-foreground">{label}</span>
      {tabs.length > 0 && <span aria-hidden="true" className="my-auto h-4 w-px shrink-0 bg-border" />}
      {tabs.map((tab) => {
        const active = current === tab.id;
        return (
          <a
            key={tab.id}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex shrink-0 items-center border-b-2 border-transparent px-0.5 text-sm whitespace-nowrap text-muted-foreground no-underline transition-colors hover:text-foreground",
              active && "border-foreground text-foreground",
            )}
            onClick={(event) => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              onNavigate(tab.id);
            }}
          >
            {tab.label}
          </a>
        );
      })}
    </nav>
  );
}
