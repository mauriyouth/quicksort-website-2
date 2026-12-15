/**
 * The in-app assistant's state: the chat (AI SDK useChat against
 * /api/assistant), the open/closed panel and its ⌘J shortcut, the page the
 * user is on (registered by pages through useAssistantPage), and the state of
 * every action card. Card outcomes are queued and travel to the model as
 * `data-action-result` parts on the next user message.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { getSessionToken } from "@quicksort/hr-db";
import { lang, t } from "@quicksort/i18n";
import { rememberGmailReturn, takeGmailCallback } from "./gmail-callback.ts";
import type { SpotlightEmployee, SpotlightProject } from "../SpotlightSearch.tsx";
import type { Mention } from "./mentions.ts";
import type { Proposal } from "./proposal.ts";
import { executeProposal } from "./execute.ts";

export type CardStatus = "pending" | "running" | "done" | "failed" | "skipped";
export type CardState = { status: CardStatus; detail: string; edits: Record<string, string> };
type PageInfo = { page: string; record?: Mention; reload?: () => void };
/** `id` is the proposal id the model knows; `card` is unique per card (tool call + proposal), as proposal ids repeat across turns. */
type ActionResult = { type: "data-action-result"; data: { id: string; card: string; outcome: "done" | "failed" | "skipped"; detail: string } };

type AssistantValue = {
  enabled: boolean;
  open: boolean;
  setOpen(v: boolean): void;
  ask(text: string): void;
  highlight: string | null;
};
type InternalValue = AssistantValue & {
  close(): void;
  toggle(): void;
  triggerRef: RefObject<HTMLButtonElement | null>;
  employees: SpotlightEmployee[];
  projects: SpotlightProject[];
  messages: UIMessage[];
  busy: boolean;
  error: string | null;
  send(text: string): void;
  stop(): void;
  newChat(): void;
  page: string;
  record: Mention | undefined;
  removeRecord(): void;
  /** The user's own Gmail, connected with Google sign-in (read-only). */
  gmail: GmailState;
  connectGmail(): void;
  disconnectGmail(): void;
  /** Cards are addressed by `cardKey(toolCallId, proposal)`. */
  card(key: string): CardState;
  approve(key: string, p: Proposal): void;
  skip(key: string, p: Proposal): void;
  edit(key: string, field: string, value: string): void;
};

const AssistantContext = createContext<InternalValue | null>(null);
const DEFAULT_PAGE = "Workspace";
const PENDING: CardState = { status: "pending", detail: "", edits: {} };
const FAILED = t("Something went wrong. Try again.");
export type GmailState = { status: "loading" | "unconfigured" | "disconnected" | "connected" | "busy"; email: string | null; error: string | null };
const GMAIL_API = "/api/gmail-connect";

