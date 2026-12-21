// 0.74.0: Disengage is a Stay safe goal for every creature, not only companions and mounts.
// Run: node --test --test-reporter=spec tests/stay-safe.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { dnd5e2024 } from "usedtp-logger/test-kit";
import { flightWorld } from "./support/world.mjs";

const env = flightWorld();
const GT = await import("../scripts/goal-tree.mjs");
const { summaryFor } = await import("../scripts/goal-scene.mjs");

const safe = token => GT.goalTree(summaryFor(token)).groups.find(g => g.id === "safe")?.goals.map(g => g.label) ?? [];

test("a player's creature and a GM's monster, both dnd5e 2024, have Disengage under Stay safe after Dodge", () => {
  const scene = env.gridScene();
  const guard = env.mover(scene, { id: "guard", actor: dnd5e2024("monsters", "Guard") });
  const goblin = env.mover(scene, { id: "goblin", x: 300, owner: false, actor: dnd5e2024("monsters", "Goblin Warrior") });
  for (const t of [guard, goblin]) {
    const labels = safe(t);
    assert.ok(labels.includes("Disengage"), `${t.name}: ${labels}`);
    assert.equal(labels.indexOf("Disengage"), labels.indexOf("Dodge") + 1, `${t.name}: right after Dodge (${labels})`);
  }
});

test("Disengage stays under Get away > Retreat as well", () => {
  const scene = env.gridScene();
  const guard = env.mover(scene, { id: "guard", actor: dnd5e2024("monsters", "Guard") });
  const s = summaryFor(guard);
  assert.ok(GT.goalTree(s).groups.find(g => g.id === "away")?.goals.some(g => g.id === "retreat"), "Retreat is still offered");
  assert.ok(GT.level2("retreat", s).some(c => c.id === "disengageMove"), "Retreat still has its Disengage");
});

test("the live Stay safe step plans with the Disengage goal it finds on the bar", async () => {
  const P = await import("../scripts/planner.mjs");
  const { staySafeStep } = await import("../scripts/selftest-bar.mjs");
  const { registerDismissSetting } = await import("../scripts/dismiss.mjs");
  if (!game.settings.settings.has("flight-plan.enabled")) game.settings.register("flight-plan", "enabled", { scope: "world", config: true, type: Boolean, default: true });
  if (!game.settings.settings.has("flight-plan.barHidden")) registerDismissSetting();
  const scene = env.gridScene();
  env.plannerCanvas();
  const ft = env.mover(scene, { id: "fighter", actor: dnd5e2024("monsters", "Guard") });
  const combat = env.combatOn(scene);
  combat.join(ft); combat.turnOf(ft);
  // The bar as the live step reads it: the Disengage goal button is on it while Stay safe offers Disengage.
  env.livePage(env.trackerHeader(), { onBar: sel => (sel.endsWith('[data-fp="goal-disengage"]') && safe(ft).includes("Disengage") ? { sel } : null) });
  const results = [];
  const t = {
    notRun: reason => { throw new Error(`not run: ${reason}`); },
    until: async (fn, message) => { if (!fn()) throw new Error(typeof message === "function" ? message() : message); },
    check: async (name, { do: actions, expect }) => {
      for (const a of actions) await a();
      for (const [ok, what] of expect) results.push([!!ok(), what()]);
    }
  };
  // The live press opens the goal as the bar's own goal button does.
  const press = async (_t, fp) => { P.startPlanning(ft, () => {}); P.setGoal(fp.replace("goal-", "")); };
  await staySafeStep(t, { BAR: "#flight-plan-panel", combat, ft, press, selectToken: async () => {}, shown: () => "" });
  assert.deepEqual(results.filter(([ok]) => !ok), [], JSON.stringify(results));
  assert.equal(results.length, 2);
  assert.equal(P.isPlanning(), false, "the step closes the planner after");
});

test("the live Stay safe step is not run in a dry run, and says what the bar showed when Disengage is missing", async () => {
  const { staySafeStep } = await import("../scripts/selftest-bar.mjs");
  const scene = env.gridScene();
  env.plannerCanvas();
  const ft = env.mover(scene, { id: "fighter3", actor: dnd5e2024("monsters", "Guard") });
  const combat = env.combatOn(scene);
  combat.join(ft); combat.turnOf(ft);
  env.livePage(env.trackerHeader());
  const t = {
    notRun: reason => { throw new Error(`not run: ${reason}`); },
    until: async (fn, message) => { if (!fn()) throw new Error(typeof message === "function" ? message() : message); },
    check: async (name, { do: actions }) => { for (const a of actions) await a(); }
  };
  const h = { BAR: "#flight-plan-panel", combat, ft, press: async () => {}, selectToken: async () => {}, shown: () => "Attack, Dodge" };
  globalThis.flightPlanDryRun = true;
  try { await assert.rejects(staySafeStep(t, h), /not run: dry run/); } finally { delete globalThis.flightPlanDryRun; }
  await assert.rejects(staySafeStep(t, h), /Disengage goal on the bar \(bar shows: Attack, Dodge\)/);
});
