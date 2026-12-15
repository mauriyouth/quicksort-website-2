import { useEffect, useState } from "react";
import { useSession } from "@clerk/react";
import { RefreshCw } from "lucide-react";
import { Button, Input, InputGroup, InputGroupAddon, InputGroupText, NativeSelect, NativeSelectOption } from "@quicksort-sas/ui";
import { t, tn } from "@quicksort/i18n";
import { PageAlerts } from "./ui";
import { ConnectionBadge, Hint, SettingsCard, SettingsRow } from "./settings-ui";

type Status = { configured: boolean; source: string; model: string; updatedAt: string | null; canSave: boolean };

/**
 * Settings → AI configuration (SettingsCard on @quicksort-sas/ui): ruled
 * header with the connection badge and refresh, an API-key row that flips
 * between the masked saved key and the replacement input, a model row, and
 * a footer whose lime button stays disabled until something is dirty. All state still talks to /api/ai-settings; the saved key is
 * never displayed again.
 */
export function AiSettings({ isOwner }: { isOwner: boolean }) {
  const { session } = useSession();
  const [status, setStatus] = useState<Status | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [model, setModel] = useState("gpt-4.1-mini");
  const [models, setModels] = useState<string[] | null>(null);
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelsError, setModelsError] = useState("");
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  async function request(path: string, method = "GET", body?: unknown) {
    const token = await session?.getToken({ template: "supabase" });
    if (!token) throw new Error(t("Sign in again to configure AI."));
    const response = await fetch(path, { method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    if (!response.headers.get("content-type")?.includes("application/json")) throw new Error(t("AI settings are unavailable. Deploy the updated admin app first."));
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || t("Could not update settings."));
    return result;
  }
  async function refresh() { const next = await request("/api/ai-settings") as Status; setStatus(next); setModel(next.model); }
  useEffect(() => { if (isOwner) void refresh().catch(e => setError(e.message)); }, [isOwner, session?.id]);
  async function loadModels() {
    setLoadingModels(true); setModelsError(""); setMessage("");
    try {
      const result = await request("/api/ai-models", "POST", { apiKey: apiKey.trim() }) as { models: string[] };
      setModels(result.models);
      if (result.models.length && !result.models.includes(model)) setModel(result.models[0]);
      setMessage(tn(result.models.length, "Loaded {count} model from OpenAI. Pick one below.", "Loaded {count} models from OpenAI. Pick one below."));
    } catch (e) { setModelsError(e instanceof Error ? e.message : t("Could not load models.")); }
    finally { setLoadingModels(false); }
  }
  // With a key typed, it must look valid; otherwise a model-only save needs
  // a key already configured (saved here or on the server).
  const keyLooksValid = apiKey.trim().length >= 20;
  const configured = !!status?.configured;
  const modelDirty = !!status && model !== status.model;
  const dirty = keyLooksValid || modelDirty;
  const canSubmit = Boolean(status?.canSave) && !busy && (keyLooksValid || (modelDirty && configured));
  const showSavedKey = configured && !replacing;
  const showKeyInput = !configured || replacing;
  async function save(remove = false) {
    setBusy(true); setError(""); setMessage("");
    try {
      await request("/api/ai-settings", remove ? "DELETE" : "PUT", remove ? undefined : { apiKey: keyLooksValid ? apiKey.trim() : undefined, model });
      setApiKey(""); setReplacing(false); setConfirmRemove(false);
      await refresh();
      setMessage(remove ? t("Saved key removed. A server-configured key, if present, will be used.") : apiKey.trim() ? t("API key and model saved securely. The CV analyzer will use them on its next run.") : t("Model saved. The CV analyzer will use it with your existing API key on its next run."));
    } catch (e) { setError(e instanceof Error ? e.message : t("Could not save settings.")); }
    finally { setBusy(false); }
  }
  async function testConnection() {
    setBusy(true); setTesting(true); setError(""); setMessage("");
    try {
      const result = await request("/api/ai-settings", "POST", { ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}), model }) as { model: string };
      setMessage(t("Connection successful: {model} is accessible. Testing does not save changes.", { model: result.model }));
    } catch (e) { setError(e instanceof Error ? e.message : t("Could not test the connection.")); }
    finally { setBusy(false); setTesting(false); }
  }
  const statusLabel = !status ? t("Checking…") : configured ? t("Key configured") : t("Not configured");
  const saveLabel = busy
    ? t("Saving…")
    : !dirty
      ? t("Saved ✓")
      : !configured
        ? t("Save API key")
        : keyLooksValid
          ? t("Replace API key")
          : t("Save model");
  return (
    <div className="flex flex-col gap-4">
      <PageAlerts error={error} message={message} />
      <SettingsCard
        title={t("AI configuration")}
        description={t("Connect OpenAI to run candidate evaluations in the CV analyzer.")}
        action={
          <>
            <ConnectionBadge tone={configured ? "ok" : "neutral"}>{statusLabel}</ConnectionBadge>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => void refresh().catch(e => setError(e instanceof Error ? e.message : t("Could not refresh status.")))}
              disabled={!isOwner}
              title={t("Refresh status")}
              aria-label={t("Refresh status")}
            >
              <RefreshCw />
            </Button>
          </>
        }
        footer={
          isOwner && (
            <>
              <Hint className="max-w-md">{t("Saving makes no AI request. Test connection sends a small paid request with the entered key, or your saved key if left blank, and checks access.")}</Hint>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" disabled={busy || !status || (!configured && !keyLooksValid) || !model.trim()} onClick={() => void testConnection()}>
                  {testing ? t("Testing…") : t("Test connection")}
                </Button>
                <Button variant="pivot" disabled={!canSubmit} onClick={() => void save()}>
                  {saveLabel}
                </Button>
              </div>
            </>
          )
        }
      >
        {!isOwner ? (
          <Hint>{t("Ask a portal owner to configure the shared AI key.")}</Hint>
        ) : (
          <>
            <SettingsRow
              label={t("OpenAI API key")}
              hint={
                <>
                  {t("Stored encrypted. The saved key is never displayed again.")}
                  {status && !status.canSave && (
                    <span className="mt-1 block">{t("Secure storage needs a one-time server setup: configure AI_SETTINGS_ENCRYPTION_KEY before saving a key here.")}</span>
                  )}
                </>
              }
            >
              {showSavedKey && (
                <InputGroup>
                  <InputGroupAddon align="inline-start"><InputGroupText className="font-mono">sk-••••••••••••••••</InputGroupText></InputGroupAddon>
                  <InputGroupAddon align="inline-end" className="ml-auto gap-1">
                    <Button
                      size="xs"
                      variant={confirmRemove ? "destructive" : "ghost"}
                      className={confirmRemove ? undefined : "text-destructive"}
                      disabled={busy}
                      onClick={() => (confirmRemove ? void save(true) : setConfirmRemove(true))}
                      onBlur={() => setConfirmRemove(false)}
                    >
                      {confirmRemove ? t("Confirm remove") : t("Remove||delete")}
                    </Button>
                    <Button size="xs" variant="outline" disabled={busy} onClick={() => { setReplacing(true); setConfirmRemove(false); }}>
                      {t("Replace")}
                    </Button>
                  </InputGroupAddon>
                </InputGroup>
              )}
              {showKeyInput && (
                <div className="flex gap-2">
                  <Input
                    type="password"
                    className="flex-1"
                    autoComplete="new-password"
                    spellCheck={false}
                    maxLength={1000}
                    value={apiKey}
                    onChange={e => setApiKey(e.target.value)}
                    placeholder={configured ? t("Paste a replacement key") : "sk-…"}
                    disabled={busy || loadingModels || !status?.canSave}
                    aria-label={t("OpenAI API key")}
                  />
                  {configured && (
                    <Button variant="outline" disabled={busy} onClick={() => { setReplacing(false); setApiKey(""); }}>
                      {t("Cancel")}
                    </Button>
                  )}
                </div>
              )}
              <a className="self-start text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground" href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer">
                {t("Create an OpenAI API key ↗")}
              </a>
            </SettingsRow>

            <SettingsRow label={t("Model")} hint={t("Must support PDFs and structured output.")}>
              <div className="flex gap-2">
                {models ? (
                  <NativeSelect
                    className="flex-1"
                    value={model}
                    onChange={e => setModel(e.target.value)}
                    disabled={busy || !status?.canSave}
                    aria-label={t("Model")}
                  >
                    {(model && !models.includes(model) ? [model, ...models] : models).map(id => <NativeSelectOption key={id} value={id}>{id}</NativeSelectOption>)}
                  </NativeSelect>
                ) : (
                  <Input
                    className="flex-1 font-mono"
                    required
                    maxLength={120}
                    pattern="[a-zA-Z0-9._\-]+"
                    value={model}
                    onChange={e => setModel(e.target.value)}
                    disabled={busy || !status?.canSave}
                    aria-label={t("Model")}
                  />
                )}
                <Button
                  variant="outline"
                  disabled={busy || loadingModels || !keyLooksValid || !status?.canSave}
                  onClick={() => void loadModels()}
                >
                  {loadingModels ? t("Loading…") : models ? t("Reload list") : t("Load models")}
                </Button>
              </div>
              <Hint>
                {models
                  ? tn(models.length, "{count} model available to your key.", "{count} models available to your key.")
                  : t("Load the list to pick from the models your key can access.")}
              </Hint>
              <PageAlerts error={modelsError} />
            </SettingsRow>
          </>
        )}
      </SettingsCard>
    </div>
  );
}
