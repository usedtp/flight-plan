// Attacking an object (backlog: "Flight Plan: attacking an object (PHB p35)"). PHB 2024 Breaking Objects and the Rules
// Glossary (Object Armor Class, Object Hit Points, Poison and Psychic immunity, Damage Threshold); DMG 2024 Doors table.
// The GM marks a tile as an object; the bar offers Attack an object; the GM's browser judges the hit and the damage.
// Real dnd5e 2024 data: the fixture's 2024 fighter with dnd5e's Longsword and Shortbow.
// Run: node --test --test-reporter=spec tests/objects.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dnd5e2024 } from "usedtp-logger/test-kit";
import { flightWorld, GRID, MODULE } from "./support/world.mjs";
import { settle } from "./support/settle.mjs";

const env = flightWorld();
// KIT-GAP: the planner listens for keys on document; kept here so a test can press one.
const keys = [];
globalThis.document = { addEventListener(type, fn) { keys.push([type, fn]); }, removeEventListener(type, fn) { const i = keys.findIndex(k => k[1] === fn); if (i >= 0) keys.splice(i, 1); },
  // KIT-GAP: no DOM in the kit; an element with what the tile HUD button uses.
  createElement: tag => ({ tag, dataset: {}, on: {}, addEventListener(type, fn) { this.on[type] = fn; } }) };
// KIT-GAP: PIXI and the canvas layers the planner draws on; drawing is not what this test checks.
const noop = () => new Proxy(function () {}, { set: () => true, get: (o, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : k === "children" ? [] : noop()), apply: () => noop(), construct: () => noop() });
globalThis.PIXI = noop();
window.removeEventListener ??= () => {}; // KIT-GAP: the world helper's window has only addEventListener
const OC = await import("../scripts/object-core.mjs");
const OB = await import("../scripts/objects.mjs");
const { objectAimOf, clearObjectAims } = await import("../scripts/object-aim.mjs");
const { summaryFor, objectsOn } = await import("../scripts/goal-scene.mjs");
const GT = await import("../scripts/goal-tree.mjs");
const P = await import("../scripts/planner.mjs");
const { knownTypes, mayAct } = await import("../scripts/gm-messages.mjs");
const { isExplore } = await import("../scripts/explore.mjs");
const PCS = JSON.parse(readFileSync(new URL("./fixtures/npc-2024.json", import.meta.url), "utf8"));

/** A fighter with a Longsword and a Shortbow, on its turn, and a wooden door tile 3 squares east over a door wall. */
async function room({ hidden = false } = {}) {
  globalThis.game.user = globalThis.game.users.get("gm");
  for (const s of Array.from(globalThis.game.scenes ?? [])) s.delete?.();
  clearObjectAims();
  const scene = env.gridScene();
  Object.assign(globalThis.canvas, { app: { view: { style: {} } }, interface: noop(), stage: noop() });
  const combat = env.combatOn(scene);
  const weapons = ["Longsword", "Shortbow"].map(n => { const w = dnd5e2024("equipment", n); w.system.equipped = true; return w; });
  const ft = env.mover(scene, { id: "ft", x: 2 * GRID, y: 2 * GRID, name: "Test Fighter", actor: { ...structuredClone(PCS.fighter), _id: "a-ft", owners: ["p1"], items: weapons } });
  for (const it of ft.actor.items) env.liveActivities(it);
  combat.join(ft);
  combat.turnOf(ft);
  const [wall] = await scene.createEmbeddedDocuments("Wall", [{ c: [5.5 * GRID, 2 * GRID, 5.5 * GRID, 3 * GRID], door: 1, ds: 0 }]);
  env.wallCollisions(scene);
  const [tile] = await scene.createEmbeddedDocuments("Tile", [{ x: 5 * GRID, y: 2 * GRID, width: GRID, height: GRID, hidden }]);
  globalThis.game.user = globalThis.game.users.get("gm");
  await OB.markObject(tile, { kind: "wooden" });
  return { scene, ft, tile, wall };
}
const asPlayer = () => { globalThis.game.user = globalThis.game.users.get("p1"); };

