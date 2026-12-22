// Magic items that cast an area spell (backlog open question: "a magic item with an area spell (Wand of Web) lists as
// single target; a stay here spot adds no path point"). Each such spell is its own AoE entry with the area spots a spell
// gets. Real dnd5e 2024 data: the Wand of Web, Necklace of Fireballs and Staff of Fire from equipment24, their spells from
// spells24, and the fixture's 2024 wizard.
// Run: node --test --test-reporter=spec tests/wand-areas.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dnd5e2024 } from "usedtp-logger/test-kit";
import { flightWorld, GRID } from "./support/world.mjs";
import { settle } from "./support/settle.mjs";

const env = flightWorld();
// KIT-GAP: the planner listens for keys on document; kept here so a test can press one.
const keys = [];
globalThis.document = { addEventListener(type, fn) { keys.push([type, fn]); }, removeEventListener(type, fn) { const i = keys.findIndex(k => k[1] === fn); if (i >= 0) keys.splice(i, 1); } };
// KIT-GAP: PIXI and the canvas layers the planner draws on; drawing is not what this test checks.
const noop = () => new Proxy(function () {}, { set: () => true, get: (o, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : k === "children" ? [] : noop()), apply: () => noop(), construct: () => noop() });
globalThis.PIXI = noop();
window.removeEventListener ??= () => {}; // KIT-GAP: the world helper's window has only addEventListener
const GT = await import("../scripts/goal-tree.mjs");
const P = await import("../scripts/planner.mjs");
const { clearCastSpells, setOnCastLoaded } = await import("../scripts/cast-spells.mjs");
const { barItems } = await import("../scripts/panel-items.mjs");
const PCS = JSON.parse(readFileSync(new URL("./fixtures/npc-2024.json", import.meta.url), "utf8"));

const WEB = "Web (Wand of Web)";
env.spellPack(["Web", "Fireball", "Burning Hands", "Wall of Fire", "Slow", "Stinking Cloud", "Lightning Bolt", "Magic Missile"]);

/** The 2024 wizard holding real 2024 magic items, attuned unless told; goblins in a combat on the wizard's turn. */
function wizard(names = ["Wand of Web"], { attuned = true, goblins = [[5, 2], [6, 2]] } = {}) {
  for (const s of Array.from(globalThis.game.scenes ?? [])) s.delete?.();
  clearCastSpells();
  const scene = env.gridScene();
  Object.assign(globalThis.canvas, { app: { view: { style: {} } }, interface: noop(), stage: noop() });
  const combat = env.combatOn(scene);
  const items = names.map(n => {
    const it = Array.isArray(n) ? dnd5e2024("equipment", n[0], n[1]) : dnd5e2024("equipment", n);
    it.system.attuned = attuned;
    return it;
  });
  const wz = env.mover(scene, { id: "wz", x: 2 * GRID, y: 2 * GRID, name: "Test Wizard", actor: { ...structuredClone(PCS.wizard), _id: "a-wz", items } });
  const gobs = goblins.map(([x, y], i) => env.mover(scene, { id: `gob${i}`, x: x * GRID, y: y * GRID, disposition: -1, owner: false, name: `Test Goblin ${i}`,
    actor: { ...dnd5e2024("monsters", "Goblin Warrior"), _id: `a-gob${i}` } }));
  for (const t of [wz, ...gobs]) { for (const it of t.actor.items) env.liveActivities(it); combat.join(t); }
  combat.turnOf(wz);
  globalThis.game.user = globalThis.game.users.get("gm");
  return { wz, gobs, scene };
}

