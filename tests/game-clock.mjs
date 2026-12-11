// B97: area spells on the map (05c section 19.6). Run: node tests/game-clock.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./support/logger.mjs";
let pass = 0, failN = 0;
const test = async (name, fn) => { try { await fn(); pass++; console.log("ok  ", name); } catch (e) { failN++; console.log("FAIL", name, "\n   ", e.stack); } };

const errors = [];
const logger = { error: (m, e) => errors.push([m, e?.message]), warn: (m, d) => errors.push([m, JSON.stringify(d)]), info() {}, debug() {},
  guard: async (label, fn) => { try { return await fn(); } catch (err) { errors.push([label, err.message]); } } };
const gm = { id: "gm", name: "GM", isGM: true };
const player = { id: "p1", name: "Player", isGM: false };
const users = { activeGM: gm };
globalThis.Hooks = { on() {}, once() {} };
globalThis.game = { user: gm, users, combat: null, combats: [], scenes: [], modules: { get: id => id === "usedtp-logger" ? { api: { register: () => logger } } : null } };

const clock = () => import("../scripts/game-clock.mjs");
const areas = () => import("../scripts/areas.mjs");

/* ---- A scene, its Regions and a combat, as plain objects. ---- */
function makeScene(id = "s1") {
  const scene = { id, regions: [] };
  scene.regions.get = rid => scene.regions.find(r => r.id === rid);
  scene.deleteEmbeddedDocuments = async (type, ids) => {
    assert.equal(type, "Region");
    for (const rid of ids) { const i = scene.regions.findIndex(r => r.id === rid); assert.ok(i >= 0, `${rid} is on the scene`); scene.regions.splice(i, 1); }
  };
  return scene;
}
function makeRegion(scene, id, data = {}) {
  const region = { id, parent: scene, name: "Area", writes: 0, ...structuredClone(data), flags: structuredClone(data.flags ?? {}) };
  region.update = async change => {
    region.writes++;
    if ("name" in change) region.name = change.name;
    if ("flags.flight-plan.area" in change) (region.flags["flight-plan"] ??= {}).area = structuredClone(change["flags.flight-plan.area"]);
  };
  region.delete = async () => { await scene.deleteEmbeddedDocuments("Region", [id]); };
  scene.regions.push(region);
  return region;
}
function makeCombat(scene, ids, extra = {}) {
  const combatants = ids.map(id => ({ id, sceneId: scene.id, actor: { uuid: `Actor.${id}` }, token: { uuid: `Token.${id}`, parent: scene } }));
  return { id: "cb1", started: true, round: 1, turns: combatants, combatants, ...extra };
}
const activityFor = (actor, item, duration) => ({ actor: { uuid: actor }, item: { uuid: item }, duration });
/** A cast as dnd5e does it: the casting browser fills the Region data, then the Region exists for everyone. */
async function cast(scene, id, { actor = "c1", item = "Item.grease", duration = { units: "minute", value: "1" }, user = gm } = {}) {
  const A = await areas();
  const data = [{ name: "Grease [GM]", flags: { dnd5e: { item, origin: `Token.${actor}` } } }];
  A.stampCast(activityFor(`Actor.${actor}`, item, duration), data);
  game.user = user;
  const region = makeRegion(scene, id, data[0]);
  await A.onRegionCreated(region);
  game.user = gm;
  return region;
}

