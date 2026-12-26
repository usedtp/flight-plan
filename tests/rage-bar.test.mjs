// 0.82.0: Rage is not offered while it is on, and another module (usedtp Rage Tracker) can mark the Bonus Action used.
// The last test runs the live step rageStep on the real module code and dnd5e's own 2024 Rage.
// Run: node --test --test-reporter=spec tests/rage-bar.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { flightWorld, GRID } from "./support/world.mjs";

const env = flightWorld();
await import("../scripts/main.mjs"); // sets the public api at setup
const { rageOn } = await import("../scripts/abilities-core.mjs");
const { takeBack, budgetLine } = await import("../scripts/turn-core.mjs");
const { markUsed, recordSheet, turnView } = await import("../scripts/turn.mjs");
const { summaryFor } = await import("../scripts/goal-scene.mjs");
const { level3 } = await import("../scripts/goal-tree.mjs");
const { coachLeft } = await import("../scripts/coach.mjs");
const { rageStep } = await import("../scripts/selftest-bar.mjs");

let n = 0;
/** A player's creature on its turn, a goblin after it; with dnd5e's own 2024 Rage unless rage is false. */
function fight({ rage = true } = {}) {
  n++;
  game.user = game.users.get("gm");
  const scene = env.gridScene();
  const ft = env.mover(scene, { id: `barb${n}`, name: "Test Barbarian", x: 2 * GRID, y: 2 * GRID });
  const gt = env.mover(scene, { id: `gob${n}`, name: "Test Goblin", x: 8 * GRID, y: 2 * GRID, disposition: -1, owner: false });
  const combat = env.combatOn(scene);
  combat.join(ft); combat.join(gt); combat.turnOf(ft);
  const item = rage ? env.item2024(ft.actor, "classes", "Rage") : null;
  return { ft, gt, combat, item, actor: ft.actor };
}
const on = (actor, data) => actor.createEmbeddedDocuments("ActiveEffect", [{ disabled: false, ...data }]).then(([e]) => e);
const listed = t => level3("buff", "single", summaryFor(t)).some(r => r.name === "Rage");
const budget = t => budgetLine(turnView(t).steps, { moved: 0, planned: 0, speed: 30, reaction: false });
const extend = (t, more = {}) => markUsed(t, { name: "Extend Rage", cost: "bonus", ...more });



test("Rage leaves the Buff list while its effect is on, and is back once the effect is turned off", async () => {
  const { ft, actor } = fight();
  assert.equal(listed(ft), true);
  const effect = await on(actor, { name: "Rage" });
  assert.equal(listed(ft), false);
  await effect.update({ disabled: true });
  assert.equal(listed(ft), true);
});

test("a raging creature keeps its other Buff rows", async () => {
  const { ft, actor } = fight();
  await actor.createEmbeddedDocuments("Item", [{ name: "Bardic Inspiration", type: "feat" }]);
  await on(actor, { name: "Rage" });
  assert.deepEqual(level3("buff", "single", summaryFor(ft)).map(r => r.name), ["Bardic Inspiration"]);
});

for (const [name, want] of [["Rage: Bear", true], ["Rage (Eagle)", true], ["Rage of the Gods", false], ["Outrage", false], ["Bless", false]])
  test(`an effect named ${name} ${want ? "is" : "is not"} a Rage that is on`, async () => {
    const { actor } = fight();
    await on(actor, { name });
    assert.equal(rageOn(actor), want);
  });

test("an effect the Rage feature made counts whatever its name; another feature's does not", async () => {
  for (const [path, of, want] of [
    ["system.origin", uuid => ({ item: uuid }), true],
    ["system.origin", uuid => ({ activity: `${uuid}.Activity.x` }), true],
    ["origin", uuid => uuid, true],
    ["origin", uuid => `${uuid}2`, false]
  ]) {
    const { actor, item } = fight();
    const effect = await on(actor, { name: "Power of the Wilds" });
    assert.equal(rageOn(actor), false, "neither named for it nor made by it");
    await effect.update({ [path]: of(item.uuid) });
    assert.equal(rageOn(actor), want, `${path} ${JSON.stringify(of("rage"))}`);
  }
});

