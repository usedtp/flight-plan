// Sentinel and Polearm Master (0.13.0). Run: node tests/strikes.mjs
import assert from "node:assert/strict";
import { escapeHTML } from "./support/foundry.mjs";
import "./support/logger.mjs";
let pass = 0, failN = 0;
const test = async (name, fn) => { try { await fn(); pass++; console.log("ok  ", name); } catch (e) { failN++; console.log("FAIL", name, "\n   ", e.stack); } };

const GRID = 100;
const errors = [], docs = new Map(), settings = new Map(), chat = [], notes = [];
const logger = { error: (m, e) => errors.push([m, e?.message]), warn() {}, info() {}, debug() {},
  guard: async (label, fn) => { try { return await fn(); } catch (err) { errors.push([label, err.message]); } } };
globalThis.foundry = { utils: { randomID: () => Math.random().toString(36).slice(2, 10), escapeHTML, deepClone: o => structuredClone(o) },
  applications: { apps: {}, api: {} } };
globalThis.CONST = { GRID_TYPES: { GRIDLESS: 0 } };
globalThis.CONFIG = { DND5E: { conditionEffects: { noMovement: new Set() } }, Token: { movement: { actions: { walk: {}, blink: { teleport: true }, displace: { teleport: true } } } } };
globalThis.ui = { notifications: { info: m => notes.push(m), warn: m => notes.push(m) } };
globalThis.canvas = { scene: { id: "s1", tokens: [] }, grid: { size: GRID, distance: 5, type: 1, getCenterPoint: o => ({ x: o.j * GRID, y: o.i * GRID }),
  measurePath: ([a, b]) => ({ distance: Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) / GRID * 5 }) } };
let msgId = 0;
globalThis.ChatMessage = { getWhisperRecipients: () => [{ id: "gm" }], create: async d => {
  const m = { id: "m" + ++msgId, ...structuredClone(d), getFlag: (mod, k) => m.flags[mod]?.[k], update: async c => Object.assign(m, c) };
  chat.push(m); return m;
} };
const users = [{ id: "gm", isGM: true }];
users.get = id => users.find(u => u.id === id);
users.activeGM = users[0];
const combat = { id: "c1", round: 1, turn: 0, started: true, scene: null, combatants: [], combatant: null };
globalThis.game = {
  combat, user: { id: "gm", name: "GM", isGM: true, isActiveGM: true, targets: new Set() }, users, socket: { emit() {} }, system: {},
  messages: { contents: chat, get: id => chat.find(m => m.id === id) },
  modules: { get: id => id === "usedtp-logger" ? { api: { register: () => logger } } : { version: "0.13.0" } },
  settings: { get: (m, k) => settings.get(k) }
};
globalThis.fromUuid = async u => docs.get(u);

const scene = canvas.scene;
function token(id, { x = 0, y = 0, disposition = 1, owner = false, items = [] } = {}) {
  const effects = [], flags = {}, cbFlags = {};
  const actor = {
    uuid: `Actor.${id}`, type: owner ? "character" : "npc", items, effects, sheet: { render() {} },
    get statuses() { return new Set(effects.flatMap(e => e.statuses ?? [])); },
    system: { attributes: { hp: { value: 10 } } },
    createEmbeddedDocuments: async (t, data) => data.map(d => { const e = { id: "e" + effects.length, ...d, getFlag: (m, k) => d.flags?.[m]?.[k] }; effects.push(e); return e; }),
    deleteEmbeddedDocuments: async (t, ids) => { for (const i of ids) effects.splice(effects.findIndex(e => e.id === i), 1); }
  };
  const doc = {
    id, uuid: `Token.${id}`, name: id, disposition, hidden: false, actor, hasPlayerOwner: owner, width: 1, height: 1, parent: scene,
    _source: { x: x * GRID, y: y * GRID, elevation: 0, width: 1, height: 1 },
    getFlag: (m, k) => flags[k], setFlag: async (m, k, v) => { flags[k] = v; }, unsetFlag: async (m, k) => { delete flags[k]; },
    testUserPermission: () => true,
    getOccupiedGridSpaceOffsets: d => [{ i: Math.round(d.y / GRID), j: Math.round(d.x / GRID) }],
    getCompleteMovementPath: path => path.map(p => ({ ...p }))
  };
  scene.tokens.push(doc); docs.set(doc.uuid, doc); docs.set(actor.uuid, actor);
  combat.combatants.push({ id: "cb" + id, tokenId: id, token: doc, getFlag: (m, k) => cbFlags[k], setFlag: async (m, k, v) => { cbFlags[k] = v; }, unsetFlag: async (m, k) => { delete cbFlags[k]; } });
  combat.combatant ??= combat.combatants[0];
  return doc;
}
const reset = () => { scene.tokens.length = 0; combat.combatants.length = 0; combat.combatant = null; chat.length = 0; errors.length = 0; settings.clear(); combat.turn++; };
const feat = name => ({ name, type: "feat" });
const spear = (equipped = true) => ({ name: "Spear", type: "weapon", system: { equipped, type: { baseItem: "spear" }, properties: new Set(["thr"]), range: { reach: 5 } } });
const cards = kind => chat.filter(m => m.flags["flight-plan"].kind === kind);

