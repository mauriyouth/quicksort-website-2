import { z } from "zod";

// Candidate intake parsing — shared by the /api/parse-candidate route and the
// Candidates drop zone. Extracts contact details and a profile sketch from a
// dropped resume (PDF), pasted CV text, or a LinkedIn profile (URL + pasted
// sections). Advisory only: a human reviews the prefilled form before insert.

// PDFs larger than this must come through Supabase Storage (browser uploads
// directly to the bucket, so the Vercel 4.5 MB API body limit does not apply).
export const MAX_INTAKE_PDF_BYTES = 10 * 1024 * 1024;
export const MAX_INTAKE_TEXT_CHARS = 60000;

// Inline base64 PDFs travel inside the JSON request body, which Vercel caps at
// 4.5 MB — that path stays at 3 MB even though storage-backed PDFs go to 10 MB.
const MAX_INLINE_INTAKE_PDF_BYTES = 3 * 1024 * 1024;

const base64Pdf = z
  .string()
  .min(8)
  .max(MAX_INLINE_INTAKE_PDF_BYTES * 4 / 3)
  .regex(/^[A-Za-z0-9+/]+={0,2}$/);

const linkedInUrl = z
  .string()
  .trim()
  .max(300)
  .refine(
    (value) =>
      value === "" ||
      /^https:\/\/([\w-]+\.)?linkedin\.com\/[\w\-/%.?=&]+/i.test(value),
    "Use a full https://linkedin.com/in/… profile URL, or leave it empty.",
  );

export const intakeRequest = z
  .object({
    profile: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("pdf"), data: base64Pdf, name: z.string().trim().min(1).max(250) }),
      z.object({ kind: z.literal("storage"), path: z.string().trim().min(1).max(500), name: z.string().trim().min(1).max(250) }),
      z.object({ kind: z.literal("text"), text: z.string().trim().min(50).max(MAX_INTAKE_TEXT_CHARS) }),
      // The person's newest CV filed on Google Drive (Applications → Import from resume).
      z.object({ kind: z.literal("drive"), personId: z.string().uuid(), fileId: z.string().min(1).max(200).optional() }),
      z.object({
        kind: z.literal("linkedin"),
        url: linkedInUrl,
        text: z.string().trim().min(50).max(MAX_INTAKE_TEXT_CHARS),
      }),
    ]),
  })
  .strict();

/**
 * One position on a person's record (hr_people.experience), parsed from the
 * CV or typed by HR. start/end are "YYYY-MM"; end "" means current position.
 * Every field is required (empty string allowed) so the model's structured
 * output and the stored value share one shape.
 */
export const experienceItemSchema = z.object({
  title: z.string().max(200),
  company: z.string().max(200),
  contract_type: z.string().max(80),
  start: z.string().max(7),
  end: z.string().max(7),
  location: z.string().max(200),
  summary: z.string().max(1200),
  skills: z.array(z.string().trim().min(1).max(80)).max(12),
});
export type ExperienceItem = z.infer<typeof experienceItemSchema>;
export const MAX_EXPERIENCE_ITEMS = 30;

/** A degree or training from the CV. Years are "YYYY", "" when unknown (end_year alone for a single year). */
export const educationItemSchema = z.object({
  degree: z.string().max(200),
  school: z.string().max(200),
  start_year: z.string().max(4),
  end_year: z.string().max(4),
});
/** "2016", "2018" → "2016–2018"; one known year → that year. En dash, no spaces, so a stored line still splits on " — ". */
export const yearRange = (start: string, end: string) => start && end && start !== end ? `${start}–${end}` : end || start;
/** A certification from the CV. year is when it was obtained, "" when unknown. */
export const certificationItemSchema = z.object({
  name: z.string().max(200),
  issuer: z.string().max(200),
  year: z.string().max(4),
});
/** A spoken language and the level written in the CV (CEFR, "native", "fluent"…). */
export const languageItemSchema = z.object({
  language: z.string().max(80),
  level: z.string().max(80),
});

