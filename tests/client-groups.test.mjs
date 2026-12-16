import assert from "node:assert/strict";
import test from "node:test";
import { ancestorsOf, descendantIdsOf, parentCandidates, subsidiariesOf } from "../apps/admin/src/sales/client-groups.ts";

const c = (id, parent_client_id = null) => ({ id, name: id, parent_client_id });
const clients = [c("La Poste"), c("La Banque Postale", "La Poste"), c("BGPN", "La Poste"), c("LBP AM", "La Banque Postale"), c("BNP")];

test("subsidiaries are the direct children, sorted by name", () => {
  assert.deepEqual(subsidiariesOf(clients, "La Poste").map((x) => x.id), ["BGPN", "La Banque Postale"]);
  assert.deepEqual(subsidiariesOf(clients, "BNP"), []);
});

test("ancestors run from the direct parent up to the group head", () => {
  assert.deepEqual(ancestorsOf(clients, "LBP AM").map((x) => x.id), ["La Banque Postale", "La Poste"]);
  assert.deepEqual(ancestorsOf(clients, "La Poste"), []);
});

test("ancestors stop on a cycle instead of looping", () => {
  const loop = [c("a", "b"), c("b", "a")];
  assert.deepEqual(ancestorsOf(loop, "a").map((x) => x.id), ["b"]);
});

test("descendants include every level below", () => {
  assert.deepEqual([...descendantIdsOf(clients, "La Poste")].sort(), ["BGPN", "LBP AM", "La Banque Postale"]);
});

test("a client cannot pick itself or one of its subsidiaries as parent", () => {
  assert.deepEqual(parentCandidates(clients, "La Poste").map((x) => x.id), ["BNP"]);
  assert.deepEqual(parentCandidates(clients, "LBP AM").map((x) => x.id).sort(), ["BGPN", "BNP", "La Banque Postale", "La Poste"]);
  assert.equal(parentCandidates(clients, null).length, clients.length);
});
