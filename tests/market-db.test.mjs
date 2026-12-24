// The account map migration on a real Postgres (PGlite). tests/market.sql
// repeats the access checks on the full schema.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const CLIENT = "10000000-0000-4000-8000-000000000001";
const OTHER = "10000000-0000-4000-8000-000000000002";
const row = (id, over = {}) => ({
  clay_profile_id: id, name: `P ${id}`, title: "DSI", linkedin_url: `https://www.linkedin.com/in/p-${id}`, linkedin_key: `k${id}`, role_family: "it",
  role_group: "decider", level: "executive", start_month: "2026-09-01", end_month: null, status: "current", review_reason: null, last_seen_at: "2026-12-17T04:00:00Z", ...over,
});

async function database() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema private; grant usage on schema public, private to anon, authenticated, service_role;
    create function private.is_admin() returns boolean language sql stable as $$ select coalesce(current_setting('test.admin',true),'false') = 'true' $$;
    create table public.sales_clients(id uuid primary key);
    create table public.sales_contacts(id uuid primary key default gen_random_uuid(), client_id uuid);
    insert into public.sales_clients values ('${CLIENT}'),('${OTHER}');
  `);
  for (const file of ["20270110090000_account_map.sql", "20270112090000_account_map_second_domain.sql"]) {
    await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), "utf8"));
  }
  const as = async (role, admin = false) => {
    await db.exec("reset role");
    await db.query("select set_config('test.admin',$1,false)", [String(admin)]);
    await db.exec(`set role ${role}`);
  };
  const sync = (plan, client = CLIENT) => db.query("select public.market_apply_sync($1,$2)", [client, JSON.stringify({ rekey: [], people: [], moves: [], ...plan })]);
  const people = async () => (await db.query("select * from public.market_people order by clay_profile_id, client_id")).rows;
  const moves = async () => (await db.query("select kind, title from public.market_moves")).rows;
  return { db, as, sync, people, moves };
}

test("a rerun adds nothing and keeps the user's choices", async () => {
  const { db, as, sync, people, moves } = await database();
  await as("service_role");
  const plan = { people: [row(1, { review_reason: "same_role" }), row(2)], moves: [{ clay_profile_id: 1, kind: "role_change", title: "DSI", month: "2026-09-01" }] };
  await sync(plan);
  const contact = (await db.query("insert into public.sales_contacts(client_id) values($1) returning id", [CLIENT]).catch(async () => { await db.exec("reset role"); return db.query("insert into public.sales_contacts(client_id) values($1) returning id", [CLIENT]); })).rows[0].id;
  await db.query("update public.market_people set manual_group='none', review_ok='same_role', contact_id=$1 where clay_profile_id=1", [contact]);
  await sync({ people: plan.people.map((p) => ({ ...p, title: "Directeur SI" })), moves: [{ ...plan.moves[0], kind: "arrival" }] });
  const [one, two] = await people();
  assert.deepEqual([one.manual_group, one.review_ok, one.contact_id, one.title], ["none", "same_role", contact, "Directeur SI"]);
  assert.equal(two.review_ok, null);
  assert.equal((await people()).length, 2);
  assert.deepEqual(await moves(), [{ kind: "arrival", title: "DSI" }]);
  await sync({ people: [row(1)] });
  assert.equal((await people())[0].review_ok, null, "a later conflict asks again");
});

test("a corrected reading replaces the wrong move", async () => {
  const { db, sync, people } = await database();
  const move = (kind, month, title = "DSI") => ({ clay_profile_id: 1, kind, title, month });
  const months = async () => (await db.query("select kind, month::text from public.market_moves order by month")).rows.map((m) => `${m.kind} ${m.month}`);
  await sync({ people: [row(1)], moves: [move("arrival", "2026-09-01")] });
  await sync({ people: [row(1)], moves: [move("arrival", "2026-10-01")] });
  assert.deepEqual(await months(), ["arrival 2026-10-01"]);
  await sync({ people: [row(1, { status: "left", end_month: "2026-11-01" })], moves: [move("departure", "2026-11-01")] });
  await sync({ people: [row(1)] });
  assert.deepEqual([await months(), (await people())[0].status], [["arrival 2026-10-01"], "current"]);
  await sync({ people: [row(1)], moves: [move("role_change", "2026-11-01", "CTO")] });
  await sync({ people: [row(1)], moves: [move("role_change", "2026-12-01", "Head of Data")] });
  assert.equal((await months()).length, 3, "two real role changes are both kept");
});

test("a new Clay id keeps the same person", async () => {
  const { sync, people } = await database();
  await sync({ people: [row(1)] });
  const before = (await people())[0].id;
  await sync({ rekey: [{ id: before, clay_profile_id: 9 }], people: [row(9, { linkedin_key: "k1" })] });
  assert.deepEqual((await people()).map((p) => [p.id, p.clay_profile_id]), [[before, 9]]);
});

test("a removed person is deleted everywhere and never comes back", async () => {
  const { db, as, sync, people } = await database();
  await as("authenticated", true);
  await sync({ people: [row(1), row(2)] });
  await sync({ people: [row(1)] }, OTHER);
  const id = (await people())[0].id;
  assert.equal((await db.query("select public.market_remove_person($1) as ok", [id])).rows[0].ok, true);
  assert.deepEqual((await people()).map((p) => p.clay_profile_id), [2]);
  await sync({ people: [row(1), row(8, { linkedin_key: "k1" }), row(2)], moves: [{ clay_profile_id: 1, kind: "arrival", title: "", month: "2026-09-01" }] });
  assert.deepEqual((await people()).map((p) => p.clay_profile_id), [2]);
  assert.equal((await db.query("select public.market_remove_person($1) as ok", [id])).rows[0].ok, false);
});

test("only admins and the service role get in, and bad values are refused", async () => {
  const { db, as, sync, people } = await database();
  await sync({ people: [row(1)] });
  await as("anon");
  await assert.rejects(people(), (e) => e.code === "42501");
  await assert.rejects(sync({}), (e) => e.code === "42501");
  await as("authenticated");
  assert.equal((await people()).length, 0);
  await assert.rejects(sync({ people: [row(2)] }), (e) => e.code === "42501");
  await as("authenticated", true);
  await assert.rejects(db.query("insert into public.market_accounts(client_id,domain) values($1,$2)", [CLIENT, 'x") or']), (e) => e.code === "23514");
  await db.query("insert into public.market_accounts(client_id,domain,second_domain) values($1,'cms.law','cms-fl.com')", [OTHER]);
  for (const bad of ['x") or', "cms.law"]) {
    await assert.rejects(db.query("update public.market_accounts set second_domain = $1 where client_id = $2", [bad, OTHER]), (e) => e.code === "23514", bad);
  }
  await db.query("delete from public.market_accounts where client_id = $1", [OTHER]);
  await assert.rejects(sync({ people: [row(2, { linkedin_url: "javascript:alert(1)" })] }), (e) => e.code === "23514");
});