const Core = await import("../scripts/strike-core.mjs");
const S = await import("../scripts/strikes.mjs");
const R = await import("../scripts/reaction.mjs");
const step = (x, extra = {}) => ({ x: x * GRID, y: 0, elevation: 0, width: 1, height: 1, action: "walk", ...extra });

await test("polearms: Quarterstaff, Spear, or Heavy and Reach; characters must hold it", () => {
  const glaive = { name: "Glaive", type: "weapon", system: { equipped: true, type: { baseItem: "glaive" }, properties: new Set(["hvy", "rch"]), range: { reach: 10 } } };
  const sword = { name: "Greatsword", type: "weapon", system: { equipped: true, type: { baseItem: "greatsword" }, properties: new Set(["hvy"]), range: {} } };
  assert.equal(Core.polearmReach({ type: "character", items: [spear()] }), 5);
  assert.equal(Core.polearmReach({ type: "character", items: [spear(), glaive] }), 10);
  assert.equal(Core.polearmReach({ type: "character", items: [spear(false), sword] }), null);
  assert.equal(Core.polearmReach({ type: "npc", items: [spear(false)] }), 5);
});

await test("pamTrigger: raw takes any entry; ownMove only own movement; noTeleport no teleport", () => {
  for (const kind of ["own", "teleport", "forced"]) assert.ok(Core.pamAllows("raw", kind));
  assert.deepEqual(["own", "teleport", "forced"].map(k => Core.pamAllows("ownMove", k)), [true, false, false]);
  assert.deepEqual(["own", "teleport", "forced"].map(k => Core.pamAllows("noTeleport", k)), [true, false, true]);
  assert.equal(Core.stepKind("displace", true), "forced");
  assert.equal(Core.stepKind("blink", true), "teleport");
});

await test("a path pauses on the first square inside reach; the house rule needs homebrew", () => {
  reset();
  token("fighter", { x: 0, items: [feat("Polearm Master"), spear()] });
  const goblin = token("goblin", { x: 4, disposition: -1 });
  const stops = S.strikeStops(goblin, [step(4), step(3), step(2), step(1)], 3);
  assert.deepEqual([...stops.keys()], [3]);
  assert.equal(S.strikeStops(goblin, [step(4), step(1, { action: "blink" })], 1).size, 1);
  settings.set("pamTrigger", "noTeleport");
  assert.equal(S.pamMode(), "raw");
  settings.set("homebrew", true);
  assert.equal(S.strikeStops(goblin, [step(4), step(1, { action: "blink" })], 1).size, 0);
  assert.equal(S.strikeStops(goblin, [step(1), step(1)], 1).size, 0, "already inside");
});

await test("a push into reach posts Reactive Strike available; an undo does not", async () => {
  reset();
  token("fighter", { x: 0, items: [feat("Polearm Master"), spear()] });
  const goblin = token("goblin", { x: 1, disposition: -1 });
  const movement = { origin: step(3), passed: { waypoints: [step(1, { action: "displace" })] } };
  await S.onStrikeMove(goblin, { ...movement, method: "undo" });
  assert.equal(cards("pam").length, 0);
  await S.onStrikeMove(goblin, movement, { "flight-plan": { displaced: true } });
  assert.equal(cards("pam").length, 1);
  assert.match(cards("pam")[0].content, /Take for fighter/);
});

await test("Guardian: Disengage within 5 ft offers the attack, once; a miss does not", async () => {
  reset();
  token("fighter", { x: 0, owner: true, items: [feat("Sentinel")] });
  const goblin = token("goblin", { x: 1, disposition: -1 });
  const ally = token("ally", { x: 2 });
  await S.guardianOnDisengage(goblin);
  await S.guardianOnDisengage(goblin);
  assert.equal(cards("sentinel").length, 1);
  chat.length = 0;
  await S.onStrikeMessage({ actorUuid: goblin.actor.uuid, targets: [ally.uuid], hit: false });
  assert.equal(cards("sentinel").length, 0);
  await S.onStrikeMessage({ actorUuid: goblin.actor.uuid, targets: ["Token.fighter"], hit: true });
  assert.equal(cards("sentinel").length, 0, "a hit on the holder does not count");
  await S.onStrikeMessage({ actorUuid: goblin.actor.uuid, targets: [ally.uuid], hit: true });
  assert.match(cards("sentinel")[0].content, /Grant to fighter/);
});

