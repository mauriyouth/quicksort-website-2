import { z } from 'zod';
import { missingWorkingDays, storedEntrySchema } from './domain';

/** One row of public.cra_team_month: a consultant employed in the month, and their CRA. */
export const teamRowSchema = z.object({
  employee_id: z.string(),
  person_id: z.string(),
  full_name: z.string(),
  role: z.string().nullable().default(''),
  contract_type: z.string().nullable().default(''),
  start_date: z.string(),
  end_date: z.string().nullable(),
  version: z.number().int().nonnegative(),
  updated_at: z.string().nullable(),
  invoiced: z.boolean().default(false),
  validated_at: z.string().nullable(),
  validated_by: z.string().nullable(),
  entries: z.array(storedEntrySchema),
  projects: z.array(z.object({ project_id: z.string(), title: z.string(), client_name: z.string(), days: z.number() })).default([]),
});
export const teamMonthSchema = z.array(teamRowSchema);
export type TeamRow = z.infer<typeof teamRowSchema>;

/** Missing: nothing saved · in_progress: working days left unfilled · complete: none · validated: signed off. */
export type CraState = 'missing' | 'in_progress' | 'complete' | 'validated';
export type TeamCra = TeamRow & { state: CraState; unfilled: number; days: number };

/**
 * The state of each consultant's CRA for `month`. For the month in progress,
 * only working days up to `today` count as unfilled (a CRA filled to date is complete so far).
 */
export function teamCras(rows: TeamRow[], month: string, today: string): TeamCra[] {
  const until = today.slice(0, 7) === month ? today : undefined;
  return rows.map(row => {
    const unfilled = missingWorkingDays(month, row.entries, row, until).length;
    const days = row.entries.reduce((sum, entry) => sum + (entry.part === 'full' ? 1 : 0.5), 0);
    const state: CraState = row.validated_at ? 'validated' : !row.entries.length ? 'missing' : unfilled ? 'in_progress' : 'complete';
    return { ...row, state, unfilled, days };
  });
}

const ORDER: Record<CraState, number> = { missing: 0, in_progress: 1, complete: 2, validated: 3 };
/** Who needs attention first: missing, then in progress, then complete (to validate), then validated. */
export function byAttention(a: TeamCra, b: TeamCra) {
  return ORDER[a.state] - ORDER[b.state] || a.full_name.localeCompare(b.full_name);
}
export function countStates(cras: TeamCra[]): Record<CraState, number> {
  const counts: Record<CraState, number> = { missing: 0, in_progress: 0, complete: 0, validated: 0 };
  for (const cra of cras) counts[cra.state] += 1;
  return counts;
}
export const monthPath = (month: string) => `/hr/cra/${month.slice(0, 4)}/${month.slice(5, 7)}`;
