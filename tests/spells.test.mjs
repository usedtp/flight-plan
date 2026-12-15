// Spells, features and extra moves (0.16.0). Run: node --test tests/spells.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { settle } from "./support/settle.mjs";
import { escapeHTML } from "./support/foundry.mjs";
import "./support/logger.mjs";

const GRID = 100;
const errors = [], notes = [], chat = new Map(), docs = new Map(), settings = new Map(), registered = [], records = [], hubCalls = [];
const logger = { error: (m, e) => errors.push([m, e?.message]), warn() {}, info() {}, debug() {}, report: async () => "logged",
  guard: async (label, fn) => { try { return await fn(); } catch (err) { errors.push([label, err.message]); } } };
const hooks = new Map();
globalThis.foundry = { utils: { randomID: () => Math.random().toString(36).slice(2, 10), escapeHTML, deepClone: o => structuredClone(o) },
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
    update: async change => { if (change.whisper) m.whisper = change.whisper; if (change.content) m.content = change.content; const c = change["flags.flight-plan.check"]; if (c) m.flags["flight-plan"].check = structuredClone(c); } };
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
const tick = settle;

const M = await import("../scripts/movement-core.mjs");
const P = await import("../scripts/pricing.mjs");
const CN = await import("../scripts/constraints.mjs");
const CP = await import("../scripts/compel.mjs");
const SP = await import("../scripts/spaces.mjs");
const at = (x, y = 0) => ({ x: x * GRID, y: y * GRID });
// 5 ft per step; crawl, and climb or swim without that speed, cost double.
function mover(opts) {
  const t = makeToken(opts);
  t.measureMovementPath = steps => {
    let cost = 0;
    const speeds = t.actor.system.attributes.movement.speeds;
    return { waypoints: steps.map((s, i) => {
      if (i) cost += s.action === "crawl" || (["climb", "swim"].includes(s.action) && !speeds[s.action]) ? 10 : 5;
      return { cost, distance: i * 5 };
    }) };
  };
  t.actor.toggleStatusEffect = async (id, { active }) => { if (active) t.actor.statuses.add(id); else t.actor.statuses.delete(id); };
  return t;
}
const go = (t, points, extra = {}) => E.executePlan({ tokenUuid: t.uuid, waypoints: points, from: "gm", ...extra });

const X = await import("../scripts/extra.mjs");
const S = await import("../scripts/spells.mjs");
const SC = await import("../scripts/spell-core.mjs");
const PL = await import("../scripts/plan.mjs");
const item = (name, system = {}, type = "feat") => ({ id: name, name, type, system });
const east = (x, y = 0) => [{ ...at(x, y), action: "walk" }];