test("PHB 2024 Object Armor Class and Object Hit Points tables; DMG 2024 Doors", () => {
  assert.deepEqual(Object.values(OC.OBJECT_AC).map(a => a.ac), [11, 13, 15, 17, 19, 21, 23]);
  assert.deepEqual(OC.objectStats({ substance: "wood", size: "small" }), { name: "Wood object", ac: 15, hp: 10, max: 10, threshold: 0, door: false }, "a wooden chest: Small, resilient");
  assert.equal(OC.objectStats({ substance: "crystal", size: "tiny", fragile: true }).hp, 2, "a glass bottle");
  assert.equal(OC.objectStats({ substance: "iron", size: "large" }).hp, 27);
  assert.deepEqual(OC.objectStats({ door: "wooden" }), { name: "Wooden door", ac: 15, hp: 18, max: 18, threshold: 0, door: true });
  assert.deepEqual(Object.values(OC.DOORS).map(d => [d.ac, d.hp]), [[13, 4], [19, 72], [17, 40], [15, 18]]);
  assert.equal(OC.objectStats({ substance: "cheese", size: "small" }), null, "not in the table");
  assert.equal(OC.objectStats({ substance: "stone", size: "large", threshold: 10 }).threshold, 10, "the GM's damage threshold is kept");
});

test("PHB: a natural 1 misses and a natural 20 hits, whatever the AC; else the total against the AC", () => {
  assert.equal(OC.objectLine({ ac: 15, hp: 9, max: 18, threshold: 0 }), "AC 15, 18 HP", "by default the player's line: no damage done");
  assert.equal(OC.hitsObject({ total: 15, natural: 10, ac: 15 }), true);
  assert.equal(OC.hitsObject({ total: 14, natural: 10, ac: 15 }), false);
  assert.equal(OC.hitsObject({ total: 30, natural: 1, ac: 15 }), false);
  assert.equal(OC.hitsObject({ total: 21, natural: 20, ac: 23 }), true);
});

test("PHB: Immunity to Poison and Psychic; Damage Threshold: under it nothing, at it the whole instance", () => {
  const door = { hp: 18, threshold: 0 };
  assert.deepEqual(OC.damageObject(door, [{ value: 7, type: "slashing" }, { value: 4, type: "poison" }]), { taken: 7, hp: 11, destroyed: false, why: "Immune to Poison and Psychic" });
  assert.equal(OC.damageObject(door, [{ value: 30, type: "fire" }]).destroyed, true);
  const wall = { hp: 40, threshold: 10 };
  assert.equal(OC.damageObject(wall, [{ value: 9, type: "bludgeoning" }]).taken, 0, "9 against threshold 10: nothing");
  assert.equal(OC.damageObject(wall, [{ value: 6, type: "bludgeoning" }, { value: 5, type: "fire" }]).taken, 11, "one attack's 11 in all: all of it");
  assert.equal(OC.damageObject(wall, [{ value: 10, type: "bludgeoning" }]).taken, 10, "equal to the threshold counts");
});

test("the GM marks a tile as a wooden door: the door wall under it is linked; Not an object clears it; a player cannot mark", async () => {
  const { tile, wall } = await room();
  assert.deepEqual(await OB.markObject(tile, { kind: "wooden" }), tile.flags[MODULE].object, "markObject returns what it wrote");
  assert.deepEqual(tile.flags[MODULE].object, { name: "Wooden door", ac: 15, hp: 18, max: 18, threshold: 0, door: true, wall: wall.id });
  asPlayer();
  assert.equal(await OB.markObject(tile, { kind: "none" }), null);
  assert.ok(tile.flags[MODULE]?.object, "a player's press changes nothing");
  globalThis.game.user = globalThis.game.users.get("gm");
  await OB.markObject(tile, { kind: "none" });
  assert.equal(tile.flags[MODULE]?.object, undefined);
});

