import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { ClayError, createClaySearch, normalizeDomain } from "../server/market/clay.ts";
import { suggestContact, type CrmContact } from "../server/market/contacts.ts";
import { monthsAgo, syncAccount } from "../server/market/sync.ts";
import { allRows, createSupabaseMarketStore } from "../server/market/store.ts";

// One refresh has a 90-second search budget.
export const config = { maxDuration: 120 };
type Request = { method?: string; query?: Record<string, string | string[] | undefined>; headers: Record<string, string | string[] | undefined>; body: unknown };
type Response = { setHeader(name: string, value: string): void; status(code: number): Response; json(body: unknown): void };
type Deps = { createClient: typeof createClient; fetch?: typeof fetch; now?: () => Date; syncAccount?: typeof syncAccount };
type Ctx = { client: SupabaseClient; deps: Deps; now: Date };

/** `code` is what the screen translates; the message is for logs and other callers. */
class MarketError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const notFound = () => new MarketError(404, "not_found", "Not found.");
function ok<T>({ data, error }: { data: T; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data;
}

const id = z.string().uuid();
const actionSchema = z.discriminatedUnion("action", [
  // secondDomain: left out keeps the saved one, "" removes it.
  z.object({ action: z.literal("watch"), clientId: id, domain: z.string().max(300), secondDomain: z.string().max(300).optional(), watched: z.boolean() }),
  z.object({ action: z.literal("refresh"), clientId: id }),
  z.object({ action: z.literal("link"), personId: id, contactId: id.nullable() }),
  z.object({ action: z.literal("add_contact"), personId: id }),
  z.object({ action: z.literal("set_group"), personId: id, group: z.enum(["decider", "buyer", "none"]).nullable() }),
  z.object({ action: z.literal("confirm_review"), personId: id }),
  z.object({ action: z.literal("remove"), personId: id }),
]);
type Action = z.infer<typeof actionSchema>;
type Input<A extends Action["action"]> = Extract<Action, { action: A }>;

const ACCOUNT = "client_id, domain, second_domain, watched, last_synced_at, last_attempt_at, last_error, truncated, locked_until";
const PERSON = "id, name, title, linkedin_url, role_family, role_group, level, start_month, end_month, status, review_reason, review_ok, manual_group, contact_id, last_seen_at";

async function account({ client, now }: Ctx, clientId: string) {
  const [found, people, moves, contacts] = await Promise.all([
    client.from("market_accounts").select(ACCOUNT).eq("client_id", clientId).maybeSingle(),
    allRows<any>((from, to) => client.from("market_people").select(PERSON).eq("client_id", clientId).order("name").order("id").range(from, to), "read people"),
    allRows<any>((from, to) => client.from("market_moves").select("id, person_id, kind, title, month, market_people!inner(client_id)")
      .eq("market_people.client_id", clientId).gte("month", monthsAgo(now, 12)).order("month", { ascending: false }).order("id").range(from, to), "read moves"),
    allRows<CrmContact>((from, to) => client.from("sales_contacts").select("id, name, linkedin").eq("client_id", clientId).order("id").range(from, to), "read contacts"),
  ]);
  const row = ok(found);
  const linked = new Set(people.map((p) => p.contact_id).filter(Boolean));
  const free = contacts.filter((c) => !linked.has(c.id));
  return {
    configured: Boolean(process.env.CLAY_PUBLIC_API_KEY),
    account: row && { ...row, refreshing: Boolean(row.locked_until && new Date(row.locked_until) > now) },
    people: people.map((p) => ({ ...p, suggested_contact_id: p.contact_id ? null : suggestContact(p, free) })),
    moves: moves.map(({ market_people: _join, ...move }) => move),
  };
}

async function person(client: SupabaseClient, personId: string): Promise<any> {
  const row = ok(await client.from("market_people").select(`${PERSON}, client_id`).eq("id", personId).maybeSingle());
  if (!row) throw notFound();
  return row;
}
async function update(client: SupabaseClient, personId: string, values: Record<string, unknown>) {
  if (!ok(await client.from("market_people").update(values).eq("id", personId).select("id").maybeSingle())) throw notFound();
}

const actions: { [A in Action["action"]]: (ctx: Ctx, input: Input<A>) => Promise<object> } = {
  async watch({ client, now }, { clientId, domain: typed, secondDomain: typedSecond, watched }) {
    const domain = normalizeDomain(typed);
    if (!domain) throw new MarketError(400, "bad_domain", "Enter a web domain, such as example.com.");
    let second: string | null | undefined = typedSecond === undefined ? undefined : typedSecond.trim() ? normalizeDomain(typedSecond) : null;
    if (second === null && typedSecond?.trim()) throw new MarketError(400, "bad_domain", "Enter a web domain, such as example.com.");
    if (second === domain) second = null;
    const current = ok(await client.from("market_accounts").select("domain, second_domain").eq("client_id", clientId).maybeSingle());
    if (!current) {
      ok(await client.from("market_accounts").insert({ client_id: clientId, domain, second_domain: second ?? null, watched }));
      return { saved: true };
    }
    // The second domain only widens the search for the same company: the map stays.
    if (current.domain === domain) {
      ok(await client.from("market_accounts").update({ watched, ...(second !== undefined ? { second_domain: second } : {}) }).eq("client_id", clientId));
      return { saved: true };
    }
    // Hold the refresh lock, so no refresh can write the old company's people meanwhile.
    const at = now.toISOString();
    const held = ok(await client.from("market_accounts").update({ locked_until: new Date(now.getTime() + 60_000).toISOString() })
      .eq("client_id", clientId).or(`locked_until.is.null,locked_until.lt."${at}"`).select("client_id"));
    if (!held?.length) throw new MarketError(409, "refreshing", "A refresh is running.");
    // Another domain is another company: its people do not belong to this map.
    ok(await client.from("market_people").delete().eq("client_id", clientId));
    ok(await client.from("market_accounts").update({ domain, second_domain: second ?? null, watched, last_synced_at: null, last_attempt_at: null, last_error: null, truncated: false, locked_until: null }).eq("client_id", clientId));
    return { saved: true };
  },
  async refresh({ client, deps }, { clientId }) {
    const apiKey = process.env.CLAY_PUBLIC_API_KEY;
    if (!apiKey) throw new MarketError(503, "not_configured", "Add CLAY_PUBLIC_API_KEY on the server.");
    if (!ok(await client.from("market_accounts").select("client_id").eq("client_id", clientId).maybeSingle())) throw notFound();
    const result = await (deps.syncAccount ?? syncAccount)(clientId, {
      store: createSupabaseMarketStore(client), search: createClaySearch({ apiKey, fetch: deps.fetch }).search, now: deps.now ?? (() => new Date()),
    });
    if (result.status === "locked") throw new MarketError(409, "refreshing", "A refresh is running.");
    return result;
  },
  async link({ client }, { personId, contactId }) {
    const target = await person(client, personId);
    if (contactId && !ok(await client.from("sales_contacts").select("id").eq("id", contactId).eq("client_id", target.client_id).maybeSingle())) throw notFound();
    await update(client, personId, { contact_id: contactId });
    return { saved: true };
  },
  async add_contact({ client }, { personId }) {
    const target = await person(client, personId);
    if (target.contact_id) throw new MarketError(409, "already_linked", "This person is already a contact.");
    const contact = ok(await client.from("sales_contacts").insert({
      name: target.name,
      role: target.title.slice(0, 200),
      client_id: target.client_id,
      linkedin: target.linkedin_url.slice(0, 300),
      is_decision_maker: (target.manual_group ?? target.role_group) === "decider",
      in_role_since: target.start_month,
    }).select("id").single());
    await update(client, personId, { contact_id: contact!.id });
    return { contactId: contact!.id };
  },
  async set_group({ client }, { personId, group }) {
    await update(client, personId, { manual_group: group });
    return { saved: true };
  },
  async confirm_review({ client }, { personId }) {
    const target = await person(client, personId);
    await update(client, personId, { review_ok: target.review_reason });
    return { saved: true };
  },
  async remove({ client }, { personId }) {
    if (!ok(await client.rpc("market_remove_person", { p_id: personId }))) throw notFound();
    return { removed: true };
  },
};

export function createMarketHandler(deps: Deps = { createClient }) {
  return async function handler(req: Request, res: Response) {
    res.setHeader("Cache-Control", "no-store");
    const fail = (status: number, code: string, error: string) => res.status(status).json({ code, error });
    if (!["GET", "POST"].includes(req.method || "")) { res.setHeader("Allow", "GET, POST"); return fail(405, "method", "Use GET or POST."); }
    const token = req.headers.authorization;
    if (typeof token !== "string" || !token.startsWith("Bearer ")) return fail(401, "signed_out", "Sign in again.");
    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) return fail(503, "failed", "Supabase is not configured.");
    try {
      const client = deps.createClient(url, key, { accessToken: async () => token.slice(7) });
      const identity = await client.rpc("sync_clerk_profile");
      if (identity.error || !identity.data) return fail(401, "signed_out", "Sign in again.");
      const role = await client.from("user_roles").select("role").eq("user_id", identity.data).single();
      if (role.error || role.data?.role !== "admin") return fail(403, "forbidden", "Admins only.");
      const ctx: Ctx = { client, deps, now: (deps.now ?? (() => new Date()))() };
      if (req.method === "GET") {
        const clientId = id.safeParse(req.query?.client);
        if (!clientId.success) return fail(400, "invalid", "Choose a client.");
        return res.status(200).json(await account(ctx, clientId.data));
      }
      const parsed = actionSchema.safeParse(req.body);
      if (!parsed.success) return fail(400, "invalid", "Invalid request.");
      const run = actions[parsed.data.action] as (ctx: Ctx, input: Action) => Promise<object>;
      return res.status(200).json(await run(ctx, parsed.data));
    } catch (error) {
      if (error instanceof MarketError) return fail(error.status, error.code, error.message);
      if (error instanceof ClayError) return fail(502, error.code, error.message);
      console.error("Account map request failed:", error);
      return fail(502, "failed", "The account map request failed.");
    }
  };
}
export default createMarketHandler();
