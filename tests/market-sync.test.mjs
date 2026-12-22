import { test } from "node:test";
import assert from "node:assert/strict";
import { linkedinKey, linkedinUrl, planSync, runMarketCycle, syncAccount } from "../apps/admin/server/market/sync.ts";
import { ClayError } from "../apps/admin/server/market/clay.ts";

const now = new Date("2026-12-17T04:00:00Z");
const url = (slug) => `https://www.linkedin.com/in/${slug}/`;
const post = (title, { current = true, start = "2020-01", end = null, domain = "cea.fr" } = {}) => ({ domain, current, title, start, end });
const person = (profileId, name, ...experiences) => ({ profileId, name, linkedinUrl: url(`p-${profileId}`), experiences });
const list = (people = [], complete = true) => ({ people, complete });
const plan = ({ current = list(), departures = list(), arrivals = list(), stored = [] }) =>
  planSync({ domains: ["cea.fr"], fetched: { current, departures, arrivals }, stored, now });
const store = (p, over = {}) => ({ ...plan({ current: list([p]) }).people[0], id: `row-${p.profileId}`, ...over });
const dsi = person(1, "Ada One", post("DSI"));

test("keeps deciders and buyers of this company only", () => {
  const got = plan({ current: list([
    dsi, person(2, "Bo Two", post("Acheteur")), person(3, "Cy Three", post("Chef de projet informatique")),
    person(4, "Di Four", post("DSI", { domain: "other.fr" })), person(5, "Ed Five", post("Ingénieur"), post("Head of Data", { start: "2019-01" })),
  ]) });
  assert.deepEqual(got.people.map((p) => [p.clay_profile_id, p.role_group, p.title]), [[1, "decider", "DSI"], [2, "buyer", "Acheteur"], [5, "decider", "Head of Data"]]);
});

test("with a second domain, posts at either domain count", () => {
  const people = [dsi, person(2, "Bo Two", post("Head of Data", { domain: "cea-group.com" })), person(3, "Cy Three", post("DSI", { domain: "other.fr" }))];
  const got = planSync({ domains: ["cea.fr", "cea-group.com"], fetched: { current: list(people), departures: list(), arrivals: list() }, stored: [], now });
  assert.deepEqual(got.people.map((p) => p.clay_profile_id), [1, 2]);
});

test("arrivals and internal moves are told apart, old starts are neither", () => {
  const fresh = person(1, "Ada One", post("Head of Data", { start: "2026-09" }));
  const moved = person(2, "Bo Two", post("Head of AI", { start: "2026-08" }));
  const old = person(3, "Cy Three", post("RSSI", { start: "2021-01" }));
  const people = { current: list([fresh, moved, old]), arrivals: list([fresh]) };
  assert.deepEqual(plan(people).moves.map((m) => [m.clay_profile_id, m.kind, m.month]), [[1, "arrival", "2026-09-01"], [2, "role_change", "2026-08-01"]]);
  assert.deepEqual(plan({ ...people, arrivals: list([fresh], false) }).moves.map((m) => m.kind), ["arrival"]);
});

test("a departure needs a recent end date", () => {
  const left = (end) => person(1, "Ada One", post("DSI", { current: false, end }));
  const got = plan({ departures: list([left("2026-09")]) });
  assert.deepEqual([got.people[0].status, got.people[0].end_month, got.moves[0].kind], ["left", "2026-09-01", "departure"]);
  assert.equal(plan({ departures: list([left(null)]) }).people.length, 0);
  assert.equal(plan({ departures: list([left("2025-11")]) }).people.length, 0);
  assert.equal(plan({ departures: list([person(2, "Bo", post("Acheteur", { current: false, end: "2026-09" }))]) }).people.length, 0);
});

test("of two posts that ended together, the leading one is kept", () => {
  const got = plan({ departures: list([person(1, "Ada One", post("Expert cloud", { current: false, end: "2026-09" }), post("DSI", { current: false, end: "2026-09" }))]) });
  assert.equal(got.people[0].title, "DSI");
});

test("missing people go to review, never to left, and only after complete searches", () => {
  const stored = [store(dsi)];
  const got = plan({ stored });
  assert.deepEqual([got.people[0].status, got.people[0].review_reason, got.moves.length], ["current", "missing", 0]);
  assert.equal(got.people[0].last_seen_at, stored[0].last_seen_at);
  assert.equal("id" in got.people[0], false);
  for (const partial of [{ current: list([], false) }, { departures: list([], false) }]) {
    const p = plan({ stored, ...partial });
    assert.deepEqual([p.people.length, p.truncated], [0, true]);
  }
  assert.equal(plan({ stored: [{ ...stored[0], status: "left", end_month: "2026-06-01" }] }).people.length, 0);
  assert.equal(plan({ stored: [{ ...stored[0], review_reason: "missing" }], current: list([dsi]) }).people[0].review_reason, null);
});