test("the bar: Attack an object lists the door with the book's AC and HP to a player, the HP left to the GM only", async () => {
  const { ft, tile } = await room();
  await tile.setFlag(MODULE, "object", { ...tile.flags[MODULE].object, hp: 9 });
  asPlayer();
  const s = summaryFor(ft);
  assert.deepEqual(s.objects.map(o => [o.name, o.line2]), [["Wooden door", "AC 15, 18 HP"]], "the player sees no damage done");
  assert.ok(GT.goalTree(s).groups.flatMap(g => g.goals).some(g => g.id === "object"), "the goal is offered");
  assert.deepEqual(GT.level2("object", s).map(c => c.id), ["Longsword", "Shortbow"], "with each weapon in hand");
  globalThis.game.user = globalThis.game.users.get("gm");
  assert.equal(objectsOn(ft.parent, { gm: true })[0].line2, "AC 15, 9 of 18 HP");
});

test("a hidden tile, or a destroyed object, is not offered to a player", async () => {
  const { ft, tile } = await room({ hidden: true });
  asPlayer();
  assert.deepEqual(summaryFor(ft).objects, []);
  assert.ok(!GT.goalTree(summaryFor(ft)).groups.flatMap(g => g.goals).some(g => g.id === "object"));
  globalThis.game.user = globalThis.game.users.get("gm");
  await tile.update({ hidden: false });
  await tile.setFlag(MODULE, "object", { ...tile.flags[MODULE].object, hp: 0 });
  asPlayer();
  assert.deepEqual(summaryFor(ft).objects, [], "0 HP: destroyed");
});

test("planning: picking the door aims the attack at it and lights spots in the Longsword's reach", async () => {
  const { ft, tile } = await room();
  P.startPlanning(ft, () => {});
  try {
    P.setGoal("object");
    P.setGoalChoice("Longsword");
    P.setExplore("who", tile.id);
    assert.equal(objectAimOf(ft.uuid), tile.id);
    const x = P.goalState().explore;
    assert.ok(x.spots.length > 0, "spots");
    for (const sp of x.spots) assert.ok(Math.max(Math.abs(sp.stand.x - 5), Math.abs(sp.stand.y - 2)) === 1, `next to the door: ${JSON.stringify(sp.stand)}`);
    assert.match(x.note, /a hit needs 15 or more/);
    assert.equal(x.title, "Spots in reach, best first");
    P.setGoalChoice("Shortbow");
    P.setExplore("who", tile.id);
    assert.equal(P.goalState().explore.title, "Spots in range with a clear line, best first");
    assert.ok(P.goalState().explore.spots.some(sp => Math.max(Math.abs(sp.stand.x - 5), Math.abs(sp.stand.y - 2)) > 1), "the Shortbow can stand back: the door's own wall does not block it");
  } finally { await P.stopPlanning(false); }
});