test("Wand of Web: Web is an AoE spell entry with its area, range, charges and save DC, not a single-target item", () => {
  const { wz } = wizard();
  const s = GT.summarise(wz.actor);
  const web = s.spells.find(x => x.name === WEB);
  assert.ok(web, `no Web entry: ${s.spells.map(x => x.name)}`);
  assert.deepEqual(web.scopes, ["aoe"]);
  assert.equal(web.level, 2, "Web is a level 2 spell");
  assert.deepEqual(web.area, { type: "cube", size: 20, width: null, self: false, range: 60 }, "PHB Web: 20-foot Cube within 60 feet");
  assert.ok(web.tags.includes("control"), `tags ${web.tags}`);
  assert.equal(web.effect, "7 charges left, DC 13", "the wand's 7 charges and its own DC");
  assert.equal(web.concentration, true, "Web needs Concentration even from the wand");
  assert.equal(web.save, true, "Web asks for a Dexterity save");
  const aoe = GT.level3("control", "aoe", s).find(r => r.name === WEB);
  assert.ok(aoe, `control AoE rows: ${GT.level3("control", "aoe", s).map(r => r.name)}`);
  assert.equal(aoe.item, true, "a magic item row");
  assert.equal(aoe.when, "Action", "a Magic action sorts with the actions");
  assert.match(aoe.line2, /^Magic action, 7 charges left, DC 13, Concentration/);
  assert.ok(!GT.level3("control", "single", s).some(r => /Wand of Web/.test(r.name)), "no longer a single-target row");
  assert.ok(GT.level2("control", s).some(c => c.id === "aoe"), "Control offers AoE");
});

test("an item that needs attunement casts nothing until attuned (DMG 2024 Attunement)", () => {
  const { wz } = wizard(["Wand of Web"], { attuned: false });
  assert.ok(!GT.summarise(wz.actor).spells.some(x => x.name === WEB));
});

test("Necklace of Fireballs and Staff of Fire: every item that casts an area spell is read, not only wands", () => {
  const { wz } = wizard([["Necklace of Fireballs"], ["Staff of Fire", { type: "weapon" }]]);
  const names = GT.summarise(wz.actor).spells.map(x => x.name);
  for (const n of ["Fireball (Necklace of Fireballs)", "Fireball (Staff of Fire)", "Burning Hands (Staff of Fire)"]) assert.ok(names.includes(n), `${n}: ${names}`);
  assert.ok(!names.includes("Wall of Fire (Staff of Fire)"), "a Wall of Fire has no size-and-type area to place");
  assert.equal(GT.summarise(wz.actor).spells.find(x => x.name === "Fireball (Necklace of Fireballs)").concentration, false, "Fireball needs no Concentration");
  const dmg = GT.level3("spellDamage", "aoe", GT.summarise(wz.actor)).map(r => r.name);
  assert.ok(dmg.includes("Fireball (Staff of Fire)"), `Spell damage AoE: ${dmg}`);
});

test("a spell not yet read from its compendium is loaded once, and the bar is told to draw again", async () => {
  const pack = globalThis.game.packs.get("dnd5e.spells24");
  pack.loadedIds.delete(dnd5e2024("spells", "Web")._id);
  const { wz } = wizard();
  let redraws = 0;
  setOnCastLoaded(() => redraws++);
  try {
    assert.ok(!GT.summarise(wz.actor).spells.some(x => x.name === WEB), "only the index entry so far");
    await settle(5);
    assert.equal(redraws, 1, "told to draw again once");
    assert.ok(GT.summarise(wz.actor).spells.some(x => x.name === WEB), "read after loading");
  } finally { setOnCastLoaded(null); pack.loadedIds.add(dnd5e2024("spells", "Web")._id); }
});

