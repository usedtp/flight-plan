// Reactions, overrides, check cards and wiring (0.8.0). Run: node tests/features.mjs
import assert from "node:assert/strict";
let pass = 0, failN = 0;
const test = async (name, fn) => { try { await fn(); pass++; console.log("ok  ", name); } catch (e) { failN++; console.log("FAIL", name, "\n   ", e.stack); } };

const GRID = 100;
const errors = [], notes = [], chat = new Map(), docs = new Map(), settings = new Map(), registered = [], records = [], hubCalls = [];
const logger = { error: (m, e) => errors.push([m, e?.message]), warn() {}, info() {}, debug() {}, report: async () => "logged",
  guard: async (label, fn) => { try { return await fn(); } catch (err) { errors.push([label, err.message]); } } };
const hooks = new Map();
globalThis.foundry = { utils: { randomID: () => Math.random().toString(36).slice(2, 10), escapeHTML: s => s, deepClone: o => structuredClone(o) },
  applications: { apps: { FilePicker: { implementation: {} } }, api: {} } };
globalThis.CONST = { GRID_TYPES: { GRIDLESS: 0 } };
globalThis.CONFIG = { DND5E: { movementTypes: { walk: {}, fly: {} }, abilities: { str: { label: "Strength" } }, skills: {} }, Token: { movement: { actions: { walk: {} } } } };
globalThis.ui = { notifications: { info: m => notes.push(m), warn: m => notes.push("WARN " + m) } };
globalThis.Hooks = { on: (n, f) => hooks.set(n, [...(hooks.get(n) ?? []), f]), once() {} };
globalThis.canvas = { scene: { id: "s1" }, grid: { size: GRID, distance: 5, type: 1, getCenterPoint: o => ({ x: o.j * GRID, y: o.i * GRID }),
  measurePath: ([a, b]) => ({ distance: Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) / GRID * 5 }) } };
let msgId = 0;
const makeMessage = data => {
  const m = { id: "m" + ++msgId, ...structuredClone(data),
    getFlag: (mod, k) => m.flags[mod]?.[k],
    update: async change => { if (change.content) m.content = change.content; const c = change["flags.flight-plan.check"]; if (c) m.flags["flight-plan"].check = structuredClone(c); } };
  chat.set(m.id, m); return m;
};
globalThis.ChatMessage = { getWhisperRecipients: () => [{ id: "gm" }], create: async d => makeMessage(d), getSpeaker: () => ({}) };
let nextDie = 15;
globalThis.Roll = class { async evaluate() { this.total = nextDie; return this; } async toMessage() {} };
const users = [{ id: "gm", name: "GM", isGM: true }, { id: "p1", name: "Player", isGM: false }];
users.get = id => users.find(u => u.id === id);
users.activeGM = users[0];
const combat = { id: "c1", round: 1, turn: 0, started: true, scene: null, combatants: [], combatant: null };
let hubActive = false;
globalThis.game = {
  combat, user: { id: "gm", name: "GM", isGM: true, isActiveGM: true }, users, messages: chat, socket: { emit() {}, on() {} }, system: {},
  modules: { get: id => id === "usedtp-logger" ? { api: { register: () => logger } }
    : id === "table-rules" ? { active: hubActive, api: { register: (...a) => hubCalls.push(a) } } : { version: "0.8.0" } },
  settings: { settings: { has: k => registered.some(r => r.key === k) }, get: (m, k) => settings.get(k) ?? registered.find(r => r.key === `${m}.${k}`)?.data.default,
    register: (m, k, data) => registered.push({ key: `${m}.${k}`, data }) }
};
globalThis.fromUuid = async u => docs.get(u);

