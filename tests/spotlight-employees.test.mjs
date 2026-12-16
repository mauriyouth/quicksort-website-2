import assert from "node:assert/strict";
import test from "node:test";
import { onePerPerson } from "../apps/admin/src/spotlight-employees.ts";

const row = (id, person_id, status, start_date) => ({ id, person_id, full_name: person_id, email: "", stage: status, status, start_date });

test("a rehired person shows once, as their open employment", () => {
  const rows = [row("intern", "p1", "ended", "2026-05-04"), row("cdi", "p1", "active", "2026-12-11")];
  assert.deepEqual(onePerPerson(rows).map((e) => e.id), ["cdi"]);
});

test("someone who left shows once, as their latest employment", () => {
  const rows = [row("first", "p2", "ended", "2024-01-01"), row("second", "p2", "ended", "2025-03-01")];
  assert.deepEqual(onePerPerson(rows).map((e) => e.id), ["second"]);
});

test("different people each keep their row, in the original order", () => {
  const rows = [row("a", "p1", "active", "2026-01-01"), row("b", "p2", "ended", "2025-01-01"), row("c", "p3", "preboarding", "2027-01-04")];
  assert.deepEqual(onePerPerson(rows).map((e) => e.id), ["a", "b", "c"]);
});