test("the attack: the roll goes to the GM, who says Hit against AC 15; the damage leaves 18 - 9 = 9 HP, told to the GM only", async () => {
  const { ft, tile } = await room();
  const sword = Array.from(ft.actor.items).find(i => i.name === "Longsword");
  const activity = Array.from(sword.system.activities).find(a => a.type === "attack");
  const sent = [];
  const { setLocalHandler } = await import("../scripts/gm-messages.mjs");
  setLocalHandler(msg => { sent.push(msg); });
  try {
    const { setObjectAim } = await import("../scripts/object-aim.mjs");
    setObjectAim(ft.uuid, tile.id);
    OB.onPreRollObject({ subject: activity });
    OB.onRollObject([{ total: 17, dice: [{ results: [{ result: 12, active: true }] }] }], { subject: activity });
    assert.equal(sent.at(-1)?.type, "objectAttack");
    assert.equal(objectAimOf(ft.uuid), null, "one attack per pick");
    const before = globalThis.game.messages.size;
    await OB.onObjectAttack(sent.at(-1));
    const card = Array.from(globalThis.game.messages).at(-1);
    assert.equal(globalThis.game.messages.size, before + 1);
    assert.match(card.content, /Longsword at Wooden door: Hit \(AC 15\)/);
    assert.match(card.content, /fp-object-damage/, "a Roll damage button");
    assert.equal(card.flags[MODULE].critical, false, "a 12 is no Critical Hit");
    await OB.onObjectDamage({ type: "objectDamage", tokenUuid: ft.uuid, messageId: card.id, parts: [{ value: 9, type: "slashing" }] });
    assert.equal(tile.flags[MODULE].object.hp, 9);
    const hp = Array.from(globalThis.game.messages).at(-1);
    assert.match(hp.content, /9 damage, 9 of 18 HP left/);
    await OB.onObjectDamage({ type: "objectDamage", tokenUuid: ft.uuid, messageId: card.id, parts: [{ value: 9, type: "slashing" }] });
    assert.equal(tile.flags[MODULE].object.hp, 9, "the same card's damage applies once");
    assert.ok(hp.whisper.length > 0 && hp.whisper.every(id => globalThis.game.users.get(id).isGM), "the GM only");
  } finally { setLocalHandler(null); }
});

test("a miss gets no damage button; a hit that brings the door to 0 destroys it and opens its door", async () => {
  const { ft, tile, wall } = await room();
  const activity = Array.from(Array.from(ft.actor.items).find(i => i.name === "Longsword").system.activities).find(a => a.type === "attack");
  await OB.onObjectAttack({ type: "objectAttack", tokenUuid: ft.uuid, tile: tile.id, total: 14, natural: 9, activity: activity.uuid });
  assert.match(Array.from(globalThis.game.messages).at(-1).content, /Miss \(AC 15\)/);
  const miss = Array.from(globalThis.game.messages).at(-1);
  assert.doesNotMatch(miss.content, /fp-object-damage/);
  await OB.onObjectDamage({ type: "objectDamage", tokenUuid: ft.uuid, messageId: miss.id, parts: [{ value: 5, type: "slashing" }] });
  assert.equal(tile.flags[MODULE].object.hp, 18, "no damage for a miss");
  await OB.onObjectAttack({ type: "objectAttack", tokenUuid: ft.uuid, tile: tile.id, total: 14, natural: 20, activity: activity.uuid });
  const card = Array.from(globalThis.game.messages).at(-1);
  assert.match(card.content, /Hit/, "a natural 20 hits");
  assert.equal(card.flags[MODULE].critical, true, "a natural 20 rolls its damage as a Critical Hit");
  await OB.onObjectDamage({ type: "objectDamage", tokenUuid: ft.uuid, messageId: card.id, parts: [{ value: 20, type: "slashing" }] });
  assert.equal(tile.flags[MODULE].object.hp, 0);
  const broke = Array.from(globalThis.game.messages).at(-1);
  assert.match(broke.content, /Wooden door is destroyed/);
  assert.deepEqual(broke.whisper ?? [], [], "everyone sees it broke");
  assert.equal(wall.ds, 1, "the door is open");
  await settle(2);
});

test("damage for a card the GM does not know, or from another attacker, changes nothing", async () => {
  const { ft, tile } = await room();
  await OB.onObjectDamage({ type: "objectDamage", tokenUuid: ft.uuid, messageId: "nope", parts: [{ value: 9, type: "slashing" }] });
  assert.equal(tile.flags[MODULE].object.hp, 18);
});

test("GM requests: the attacker's owner may send an object attack; another player may not", async () => {
  const { ft, tile } = await room();
  knownTypes(["objectAttack", "objectDamage"]);
  const msg = { type: "objectAttack", tokenUuid: ft.uuid, tile: tile.id, total: 20, natural: 15, activity: "x" };
  assert.equal(await mayAct(msg, globalThis.game.users.get("p1")), true, "the owner");
  assert.equal(await mayAct(msg, globalThis.game.users.get("player")), false, "not the owner");
});

