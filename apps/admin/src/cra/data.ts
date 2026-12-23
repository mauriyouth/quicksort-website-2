import { db } from '@quicksort/hr-db';
import { z } from 'zod';
import { contextSchema, monthSchema, snapshotSchema, entrySchema, type Entry } from './domain';
import { teamMonthSchema } from './team';

export async function loadContext() {
  const result = await db().rpc('cra_context');
  if (result.error) throw result.error;
  return contextSchema.parse(result.data);
}
export async function loadMonth(employeeId: string, month: string) {
  const result = await db().rpc('cra_month_snapshot', { target_employee: z.uuid().parse(employeeId), target_month: `${monthSchema.parse(month)}-01` });
  if (result.error) throw result.error;
  return snapshotSchema.parse(result.data);
}
export async function saveMonth({ employeeId, month, version, entries }: { employeeId: string; month: string; version: number; entries: Entry[] }) {
  const result = await db().rpc('cra_save_month', {
    target_employee: z.uuid().parse(employeeId), target_month: `${monthSchema.parse(month)}-01`,
    expected_version: z.number().int().nonnegative().parse(version), entries: entrySchema.array().parse(entries),
  });
  if (result.error) throw result.error;
  return snapshotSchema.parse(result.data);
}
/** Admin/HR sign-off on the version they saw; it locks the month for the consultant. */
export async function validateMonth({ employeeId, month, version }: { employeeId: string; month: string; version: number }) {
  const result = await db().rpc('cra_validate_month', {
    target_employee: z.uuid().parse(employeeId), target_month: `${monthSchema.parse(month)}-01`,
    expected_version: z.number().int().nonnegative().parse(version),
  });
  if (result.error) throw result.error;
  return snapshotSchema.parse(result.data);
}
export async function unvalidateMonth({ employeeId, month }: { employeeId: string; month: string }) {
  const result = await db().rpc('cra_unvalidate_month', { target_employee: z.uuid().parse(employeeId), target_month: `${monthSchema.parse(month)}-01` });
  if (result.error) throw result.error;
  return snapshotSchema.parse(result.data);
}
/** Every consultant employed during the month, with their CRA (admin/HR only). */
export async function loadTeamMonth(month: string) {
  const result = await db().rpc('cra_team_month', { target_month: `${monthSchema.parse(month)}-01` });
  if (result.error) throw result.error;
  return teamMonthSchema.parse(result.data);
}