const withFlags = obj => {
  const flags = {};
  return Object.assign(obj, { getFlag: (m, k) => flags[k], setFlag: async (m, k, v) => { flags[k] = structuredClone(v); }, unsetFlag: async (m, k) => { delete flags[k]; } });
};
function makeToken({ id, x, y = 0, disposition = 1, speed = 30, owner = true }) {
  const actor = { uuid: `Actor.${id}`, type: owner ? "character" : "npc", isOwner: true, statuses: new Set(), items: [],
    system: { attributes: { inspiration: false, hp: { value: 10 }, movement: { speeds: { walk: speed } } } }, sheet: { render() {} },
    update: async c => { if ("system.attributes.inspiration" in c) actor.system.attributes.inspiration = c["system.attributes.inspiration"]; } };
  const t = withFlags({ id, uuid: `Token.${id}`, name: id, disposition, width: 1, height: 1, elevation: 0, hidden: false, hasPlayerOwner: owner, actor, movementHistory: [], moves: 0,
    _source: { x, y, elevation: 0, width: 1, height: 1 },
    testUserPermission: u => u.isGM || (owner && u.id === "p1"),
    getOccupiedGridSpaceOffsets: d => [{ i: Math.round(d.y / GRID), j: Math.round(d.x / GRID) }],
    getCompleteMovementPath(path) {
      const out = [{ ...path[0] }];
      for (let k = 1; k < path.length; k++) {
        let a = out.at(-1); const b = path[k];
        while (a.x !== b.x) { a = { ...b, x: a.x + Math.sign(b.x - a.x) * GRID }; out.push(a); }
      }
      return out;
    },
    // Every square is difficult terrain here: cost 10, distance 5.
    measureMovementPath: steps => ({ waypoints: steps.map((s, i) => ({ cost: i * (t.perStep ?? 5), distance: i * 5 })), cost: (steps.length - 1) * (t.perStep ?? 5), distance: (steps.length - 1) * 5 }),
    async move(piece) {
      const moved = Math.abs(piece.at(-1).x - this._source.x) / GRID;
      this._source.x = piece.at(-1).x; this.movement = { id: `${id}-${++this.moves}` };
      for (let i = 0; i < moved; i++) this.movementHistory.push({ cost: t.perStep ?? 5, movementId: this.movement.id });
      return true;
    }
  });
  t.parent = scene; scene.tokens.push(t); docs.set(t.uuid, t);
  const cb = withFlags({ id: `cb-${id}`, tokenId: id, token: t });
  combat.combatants.push(cb);
  return t;
}
const scene = { id: "s1", tokens: [] };
const reset = () => { scene.tokens.length = 0; combat.combatants.length = 0; chat.clear(); errors.length = 0; notes.length = 0; settings.clear(); };

const F = await import("../scripts/features.mjs");
const R = await import("../scripts/reaction.mjs");
const O = await import("../scripts/override.mjs");
const C = await import("../scripts/checks.mjs");
const E = await import("../scripts/execute.mjs");
const T = await import("../scripts/tokens.mjs");
const TR = await import("../scripts/movement-traits.mjs");
F.registerFeatureSettings();
const oas = () => [...chat.values()].filter(m => m.flags["flight-plan"].kind === "oa");
const tick = () => new Promise(r => setTimeout(r, 20));