await test("which extra moves a use offers", () => {
  assert.deepEqual(SC.extrasFor(["Withdraw", "Cunning Strike"], []).map(e => e.id), ["withdraw"]);
  assert.deepEqual(SC.extrasFor(["Second Wind"], []), [], "Tactical Shift needs the feature");
  assert.deepEqual(SC.extrasFor(["Second Wind"], ["Tactical Shift"]).map(e => e.id), ["tactical-shift"]);
  assert.deepEqual(SC.extrasFor(["Rage"], ["Instinctive Pounce"]).map(e => e.id), ["instinctive-pounce"]);
  assert.deepEqual([SC.extraFeet("half", 35), SC.extraFeet("full", 35)], [17, 35]);
});
await test("Levitate and Gust of Wind rules", () => {
  const p = (action, elevation) => ({ action, elevation });
  assert.equal(SC.levitateViolation([p("walk", 0), p("climb", 0), p("climb", 20)]), null);
  assert.equal(SC.levitateViolation([p("walk", 0), p("walk", 0)]).index, 1);
  assert.equal(SC.levitateViolation([p("climb", 0), p("climb", 25)]).index, 1);
  assert.deepEqual(SC.gustCosts([0, 5, 10, 15], [0, 5, 10, 15], [false, true, true, false], [30, 25, 30, 25]), [0, 10, 15, 20]);
  const line = SC.straightEnd([{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }, { x: 200, y: 100 }]);
  assert.deepEqual([line.index, line.from.y], [1, 100]);
});
await test("Withdraw: half Speed, no movement used, no pause, the saved plan comes back", async () => {
  reset();
  const pc = mover({ id: "pc", x: 10000 });
  mover({ id: "orc", x: 9900, owner: false, disposition: -1 });
  combat.combatant = combat.combatants[0];
  pc.movementHistory.push({ cost: 30, movementId: "a" });
  await PL.savePlan(pc, [{ waypoints: east(9) }]);
  await X.offerExtra(pc, "withdraw");
  assert.equal(PL.getPlan(pc), null, "set aside");
  assert.equal(T.remainingFor(pc, ["walk"]), 15);
  assert.equal(P.pricePlan(pc, east(110)).end, 3, "15 ft");
  await go(pc, east(103));
  assert.equal(pc._source.x, 10300);
  assert.equal(oas().length, 0);
  assert.equal(T.usedThisTurn(pc), 30, "nothing more used");
  assert.equal(T.extraMoveOf(pc), null);
  assert.equal(PL.getPlan(pc).legs[0].waypoints.at(-1).x, 900);
  assert.equal(R.reactionUsed(pc), null);
});
await test("an extra move too long moves only its feet and uses it up", async () => {
  reset();
  const pc = mover({ id: "pc", x: 0 });
  await X.offerExtra(pc, "withdraw");
  await go(pc, east(6));
  assert.equal(pc._source.x, 300);
  assert.equal(T.extraMoveOf(pc), null);
});
await test("an extra move lasts only until the turn changes", async () => {
  reset();
  const pc = mover({ id: "pc", x: 0 });
  await PL.savePlan(pc, [{ waypoints: east(2) }]);
  await X.offerExtra(pc, "withdraw");
  combat.turn = 1;
  assert.equal(T.extraMoveOf(pc), null);
  await X.clearStale(combat);
  assert.equal(PL.getPlan(pc).legs.length, 1);
  combat.turn = 0;
});
await test("an ally's move uses the Reaction, and a used Reaction blocks it until allowed", async () => {
  reset();
  const pc = mover({ id: "pc", x: 0 });
  await X.offerExtra(pc, "mantle");
  assert.equal(T.extraMoveOf(pc).feet, 30);
  await go(pc, east(2));
  assert.equal(R.reactionUsed(pc).what, "Mantle of Inspiration");
  await X.offerExtra(pc, "mantle");
  assert.equal(T.extraMoveOf(pc), null);
  const card = [...chat.values()].at(-1);
  assert.ok(card.content.includes("fp-x-allow"));
});
await test("Instinctive Pounce still provokes", async () => {
  reset();
  const pc = mover({ id: "pc", x: 10000 });
  mover({ id: "orc", x: 9900, owner: false, disposition: -1 });
  await X.offerExtra(pc, "instinctive-pounce");
  const done = go(pc, east(103));
  await tick();
  assert.equal(oas().length, 1);
  E.resolvePause(oas()[0].flags["flight-plan"].planId, "stop");
  await done;
});
await test("Ready: the held path runs as a Reaction and provokes", async () => {
  reset();
  const pc = mover({ id: "pc", x: 0 });
  await PL.savePlan(pc, [{ waypoints: east(4) }]);
  await X.onReadyMessage({ tokenUuid: pc.uuid, from: "gm", trigger: "the door opens", waypoints: east(4) });
  assert.deepEqual(X.readyOf(pc).trigger, { type: "text", text: "the door opens" });
  assert.equal(PL.getPlan(pc), null);
  combat.turn = 1;
  await X.onReadiedMessage({ tokenUuid: pc.uuid, from: "p1" });
  assert.equal(pc._source.x, 400);
  assert.equal(R.reactionUsed(pc).what, "Readied move");
  assert.equal(X.readyOf(pc), null);
  combat.turn = 0;
});
await test("Dash asks nothing with one Speed; Charger adds 10 ft", async () => {
  reset();
  const pc = mover({ id: "pc", x: 0 });
  pc.actor.items.push(item("Charger"));
  assert.equal(await S.pickDashSpeed(pc), "walk");
  await S.dash(pc, "walk");
  assert.equal(T.ledger(pc).bonus, 40);
});
await test("Feather Fall casters: within 60 ft with the spell and a Reaction", async () => {
  reset();
  const faller = mover({ id: "faller", x: 0 });
  const near = mover({ id: "near", x: 500 });
  const far = mover({ id: "far", x: 2000 });
  for (const t of [near, far]) t.actor.items.push(item("Feather Fall", {}, "spell"));
  assert.deepEqual(S.featherCasters(faller).map(t => t.id), ["near"]);
  await R.markReaction(near, "Shield");
  assert.deepEqual(S.featherCasters(faller), []);
});
await test("Acrobatic Movement only unarmored", () => {
  reset();
  const pc = mover({ id: "pc", x: 0 });
  pc.actor.items.push(item("Acrobatic Movement"));
  assert.equal(S.fallsFreely(pc.actor), true);
  pc.actor.items.push(item("Shield", { equipped: true, type: { value: "shield" } }, "equipment"));
  assert.equal(S.fallsFreely(pc.actor), false);
});
await test("the setting registers and turns offers off", async () => {
  reset();
  assert.ok(registered.some(r => r.key === "flight-plan.featureMoves" && r.data.default === true));
  settings.set("featureMoves", false);
  assert.equal(S.featureMovesOn(), false);
  assert.deepEqual(S.featherCasters(mover({ id: "pc", x: 0 })), []);
});
await test("a failing extra move hook reaches the logger", async () => {
  reset();
  hooks.clear();
  F.registerFeatureHooks();
  const bad = { get actor() { throw new Error("boom"); } };
  for (const fn of hooks.get("dnd5e.postUseActivity")) await fn(bad);
  assert.ok(errors.some(([label, m]) => label === "dnd5e.postUseActivity" && m === "boom"));
});

