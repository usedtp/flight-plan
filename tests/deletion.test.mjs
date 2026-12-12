// Field deletion with Foundry v14's _del (ForcedDeletion), not "-=key" keys (deprecated in v14, gone in v16).
// Run: node --test --test-reporter=spec tests/deletion.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { flightWorld } from "./support/world.mjs";

const env = flightWorld();
const C = await import("../scripts/compat.mjs");
const F = await import("../scripts/features.mjs");
const { getPlan, savePlan } = await import("../scripts/plan-store.mjs");
const { planChanged } = await import("../scripts/plan-mark.mjs");

test("deleted() is Foundry's ForcedDeletion, and the self-test lists it as present", () => {
  assert.ok(C.deleted() instanceof foundry.data.operators.ForcedDeletion);
  assert.deepEqual(C.privateApis({}).find(([n]) => n.startsWith("_del")), ["_del (ForcedDeletion, deletes flags)", true]);
});

test("combat-end flags go with one write, and the update hook sees each as a deletion, not a -= key", async () => {
  const scene = env.gridScene();
  const tok = env.mover(scene, { id: "a", x: 0 });
  await tok.setFlag("flight-plan", "drag", { ids: ["b"] });
  await tok.setFlag("flight-plan", "plan", { legs: [] });
  const seen = [];
  const id = Hooks.on("updateToken", (doc, change) => seen.push(change?.flags?.["flight-plan"]));
  try { await F.dropFlags([tok], ["drag", "ready"]); } finally { Hooks.off("updateToken", id); }
  assert.equal(tok.getFlag("flight-plan", "drag"), undefined, "gone");
  assert.deepEqual(tok.getFlag("flight-plan", "plan"), { legs: [] }, "other flags stay");
  assert.equal(seen.length, 1, "one update");
  assert.ok(seen[0].drag instanceof foundry.data.operators.ForcedDeletion, JSON.stringify(seen[0]));
  assert.ok(!Object.keys(seen[0]).some(k => k.startsWith("-=")), JSON.stringify(seen[0]));
});

test("dropping a saved plan reaches the tracker redraw check as it does on v14", async () => {
  const scene = env.gridScene();
  const tok = env.mover(scene, { id: "p", x: 0 });
  await savePlan(tok, [{ waypoints: [{ x: 100, y: 0 }] }]);
  const seen = [];
  const id = Hooks.on("updateToken", (doc, change) => seen.push(planChanged(change)));
  try { await savePlan(tok, []); } finally { Hooks.off("updateToken", id); }
  assert.equal(getPlan(tok), null, "plan gone");
  assert.ok(seen.includes(true), `a redraw for the removal: ${seen}`);
});
