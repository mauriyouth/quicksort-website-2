import { useEffect, useState, type FormEvent } from "react";
import type { DocumentTypeRecord } from "@quicksort/hr-db";
import {
  Badge,
  Button,
  Checkbox,
  Input,
  NativeSelect,
  NativeSelectOption,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@quicksort-sas/ui";
import { loadDocumentTypes } from "../documents/client";
import { ConnectionBadge, Hint, SettingsCard, SettingsRow } from "../settings-ui";
import { PageAlerts } from "../ui";
import { t, tNode } from "@quicksort/i18n";
import { postSignatures, SIGNER_LABELS, type SignatureSettings as Settings, type SignatureTemplate, type SignerKind } from "./client";

const errorText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

/**
 * Settings → Signatures (admins): the Youtrust connection (environment,
 * write-only API key and webhook secret, Quicksort's signatory, the webhook
 * URL to paste into Youtrust) and the Google Doc templates that contracts are
 * filled from. Templates are read through the Google Drive service account,
 * so each Doc must be shared with it. When Settings → Google Drive contracts
 * names a templates folder, its Docs are offered in a list instead of a link.
 */
export function SignatureSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [templates, setTemplates] = useState<SignatureTemplate[]>([]);
  const [types, setTypes] = useState<DocumentTypeRecord[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    postSignatures<Settings>({ action: "get-settings" }).then(setSettings, (e) => setError(errorText(e, t("Could not load the signature settings."))));
    postSignatures<{ templates: SignatureTemplate[] }>({ action: "list-templates" }).then(
      (r) => setTemplates(r.templates),
      (e) => setError(errorText(e, t("Could not load the templates."))),
    );
    loadDocumentTypes().then((all) => setTypes(all.filter((tpl) => tpl.owner_kinds.includes("person"))), () => setTypes([]));
  }, []);

  return (
    <div className="flex flex-col gap-6">
      <PageAlerts error={error} />
      <YoutrustCard settings={settings} onSaved={(next) => setSettings((current) => ({ ...current, ...next }))} />
      <TemplatesCard
        templates={templates}
        types={types}
        serviceAccountEmail={settings?.serviceAccountEmail || ""}
        onSaved={(saved) =>
          setTemplates((current) =>
            [...current.filter((tpl) => tpl.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name)),
          )
        }
      />
    </div>
  );
}

