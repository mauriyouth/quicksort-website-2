import { storedPricingLines } from '../sales/pricing-lines.ts';
import type { Proposal, ProposalField } from './proposal.ts';

type Emp = { id: string; full_name: string; role: string; start_date: string; end_date: string | null; status: string };
type Proj = { id: string; title: string; start_date: string | null; end_date: string | null; tjm_profiles: unknown };
/** `employee_id` is optional: when `others` mixes the employee's and the project's assignments it tells them apart. */
type Asg = { id: string; version: number; project_id: string; position: string; allocation_pct: number; start_date: string; end_date: string | null; status: string; pricing_line: string; employee_id?: string };

export type StaffingInput =
  | { action: 'assign'; employee: Emp; project: Proj; allocation_pct: number; start_date: string; end_date: string | null; position?: string; pricing_line?: string }
  | { action: 'update'; employee: Emp; project: Proj; assignment: Asg; allocation_pct?: number; start_date?: string; end_date?: string | null; rationale: string; pricing_line?: string }
  | { action: 'end'; employee: Emp; project: Proj; assignment: Asg; end_date: string; rationale: string };

const shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayLabel = (day: string) => `${Number(day.slice(8))} ${shortMonths[Number(day.slice(5, 7)) - 1]}`;
const endLabel = (day: string | null) => (day ? dayLabel(day) : 'Open-ended');
const OPEN = ['proposed', 'reserved', 'confirmed', 'active'];
// hr_command only counts these toward the 100% cap ('proposed' does not consume capacity).
const CONSUMES_CAPACITY = ['reserved', 'confirmed', 'active', 'completed'];
const PICK_LINE = 'Pick the pricing line this person is billed on.';

/**
 * Pure equivalent of the capacity rule in hr_command (the UI versions are
 * closures inside large components): the load only changes on the draft's
 * start and on each other assignment's start, so those are the days checked.
 * Returns the first overloaded day and its total, or null.
 */
function firstOverload(employeeId: string, others: Asg[], draft: { id?: string; allocation_pct: number; start_date: string; end_date: string | null }) {
  const mine = others.filter(a => a.id !== draft.id && (a.employee_id === undefined || a.employee_id === employeeId) && CONSUMES_CAPACITY.includes(a.status));
  const end = draft.end_date ?? '9999-12-31';
  const days = [draft.start_date, ...mine.map(a => a.start_date).filter(day => day > draft.start_date && day <= end)].sort();
  for (const day of days) {
    const total = draft.allocation_pct + mine.filter(a => a.start_date <= day && (a.end_date ?? '9999-12-31') >= day).reduce((sum, a) => sum + a.allocation_pct, 0);
    if (total > 100) return { day, total };
  }
  return null;
}

