import { z } from 'zod';
import { entrySchema, monthSchema, type Entry } from '../cra/domain.ts';

export type ProposalField = { label: string; value: string; editable?: 'note' | 'pricing_line'; options?: string[] };
export type Proposal = {
  id: string; // stable: `${kind}:${employee_id}:${month|assignment}`
  verb: 'Add leave' | 'Assign' | 'Update' | 'End'; // badge text uppercased by UI
  object: string; // "Leave · Amadou DIALLO"
  fields: ProposalField[]; // exactly what will be sent, in display order
  then: string; // "Balance CP 12 → 9" / "Counts in CRA and margins"
  warnings: string[];
  execute:
    | { type: 'cra_save_month'; employeeId: string; month: string; version: number; entries: Entry[] }
    | { type: 'hr_command'; command: Record<string, unknown> }; // no request_id
  refresh: { employeeId: string; projectId?: string };
};

const fieldSchema = z.object({
  label: z.string(),
  value: z.string(),
  editable: z.enum(['note', 'pricing_line']).optional(),
  options: z.array(z.string()).optional(),
});

export const proposalSchema: z.ZodType<Proposal> = z.object({
  id: z.string().min(1),
  verb: z.enum(['Add leave', 'Assign', 'Update', 'End']),
  object: z.string(),
  fields: z.array(fieldSchema),
  then: z.string(),
  warnings: z.array(z.string()),
  execute: z.discriminatedUnion('type', [
    z.object({ type: z.literal('cra_save_month'), employeeId: z.string(), month: monthSchema, version: z.number().int().nonnegative(), entries: z.array(entrySchema) }),
    z.object({ type: z.literal('hr_command'), command: z.record(z.string(), z.unknown()) }),
  ]),
  refresh: z.object({ employeeId: z.string(), projectId: z.string().optional() }),
});
