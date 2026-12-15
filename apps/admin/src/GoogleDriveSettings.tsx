import { useEffect, useState } from "react";
import { useSession } from "@clerk/react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Alert,
  AlertDescription,
  Button,
  Input,
  Textarea,
} from "@quicksort-sas/ui";
import { formatDateTime, t, tn, tNode } from "@quicksort/i18n";
import { PageAlerts } from "./ui";
import { ConnectionBadge, Hint, SettingsCard, SettingsRow } from "./settings-ui";

type Status = {
  configured: boolean;
  updatedAt: string | null;
  canSave: boolean;
  unreadable?: boolean;
  serviceAccountEmail?: string;
  rootFolderId?: string;
  rootFolderName?: string;
  peopleRootFolderId?: string | null;
  peopleRootFolderName?: string | null;
  recruitmentRootFolderId?: string | null;
  recruitmentRootFolderName?: string | null;
  companyRootFolderId?: string | null;
  companyRootFolderName?: string | null;
  templatesRootFolderId?: string | null;
  templatesRootFolderName?: string | null;
};

/**
 * Settings → Google Drive contracts (SettingsCard on @quicksort-sas/ui):
 * ruled header with the connection badge, service-account JSON and
 * root-folder rows, footer with the lime Connect action. Portal owners
 * connect the shared Google service account (the JSON key is stored
 * encrypted, server-side, and is never displayed again); every admin can
 * then upload project contracts and annexes from Sales → Projects →
 * Contract. The contracts root folder ("Contrats_Clients") must be shared
 * with the service-account email (Editor) — the save step looks the folder
 * up, which proves the share.
 */
