import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { snapshotSchema, type Snapshot } from "../../src/cra/domain.ts";

/**
 * Server-side reads for the assistant. Every call runs with the caller's
 * token, so RLS decides what comes back; the schemas below only keep the
 * fields the assistant needs (zod strips the rest).
 */
const personSchema = z.object({
  id: z.string(), full_name: z.string(), email: z.string().catch(""), phone: z.string().catch(""),
  headline: z.string().catch(""), location: z.string().catch(""), skills: z.string().catch(""),
  languages: z.string().catch(""), notes: z.string().catch(""),
});
const employeeSchema = z.object({
  id: z.string(), person_id: z.string(), matricule: z.string().catch(""), role: z.string(),
  contract_type: z.string().nullable().catch(null), manager_email: z.string().catch(""),
  start_date: z.string(), end_date: z.string().nullable(), status: z.string(),
  probation_status: z.string().catch(""), version: z.number(),
});
const salarySchema = z.object({
  id: z.string(), employee_id: z.string(), rate_kind: z.string().catch("monthly"),
  salary_monthly: z.number().nullable().catch(null), daily_rate: z.number().nullable().catch(null),
  start_date: z.string(), end_date: z.string().nullable(), rationale: z.string().catch(""),
});
const assignmentSchema = z.object({
  id: z.string(), version: z.number(), employee_id: z.string(), project_id: z.string(), position: z.string(),
  pricing_line: z.string().default(""), allocation_pct: z.number(), start_date: z.string(),
  end_date: z.string().nullable(), status: z.string(),
});
const projectSchema = z.object({
  id: z.string(), title: z.string(), client_id: z.string().nullable().catch(null), status: z.string(),
  start_date: z.string().nullable(), end_date: z.string().nullable(), tjm_profiles: z.unknown().default(null),
});
const workspaceSchema = z.object({
  people: z.array(personSchema),
  employees: z.array(employeeSchema),
  salaries: z.array(salarySchema).default([]),
  assignments: z.array(assignmentSchema),
  projects: z.array(projectSchema),
  clients: z.array(z.object({ id: z.string(), name: z.string() })).default([]),
});
export type Workspace = z.infer<typeof workspaceSchema>;
export type WorkspacePerson = Workspace["people"][number];
export type WorkspaceEmployee = Workspace["employees"][number];

const balanceSchema = z.object({ employee_id: z.string(), kind: z.enum(["cp", "rtt"]), accrued: z.number(), consumed: z.number(), available: z.number() });
export type Balance = z.infer<typeof balanceSchema>;

export async function loadWorkspace(client: SupabaseClient): Promise<Workspace> {
  const result = await client.rpc("hr_workspace_snapshot");
  if (result.error) throw new Error("HR records could not be loaded.");
  return workspaceSchema.parse(result.data);
}

export async function loadBalances(client: SupabaseClient, employeeId: string): Promise<Balance[]> {
  const result = await client.rpc("employee_leave_balances");
  if (result.error) throw new Error("Leave balances could not be loaded.");
  return z.array(balanceSchema).parse(result.data ?? []).filter(b => b.employee_id === employeeId);
}

/** `month` is `YYYY-MM`; the RPC takes the first day of the month. */
export async function loadCraMonth(client: SupabaseClient, employeeId: string, month: string): Promise<Snapshot> {
  const result = await client.rpc("cra_month_snapshot", { target_employee: employeeId, target_month: `${month}-01` });
  if (result.error) throw new Error(`The CRA for ${month} could not be loaded.`);
  return snapshotSchema.parse(result.data);
}

export type ProjectRow = { id: string; title: string; client: string; status: string; start_date: string | null; end_date: string | null; tjm_profiles: unknown };

export async function loadSalesProjects(client: SupabaseClient): Promise<ProjectRow[]> {
  const projects = await client.from("sales_projects").select("id,title,start_date,end_date,tjm_profiles,status,client_id");
  if (projects.error) throw new Error("Projects could not be loaded.");
  const rows = z.array(projectSchema).parse(projects.data ?? []);
  const ids = [...new Set(rows.map(p => p.client_id).filter((id): id is string => Boolean(id)))];
  const names = new Map<string, string>();
  if (ids.length) {
    const clients = await client.from("sales_clients").select("id,name").in("id", ids);
    if (clients.error) throw new Error("Clients could not be loaded.");
    for (const c of z.array(z.object({ id: z.string(), name: z.string() })).parse(clients.data ?? [])) names.set(c.id, c.name);
  }
  return rows.map(({ client_id, ...p }) => ({ ...p, client: (client_id && names.get(client_id)) || "" }));
}

export type EmploymentOption = { employee_id: string; role: string; contract_type: string | null; status: string; start_date: string; end_date: string | null };
export type ResolvedEmployment =
  | { person: WorkspacePerson; employee: WorkspaceEmployee; workspace: Workspace }
  | { error: string; options?: EmploymentOption[] };

const option = (e: WorkspaceEmployee): EmploymentOption => ({ employee_id: e.id, role: e.role, contract_type: e.contract_type, status: e.status, start_date: e.start_date, end_date: e.end_date });

/**
 * Person → employment: the one active employment, else the most recent one.
 * Several active employments are ambiguous — the assistant must ask, then
 * call again with the chosen `employee_id`.
 */
export async function resolveEmployment(
  client: SupabaseClient,
  personId: string,
  options: { employee_id?: string; workspace?: Workspace } = {},
): Promise<ResolvedEmployment> {
  const workspace = options.workspace ?? await loadWorkspace(client);
  const person = workspace.people.find(p => p.id === personId);
  if (!person) return { error: "No such person, or you cannot see them." };
  const employments = workspace.employees.filter(e => e.person_id === personId);
  if (!employments.length) return { error: `${person.full_name} has no employment.` };
  if (options.employee_id) {
    const chosen = employments.find(e => e.id === options.employee_id);
    return chosen ? { person, employee: chosen, workspace } : { error: `That employment does not belong to ${person.full_name}.`, options: employments.map(option) };
  }
  const active = employments.filter(e => e.status === "active");
  if (active.length > 1) return { error: "Several active employments — ask which one.", options: active.map(option) };
  const employee = active[0] ?? [...employments].sort((a, b) => b.start_date.localeCompare(a.start_date))[0];
  return { person, employee, workspace };
}