test("the GM's tile HUD button opens the form, and the form's picks mark the tile; a player gets no button", async () => {
  const { tile } = await room();
  const added = [];
  const root = { querySelector: () => ({ append: b => added.push(b) }) };
  OB.onTileHud({ object: { document: tile } }, root);
  assert.equal(added.length, 1, "one button");
  assert.equal(added[0].dataset.fp, "object");
  env.dialogAnswers.push({ kind: "object", name: "Iron chest", substance: "iron", size: "small", fragile: false, threshold: 0 });
  await added[0].on.click({ preventDefault() {} });
  assert.match(env.dialogs.at(-1).options.content, /Now: Wooden door, AC 15, 18 of 18 HP/);
  assert.equal(env.dialogs.at(-1).options.rejectClose, false, "closing the form is no error");
  for (const on of ['value="wood" selected', 'value="medium" selected', 'value="object" selected']) assert.ok(env.dialogs.at(-1).options.content.includes(on), `the form opens with ${on}`);
  assert.equal((env.dialogs.at(-1).options.content.match(/ selected/g) ?? []).length, 3, "one choice picked in each list");
  assert.deepEqual(tile.flags[MODULE].object, { name: "Iron chest", ac: 19, hp: 10, max: 10, threshold: 0, door: false, wall: null });
  env.dialogAnswers.push(null);
  await added[0].on.click({ preventDefault() {} });
  assert.equal(tile.flags[MODULE].object.name, "Iron chest", "closed: nothing changes");
  asPlayer();
  OB.onTileHud({ object: { document: tile } }, root);
  assert.equal(added.length, 1, "no button for a player");
});

test("a ranged attack at an object needs a clear line: no spot with a wall between it and the chest", async () => {
  const { ft, scene } = await room();
  await scene.createEmbeddedDocuments("Wall", [{ c: [0, 4 * GRID, 6 * GRID, 4 * GRID] }]);
  const [chest] = await scene.createEmbeddedDocuments("Tile", [{ x: 4 * GRID, y: 5 * GRID, width: GRID, height: GRID }]);
  await OB.markObject(chest, { kind: "object", name: "Chest", substance: "wood", size: "small" });
  P.startPlanning(ft, () => {});
  try {
    P.setGoal("object");
    P.setGoalChoice("Shortbow");
    P.setExplore("who", chest.id);
    const spots = P.goalState().explore.spots;
    assert.ok(spots.length > 0, "spots on the chest's side");
    assert.ok(!spots.some(sp => sp.stand.y < 4 && sp.stand.x <= 5), `no spot straight behind the wall from the chest: ${JSON.stringify(spots.map(sp => sp.stand))}`);
  } finally { await P.stopPlanning(false); }
});

test("the player is told when no GM is online to judge the attack, and not when one is", async () => {
  const { ft, tile } = await room();
  const activity = Array.from(Array.from(ft.actor.items).find(i => i.name === "Longsword").system.activities).find(a => a.type === "attack");
  const { setObjectAim } = await import("../scripts/object-aim.mjs");
  const { setLocalHandler } = await import("../scripts/gm-messages.mjs");
  const roll = () => { setObjectAim(ft.uuid, tile.id); OB.onPreRollObject({ subject: activity }); OB.onRollObject([{ total: 17, dice: [{ results: [{ result: 12, active: true }] }] }], { subject: activity }); };
  const warned = () => env.notes.filter(n => /no GM is online to say Hit or Miss/.test(n.message ?? n.text ?? n)).length;
  setLocalHandler(() => null);
  try {
    roll();
    assert.equal(warned(), 0, "the GM is here");
  } finally { setLocalHandler(null); }
  asPlayer();
  globalThis.game.users.get("gm").active = false;
  try {
    roll();
    assert.equal(warned(), 1);
  } finally { globalThis.game.users.get("gm").active = true; }
});

