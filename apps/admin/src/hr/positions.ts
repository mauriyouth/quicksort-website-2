import { t } from "@quicksort/i18n";
import type { Opportunity, PositionStatus } from "./domain";

export const POSITIONS_LIST = "/hr/recruiting/positions";

export type PositionTab = "pipeline" | "post" | "details";
const TABS: readonly PositionTab[] = ["pipeline", "post", "details"];

export function positionUrl(id: string, tab: PositionTab = "pipeline"): string {
  return tab === "pipeline" ? `${POSITIONS_LIST}/${id}` : `${POSITIONS_LIST}/${id}/${tab}`;
}

/** `id` is '' off the positions pages and 'new' on the create page. */
export function positionRoute(pathname: string): { id: string; tab: PositionTab } {
  const [id = "", tab = ""] = pathname.replace(/\/+$/, "").startsWith(`${POSITIONS_LIST}/`)
    ? pathname.replace(/\/+$/, "").slice(POSITIONS_LIST.length + 1).split("/")
    : [];
  return { id, tab: TABS.find((x) => x === tab) ?? "pipeline" };
}

export function legacyNeedRedirect(pathname: string): string | null {
  const path = pathname.replace(/\/+$/, "");
  if (path === "/hr/jobs" || path === "/hr/recruiting/needs") return POSITIONS_LIST;
  const match = /^\/hr\/recruiting\/needs\/([^/]+)$/.exec(path);
  return match ? positionUrl(match[1]) : null;
}

// Job post contract types: the stored value stays English.
export const CONTRACT_TYPES: { value: string; label: string }[] = [
  { value: "Permanent (CDI)", label: t("Permanent (CDI)") },
  { value: "Fixed-term (CDD)", label: t("Fixed-term (CDD)") },
  { value: "Contract", label: t("Contract||job") },
  { value: "Internship", label: t("Internship") },
  { value: "Apprenticeship", label: t("Apprenticeship") },
];

export function positionStatusLabel(status: PositionStatus): string {
  switch (status) {
    case "draft": return t("Draft");
    case "open": return t("Open||position");
    case "filled": return t("Filled");
    case "closed": return t("Closed");
  }
}

export const canAddCandidates = (o: Pick<Opportunity, "status" | "archived_at">): boolean => o.status === "open" && !o.archived_at;
