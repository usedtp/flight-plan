// 0.65.1: the planner open on a token that is then deleted closes without writing to it.
// Live run of 0.65.0 (2026-12-21): the NPC suggestion step deleted its wolves with the wolf's planner still open, and
// the next close saved the path to the deleted token: "id [..] does not exist in the EmbeddedCollection collection".
// Run: node --test --test-reporter=spec tests/planner-gone.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { dnd5e2024 } from "usedtp-logger/test-kit";
import { flightWorld, GRID } from "./support/world.mjs";

const env = flightWorld();
globalThis.document ??= { addEventListener() {}, removeEventListener() {} }; // KIT-GAP: the planner listens for keys
// KIT-GAP: PIXI and the canvas layers the planner draws on; drawing is not what this test checks.
const noop = () => new Proxy(function () {}, { set: () => true, get: (o, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : k === "children" ? [] : noop()), apply: () => noop(), construct: () => noop() });
globalThis.PIXI = noop();
window.removeEventListener ??= () => {}; // KIT-GAP: the world helper's window has only addEventListener
const P = await import("../scripts/planner.mjs");

function wolfOnScene() {
  const scene = env.gridScene();
  // A canvas view for the planner's cursor and click listeners (no DOM in Node).
  Object.assign(globalThis.canvas, { app: { view: { style: {} } }, interface: noop(), stage: noop() });
  const wolf = env.mover(scene, { id: "wolf", x: 2 * GRID, y: 2 * GRID, disposition: -1, owner: false, actor: dnd5e2024("monsters", "Wolf") });
  for (const it of wolf.actor.items) env.liveActivities(it);
  return { scene, wolf };
}

test("0.65.1 the planner on a deleted token closes and writes nothing; on a live one it saves the plan", async () => {
  const { wolf } = wolfOnScene();
  let changes = 0;
  const saved = [];
  const unset = wolf.unsetFlag.bind(wolf);
  wolf.unsetFlag = async (...a) => { saved.push(a[1]); return unset(...a); };
  P.startPlanning(wolf, () => changes++);
  assert.ok(P.isPlanning());
  await P.stopPlanning(true);
  assert.deepEqual(saved, ["plan"], "a live token gets its (empty) path saved");
  assert.equal(P.isPlanning(), false);

  P.startPlanning(wolf, () => changes++);
  await wolf.delete();
  await env.settle();
  assert.equal(wolf.parent.tokens.has(wolf.id), false, "the token is gone");
  // The kit refuses a write to a deleted document as Foundry does ("... does not exist in Scene...").
  await P.stopPlanning(true, { applied: true }); // throws on 0.65.0
  assert.equal(P.isPlanning(), false, "closed");
  assert.ok(changes >= 2, "the bar is told to redraw");
});
