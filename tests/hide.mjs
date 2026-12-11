// Hide, sight and Opportunity Attacks (0.12.0). Run: node tests/hide.mjs
import assert from "node:assert/strict";
import { escapeHTML } from "./support/foundry.mjs";
import "./support/logger.mjs";
let pass = 0, failN = 0;
const test = async (name, fn) => { try { await fn(); pass++; console.log("ok  ", name); } catch (e) { failN++; console.log("FAIL", name, "\n   ", e.stack); } };

const errors = [], chat = [], sent = [], settings = new Map();
const logger = { error: (m, e) => errors.push([m, e?.message]), warn() {}, info() {}, debug() {},
  guard: async (label, fn) => { try { return await fn(); } catch (err) { errors.push([label, err.message]); } } };
globalThis.foundry = { utils: { randomID: () => "id", escapeHTML, deepClone: o => structuredClone(o) }, applications: { apps: {}, api: {} } };
globalThis.CONST = { GRID_TYPES: { GRIDLESS: 0 } };
globalThis.ui = { notifications: { info() {}, warn() {} } };
globalThis.ChatMessage = { getWhisperRecipients: () => [{ id: "gm" }], create: async d => { const m = { id: "m" + chat.length, ...d, getFlag: (mod, k) => m.flags[mod]?.[k], update: async c => Object.assign(m, c) }; chat.push(m); return m; } };
const combat = { id: "c1", round: 1, turn: 0, started: true, scene: null, combatants: [] };
globalThis.game = {
  combat, user: { id: "gm", name: "GM", isGM: true, isActiveGM: true }, users: Object.assign([], { get: () => ({ id: "gm", isGM: true }), activeGM: { id: "gm" } }),
  messages: chat, socket: { emit: (c, m) => sent.push(m) },
  modules: { get: id => id === "usedtp-logger" ? { api: { register: () => logger } } : { version: "0.12.0" } },
  settings: { get: (m, k) => settings.get(k) }
};
globalThis.canvas = { ready: true, scene: { id: "s1" }, dimensions: { maxR: 9999 }, grid: { size: 100, distance: 5, type: 1 },
  visibility: { _createVisibilityTestConfig: (points, o) => ({ points, ...o }) } };
// A fake sight world: a wall between x < wallX and x >= wallX blocks sight; Invisible targets need seeAll.
let wallX = Infinity;
const mode = (sightType, invisibleToo = false) => ({ testVisibility(source, { range }, config) {
  if (!range) return false;
  if (sightType && source.blinded.blind) return false;
  if (!invisibleToo && config.object?.document.actor.statuses.has("invisible")) return false;
  return (source.data.x < wallX) === (config.points[0].x < wallX);
} });
globalThis.CONFIG = {
  DND5E: { statusEffects: {}, skills: {} },
  Canvas: {
    visionSourceClass: class { constructor() { this.blinded = {}; } initialize(d) { this.data = d; } destroy() { this.destroyed = true; } },
    detectionModes: { lightPerception: mode(true), basicSight: mode(true), seeAll: mode(true, true), blindsight: mode(false, true), seeInvisibility: mode(true, true) }
  }
};
const docs = new Map();
globalThis.fromUuid = async u => docs.get(u);

function token(id, { x = 0, disposition = 1, items = [], senses = {}, type = "npc" } = {}) {
  const effects = [];
  let n = 0;
  const actor = {
    type, items: items.map(name => ({ name })), effects, system: { attributes: { hp: { value: 10 }, senses: { ranges: senses } } },
    get statuses() { return new Set([...effects.flatMap(e => [...e.statuses]), ...extra]); },
    createEmbeddedDocuments: async (t, data) => data.map(d => {
      const e = { ...d, id: "e" + ++n, statuses: new Set(d.statuses ?? []), parent: actor,
        getFlag: (m, k) => e.flags?.[m]?.[k], setFlag: async (m, k, v) => { e.flags[m][k] = v; } };
      effects.push(e); return e;
    }),
    deleteEmbeddedDocuments: async (t, ids) => { for (const i of ids) effects.splice(effects.findIndex(e => e.id === i), 1); },
    toggleStatusEffect: async () => {}
  };
  const extra = new Set();
  const doc = {
    id, uuid: `Token.${id}`, name: id, disposition, hidden: false, actor, extra, _source: { x, y: 0, elevation: 0, width: 1, height: 1 },
    detectionModes: {}, getFlag: () => undefined, testUserPermission: () => true,
    getVisionOrigin: p => p, getVisibilityTestPoints: p => [p]
  };
  doc.object = { document: doc, _getVisionSourceData: () => ({}), _getVisionBlindedStates: () => ({ blind: extra.has("blinded") }) };
  doc.parent = scene; scene.tokens.push(doc); docs.set(doc.uuid, doc);
  actor.uuid = `Actor.${id}`;
  combat.combatants.push({ tokenId: id, token: doc });
  return doc;
}
const scene = { id: "s1", tokenVision: true, tokens: [] };
const reset = () => { scene.tokens.length = 0; combat.combatants.length = 0; chat.length = 0; sent.length = 0; errors.length = 0; settings.clear(); wallX = Infinity; };

