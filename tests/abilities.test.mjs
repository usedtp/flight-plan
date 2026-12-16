// B68: class, species and weapon mastery abilities show in the goals (0.49.0).
// Run: node --test --test-reporter=spec tests/abilities.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { flightWorld } from "./support/world.mjs";

flightWorld();
const GT = await import("../scripts/goal-tree.mjs");
const { featureAbilities, masteryAbilities, MASTERY_WORDS, masteryLine, attacksPerAction, isPactWeapon } = await import("../scripts/abilities-core.mjs");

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

/* ---- 05 29.1 mastery words and 29.2 Extra Attack (release 29A) ---- */
const known = ["warhammer", "handaxe", "greatsword"];
const held = (name, mastery) => ({ name, mastery, baseItem: name.toLowerCase() });

test("29.1 mastery line: a mastered weapon says what its mastery does, a weapon not mastered says nothing", () => {
  assert.equal(masteryLine(held("Warhammer", "push"), known), "Push: hit, push it up to 10 ft away (Large or smaller)");
  assert.equal(masteryLine(held("Handaxe", "vex"), known), "Vex: hit and deal damage, Advantage on your next attack on it");
  assert.equal(masteryLine(held("Greatsword", "graze"), known), "Graze: on a miss, damage equal to your ability modifier");
  assert.equal(masteryLine(held("Club", "slow"), known), null);
  assert.equal(masteryLine(held("Torch", ""), ["torch"]), null, "no mastery, no line");
  assert.equal(masteryLine({ name: "Warhammer +1", mastery: "push", baseItem: "warhammer" }, new Set(known)),
    "Push: hit, push it up to 10 ft away (Large or smaller)", "mastered by its base weapon, from dnd5e's Set");
});

test("29.1 eight masteries, each with words; the goal rows use the same words and stay Topple, Push, Sap, Slow only", () => {
  assert.deepEqual(Object.keys(MASTERY_WORDS).sort(), ["cleave", "graze", "nick", "push", "sap", "slow", "topple", "vex"]);
  assert.ok(Object.values(MASTERY_WORDS).every(Boolean), JSON.stringify(MASTERY_WORDS));
  const all = Object.keys(MASTERY_WORDS).map(m => ({ name: m, mastery: m, baseItem: m }));
  const rows = masteryAbilities(all, Object.keys(MASTERY_WORDS));
  assert.deepEqual(rows.map(r => r.name).sort(), ["push (Push)", "sap (Sap)", "slow (Slow)", "topple (Topple)"]);
  for (const r of rows) {
    const m = r.name.split(" ")[0];
    assert.equal(r.line2.toLowerCase(), `weapon mastery. ${MASTERY_WORDS[m]}`.toLowerCase(), r.name);
  }
});

const light = (name, mastery) => ({ name, type: "weapon", system: { equipped: true, mastery, type: { baseItem: name.toLowerCase() }, properties: ["lgt"] } });

test("29.1 Nick: the second Light weapon row says it takes no Bonus Action, only when the Nick weapon is mastered", () => {
  const rows = mastery => GT.level2("baAttack", summary([light("Dagger", "nick"), light("Shortsword", "vex")], mastery));
  assert.deepEqual(rows(["dagger", "shortsword"]).map(r => r.label), ["Light attack (Nick), no Bonus Action"]);
  assert.equal(rows(["dagger", "shortsword"])[0].id, "Second Light weapon", "the same choice, so it lists the Light weapons");
  assert.deepEqual(rows(["shortsword"]).map(r => r.label), ["Second Light weapon"]);
});

test("29.2 attacks per Attack action: the highest Extra Attack wins; the pact invocations count with the pact weapon only", () => {
  const n = (features, weapon) => attacksPerAction({ features }, weapon);
  const pact = { name: "Longsword (Pact Weapon)" };
  const plain = { name: "Longsword" };
  assert.equal(n([], plain), 1);
  assert.equal(n(["Extra Attack"], plain), 2);
  assert.equal(n(["Extra Attack", "Two Extra Attacks"], plain), 3);
  assert.equal(n(["Three Extra Attacks"], plain), 4);
  assert.equal(n(["Thirsting Blade"], pact), 2);
  assert.equal(n(["Thirsting Blade"], plain), 1);
  assert.equal(n(["Thirsting Blade", "Devouring Blade"], pact), 3);
  assert.equal(n(["Extra Attack", "Thirsting Blade"], pact), 2, "they do not add up");
  assert.equal(n(["Extra Attack"], null), 2, "no weapon picked yet");
});

test("29.1 the mastery words are a line of their own under the weapon's name, not beside it", async () => {
  const { readFileSync } = await import("node:fs");
  const css = readFileSync(new URL("../styles/flight-plan.css", import.meta.url), "utf8");
  assert.match(css, /#flight-plan-panel button:has\(> \.fp-l3\) \{[^}]*flex-wrap: wrap;[^}]*height: auto;/, "the button may wrap and grow");
  assert.match(css, /#flight-plan-panel \.fp-l3 \{[^}]*flex-basis: 100%;/, "the words take a whole line");
});

test("29.2 pact weapon: known by Pact of the Blade's enchantment or the name it gives", () => {
  assert.equal(isPactWeapon({ name: "Longsword (Pact Weapon)" }), true);
  assert.equal(isPactWeapon({ name: "Fang", effects: [{ type: "enchantment", name: "Pact Weapon", disabled: false }] }), true);
  assert.equal(isPactWeapon({ name: "Fang", effects: [{ type: "enchantment", name: "Pact Weapon", disabled: true }] }), false);
  assert.equal(isPactWeapon({ name: "Longsword", effects: [] }), false);
  assert.equal(isPactWeapon(null), false);
});
