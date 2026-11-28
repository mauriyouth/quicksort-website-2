// Google sign-in for the assistant's Gmail access: the OAuth 2.0
// authorization-code flow with a confidential web client. Each user consents
// for their own account with gmail.readonly only (plus openid email to learn
// which mailbox it is). The refresh token is kept encrypted per user; access
// tokens are minted per assistant request and never stored.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { decryptSecret, encryptSecret, settingsReady } from "../ai-settings.ts";

export const GMAIL_READONLY = "https://www.googleapis.com/auth/gmail.readonly";
const SCOPES = ["openid", "email", GMAIL_READONLY];
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const STATE_TTL_MS = 10 * 60 * 1000;
export const CALLBACK_PATH = "/gmail-callback";

export class GmailAccessError extends Error {
  revoked: boolean;
  constructor(message: string, revoked = false) { super(message); this.name = "GmailAccessError"; this.revoked = revoked; }
}

export function oauthClient() {
  const id = process.env.GOOGLE_OAUTH_CLIENT_ID || "";
  const secret = process.env.GOOGLE_OAUTH_CLIENT_SECRET || "";
  return id && secret && settingsReady() ? { id, secret } : null;
}

// ---- state: binds the Google round trip to the user who started it --------------------

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");
function stateKey() {
  return createHmac("sha256", Buffer.from(process.env.AI_SETTINGS_ENCRYPTION_KEY || "", "hex")).update("quicksort/gmail-oauth-state/v1").digest();
}
const mac = (payload: string) => createHmac("sha256", stateKey()).update(payload).digest();

/** A path inside the app to come back to; anything else becomes "/". */
export const safeReturnPath = (value: unknown) =>
  typeof value === "string" && value.startsWith("/") && !value.startsWith("//") && !value.includes("\\") && value.length <= 500 ? value : "/";

export function signState(userId: string, returnTo: string, now = Date.now()): string {
  const payload = b64url(JSON.stringify({ u: userId, r: safeReturnPath(returnTo), n: randomBytes(12).toString("base64url"), e: now + STATE_TTL_MS }));
  return `${payload}.${b64url(mac(payload))}`;
}

/** The return path, when the state is ours, unexpired and was started by `userId`; otherwise null. */
export function verifyState(state: string, userId: string, now = Date.now()): { returnTo: string } | null {
  const [payload, signature, extra] = String(state).split(".");
  if (!payload || !signature || extra !== undefined) return null;
  const expected = mac(payload);
  const given = Buffer.from(signature, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (data.u !== userId || typeof data.e !== "number" || data.e < now) return null;
    return { returnTo: safeReturnPath(data.r) };
  } catch {
    return null;
  }
}

// ---- Google endpoints ------------------------------------------------------------------

export function authorizationUrl(client: { id: string }, redirectUri: string, state: string, loginHint?: string): string {
  const params = new URLSearchParams({
    client_id: client.id,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    // Always show consent so Google returns a refresh token, even on a reconnect.
    prompt: "consent",
    include_granted_scopes: "false",
    state,
  });
  if (loginHint) params.set("login_hint", loginHint);
  return `${AUTH_URL}?${params}`;
}

async function tokenRequest(form: Record<string, string>, fetchImpl: typeof fetch) {
  const response = await fetchImpl(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form),
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: response.ok, body };
}

/** Exchanges the code; refuses a consent that left gmail.readonly unticked. */
export async function exchangeCode(client: { id: string; secret: string }, code: string, redirectUri: string, fetchImpl: typeof fetch = fetch) {
  const { ok, body } = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: client.id, client_secret: client.secret }, fetchImpl);
  if (!ok) throw new GmailAccessError("Google did not accept the sign-in. Try connecting again.");
  const refreshToken = typeof body.refresh_token === "string" ? body.refresh_token : "";
  const scope = typeof body.scope === "string" ? body.scope : "";
  if (!scope.split(" ").includes(GMAIL_READONLY)) {
    if (typeof body.access_token === "string") await revokeToken(body.access_token, fetchImpl).catch(() => {});
    throw new GmailAccessError("Tick “Read your email” on Google's screen to let the assistant read Gmail.");
  }
  if (!refreshToken) throw new GmailAccessError("Google did not return a lasting token. Try connecting again.");
  // The id_token comes straight from Google's token endpoint over TLS, so its claims can be read as is.
  const idToken = typeof body.id_token === "string" ? body.id_token : "";
  let email = "";
  try { email = String(JSON.parse(Buffer.from(idToken.split(".")[1] || "", "base64url").toString("utf8")).email || ""); } catch { /* checked below */ }
  if (!email) throw new GmailAccessError("Google did not say which account was connected. Try again.");
  return { refreshToken, scope, email: email.toLowerCase() };
}

/** A fresh access token. A revoked or expired grant is reported as `revoked`. */
export async function refreshAccessToken(client: { id: string; secret: string }, refreshToken: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const { ok, body } = await tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: client.id, client_secret: client.secret }, fetchImpl);
  if (!ok || typeof body.access_token !== "string") {
    const revoked = body.error === "invalid_grant";
    throw new GmailAccessError(revoked ? "Gmail access was revoked or expired. Connect Gmail again." : "Google did not refresh the Gmail access.", revoked);
  }
  return body.access_token;
}

export async function revokeToken(token: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  await fetchImpl(REVOKE_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token }) });
}

// ---- storage envelope -------------------------------------------------------------------

const aad = (userId: string) => `quicksort/gmail/v1:${userId}`;
export const sealRefreshToken = (userId: string, token: string) => encryptSecret(token, aad(userId));
export const openRefreshToken = (userId: string, sealed: string) => decryptSecret(sealed, aad(userId));
