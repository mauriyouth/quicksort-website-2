/**
 * Client for /api/recruitment-cv — files candidate CVs on Google Drive under
 * <CV folder>/<year>/<position>/ (see server/recruitment-cv.ts). Both calls are
 * best-effort: the HR record is already saved, so failures come back as a
 * warning string for the caller to show, never as a thrown error.
 */
import { t } from "@quicksort/i18n";

export type CvPosition = { title: string; openedAt: string };
type GetToken = () => Promise<string | null | undefined>;

async function post(getToken: GetToken, body: unknown): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> {
  try {
    const token = await getToken();
    if (!token) return { ok: false, error: t("your session expired") };
    const response = await fetch("/api/recruitment-cv", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.headers.get("content-type")?.includes("application/json"))
      return { ok: false, error: t("the CV filing service is unavailable") };
    const data = (await response.json()) as Record<string, unknown>;
    if (!response.ok) return { ok: false, error: typeof data.error === "string" ? data.error : `HTTP ${response.status}` };
    return { ok: true, data };
  } catch {
    return { ok: false, error: t("the network request failed") };
  }
}

/** Files the intake PDF (still in the candidate-documents bucket). Returns a warning, or "" on success. */
export async function fileCv(getToken: GetToken, input: { storagePath: string; personId: string; personName: string; position: CvPosition | null; language?: CvLanguage }) {
  const result = await post(getToken, { action: "file", ...input });
  return result.ok ? "" : t("The person was saved, but the CV was not filed on Google Drive: {error}", { error: result.error });
}

/** Copies the person's filed CV into the position folder. No CV on Drive is not a warning. */
export async function copyCv(getToken: GetToken, input: { personId: string; personName: string; position: CvPosition }) {
  const result = await post(getToken, { action: "copy", ...input });
  return result.ok ? "" : t("The application was created, but the CV was not copied on Google Drive: {error}", { error: result.error });
}

export type FiledCv = { id: string; name: string; webViewLink?: string; modifiedTime?: string; createdTime?: string };
export type CvLanguage = "en" | "fr";
/** The newest CV per language; `other` is one filed before languages were tracked. */
export type FiledCvs = { en: FiledCv | null; fr: FiledCv | null; other: FiledCv | null };

/** The person's English and French resumes on Drive. Throws a readable message on failure. */
export async function findCvs(getToken: GetToken, personId: string): Promise<FiledCvs> {
  const result = await post(getToken, { action: "find", personId });
  if (!result.ok) throw new Error(result.error);
  const resumes = result.data.resumes as Partial<FiledCvs> | undefined;
  return { en: resumes?.en ?? null, fr: resumes?.fr ?? null, other: resumes?.other ?? null };
}

/** Files a PDF already uploaded to the candidate-documents bucket as the person's resume in one language. Throws on failure. */
export async function fileResume(getToken: GetToken, input: { storagePath: string; personId: string; personName: string; language: CvLanguage }) {
  const result = await post(getToken, { action: "file", ...input, position: null });
  if (!result.ok) throw new Error(result.error);
}

/** Tags a CV filed before languages were tracked. Throws on failure. */
export async function setCvLanguage(getToken: GetToken, input: { personId: string; fileId: string; language: CvLanguage }) {
  const result = await post(getToken, { action: "set_language", ...input });
  if (!result.ok) throw new Error(result.error);
}

/** The person's newest CV on Drive, or null when none is filed. Throws a readable message on failure. */
export async function findCv(getToken: GetToken, personId: string): Promise<FiledCv | null> {
  const result = await post(getToken, { action: "find", personId });
  if (!result.ok) throw new Error(result.error);
  return (result.data.file as FiledCv | null) ?? null;
}
