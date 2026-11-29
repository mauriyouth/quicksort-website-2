// The assistant's read-only view of the signed-in user's own mailbox, through
// Google's hosted Gmail MCP server. Access comes from the user's own Google
// consent ("Connect Gmail", gmail.readonly): their refresh token, stored
// encrypted in gmail_connections and readable only by them under RLS, is
// turned into a short-lived access token for each assistant request. Google
// refuses any send, modify or trash call under that scope.
import type { SupabaseClient } from "@supabase/supabase-js";
import { createMCPClient } from "@ai-sdk/mcp";
import type { ToolSet } from "ai";
import { GmailAccessError, oauthClient, openRefreshToken, refreshAccessToken } from "./oauth.ts";

export const GMAIL_MCP_URL = "https://gmailmcp.googleapis.com/mcp/v1";

/** Only lookups reach the model; anything else would fail under gmail.readonly anyway. */
const READ_ONLY = /^(search|list|get|read)/i;

export function readOnlyGmailTools(tools: ToolSet): ToolSet {
  return Object.fromEntries(
    Object.entries(tools)
      .filter(([name]) => READ_ONLY.test(name))
      .map(([name, tool]) => [`gmail_${name}`, tool]),
  );
}

type Deps = { createMCPClient: typeof createMCPClient; refreshAccessToken: typeof refreshAccessToken; oauthClient: typeof oauthClient };
const defaults: Deps = { createMCPClient, refreshAccessToken, oauthClient };

export type GmailSession = { email: string; tools: ToolSet; close: () => Promise<void> };

/** Tags a failure with the step it happened in, for the server log. */
async function at<T>(step: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (failure) {
    if (failure && typeof failure === "object") Object.assign(failure, { gmailStep: step });
    throw failure;
  }
}

/** Logs why Google refused an MCP request (method, status, WWW-Authenticate), never tokens or mail. */
const diagnosticFetch: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  if (!response.ok) {
    let method = "?";
    try { method = JSON.parse(String(init?.body ?? "{}")).method ?? "?"; } catch { /* not JSON */ }
    const challenge = (response.headers.get("www-authenticate") ?? "").replace(/[A-Za-z0-9_-]{40,}/g, "<redacted>").slice(0, 400);
    console.error(`[gmail-mcp] ${init?.method ?? "GET"} ${method} -> HTTP ${response.status}${challenge ? ` www-authenticate: ${challenge}` : ""}`);
  }
  return response;
};

/** A log line for a Gmail failure: step, error name, status and message, with addresses and tokens removed. */
export function describeGmailFailure(failure: unknown): string {
  const f = (failure ?? {}) as { name?: string; message?: string; gmailStep?: string; status?: unknown; statusCode?: unknown; cause?: { message?: string } };
  const text = [f.message, f.cause?.message].filter(Boolean).join(" | ")
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "<email>")
    .replace(/(ya29|1\/\/|GOCSPX)[\w./-]+/g, "<token>")
    .replace(/[A-Za-z0-9_-]{40,}/g, "<redacted>")
    .slice(0, 400);
  const status = f.status ?? f.statusCode;
  return `step=${f.gmailStep ?? "unknown"} ${f.name ?? "Error"}${status ? ` ${status}` : ""}: ${text}`;
}

/**
 * Opens the Gmail MCP connection for the signed-in user (`userId` from
 * sync_clerk_profile), or null when they have not connected Gmail. A revoked
 * grant removes the stale row and throws a GmailAccessError the user can act on.
 */
export async function openGmailTools(client: SupabaseClient, userId: string, deps: Deps = defaults): Promise<GmailSession | null> {
  const row = await at("read-connection", async () => client.from("gmail_connections").select("email,encrypted_refresh_token").eq("user_id", userId).maybeSingle());
  if (row.error) throw new GmailAccessError("Could not read the Gmail connection.");
  if (!row.data) return null;
  const google = deps.oauthClient();
  if (!google) throw new GmailAccessError("Google sign-in is not configured on the server.");
  let token: string;
  try {
    const refresh = await at("decrypt", async () => openRefreshToken(userId, row.data!.encrypted_refresh_token));
    token = await at("refresh-token", () => deps.refreshAccessToken(google, refresh));
  } catch (failure) {
    if (failure instanceof GmailAccessError && failure.revoked) await client.from("gmail_connections").delete().eq("user_id", userId);
    throw failure;
  }
  const mcp = await at("mcp-connect", () => deps.createMCPClient({
    clientName: "quicksort-admin-assistant",
    transport: { type: "http", url: GMAIL_MCP_URL, headers: { Authorization: `Bearer ${token}` }, fetch: diagnosticFetch },
  }));
  try {
    const tools = await at("mcp-tools", () => mcp.tools());
    return { email: row.data.email, tools: readOnlyGmailTools(tools), close: () => mcp.close() };
  } catch (failure) {
    await mcp.close().catch(() => {});
    throw failure;
  }
}
