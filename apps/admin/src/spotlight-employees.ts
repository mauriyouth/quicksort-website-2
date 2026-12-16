/**
 * Search lists people, not employment periods: someone rehired after an
 * internship must not show twice (once as their old period, "Alumni", and
 * once as their current one). Each person keeps one row — their open
 * employment, else their latest — at the position of their first row.
 */
export function onePerPerson<T extends { person_id: string; status?: string; start_date?: string | null }>(rows: T[]): T[] {
  const best = new Map<string, T>();
  const rank = (row: T) => [row.status !== "ended" ? 1 : 0, row.start_date ?? ""] as const;
  for (const row of rows) {
    const current = best.get(row.person_id);
    if (!current) { best.set(row.person_id, row); continue; }
    const [openA, startA] = rank(row);
    const [openB, startB] = rank(current);
    if (openA > openB || (openA === openB && startA > startB)) best.set(row.person_id, row);
  }
  const seen = new Set<string>();
  return rows.flatMap((row) => {
    if (seen.has(row.person_id)) return [];
    seen.add(row.person_id);
    return [best.get(row.person_id)!];
  });
}
