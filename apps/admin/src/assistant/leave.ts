import { accruesLeave, dayHalves, freelanceStatusLabels, monthDays, setDayPart, sortEntries, statusLabels, withinEmployment, type Employee, type Entry, type Part, type Snapshot } from '../cra/domain.ts';
import type { Proposal } from './proposal.ts';

type LeaveStatus = 'paid_leave' | 'rtt' | 'unpaid_leave';
const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const balanceKind = { paid_leave: 'cp', rtt: 'rtt', unpaid_leave: null } as const;

const monthLabel = (month: string) => `${monthNames[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`;
const dayLabel = (day: string) => `${Number(day.slice(8))} ${shortMonths[Number(day.slice(5, 7)) - 1]}`;
const num = (value: number) => String(Math.round(value * 100) / 100);
const plural = (value: number) => `${num(value)} ${value === 1 ? 'day' : 'days'}`;

export function buildLeaveProposals(input: {
  employee: { id: string; full_name: string; contract_type: string | null; start_date: string; end_date: string | null };
  status: LeaveStatus;
  from: string;
  to: string;
  part?: Part;
  months: Record<string, Snapshot>;
  projects: Record<string, string>;
  balances: { kind: 'cp' | 'rtt'; available: number }[];
}): Proposal[] | { error: string } {
  const { employee, status, from, to, months, projects, balances } = input;
  const freelance = employee.contract_type === 'Freelance';
  if (!accruesLeave(employee) && status !== 'unpaid_leave') {
    return { error: freelance ? 'Freelancers only take Absence (unpaid).' : 'This contract has no CP or RTT balance; only unpaid leave is available.' };
  }
  if (from > to) return { error: 'The start date is after the end date.' };
  const part: Part = from === to ? input.part ?? 'full' : 'full';
  const weight = part === 'full' ? 1 : 0.5;

  const range: string[] = [];
  for (let month = from.slice(0, 7); month <= to.slice(0, 7);) {
    range.push(month);
    month = Number(month.slice(5)) === 12 ? `${Number(month.slice(0, 4)) + 1}-01` : `${month.slice(0, 5)}${String(Number(month.slice(5)) + 1).padStart(2, '0')}`;
  }
  const working = range.flatMap(month => monthDays(month).filter(d => d.day >= from && d.day <= to && !d.weekend && !d.holiday).map(d => d.day));
  if (!working.length) return { error: 'No working days in that range.' };
  const employed = working.filter(day => withinEmployment(employee as Employee, day));
  if (!employed.length) return { error: `Outside ${employee.full_name}'s employment (${dayLabel(employee.start_date)} ${employee.start_date.slice(0, 4)}${employee.end_date ? ` – ${dayLabel(employee.end_date)} ${employee.end_date.slice(0, 4)}` : ' onwards'}).` };
  const skipped = working.length - employed.length;

  const kind = balanceKind[status];
  let available = kind ? balances.find(balance => balance.kind === kind)?.available ?? 0 : 0;
  const typeLabel = (freelance ? freelanceStatusLabels : statusLabels)[status];
  const proposals: Proposal[] = [];
  for (const month of range) {
    const days = employed.filter(day => day.startsWith(month));
    if (!days.length) continue;
    const snapshot = months[month];
    if (!snapshot) return { error: `The CRA for ${monthLabel(month)} was not loaded.` };

    let entries: Entry[] = snapshot.entries;
    const replaced = new Map<string, number>();
    for (const day of days) {
      const halves = dayHalves(entries, day);
      for (const half of ['am', 'pm'] as const) {
        if (part !== 'full' && part !== half) continue;
        const value = halves[half];
        if (value.startsWith('project:')) replaced.set(value.slice(8), (replaced.get(value.slice(8)) ?? 0) + 0.5);
      }
      entries = setDayPart(entries, day, part, status);
    }

    const total = days.length * weight;
    const warnings: string[] = [];
    for (const [projectId, count] of replaced) warnings.push(`Replaces ${plural(count)} on ${projects[projectId] ?? 'a client project'}`);
    if (snapshot.invoiced) warnings.push(`${monthLabel(month)} is already invoiced.`);
    if (skipped && month === range[0]) warnings.push(`Skips ${plural(skipped)} outside employment.`);
    let then = 'Counts in CRA and margins';
    if (kind) {
      const after = available - total;
      then = `Balance ${kind.toUpperCase()} ${num(available)} → ${num(after)}`;
      if (after < 0) warnings.push(`Balance goes negative (−${num(-after)})`);
      available = after;
    }
    const first = days[0], last = days[days.length - 1];
    proposals.push({
      id: `leave:${employee.id}:${month}`,
      verb: 'Add leave',
      object: `Leave · ${employee.full_name}`,
      fields: [
        { label: 'Employee', value: employee.full_name },
        { label: 'Type', value: typeLabel },
        { label: 'Days', value: `${first === last ? dayLabel(first) : `${dayLabel(first)} – ${dayLabel(last)}`} · ${plural(total)}${part === 'full' ? '' : ` (${part.toUpperCase()})`}` },
        { label: 'Month', value: monthLabel(month) },
      ],
      then,
      warnings,
      execute: { type: 'cra_save_month', employeeId: employee.id, month, version: snapshot.version, entries: sortEntries(entries) },
      refresh: { employeeId: employee.id },
    });
  }
  return proposals;
}
