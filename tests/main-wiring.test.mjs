// What main.mjs wires at init (0.73.0: the combat tracker's bar button). Run: node --test --test-reporter=spec tests/main-wiring.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { flightWorld } from "./support/world.mjs";

const env = flightWorld();
await import("../scripts/main.mjs");

test("after init, drawing the combat tracker in a started fight puts the winged d20 button in its header", () => {
  Hooks.callAll("init");
  const scene = env.gridScene();
  const wolf = env.token(scene, env.actor2024("Wolf", { name: "Test Wolf", owners: ["p1"] }), { _id: "wolf", name: "Test Wolf" });
  const combat = env.combatOn(scene);
  combat.join(wolf); combat.turnOf(wolf);
  ui.combat.viewed = combat;
  const root = env.trackerHeader();
  Hooks.callAll("renderCombatTracker", { viewed: combat }, root);
  assert.equal(root.buttons().length, 1, "one button");
  assert.match(root.buttons()[0].html, /fp-winged-d20/);
  assert.deepEqual(env.errors(), [], "init and the draw logged no error");
});

test("0.76.0: main.mjs registers the object hooks (the tile HUD button, and the attack roll at an object)", () => {
  assert.equal(env.hookCount("renderTileHUD"), 1);
  assert.ok(env.hookCount("dnd5e.rollAttackV2") >= 1);
});