await test("N1 areaEnd: 1 minute cast in round 3", async () => {
  const { areaEnd } = await clock();
  assert.deepEqual(areaEnd({ units: "minute", value: 1, round: 3, combatantId: "c1" }), { at: "turnStart", round: 13, combatantId: "c1" });
  // dnd5e keeps the value as a formula string; a round or a turn counts as one round.
  assert.deepEqual(areaEnd({ units: "round", value: "3", round: 3, combatantId: "c1" }), { at: "turnStart", round: 6, combatantId: "c1" });
  assert.deepEqual(areaEnd({ units: "turn", value: "1", round: 3, combatantId: "c1" }), { at: "turnStart", round: 4, combatantId: "c1" });
});
await test("N2 areaEnd: instantaneous", async () => {
  const { areaEnd } = await clock();
  assert.deepEqual(areaEnd({ units: "inst", value: "", round: 3, combatantId: "c1" }), { at: "turnEnd", round: 3 });
});
await test("N3 areaEnd: no count", async () => {
  const { areaEnd } = await clock();
  assert.equal(areaEnd({ units: "spec", value: "1", round: 3, combatantId: "c1" }), null);
  assert.equal(areaEnd({ units: "minute", value: "", round: 3, combatantId: "c1" }), null);
  assert.equal(areaEnd({ units: "perm", value: "1", round: 3, combatantId: "c1" }), null);
  assert.equal(areaEnd({ units: "minute", value: 1 }), null);
  assert.equal(areaEnd({ units: "inst" }), null);
});
await test("N4 areaEnd: 1 hour", async () => {
  const { areaEnd } = await clock();
  assert.equal(areaEnd({ units: "hour", value: 1, round: 1, combatantId: "c1" }).round, 601);
});
await test("N5 areaLabel", async () => {
  const { areaLabel } = await clock();
  for (const [rounds, text] of [[9, "9 rounds (54 s) left"], [10, "10 rounds (1 min) left"], [1, "1 round (6 s) left"],
    [600, "600 rounds (60 min) left"], [15, "15 rounds (1 min) left"], [599, "599 rounds (59 min) left"]]) assert.equal(areaLabel(rounds), text);
});
await test("N6 areaDue", async () => {
  const { areaDue, areaRoundsLeft } = await clock();
  const end = { at: "turnStart", round: 11, combatantId: "c1" }, order = ["c2", "c1", "c3"];
  for (const [round, combatantId, due] of [[10, "c1", false], [11, "c2", false], [11, "c1", true], [11, "c3", true], [12, "c2", true]]) {
    assert.equal(areaDue(end, { round, combatantId }, order), due, `round ${round} ${combatantId}`);
  }
  assert.equal(areaDue({ at: "turnEnd", round: 3 }, { round: 3, combatantId: "c2" }, order), true);
  // The count on the name: whole rounds to the end round, never 0 while the area is still there.
  assert.equal(areaRoundsLeft(end, 1), 10);
  assert.equal(areaRoundsLeft(end, 2), 9);
  assert.equal(areaRoundsLeft(end, 11), 1);
});
await test("N7 concentration match", async () => {
  const { concentrationAreas } = await areas();
  const scene = makeScene();
  const area = (id, itemUuid, actorUuid) => makeRegion(scene, id, { flags: { "flight-plan": { area: { itemUuid, actorUuid } } } });
  area("first", "Item.A", "Actor.X"); area("otherActor", "Item.A", "Actor.Y"); area("otherItem", "Item.B", "Actor.X");
  makeRegion(scene, "hand", {});
  const effect = { statuses: new Set(["concentrating"]), parent: { documentName: "Actor", uuid: "Actor.X" }, flags: { dnd5e: { item: { uuid: "Item.A" } } } };
  assert.deepEqual(concentrationAreas(scene.regions, effect), ["first"]);
  assert.deepEqual(concentrationAreas(scene.regions, { ...effect, statuses: new Set(["prone"]) }), []);
  assert.deepEqual(concentrationAreas(scene.regions, { ...effect, parent: { documentName: "Item", uuid: "Actor.X" } }), []);
});
await test("N8 area hooks in the dry run", async () => {
  const { registerAreaHooks } = await areas();
  const names = [];
  registerAreaHooks((name, fn) => { assert.equal(typeof fn, "function"); names.push(name); });
  assert.deepEqual(names.sort(), ["combatTurnChange", "createRegion", "deleteActiveEffect", "dnd5e.createMeasuredTemplate"]);
  const read = f => readFileSync(new URL(`../scripts/${f}`, import.meta.url), "utf8");
  assert.match(read("main.mjs"), /^registerAreaHooks\(/m, "main.mjs calls registerAreaHooks");
  const dryRun = read("selftest.mjs").split("export async function dryRunSetup")[1] ?? "";
  assert.match(dryRun, /registerAreaHooks\(/, "dryRunSetup calls registerAreaHooks");
});
await test("N9 a player's cast is counted by the active GM, and only by the active GM", async () => {
  errors.length = 0;
  const scene = makeScene();
  const combat = makeCombat(scene, ["c2", "c1"]);
  game.combat = combat; game.combats = [combat]; game.scenes = [scene];
  // The player's browser creates the Region; the same Region seen by a player browser is not written there.
  const A = await areas();
  const data = [{ name: "Grease [Player]", flags: { dnd5e: { item: "Item.grease", origin: "Token.c1" } } }];
  assert.notEqual(A.stampCast(activityFor("Actor.c1", "Item.grease", { units: "minute", value: "1", concentration: false }), data), false, "never cancels the cast");
  assert.equal(data[0].flags.dnd5e.item, "Item.grease", "dnd5e's own flags stay");
  const region = makeRegion(scene, "r1", data[0]);
  game.user = player;
  await A.onRegionCreated(region);
  assert.equal(region.writes, 0, "a player browser writes nothing");
  game.user = gm;
  await A.onRegionCreated(region);
  assert.equal(region.name, "Grease [Player]: 10 rounds (1 min) left");
  assert.deepEqual(region.flags["flight-plan"].area, { itemUuid: "Item.grease", actorUuid: "Actor.c1", concentration: false,
    baseName: "Grease [Player]", combatId: "cb1", combatantId: "c1", end: { at: "turnStart", round: 11, combatantId: "c1" } });
  // A Region nobody cast is never touched.
  const hand = makeRegion(scene, "hand", { name: "Hand area" });
  await A.onRegionCreated(hand);
  assert.equal(hand.writes, 0);
  assert.deepEqual(errors, []);
});
await test("N10 out of combat: stored without a count, the name stays", async () => {
  errors.length = 0;
  const scene = makeScene();
  const combat = makeCombat(scene, ["c2", "c3"]);
  game.combat = combat; game.combats = [combat]; game.scenes = [scene];
  const outside = await cast(scene, "r1", { actor: "c1" });
  assert.equal(outside.flags["flight-plan"].area.end, null, "the caster is not in the combat");
  assert.equal(outside.name, "Grease [GM]");
  game.combat = { ...makeCombat(scene, ["c1"]), started: false }; game.combats = [game.combat];
  const unstarted = await cast(scene, "r2", { actor: "c1" });
  assert.equal(unstarted.flags["flight-plan"].area.end, null, "the combat has not started");
  assert.equal(unstarted.name, "Grease [GM]");
  assert.deepEqual(errors, []);
});
await test("N11 turn changes delete due areas and count the others down, active GM only", async () => {
  errors.length = 0;
  const scene = makeScene();
  const combat = makeCombat(scene, ["c1", "c2"]);
  game.combat = combat; game.combats = [combat]; game.scenes = [scene];
  const A = await areas();
  const now = await cast(scene, "inst", { item: "Item.hands", duration: { units: "inst", value: "" } });
  assert.equal(now.name, "Grease [GM]: ends this turn");
  const grease = await cast(scene, "grease");
  makeRegion(scene, "hand", { name: "Hand area" });
  const turn = async (round, combatantId, priorRound, priorId) => {
    combat.round = round;
    await A.onTurnChange(combat, { round: priorRound, combatantId: priorId }, { round, combatantId });
  };
  game.user = player;
  await turn(1, "c2", 1, "c1");
  assert.equal(scene.regions.length, 3, "a player browser deletes nothing");
  game.user = gm;
  await turn(1, "c1", 1, "c1");
  assert.equal(scene.regions.length, 3, "a renumbered turn is no turn change");
  await A.onTurnChange({ ...combat, id: "other" }, { round: 1, combatantId: "c1" }, { round: 1, combatantId: "c2" });
  assert.equal(scene.regions.length, 3, "another combat's turn changes nothing");
  await turn(1, "c2", 1, "c1");
  assert.deepEqual(scene.regions.map(r => r.id), ["grease", "hand"]);
  await turn(2, "c1", 1, "c2");
  assert.equal(grease.name, "Grease [GM]: 9 rounds (54 s) left");
  await turn(11, "c1", 10, "c2");
  assert.deepEqual(scene.regions.map(r => r.id), ["hand"]);
  assert.deepEqual(errors, []);
});
await test("N12 Concentration ending removes the area in every scene, active GM only", async () => {
  errors.length = 0;
  const one = makeScene("s1"), two = makeScene("s2");
  game.combat = null; game.combats = []; game.scenes = [one, two];
  const A = await areas();
  await cast(one, "web", { item: "Item.web" });
  await cast(two, "web2", { item: "Item.web" });
  await cast(one, "fog", { actor: "c2", item: "Item.fog" });
  const effect = { statuses: new Set(["concentrating"]), parent: { documentName: "Actor", uuid: "Actor.c1" }, flags: { dnd5e: { item: { uuid: "Item.web" } } } };
  game.user = player;
  await A.onEffectDeleted(effect);
  assert.equal(one.regions.length + two.regions.length, 3, "a player browser deletes nothing");
  game.user = gm;
  await A.onEffectDeleted(effect);
  assert.deepEqual([...one.regions, ...two.regions].map(r => r.id), ["fog"]);
  assert.deepEqual(errors, []);
});

console.log(`\n${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
