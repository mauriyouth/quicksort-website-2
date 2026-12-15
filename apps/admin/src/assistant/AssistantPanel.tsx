/**
 * The docked assistant: a right column beside the page (a full-width sheet
 * below md) with the thread — user bubbles, assistant text, the reads it ran
 * as a checklist, and one action card per proposed write — and the composer.
 */
import { Fragment, useEffect, useRef, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { getToolName, isToolUIPart, type UIMessage } from "ai";
import { Check, Mail, Plus, Sparkles, X } from "lucide-react";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Sheet,
  SheetContent,
  Spinner,
  useSidebar,
} from "@quicksort-sas/ui";
import { cardKey, useAssistantInternal, type GmailState } from "./AssistantProvider.tsx";
import { ActionCard } from "./ActionCard.tsx";
import { Composer } from "./Composer.tsx";
import { formatDate, formatNumber, t, tn } from "@quicksort/i18n";
import { localise } from "./display.ts";
import { parseMentionTokens } from "./mentions.ts";
import { proposalSchema, type Proposal } from "./proposal.ts";

const EMPLOYEE_SUGGESTIONS = [t("How many leave days are left?"), t("Who is free next month?")];

type Out = Record<string, unknown> & { error?: unknown };
const count = (o: unknown) => (Array.isArray(o) ? o.length : 0);
const monthLabel = (m: unknown) =>
  typeof m === "string" && /^\d{4}-\d{2}$/.test(m)
    ? formatDate(`${m}-01T00:00:00Z`, { month: "short", year: "numeric", timeZone: "UTC" })
    : t("the month");
function balances(o: Out) {
  if (o.accrues_leave === false) return t("no CP or RTT");
  const list = Array.isArray(o.balances) ? (o.balances as { kind?: string; available?: number }[]) : [];
  return list.map((b) => `${String(b.kind).toUpperCase()} ${typeof b.available === "number" ? formatNumber(b.available) : b.available}`).join(" · ");
}

/** The page name pages register is English data; the default one is shown in the page's language. */
const pageLabel = (page: string) => (page === "Workspace" ? t("Workspace") : page);

/** Present tense while running, then a one-line summary of what came back. */
const GMAIL_READ = { running: t("Reading Gmail…"), done: () => t("Read Gmail") };
const employeeName = (o: Out) => (o.person as { full_name?: string } | undefined)?.full_name;
const READS: Record<string, { running: string; done: (o: Out) => string }> = {
  search_employees: { running: t("Searching employees…"), done: (o) => tn(count(o), "Found {count} person", "Found {count} people") },
  get_employee: { running: t("Reading the employee record…"), done: (o) => (employeeName(o) ? t("Read {name}'s record", { name: employeeName(o) }) : t("Read the employee's record")) },
  get_leave_balances: { running: t("Reading leave balances…"), done: (o) => [t("Read leave balances · {name}", { name: String(o.full_name ?? "") }), balances(o)].filter(Boolean).join(" · ") },
  get_cra_month: { running: t("Reading the CRA…"), done: (o) => t("Read the CRA · {month}", { month: monthLabel(o.month) }) },
  get_assignments: {
    running: t("Reading assignments…"),
    done: (o) => tn(count(o.assignments), "Read {count} assignment · {pct}% allocated today", "Read {count} assignments · {pct}% allocated today", { pct: Number(o.allocation_today_pct ?? 0) }),
  },
  search_projects: { running: t("Searching projects…"), done: (o) => tn(count(o), "Found {count} project", "Found {count} projects") },
  propose_leave: { running: t("Preparing the leave cards…"), done: () => "" },
  propose_assignment: { running: t("Preparing the staffing card…"), done: () => "" },
};

type Part = UIMessage["parts"][number];
type ToolPart = Extract<Part, { state: string; toolCallId: string }>;

/** Proposals carried by a finished propose_* call, or its error text. */
function proposalsOf(part: ToolPart): { proposals: Proposal[] } | { error: string } | null {
  if (!getToolName(part).startsWith("propose_") || part.state !== "output-available") return null;
  const output = part.output as unknown;
  if (output && typeof output === "object" && "error" in output) return { error: localise(String((output as Out).error)) };
  const list = (Array.isArray(output) ? output : [output]).map((p) => proposalSchema.safeParse(p));
  if (list.some((r) => !r.success)) return { error: t("The card came back in an unexpected shape. Ask again.") };
  return { proposals: list.map((r) => r.data as Proposal) };
}

