import { test } from "node:test";
import assert from "node:assert/strict";
import { createMarketHandler } from "../apps/admin/api/market.ts";
import { createMarketCronHandler } from "../apps/admin/api/market-cron.ts";
import { suggestContact } from "../apps/admin/server/market/contacts.ts";
import { ClayError } from "../apps/admin/server/market/clay.ts";

process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_PUBLISHABLE_KEY = "test-public-key";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key";
process.env.CRON_SECRET = "cron-secret";
process.env.CLAY_PUBLIC_API_KEY = "clay-key";

const C1 = "10000000-0000-4000-8000-000000000001", C2 = "10000000-0000-4000-8000-000000000002";
const P1 = "20000000-0000-4000-8000-000000000001", K1 = "30000000-0000-4000-8000-000000000001", K2 = "30000000-0000-4000-8000-000000000002";

function fixture({ role = "admin", extra = {}, sync } = {}) {
  const tables = {
    user_roles: [{ user_id: "u", role }],
    market_accounts: [{ client_id: C1, domain: "cea.fr", watched: true, locked_until: null, last_synced_at: "2026-12-10T04:00:00Z" }],
    market_people: [{ id: P1, client_id: C1, name: "Ada One", title: "DSI", linkedin_url: "https://www.linkedin.com/in/ada-one", role_group: "decider", manual_group: null, contact_id: null, review_reason: "same_role", start_month: "2024-01-01" }],
    market_moves: [],
    sales_contacts: [{ id: K1, client_id: C1, name: "A. One", linkedin: "https://fr.linkedin.com/in/Ada-One/" }, { id: K2, client_id: C2, name: "Other", linkedin: "" }],
    ...extra,
  };
  const rpcs = [];
  const client = {
    rpc: async (name, args) => { rpcs.push([name, args]); return { data: name === "sync_clerk_profile" ? "u" : args.p_id === P1, error: null }; },
    from(table) {
      const filters = [];
      let mode = "select", payload, single = false, range = null;
      const q = {
        select: () => q, order: () => q, range: (a, b) => { range = [a, b]; return q; },
        eq: (c, v) => { if (!c.includes(".")) filters.push((r) => r[c] === v); return q; },
        gte: (c, v) => { filters.push((r) => r[c] >= v); return q; },
        or: (s) => { const at = /lt\."(.+)"/.exec(s)[1]; filters.push((r) => !r.locked_until || r.locked_until < at); return q; },
        insert: (v) => { mode = "insert"; payload = v; return q; }, update: (v) => { mode = "update"; payload = v; return q; }, delete: () => { mode = "delete"; return q; },
        single: () => { single = true; return q; }, maybeSingle: () => { single = true; return q; },
        then(resolve) {
          const all = (tables[table] ??= []);
          let rows = all.filter((r) => filters.every((f) => f(r)));
          if (mode === "insert") { rows = [{ id: "40000000-0000-4000-8000-000000000001", ...payload }]; all.push(rows[0]); }
          if (mode === "update") for (const r of rows) Object.assign(r, payload);
          if (mode === "delete") tables[table] = all.filter((r) => !rows.includes(r));
          if (range) rows = rows.slice(range[0], range[1] + 1);
          resolve({ data: single ? rows[0] ?? null : rows, error: null });
        },
      };
      return q;
    },
  };
  const now = () => new Date("2026-12-17T10:00:00Z");
  const handler = createMarketHandler({ createClient: () => client, now, syncAccount: sync });
  const call = async (h, req) => {
    const res = { code: 0, setHeader() {}, status(c) { this.code = c; return this; }, json(b) { this.body = b; } };
    await h({ method: "GET", headers: { authorization: "Bearer t" }, query: {}, ...req }, res);
    return res;
  };
  return { tables, rpcs, client, now, call, get: (id = C1) => call(handler, { query: { client: id } }), post: (body) => call(handler, { method: "POST", body }), handler };
}