export function buildAssignmentProposal(input: StaffingInput, others: Asg[]): Proposal | { error: string } {
  const { employee, project } = input;
  const lines = storedPricingLines(project.tjm_profiles).map(l => l.name).filter(Boolean);
  const current = input.action === 'assign' ? null : input.assignment;

  const allocation = input.action === 'end' ? current!.allocation_pct : input.allocation_pct ?? current?.allocation_pct ?? 0;
  const start = input.action === 'end' ? current!.start_date : input.action === 'update' ? input.start_date ?? current!.start_date : input.start_date;
  const end = input.action === 'end' ? input.end_date : input.action === 'update' ? (input.end_date === undefined ? current!.end_date : input.end_date) : input.end_date;

  if (input.action !== 'end' && !(Number.isInteger(allocation) && allocation >= 1 && allocation <= 100)) return { error: 'Allocation must be a whole number between 1 and 100.' };
  if (end && end < start) return { error: 'The end date is before the start date.' };
  // Ending shortens a commitment that already passed the window checks; only the order matters.
  if (input.action !== 'end') {
    if ((project.start_date && start < project.start_date) || (project.end_date && (!end || end > project.end_date))) return { error: 'Assignment dates must be within the project window.' };
    if (start < employee.start_date || (employee.end_date && (!end || end > employee.end_date))) return { error: 'Assignment dates must fit employment dates.' };
  }

  const warnings: string[] = [];
  const fields: ProposalField[] = [
    { label: 'Person', value: employee.full_name },
    { label: 'Project', value: project.title },
  ];

  // Pricing line: the only line is prefilled, several need a pick, none stays ''.
  let line = '';
  let unpickedLine = false;
  if (input.action !== 'end') {
    const requested = input.pricing_line && lines.includes(input.pricing_line) ? input.pricing_line : '';
    line = requested || (input.action === 'update' ? current!.pricing_line : '') || (lines.length === 1 ? lines[0] : '');
    unpickedLine = lines.length > 1 && !line;
    if (unpickedLine) {
      fields.push({ label: 'Pricing line', value: '', editable: 'pricing_line', options: lines });
      warnings.push(PICK_LINE);
    } else if (lines.length) {
      fields.push({ label: 'Pricing line', value: line });
    }
  }

  if (input.action === 'end') {
    fields.push({ label: 'Role', value: current!.position }, { label: 'End date', value: dayLabel(end!) });
    fields.push({ label: 'Rationale', value: input.rationale, editable: 'note' });
    return {
      id: `end_assignment:${employee.id}:${current!.id}`,
      verb: 'End',
      object: `Assignment · ${employee.full_name}`,
      fields,
      then: 'Frees capacity after this date',
      warnings,
      execute: { type: 'hr_command', command: { kind: 'end_assignment', assignment_id: current!.id, expected_version: current!.version, end_date: input.end_date, rationale: input.rationale } },
      refresh: { employeeId: employee.id, projectId: project.id },
    };
  }

  const position = input.action === 'assign' ? input.position?.trim() || employee.role : current!.position;
  const status = current?.status ?? 'confirmed';
  const self = current?.id;
  fields.push(
    { label: 'Role', value: position },
    { label: 'Allocation', value: `${allocation}%` },
    { label: 'Start date', value: dayLabel(start) },
    { label: 'End date', value: endLabel(end) },
  );

  if (status !== 'proposed') {
    const over = firstOverload(employee.id, others, { id: self, allocation_pct: allocation, start_date: start, end_date: end });
    if (over) warnings.push(`Over capacity: ${over.total}% on ${dayLabel(over.day)}`);
  }
  if (line && others.some(a => a.id !== self && a.project_id === project.id && a.pricing_line === line && OPEN.includes(a.status))) {
    warnings.push('This profile line already has someone assigned.');
  }

  if (input.action === 'assign') {
    const command: Record<string, unknown> = { kind: 'assign_project', employee_id: employee.id, project_id: project.id, allocation_pct: allocation, start_date: start, position, status: 'confirmed' };
    if (end) command.end_date = end;
    if (!unpickedLine) command.pricing_line = line;
    return {
      id: `assign_project:${employee.id}:${project.id}`,
      verb: 'Assign',
      object: `Assignment · ${employee.full_name}`,
      fields,
      then: 'Counts in capacity and margins',
      warnings,
      execute: { type: 'hr_command', command },
      refresh: { employeeId: employee.id, projectId: project.id },
    };
  }

  fields.push({ label: 'Rationale', value: input.rationale, editable: 'note' });
  const command: Record<string, unknown> = {
    kind: 'update_assignment', assignment_id: current!.id, expected_version: current!.version, allocation_pct: allocation,
    start_date: start, end_date: end, position, status, rationale: input.rationale, pricing_line: line,
  };
  if (unpickedLine) delete command.pricing_line;
  return {
    id: `update_assignment:${employee.id}:${current!.id}`,
    verb: 'Update',
    object: `Assignment · ${employee.full_name}`,
    fields,
    then: 'Counts in capacity and margins',
    warnings,
    execute: { type: 'hr_command', command },
    refresh: { employeeId: employee.id, projectId: project.id },
  };
}