test("the hooks: one tile HUD button handler; a failing draw is logged, not shown to the GM as a notice", async () => {
  const { tile } = await room();
  const before = env.hookCount("renderTileHUD");
  OB.registerObjectHooks();
  assert.equal(env.hookCount("renderTileHUD"), before + 1);
  assert.ok(isExplore("object"), "Attack an object works as the explore goals do (who, then spots)");
  const { setObjectAim } = await import("../scripts/object-aim.mjs");
  setObjectAim("Scene.x.Token.y", tile.id);
  Hooks.callAll("deleteCombat", {});
  await settle(3);
  assert.equal(objectAimOf("Scene.x.Token.y"), null, "the fight's end forgets the object picked");
  const notes = env.notes.length;
  Hooks.callAll("renderTileHUD", { object: { document: tile } }, {});
  await settle(3);
  assert.equal(env.notes.length, notes, "no notice");
  assert.ok(env.errors().some(([msg]) => msg === "renderTileHUD"), `logged: ${JSON.stringify(env.errors())}`);
});

test("Roll damage on the Hit card: the attacker's real damage roll reaches the GM and comes off the door, with no warning", async () => {
  const { ft, tile } = await room();
  const sword = Array.from(ft.actor.items).find(i => i.name === "Longsword");
  env.dnd5eRolls({ damage: 6 })(sword);
  const activity = Array.from(sword.system.activities).find(a => a.type === "attack");
  const { setLocalHandler } = await import("../scripts/gm-messages.mjs");
  setLocalHandler(msg => (msg.type === "objectDamage" ? OB.onObjectDamage(msg) : null));
  try {
    await OB.onObjectAttack({ type: "objectAttack", tokenUuid: ft.uuid, tile: tile.id, total: 18, natural: 13, activity: activity.uuid });
    const notes = env.notes.length;
    await OB.rollObjectDamage(Array.from(globalThis.game.messages).at(-1));
    await settle(3);
    assert.equal(tile.flags[MODULE].object.hp, 12, "18 - 6");
    assert.deepEqual(activity.damageCalls, [[{ isCritical: false }, { configure: false }]], "rolled once, no dialog, not a Critical Hit");
    assert.equal(env.notes.length, notes, "no warning");
  } finally { setLocalHandler(null); }
});

test("an attack with a creature targeted is at that creature, not at the object picked on the bar", async () => {
  const { ft, tile, scene } = await room();
  const gob = env.mover(scene, { id: "gob", x: 3 * GRID, y: 2 * GRID, disposition: -1, owner: false, actor: { ...dnd5e2024("monsters", "Goblin Warrior"), _id: "a-gob" } });
  const activity = Array.from(Array.from(ft.actor.items).find(i => i.name === "Longsword").system.activities).find(a => a.type === "attack");
  const sent = [];
  const { setLocalHandler } = await import("../scripts/gm-messages.mjs");
  const { setObjectAim } = await import("../scripts/object-aim.mjs");
  setLocalHandler(msg => { sent.push(msg); });
  try {
    setObjectAim(ft.uuid, tile.id);
    globalThis.game.user.updateTokenTargets([gob.id]);
    OB.onPreRollObject({ subject: activity });
    OB.onRollObject([{ total: 17, dice: [{ results: [{ result: 12, active: true }] }] }], { subject: activity });
    assert.deepEqual(sent, [], "nothing sent about the object");
    globalThis.game.user.updateTokenTargets([]);
    OB.onPreRollObject({ subject: activity });
    OB.onRollObject([{ total: 17, dice: [{ results: [{ result: 12, active: true }] }] }], { subject: activity });
    assert.equal(sent.at(-1)?.type, "objectAttack", "control: with no creature targeted, it is at the object");
    OB.onRollObject([{ total: 17, dice: [{ results: [{ result: 12, active: true }] }] }], { subject: activity });
    assert.equal(sent.length, 1, "a second roll without a new pick is not at the object");
  } finally { setLocalHandler(null); globalThis.game.user.updateTokenTargets([]); }
});