export function GoogleDriveSettings({ isOwner }: { isOwner: boolean }) {
  const { session } = useSession();
  const [status, setStatus] = useState<Status | null>(null);
  const [serviceAccountJson, setServiceAccountJson] = useState("");
  const [rootFolderId, setRootFolderId] = useState("");
  const [peopleRootFolderId, setPeopleRootFolderId] = useState("");
  const [recruitmentRootFolderId, setRecruitmentRootFolderId] = useState("");
  const [companyRootFolderId, setCompanyRootFolderId] = useState("");
  const [templatesRootFolderId, setTemplatesRootFolderId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);

  async function request(method = "GET", body?: unknown) {
    const token = await session?.getToken({ template: "supabase" });
    if (!token) throw new Error(t("Sign in again to manage the Google Drive connection."));
    const response = await fetch("/api/google-drive", {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.headers.get("content-type")?.includes("application/json"))
      throw new Error(t("The Google Drive service is unavailable. Deploy the updated admin app first."));
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || t("The Google Drive request failed."));
    return result;
  }

  /** Shows the saved folders in the inputs, so the current value stays visible. */
  function applyStatus(next: Status) {
    setStatus(next);
    setRootFolderId(next.rootFolderId || "");
    setPeopleRootFolderId(next.peopleRootFolderId || "");
    setRecruitmentRootFolderId(next.recruitmentRootFolderId || "");
    setCompanyRootFolderId(next.companyRootFolderId || "");
    setTemplatesRootFolderId(next.templatesRootFolderId || "");
  }

  useEffect(() => {
    void request()
      .then(applyStatus)
      .catch((e) => setError(e instanceof Error ? e.message : t("Could not load the Google Drive status.")));
  }, [session?.id]);

  async function archiveLeavers() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const { placePersonFolders } = await import("./documents/client");
      const result = await placePersonFolders();
      setMessage(result.moved.length
        ? tn(result.checked, "Moved {moved} of {count} person folder.", "Moved {moved} of {count} person folders.", { moved: result.moved.length })
        : tn(result.checked, "All {count} person folder was already in place.", "All {count} person folders were already in place."));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function save(remove = false) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = (await request(
        remove ? "DELETE" : "PUT",
        remove
          ? undefined
          : {
              ...(serviceAccountJson.trim() ? { serviceAccountJson: serviceAccountJson.trim() } : {}),
              rootFolderId: rootFolderId.trim(),
              peopleRootFolderId: peopleRootFolderId.trim(),
              recruitmentRootFolderId: recruitmentRootFolderId.trim(),
              companyRootFolderId: companyRootFolderId.trim(),
              templatesRootFolderId: templatesRootFolderId.trim(),
            },
      )) as { rootFolderName?: string; peopleRootFolderName?: string | null; recruitmentRootFolderName?: string | null; companyRootFolderName?: string | null; templatesRootFolderName?: string | null };
      setServiceAccountJson("");
      applyStatus(await request());
      setMessage(
        remove
          ? t("Google Drive connection removed.")
          : t("Google Drive connected. Contracts go to \"{folder}\"", { folder: result.rootFolderName || "Contrats_Clients" }) +
            (result.peopleRootFolderName ? t(", HR documents to \"{folder}\"", { folder: result.peopleRootFolderName }) : "") +
            (result.recruitmentRootFolderName ? t(", candidate CVs to \"{folder}\"", { folder: result.recruitmentRootFolderName }) : "") +
            (result.companyRootFolderName ? t(", company documents to \"{folder}\"", { folder: result.companyRootFolderName }) : "") +
            (result.templatesRootFolderName ? t(", templates from \"{folder}\"", { folder: result.templatesRootFolderName }) : "") +
            ".",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Could not save the Google Drive connection."));
    } finally {
      setBusy(false);
    }
  }

  const unavailable = !status && !!error;
  const configured = !!status?.configured;
  const tone = unavailable ? "danger" : configured ? "ok" : "neutral";
  const statusLabel = unavailable ? t("Unavailable") : !status ? t("Checking…") : configured ? t("Connected") : t("Not connected");
  const footStatus = !status
    ? t("Checking connection…")
    : configured
      ? t("Service account {email} connected", { email: status.serviceAccountEmail || t("(saved)") }) +
        (status.rootFolderName ? t(", root folder \"{folder}\"", { folder: status.rootFolderName }) : "") +
        (status.peopleRootFolderName ? t(", HR folder \"{folder}\"", { folder: status.peopleRootFolderName }) : t(", no HR folder yet")) +
        (status.recruitmentRootFolderName ? t(", CV folder \"{folder}\"", { folder: status.recruitmentRootFolderName }) : "") +
        (status.companyRootFolderName ? t(", company folder \"{folder}\"", { folder: status.companyRootFolderName }) : "") +
        (status.templatesRootFolderName ? t(", templates folder \"{folder}\"", { folder: status.templatesRootFolderName }) : "") +
        (status.updatedAt ? t(", saved {date}", { date: formatDateTime(status.updatedAt) }) : "") +
        "."
      : t("No Google Drive service account connected yet.");

  const canSave = !(busy || !(serviceAccountJson.trim() || (configured && (rootFolderId.trim() || peopleRootFolderId.trim() || recruitmentRootFolderId.trim() || companyRootFolderId.trim() || templatesRootFolderId.trim()))));
  return (
    <div className="flex flex-col gap-4">
      <PageAlerts error={error} message={message} />
      <AlertDialog open={confirmRemove} onOpenChange={setConfirmRemove}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Remove the Google Drive connection?")}</AlertDialogTitle>
            <AlertDialogDescription>{t("Contracts, HR documents, CVs and company documents can no longer be uploaded until a service account is connected again.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => { setConfirmRemove(false); void save(true); }}>{t("Remove||delete")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <SettingsCard
        title={t("Google Drive contracts")}
        description={
          <Hint className="text-sm">
            {tNode("Store project contracts on Google Drive: one folder per contract (named {pattern}) under the shared {root} root, with the contract and its annexes inside. Employee documents go to a separate, HR-only folder, and candidate CVs to a recruitment folder. Uploads happen from {projects}, {employment} and {addPerson}.", {
              pattern: <strong>{t("Client/Contract")}</strong>,
              root: <strong>Contrats_Clients</strong>,
              projects: <strong>{t("Sales → Projects")}</strong>,
              employment: <strong>{t("HR → Employment")}</strong>,
              addPerson: <strong>{t("HR → Add person")}</strong>,
            })}
          </Hint>
        }
        action={<ConnectionBadge tone={tone}>{statusLabel}</ConnectionBadge>}
        footer={
          isOwner && (
            <>
              <Hint role="status" className="max-w-md">{footStatus}</Hint>
              <div className="flex flex-wrap gap-2">
                {configured && (
                  <Button variant="outline" className="text-destructive" disabled={busy} onClick={() => setConfirmRemove(true)}>
                    {t("Remove||delete")}
                  </Button>
                )}
                <Button variant="pivot" disabled={!canSave} onClick={() => void save()}>
                  {busy ? t("Saving…") : !configured ? t("Connect") : serviceAccountJson.trim() ? t("Replace key") : t("Save folders")}
                </Button>
              </div>
            </>
          )
        }
      >
        {unavailable && (
          <Alert variant="destructive" role="alert" className="mb-5">
            <AlertDescription>{t("The Google Drive service is unavailable. Deploy the updated admin app first.")}</AlertDescription>
          </Alert>
        )}
        {!isOwner ? (
          <Hint role="status">
            {configured
              ? t("Google Drive is connected, and contracts are stored there. Only portal owners can manage the connection.")
              : t("Google Drive is not connected yet. Ask a portal owner to connect the service account.")}
          </Hint>
        ) : (
          <>
            <SettingsRow label={t("Service account JSON key")} hint={t("The key is stored encrypted and never shown again.")}>
              <Textarea
                className="min-h-28 font-mono text-xs md:text-xs"
                rows={5}
                value={serviceAccountJson}
                onChange={e => setServiceAccountJson(e.target.value)}
                spellCheck={false}
                autoComplete="off"
                placeholder='{"type":"service_account","client_email":"…","private_key":"-----BEGIN PRIVATE KEY-----…"}'
                aria-label={t("Service account JSON key")}
              />
              <Hint>
                {tNode("In {console}, create a key for a service account (enable the Google Drive API for the project), then share your {folder} Drive folder with the service-account email as {editor}.", {
                  console: (
                    <a href="https://console.cloud.google.com/iam-admin/serviceaccounts" target="_blank" rel="noreferrer">
                      {t("Google Cloud → IAM → Service accounts")}
                    </a>
                  ),
                  folder: <strong>Quicksort/Contrats_Clients</strong>,
                  editor: <strong>{t("Editor")}</strong>,
                })}
              </Hint>
            </SettingsRow>

            <SettingsRow label={t("Root folder ID or URL")} hint={status?.rootFolderName ? t("Current: \"{folder}\"", { folder: status.rootFolderName }) : t("Optional")}>
              <Input
                value={rootFolderId}
                onChange={e => setRootFolderId(e.target.value)}
                placeholder={t("Leave empty to use the single \"Contrats_Clients\" folder")}
                aria-label={t("Root folder ID")}
              />
            </SettingsRow>

            <SettingsRow
              label={t("HR documents folder ID or URL")}
              hint={status?.peopleRootFolderName ? t("Current: \"{folder}\"", { folder: status.peopleRootFolderName }) : t("Needed for employee documents")}
            >
              <Input
                value={peopleRootFolderId}
                onChange={e => setPeopleRootFolderId(e.target.value)}
                placeholder={t("ID of the Collaborateurs folder")}
                aria-label={t("HR documents folder ID")}
              />
              <Hint>
                {tNode("Identity cards, cartes Vitale and employment contracts are filed here, one folder per person. Share it with the service account and {hrOnly}, never with the whole domain. The ID is the last part of the folder URL.", {
                  hrOnly: <strong>{t("HR only")}</strong>,
                })}
              </Hint>
              {status?.peopleRootFolderName && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button variant="outline" size="sm" disabled={busy} onClick={() => void archiveLeavers()}>
                    {t("Archive leavers' folders")}
                  </Button>
                  <Hint>{tNode("People who have left are filed under {path} automatically; this catches up on earlier leavers.", { path: <strong>{t("archived/<year they left>")}</strong> })}</Hint>
                </div>
              )}
            </SettingsRow>

            <SettingsRow
              label={t("Candidate CVs folder ID or URL")}
              hint={status?.recruitmentRootFolderName ? t("Current: \"{folder}\"", { folder: status.recruitmentRootFolderName }) : t("Needed to file CVs from the hiring pipeline")}
            >
              <Input
                value={recruitmentRootFolderId}
                onChange={e => setRecruitmentRootFolderId(e.target.value)}
                placeholder={t("ID or URL of the CVs folder")}
                aria-label={t("Candidate CVs folder ID")}
              />
              <Hint>
                {tNode("CVs added in {addPerson} are filed as {path} (or {spontaneous} without a position), and copied when a person is linked to a position. The folder must sit in a Shared Drive and be shared with the service account.", {
                  addPerson: <strong>{t("HR → Add person")}</strong>,
                  path: <strong>{t("year / position / Candidate.pdf")}</strong>,
                  spontaneous: <strong>Candidatures spontanées</strong>,
                })}
              </Hint>
            </SettingsRow>

            <SettingsRow
              label={t("Company documents folder ID or URL")}
              hint={status?.companyRootFolderName ? t("Current: \"{folder}\"", { folder: status.companyRootFolderName }) : t("Needed for Operations → Admin")}
            >
              <Input
                value={companyRootFolderId}
                onChange={e => setCompanyRootFolderId(e.target.value)}
                placeholder={t("ID or URL of the company admin folder")}
                aria-label={t("Company documents folder ID")}
              />
              <Hint>
                {tNode("Quicksort's own papers, filed from {opsAdmin}: attestation de régularité fiscale, attestation de vigilance URSSAF, extrait Kbis, assurances, and bilans (annual and intermediate, by year). Use a Shared Drive folder shared with the service account and the admins.", {
                  opsAdmin: <strong>{t("Operations → Admin")}</strong>,
                })}
              </Hint>
            </SettingsRow>

            <SettingsRow
              label={t("Contract templates folder ID or URL")}
              hint={status?.templatesRootFolderName ? t("Current: \"{folder}\"", { folder: status.templatesRootFolderName }) : t("Optional, for Settings → Signatures")}
            >
              <Input
                value={templatesRootFolderId}
                onChange={e => setTemplatesRootFolderId(e.target.value)}
                placeholder={t("ID or URL of the templates folder")}
                aria-label={t("Contract templates folder ID")}
              />
              <Hint>
                {tNode("Google Docs with {field} placeholders, offered when adding a template in {signatures}. Share the folder once with the service account and every Doc in it can be used.", {
                  field: <strong>{"{{field}}"}</strong>,
                  signatures: <strong>{t("Settings → Signatures")}</strong>,
                })}
              </Hint>
            </SettingsRow>
          </>
        )}
      </SettingsCard>
    </div>
  );
}