const Core = await import("../scripts/hide-core.mjs");
const G = await import("../scripts/geometry.mjs");
const S = await import("../scripts/sight.mjs");
const H = await import("../scripts/hide.mjs");

await test("Flyby needs flight; Agile any movement; Agile Movement is not Agile", () => {
  assert.equal(Core.provokeExempt(["Flyby"], "fly"), "Flyby");
  assert.equal(Core.provokeExempt(["Flyby (Air Only)"], "fly"), "Flyby");
  assert.equal(Core.provokeExempt(["Flyby"], "walk"), null);
  assert.equal(Core.provokeExempt(["Agile"], "walk"), "Agile");
  assert.equal(Core.provokeExempt(["Agile Movement"], "walk"), null);
});
await test("what Hide costs", () => {
  assert.equal(Core.hideCost(["Cunning Action"]), "Bonus Action");
  assert.equal(Core.hideCost(["Nimble Escape"]), "Bonus Action");
  assert.equal(Core.hideCost([], ["Hasted"]), "Haste action");
  assert.equal(Core.hideCost([]), "Action");
});
await test("first step where an enemy that could not see now sees", () => {
  assert.equal(Core.firstSpotted(4, i => i >= 2), 2);
  assert.equal(Core.firstSpotted(4, () => true), null);
  assert.equal(Core.firstSpotted(4, () => false), null);
});
await test("an exempt exit makes no Opportunity Attack", () => {
  const steps = [{ x: 0 }, { x: 1, action: "fly" }];
  const inReach = s => s.x === 0;
  assert.equal(G.findOpportunityAttacks(steps, ["g"], inReach).length, 1);
  assert.equal(G.findOpportunityAttacks(steps, ["g"], inReach, 1, () => "Flyby").length, 0);
});
await test("sight: wall, Invisible, Blinded, Blindsight, unconscious, other scene", () => {
  reset();
  const gob = token("gob", { disposition: -1 });
  const pc = token("pc", { x: 500 });
  assert.equal(S.canSee(gob, pc), true);
  wallX = 300;
  assert.equal(S.canSee(gob, pc), false, "wall");
  assert.equal(S.canSee(gob, pc, { to: { x: 200, y: 0, elevation: 0 } }), true, "a position before the wall");
  wallX = Infinity;
  pc.extra.add("invisible");
  assert.equal(S.canSee(gob, pc), false, "Invisible");
  assert.equal(S.canSee(gob, pc, { unhidden: true }), true, "line of sight");
  pc.extra.clear();
  gob.extra.add("blinded");
  assert.equal(S.canSee(gob, pc), false, "Blinded");
  gob.actor.system.attributes.senses.ranges.blindsight = 10;
  assert.equal(S.canSee(gob, pc), true, "Blindsight");
  gob.extra.add("unconscious");
  assert.equal(S.canSee(gob, pc), false);
  assert.equal(S.canSee(pc, { ...gob, object: null }), null);
  assert.equal(errors.length, 0);
});
await test("a failing sight test reaches the logger and answers unknown", () => {
  reset();
  const gob = token("gob", { disposition: -1 });
  const pc = token("pc");
  pc.getVisibilityTestPoints = () => { throw new Error("boom"); };
  assert.equal(S.canSee(gob, pc), null);
  assert.deepEqual(errors.at(-1), ["sight test failed", "boom"]);
});
await test("Hide: GM card says who sees, success sets Hiding and Invisible with the total as DC", async () => {
  reset();
  const gob = token("gob", { disposition: -1 });
  const pc = token("pc", { x: 500, type: "character" });
  const card = await H.onHideMessage({ tokenUuid: pc.uuid, from: "gm" });
  assert.ok(card.content.includes("gob can see pc"));
  assert.ok(card.content.includes("Allow anyway"));
  await H.setHidden(pc, 16);
  assert.ok(H.isHidden(pc) && pc.actor.statuses.has("invisible"));
  assert.equal(H.hiddenState(pc).dc, 16);
  assert.deepEqual(H.hiddenState(pc).seen, ["gob"], "an enemy that already sees it is not asked about again");
  assert.equal(S.canSee(gob, pc), false);
});
await test("an attack ends hiding and the GM can keep it; a Skulker's miss keeps it", async () => {
  reset();
  token("gob", { disposition: -1 });
  const pc = token("pc", { type: "character" });
  await H.setHidden(pc, 16);
  await H.onHideAttack({ tokenUuid: pc.uuid, hit: true });
  assert.ok(!H.isHidden(pc));
  await H.keepHidden(chat.at(-1));
  assert.equal(H.hiddenState(pc).dc, 16);
  pc.actor.items.push({ name: "Skulker" });
  await H.onHideAttack({ tokenUuid: pc.uuid, hit: false });
  assert.ok(H.isHidden(pc));
});
await test("Perception: Found first when the total reaches the DC", async () => {
  reset();
  const gob = token("gob", { disposition: -1 });
  const pc = token("pc", { type: "character" });
  await H.setHidden(pc, 16);
  await H.onHideSearchMessage({ tokenUuid: gob.uuid, total: 18 });
  assert.ok(chat.at(-1).content.indexOf("fp-found") < chat.at(-1).content.indexOf("fp-notfound"));
  await H.onHideSearchMessage({ tokenUuid: gob.uuid, total: 12 });
  assert.ok(chat.at(-1).content.indexOf("fp-notfound") < chat.at(-1).content.indexOf("fp-found"));
  await H.markFound(chat.at(-1));
  assert.ok(!H.isHidden(pc));
});
await test("moving while hidden: stops where a new enemy gets a line of sight, once", async () => {
  reset();
  wallX = 300;
  const gob = token("gob", { disposition: -1 });
  const pc = token("pc", { x: 500, type: "character" });
  await H.setHidden(pc, 16);
  const steps = [500, 400, 300, 200, 100].map(x => ({ x, y: 0, elevation: 0 }));
  const spots = H.spotStops(pc, steps, 4);
  assert.deepEqual([...spots.keys()], [3]);
  const card = await H.postSpotCard(pc, spots.get(3));
  await H.spotStays(card);
  assert.equal(H.spotStops(pc, steps, 4).size, 0, "not asked again");
});
await test("setting off: no Hide card, no spotting", async () => {
  reset();
  settings.set("hide", false);
  token("gob", { disposition: -1 });
  const pc = token("pc", { type: "character" });
  assert.equal(await H.onHideMessage({ tokenUuid: pc.uuid, from: "gm" }), null);
  assert.equal(chat.length, 0);
});