await test("settings: Track Reactions on, house rules off", () => {
  assert.equal(game.settings.get("flight-plan", "trackReactions"), true);
  assert.equal(game.settings.get("flight-plan", "homebrew"), false);
});
await test("Table Rules: registered with allow key homebrew and no rules, only when it is on", () => {
  F.registerHouseRules();
  assert.equal(hubCalls.length, 0);
  hubActive = true; F.registerHouseRules(); hubActive = false;
  assert.deepEqual(hubCalls[0], ["flight-plan", { title: "Flight Plan", allowKey: "homebrew", rules: [] }]);
});
await test("only a Reaction activity marks the Reaction", async () => {
  reset();
  const gob = makeToken({ id: "gob", x: 0, owner: false, disposition: -1 });
  R.onReactionActivity({ activation: { type: "action" }, actor: gob.actor, name: "Bite" });
  assert.equal(R.reactionUsed(gob), null);
  await R.onReactionMessage({ tokenUuid: gob.uuid, what: "Parry", from: "gm" });
  assert.equal(R.reactionUsed(gob).what, "Parry");
  await R.onReactionMessage({ tokenUuid: gob.uuid, what: "x", from: "p1" });
  assert.equal(R.reactionUsed(gob).what, "Parry", "a player can't mark a creature they don't own");
  await R.toggleReaction(gob);
  assert.equal(R.reactionUsed(gob), null);
});
await test("a used Reaction: no pause; tracking off: pause again", async () => {
  reset();
  const pc = makeToken({ id: "pc", x: 0 });
  const gob = makeToken({ id: "gob", x: 100, y: 100, owner: false, disposition: -1 });
  await R.markReaction(gob, "Parry");
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 500, y: 0 }], from: "gm" });
  assert.equal(pc._source.x, 500);
  assert.equal(oas().length, 0);
  settings.set("trackReactions", false);
  pc._source.x = 0; pc.movementHistory = [];
  const run = E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 500, y: 0 }], from: "gm" });
  await tick();
  assert.equal(oas().length, 1);
  E.resolvePause(oas()[0].flags["flight-plan"].planId, "stop");
  await run;
});
await test("two attackers: the card lists the spent one greyed; an attack roll during the pause marks the other", async () => {
  reset();
  const pc = makeToken({ id: "pc", x: 0 });
  const a = makeToken({ id: "orc", x: 100, y: 100, owner: false, disposition: -1 });
  const b = makeToken({ id: "wolf", x: 100, y: 100, owner: false, disposition: -1 });
  await R.markReaction(b, "Parry");
  const run = E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 500, y: 0 }], from: "gm" });
  await tick();
  assert.match(oas()[0].content, /fp-muted">wolf: Reaction used \(Parry\)/);
  assert.deepEqual(oas()[0].flags["flight-plan"].hostiles, [a.uuid]);
  await R.onAttackRoll([], { subject: { actor: a.actor } });
  assert.equal(R.reactionUsed(a).what, "Opportunity Attack");
  E.resolvePause(oas()[0].flags["flight-plan"].planId, "continue");
  await run;
  assert.equal(R.awaiting.size, 0);
});
await test("Free move: whole path, no pause, no movement used, spent after one move", async () => {
  reset();
  const pc = makeToken({ id: "pc", x: 0 });
  makeToken({ id: "gob", x: 100, y: 100, owner: false, disposition: -1 });
  await O.setOverride(pc, { free: true });
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 1200, y: 0 }], from: "gm" });
  assert.equal(pc._source.x, 1200);
  assert.equal(oas().length, 0);
  assert.equal(T.remainingFor(pc, ["walk"]), 30);
  assert.equal(O.getOverride(pc), null);
});
await test("Allow this plan: runs past the limit and still counts", async () => {
  reset();
  const pc = makeToken({ id: "pc", x: 0, speed: 10 });
  await O.setOverride(pc, { allow: true });
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 500, y: 0 }], from: "gm" });
  assert.equal(pc._source.x, 500);
  assert.equal(T.usedThisTurn(pc), 25);
  assert.equal(T.remainingFor(pc, ["walk"]), 0);
});
await test("Ignore terrain: priced and counted by distance", async () => {
  reset();
  const pc = makeToken({ id: "pc", x: 0, speed: 30 });
  pc.perStep = 10;
  await O.setOverride(pc, { terrain: true });
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 600, y: 0 }], from: "gm" });
  assert.equal(pc._source.x, 600);
  assert.equal(T.usedThisTurn(pc), 30);
});
await test("until end of turn lasts over moves and expires with the turn", async () => {
  reset();
  const pc = makeToken({ id: "pc", x: 0 });
  await O.setOverride(pc, { noPause: true }, { untilEnd: true });
  await O.consumeOverride(pc);
  assert.ok(O.getOverride(pc));
  combat.turn = 1;
  assert.equal(O.getOverride(pc), null);
  combat.turn = 0;
});
await test("a GM drag with Free move uses no movement", async () => {
  reset();
  const pc = makeToken({ id: "pc", x: 0 });
  await O.setOverride(pc, { free: true });
  pc.movementHistory.push({ cost: 40, movementId: "drag1" });
  await O.onOtherMove(pc, { id: "undo1", method: "undo" });
  assert.ok(O.getOverride(pc), "an undo does not spend it");
  await O.onOtherMove(pc, { id: "drag1", method: "dragging", passed: { distance: 40 } });
  assert.equal(T.usedThisTurn(pc), 0);
  assert.equal(O.getOverride(pc), null);
});
await test("Set movement left works from any state", async () => {
  reset();
  const pc = makeToken({ id: "pc", x: 0 });
  pc.movementHistory.push({ cost: 45, movementId: "a" });
  await O.setMovementLeft(pc, 20);
  assert.equal(T.remainingFor(pc, ["walk"]), 20);
});
await test("Movement ran out card has a GM-only Allow anyway", async () => {
  reset();
  const pc = makeToken({ id: "pc", x: 0, speed: 10 });
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 500, y: 0 }], from: "gm" });
  assert.match([...chat.values()][0].content, /data-action="fp-allow"\s+data-fp-gm="1"/);
});
await test("Ask GM to allow: Allow sets the override, Refuse does not", async () => {
  reset();
  const pc = makeToken({ id: "pc", x: 0 });
  const card = await O.onAllowRequest({ tokenUuid: pc.uuid, from: "p1" });
  await O.answerAllow(card, false);
  assert.equal(O.getOverride(pc), null);
  const card2 = await O.onAllowRequest({ tokenUuid: pc.uuid, from: "p1" });
  await O.answerAllow(card2, true);
  assert.equal(O.getOverride(pc).allow, true);
  assert.match(card2.content, /GM: allowed/);
  assert.doesNotMatch(card2.content, /fp-allow-yes/);
});
await test("Heroic Inspiration rerolls one die", () => {
  assert.equal(C.inspiredTotal(8, { faces: [5], kept: 5, mode: null }, 15), 18);
  // Advantage: kept 14, the 3 is rerolled.
  assert.equal(C.inspiredTotal(17, { faces: [14, 3], kept: 14, mode: "advantage" }, 18), 21);
  assert.equal(C.inspiredTotal(17, { faces: [14, 3], kept: 14, mode: "advantage" }, 2), 17);
  // Disadvantage: the 3 is rerolled, then the lower of the new die and the 14 counts.
  assert.equal(C.inspiredTotal(6, { faces: [14, 3], kept: 3, mode: "disadvantage" }, 18), 17);
});
await test("check card: GM Advantage only is passed; fail, reroll, success, Inspiration spent", async () => {
  reset();
  const pc = makeToken({ id: "pc", x: 0 });
  pc.actor.system.attributes.inspiration = true;
  let config;
  pc.actor.rollAbilityCheck = async c => { config = c; return [{ total: 8, hasAdvantage: false, hasDisadvantage: false, dice: [{ results: [{ result: 5, active: true }] }] }]; };
  const msg = await C.postCheckCard(pc, { roll: { type: "ability", key: "str" }, dc: 15, title: "Test" });
  await C.setMode(msg, "advantage");
  await C.rollCheck(msg);
  assert.equal(config.advantage, true);
  assert.ok(!("disadvantage" in config));
  assert.equal(msg.getFlag("flight-plan", "check").result.success, false);
  assert.match(msg.content, /fp-check-inspire/);
  nextDie = 15;
  await C.useInspiration(msg);
  const r = msg.getFlag("flight-plan", "check").result;
  assert.deepEqual([r.total, r.success, r.by], [18, true, "inspiration"]);
  assert.equal(pc.actor.system.attributes.inspiration, false);
  await C.decide(msg, false);
  assert.equal(msg.getFlag("flight-plan", "check").result.by, "gm");
});
await test("a stranger's roll result is ignored; Give says when it is already held", async () => {
  reset();
  const npc = makeToken({ id: "npc", x: 0, owner: false });
  const msg = await C.postCheckCard(npc, { roll: { type: "save", key: "str" }, dc: 10, title: "Test" });
  await C.applyResult({ messageId: msg.id, total: 20, by: "roll", from: "p1" });
  assert.equal(msg.getFlag("flight-plan", "check").result, null);
  const pc = makeToken({ id: "pc", x: 0 });
  await C.giveInspiration(msg, pc.uuid);
  assert.equal(pc.actor.system.attributes.inspiration, true);
  await C.giveInspiration(msg, pc.uuid);
  assert.match(notes.at(-1), /already has Heroic Inspiration/);
});
await test("movement traits: empty list, lookup by whole name", () => {
  assert.equal(TR.TRAITS.length, 0);
  const list = [{ id: "ff", names: ["Feather Fall"] }];
  assert.equal(TR.traitsFor(["feather fall"], list).length, 1);
  assert.equal(TR.actorTraits({ items: [{ name: "Feather" }] }, list).length, 0);
});
await test("hooks: the turn start gives the Reaction back, and a failing handler reaches the logger", async () => {
  reset();
  const gob = makeToken({ id: "gob", x: 0, owner: false });
  F.registerFeatureHooks();
  await R.markReaction(gob, "Parry");
  combat.combatant = combat.combatants[0];
  await hooks.get("combatTurnChange")[0](combat, { round: 1, combatantId: "z" }, { round: 1, combatantId: "cb-gob" });
  assert.equal(R.reactionUsed(gob), null);
  await hooks.get("dnd5e.postUseActivity")[0]({ get activation() { throw new Error("boom"); } });
  assert.deepEqual(errors.at(-1), ["dnd5e.postUseActivity", "boom"]);
});

console.log(`\n${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