function YoutrustCard({ settings, onSaved }: { settings: Settings | null; onSaved: (next: Settings) => void }) {
  const [staging, setStaging] = useState(true);
  const [signatoryName, setSignatoryName] = useState("");
  const [signatoryEmail, setSignatoryEmail] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!settings) return;
    setStaging(settings.staging);
    setSignatoryName(settings.signatoryName);
    setSignatoryEmail(settings.signatoryEmail);
  }, [settings]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const next = await postSignatures<Settings>({
        action: "save-settings",
        staging,
        signatoryName: signatoryName.trim(),
        signatoryEmail: signatoryEmail.trim(),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        ...(webhookSecret.trim() ? { webhookSecret: webhookSecret.trim() } : {}),
      });
      setApiKey("");
      setWebhookSecret("");
      onSaved(next);
      setMessage(t("Youtrust settings saved."));
    } catch (e) {
      setError(errorText(e, t("Could not save the Youtrust settings.")));
    } finally {
      setBusy(false);
    }
  }

  const ready = !!settings?.hasApiKey && !!settings.hasWebhookSecret && !!settings.signatoryEmail;
  const savedHint = (saved: boolean | undefined) => (saved ? t("Saved") : t("Not set"));
  return (
    <form onSubmit={save} className="flex flex-col gap-4">
      <PageAlerts error={error} message={message} />
      <SettingsCard
        title="Youtrust"
        description={t("Contracts are sent for e-signature through Youtrust. The API key and webhook secret are stored encrypted and never shown again.")}
        action={
          <ConnectionBadge tone={!settings ? "neutral" : ready ? "ok" : "neutral"}>
            {!settings ? t("Checking…") : ready ? t("Configured") : t("Not configured")}
          </ConnectionBadge>
        }
        footer={
          <>
            <Hint role="status">
              {settings ? (settings.staging ? t("Requests go to the Youtrust sandbox.") : t("Requests go to Youtrust production.")) : t("Loading…")}
            </Hint>
            <Button type="submit" variant="pivot" disabled={busy || !settings}>
              {busy ? t("Saving…") : t("Save")}
            </Button>
          </>
        }
      >
        <SettingsRow label={t("Environment")} hint={t("Use the sandbox until the contracts are ready.")}>
          <NativeSelect aria-label={t("Environment")} value={staging ? "sandbox" : "production"} onChange={(e) => setStaging(e.target.value === "sandbox")}>
            <NativeSelectOption value="sandbox">{t("Sandbox")}</NativeSelectOption>
            <NativeSelectOption value="production">{t("Production")}</NativeSelectOption>
          </NativeSelect>
        </SettingsRow>
        <SettingsRow label={t("API key")} hint={savedHint(settings?.hasApiKey)}>
          <Input
            type="password"
            aria-label={t("API key")}
            autoComplete="off"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={settings?.hasApiKey ? t("Saved. Paste a new key to replace it") : t("Paste the Youtrust API key")}
          />
        </SettingsRow>
        <SettingsRow label={t("Webhook secret")} hint={savedHint(settings?.hasWebhookSecret)}>
          <Input
            type="password"
            aria-label={t("Webhook secret")}
            autoComplete="off"
            value={webhookSecret}
            onChange={(e) => setWebhookSecret(e.target.value)}
            placeholder={settings?.hasWebhookSecret ? t("Saved. Paste a new secret to replace it") : t("Paste the webhook secret from Youtrust")}
          />
        </SettingsRow>
        <SettingsRow label={t("Quicksort signatory")} hint={t("Signs after the person, on every template that needs Quicksort.")}>
          <Input aria-label={t("Signatory name")} value={signatoryName} onChange={(e) => setSignatoryName(e.target.value)} placeholder={t("Full name")} />
          <Input type="email" aria-label={t("Signatory email")} value={signatoryEmail} onChange={(e) => setSignatoryEmail(e.target.value)} placeholder="name@quicksort.fr" />
        </SettingsRow>
        <SettingsRow label={t("Webhook URL")} hint={t("Paste it in Youtrust, with the secret above.")}>
          <div className="flex gap-2">
            <Input aria-label={t("Webhook URL")} readOnly className="font-mono text-xs md:text-xs" value={settings?.webhookUrl || ""} onFocus={(e) => e.currentTarget.select()} />
            <Button
              type="button"
              variant="outline"
              disabled={!settings?.webhookUrl}
              onClick={() => void navigator.clipboard?.writeText(settings?.webhookUrl || "")}
            >
              {t("Copy")}
            </Button>
          </div>
        </SettingsRow>
      </SettingsCard>
    </form>
  );
}

type Draft = { id?: string; name: string; googleDocUrl: string; signers: SignerKind; typeCode: string; active: boolean };
type TemplateDocs = { folder: { id: string; name: string } | null; docs: { id: string; name: string }[] };
/** The Doc ID inside a Google Docs link (the server parses it the same way), or the value itself. */
const docIdOf = (value: string) => /\/document\/(?:u\/\d+\/)?d\/([\w-]{10,})/.exec(value)?.[1] || value;
const blank: Draft = { name: "", googleDocUrl: "", signers: "person_and_quicksort", typeCode: "", active: true };