// ---------- FP-10 (0.46.0): Opportunity Attack sight without the Hide setting ----------
await test("conditionSight: Blinded needs Blindsight, Invisible needs Blindsight, Truesight or See Invisibility", () => {
  const see = (statuses = [], senses = {}) => ({ statuses, senses });
  assert.equal(Core.conditionSight(see(), see()), true);
  assert.equal(Core.conditionSight(see(["blinded"]), see()), false);
  assert.equal(Core.conditionSight(see(["blinded"], { blindsight: 10 }), see()), true);
  assert.equal(Core.conditionSight(see(["unconscious"], { blindsight: 10 }), see()), false);
  assert.equal(Core.conditionSight(see(), see(["invisible"])), false);
  for (const k of ["blindsight", "truesight", "seeInvisibility"]) assert.equal(Core.conditionSight(see([], { [k]: 30 }), see(["invisible"])), true, k);
  assert.equal(Core.conditionSight(see(["blinded"], { truesight: 30 }), see()), false, "Truesight does not help a Blinded creature");
  assert.equal(Core.conditionSight({}, {}), true, "no data: nothing blocks sight");
});
await test("reactionSees with Hide off: Invisible mover and Blinded attacker count; walls do not", () => {
  reset();
  settings.set("hide", false);
  const gob = token("gob", { disposition: -1 });
  const pc = token("pc", { x: 500, type: "character" });
  wallX = 300;
  assert.equal(H.reactionSees(gob, pc, pc._source), true, "a wall is only tested with Hide on");
  pc.extra.add("invisible");
  assert.equal(H.reactionSees(gob, pc, pc._source), false, "Invisible mover");
  pc.extra.delete("invisible");
  gob.extra.add("blinded");
  assert.equal(H.reactionSees(gob, pc, pc._source), false, "Blinded attacker");
  const bat = token("bat", { disposition: -1, senses: { blindsight: 60 } });
  bat.extra.add("blinded");
  assert.equal(H.reactionSees(bat, pc, pc._source), true, "Blindsight sees while Blinded");
});
await test("reactionSees with Hide on: the sight test decides; when it can't run, conditions do", () => {
  reset();
  const gob = token("gob", { disposition: -1 });
  const pc = token("pc", { x: 500, type: "character" });
  wallX = 300;
  assert.equal(H.reactionSees(gob, pc, pc._source), false, "behind a wall");
  wallX = Infinity;
  assert.equal(H.reactionSees(gob, pc, pc._source), true, "in the open");
  canvas.ready = false;
  try {
    assert.equal(S.canSee(gob, pc), null, "no canvas: canSee can't answer");
    assert.equal(H.reactionSees(gob, pc, pc._source), true, "conditions alone: nothing blocks");
    pc.extra.add("invisible");
    assert.equal(H.reactionSees(gob, pc, pc._source), false, "null is not seen when the mover is Invisible");
  } finally { canvas.ready = true; }
});

console.log(`\n${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
