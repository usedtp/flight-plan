// Plan-ready mark on the combat tracker (0.47.0). Run: node --test --test-reporter=spec tests/plan-mark.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { flightWorld } from "./support/world.mjs";

const env = flightWorld();
const { markPlans, onPlanChange, planMarkTitle } = await import("../scripts/plan-mark.mjs");
const { savePlan } = await import("../scripts/plan-store.mjs");

const leg = [{ waypoints: [{ x: 100, y: 0 }] }];
/** A started combat with a player's creature and a GM creature, both on the tracker, and no plans. */
function fight() {
  env.setUser("gm");
  const scene = env.gridScene();
  const pc = env.mover(scene, { id: "pc" });
  const npc = env.mover(scene, { id: "npc", x: 300, owner: false });
  const combat = env.combatOn(scene);
  combat.join(pc); combat.join(npc);
  ui.combat.viewed = combat;
  ui.combat.renders = 0;
  return { scene, pc, npc, combat };
}

test("the GM sees a route mark beside each creature with a saved path, and none without", async () => {
  const { pc, combat } = fight();
  await savePlan(pc, leg, { goal: { id: "attack", label: "Attack" } });
  const root = env.trackerRoot(combat);
  markPlans({ viewed: combat }, root);
  assert.match(root.html("cb-pc"), /fp-plan-ready/, "the planned creature has the mark");
  assert.match(root.html("cb-pc"), /Path planned: Attack/, "the tooltip names the goal");
  assert.equal(root.html("cb-npc"), "", "a creature with no saved path has no mark");
});

test("a player sees the mark only on creatures they own", async () => {
  const { pc, npc, combat } = fight();
  await savePlan(pc, leg);
  await savePlan(npc, leg);
  env.setUser("p1");
  const root = env.trackerRoot(combat);
  markPlans({ viewed: combat }, root);
  env.setUser("gm");
  assert.match(root.html("cb-pc"), /fp-plan-ready/, "the player's own creature shows its mark");
  assert.equal(root.html("cb-npc"), "", "the GM's creature shows no mark to the player");
});

test("a plan set to run on its turn says so and gets the armed look", async () => {
  const { pc, combat } = fight();
  await savePlan(pc, leg, { armed: true });
  const root = env.trackerRoot(combat);
  markPlans({ viewed: combat }, root);
  assert.match(root.html("cb-pc"), /fp-plan-armed/, "armed class");
  assert.match(root.html("cb-pc"), /runs when the turn starts/, "armed tooltip");
});

test("a second render pass does not add a second mark", async () => {
  const { pc, combat } = fight();
  await savePlan(pc, leg);
  const root = env.trackerRoot(combat);
  markPlans({ viewed: combat }, root);
  markPlans({ viewed: combat }, root);
  assert.equal(root.html("cb-pc").match(/fp-plan-ready/g)?.length, 1);
});

test("the tracker redraws when a creature in the combat saves or drops its plan, not for other flags", async () => {
  const { pc, combat } = fight();
  assert.equal(onPlanChange(pc, { flags: { "flight-plan": { plan: { legs: leg } } } }), true, "plan saved");
  assert.equal(onPlanChange(pc, { flags: { "flight-plan": { plan: _del } } }), true, "plan dropped (v14 shows it as plan: ForcedDeletion)");
  assert.equal(onPlanChange(pc, { flags: { "flight-plan": { reaction: {} } } }), false, "another flag");
  assert.equal(ui.combat.renders, 2, "two redraws");
  const outsider = env.mover(combat.scene, { id: "out", x: 500 });
  assert.equal(onPlanChange(outsider, { flags: { "flight-plan": { plan: {} } } }), false, "a creature outside the combat");
  assert.equal(ui.combat.renders, 2, "no redraw for it");
});

test("the tooltip with no goal is plain", () => {
  assert.equal(planMarkTitle({ legs: leg }), "Path planned");
});
