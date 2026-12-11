// Movement core (0.10.0): types, speed switching, Prone, creature spaces, Frightened, compelled movement.
// Run: node tests/movement.mjs
import assert from "node:assert/strict";
import { escapeHTML } from "./support/foundry.mjs";
import "./support/logger.mjs";
let pass = 0, failN = 0;
const test = async (name, fn) => { try { await fn(); pass++; console.log("ok  ", name); } catch (e) { failN++; console.log("FAIL", name, "\n   ", e.stack); } };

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
const tick = () => new Promise(r => setTimeout(r, 20));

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

await test("Speed for each movement type", () => {
  const s = { walk: 30, fly: 60, climb: 0, burrow: 0 };
  assert.deepEqual(["walk", "fly", "climb", "crawl", "jump", "burrow", "blink"].map(a => M.speedOfAction(s, a)), [30, 60, 30, 30, 30, 0, Infinity]);
});
await test("climb 10 ft without a Climb Speed costs 20", () => {
  reset();
  const pc = mover({ id: "pc", x: 0 });
  const p = P.pricePlan(pc, [{ ...at(2), action: "climb" }]);
  assert.equal(p.cost, 20);
  assert.equal(p.marks[0].text, "10 ft climb (+10)");
});
await test("region terrain is priced, even when it adds points to the path", () => {
  reset();
  const pc = mover({ id: "pc", x: 0 });
  pc.createTerrainMovementPath = steps => steps.flatMap((s, i) => i === 1 ? [{ ...s, x: s.x - 50 }, { ...s, hard: true }] : [s]);
  pc.measureMovementPath = path => {
    let cost = 0;
    return { waypoints: path.map((s, i) => { if (i) cost += s.hard ? 10 : s.x - path[i - 1].x === 50 ? 0 : 5; return { cost, distance: i * 5 }; }) };
  };
  assert.deepEqual(P.pricePlan(pc, [{ ...at(2), action: "walk" }]).costs, [0, 10, 15]);
});
await test("speed switching: walk 10 then Fly 30 leaves 20 to fly", () => {
  reset();
  const pc = mover({ id: "pc", x: 0 });
  pc.actor.system.attributes.movement.speeds.fly = 30;
  pc.movementHistory.push({ cost: 10, movementId: "a" });
  const p = P.pricePlan(pc, [{ ...at(6), action: "fly" }]);
  assert.equal(p.end, 4);
});
await test("a Speed the creature lacks is red from the start", () => {
  reset();
  const pc = mover({ id: "pc", x: 0 });
  assert.equal(P.pricePlan(pc, [{ ...at(2), action: "burrow" }]).end, 0);
});
await test("Prone plan points: Drop prone then 10 ft crawl costs 20 and ends Prone", async () => {
  reset();
  const pc = mover({ id: "pc", x: 0 });
  const points = [{ ...at(2), action: "walk", fpBefore: "drop" }];
  assert.equal(P.pricePlan(pc, points).cost, 20);
  await go(pc, points);
  assert.ok(pc.actor.statuses.has("prone"));
  assert.equal(pc._source.x, 200);
});
await test("Stand up: half Speed; a Prone token otherwise crawls; none at Speed 0", async () => {
  reset();
  const pc = mover({ id: "pc", x: 0 });
  pc.actor.statuses.add("prone");
  assert.equal(P.pricePlan(pc, [{ ...at(2), action: "walk" }]).cost, 20, "crawl");
  const p = P.pricePlan(pc, [{ ...at(4), action: "walk", fpBefore: "stand" }]);
  assert.deepEqual([p.cost, p.end, p.standCost], [20, 3, 15]);
  await go(pc, [{ ...at(2), action: "walk", fpBefore: "stand" }]);
  assert.ok(!pc.actor.statuses.has("prone"));
  assert.equal(T.ledger(pc).extra, 15);
  const still = mover({ id: "still", x: 0, y: 500, speed: 0 });
  still.actor.statuses.add("prone");
  await F.onStandUp({ tokenUuid: still.uuid, from: "gm" });
  assert.ok(still.actor.statuses.has("prone"));
});
await test("a move can't end in a creature's space; passing through is fine", async () => {
  reset();
  const pc = mover({ id: "pc", x: 0 });
  mover({ id: "ally", x: 200 });
  await go(pc, [{ ...at(2), action: "walk" }]);
  assert.equal(pc._source.x, 0);
  await go(pc, [{ ...at(3), action: "walk" }]);
  assert.equal(pc._source.x, 300);
});
await test("ending a turn in a space: Prone unless larger", async () => {
  reset();
  const pc = mover({ id: "pc", x: 0 });
  mover({ id: "other", x: 0 });
  pc.actor.system.traits = { size: "lg" };
  await SP.onTurnEndSpaces(pc);
  assert.ok(!pc.actor.statuses.has("prone"));
  pc.actor.system.traits = { size: "med" };
  await SP.onTurnEndSpaces(pc);
  assert.ok(pc.actor.statuses.has("prone"));
});
await test("Frightened: checked per step; immunity lifts it; Allow this plan overrides", async () => {
  reset();
  const pc = mover({ id: "pc", x: 0 });
  const orc = mover({ id: "orc", x: 400, y: 200, owner: false, disposition: -1 });
  pc.actor.statuses.add("frightened");
  pc.actor.effects = [{ name: "Frightened", statuses: new Set(["frightened"]), getSourceActor: () => orc.actor }];
  const around = [{ ...at(6), action: "walk" }];
  assert.equal(P.pricePlan(pc, around).end, 0, "a step closer is red even if the path ends farther");
  assert.equal(P.pricePlan(pc, around, { override: { allow: true } }).end, 6);
  pc.actor.system.traits = { ci: { value: new Set(["frightened"]) } };
  assert.equal(P.pricePlan(pc, around).end, 6);
});
await test("Command: Halt forbids moving, Approach stops within 5 ft and ends the turn", async () => {
  reset();
  const pc = mover({ id: "pc", x: 0 });
  mover({ id: "caster", x: 400, owner: false, disposition: -1 });
  await pc.setFlag("flight-plan", "compelled", { kind: "stay" });
  assert.equal(P.pricePlan(pc, [{ ...at(2), action: "walk" }]).end, 0);
  await pc.setFlag("flight-plan", "compelled", { kind: "toward", source: "caster", stop5: true });
  const p = P.pricePlan(pc, [{ ...at(6), action: "walk" }]);
  assert.deepEqual([p.end, p.turnEnds], [3, true]);
  await go(pc, [{ ...at(6), action: "walk" }]);
  assert.equal(pc._source.x, 300);
  assert.equal(T.remainingFor(pc, ["walk"]), 0);
});
await test("Suggestion: against it is amber and still runs", async () => {
  reset();
  const pc = mover({ id: "pc", x: 400 });
  await pc.setFlag("flight-plan", "compelled", { kind: "toward", amber: true, point: { x: 800, y: 0 } });
  const p = P.pricePlan(pc, [{ ...at(2), action: "walk" }]);
  assert.equal(p.end, 2);
  assert.deepEqual(p.amber, ["Goes against the suggestion"]);
});
await test("compass directions and Confusion", () => {
  const east = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
  assert.equal(M.compelViolation({ kind: "direction", dir: "e" }, { steps: east }), null);
  assert.equal(M.compelViolation({ kind: "direction", dir: "n" }, { steps: east }), 1);
  assert.deepEqual([1, 2, 8, 9].map(M.confusionBehavior), ["direction", "stay", "stay", "free"]);
});
await test("a listed effect compels automatically; the GM can switch it off", async () => {
  reset();
  const pc = mover({ id: "pc", x: 0 });
  pc.actor.effects = [{ name: "Turned" }];
  assert.equal(CN.compelledOf(pc).kind, "away");
  await CP.setCompelled(pc, { kind: "off" });
  assert.equal(CN.compelledOf(pc), null);
});
await test("a failing compel handler reaches the logger", async () => {
  reset();
  F.registerFeatureHooks();
  await hooks.get("deleteActiveEffect")[0]({ get statuses() { throw new Error("boom"); } });
  assert.deepEqual(errors.at(-1), ["deleteActiveEffect", "boom"]);
});

console.log(`\n${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