function TemplatesCard({
  templates,
  types,
  serviceAccountEmail,
  onSaved,
}: {
  templates: SignatureTemplate[];
  types: DocumentTypeRecord[];
  serviceAccountEmail: string;
  onSaved: (template: SignatureTemplate) => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [fields, setFields] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [folderDocs, setFolderDocs] = useState<TemplateDocs | null>(null);
  const [folderError, setFolderError] = useState("");
  const typeLabel = (code: string) => types.find((tpl) => tpl.code === code)?.label || code;
  const docsOpen = !!draft;

  // Listed each time the form opens, so Docs just added to the folder show up.
  useEffect(() => {
    if (!docsOpen) return;
    let cancelled = false;
    setFolderError("");
    postSignatures<TemplateDocs>({ action: "list-template-docs" }).then(
      (result) => !cancelled && setFolderDocs(result),
      (e) => {
        if (cancelled) return;
        setFolderDocs(null);
        setFolderError(errorText(e, t("Could not list the templates folder.")));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [docsOpen]);
  const set = (patch: Partial<Draft>) => setDraft((current) => (current ? { ...current, ...patch } : current));

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    setBusy(true);
    setError("");
    setFields(null);
    try {
      const result = await postSignatures<{ template: SignatureTemplate; fields: string[] }>({
        action: "save-template",
        ...(draft.id ? { id: draft.id } : {}),
        name: draft.name.trim(),
        googleDocUrl: draft.googleDocUrl.trim(),
        signers: draft.signers,
        typeCode: draft.typeCode,
        active: draft.active,
      });
      onSaved(result.template);
      setDraft({ ...draft, id: result.template.id });
      setFields(result.fields);
    } catch (e) {
      setError(errorText(e, t("Could not save the template.")));
    } finally {
      setBusy(false);
    }
  }

  function edit(next: Draft | null) {
    setDraft(next);
    setFields(null);
    setError("");
  }

  return (
    <SettingsCard
      title={t("Templates")}
      description={
        <Hint className="text-sm">
          {tNode("Google Docs with {field} placeholders. Values known from the person's record are filled in; the others are asked when sending.", { field: <strong>{"{{field}}"}</strong> })}
        </Hint>
      }
      action={
        !draft && (
          <Button variant="outline" size="sm" onClick={() => edit(blank)}>
            {t("Add template")}
          </Button>
        )
      }
    >
      <SettingsRow
        label={t("Service account")}
        hint={folderDocs?.folder ? t("Share the \"{folder}\" folder with this address", { folder: folderDocs.folder.name }) : t("Share each template Doc, or the templates folder, with this address")}
      >
        {serviceAccountEmail ? <span className="font-mono text-xs break-all">{serviceAccountEmail}</span> : <Hint>{t("Connect Google Drive in Settings → Google Drive contracts first.")}</Hint>}
      </SettingsRow>
      <div className="py-5 first:pt-0 last:pb-0">
        {templates.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("Name")}</TableHead>
                <TableHead>{t("Signers")}</TableHead>
                <TableHead>{t("Document type")}</TableHead>
                <TableHead>{t("Status")}</TableHead>
                <TableHead className="text-right">
                  <span className="sr-only">{t("Actions")}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {templates.map((tpl) => (
                <TableRow key={tpl.id}>
                  <TableCell className="font-medium">{tpl.name}</TableCell>
                  <TableCell>{SIGNER_LABELS[tpl.signers]}</TableCell>
                  <TableCell>{typeLabel(tpl.type_code)}</TableCell>
                  <TableCell>
                    <Badge variant={tpl.active ? "success" : "secondary"}>{tpl.active ? t("Active||template") : t("Inactive||template")}</Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="xs"
                      aria-label={t("Edit {name}", { name: tpl.name })}
                      onClick={() =>
                        edit({
                          id: tpl.id,
                          name: tpl.name,
                          googleDocUrl: `https://docs.google.com/document/d/${tpl.google_doc_id}/edit`,
                          signers: tpl.signers,
                          typeCode: tpl.type_code,
                          active: tpl.active,
                        })
                      }
                    >
                      {t("Edit")}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <Hint>{t("No templates yet.")}</Hint>
        )}
      </div>
      {draft && (
        <form onSubmit={save} className="flex flex-col gap-4 py-5 first:pt-0 last:pb-0" aria-label={draft.id ? t("Edit template") : t("New template")}>
          <div className="text-sm font-medium">{draft.id ? (draft.name ? t("Edit {name}", { name: draft.name }) : t("Edit template")) : t("New template")}</div>
          <PageAlerts error={error} />
          <div className="flex flex-col divide-y divide-border">
            <SettingsRow label={t("Name")}>
              <Input aria-label={t("Template name")} required value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder="Contrat CDI" />
            </SettingsRow>
            {folderDocs?.folder ? (
              <SettingsRow label="Google Doc" hint={t("From the \"{folder}\" folder", { folder: folderDocs.folder.name })}>
                <TemplateDocSelect
                  docs={folderDocs.docs}
                  value={draft.googleDocUrl ? docIdOf(draft.googleDocUrl) : ""}
                  onChange={(doc) => set({ googleDocUrl: doc?.id || "", ...(doc && !draft.name.trim() ? { name: doc.name } : {}) })}
                />
              </SettingsRow>
            ) : (
              <SettingsRow label={t("Google Doc link")} hint={folderError || undefined}>
                <Input
                  aria-label={t("Google Doc link")}
                  required
                  value={draft.googleDocUrl}
                  onChange={(e) => set({ googleDocUrl: e.target.value })}
                  placeholder="https://docs.google.com/document/d/…"
                />
              </SettingsRow>
            )}
            <SettingsRow label={t("Signers")}>
              <NativeSelect aria-label={t("Signers")} value={draft.signers} onChange={(e) => set({ signers: e.target.value as SignerKind })}>
                {(Object.keys(SIGNER_LABELS) as SignerKind[]).map((kind) => (
                  <NativeSelectOption key={kind} value={kind}>
                    {SIGNER_LABELS[kind]}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </SettingsRow>
            <SettingsRow label={t("Document type")} hint={t("The signed copy is filed under this type.")}>
              <NativeSelect aria-label={t("Document type")} required value={draft.typeCode} onChange={(e) => set({ typeCode: e.target.value })}>
                <NativeSelectOption value="">{t("Choose a type")}</NativeSelectOption>
                {types.map((tpl) => (
                  <NativeSelectOption key={tpl.code} value={tpl.code}>
                    {tpl.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </SettingsRow>
            <SettingsRow label={t("Active||template")} hint={t("Inactive templates can't be sent.")}>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={draft.active} onCheckedChange={(checked) => set({ active: checked === true })} aria-label={t("Active||template")} />
                {t("Offer this template when sending")}
              </label>
            </SettingsRow>
          </div>
          {fields && (
            <Hint role="status">
              {fields.length ? (
                <>
                  {tNode("Saved. Fields found: {fields}", { fields: <strong>{fields.join(", ")}</strong> })}
                </>
              ) : (
                t("Saved. No {{field}} placeholders were found in this Doc.")
              )}
            </Hint>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => edit(null)}>
              {t("Close")}
            </Button>
            <Button type="submit" variant="pivot" disabled={busy || !draft.name.trim() || !draft.googleDocUrl.trim() || !draft.typeCode}>
              {busy ? t("Saving…") : t("Save template")}
            </Button>
          </div>
        </form>
      )}
    </SettingsCard>
  );
}

/** The folder's Docs; a saved template whose Doc sits elsewhere stays selectable. */
function TemplateDocSelect({
  docs,
  value,
  onChange,
}: {
  docs: TemplateDocs["docs"];
  value: string;
  onChange: (doc: TemplateDocs["docs"][number] | null) => void;
}) {
  const outside = value && !docs.some((d) => d.id === value);
  return (
    <>
      <NativeSelect
        aria-label="Google Doc"
        required
        value={value}
        onChange={(e) => onChange(docs.find((d) => d.id === e.target.value) || (e.target.value ? { id: e.target.value, name: "" } : null))}
      >
        <NativeSelectOption value="">{docs.length ? t("Choose a Doc") : t("No Google Docs in this folder yet")}</NativeSelectOption>
        {outside && <NativeSelectOption value={value}>{t("Current Doc (outside the folder)")}</NativeSelectOption>}
        {docs.map((d) => (
          <NativeSelectOption key={d.id} value={d.id}>
            {d.name}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      {value && (
        <a className="text-xs text-muted-foreground underline" href={`https://docs.google.com/document/d/${value}/edit`} target="_blank" rel="noreferrer">
          {t("Open in Google Docs")}
        </a>
      )}
    </>
  );
}