// hr_people stores education, certifications and languages as one entry per
// line, fields joined by " — " (the format the record page parses back).
const line = (...fields: string[]) => fields.map(field => field.trim()).filter(Boolean).join(" — ");
/** Credential entries as the record edits them, one field per part of the stored line. */
export type EducationEntry = { degree: string; school: string; year: string };
export type CertificationEntry = { name: string; issuer: string; year: string };
export type LanguageEntry = { language: string; level: string };
const YEAR_PART = /^(19|20)\d{2}(\s*[–-]\s*(19|20)\d{2})?$/;
const SINGLE_YEAR = /^(19|20)\d{2}$/;
const LEVEL_WORD = /^(a1|a2|b1|b2|c1|c2|native|natif|native speaker|langue maternelle|maternelle|fluent|courant|bilingual|bilingue|intermediate|interm[ée]diaire|beginner|d[ée]butant|professional|professionnel|notions?|basic|advanced|avanc[ée])$/i;
/**
 * The parts of a stored line. Lines written by the app (editor, CV parser)
 * join parts with " — ", so only that separates them and a name like
 * "Université Paris - Dauphine" stays whole; older hand-typed lines
 * ("MSc · Sorbonne | 2015", "French: native") fall back to looser separators.
 */
const fieldsOf = (raw: string) => raw.split(/\s+—\s+/.test(raw) ? /\s+—\s+/ : /\s+[–·|-]\s+|\s*:\s+/).map(field => field.trim()).filter(Boolean);
const normaliseYears = (value: string) => value.replace(/\s*[–-]\s*/g, "–");
/** Trailing parts matching `pattern`, removed from `fields`. */
function trailing(fields: string[], pattern: RegExp) {
  const found: string[] = [];
  while (fields.length > 1 && pattern.test(fields[fields.length - 1])) found.unshift(fields.pop()!);
  return found;
}

/**
 * Reads a stored education line back into its fields: "MSc — Sorbonne —
 * 2013–2015" → { degree: "MSc", school: "Sorbonne", year: "2013–2015" }.
 * Trailing years are the year, the first other field the degree, the rest
 * the school.
 */
export function educationEntry(raw: string): EducationEntry {
  const fields = fieldsOf(raw);
  const years = fields.length === 1 && YEAR_PART.test(fields[0]) ? [] : trailing(fields, YEAR_PART);
  const [degree = "", ...school] = fields;
  return { degree, school: school.join(", "), year: normaliseYears(years.join("–")) };
}
export const educationLine = (entry: EducationEntry) => line(entry.degree, entry.school, normaliseYears(entry.year));

/** "CKA — CNCF — 2021" → { name: "CKA", issuer: "CNCF", year: "2021" }. */
export function certificationEntry(raw: string): CertificationEntry {
  const fields = fieldsOf(raw);
  const [year = ""] = trailing(fields, SINGLE_YEAR).slice(-1);
  const [name = "", ...issuer] = fields;
  return { name, issuer: issuer.join(", "), year };
}
export const certificationLine = (entry: CertificationEntry) => line(entry.name, entry.issuer, entry.year);

/** "English — C1" → { language: "English", level: "C1" }. */
export function languageEntry(raw: string): LanguageEntry {
  const [language = "", ...level] = fieldsOf(raw);
  return { language, level: level.join(", ") };
}
export const languageLine = (entry: LanguageEntry) => line(entry.language, entry.level);

export type CredentialKind = "degrees" | "certifications" | "languages";
const STRUCTURED = /\s[—–·|]\s|\s*:\s/;
/**
 * The entries of a stored credential field, one per line. The profile form
 * used to join entries with commas instead, so a line is split on commas
 * too: a bare year or level ("PSM I, 2023", "French, native") first goes
 * back onto the entry before it, then languages always split, and degrees
 * and certifications split when every piece is a structured entry ("MSc —
 * Sorbonne — 2015, BSc — Lyon — 2013"; certifications also when none is).
 */
