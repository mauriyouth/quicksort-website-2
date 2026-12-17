// Who decides, from a job title alone. Plain bilingual rules on purpose: no
// name or title is sent to an AI provider, and a wrong call can be traced to a
// rule (and overridden by hand on the Market tab).

export type RoleFamily = "data_ai" | "it" | "purchasing";
export type RoleGroup = "decider" | "buyer" | "none";
export type RoleLevel = "executive" | "director" | "head" | "manager" | "staff";
export type SoleRole = "dsi" | "cdo" | "purchasing";
export type TitleClass = { family: RoleFamily | null; group: RoleGroup; level: RoleLevel; soleRole: SoleRole | null };

/** Lower case, no accents, straight apostrophes, single spaces. */
export function normalizeText(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").replace(/[’`]/g, "'").toLowerCase().replace(/\s+/g, " ").trim();
}

const NOT_IN_POST = /\b(stagiaire|stage|interns?|internship|alternante?|alternance|apprentie?|apprenticeship|doctorante?|phd|etudiante?|student|assistante?|ancien|ancienne|former|retired|retraitee?)\b|\bex[- ]/;
const OTHER_FIELD = /\b(communication|marketing|social media|evenementiel|ressources humaines|rh|hr)\b/;
// Titles that contain a leadership word without leading a team. They are
// removed before looking for one, so "Responsable des chefs de projets" still leads.
const NOT_LEADING = /\b((chefs?|cheffes?|responsables?|directeurs?|directrices?) de projets?|(directeurs?|directrices?) de recherches?|research directors?|(project|program|programme|product|data|account|community|office) managers?|(tech|technical) leads?|lead (data|software|machine learning|ml|ai|tech|developer|dev|engineer|buyer)\b.*)/g;

// Someone who works for the holder of a post, not the holder.
const SOMEONE_ELSE = /\b(to|to the|du|au|de la) (cio|cto|cdo|ciso|dsi|rssi)\b|\b(cio|cto|cdo|ciso) advisory\b/g;

const PURCHASING = /\b(achats?|acheteurs?|acheteuses?|purchasing|procurement|buyers?)\b/;
const BUYER = /\b(acheteurs?|acheteuses?|buyers?)\b/;
const DATA_AI = /\b(data|donnees?|ai|ia|intelligence artificielle|artificial intelligence|machine learning)\b/;
const IT = /\b(numerique|digital|digitale|informatiques?|it|dsi|cio|cto|ciso|rssi|chief (information|technology) ([\w ]+ )?officer|systemes? d'information|information systems?|si|logiciels?|software|hpc|calcul haute performance|cloud|cyber\w*)\b/;

const EXECUTIVE = /\b(chief [\w ]*officer|cio|cdo|cto|ciso)\b|^(dsi|directeur des systemes? d'information|directrice des systemes? d'information)\b/;
const DEPUTY = /\b(adjointe?|deputy)\b/;
const DIRECTOR = /\b(directeur|directrice|director|[se]?vp|vice president)\b/;
const HEAD = /\b(head|responsable|resp|chef|cheffe|rssi)\b/;
const MANAGER = /\b(manager|lead|leader)\b|\bchargee? de mission\b/;

const SOLE_ROLES: [SoleRole, RegExp][] = [
  ["dsi", /^(dsi|cio|chief information officer|(directeur|directrice) des systemes? d'information)\b/],
  ["cdo", /^(cdo|chief data officer)\b/],
  ["purchasing", /^((directeur|directrice) des achats|chief procurement officer)\b/],
];

const NONE: TitleClass = { family: null, group: "none", level: "staff", soleRole: null };

const familyOf = (text: string): RoleFamily | null =>
  PURCHASING.test(text) ? "purchasing" : DATA_AI.test(text) ? "data_ai" : IT.test(text) ? "it" : null;

export function classifyTitle(title: string): TitleClass {
  const text = normalizeText(title);
  // Brackets hold details ("(SAP, HR Access, Achats)"): the title itself decides first.
  const main = text.replace(/\([^)]*\)?/g, " ");
  if (!text || NOT_IN_POST.test(text) || OTHER_FIELD.test(main)) return NONE;
  const family = familyOf(main) ?? familyOf(text);
  if (!family) return NONE;
  const deputy = DEPUTY.test(text);
  const soleRole = deputy ? null : SOLE_ROLES.find(([, rule]) => rule.test(text))?.[0] ?? null;
  // "Chief Data & AI Officer", "Vice-président": punctuation must not split a title.
  const leading = text.replace(/[&/,\-–—]+/g, " ").replace(/\s+/g, " ").replace(NOT_LEADING, " ").replace(SOMEONE_ELSE, " ");
  const level: RoleLevel | null =
    EXECUTIVE.test(leading) ? (deputy && /^(dsi|cio)\b/.test(leading) ? "director" : "executive")
    : DIRECTOR.test(leading) ? "director"
    : HEAD.test(leading) ? "head"
    : MANAGER.test(leading) || deputy ? "manager"
    : null;
  if (level) return { family, group: "decider", level, soleRole };
  return BUYER.test(text) ? { family, group: "buyer", level: "staff", soleRole: null } : { ...NONE, family };
}