await test("B69 a goblin walking into a readied fighter's reach is stopped there with a card", async () => {
  reset();
  const pc = mover({ id: "pc", x: 0 });
  const foe = mover({ id: "foe", x: 400 });
  foe.disposition = -1; foe.hasPlayerOwner = false;
  combat.turn = 1;
  await X.onReadyMessage({ tokenUuid: pc.uuid, from: "gm", ready: { kind: "action", goal: "attack", label: "Longsword attack", use: null, trigger: { type: "reach" } } });
  assert.equal(X.readyEntries(foe, [{ ...at(4), width: 1, height: 1 }, { ...at(1), width: 1, height: 1 }], 1).size, 1, "found on the path");
  const run = go(foe, [...east(1), ...east(3)]);
  await settle();
  const card = [...chat.values()].find(m => m.flags["flight-plan"].kind === "pam");
  assert.ok(card, `pause card; cards ${[...chat.values()].map(m => m.flags["flight-plan"].kind)}; errors ${JSON.stringify(errors)}`);
  assert.deepEqual([foe._source.x, foe._source.y], [100, 0], "held on the first square inside");
  E.resolvePause(card.flags["flight-plan"].planId, "continue");
  await run;
  assert.equal(foe._source.x, 300, "the move went on");
  combat.turn = 0;
});


await test("B119 fp-readied on a pause card aims at the mover; a Readied card has no target", async () => {
  reset();
  const G = await import("../scripts/gm-messages.mjs");
  const { handlers } = await import("../scripts/cards.mjs");
  F.registerFeatureButtons();
  const pc = mover({ id: "pc", x: 0 });
  const foe = mover({ id: "foe", x: 100 });
  const sent = [];
  G.setLocalHandler(m => sent.push(m));
  try {
    const stop = makeMessage({ flags: { "flight-plan": { kind: "pam", tokenUuid: foe.uuid, planId: "p1", solo: true } } });
    await handlers["fp-readied"](stop, { dataset: { value: pc.uuid } });
    const mine = makeMessage({ flags: { "flight-plan": { kind: "ready", tokenUuid: pc.uuid } } });
    await handlers["fp-readied"](mine, { dataset: {} });
  } finally { G.setLocalHandler(null); }
  assert.equal(sent.length, 2, `sent ${JSON.stringify(sent)}`);
  assert.deepEqual([sent[0].type, sent[0].tokenUuid, sent[0].targetUuid, sent[0].planId], ["readied", pc.uuid, foe.uuid, "p1"]);
  assert.deepEqual([sent[1].tokenUuid, sent[1].targetUuid], [pc.uuid, undefined]);
});

