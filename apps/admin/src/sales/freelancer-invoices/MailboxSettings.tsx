import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Alert, AlertDescription, Button, Input } from "@quicksort-sas/ui";
import { formatDateTime, t, tn, tNode } from "@quicksort/i18n";
import { PageAlerts } from "../../ui";
import { ConnectionBadge, Hint, SettingsCard, SettingsRow } from "../../settings-ui";
import { errorText } from "./api";
import type { FreelancerInvoicesApi, MailboxSettingsResponse, SyncResult } from "./api";

const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function when(iso: string | null): string {
  if (!iso) return t("never");
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : formatDateTime(d, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function syncSummary(r: SyncResult): string {
  const poll = "messages" in r.poll
    ? t("{invoices} from {emails}", {
      invoices: tn(r.poll.invoices, "{count} new invoice", "{count} new invoices"),
      emails: tn(r.poll.messages, "{count} email", "{count} emails"),
    })
      + (r.poll.duplicates ? `, ${tn(r.poll.duplicates, "{count} duplicate", "{count} duplicates")}` : "")
      + (r.poll.notInvoices ? `, ${tn(r.poll.notInvoices, "{count} other attachment skipped", "{count} other attachments skipped")}` : "")
      + (r.poll.failed ? `, ${tn(r.poll.failed, "{count} failed", "{count} failed")}` : "")
      + (r.poll.partial ? ` ${t("(more left for the next run)")}` : "")
    : t("Mailbox not read: {reason}", { reason: r.poll.skipped });
  const bank = !r.bank ? ""
    : "error" in r.bank ? `${t("Qonto transactions not imported: {reason}", { reason: r.bank.error })} `
    : r.bank.status === "locked" ? `${t("A Qonto import is already running.")} `
    : `${tn(r.bank.fetched, "{count} new Qonto transaction.", "{count} new Qonto transactions.")} `;
  return bank + t("{poll}. {matched} paid from Qonto, {suggested} to confirm, {reviewed} approved.", {
    poll,
    matched: r.matched,
    suggested: tn(r.suggested, "{count} payment", "{count} payments"),
    reviewed: r.reviewed,
  });
}

/**
 * Freelancer invoices → Settings: the mailbox read for invoices (through the
 * Drive service account, by domain-wide delegation), the first date read,
 * the last run and a manual run.
 */
export function MailboxSettings({ api, onSynced }: { api: FreelancerInvoicesApi; onSynced: () => void }) {
  const [settings, setSettings] = useState<MailboxSettingsResponse | null>(null);
  const [address, setAddress] = useState("");
  const [backfillFrom, setBackfillFrom] = useState("");
  const [busy, setBusy] = useState<"save" | "sync" | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    try {
      const s = await api.get<MailboxSettingsResponse>({ resource: "settings" });
      setSettings(s);
      setAddress(s.mailbox);
      setBackfillFrom(s.backfillFrom ?? "");
    } catch (e) { setError(errorText(e, t("Could not load the mailbox settings."))); }
  }, [api]);
  useEffect(() => { void load(); }, [load]);

  async function save() {
    if (busy) return;
    setBusy("save"); setError(""); setMessage("");
    try {
      await api.post("save_mailbox", { address: address.trim(), backfillFrom });
      setMessage(t("Mailbox settings saved."));
      await load();
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(null); }
  }

  async function sync() {
    if (busy) return;
    setBusy("sync"); setError(""); setMessage("");
    try {
      setMessage(syncSummary(await api.post<SyncResult>("sync")));
      onSynced();
      await load();
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(null); }
  }

  const dirty = !!settings && (address.trim().toLowerCase() !== settings.mailbox || backfillFrom !== (settings.backfillFrom ?? ""));
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address.trim()) && DAY.test(backfillFrom);
  const locked = busy !== null;

  return (
    <div className="flex flex-col gap-4">
      <PageAlerts error={error} message={message} />
      <SettingsCard
        title={t("Invoice mailbox")}
        description={t("Freelancers email their invoices here. Only PDFs from a known freelancer address are read.")}
        action={settings && (
          settings.lastError ? <ConnectionBadge tone="danger">{t("Last run failed")}</ConnectionBadge>
            : settings.lastPolledAt ? <ConnectionBadge tone="ok">{t("Read {when}", { when: when(settings.lastPolledAt) })}</ConnectionBadge>
            : <ConnectionBadge tone="neutral">{t("Never read")}</ConnectionBadge>
        )}
        footer={(
          <>
            <Button variant="outline" disabled={locked} onClick={() => void sync()}>
              <RefreshCw data-icon="inline-start" className={busy === "sync" ? "animate-spin" : undefined} /> {busy === "sync" ? t("Syncing…") : t("Sync now")}
            </Button>
            <Button disabled={locked || !dirty || !valid} onClick={() => void save()}>{busy === "save" ? t("Saving…") : t("Save")}</Button>
          </>
        )}
      >
        {!settings ? (
          !error && <p role="status" className="m-0 text-sm text-muted-foreground">{t("Loading…")}</p>
        ) : (
          <>
            <SettingsRow label={t("Mailbox address")} hint={t("The Google Workspace inbox invoices arrive in.")}>
              <Input aria-label={t("Mailbox address")} type="email" value={address} disabled={locked} onChange={(e) => setAddress(e.target.value)} />
            </SettingsRow>
            <SettingsRow label={t("Read from")} hint={t("Emails received before this date are ignored.")}>
              <Input aria-label={t("Read from")} type="date" className="max-w-48" value={backfillFrom} disabled={locked} onChange={(e) => setBackfillFrom(e.target.value)} />
            </SettingsRow>
            <SettingsRow label={t("Last run")}>
              <span className="text-sm">{when(settings.lastPolledAt)}</span>
              {settings.lastError && (
                <Alert variant="destructive" role="alert"><AlertDescription>{settings.lastError}</AlertDescription></Alert>
              )}
            </SettingsRow>
            <SettingsRow label={t("Setup")} hint={t("Once, by a Google Workspace super admin.")}>
              <Hint>
                {tNode("In Google Workspace Admin → Security → Access and data control → API controls → Manage domain-wide delegation, add the service account's client ID with the scope {scope}.", {
                  scope: <code className="break-all">{GMAIL_SCOPE}</code>,
                })}
              </Hint>
              <Hint>
                {t("Service account:")}{" "}
                {settings.driveServiceAccountEmail
                  ? <strong className="break-all">{settings.driveServiceAccountEmail}</strong>
                  : t("connect Google Drive first, in Settings → Google Drive.")}
              </Hint>
            </SettingsRow>
          </>
        )}
      </SettingsCard>
    </div>
  );
}
