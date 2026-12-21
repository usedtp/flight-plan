// Healing and Bonus Action attack goals (0.48.0). Run: node --test --test-reporter=spec tests/heal-bonus.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { dnd5e2024 } from "usedtp-logger/test-kit";
import { flightWorld, GRID } from "./support/world.mjs";

const env = flightWorld();
const GC = await import("../scripts/goal-core.mjs");
const GT = await import("../scripts/goal-tree.mjs");
const PV = await import("../scripts/planner-view.mjs");
const { setSession } = await import("../scripts/planner-state.mjs");

const weapon = (name, type, properties = [], range = { reach: 5 }) => ({ id: name.replace(/\W/g, ""), name, type: "weapon", system: { equipped: true, type: { value: type }, properties, range, activities: [{ type: "attack" }] } });
const DAGGER = weapon("Dagger", "simpleM", ["lgt", "thr", "fin"], { reach: 5, value: 20, long: 60 });
const SHORTSWORD = weapon("Shortsword", "martialM", ["lgt", "fin"]);
const LONGSWORD = weapon("Longsword", "martialM", ["ver"]);
const UNARMED = weapon("Unarmed Strike", "simpleM");
const BOW = weapon("Shortbow", "simpleR", [], { value: 80, long: 320 });
const uses = (items, choice) => GC.usesForGoal(items.map(i => GC.useOf(i)), "baAttack", choice).map(u => u.name);

test("Bonus Action attack, Martial Arts: Unarmed Strike and Monk weapons (Simple Melee, Martial Melee with Light), no bow", () => {
  assert.deepEqual(uses([UNARMED, DAGGER, SHORTSWORD, LONGSWORD, BOW], "Martial Arts"), ["Unarmed Strike", "Dagger", "Shortsword"]);
});

test("Bonus Action attack, second Light weapon (2024 PHB Light property): only Light weapons", () => {
  assert.deepEqual(uses([UNARMED, DAGGER, SHORTSWORD, LONGSWORD, BOW], "Second Light weapon"), ["Dagger", "Shortsword"]);
});

test("Bonus Action attack lights squares like Attack: reach for melee, range for a thrown weapon, and asks With, Target, Where (the bar's row order)", () => {
  assert.deepEqual(GC.litGoal("baAttack"), { use: true, target: "enemy" });
  assert.equal(GC.modeOf("baAttack", GC.useOf(SHORTSWORD)), "next");
  assert.equal(GC.modeOf("baAttack", null), null, "nothing lit before a weapon is picked");
  assert.deepEqual(GT.stepsFor("baAttack", "Martial Arts").map(s => s.label), ["With", "Target", "Where", "Rest of turn"]);
});

test("an unseen target: Disadvantage for an attack roll, but a spell with no attack roll needs sight", () => {
  // dnd5e's own 2024 spells; activities as a live item iterates them (the pack stores them keyed by id).
  const spell = name => { const d = dnd5e2024("spells", name); d.id = d._id; d.system.activities = Object.values(d.system.activities); return GC.useOf(d); };
  const heal = spell("Healing Word");
  const bolt = spell("Fire Bolt");
  assert.equal(GC.shadeFor("range", { use: heal, feet: 30, unseen: true }).why, "can't see it: a spell that needs sight can't target it");
  assert.equal(GC.shadeFor("range", { use: bolt, feet: 30, unseen: true }).why, "can't see it: Disadvantage");
});

/** A cleric next to two allies, one 15 ft off; Cure Wounds (touch) and Healing Word (60 ft) on its sheet. */
function healer(items) {
  const scene = env.gridScene();
  canvas.dimensions = { width: 20 * GRID, height: 20 * GRID }; // KIT-GAP: canvas.dimensions
  const me = env.mover(scene, { id: "cleric", x: 5 * GRID, y: 5 * GRID, actor: { items } });
  const ally = env.mover(scene, { id: "ally", x: 8 * GRID, y: 5 * GRID });
  const combat = env.combatOn(scene);
  combat.join(me); combat.join(ally);
  return { scene, me, ally };
}
const CURE = { name: "Cure Wounds", type: "spell", system: { level: 1, range: { units: "touch" }, activities: [{ type: "heal" }] } };
const WORD = { name: "Healing Word", type: "spell", system: { level: 1, range: { value: 60, units: "ft" }, activities: [{ type: "heal" }] } };
const session = (me, card, target, choice = "single") => ({ tokenDoc: me, goal: "healing", choice, pick: { use: null, target, dash: false, card }, legs: [{ waypoints: [] }], current: 0, preview: [] });

test("Healing: a touch spell reaches 5 ft, a ranged one its range, and nothing before the ally is picked", () => {
  const { me, ally } = healer([CURE, WORD]);
  assert.equal(PV.healUse(me, session(me, "Cure Wounds", ally.id)).reach, 5);
  assert.equal(PV.healUse(me, session(me, "Healing Word", ally.id)).normal, 60);
  assert.equal(PV.healUse(me, session(me, "Cure Wounds", null)), null, "no ally yet");
  assert.equal(PV.healUse(me, session(me, "Cure Wounds", ally.id, "aoe")), null, "an area choice has its own spots");
});

test("Healing with Cure Wounds lights only squares within 5 ft of the ally", () => {
  const { me, ally } = healer([CURE]);
  const s = session(me, "Cure Wounds", ally.id);
  setSession(s);
  try {
    PV.relight(me);
    assert.ok(s.lit?.length, `squares lit: ${s.lit?.length}`);
    const far = s.lit.filter(q => Math.max(Math.abs(q.x - ally.x), Math.abs(q.y - ally.y)) > GRID);
    assert.deepEqual(far, [], "every lit square touches the ally");
  } finally { setSession(null); }
});
