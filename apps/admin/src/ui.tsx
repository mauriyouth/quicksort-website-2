/**
 * Small admin patterns on top of @quicksort-sas/ui, shared by the pages
 * migrated off the hr-ui primitives (Notice, Empty, Pill).
 */
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  buttonVariants,
} from "@quicksort-sas/ui";
import { cn } from "cn";
import { t } from "@quicksort/i18n";
import { statusLabel } from "@quicksort/hr-ui";

/** Page-level error and success messages (replaces hr-ui <Notice>). */
export function PageAlerts({ error, message }: { error?: string; message?: string }) {
  if (!error && !message) return null;
  return (
    <div className="flex flex-col gap-2" role="status">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {message && (
        <Alert variant="success">
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}

/** Dashed empty state for a list or panel (replaces hr-ui <Empty>). */
export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <Empty className="border border-dashed border-border py-8">
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        {children && <EmptyDescription>{children}</EmptyDescription>}
      </EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  );
}

const STATUS_VARIANT: Record<string, "default" | "secondary" | "outline" | "success" | "warning" | "destructive"> = {
  published: "success",
  approved: "success",
  draft: "secondary",
  pending: "warning",
  rejected: "destructive",
  revoked: "destructive",
  owner: "default",
  admin: "outline",
  // Opportunities (requisitions)
  open: "success",
  submitted: "warning",
  filled: "default",
  cancelled: "destructive",
  closed: "secondary",
};

/** Record status chip (replaces hr-ui <Pill>). */
export function StatusBadge({ status }: { status: string }) {
  return <Badge variant={STATUS_VARIANT[status] ?? "secondary"}>{statusLabel(status)}</Badge>;
}

/** Page title block with an optional eyebrow, intro and primary action
 *  (replaces hr-ui / candidate-ui <Heading>). */
export function PageHeading({ eyebrow, title, action, children }: { eyebrow?: string; title: string; action?: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex max-w-2xl flex-col gap-2">
        {eyebrow && <span className="label-mono">{eyebrow}</span>}
        <h1 className="m-0 text-3xl font-medium tracking-tight">{title}</h1>
        {children && <p className="m-0 text-sm text-muted-foreground">{children}</p>}
      </div>
      {action}
    </header>
  );
}

/** Button styling for an <a>. buttonVariants() alone leaves conflicting
 *  classes (border-transparent + border-foreground) unmerged; <Button> runs
 *  them through cn(), so links must too. */
export const linkButton = (options?: Parameters<typeof buttonVariants>[0]) => cn(buttonVariants(options));

/** The form's current values, skipping controls inside a nested save scope
 *  (e.g. an inline staffing editor with its own Save) and buttons. */
function formSnapshot(form: HTMLFormElement) {
  const parts: string[] = [];
  for (const el of Array.from(form.elements)) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)) continue;
    if (!el.name || el.disabled) continue;
    const scope = el.closest("[data-save-scope]");
    if (scope && form.contains(scope)) continue;
    if (el instanceof HTMLInputElement) {
      if (["button", "submit", "reset"].includes(el.type)) continue;
      if (el.type === "checkbox" || el.type === "radio") {
        parts.push(`${el.name}=${el.checked ? el.value : ""}`);
        continue;
      }
      if (el.type === "file") {
        parts.push(`${el.name}=${Array.from(el.files ?? []).map((f) => `${f.name}:${f.size}`).join(",")}`);
        continue;
      }
    }
    if (el instanceof HTMLSelectElement && el.multiple) {
      parts.push(`${el.name}=${Array.from(el.selectedOptions).map((o) => o.value).join(",")}`);
      continue;
    }
    parts.push(`${el.name}=${el.value}`);
  }
  return parts.join("\u0000");
}

/** True once the form's values differ from what they were when it loaded
 *  (or when `resetKey` last changed). Watches input/change events plus DOM
 *  mutations, so custom pickers that write hidden inputs count too. */
function useFormDirty(anchor: RefObject<HTMLElement | null>, formId: string | undefined, resetKey: unknown) {
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    const form = formId ? document.getElementById(formId) : anchor.current?.closest("form");
    if (!(form instanceof HTMLFormElement)) return;
    let baseline: string | null = null;
    let frame = 0;
    const check = () => {
      frame = 0;
      if (baseline !== null) setDirty(formSnapshot(form) !== baseline);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(check);
    };
    setDirty(false);
    // Let child effects settle (pickers fill their hidden inputs) before the baseline.
    const settle = window.setTimeout(() => {
      baseline = formSnapshot(form);
    }, 150);
    form.addEventListener("input", schedule);
    form.addEventListener("change", schedule);
    const observer = new MutationObserver(schedule);
    observer.observe(form, { subtree: true, childList: true, attributes: true, attributeFilter: ["value", "checked", "data-state", "aria-checked", "aria-pressed"] });
    return () => {
      window.clearTimeout(settle);
      if (frame) cancelAnimationFrame(frame);
      form.removeEventListener("input", schedule);
      form.removeEventListener("change", schedule);
      observer.disconnect();
    };
  }, [anchor, formId, resetKey]);
  return dirty;
}

/**
 * The one save/cancel pattern for a page-level edit form: a bar pinned to the
 * bottom of the viewport that appears once something is edited, so the
 * actions stay visible while scrolling a long form. Status text on the left,
 * then Cancel (outline), then the primary save (lime pivot, Cmd+S target).
 * `form` links the save button to a form it sits outside of; `resetKey`
 * re-baselines "unchanged" (e.g. after a save that keeps the page open).
 * `status` keeps the bar up on its own (a save confirmation or an error).
 */
export function SaveBar({
  status,
  idleStatus,
  onCancel,
  cancelLabel = t("Cancel"),
  saveLabel = t("Save changes"),
  saving = false,
  disabled = false,
  form,
  resetKey,
}: {
  status?: ReactNode;
  idleStatus?: ReactNode;
  onCancel: () => void;
  cancelLabel?: string;
  saveLabel?: string;
  saving?: boolean;
  disabled?: boolean;
  form?: string;
  resetKey?: unknown;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  const dirty = useFormDirty(anchor, form, resetKey);
  const visible = dirty || saving || Boolean(status);
  return (
    <div
      ref={anchor}
      className={cn(
        "sticky bottom-3 z-10 flex flex-wrap items-center justify-end gap-2 rounded-xl border border-border bg-background/95 p-3 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-background/85",
        !visible && "hidden",
      )}
    >
      <span className="mr-auto min-w-0 flex-1 basis-48 text-sm text-muted-foreground" role="status">
        {status || (dirty ? idleStatus ?? t("Unsaved changes") : null)}
      </span>
      <div className="flex shrink-0 items-center gap-2 max-sm:w-full max-sm:*:flex-1">
        <Button type="button" variant="outline" disabled={saving} onClick={onCancel}>
          {cancelLabel}
        </Button>
        <Button type="submit" form={form} variant="pivot" data-save-shortcut disabled={disabled || saving || !visible}>
          {saving ? t("Saving…") : saveLabel}
        </Button>
      </div>
    </div>
  );
}
