// B68: class, species and weapon mastery abilities show in the goals (0.49.0).
// Run: node --test --test-reporter=spec tests/abilities.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { flightWorld } from "./support/world.mjs";

flightWorld();
const GT = await import("../scripts/goal-tree.mjs");
const { featureAbilities, masteryAbilities } = await import("../scripts/abilities-core.mjs");

const feat = name => ({ name, type: "feat", system: {} });
const cls = name => ({ name, type: "class", system: { levels: 5 } });
const weapon = (name, mastery, baseItem) => ({ name, type: "weapon", system: { equipped: true, mastery, type: { baseItem }, properties: [] } });
const summary = (items, mastery = []) => GT.summarise({ items, system: { traits: { weaponProf: { mastery: { value: mastery } } } } });
const goals = s => GT.goalTree(s).groups.flatMap(g => g.goals.map(x => x.id));
const names = (s, goal, scope) => GT.level3(goal, scope, s).map(r => r.name);

test("a Barbarian's Rage opens Buff and is listed as a Bonus Action, not a magic item", () => {
  const s = summary([feat("Rage")]);
  assert.ok(goals(s).includes("buff"), String(goals(s)));
  const row = GT.level3("buff", "single", s).find(r => r.name === "Rage");
  assert.ok(row, "Rage row");
  assert.equal(row.when, "Bonus Action");
  assert.equal(row.item, false);
});

test("a Monk's Stunning Strike opens Control", () => {
  assert.ok(names(summary([feat("Stunning Strike")]), "control", "single").includes("Stunning Strike"));
});

test("Battle Master maneuvers match with or without the Maneuver: prefix", () => {
  const s = summary([feat("Maneuver: Trip Attack"), feat("Menacing Attack"), feat("Disarming Attack")]);
  assert.deepEqual(names(s, "control", "single"), ["Trip Attack", "Menacing Attack"]);
  assert.deepEqual(names(s, "debuff", "single"), ["Disarming Attack"]);
});

test("a Rogue's Cunning Strike gives Trip under Control and Poison under Debuff", () => {
  const s = summary([feat("Cunning Strike")]);
  assert.ok(names(s, "control", "single").includes("Cunning Strike: Trip"));
  assert.ok(names(s, "debuff", "single").includes("Cunning Strike: Poison"));
});

test("species: Breath Weapon is area damage, Healing Hands heals, Hill's Tumble controls", () => {
  const s = summary([feat("Breath Weapon"), feat("Healing Hands"), feat("Hill’s Tumble")]);
  assert.ok(names(s, "spellDamage", "aoe").includes("Breath Weapon"));
  assert.ok(names(s, "healing", "single").includes("Healing Hands"));
  assert.ok(names(s, "control", "single").includes("Hill's Tumble"));
});

test("Channel Divinity gives Turn Undead and Divine Spark only to a Cleric", () => {
  assert.ok(names(summary([cls("Cleric"), feat("Channel Divinity")]), "control", "aoe").includes("Turn Undead"));
  assert.ok(names(summary([cls("Cleric"), feat("Channel Divinity")]), "healing", "single").includes("Divine Spark"));
  assert.ok(!goals(summary([cls("Paladin"), feat("Channel Divinity")])).includes("control"), "a Paladin's Channel Divinity is not Turn Undead");
});

test("weapon mastery: Topple and Push under Control, Sap and Slow under Debuff, only for mastered weapons", () => {
  const s = summary([weapon("Warhammer", "push", "warhammer"), weapon("Quarterstaff", "topple", "quarterstaff"),
    weapon("Mace", "sap", "mace"), weapon("Club", "slow", "club")], ["warhammer", "quarterstaff", "mace"]);
  assert.deepEqual(names(s, "control", "single"), ["Warhammer (Push)", "Quarterstaff (Topple)"]);
  assert.deepEqual(names(s, "debuff", "single"), ["Mace (Sap)"], "the Club is not mastered");
});

test("weapon mastery: Vex, Graze, Cleave and Nick change only your own attack, so they are not goals", () => {
  const rows = masteryAbilities(["vex", "graze", "cleave", "nick"].map(m => ({ name: m, mastery: m, baseItem: m })), ["vex", "graze", "cleave", "nick"]);
  assert.deepEqual(rows, []);
});

test("a creature with none of these abilities gets no new rows", () => {
  assert.deepEqual(featureAbilities(["Darkvision", "Sneak Attack"], ["Rogue"]), []);
  assert.ok(!goals(summary([feat("Darkvision")])).includes("control"));
});

test("a mastered weapon carried twice is listed once", () => {
  assert.equal(masteryAbilities([{ name: "Mace", mastery: "sap", baseItem: "mace" }, { name: "Mace", mastery: "sap", baseItem: "mace" }], ["mace"]).length, 1);
});
