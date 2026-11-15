import type { SupabaseClient } from "@supabase/supabase-js";
import { tool, type ToolSet } from "ai";
import { z } from "zod";
import { accruesLeave, listMonths, monthSchema, partSchema } from "../../src/cra/domain.ts";
import { storedPricingLines } from "../../src/sales/pricing-lines.ts";
import { buildLeaveProposals } from "../../src/assistant/leave.ts";
import { buildAssignmentProposal } from "../../src/assistant/staffing.ts";
import { loadBalances, loadCraMonth, loadSalesProjects, loadWorkspace, resolveEmployment, type Workspace } from "./reads.ts";

/**
 * The assistant's tools. Reads return compact JSON; the two propose tools
 * re-read current state and return proposal cards — they never call a write
 * RPC. Writes only happen in the browser when the user approves a card.
 */
const MAX_RESULTS = 10;
const MAX_LEAVE_MONTHS = 12;
const date = z.iso.date();
const personRef = {
  person_id: z.string().describe("The person's id (from a mention or search_employees)."),
  employee_id: z.string().optional().describe("Only when the person has several active employments and the user picked one."),
};

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const matches = (query: string, ...fields: (string | null | undefined)[]) => {
  const haystack = fold(fields.filter(Boolean).join(" "));
  return fold(query).split(/\s+/).filter(Boolean).every(token => haystack.includes(token));
};
const today = () => new Date().toISOString().slice(0, 10);
const covers = (a: { start_date: string; end_date: string | null }, day: string) => a.start_date <= day && (a.end_date ?? "9999-12-31") >= day;
// hr_command counts these toward the 100% cap.
const CONSUMES_CAPACITY = ["reserved", "confirmed", "active", "completed"];

/** Tool failures go back to the model as data it can explain, not as a crash. */
async function guarded<T>(run: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await run();
  } catch (failure) {
    return { error: failure instanceof z.ZodError ? "The records came back in an unexpected shape." : failure instanceof Error ? failure.message : "The lookup failed." };
  }
}

function employmentsOf(workspace: Workspace, personId: string) {
  return workspace.employees.filter(e => e.person_id === personId).map(e => ({ employee_id: e.id, role: e.role, contract_type: e.contract_type, status: e.status, start_date: e.start_date, end_date: e.end_date }));
}

