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

/**
 * Opens the Gmail MCP connection for the signed-in user (`userId` from
 * sync_clerk_profile), or null when they have not connected Gmail. A revoked
 * grant removes the stale row and throws a GmailAccessError the user can act on.
 */
export async function openGmailTools(client: SupabaseClient, userId: string, deps: Deps = defaults): Promise<GmailSession | null> {
  const row = await client.from("gmail_connections").select("email,encrypted_refresh_token").eq("user_id", userId).maybeSingle();
  if (row.error) throw new GmailAccessError("Could not read the Gmail connection.");
  if (!row.data) return null;
  const google = deps.oauthClient();
  if (!google) throw new GmailAccessError("Google sign-in is not configured on the server.");
  let token: string;
  try {
    token = await deps.refreshAccessToken(google, openRefreshToken(userId, row.data.encrypted_refresh_token));
  } catch (failure) {
    if (failure instanceof GmailAccessError && failure.revoked) await client.from("gmail_connections").delete().eq("user_id", userId);
    throw failure;
  }
  const mcp = await deps.createMCPClient({
    clientName: "quicksort-admin-assistant",
    transport: { type: "http", url: GMAIL_MCP_URL, headers: { Authorization: `Bearer ${token}` } },
  });
  try {
    return { email: row.data.email, tools: readOnlyGmailTools(await mcp.tools()), close: () => mcp.close() };
  } catch (failure) {
    await mcp.close().catch(() => {});
    throw failure;
  }
}
