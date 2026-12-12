import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptSecret, encryptSecret } from "../ai-settings.ts";
import { createPennylaneProvider } from "./pennylane.ts";
import { createQontoProvider } from "./qonto.ts";
import type { InvoicingProvider, ProviderId } from "./provider.ts";

export const INVOICING_AAD = "quicksort/invoicing/v1";
export const DEFAULT_DUE_DAYS = 30;

export type InvoicingSettings = {
  issueWith: ProviderId;
  qonto: { login: string; iban: string; staging: boolean; configured: boolean };
  pennylane: { configured: boolean };
  dueDays: number;
  startMonth: string | null;
  lastSyncedAt: string | null;
};
export type Credentials = { secret: string | null; stagingToken: string | null; pennylaneToken: string | null };

export function isConfigured(s: Pick<InvoicingSettings, "qonto" | "pennylane">, id: ProviderId): boolean {
  return s[id].configured;
}

export function encryptCredentials(credentials: Credentials) {
  return encryptSecret(JSON.stringify(credentials), INVOICING_AAD);
}

function decryptCredentials(value: string | null | undefined): Credentials {
  if (!value) return { secret: null, stagingToken: null, pennylaneToken: null };
  const parsed = JSON.parse(decryptSecret(value, INVOICING_AAD));
  return { secret: parsed?.secret || null, stagingToken: parsed?.stagingToken || null, pennylaneToken: parsed?.pennylaneToken || null };
}

export async function loadInvoicingSettings(client: SupabaseClient): Promise<InvoicingSettings & Credentials> {
  const { data, error } = await client.from("invoicing_settings").select("*").eq("id", "default").maybeSingle();
  if (error) throw new Error("Could not read invoicing settings.");
  const options = (data?.options ?? {}) as Record<string, unknown>;
  const credentials = decryptCredentials(data?.encrypted_credentials);
  const issueWith: ProviderId = options.issue_with === "qonto" || options.issue_with === "pennylane"
    ? options.issue_with
    : credentials.pennylaneToken ? "pennylane" : "qonto";
  return {
    issueWith,
    qonto: {
      login: typeof options.login === "string" ? options.login : "",
      iban: typeof options.iban === "string" ? options.iban : "",
      staging: options.staging === true,
      configured: Boolean(credentials.secret),
    },
    pennylane: { configured: Boolean(credentials.pennylaneToken) },
    dueDays: typeof options.due_days === "number" ? options.due_days : DEFAULT_DUE_DAYS,
    startMonth: typeof data?.start_month === "string" ? data.start_month.slice(0, 7) : null,
    lastSyncedAt: data?.last_synced_at ?? null,
    ...credentials,
  };
}

/** One provider per connected service; a missing credential means no entry. */
export function providersFromSettings(
  s: InvoicingSettings & Credentials,
  fetchImpl?: typeof fetch,
): Partial<Record<ProviderId, InvoicingProvider>> {
  const providers: Partial<Record<ProviderId, InvoicingProvider>> = {};
  if (s.secret) {
    if (s.qonto.staging && !s.stagingToken) throw new Error("Add the Qonto staging token to use the sandbox.");
    providers.qonto = createQontoProvider({
      login: s.qonto.login, secretKey: s.secret, iban: s.qonto.iban,
      ...(s.qonto.staging && s.stagingToken ? { stagingToken: s.stagingToken } : {}),
    }, fetchImpl);
  }
  if (s.pennylaneToken) providers.pennylane = createPennylaneProvider({ token: s.pennylaneToken }, fetchImpl);
  return providers;
}
