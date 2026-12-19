import assert from "node:assert/strict";
import test from "node:test";
import { POSITIONS_LIST, canAddCandidates, legacyNeedRedirect, positionRoute, positionUrl } from "../apps/admin/src/hr/positions.ts";

test("positionRoute reads id and tab", () => {
  assert.deepEqual(positionRoute("/hr/recruiting/positions/abc/post"), { id: "abc", tab: "post" });
  assert.deepEqual(positionRoute("/hr/recruiting/positions/abc"), { id: "abc", tab: "pipeline" });
  assert.deepEqual(positionRoute("/hr/recruiting/positions/abc/details/"), { id: "abc", tab: "details" });
  assert.deepEqual(positionRoute("/hr/recruiting/positions/new"), { id: "new", tab: "pipeline" });
  assert.deepEqual(positionRoute("/hr/recruiting/positions/abc/bogus"), { id: "abc", tab: "pipeline" });
  assert.deepEqual(positionRoute("/hr/recruiting/positions"), { id: "", tab: "pipeline" });
  assert.deepEqual(positionRoute("/hr/people"), { id: "", tab: "pipeline" });
});

test("positionUrl builds paths", () => {
  assert.equal(positionUrl("abc"), "/hr/recruiting/positions/abc");
  assert.equal(positionUrl("abc", "pipeline"), "/hr/recruiting/positions/abc");
  assert.equal(positionUrl("abc", "post"), "/hr/recruiting/positions/abc/post");
});

test("legacyNeedRedirect maps old routes", () => {
  assert.equal(legacyNeedRedirect("/hr/recruiting/needs/abc"), "/hr/recruiting/positions/abc");
  assert.equal(legacyNeedRedirect("/hr/recruiting/needs"), POSITIONS_LIST);
  assert.equal(legacyNeedRedirect("/hr/jobs"), POSITIONS_LIST);
  assert.equal(legacyNeedRedirect("/hr/people"), null);
});

test("canAddCandidates needs an open, unarchived position", () => {
  assert.equal(canAddCandidates({ status: "open", archived_at: null }), true);
  assert.equal(canAddCandidates({ status: "open", archived_at: "2026-01-01" }), false);
  assert.equal(canAddCandidates({ status: "draft", archived_at: null }), false);
});
