import { test } from "node:test";
import assert from "node:assert/strict";
import { ClayError, createClaySearch, normalizeDomain, queriesFor } from "../apps/admin/server/market/clay.ts";

const person = (id, over = {}) => ({
  clay_profile_id: id, name: `P ${id}`, first_name: "P", last_name: String(id), linkedin_url: `https://www.linkedin.com/in/p-${id}/`,
  location: { name: "", city: "", state_or_province: "" },
  matched_experiences: [{ company_domain: "cea.fr", is_current: true, company: "CEA", title: "DSI", location: null, start_date: "2026-01", end_date: "" }], ...over,
});
function server(replies) {
  const calls = [], waits = [];
  const fetch = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    const next = replies.shift();
    if (next instanceof Error) throw next;
    const { status = 200, json = {}, headers = {} } = next;
    return new Response(JSON.stringify(json), { status, headers });
  };
  return { calls, waits, search: createClaySearch({ apiKey: "k", fetch, sleep: async (ms) => { waits.push(ms); } }).search };
}
const created = { json: { search_id: "s1", source_type: "people" } };
const page = (data, has_more = false) => ({ json: { data, has_more, source_type: "people" } });

test("pages until the end with the key in the header", async () => {
  const s = server([created, page([person(1)], true), page([person(2)])]);
  const got = await s.search("q", 1000);
  assert.deepEqual(got.people.map((p) => p.profileId), [1, 2]);
  assert.equal(got.complete, true);
  assert.equal(s.calls[0].url, "https://api.clay.com/public/v0/search/query-mode");
  assert.equal(s.calls[1].url, "https://api.clay.com/public/v0/search/query-mode/s1/run");
  assert.equal(s.calls[0].init.headers["clay-api-key"], "k");
  assert.deepEqual(got.people[0].experiences, [{ domain: "cea.fr", current: true, title: "DSI", start: "2026-01", end: null }]);
});

test("the cap stops the search and reports it incomplete", async () => {
  const s = server([created, page([person(1), person(2)], true)]);
  const got = await s.search("q", 2);
  assert.equal(got.people.length, 2);
  assert.equal(got.complete, false);
  assert.deepEqual(s.calls[1].body, { limit: 2 });
});

test("429 waits for Retry-After and retries the same page", async () => {
  const s = server([created, { status: 429, headers: { "retry-after": "2" } }, page([person(1)])]);
  assert.equal((await s.search("q", 10)).people.length, 1);
  assert.deepEqual(s.waits, [2000]);
});

test("waiting for Clay stops when the time budget ends", async () => {
  const replies = [created.json, null];
  const { search } = createClaySearch({ apiKey: "k", fetch: async () => { const json = replies.shift(); return json ? Response.json(json) : new Response("{}", { status: 429, headers: { "retry-after": "30" } }); } });
  const started = Date.now();
  const budget = new AbortController();
  setTimeout(() => budget.abort(), 50);
  await assert.rejects(search("q", 10, budget.signal), (e) => e.code === "unavailable");
  assert.ok(Date.now() - started < 5000);
});

test("a failed page is never retried, because the iterator only moves forward", async () => {
  for (const failure of [{ status: 500 }, new TypeError("network")]) {
    const s = server([created, failure, page([])]);
    await assert.rejects(s.search("q", 10), (e) => e instanceof ClayError && e.code === "unavailable");
    assert.equal(s.calls.length, 2);
  }
});

test("quota and key errors are told apart", async () => {
  await assert.rejects(server([{ status: 402 }]).search("q", 10), (e) => e.code === "quota");
  await assert.rejects(server([{ status: 401 }]).search("q", 10), (e) => e.code === "auth");
  await assert.rejects(server([{ status: 403 }]).search("q", 10), (e) => e.code === "auth");
});

test("an unexpected answer is an error, not an empty account", async () => {
  await assert.rejects(server([created, { json: { message: "hi" } }]).search("q", 10), (e) => e.code === "unavailable");
  await assert.rejects(server([created, page([], true)]).search("q", 10), (e) => e.code === "unavailable");
});

test("domains are cleaned, and anything that could break out of the query is refused", () => {
  assert.equal(normalizeDomain("https://www.CEA.fr/accueil?x=1"), "cea.fr");
  assert.equal(normalizeDomain(" cea.fr "), "cea.fr");
  for (const bad of ["", "cea", 'cea.fr") or true', "cea fr", "http://"]) assert.equal(normalizeDomain(bad), null, bad);
  const q = queriesFor("cea.fr");
  assert.match(q.current, /filter_to_companies\(\("cea\.fr"\)\)/);
  assert.match(q.departures, /not experiences\.any\(is_current = true and company\.domain = "cea\.fr"\)/);
  assert.match(q.arrivals, /not experiences\.any\(is_current = false and company\.domain = "cea\.fr"\)/);
  assert.throws(() => queriesFor('x") or'));
  assert.throws(() => queriesFor(["cea.fr", 'x") or']));
  assert.throws(() => queriesFor(["a.fr", "b.fr", "c.fr"]));
});

test("two domains search people at either one", () => {
  const q = queriesFor(["cms.law", "cms-fl.com"]);
  assert.match(q.current, /filter_to_companies\(\("cms\.law", "cms-fl\.com"\)\)/);
  assert.match(q.current, /\(company\.domain = "cms\.law" or company\.domain = "cms-fl\.com"\)/);
  assert.match(q.departures, /not experiences\.any\(is_current = true and \(company\.domain = "cms\.law" or company\.domain = "cms-fl\.com"\)\)/);
});