await test("Guardian: unknown hit says It hit; a far attacker is ignored", async () => {
  reset();
  token("fighter", { x: 0, items: [feat("Sentinel")] });
  const goblin = token("goblin", { x: 1, disposition: -1 });
  await S.onStrikeMessage({ actorUuid: goblin.actor.uuid, targets: [], hit: null });
  assert.match(cards("sentinel")[0].content, /It hit: Take for fighter/);
  chat.length = 0;
  goblin._source.x = 3 * GRID;
  await S.guardianOnDisengage(goblin);
  assert.equal(chat.length, 0);
});

await test("Halt: a Sentinel's Opportunity Attack that hits halts; Continue goes, Allow anyway stays", async () => {
  reset();
  const fighter = token("fighter", { x: 0, items: [feat("Sentinel")] });
  const goblin = token("goblin", { x: 1, disposition: -1 });
  const card = await ChatMessage.create({ content: '<div class="fp-buttons"><button type="button" data-action="fp-continue"><i></i> Continue movement</button><button type="button" data-action="fp-stop"><i></i> Stop here</button></div>', flags: { "flight-plan": { kind: "oa" } } });
  S.openStrike(fighter, goblin, { messageId: card.id });
  await S.onStrikeMessage({ actorUuid: fighter.actor.uuid, targets: [goblin.uuid], hit: true });
  assert.ok(S.isHalted(goblin));
  assert.ok(CONFIG.DND5E.conditionEffects.noMovement.has("fphalted"));
  assert.equal(goblin.actor.effects[0].flags["flight-plan"].halted.time.until, "turnEnd");
  assert.ok(!card.content.includes("fp-continue") && card.content.includes("fp-unhalt") && card.content.includes("fp-stop"));
  assert.ok(R.reactionUsed(fighter));
  await S.liftHalt(goblin);
  assert.ok(!S.isHalted(goblin));
});

await test("Halt: a miss does nothing; an unknown hit asks; a second roll is not the same attack", async () => {
  reset();
  const fighter = token("fighter", { x: 0, items: [feat("Sentinel")] });
  const goblin = token("goblin", { x: 1, disposition: -1 });
  S.openStrike(fighter, goblin);
  await S.onStrikeMessage({ actorUuid: fighter.actor.uuid, targets: [goblin.uuid], hit: false });
  await S.onStrikeMessage({ actorUuid: fighter.actor.uuid, targets: [goblin.uuid], hit: true });
  assert.ok(!S.isHalted(goblin));
  S.openStrike(fighter, goblin);
  await S.onStrikeMessage({ actorUuid: fighter.actor.uuid, targets: [], hit: null });
  assert.ok(!S.isHalted(goblin));
  assert.match(cards("halt")[0].content, /Hit: Halt goblin/);
});

await test("Reactive Strike never Halts", async () => {
  reset();
  const fighter = token("fighter", { x: 0, items: [feat("Sentinel"), feat("Polearm Master"), spear()] });
  const goblin = token("goblin", { x: 1, disposition: -1 });
  S.openStrike(fighter, goblin, { kind: "rs" });
  await S.onStrikeMessage({ actorUuid: fighter.actor.uuid, targets: [goblin.uuid], hit: true });
  assert.ok(!S.isHalted(goblin));
  assert.equal(R.reactionUsed(fighter).what, "Reactive Strike");
});

await test("settings off: no cards, no Halt", async () => {
  reset();
  settings.set("sentinel", false);
  settings.set("polearmMaster", false);
  const fighter = token("fighter", { x: 0, items: [feat("Sentinel"), feat("Polearm Master"), spear()] });
  const goblin = token("goblin", { x: 1, disposition: -1 });
  await S.guardianOnDisengage(goblin);
  S.openStrike(fighter, goblin);
  await S.onStrikeMessage({ actorUuid: fighter.actor.uuid, targets: [goblin.uuid], hit: true });
  assert.equal(S.strikeStops(goblin, [step(3), step(1)], 1).size, 0);
  assert.ok(!S.isHalted(goblin));
  assert.equal(chat.length, 0);
});

await test("no errors reached the logger", () => assert.deepEqual(errors, []));

console.log(`\n${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