test("a stored person who leaves the roles is updated, not kept as a decider", () => {
  const got = plan({ stored: [store(dsi)], current: list([person(1, "Ada One", post("Chef de projet informatique"))]) });
  assert.deepEqual([got.people[0].role_group, got.people[0].review_reason], ["none", null]);
});

test("the same LinkedIn address under a new id updates the person", () => {
  const again = { ...dsi, profileId: 99 };
  const got = plan({ stored: [store(dsi)], current: list([again]) });
  assert.deepEqual(got.rekey, [{ id: "row-1", clay_profile_id: 99 }]);
  assert.deepEqual(got.people.map((p) => p.clay_profile_id), [99]);
  const both = plan({ stored: [store(dsi)], current: list([again, dsi]) });
  assert.deepEqual([both.rekey, both.people.map((p) => p.clay_profile_id)], [[], [1]]);
});

test("conflicts are flagged, not resolved", () => {
  const reasons = (input) => plan(input).people.map((p) => p.review_reason);
  assert.deepEqual(reasons({ current: list([dsi, person(2, "Bo Two", post("Directeur des systèmes d'information"))]) }), ["same_role", "same_role"]);
  assert.deepEqual(reasons({ current: list([dsi, person(2, "Bo Two", post("DSI adjoint"))]) }), [null, null]);
  assert.deepEqual(reasons({ current: list([person(1, "Zoé  B", post("RSSI")), person(2, "zoe b", post("Head of Data"))]) }), ["duplicate", "duplicate"]);
  assert.deepEqual(reasons({ current: list([dsi]), departures: list([person(7, "Ada ONE", post("CTO", { current: false, end: "2026-05" }))]) }), ["also_left", null]);
});

test("LinkedIn addresses are normalised, others are dropped", () => {
  assert.equal(linkedinUrl("http://fr.linkedin.com/in/Ada-One/?x=1"), "https://www.linkedin.com/in/ada-one");
  assert.equal(linkedinKey("https://linkedin.com/in/zo%C3%A9"), linkedinKey("https://www.linkedin.com/in/zoé/"));
  for (const bad of ["", "javascript:alert(1)", "https://evil.test/linkedin.com/in/x", "https://linkedin.com/company/cea"]) assert.equal(linkedinUrl(bad), "", bad);
});

function memoryStore({ locked = false, due = [] } = {}) {
  const log = [];
  return {
    log,
    tryLock: async (id) => { log.push(["lock", id]); return locked ? null : { domains: ["cea.fr"] }; },
    people: async () => [],
    apply: async (id, p) => { log.push(["apply", id, p.people.length]); },
    purge: async (_now, id) => { log.push(["purge", id]); },
    release: async (id, r) => { log.push(["release", id, r]); },
    due: async (...args) => { log.push(["due", ...args]); return due; },
  };
}

test("one refresh runs three searches, then writes once", async () => {
  const s = memoryStore(), queries = [];
  const got = await syncAccount("c1", { store: s, now: () => now, search: async (q) => { queries.push(q); return list(queries.length === 1 ? [dsi] : []); } });
  assert.deepEqual([got.status, got.people, queries.length], ["ok", 1, 3]);
  assert.deepEqual(s.log, [["lock", "c1"], ["apply", "c1", 1], ["purge", "c1"], ["release", "c1", { syncedAt: now.toISOString(), truncated: false, error: null }]]);
});

test("a failed search writes nothing but the error", async () => {
  const s = memoryStore();
  let n = 0;
  await assert.rejects(syncAccount("c1", { store: s, now: () => now, search: async () => { if (++n === 3) throw new ClayError("unavailable", "x"); return list([dsi]); } }));
  assert.deepEqual(s.log.map((l) => l[0]), ["lock", "release"]);
  assert.deepEqual(s.log[1][2], { error: "unavailable" });
});

test("a locked account is left alone", async () => {
  const s = memoryStore({ locked: true });
  assert.equal((await syncAccount("c1", { store: s, now: () => now, search: async () => assert.fail("searched") })).status, "locked");
  assert.equal(s.log.length, 1);
});

test("the daily pass goes on after one failure and stops on quota", async () => {
  const run = async (errorFor) => {
    const s = memoryStore({ due: ["a", "b", "c"] });
    let n = 0;
    const result = await runMarketCycle({ store: s, now: () => now, search: async () => { const e = errorFor[Math.floor(n)]; if (e) { n += 1; throw new ClayError(e, "x"); } n += 1 / 3 + 1e-9; return list(); } });
    return { result, s };
  };
  assert.deepEqual((await run(["unavailable"])).result, { refreshed: 2, failed: 1, stopped: null });
  const quota = await run(["quota"]);
  assert.deepEqual(quota.result, { refreshed: 0, failed: 1, stopped: "quota" });
  assert.deepEqual(quota.s.log[0], ["purge", undefined]);
  assert.deepEqual(quota.s.log[1], ["due", "2026-12-10T16:00:00.000Z", "2026-12-16T08:00:00.000Z", 5]);
});