/** Calls /api/gmail-connect with the Clerk token; non-2xx replies are `{ error }`. */
async function gmailApi(method: "GET" | "POST" | "DELETE", body?: unknown) {
  const response = await fetch(GMAIL_API, {
    method,
    headers: { Authorization: `Bearer ${(await getSessionToken()) ?? ""}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await response.json().catch(() => ({}))) as { error?: string; configured?: boolean; connected?: boolean; email?: string | null; url?: string };
  if (!response.ok) throw new Error(data.error || t("Gmail could not be reached. Try again."));
  return data;
}

/** Proposal ids repeat across turns (`leave:<employee>:<month>`), so a card is keyed by its tool call too. */
export const cardKey = (toolCallId: string, p: Proposal) => `${toolCallId}:${p.id}`;

/** Non-2xx replies are JSON `{ error }`; the transport surfaces the raw body as the message. */
function errorText(error: Error | undefined): string | null {
  if (!error) return null;
  try {
    const body = JSON.parse(error.message) as { error?: unknown };
    if (typeof body.error === "string") return body.error;
  } catch { /* not JSON: a stream error already carries the copy */ }
  return error.message || t("The assistant could not answer. Try again.");
}

export function AssistantProvider({
  enabled,
  employees,
  projects,
  children,
}: {
  enabled: boolean;
  employees: SpotlightEmployee[];
  projects: SpotlightProject[];
  children: ReactNode;
}) {
  const [open, setOpenState] = useState(false);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [pageInfo, setPageInfo] = useState<PageInfo | null>(null);
  const [dismissedRecord, setDismissedRecord] = useState<string | null>(null);
  const [cards, setCards] = useState<Record<string, CardState>>({});
  const [gmail, setGmail] = useState<GmailState>({ status: "loading", email: null, error: null });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const reloadRef = useRef<(() => void) | undefined>(undefined);
  const results = useRef(new Map<string, ActionResult>());
  // Outcomes riding on the request in flight: put back in the queue if it fails.
  const inFlight = useRef<ActionResult[]>([]);
  // Messages asked for while a reply is still coming; sent one by one once it is done.
  const waiting = useRef<string[]>([]);
  const setMessagesRef = useRef<(update: (messages: UIMessage[]) => UIMessage[]) => void>(() => {});

  const record = pageInfo?.record && pageInfo.record.id !== dismissedRecord ? pageInfo.record : undefined;
  const context = { page: pageInfo?.page || DEFAULT_PAGE, ...(record ? { record: { type: record.type, id: record.id, label: record.label } } : {}), ...(gmail.status === "connected" ? { gmail: true } : {}) };
  const contextRef = useRef(context);
  contextRef.current = context;

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/assistant",
        headers: async () => ({ Authorization: `Bearer ${(await getSessionToken()) ?? ""}` }),
        // lang: the reply follows the app's language.
        body: () => ({ context: { ...contextRef.current, lang } }),
      }),
    [],
  );
  const chat = useChat({
    transport,
    onFinish: ({ isError }) => {
      if (!isError) inFlight.current = [];
    },
    onError: () => {
      const failed = inFlight.current;
      inFlight.current = [];
      if (!failed.length) return;
      for (const r of failed) if (!results.current.has(r.data.card)) results.current.set(r.data.card, r);
      // The failed message keeps its text; the outcomes move to the next message instead of being sent twice.
      const keys = new Set(failed.map((r) => r.data.card));
      setMessagesRef.current((messages) =>
        messages.map((m) =>
          m.role !== "user" ? m : { ...m, parts: m.parts.filter((p) => !(p.type === "data-action-result" && keys.has((p.data as ActionResult["data"]).card))) },
        ),
      );
    },
  });
  setMessagesRef.current = chat.setMessages;
  const busy = chat.status === "submitted" || chat.status === "streaming";
  const busyRef = useRef(busy);
  busyRef.current = busy;

  const setOpen = useCallback((v: boolean) => setOpenState(v), []);
  const close = useCallback(() => {
    setOpenState(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);
  const openRef = useRef(open);
  openRef.current = open;
  const toggle = useCallback(() => (openRef.current ? close() : setOpenState(true)), [close]);

  useEffect(() => {
    if (!enabled) return;
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "j") {
        e.preventDefault();
        toggle();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [enabled, toggle]);

  const { sendMessage } = chat;
  const dispatch = useCallback(
    (body: string) => {
      const queued = [...results.current.values()];
      results.current.clear();
      inFlight.current = queued;
      busyRef.current = true;
      void sendMessage({ parts: [{ type: "text", text: body }, ...queued] });
    },
    [sendMessage],
  );
  /** Sends now, or once the current reply is done (never mid-stream). */
  const send = useCallback(
    (text: string) => {
      const body = text.trim();
      if (!body) return;
      if (busyRef.current) waiting.current.push(body);
      else dispatch(body);
    },
    [dispatch],
  );
  useEffect(() => {
    if (!busy && waiting.current.length) dispatch(waiting.current.shift()!);
  }, [busy, dispatch]);
  const ask = useCallback(
    (text: string) => {
      if (!enabled) return;
      setOpenState(true);
      send(text);
    },
    [enabled, send],
  );

  const update = (key: string, next: Partial<CardState>) =>
    setCards((all) => ({ ...all, [key]: { ...(all[key] ?? PENDING), ...next } }));
  const queue = (key: string, p: Proposal, outcome: ActionResult["data"]["outcome"], detail: string) =>
    results.current.set(key, { type: "data-action-result", data: { id: p.id, card: key, outcome, detail } });

  const cardsRef = useRef(cards);
  cardsRef.current = cards;
  const approve = useCallback(async (key: string, p: Proposal) => {
    const current = cardsRef.current[key] ?? PENDING;
    if (current.status === "running" || current.status === "done") return;
    update(key, { status: "running", detail: "" });
    // executeProposal reports failures as an outcome; this catch is the backstop so a card never stays "Approving…".
    const outcome = await executeProposal(p, current.edits).catch(() => ({ status: "failed" as const, detail: FAILED }));
    update(key, { status: outcome.status, detail: outcome.detail });
    queue(key, p, outcome.status, outcome.detail);
    if (outcome.status === "done") {
      reloadRef.current?.();
      setHighlight(p.refresh.employeeId);
    }
  }, []);
  const skip = useCallback((key: string, p: Proposal) => {
    update(key, { status: "skipped", detail: "" });
    queue(key, p, "skipped", "");
  }, []);
  const edit = useCallback((key: string, field: string, value: string) => {
    setCards((all) => {
      const card = all[key] ?? PENDING;
      return { ...all, [key]: { ...card, edits: { ...card.edits, [field]: value } } };
    });
  }, []);

  const { setMessages, stop } = chat;
  const newChat = useCallback(() => {
    void stop();
    setMessages([]);
    setCards({});
    results.current.clear();
    inFlight.current = [];
    waiting.current = [];
    setHighlight(null);
    setDismissedRecord(null);
  }, [setMessages, stop]);

  // Gmail: load the status, or finish a Google sign-in the browser just came back from.
  // Started once (a ref, so StrictMode's second effect run reuses it instead of racing the finish).
  const gmailLoad = useRef<Promise<{ state: GmailState; openPanel: boolean }> | null>(null);
  useEffect(() => {
    if (!enabled) return;
    gmailLoad.current ??= (async () => {
      const pending = takeGmailCallback();
      try {
        if (pending?.error) throw new Error(pending.error === "access_denied" ? t("Gmail was not connected: access was declined on Google's screen.") : t("Google sign-in failed. Try again."));
        if (pending) {
          const done = await gmailApi("POST", { action: "finish", code: pending.code, state: pending.state });
          return { state: { status: "connected" as const, email: done.email ?? null, error: null }, openPanel: true };
        }
        const s = await gmailApi("GET");
        const status = !s.configured ? ("unconfigured" as const) : s.connected ? ("connected" as const) : ("disconnected" as const);
        return { state: { status, email: s.email ?? null, error: null }, openPanel: false };
      } catch (failure) {
        return { state: { status: "disconnected" as const, email: null, error: failure instanceof Error ? failure.message : t("Gmail could not be reached.") }, openPanel: Boolean(pending) };
      }
    })();
    let live = true;
    void gmailLoad.current.then(({ state, openPanel }) => {
      if (!live) return;
      setGmail(state);
      if (openPanel) setOpenState(true);
    });
    return () => { live = false; };
  }, [enabled]);

  const connectGmail = useCallback(() => {
    setGmail((g) => ({ ...g, status: "busy", error: null }));
    gmailApi("POST", { action: "start", returnTo: window.location.pathname + window.location.search })
      .then(({ url }) => {
        if (!url) throw new Error(t("Google sign-in could not start."));
        rememberGmailReturn(window.location.pathname + window.location.search);
        window.location.assign(url);
      })
      .catch((failure: unknown) => setGmail({ status: "disconnected", email: null, error: failure instanceof Error ? failure.message : t("Google sign-in could not start.") }));
  }, []);

  const disconnectGmail = useCallback(() => {
    setGmail((g) => ({ ...g, status: "busy", error: null }));
    gmailApi("DELETE")
      .then(() => setGmail({ status: "disconnected", email: null, error: null }))
      .catch((failure: unknown) => setGmail((g) => ({ ...g, status: "connected", error: failure instanceof Error ? failure.message : t("Gmail could not be disconnected.") })));
  }, []);

  // Pages read this one (useAssistant): memoised so streaming tokens do not re-render them.
  const publicValue = useMemo<AssistantValue>(
    () => ({ enabled, open: enabled && open, setOpen, ask, highlight }),
    [enabled, open, setOpen, ask, highlight],
  );
  const value: InternalValue = {
    ...publicValue,
    close,
    toggle,
    triggerRef,
    employees,
    projects,
    messages: chat.messages,
    busy,
    error: errorText(chat.error),
    send,
    stop: () => void stop(),
    newChat,
    page: context.page,
    record,
    removeRecord: () => record && setDismissedRecord(record.id),
    gmail,
    connectGmail,
    disconnectGmail,
    card: (key) => cards[key] ?? PENDING,
    approve: (key, p) => void approve(key, p),
    skip,
    edit,
  };
  // Pages register through this setter; kept stable so their effects do not loop.
  const register = useCallback((info: PageInfo | null) => {
    reloadRef.current = info?.reload;
    setPageInfo((prev) =>
      prev?.page === info?.page && prev?.record?.id === info?.record?.id && prev?.record?.label === info?.record?.label ? prev : info,
    );
  }, []);
  return (
    <RegisterContext.Provider value={register}>
      <PublicContext.Provider value={publicValue}>
        <AssistantContext.Provider value={value}>{children}</AssistantContext.Provider>
      </PublicContext.Provider>
    </RegisterContext.Provider>
  );
}

const RegisterContext = createContext<((info: PageInfo | null) => void) | null>(null);
const PublicContext = createContext<AssistantValue | null>(null);

const DISABLED: AssistantValue = { enabled: false, open: false, setOpen: () => {}, ask: () => {}, highlight: null };

export function useAssistant(): AssistantValue {
  return useContext(PublicContext) ?? DISABLED;
}

/** For the shell and the panel: the full assistant state, or null outside the provider. */
export function useAssistantInternal(): InternalValue | null {
  return useContext(AssistantContext);
}

/** Pages call this so the assistant knows where the user is and can reload the page after an action. */
export function useAssistantPage(page: { page: string; record?: Mention; reload?: () => void }): void {
  const register = useContext(RegisterContext);
  const reload = useRef(page.reload);
  reload.current = page.reload;
  const { type, id, label } = page.record ?? {};
  useEffect(() => {
    if (!register) return;
    register({
      page: page.page,
      record: type && id && label ? { type, id, label } : undefined,
      reload: () => reload.current?.(),
    });
    return () => register(null);
  }, [register, page.page, type, id, label]);
}