test("only signed-in admins get in", async () => {
  const f = fixture({ role: "member" });
  assert.equal((await f.get()).code, 403);
  assert.equal((await f.post({ action: "remove", personId: P1 })).code, 403);
  assert.equal((await f.call(f.handler, { headers: {} })).code, 401);
  assert.equal((await f.call(f.handler, { method: "PUT" })).code, 405);
  assert.equal(f.rpcs.some(([n]) => n === "market_remove_person"), false);
});

test("reads the account with a suggested contact, and nothing for an unwatched client", async () => {
  const f = fixture();
  const { body } = await f.get();
  assert.deepEqual([body.configured, body.account.domain, body.account.refreshing, body.people[0].suggested_contact_id], [true, "cea.fr", false, K1]);
  assert.equal((await f.get(C2)).body.account, null);
  assert.equal((await f.get("nope")).code, 400);
});

test("moves older than 12 months are not shown", async () => {
  const f = fixture({ extra: { market_moves: [{ id: "a", month: "2025-11-01" }, { id: "b", month: "2025-12-01" }] } });
  assert.deepEqual((await f.get()).body.moves.map((m) => m.id), ["b"]);
});

test("watching cleans the domain, and a new domain starts an empty map", async () => {
  const f = fixture();
  assert.equal((await f.post({ action: "watch", clientId: C2, domain: "https://www.ACME.fr/x", watched: true })).code, 200);
  assert.equal(f.tables.market_accounts[1].domain, "acme.fr");
  assert.deepEqual((await f.post({ action: "watch", clientId: C2, domain: 'x") or', watched: true })).body.code, "bad_domain");
  await f.post({ action: "watch", clientId: C1, domain: "cea.fr", watched: false });
  assert.deepEqual([f.tables.market_accounts[0].watched, f.tables.market_people.length], [false, 1]);
  f.tables.market_accounts[0].locked_until = "2026-12-17T10:04:00.000Z";
  assert.equal((await f.post({ action: "watch", clientId: C1, domain: "cea.com", watched: true })).body.code, "refreshing");
  assert.equal(f.tables.market_people.length, 1);
  f.tables.market_accounts[0].locked_until = null;
  await f.post({ action: "watch", clientId: C1, domain: "cea.com", watched: true });
  assert.equal(f.tables.market_accounts[0].locked_until, null);
  assert.deepEqual([f.tables.market_people.length, f.tables.market_accounts[0].last_synced_at], [0, null]);
});

test("a second domain widens the search without clearing the map", async () => {
  const f = fixture();
  assert.equal((await f.post({ action: "watch", clientId: C1, domain: "cea.fr", secondDomain: "https://www.CEA-Group.com/", watched: true })).code, 200);
  assert.deepEqual([f.tables.market_accounts[0].second_domain, f.tables.market_people.length], ["cea-group.com", 1]);
  assert.equal((await f.get()).body.account.second_domain, "cea-group.com");
  await f.post({ action: "watch", clientId: C1, domain: "cea.fr", watched: false });
  assert.equal(f.tables.market_accounts[0].second_domain, "cea-group.com");
  assert.equal((await f.post({ action: "watch", clientId: C1, domain: "cea.fr", secondDomain: "not a domain", watched: true })).body.code, "bad_domain");
  await f.post({ action: "watch", clientId: C1, domain: "cea.fr", secondDomain: "CEA.fr", watched: true });
  assert.equal(f.tables.market_accounts[0].second_domain, null);
  await f.post({ action: "watch", clientId: C1, domain: "cea.fr", secondDomain: "cea-group.com", watched: true });
  await f.post({ action: "watch", clientId: C1, domain: "acme.fr", watched: true });
  assert.deepEqual([f.tables.market_accounts[0].second_domain, f.tables.market_people.length], [null, 0]);
  await f.post({ action: "watch", clientId: C2, domain: "cms.law", secondDomain: "cms-fl.com", watched: true });
  assert.equal(f.tables.market_accounts[1].second_domain, "cms-fl.com");
});

