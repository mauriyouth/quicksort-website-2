import assert from "node:assert/strict";
import test from "node:test";
import { activityTimestamp, pastActivities, raiseLastContact, soonestUpcoming, whenParts } from "../apps/admin/src/sales/activity-time.ts";

const now = new Date(2026, 11, 16, 14, 30, 45);
const at = (id, created_at, extra = {}) => ({ id, type: "call", client_id: "c1", created_at, ...extra });
const past = at("past", new Date(2026, 11, 10, 9, 0).toISOString());
const older = at("older", new Date(2026, 10, 2, 9, 0).toISOString());
const soon = at("soon", new Date(2026, 11, 18, 9, 0).toISOString(), { type: "meeting" });
const later = at("later", new Date(2027, 0, 5, 9, 0).toISOString(), { type: "meeting" });

test("the prefilled parts are the local date and time", () => {
  assert.deepEqual(whenParts(now), { date: "2026-12-16", time: "14:30" });
  assert.deepEqual(whenParts(new Date(2026, 0, 3, 8, 5)), { date: "2026-01-03", time: "08:05" });
});

test("an untouched date is stamped at submit time", () => {
  assert.equal(activityTimestamp(null, now), now.toISOString());
});

test("a picked date and time are read as local time", () => {
  assert.equal(activityTimestamp({ date: "2026-07-01", time: "09:15" }, now), new Date(2026, 6, 1, 9, 15).toISOString());
});

test("an incomplete date or time is refused", () => {
  assert.equal(activityTimestamp({ date: "2026-07-01", time: "" }, now), null);
  assert.equal(activityTimestamp({ date: "", time: "09:15" }, now), null);
});

test("past activities leave out planned ones, newest first", () => {
  assert.deepEqual(pastActivities([later, older, soon, past], now.getTime()).map((a) => a.id), ["past", "older"]);
});

test("the next activity is the soonest, not the furthest", () => {
  assert.equal(soonestUpcoming([later, soon, past], now.getTime())?.id, "soon");
  assert.equal(soonestUpcoming([past], now.getTime()), undefined);
});

test("a planned meeting counts as contact once its time has passed", () => {
  const rows = [{ id: "c1", last_activity_at: older.created_at }];
  const raise = (time) => raiseLastContact(rows, [soon, past], "client_id", "last_activity_at", time)[0].last_activity_at;
  assert.equal(raise(now.getTime()), past.created_at);
  assert.equal(raise(new Date(2026, 11, 19).getTime()), soon.created_at);
});

test("the stored date is kept when newer, and notes are not contacts", () => {
  const rows = [{ id: "c1", last_activity_at: past.created_at }, { id: "c2", last_activity_at: null }];
  const items = [older, at("n", new Date(2026, 11, 15).toISOString(), { type: "note" }), at("n2", past.created_at, { type: "note", client_id: "c2" })];
  assert.deepEqual(raiseLastContact(rows, items, "client_id", "last_activity_at", now.getTime()), rows);
});