function StepLine({ part }: { part: ToolPart }) {
  const name = getToolName(part);
  const read = READS[name] ?? (name.startsWith("gmail_") ? GMAIL_READ : { running: t("Working…"), done: () => t("Done") });
  if (part.state === "output-available") {
    const output = (part.output ?? {}) as Out;
    if (output && typeof output === "object" && "error" in output) {
      return <li data-step="error" className="flex items-start gap-1.5"><X className="mt-0.5 size-3.5 shrink-0 text-destructive" aria-hidden />{localise(String(output.error))}</li>;
    }
    const line = read.done(output);
    if (!line) return null;
    return <li data-step="done" className="flex items-start gap-1.5"><Check className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden />{line}</li>;
  }
  if (part.state === "output-error") {
    return <li data-step="error" className="flex items-start gap-1.5"><X className="mt-0.5 size-3.5 shrink-0 text-destructive" aria-hidden />{part.errorText}</li>;
  }
  return <li data-step="running" className="flex items-start gap-1.5"><Spinner className="mt-0.5 size-3.5 shrink-0" aria-hidden />{read.running}</li>;
}

/** User text with mention tokens rendered as chips. */
function UserText({ text }: { text: string }) {
  const pieces = text.split(/(@\[[^\]]*\]\((?:employee|project):[^)\s]+\))/);
  return (
    <>
      {pieces.map((piece, i) => {
        const [m] = parseMentionTokens(piece).mentions;
        return m ? <Badge key={i} variant="outline" className="mx-0.5 align-baseline">{m.label}</Badge> : <Fragment key={i}>{piece}</Fragment>;
      })}
    </>
  );
}

export function AssistantPanel() {
  const a = useAssistantInternal();
  const { isMobile } = useSidebar();
  if (!a?.open) return null;
  const body = <PanelBody />;
  if (isMobile) {
    return (
      <Sheet open onOpenChange={(next) => { if (!next) a.close(); }}>
        <SheetContent side="right" showCloseButton={false} className="w-full p-0 data-[side=right]:w-full data-[side=right]:border-l-0 data-[side=right]:sm:max-w-none">
          {body}
        </SheetContent>
      </Sheet>
    );
  }
  return body;
}