test("a contact from another client cannot be linked", async () => {
  const f = fixture();
  assert.equal((await f.post({ action: "link", personId: P1, contactId: K2 })).code, 404);
  assert.equal((await f.post({ action: "link", personId: P1, contactId: K1 })).code, 200);
  assert.equal(f.tables.market_people[0].contact_id, K1);
});

test("adding a contact copies the role and links it once", async () => {
  const f = fixture();
  assert.equal((await f.post({ action: "add_contact", personId: P1 })).code, 200);
  const made = f.tables.sales_contacts.at(-1);
  assert.deepEqual([made.name, made.role, made.client_id, made.is_decision_maker, made.in_role_since, f.tables.market_people[0].contact_id], ["Ada One", "DSI", C1, true, "2024-01-01", made.id]);
  assert.equal((await f.post({ action: "add_contact", personId: P1 })).body.code, "already_linked");
});

test("group, review and removal", async () => {
  const f = fixture();
  await f.post({ action: "set_group", personId: P1, group: "none" });
  await f.post({ action: "confirm_review", personId: P1 });
  assert.deepEqual([f.tables.market_people[0].manual_group, f.tables.market_people[0].review_ok], ["none", "same_role"]);
  assert.equal((await f.post({ action: "remove", personId: P1 })).code, 200);
  assert.equal((await f.post({ action: "remove", personId: K1 })).code, 404);
  assert.equal((await f.post({ action: "set_group", personId: P1, group: "boss" })).code, 400);
});

test("refresh explains why it could not run", async () => {
  const run = async (sync, id = C1) => { const r = await fixture({ sync }).post({ action: "refresh", clientId: id }); return [r.code, r.body.code]; };
  assert.deepEqual(await run(async () => ({ status: "ok", people: 1, moves: 0, truncated: false })), [200, undefined]);
  assert.deepEqual(await run(async () => ({ status: "locked" })), [409, "refreshing"]);
  assert.deepEqual(await run(async () => { throw new ClayError("quota", "x"); }), [502, "quota"]);
  assert.deepEqual(await run(async () => assert.fail("ran"), C2), [404, "not_found"]);
  delete process.env.CLAY_PUBLIC_API_KEY;
  assert.deepEqual(await run(async () => assert.fail("ran")), [503, "not_configured"]);
  process.env.CLAY_PUBLIC_API_KEY = "clay-key";
});

test("the cron needs its secret and its keys", async () => {
  const f = fixture();
  let runs = 0;
  const cron = createMarketCronHandler({ createClient: () => f.client, now: f.now, runMarketCycle: async () => { runs++; return { refreshed: 1, failed: 0, stopped: null }; } });
  const go = (authorization, method = "GET") => f.call(cron, { method, headers: { authorization } });
  assert.equal((await go("Bearer wrong-secret")).code, 401);
  assert.equal((await go(undefined)).code, 401);
  assert.equal((await go("Bearer cron-secret", "POST")).code, 405);
  delete process.env.CLAY_PUBLIC_API_KEY;
  assert.equal((await go("Bearer cron-secret")).code, 503);
  process.env.CLAY_PUBLIC_API_KEY = "clay-key";
  assert.equal(runs, 0);
  assert.deepEqual((await go("Bearer cron-secret")).body, { refreshed: 1, failed: 0, stopped: null });
});

test("contacts match by LinkedIn first, then by one exact name", () => {
  const ada = { name: "Zoé One", linkedin_url: "https://www.linkedin.com/in/zoe" };
  const c = (id, name, linkedin = "") => ({ id, name, linkedin });
  assert.equal(suggestContact(ada, [c("a", "ZOE  one"), c("b", "X", "https://linkedin.com/in/zoe/")]), "b");
  assert.equal(suggestContact(ada, [c("a", "ZOE  one")]), "a");
  assert.equal(suggestContact(ada, [c("a", "Zoé One"), c("b", "Zoé One")]), null);
  assert.equal(suggestContact(ada, [c("a", "Zoé One", "https://linkedin.com/in/another-zoe")]), null);
});