export function createTools(client: SupabaseClient): ToolSet {
  return {
    search_employees: tool({
      description: "Find employees by name, role, headline or skills. Returns people with their employments.",
      inputSchema: z.object({ query: z.string().min(1) }),
      execute: ({ query }) => guarded(async () => {
        const workspace = await loadWorkspace(client);
        const withJobs = new Set(workspace.employees.map(e => e.person_id));
        return workspace.people
          .filter(p => withJobs.has(p.id))
          .filter(p => matches(query, p.full_name, p.headline, p.skills, ...workspace.employees.filter(e => e.person_id === p.id).map(e => e.role)))
          .slice(0, MAX_RESULTS)
          .map(p => ({ person_id: p.id, full_name: p.full_name, headline: p.headline, employments: employmentsOf(workspace, p.id) }));
      }),
    }),

    get_employee: tool({
      description: "The person's record, the resolved employment (contract, dates, status) and its salary history.",
      inputSchema: z.object(personRef),
      execute: ({ person_id, employee_id }) => guarded(async () => {
        const found = await resolveEmployment(client, person_id, { employee_id });
        if ("error" in found) return found;
        const { person, employee, workspace } = found;
        return {
          person, employment: employee,
          salaries: workspace.salaries.filter(s => s.employee_id === employee.id),
          other_employments: employmentsOf(workspace, person.id).filter(e => e.employee_id !== employee.id),
        };
      }),
    }),

    get_leave_balances: tool({
      description: "CP and RTT balances (accrued, consumed, available days) of the person's employment.",
      inputSchema: z.object(personRef),
      execute: ({ person_id, employee_id }) => guarded(async () => {
        const found = await resolveEmployment(client, person_id, { employee_id });
        if ("error" in found) return found;
        const { person, employee } = found;
        if (!accruesLeave(employee)) return { employee_id: employee.id, full_name: person.full_name, accrues_leave: false, balances: [] };
        const balances = await loadBalances(client, employee.id);
        return { employee_id: employee.id, full_name: person.full_name, accrues_leave: true, balances: balances.map(({ employee_id: _, ...b }) => b) };
      }),
    }),

    get_cra_month: tool({
      description: "The person's CRA (timesheet) for one month: entries per day and half-day, totals, version and whether it is invoiced.",
      inputSchema: z.object({ ...personRef, month: monthSchema.describe("YYYY-MM") }),
      execute: ({ person_id, employee_id, month }) => guarded(async () => {
        const found = await resolveEmployment(client, person_id, { employee_id });
        if ("error" in found) return found;
        const { employee, workspace } = found;
        const snapshot = await loadCraMonth(client, employee.id, month);
        const titles = new Map(workspace.projects.map(p => [p.id, p.title]));
        const totals: Record<string, number> = {};
        const entries = snapshot.entries.map(e => {
          const label = e.status === "client_project" ? `client_project: ${titles.get(e.project_id) ?? e.project_id}` : e.status;
          totals[label] = (totals[label] ?? 0) + (e.part === "full" ? 1 : 0.5);
          return { day: e.day, part: e.part, status: e.status, project: e.status === "client_project" ? titles.get(e.project_id) ?? e.project_id : null };
        });
        return { employee_id: employee.id, month, version: snapshot.version, invoiced: snapshot.invoiced, totals, entries };
      }),
    }),

    get_assignments: tool({
      description: "The employment's project assignments (with ids, versions and pricing lines) and its allocation load today.",
      inputSchema: z.object(personRef),
      execute: ({ person_id, employee_id }) => guarded(async () => {
        const found = await resolveEmployment(client, person_id, { employee_id });
        if ("error" in found) return found;
        const { employee, workspace } = found;
        const titles = new Map(workspace.projects.map(p => [p.id, p.title]));
        const mine = workspace.assignments.filter(a => a.employee_id === employee.id);
        const day = today();
        const load = mine.filter(a => CONSUMES_CAPACITY.includes(a.status) && covers(a, day)).reduce((sum, a) => sum + a.allocation_pct, 0);
        return {
          employee_id: employee.id, today: day, allocation_today_pct: load, free_today_pct: Math.max(0, 100 - load),
          assignments: mine.map(a => ({ ...a, project: titles.get(a.project_id) ?? "" })),
        };
      }),
    }),

    search_projects: tool({
      description: "Find projects by title or client. Returns dates, status and pricing lines.",
      inputSchema: z.object({ query: z.string().min(1) }),
      execute: ({ query }) => guarded(async () => {
        const projects = await loadSalesProjects(client);
        return projects
          .filter(p => matches(query, p.title, p.client))
          .slice(0, MAX_RESULTS)
          .map(({ tjm_profiles, ...p }) => ({ ...p, pricing_lines: storedPricingLines(tjm_profiles).map(l => ({ name: l.name, tjm: l.tjm })) }));
      }),
    }),

    propose_leave: tool({
      description: "Prepare leave cards (one per month) for the user to approve. Writes nothing. Dates are inclusive; only working days count.",
      inputSchema: z.object({
        ...personRef,
        status: z.enum(["paid_leave", "rtt", "unpaid_leave"]).describe("paid_leave = CP, rtt = RTT, unpaid_leave = unpaid / Absence for freelancers."),
        from: date, to: date,
        part: partSchema.optional().describe("Half day (am/pm) — only when from equals to."),
      }),
      execute: ({ person_id, employee_id, status, from, to, part }) => guarded(async () => {
        if (from > to) return { error: "The start date is after the end date." };
        const found = await resolveEmployment(client, person_id, { employee_id });
        if ("error" in found) return found;
        const { person, employee, workspace } = found;
        const range = listMonths(from.slice(0, 7), to.slice(0, 7));
        if (range.length > MAX_LEAVE_MONTHS) return { error: `Keep a leave request within ${MAX_LEAVE_MONTHS} months.` };
        const snapshots = await Promise.all(range.map(month => loadCraMonth(client, employee.id, month)));
        const balances = accruesLeave(employee) ? await loadBalances(client, employee.id) : [];
        return buildLeaveProposals({
          employee: { id: employee.id, full_name: person.full_name, contract_type: employee.contract_type, start_date: employee.start_date, end_date: employee.end_date },
          status, from, to, part,
          months: Object.fromEntries(range.map((month, i) => [month, snapshots[i]])),
          projects: Object.fromEntries(workspace.projects.map(p => [p.id, p.title])),
          balances,
        });
      }),
    }),

    propose_assignment: tool({
      description: "Prepare a staffing card for the user to approve. Writes nothing. assign: new confirmed assignment (project_id, allocation_pct, start_date, end_date). update: change an existing assignment (assignment_id, rationale, changed fields). end: end an assignment (assignment_id, end_date, rationale). Draft the rationale yourself.",
      inputSchema: z.object({
        action: z.enum(["assign", "update", "end"]),
        ...personRef,
        project_id: z.string().optional().describe("assign only."),
        assignment_id: z.string().optional().describe("update and end (from get_assignments)."),
        allocation_pct: z.number().int().min(1).max(100).optional(),
        start_date: date.optional(),
        end_date: date.nullable().optional().describe("null = open-ended."),
        position: z.string().optional(),
        pricing_line: z.string().optional().describe("The project's pricing line name."),
        rationale: z.string().optional().describe("update and end: why, drafted by you; the user can edit it."),
      }),
      execute: input => guarded(async () => {
        const workspace = await loadWorkspace(client);
        const current = input.action !== "assign" && input.assignment_id ? workspace.assignments.find(a => a.id === input.assignment_id) : undefined;
        if (input.action !== "assign" && !current) return { error: "Name the assignment to change (assignment_id from get_assignments)." };
        const found = await resolveEmployment(client, input.person_id, { employee_id: current?.employee_id ?? input.employee_id, workspace });
        if ("error" in found) return found;
        const { person, employee } = found;
        const project = workspace.projects.find(p => p.id === (current?.project_id ?? input.project_id));
        if (!project) return { error: "No such project, or it cannot be staffed." };
        const emp = { id: employee.id, full_name: person.full_name, role: employee.role, start_date: employee.start_date, end_date: employee.end_date, status: employee.status };
        // Both sides' assignments, tagged with employee_id so other people's load is not counted as this employee's.
        const others = workspace.assignments.filter(a => (a.employee_id === employee.id || a.project_id === project.id) && a.status !== "cancelled");
        if (input.action === "assign") {
          if (input.allocation_pct === undefined || !input.start_date) return { error: "An assignment needs allocation_pct and start_date." };
          return buildAssignmentProposal({ action: "assign", employee: emp, project, allocation_pct: input.allocation_pct, start_date: input.start_date, end_date: input.end_date ?? null, position: input.position, pricing_line: input.pricing_line }, others);
        }
        if (!input.rationale?.trim()) return { error: "Draft a rationale for this change." };
        if (input.action === "end") {
          if (!input.end_date) return { error: "Ending needs an end_date." };
          return buildAssignmentProposal({ action: "end", employee: emp, project, assignment: current!, end_date: input.end_date, rationale: input.rationale }, others);
        }
        return buildAssignmentProposal({ action: "update", employee: emp, project, assignment: current!, allocation_pct: input.allocation_pct, start_date: input.start_date, end_date: input.end_date, rationale: input.rationale, pricing_line: input.pricing_line }, others);
      }),
    }),
  };
}
