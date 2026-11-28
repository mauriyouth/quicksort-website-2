import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { browserOrigin } from "../documents/storage/origin.ts";
import {
  CALLBACK_PATH,
  GmailAccessError,
  authorizationUrl,
  exchangeCode,
  oauthClient,
  openRefreshToken,
  revokeToken,
  sealRefreshToken,
  signState,
  verifyState,
} from "./oauth.ts";

/**
 * "Connect Gmail" for the admin assistant — each admin/HR user grants
 * read-only access to their own mailbox with Google sign-in.
 *
 * GET    /api/gmail-connect — { configured, connected, email }
 * POST   /api/gmail-connect { action: "start", returnTo } — { url } of Google's
 *        consent screen. Google sends the browser back to /gmail-callback with
 *        ?code&state; the app then calls:
 * POST   /api/gmail-connect { action: "finish", code, state } — exchanges the
 *        code and saves the encrypted refresh token for the caller only (the
 *        state is signed and bound to the user who started).
 * DELETE /api/gmail-connect — revokes the grant at Google and forgets it.
 *
 * Every call carries the Clerk token, forwarded to Supabase so the row is
 * written and read under the caller's own RLS identity.
 */
type Request = { method?: string; headers: Record<string, string | string[] | undefined>; body: unknown };
type Response = { setHeader(name: string, value: string): void; status(code: number): Response; json(body: unknown): Response | void };

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), returnTo: z.string().max(500).optional() }),
  z.object({ action: z.literal("finish"), code: z.string().min(1).max(2000), state: z.string().min(1).max(2000) }),
]);

class HttpError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

async function staff(req: Request, make: typeof createClient): Promise<{ client: SupabaseClient; userId: string }> {
  const authorization = req.headers.authorization;
  if (typeof authorization !== "string" || !authorization.startsWith("Bearer ")) throw new HttpError("Sign in to connect Gmail.", 401);
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new HttpError("The portal connection is not configured.", 503);
  const client = make(url, key, { accessToken: async () => authorization.slice(7) });
  const identity = await client.rpc("sync_clerk_profile");
  if (identity.error || !identity.data) throw new HttpError("Your session expired. Sign in again.", 401);
  const role = await client.from("user_roles").select("role").eq("user_id", identity.data).single();
  if (role.error || !["admin", "hr"].includes(role.data?.role || "")) throw new HttpError("Admin or HR access is required.", 403);
  return { client, userId: String(identity.data) };
}

function redirectUri(req: Request) {
  const origin = browserOrigin(req);
  if (!origin) throw new HttpError("Could not tell which site you are on.", 400);
  return `${origin}${CALLBACK_PATH}`;
}

export function createGmailConnectHandler(deps = { createClient, fetch: globalThis.fetch as typeof fetch }) {
  return async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const google = oauthClient();
      const { client, userId } = await staff(req, deps.createClient);
      const row = () => client.from("gmail_connections").select("email,encrypted_refresh_token").eq("user_id", userId).maybeSingle();

      if (req.method === "GET") {
        const { data, error } = await row();
        if (error) throw new HttpError("Could not read the Gmail connection.", 500);
        return res.status(200).json({ configured: Boolean(google), connected: Boolean(data), email: data?.email ?? null });
      }

      if (req.method === "DELETE") {
        const { data } = await row();
        if (data && google) {
          // Best effort: forget the grant here even if Google is unreachable.
          await revokeToken(openRefreshToken(userId, data.encrypted_refresh_token), deps.fetch).catch(() => {});
        }
        const removed = await client.from("gmail_connections").delete().eq("user_id", userId);
        if (removed.error) throw new HttpError("Could not disconnect Gmail.", 500);
        return res.status(200).json({ connected: false });
      }

      if (req.method !== "POST") { res.setHeader("Allow", "GET, POST, DELETE"); throw new HttpError("Use GET, POST or DELETE.", 405); }
      const input = bodySchema.safeParse(req.body);
      if (!input.success) throw new HttpError("The Gmail request is invalid.", 400);
      if (!google) throw new HttpError("Google sign-in is not configured: set GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET on the server.", 503);

      if (input.data.action === "start") {
        const profile = await client.from("profiles").select("email").eq("id", userId).maybeSingle();
        const url = authorizationUrl(google, redirectUri(req), signState(userId, input.data.returnTo ?? "/"), profile.data?.email || undefined);
        return res.status(200).json({ url });
      }

      const state = verifyState(input.data.state, userId);
      if (!state) throw new HttpError("This Gmail sign-in expired or was started by someone else. Connect again.", 400);
      const granted = await exchangeCode(google, input.data.code, redirectUri(req), deps.fetch);
      const saved = await client.from("gmail_connections").upsert({
        user_id: userId,
        email: granted.email,
        encrypted_refresh_token: sealRefreshToken(userId, granted.refreshToken),
        scope: granted.scope,
        connected_at: new Date().toISOString(),
      });
      if (saved.error) throw new HttpError("Could not save the Gmail connection.", 500);
      return res.status(200).json({ connected: true, email: granted.email, returnTo: state.returnTo });
    } catch (failure) {
      if (failure instanceof HttpError) return res.status(failure.status).json({ error: failure.message });
      if (failure instanceof GmailAccessError) return res.status(400).json({ error: failure.message });
      console.error(`[gmail-connect] ${failure instanceof Error ? failure.name : "unknown failure"}`);
      return res.status(500).json({ error: "Gmail could not be connected. Try again." });
    }
  };
}