test("the wand's Web gets the area spots best first, and a spot on your own square asks for no click", async () => {
  const { wz, gobs } = wizard();
  P.startPlanning(wz, () => {});
  try {
    P.setGoal("control");
    P.setGoalChoice("aoe");
    P.setGoalCard(WEB);
    P.setAoe("skip");
    P.setAoe("you", "any");
    if (P.goalState().area?.step === "allies") P.setAoe("allies", "avoid");
    const area = P.goalState().area;
    assert.equal(area?.step, "spots", `step ${area?.step}`);
    const best = area.spots[0];
    assert.ok(best, "a spot");
    assert.deepEqual([...best.enemies].sort(), gobs.map(g => g.id).sort(), "the best spot catches both goblins");
    assert.equal(best.moved, 0, "within 60 ft: no move");
    assert.doesNotMatch(barItems(wz).status ?? "", /Click the lit square|Stay where you are/, "no spot picked yet");
    P.setAoe("spot", 0);
    const status = barItems(wz).status ?? "";
    assert.doesNotMatch(status, /Click the lit square/, `status: ${status}`);
    assert.match(status, /Stay where you are and use Web \(Wand of Web\)/, `status: ${status}`);
  } finally { await P.stopPlanning(false); }
});

test("Wand of Wonder: Slow lets you choose who is affected (its text: creatures of your choice), Stinking Cloud does not", () => {
  const { wz } = wizard(["Wand of Wonder"]);
  const s = GT.summarise(wz.actor);
  const slow = s.spells.find(x => x.name === "Slow (Wand of Wonder)");
  assert.equal(slow?.chooses, true, `Slow: ${JSON.stringify(slow)}`);
  assert.equal(s.spells.find(x => x.name === "Stinking Cloud (Wand of Wonder)")?.chooses, undefined);
  assert.equal(slow.save, true, "Slow asks for a Wisdom save");
});

test("a spot that needs a move still asks for the click on the lit square", async () => {
  const { wz } = wizard(["Wand of Web"], { goblins: [[19, 2], [20, 2]] });
  P.startPlanning(wz, () => {});
  try {
    P.setGoal("control");
    P.setGoalChoice("aoe");
    P.setGoalCard(WEB);
    P.setAoe("skip");
    P.setAoe("you", "any");
    if (P.goalState().area?.step === "allies") P.setAoe("allies", "avoid");
    const best = P.goalState().area.spots[0];
    assert.ok(best?.moved > 0, `the goblins are past 60 ft: the best spot moves (${JSON.stringify(best)})`);
    P.setAoe("spot", 0);
    assert.match(barItems(wz).status ?? "", /Click the lit square to stand there, then Apply/);
  } finally { await P.stopPlanning(false); }
});

test("a spell that could not be loaded is tried again on the next draw", async () => {
  const { castSpell, clearCastSpells: clear } = await import("../scripts/cast-spells.mjs");
  clear();
  const pack = globalThis.game.packs.get("dnd5e.spells24");
  const activity = { spell: { uuid: "Compendium.dnd5e.spells24.Item.notYetThere0000" } };
  assert.equal(castSpell(activity), null, "not in the compendium");
  await settle(5);
  const doc = new globalThis.Item({ ...dnd5e2024("spells", "Web"), _id: "notYetThere0000" });
  env.liveActivities(doc);
  Object.defineProperty(doc, "pack", { value: "dnd5e.spells24", enumerable: false, configurable: true });
  pack.contents.set(doc.id, doc);
  pack.loadedIds.delete(doc.id); // in the compendium now, not yet loaded
  assert.equal(castSpell(activity), null, "starts a second load");
  await settle(5);
  assert.equal(castSpell(activity)?.name, "Web", "loaded on the second try");
  pack.contents.delete(doc.id);
});

test("Wand of Magic Missiles: a spell with no area still makes the wand a single-target damage item", () => {
  const { wz } = wizard(["Wand of Magic Missiles"]);
  const s = GT.summarise(wz.actor);
  assert.deepEqual(s.items.find(i => i.name === "Wand of Magic Missiles")?.tags, ["damage"]);
  assert.ok(!s.spells.some(x => /Wand of Magic Missiles/.test(x.name)), "no AoE entry");
});

test("an index entry with activities but no target is not taken for the spell", async () => {
  const { castSpell } = await import("../scripts/cast-spells.mjs");
  const entry = dnd5e2024("spells", "Web");
  delete entry.system.target; // what an index entry that lists activities would lack
  assert.equal(castSpell({ cachedSpell: entry }), null);
});
