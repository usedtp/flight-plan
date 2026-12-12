// Characters of level 1 to 20 (0.48.2): goals list spells of every level a caster can have, and rules that grow with
// level read it from dnd5e. Run: node --test --test-reporter=spec tests/levels.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { flightWorld } from "./support/world.mjs";

flightWorld();
const GT = await import("../scripts/goal-tree.mjs");
const { unarmedDC } = await import("../scripts/hold-core.mjs");
const { SIGHT_SPELLS, BONUS_SPELLS } = await import("../scripts/familiar-sight-core.mjs");

/** A prepared spell as dnd5e 6.1.2 stores it. */
const spell = (name, level, activity = { type: "save" }) => ({ name, type: "spell",
  system: { level, prepared: 1, activation: { type: "action" }, range: { value: 60, units: "ft" }, activities: [{ activation: { type: "action" }, ...activity }] } });
const goals = items => GT.goalTree(GT.summarise({ items, system: {} })).groups.flatMap(g => g.goals.map(x => x.id));

// Highest spell slot by character level for a full caster (2024 PHB): 1 at level 1, 3 at 5, 6 at 11, 9 at 17 to 20.
const BY_LEVEL = [
  [1, "Command", 1, "Bless", 1],
  [5, "Hypnotic Pattern", 3, "Haste", 3],
  [11, "Mass Suggestion", 6, "Globe of Invulnerability", 6],
  [20, "Power Word Stun", 8, "Foresight", 9]
];
for (const [lvl, control, cl, buff, bl] of BY_LEVEL) {
  test(`level ${lvl}: a level ${cl} control spell (${control}) and a level ${bl} buff (${buff}) open Control and Buff`, () => {
    assert.ok(goals([spell(control, cl)]).includes("control"), `${control}: ${goals([spell(control, cl)])}`);
    assert.ok(goals([spell(buff, bl, { type: "utility" })]).includes("buff"), `${buff}: ${goals([spell(buff, bl, { type: "utility" })])}`);
  });
}

test("level 5, 11 and 20 damage and healing spells show (levels 3, 6 and 9 were hidden before 0.48.2)", () => {
  const fire = spell("Fireball", 3, { type: "save", damage: { parts: [{ number: 8, denomination: 6 }] } });
  assert.ok(goals([fire]).includes("spellDamage"), "Fireball");
  assert.ok(goals([spell("Heal", 6, { type: "heal" })]).includes("healing"), "Heal");
  assert.ok(goals([spell("Mass Heal", 9, { type: "heal" })]).includes("healing"), "Mass Heal");
});

test("level 11 and 20 spells end conditions: Heal ends Blinded, Power Word Heal ends Stunned", () => {
  const s = GT.summarise({ items: [spell("Heal", 6, { type: "heal" }), spell("Power Word Heal", 9, { type: "heal" })], system: {} });
  assert.deepEqual(s.spells.find(x => x.name === "Heal").cures, ["blinded", "deafened", "poisoned"]);
  assert.ok(s.spells.find(x => x.name === "Power Word Heal").cures.includes("stunned"));
});

test("level 11 and 20 summons: Conjure Fey and Summon Dragon fight beside you, listed once", () => {
  const s = GT.summarise({ items: [spell("Conjure Fey", 6, { type: "summon" }), spell("Summon Dragon", 5, { type: "summon" })], system: {} });
  assert.deepEqual(GT.level2("summon", s).map(c => c.id), ["beside"]);
});

test("a familiar's sight helps level 3 to 9 targeted spells; Mass Healing Word is a Bonus Action", () => {
  for (const n of ["haste", "hold monster", "heal", "power word kill"]) assert.ok(SIGHT_SPELLS.has(n), n);
  assert.ok(BONUS_SPELLS.has("mass healing word"));
});

test("Unarmed Strike DC grows with the Proficiency Bonus dnd5e gives at levels 1, 5, 11 and 20", () => {
  assert.deepEqual([2, 3, 4, 6].map(prof => unarmedDC({ str: 3, prof })), [13, 14, 15, 17]);
});

test("the SRD names in dnd5e's spells24 pack count as the PHB names do (Hideous Laughter, Black Tentacles)", () => {
  assert.ok(goals([spell("Hideous Laughter", 1)]).includes("control"), "Hideous Laughter");
  assert.ok(goals([spell("Evard's Black Tentacles", 4)]).includes("control"), "Evard's Black Tentacles");
  assert.ok(goals([spell("Black Tentacles", 4)]).includes("control"), "Black Tentacles");
});
