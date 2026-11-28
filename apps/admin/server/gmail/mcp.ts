// The assistant's read-only view of the signed-in user's own mailbox, through
// Google's hosted Gmail MCP server. No per-user OAuth: the Drive service
// account (already granted gmail.readonly domain-wide delegation for
// freelancer invoices) mints a token for the user's own Workspace address, so
// the assistant can only ever read the mailbox of whoever is signed in, and
// Google refuses any send, modify or trash call under that scope.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createMCPClient } from "@ai-sdk/mcp";
import type { ToolSet } from "ai";
import { loadDriveSettings } from "../documents/storage/google-drive.ts";
import { gmailToken } from "../freelancer-invoices/gmail.ts";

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

type Deps = {
  createMCPClient: typeof createMCPClient;
  gmailToken: typeof gmailToken;
  loadDriveSettings: typeof loadDriveSettings;
  createClient: typeof createClient;
};
const defaults: Deps = { createMCPClient, gmailToken, loadDriveSettings, createClient };

/**
 * google_drive_settings is admin-only under RLS; HR users read it through the
 * service role when the server has one. The ciphertext is only decrypted here.
 */
function settingsClient(userClient: SupabaseClient, deps: Deps): SupabaseClient {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return userClient;
  return deps.createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

export type GmailSession = { email: string; tools: ToolSet; close: () => Promise<void> };

/** Opens the Gmail MCP connection for the signed-in user (`userId` from sync_clerk_profile). */
export async function openGmailTools(client: SupabaseClient, userId: string, deps: Deps = defaults): Promise<GmailSession> {
  const profile = await client.from("profiles").select("email").eq("id", userId).single();
  const email = String(profile.data?.email || "").trim().toLowerCase();
  if (profile.error || !email) throw new Error("Your account has no email address to read Gmail from.");
  const drive = await deps.loadDriveSettings(settingsClient(client, deps));
  if (!drive) throw new Error("Gmail needs the Google service account (Administration → Google Drive).");
  const token = await deps.gmailToken(drive, email);
  const mcp = await deps.createMCPClient({
    clientName: "quicksort-admin-assistant",
    transport: { type: "http", url: GMAIL_MCP_URL, headers: { Authorization: `Bearer ${token}` } },
  });
  try {
    return { email, tools: readOnlyGmailTools(await mcp.tools()), close: () => mcp.close() };
  } catch (failure) {
    await mcp.close().catch(() => {});
    throw failure;
  }
}