test("an expired or suppressed Rage is not on", () => {
  const rage = { type: "feat", name: "Rage" };
  assert.equal(rageOn({ items: [rage], effects: [{ name: "Rage" }] }), true);
  assert.equal(rageOn({ items: [rage], effects: [{ name: "Rage", duration: { expired: true } }] }), false);
  assert.equal(rageOn({ items: [rage], effects: [{ name: "Rage", isSuppressed: true }] }), false);
});

test("an effect only named Rage, on a creature without the feature, is not its Rage; nor is a weapon named Rage", async () => {
  const { actor } = fight({ rage: false });
  await on(actor, { name: "Rage" });
  assert.equal(rageOn(actor), false);
  await actor.createEmbeddedDocuments("Item", [{ name: "Rage", type: "weapon" }]);
  assert.equal(rageOn(actor), false);
  assert.equal(rageOn(null), false);
});

test("the public api marks a Bonus Action as used on the creature's own turn, once, and takes it back", async () => {
  Hooks.callAll("setup");
  const { api } = game.modules.get("flight-plan");
  const { ft } = fight();
  assert.match(budget(ft), /Bonus Action left/);
  assert.equal(await api.markUsed(ft, { name: "Extend Rage", cost: "bonus" }), true);
  await extend(ft);
  assert.match(budget(ft), /^Action left · Bonus Action used/);
  assert.equal(turnView(ft).steps.length, 1, "asked twice, marked once");
  assert.equal(coachLeft(ft).bonus, false, "the bar drops Bonus Actions");
  assert.equal(await extend(ft, { undo: true }), true);
  assert.match(budget(ft), /Bonus Action left/);
  assert.equal(coachLeft(ft).bonus, true);
});

test("taking a mark back leaves the creature's own uses, and their warning goes with it", async () => {
  const { ft } = fight();
  await extend(ft);
  await recordSheet(ft, { name: "Second Wind", cost: "bonus" });
  assert.equal(turnView(ft).steps.at(-1).warn, "No Bonus Action left");
  await extend(ft, { undo: true });
  assert.deepEqual(turnView(ft).steps.map(s => [s.label, s.warn ?? null]), [["Second Wind", null]]);
});

test("taking back what was never marked writes nothing; a planned goal of that name stays", () => {
  const steps = [{ id: "a", kind: "goal", label: "Extend Rage", cost: "bonus" }];
  assert.equal(takeBack(steps, "Extend Rage"), steps);
});

test("no mark on another creature's turn, by a player, without a name, or for a cost that is no Action", async () => {
  const { ft, gt, combat } = fight();
  assert.equal(await extend(ft, { cost: "reaction" }), false);
  assert.equal(await extend(ft, { name: "" }), false);
  assert.equal(await markUsed(ft), false);
  assert.equal(await extend(gt), false);
  combat.turnOf(gt);
  assert.equal(await extend(ft), false);
  combat.turnOf(ft);
  game.user = game.users.get("p1");
  assert.equal(await extend(ft), false);
  assert.equal(ft.getFlag("flight-plan", "turn"), undefined, "nothing written");
});

test("an Action can be marked too", async () => {
  const { ft } = fight();
  await extend(ft, { name: "Pull the lever", cost: "action" });
  assert.match(budget(ft), /^Action used · Bonus Action left/);
});

test("the live step on dnd5e's own 2024 Rage passes, and leaves the fighter as it was", async () => {
  const { ft, actor, combat } = fight({ rage: false });
  const failures = [];
  let passed = 0;
  const t = {
    items: async (a, pack, names) => { assert.equal(pack, "dnd5e.classes24"); return names.map(x => env.item2024(a, "classes", x)); },
    check: async (name, { do: actions, expect }) => {
      for (const a of actions) await a();
      for (const [fn, message] of expect) { if (fn()) passed++; else failures.push(message()); }
    }
  };
  await rageStep(t, { fighter: actor, ft, turnOf: async tk => combat.turnOf(tk), view: () => {} });
  assert.deepEqual(failures, []);
  assert.equal(passed, 5);
  assert.equal(actor.effects.size, 0);
  assert.equal(actor.items.size, 0);
});
