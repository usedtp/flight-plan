// B66 (05 26.1): the goals for spells above what level 3 characters can cast. Tests N1 to N5 of 05 26.4.
// Run: node --test --test-reporter=spec tests/higher-levels.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { flightWorld } from "./support/world.mjs";

const env = flightWorld();
const GT = await import("../scripts/goal-tree.mjs");
const { summaryFor } = await import("../scripts/goal-scene.mjs");

/** A prepared spell as dnd5e 6.1.2 stores it. */
const spell = (name, level, system = {}, activity = { type: "save" }) => ({ name, type: "spell",
  system: { level, prepared: 1, activation: { type: "action" }, range: { value: 30, units: "ft" },
    activities: [{ activation: { type: "action" }, ...activity }], ...system } });
const summary = (items, ctx) => GT.summarise({ items, system: {} }, ctx);
const feat = name => ({ name, type: "feat", system: {} });
const rowIds = (goal, s) => GT.level2(goal, s).map(r => r.id);
const row = (goal, choice, s, name) => GT.level3(goal, choice, s).find(r => r.name === name);

test("N1 Guardian of Faith is Summon, Guard a spot", () => {
  const s = summary([spell("Guardian of Faith", 4)]);
  assert.deepEqual(GT.level2("summon", s).filter(c => c.id === "guard").map(c => c.label), ["Guard a spot"]);
  const r = row("summon", "guard", s, "Guardian of Faith");
  assert.ok(r, "Guardian of Faith row");
  assert.match(r.line2, /within 30 ft/);
  assert.match(r.line2, /20 Radiant/);
  assert.doesNotMatch(r.line2, /Concentration/);
  assert.deepEqual(GT.stepsFor("summon", "guard"), GT.stepsFor("summon", "beside"), "placed as a Fight beside you spell is");
});

test("N2 Spirit Guardians is Spell damage, AoE, and moves with you", () => {
  // The fields of packs/_source/spells24/3rd-level/spirit-guardians.yml that the summary reads.
  const s = summary([spell("Spirit Guardians", 3, {
    range: { units: "self" }, properties: ["vocal", "somatic", "material", "concentration"],
    description: { value: "<p>When you cast this spell, you can designate creatures to be unaffected by it.</p>" },
    target: { affects: { choice: true, type: "creature" }, template: { type: "radius", size: "15", units: "ft" } },
    activities: [{ type: "save", activation: { type: "" }, damage: { parts: [{ number: 3, denomination: 8 }] } }, { type: "utility", activation: { type: "action" } }]
  })]);
  const g = s.spells[0];
  assert.ok(g.tags.includes("damage"), String(g.tags));
  assert.deepEqual(g.scopes, ["aoe"]);
  assert.equal(g.area.self, true);
  assert.ok(rowIds("spellDamage", s).includes("aoe"));
  const r = row("spellDamage", "aoe", s, "Spirit Guardians");
  assert.match(r.line2, /15-ft Emanation that moves with you, you choose who it spares/);
  assert.equal(r.line2.match(/you choose who/gi).length, 1, r.line2);
  // A self area moves with the caster: the steps pick where to stand, none places the area.
  assert.deepEqual(GT.stepsFor("spellDamage", "aoe", g, s).map(x => x.id), ["mustHit", "you", "spots", "path", "rest"]);
});

test("N3 End a condition: exhaustion and petrified with Greater Restoration, frightened and stunned with Power Word Heal", () => {
  const gr = [spell("Greater Restoration", 5, {}, { type: "utility" })];
  for (const c of ["exhaustion", "petrified"]) {
    const s = summary(gr, { allyConditions: [c] });
    assert.ok(rowIds("endCondition", s).includes(c), `${c}: ${rowIds("endCondition", s)}`);
    assert.ok(row("endCondition", c, s, "Greater Restoration"), `${c} level 3`);
  }
  const ex = GT.level2("endCondition", summary(gr, { allyConditions: ["exhaustion"] })).find(r => r.id === "exhaustion");
  assert.equal(ex.label, "Exhaustion (one level)");
  const heal = [spell("Power Word Heal", 9, {}, { type: "heal" })];
  for (const c of ["frightened", "stunned"]) {
    assert.ok(rowIds("endCondition", summary(heal, { allyConditions: [c] })).includes(c), c);
  }
  assert.ok(!rowIds("endCondition", summary([spell("Lesser Restoration", 2, {}, { type: "utility" })], { allyConditions: ["exhaustion"] })).includes("exhaustion"), "no way, no row");
});

test("N3 the scene reads an ally's Exhaustion, Petrified, Frightened and Stunned", () => {
  const scene = env.gridScene();
  const me = env.mover(scene, { id: "cleric" });
  const ally = env.mover(scene, { id: "ally", x: 100, statuses: ["exhaustion", "petrified", "frightened", "stunned"] });
  const combat = env.combatOn(scene);
  combat.join(me);
  combat.join(ally);
  assert.deepEqual(summaryFor(me).allyConditions.slice().sort(), ["exhaustion", "frightened", "petrified", "stunned"]);
});

test("N4 Shared Distraction shows under Help with Improved Duplicity, as advice with no steps to pick", () => {
  const s = summary([feat("Improved Duplicity")]);
  const r = GT.level2("help", s).find(x => x.id === "sharedDistraction");
  assert.ok(r, String(rowIds("help", s)));
  assert.equal(r.label, "Shared Distraction");
  assert.match(r.line2, /Advantage on attacks against a creature within 5 ft/);
  assert.ok(!rowIds("help", summary([])).includes("sharedDistraction"));
  assert.deepEqual(GT.stepsFor("help", "sharedDistraction", null, { canReady: true }).map(x => x.id), ["rest"]);
});

test("N5 Illusion rows name the level 3 to 9 spells; Hallucinatory Terrain is not there", () => {
  const s = summary([spell("Fear", 3), spell("Hypnotic Pattern", 3)]);
  assert.ok(rowIds("illusion", s).includes("frighten"), String(rowIds("illusion", s)));
  const names = GT.level3("illusion", "frighten", s).map(r => r.name);
  assert.deepEqual(names.sort(), ["Fear", "Hypnotic Pattern"]);
  assert.match(row("illusion", "frighten", s, "Fear").line2, /30-ft Cone/);
  const more = summary([spell("Phantasmal Killer", 4), spell("Weird", 9)]);
  assert.deepEqual(GT.level3("illusion", "frighten", more).map(r => r.name).sort(), ["Phantasmal Killer", "Weird"]);
  assert.match(row("illusion", "frighten", more, "Phantasmal Killer").line2, /4d10 Psychic/);
  assert.ok(rowIds("illusion", summary([spell("Project Image", 7)])).includes("deceive"));
  assert.deepEqual(rowIds("illusion", summary([spell("Hallucinatory Terrain", 4)])), []);
});