await test("B119 the browser that rolls targets only that creature, then uses the item", async () => {
  reset();
  const foe = mover({ id: "foe", x: 100 });
  const calls = [];
  foe.object = { setTarget: (on, o) => calls.push(["target", on, o?.releaseOthers]) };
  docs.set("Item.sword", { type: "weapon", system: { activities: new Map([["a", { use: async () => calls.push(["use"]) }]]) } });
  canvas.scene = { id: "s1" };
  await X.useReadied({ use: "Item.sword", targetUuid: foe.uuid });
  assert.deepEqual(calls, [["target", true, true], ["use"]]);
  calls.length = 0;
  await X.useReadied({ use: "Item.sword" });
  assert.deepEqual(calls, [["use"]], "no creature named: nothing targeted");
  calls.length = 0;
  canvas.scene = { id: "s2" };
  try { await X.useReadied({ use: "Item.sword", targetUuid: foe.uuid }); } finally { canvas.scene = { id: "s1" }; }
  assert.deepEqual(calls, [["use"]], "another scene on screen: not targeted");
  assert.ok(notes.includes("WARN Flight Plan: target foe by hand."), JSON.stringify(notes));
});

await test("B119 the GM passes the target to the owner's browser, or targets itself", async () => {
  reset();
  const pc = mover({ id: "pc", x: 0 });
  const foe = mover({ id: "foe", x: 100 });
  const calls = [];
  foe.object = { setTarget: () => calls.push("target") };
  pc.actor.testUserPermission = u => u.id === "p1";
  docs.set("Item.sword", { type: "weapon", system: { activities: new Map([["a", { use: async () => calls.push("use") }]]) } });
  canvas.scene = { id: "s1" };
  const ready = { kind: "action", goal: "attack", label: "Longsword attack", use: "Item.sword", trigger: { type: "reach" } };
  const asked = [];
  Object.assign(users[1], { active: true, query: async (name, data) => { asked.push(data); return true; } });
  try {
    await X.onReadyMessage({ tokenUuid: pc.uuid, from: "gm", ready });
    await X.onReadiedMessage({ tokenUuid: pc.uuid, from: "gm", targetUuid: foe.uuid });
  } finally { delete users[1].active; delete users[1].query; }
  assert.deepEqual(asked, [{ use: "Item.sword", conc: null, targetUuid: foe.uuid }]);
  assert.deepEqual(calls, [], "the GM's browser neither targets nor rolls");
  reset();
  const pc2 = mover({ id: "pc", x: 0 });
  await X.onReadyMessage({ tokenUuid: pc2.uuid, from: "gm", ready });
  await X.onReadiedMessage({ tokenUuid: pc2.uuid, from: "gm", targetUuid: foe.uuid });
  assert.deepEqual(calls, ["target", "use"]);
});

await test("B127 N7 Daze: a note constraint, and the GM's Compel menu offers it", async () => {
  const { COMPEL } = await import("../scripts/movement-traits.mjs");
  const { COMPEL_KINDS, compelData } = await import("../scripts/compel.mjs");
  const daze = COMPEL.find(c => c.id === "dazed");
  assert.deepEqual([daze?.effect, daze?.kind], ["Dazed", "note"]);
  assert.ok(COMPEL_KINDS.some(([k, v]) => k === "daze" && v === "Daze"), JSON.stringify(COMPEL_KINDS));
  assert.deepEqual(compelData("daze", { dir: "n", source: null }), { kind: "note", text: "GM: Daze: on this turn only one of move, action or Bonus Action" });
});

await test("B127 the class feature live steps: L1 to L7, each with its own name", async () => {
  const { classFeatureSteps } = await import("../scripts/selftest-spells.mjs");
  const names = [];
  await classFeatureSteps({ step: async name => { names.push(name); } }, { ft: {}, fighter: {}, combat: {} });
  assert.deepEqual(names.map(n => n.split(":")[0].replace("B127 ", "")),
    ["Topple", "Steady Aim", "Dread Ambusher", "Branches of the Tree", "Hurl Through Hell", "Lunging Attack", "Cloak of Shadows"]);
});

await test("B127 live waits: Refuse waits for the request to clear; the lost card is picked by its words", async () => {
  const fs = await import("node:fs");
  const read = f => fs.readFileSync(new URL(`../scripts/${f}`, import.meta.url), "utf8");
  assert.ok(read("selftest-bar.mjs").includes('await until(() => !getRequest(ft), () => `request cleared after Approve: ${JSON.stringify(getRequest(ft))}`);'), "Approve");
  assert.ok(read("selftest-bar.mjs").includes('await until(() => !getRequest(ft), () => `request cleared after Refuse: ${JSON.stringify(getRequest(ft))}`);'), "Refuse");
  assert.ok(read("selftest-spells.mjs").includes('const card = await newCard(before, "ready", m => m.content.includes("is lost"));'), "lost card");
});
