/**
 * When a sales activity took place, or will. `created_at` is the activity's
 * own date: it can be in the past (a call logged later) or in the future (a
 * planned meeting), so "last contact" only ever looks at past activities.
 */
export type ActivityWhen = { date: string; time: string };

type Dated = { created_at: string };
type Contact = Dated & { type: string; client_id: string | null; person_id?: string | null };

const pad = (n: number) => String(n).padStart(2, "0");
const ms = (iso: string) => new Date(iso).getTime();

/** Local `YYYY-MM-DD` and `HH:MM`, as the date and time fields expect. */
export const whenParts = (d: Date): ActivityWhen => ({
  date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
  time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
});

/** ISO timestamp for the picked local time; null = untouched = now. Returns null when incomplete. */
export function activityTimestamp(when: ActivityWhen | null, now: Date): string | null {
  if (!when) return now.toISOString();
  if (!when.date || !when.time) return null;
  const d = new Date(`${when.date}T${when.time}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export const isUpcoming = (a: Dated, now: number) => ms(a.created_at) > now;

/** Activities that already took place, newest first. */
export const pastActivities = <T extends Dated>(items: T[], now: number): T[] =>
  items.filter((a) => !isUpcoming(a, now)).sort((a, b) => ms(b.created_at) - ms(a.created_at));

/** The planned activity that comes first. */
export const soonestUpcoming = <T extends Dated>(items: T[], now: number): T | undefined =>
  items.filter((a) => isUpcoming(a, now)).sort((a, b) => ms(a.created_at) - ms(b.created_at))[0];

const CONTACT_TYPES = ["call", "email", "meeting"];

/**
 * Raises a stored last-contact date to the latest past call, email or meeting.
 * The stored date does not move by itself when a planned meeting takes place.
 */
export function raiseLastContact<F extends string, R extends { id: string } & Record<F, string | null>>(
  rows: R[],
  activities: Contact[],
  key: "client_id" | "person_id",
  field: F,
  now: number,
): R[] {
  const latest = new Map<string, string>();
  for (const a of activities) {
    const id = a[key];
    if (!id || !CONTACT_TYPES.includes(a.type) || isUpcoming(a, now)) continue;
    const seen = latest.get(id);
    if (!seen || ms(a.created_at) > ms(seen)) latest.set(id, a.created_at);
  }
  return rows.map((row) => {
    const at = latest.get(row.id);
    const stored = row[field];
    return at && (!stored || ms(at) > ms(stored)) ? { ...row, [field]: at } : row;
  });
}
