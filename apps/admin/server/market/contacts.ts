import { normalizeText } from "./classify.ts";
import { linkedinUrl } from "./sync.ts";

export type CrmContact = { id: string; name: string; linkedin: string };

/** The CRM contact a person probably is: same LinkedIn address, else the only exact name. Suggested, never linked. */
export function suggestContact(person: { name: string; linkedin_url: string }, contacts: CrmContact[]): string | null {
  const url = linkedinUrl(person.linkedin_url);
  const sameUrl = url ? contacts.find((c) => linkedinUrl(c.linkedin) === url) : undefined;
  if (sameUrl) return sameUrl.id;
  const name = normalizeText(person.name);
  // A different LinkedIn address means a different person with the same name.
  const sameName = contacts.filter((c) => normalizeText(c.name) === name && !(url && linkedinUrl(c.linkedin)));
  return sameName.length === 1 ? sameName[0].id : null;
}