function PanelBody() {
  const a = useAssistantInternal()!;
  const { isMobile } = useSidebar();
  const textarea = useRef<HTMLTextAreaElement | null>(null);
  const thread = useRef<HTMLDivElement | null>(null);
  useEffect(() => { textarea.current?.focus(); }, []);
  useEffect(() => {
    thread.current?.scrollTo({ top: thread.current.scrollHeight });
  }, [a.messages]);

  // Number the cards and find the first one still waiting: it alone gets the lime.
  let firstOpen: string | null = null;
  let lastWithCards: string | null = null;
  for (const message of a.messages) {
    for (const part of message.parts) {
      if (!isToolUIPart(part)) continue;
      const found = proposalsOf(part);
      if (!found || !("proposals" in found) || !found.proposals.length) continue;
      lastWithCards = message.id;
      for (const p of found.proposals) {
        const key = cardKey(part.toolCallId, p);
        const status = a.card(key).status;
        if (!firstOpen && (status === "pending" || status === "running" || status === "failed")) firstOpen = key;
      }
    }
  }

  function renderMessage(message: UIMessage) {
    if (message.role === "user") {
      const text = message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
      if (!text) return null;
      return (
        <div key={message.id} className="ml-auto max-w-[86%] rounded-2xl rounded-br-sm bg-accent px-3.5 py-2.5 text-sm whitespace-pre-wrap">
          <UserText text={text} />
        </div>
      );
    }
    const out: ReactNode[] = [];
    let steps: ReactNode[] = [];
    let step = 0;
    const flush = (key: string) => {
      if (steps.length) out.push(<ul key={`steps-${key}`} className="flex flex-col gap-1 text-xs text-muted-foreground">{steps}</ul>);
      steps = [];
    };
    message.parts.forEach((part, i) => {
      if (part.type === "text") {
        flush(String(i));
        if (part.text.trim()) {
          out.push(
            <div key={i} className="assistant-markdown text-sm leading-relaxed [&_ol]:list-decimal [&_ol]:pl-5 [&_p+p]:mt-2 [&_ul]:list-disc [&_ul]:pl-5">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{part.text}</ReactMarkdown>
            </div>,
          );
        }
        return;
      }
      if (!isToolUIPart(part)) return;
      const found = proposalsOf(part);
      if (!found) {
        steps.push(<StepLine key={part.toolCallId} part={part} />);
        return;
      }
      flush(String(i));
      if ("error" in found) {
        out.push(<Alert key={part.toolCallId} variant="warning"><AlertDescription>{found.error}</AlertDescription></Alert>);
        return;
      }
      found.proposals.forEach((p) => {
        step += 1;
        const key = cardKey(part.toolCallId, p);
        out.push(
          <ActionCard
            key={key}
            proposal={p}
            step={step}
            first={key === firstOpen}
            state={a.card(key)}
            onApprove={() => a.approve(key, p)}
            onSkip={() => a.skip(key, p)}
            onEdit={(field, value) => a.edit(key, field, value)}
          />,
        );
      });
    });
    flush("end");
    if (message.id === lastWithCards) {
      out.push(<p key="note" className="text-xs text-muted-foreground">{t("Nothing changes until you approve.")}</p>);
    }
    return <div key={message.id} className="flex flex-col gap-3">{out}</div>;
  }

  const showEmployeeSuggestions = a.record?.type === "employee" || a.page === "People";
  return (
    <aside
      aria-label={t("Assistant")}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) {
          e.preventDefault();
          a.close();
        }
      }}
      className={
        isMobile
          ? "flex h-full w-full flex-col bg-card"
          : "sticky top-14 flex h-[calc(100svh-3.5rem)] w-[420px] shrink-0 flex-col border-l border-border bg-card"
      }
    >
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-4">
        <span className="flex size-[22px] items-center justify-center rounded-md bg-muted">
          <Sparkles className="size-3.5" aria-hidden />
        </span>
        <h2 className="text-[15px] font-medium">{t("Assistant")}</h2>
        <span className="flex-1" />
        <GmailControl gmail={a.gmail} onConnect={a.connectGmail} onDisconnect={a.disconnectGmail} />
        <Button variant="ghost" size="icon-sm" aria-label={t("New chat")} title={t("New chat")} onClick={a.newChat}>
          <Plus />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label={t("Close")} title={t("Close")} onClick={a.close}>
          <X />
        </Button>
      </header>
      <div ref={thread} role="log" aria-live="polite" className="flex flex-1 flex-col gap-4 overflow-y-auto p-5">
        {a.gmail.error && (
          <Alert variant="destructive">
            <AlertDescription>{a.gmail.error}</AlertDescription>
          </Alert>
        )}
        {a.messages.map(renderMessage)}
        {a.error && (
          <Alert variant="destructive">
            <AlertDescription>{a.error}</AlertDescription>
          </Alert>
        )}
      </div>
      <Composer
        textareaRef={textarea}
        employees={a.employees}
        projects={a.projects}
        suggestions={a.messages.length === 0 && showEmployeeSuggestions ? EMPLOYEE_SUGGESTIONS : []}
        context={a.record ? `${pageLabel(a.page)} · ${a.record.label}` : pageLabel(a.page)}
        onRemoveRecord={a.record ? a.removeRecord : undefined}
        busy={a.busy}
        pivot={!firstOpen}
        onSend={a.send}
        onStop={a.stop}
      />
    </aside>
  );
}

/** Connect Gmail (Google sign-in, read-only), or who is connected with a way to disconnect. */
function GmailControl({ gmail, onConnect, onDisconnect }: { gmail: GmailState; onConnect(): void; onDisconnect(): void }) {
  if (gmail.status === "loading" || gmail.status === "unconfigured") return null;
  if (gmail.status === "busy") return <Spinner className="size-4" aria-label="Gmail" />;
  if (gmail.status === "disconnected") {
    return (
      <Button variant="outline" size="xs" onClick={onConnect} title={t("Sign in with Google so the assistant can read your email (read-only)")}>
        <Mail /> {t("Connect Gmail")}
      </Button>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="xs" aria-label={t("Gmail connected as {email}", { email: gmail.email ?? "" })} />}>
        <Mail /> Gmail <span className="size-1.5 rounded-full bg-success" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="font-normal">
            <span className="block text-xs text-muted-foreground">{t("Connected · read-only")}</span>
            <span className="block truncate">{gmail.email}</span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onDisconnect}>{t("Disconnect Gmail")}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
