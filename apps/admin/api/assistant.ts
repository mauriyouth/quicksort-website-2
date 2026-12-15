import type { ServerResponse } from "node:http";
import { createClient } from "@supabase/supabase-js";
import { convertToModelMessages, stepCountIs, streamText, type UIMessage } from "ai";
import { z } from "zod";
import { classifyAiFailure } from "../server/ai-failure.ts";
import { loadClassifierSettings } from "../server/bank/settings.ts";
import { kimiChatModel } from "../server/assistant/model.ts";
import { parisDate } from "../server/assistant/dates.ts";
import { buildInstructions } from "../server/assistant/instructions.ts";
import { createTools } from "../server/assistant/tools.ts";
import { describeGmailFailure, openGmailTools, type GmailSession } from "../server/gmail/mcp.ts";
import { GmailAccessError } from "../server/gmail/oauth.ts";

export const config = { maxDuration: 120 };
type Request = { method?: string; headers: Record<string, string | string[] | undefined>; body: unknown };
type Response = ServerResponse & { status(code: number): Response; json(body: unknown): void };

const requestSchema = z.object({
  messages: z.array(z.object({
    id: z.string(),
    role: z.enum(["user", "assistant"]),
    parts: z.array(z.looseObject({ type: z.string() })),
  })).min(1).max(200),
  context: z.object({
    page: z.string().max(200),
    record: z.object({ type: z.enum(["employee", "project"]), id: z.string().max(100), label: z.string().max(200) }).optional(),
    /** The user has connected Gmail in the panel. */
    gmail: z.boolean().optional(),
    /** The app's language: the reply follows it. Anything else falls back to English. */
    lang: z.enum(["en", "fr"]).catch("en"),
  }),
});
const actionResultSchema = z.object({ id: z.string(), outcome: z.string(), detail: z.string().default("") });
const FALLBACK = "The assistant could not answer. Try again.";
const failureCopy = { timeout: "The assistant took too long. Try a shorter question.", unreadableFile: FALLBACK };

/** Card outcomes the browser reports back (Task 6) reach the model as plain text. */
function convertDataPart(part: { type: string; data: unknown }) {
  if (part.type !== "data-action-result") return undefined;
  const result = actionResultSchema.safeParse(part.data);
  if (!result.success) return undefined;
  return { type: "text" as const, text: `Card ${result.data.id}: ${result.data.outcome} — ${result.data.detail}` };
}

/**
 * Aborts when the browser goes away (Stop, closed tab) so the model call stops too.
 * Listens on the response: req "close" fires once the body is read on Node 16+, and
 * the dev adapter passes a plain object as req. A response that finished normally
 * also closes, which is not a disconnect. Guarded for responses without `on`.
 */
function disconnected(res: Response): AbortSignal {
  const controller = new AbortController();
  if (typeof res.on === "function") res.on("close", () => { if (!res.writableFinished) controller.abort(); });
  return controller.signal;
}

export function createAssistant(deps = { createClient, streamText, loadModelSettings: loadClassifierSettings, openGmailTools }) {
  return async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "Use POST." }); }
    const authorization = req.headers.authorization;
    if (typeof authorization !== "string" || !authorization.startsWith("Bearer ")) return res.status(401).json({ error: "Sign in to use the assistant." });
    const input = requestSchema.safeParse(req.body);
    if (!input.success) return res.status(400).json({ error: "The assistant request is invalid." });
    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) return res.status(503).json({ error: "The portal connection is not configured." });
    let model: string | null = null;
    let gmail: GmailSession | null = null;
    // The stream is awaited below, so closing in finally runs once the answer is done.
    const closeGmail = () => { gmail?.close().catch(() => {}); gmail = null; };
    try {
      const client = deps.createClient(url, key, { accessToken: async () => authorization.slice(7) });
      const identity = await client.rpc("sync_clerk_profile");
      if (identity.error || !identity.data) return res.status(401).json({ error: "Your session expired. Sign in again." });
      const role = await client.from("user_roles").select("role").eq("user_id", identity.data).single();
      if (role.error || !["admin", "hr"].includes(role.data?.role || "")) return res.status(403).json({ error: "Admin or HR access is required." });
      const settings = await deps.loadModelSettings(client);
      if (!settings.apiKey) return res.status(503).json({ error: "Add a Kimi API key in Administration → Kimi (Moonshot)." });
      model = settings.model;
      let gmailNote: string | null = null;
      if (input.data.context.gmail) {
        try {
          gmail = await deps.openGmailTools(client, identity.data);
          if (!gmail) gmailNote = "The user has not connected Gmail. Ask them to click Connect Gmail in the assistant.";
        } catch (failure) {
          // Gmail is optional: answer without it and tell the model why.
          // Addresses and tokens are stripped from the line.
          console.error(`[assistant] gmail unavailable: ${describeGmailFailure(failure)}`);
          gmailNote = failure instanceof GmailAccessError ? failure.message : "Gmail could not be reached for this request.";
        }
      }
      const result = deps.streamText({
        model: kimiChatModel(settings),
        system: buildInstructions(input.data.context, parisDate(), gmail ? { email: gmail.email } : gmailNote ? { unavailable: gmailNote } : null),
        messages: await convertToModelMessages(input.data.messages as UIMessage[], { convertDataPart }),
        tools: { ...createTools(client), ...gmail?.tools },
        stopWhen: stepCountIs(gmail ? 12 : 8),
        maxRetries: 1,
        abortSignal: AbortSignal.any([AbortSignal.timeout(110000), disconnected(res)]),
      });
      // Awaited so the dev server (and Vercel) only end the response once the stream is done.
      await result.pipeUIMessageStreamToResponse(res, {
        onError: failure => {
          const { log, client: message } = classifyAiFailure(failure, { model, fallback: FALLBACK, messages: failureCopy });
          console.error(`[assistant] ${log}`);
          return message;
        },
      });
    } catch (failure) {
      // Log only a sanitized signature — never prompts, records, tokens or provider bodies.
      const { log, client: message } = classifyAiFailure(failure, { model, fallback: FALLBACK, messages: failureCopy });
      console.error(`[assistant] ${log}`);
      if (!res.headersSent) return res.status(502).json({ error: message });
      // Mid-stream: the status is already sent; close the stream so the function does not hang.
      res.end();
    } finally {
      closeGmail();
    }
  };
}
export default createAssistant();