export function credentialLines(kind: CredentialKind, raw: string) {
  const tail = kind === "certifications" ? SINGLE_YEAR : kind === "languages" ? LEVEL_WORD : null;
  return raw.split("\n").flatMap(text => {
    const pieces = text.split(",").map(piece => piece.trim()).filter(Boolean).reduce<string[]>((entries, piece) => {
      if (tail?.test(piece) && entries.length) entries[entries.length - 1] += ` — ${piece}`;
      else entries.push(piece);
      return entries;
    }, []);
    const structured = pieces.filter(piece => STRUCTURED.test(piece)).length;
    const split = kind === "languages" || structured === pieces.length || (structured === 0 && kind === "certifications");
    return pieces.length > 1 && split ? pieces : text.trim() ? [text.trim()] : [];
  });
}
export const educationEntries = (raw: string) => credentialLines("degrees", raw).map(educationEntry);
export const certificationEntries = (raw: string) => credentialLines("certifications", raw).map(certificationEntry);
export const languageEntries = (raw: string) => credentialLines("languages", raw).map(languageEntry);

export const educationLines = (items: z.infer<typeof educationItemSchema>[]) => items.map(item => line(item.degree, item.school, yearRange(item.start_year, item.end_year))).filter(Boolean).join("\n");
export const certificationLines = (items: z.infer<typeof certificationItemSchema>[]) => items.map(item => line(item.name, item.issuer, item.year)).filter(Boolean).join("\n");
export const languageLines = (items: z.infer<typeof languageItemSchema>[]) => items.map(item => line(item.language, item.level)).filter(Boolean).join("\n");

export const parsedProfileSchema = z.object({
  fullName: z.string().max(200),
  email: z.string().max(200),
  phone: z.string().max(40),
  headline: z.string().max(300),
  currentRole: z.string().max(200),
  company: z.string().max(200),
  location: z.string().max(200),
  linkedinUrl: z.string().max(300),
  yearsExperience: z.number().min(0).max(70).nullable(),
  skills: z.array(z.string().trim().min(1).max(80)).max(40),
  experience: z.array(experienceItemSchema).max(MAX_EXPERIENCE_ITEMS),
  education: z.array(educationItemSchema).max(15),
  certifications: z.array(certificationItemSchema).max(30),
  languages: z.array(languageItemSchema).max(15),
  summary: z.string().max(3000),
  confidence: z.enum(["low", "medium", "high"]),
});

export type IntakeRequest = z.infer<typeof intakeRequest>;
export type ParsedProfile = z.infer<typeof parsedProfileSchema>;

export const INTAKE_SYSTEM_INSTRUCTIONS =
  "You extract candidate profiles for a recruiting CRM. Read the attached resume PDF or the pasted profile text and return only the structured profile. Rules: transcribe names, emails and phone numbers exactly as written; never invent contact details you cannot see; keep the LinkedIn URL only when it literally appears in the source; yearsExperience is total professional experience in years, null when not determinable; skills holds at most 40 concrete skills, tools, technologies or certifications; experience lists every position newest first, with start and end as YYYY-MM (end empty for the current position, month 01 when only the year is known), contract_type as written (e.g. CDI, Freelance, Internship) or empty, a summary describing the role, its missions, projects and measurable outcomes in 2-5 factual sentences taken from the CV description, and at most 12 skills used in that position; education lists every degree, diploma or training newest first with the school, start_year and end_year as YYYY (a range such as 2016-2018 gives both; a single year goes in end_year with start_year empty; empty when unknown); certifications lists every professional certification with its issuer and year when shown (also keep them in skills); languages lists every spoken language with the level as written (e.g. C1, Native, Fluent) or empty; summary is the candidate's own profile, \"About me\" or objective paragraph transcribed as written in the CV (same language, at most 3000 characters); when the CV has no such paragraph, write a neutral 3-5 sentence professional sketch instead, with no opinions, scores or recommendations; confidence reflects how complete and readable the source was.";
