// Crossing walls (0.19.0): which walls, which side, chains, prices, stops, answers, falls.
// Run: node tests/walls.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { escapeHTML } from "./support/foundry.mjs";
import "./support/logger.mjs";
let pass = 0, failN = 0;
const test = async (name, fn) => { try { await fn(); pass++; console.log("ok  ", name); } catch (e) { failN++; console.log("FAIL", name, "\n   ", e.stack); } };
// The same mocked Foundry as tests/movement.mjs.
const src = fs.readFileSync(new URL("./movement.mjs", import.meta.url), "utf8");
const mock = src.slice(src.indexOf("const GRID = 100;"), src.indexOf('await test("Speed for each movement type"'));
const body = mock.replaceAll('await import("../', `await import("${new URL("..", import.meta.url).href}`);
const AsyncFunction = (async () => {}).constructor;
const env = await new AsyncFunction("escapeHTML", `${body}
return { F, P, T, mover, at, reset, settings, chat, errors, go, tick, game, docs, scene };`)(escapeHTML);
const { F, P, mover, at, reset, settings, chat, errors, go, game, docs, scene } = env;
const C = await import("../scripts/walls-core.mjs");
const W = await import("../scripts/walls.mjs");

function wall(id, c, { ground = null, move = 20, door = 0, ds = 0, dir = 0 } = {}) {
  const flags = ground ? { ground: structuredClone(ground) } : {};
  return { id, c, move, door, ds, dir, levels: new Set(), flags, getFlag: (m, k) => flags[k] };
}
const walls = list => {
  const out = [...list];
  out.get = id => out.find(w => w.id === id);
  scene.walls = out;
  scene.updateEmbeddedDocuments = async (type, updates) => {
    for (const u of updates) {
      const w = out.get(u._id);
      for (const [path, value] of Object.entries(u)) {
        if (path === "_id") continue;
        const keys = path.split(".").slice(2);
        let node = w.flags;
        for (const k of keys.slice(0, -1)) node = node[k] ??= {};
        node[keys.at(-1)] = value;
      }
    }
  };
  return out;
};
// A wall across the row at x, three squares tall. Moving east comes from one side of it.
const across = x => [x * 100, -100, x * 100, 200];
const west = C.sideOf(across(2), { x: 0, y: 50 });
const answer = (type, feet = 0) => ({ [west]: { type, feet } });
const walk = x => ({ ...at(x), elevation: 0, action: "walk" });
const cards = kind => [...chat.values()].filter(m => m.flags["flight-plan"].kind === kind);
const saved = t => t.getFlag("flight-plan", "plan")?.legs ?? [];
function setup(list = []) { reset(); walls(list); return mover({ id: "pc", x: 0 }); }

await test("which walls ask: movement walls and closed doors, not open doors or sight walls", () => {
  const list = [{ id: "a", move: 20, door: 0 }, { id: "open", move: 20, door: 1, ds: 1 }, { id: "locked", move: 20, door: 1, ds: 2 }, { id: "sight", move: 0, door: 0 }]
    .map(w => ({ c: across(2), levels: [], ...w }));
  assert.deepEqual(C.blockingWalls(list).map(w => w.id), ["a", "locked"]);
});
await test("a chain joins walls where exactly two meet, and knows flipped pieces", () => {
  const w = (id, c) => ({ id, c, move: 20, door: 0 });
  const chain = C.chainOf([w("a", [0, 0, 0, 100]), w("b", [0, 200, 0, 100]), w("c", [0, 200, 0, 300]), w("x", [500, 0, 500, 100])], "a");
  assert.deepEqual(chain.map(p => [p.id, p.flipped]).sort(), [["a", false], ["b", true], ["c", false]]);
  const tee = C.chainOf([w("a", [0, 0, 0, 100]), w("b", [0, 100, 0, 200]), w("c", [0, 100, 100, 100])], "a");
  assert.equal(tee.length, 1);
});
await test("swim: 10 ft, wall, 10 ft of water costs 30 without a Swim Speed", async () => {
  const pc = setup([wall("w", across(3), { ground: answer("swim") })]);
  const p = P.pricePlan(pc, [walk(4)]);
  assert.deepEqual([p.cost, p.end, p.wall], [30, 4, false]);
  assert.equal(p.marks[0].text.includes("swim"), true, p.marks[0].text);
  await go(pc, [walk(4)]);
  assert.equal(pc._source.x, 400);
});
await test("climb: 5 ft, 10 ft wall, 5 ft costs 30; a Climb Speed pays N", () => {
  const pc = setup([wall("w", across(2), { ground: answer("climb", 10) })]);
  const p = P.pricePlan(pc, [walk(2)]);
  assert.equal(p.cost, 30);
  assert.match(p.marks[0].text, /Climb 10 ft at the wall \(\+20\)/);
  pc.actor.system.attributes.movement.speeds.climb = 30;
  assert.equal(P.pricePlan(pc, [walk(2)]).cost, 20);
  assert.equal(P.pricePlan(pc, [walk(2)], { override: { terrain: true } }).cost, 20);
});
await test("difficult ground beyond a wall costs 1 extra per foot, to the end of the leg", () => {
  const pc = setup([wall("w", across(2), { ground: answer("difficult") })]);
  assert.equal(P.pricePlan(pc, [walk(4)]).cost, 35);
  assert.equal(P.pricePlan(pc, [walk(4)], { override: { terrain: true } }).cost, 20);
});
await test("Real wall: the plan is cut and the rest dropped", async () => {
  const pc = setup([wall("w", across(2), { ground: answer("real") })]);
  const p = P.pricePlan(pc, [walk(4)]);
  assert.deepEqual([p.steps.length, p.wall, p.wallAsk], [2, true, null]);
  await go(pc, [walk(4)]);
  assert.equal(pc._source.x, 100);
  assert.equal(saved(pc).length, 0);
});
await test("unanswered: the plan stops at the wall, keeps the rest and says what to ask", async () => {
  const pc = setup([wall("w", across(2))]);
  const p = P.pricePlan(pc, [walk(4)]);
  assert.deepEqual(p.wallAsk, { wallId: "w", side: west });
  await go(pc, [walk(4)]);
  assert.equal(pc._source.x, 100);
  assert.equal(saved(pc)[0]?.waypoints.at(-1).x, 400);
  await go(pc, saved(pc)[0].waypoints, { fromPlan: true });
  assert.equal(pc._source.x, 100);
  assert.equal(saved(pc)[0]?.waypoints.at(-1).x, 400);
  assert.deepEqual(errors, []);
});
await test("the player's request posts a card for the GM", async () => {
  const pc = setup([wall("w", across(2))]);
  await F.onFeatureMessage({ type: "wallAsk", tokenUuid: pc.uuid, wallId: "w", side: west, from: "p1" });
  assert.equal(cards("wallask").length, 1);
});
await test("an answer is written to every piece of the chain, on the matching side; forget clears it", async () => {
  const pc = setup([wall("a", [200, -100, 200, 100]), wall("b", [200, 300, 200, 100])]);
  await W.setAnswer(scene, "a", west, { type: "climb", feet: 15 });
  const other = C.otherSide(west);
  assert.deepEqual(scene.walls.get("a").flags.ground[west], { type: "climb", feet: 15 });
  assert.deepEqual(scene.walls.get("b").flags.ground[other], { type: "climb", feet: 15 });
  assert.equal(W.answeredChains(scene).length, 1);
  assert.equal(P.pricePlan(pc, [walk(2)]).cost, 40);
  await W.forgetAnswer(scene, "a", west);
  assert.equal(W.answeredChains(scene).length, 0);
});
await test("this crossing only: stored on the token and used up by the move", async () => {
  const pc = setup([wall("w", across(2))]);
  await W.setAnswer(scene, "w", west, { type: "normal" }, { remember: false, tokenDoc: pc });
  assert.equal(scene.walls.get("w").flags.ground, undefined);
  await go(pc, [walk(3)]);
  assert.equal(pc._source.x, 300);
  assert.ok(!pc.getFlag("flight-plan", "wallOnce"));
});
await test("movement runs out in water: the rest is saved and stays in the water", async () => {
  const pc = setup([wall("w", across(2), { ground: answer("swim") })]);
  await go(pc, [walk(8)]);
  const rest = saved(pc)[0].waypoints;
  assert.equal(rest[0].fpGround, "swim");
  assert.equal(rest.at(-1).action, "walk");
  assert.equal(pc._source.x, 300);
  assert.equal(P.pricePlan(pc, rest).cost, 50);
});
await test("Water Walk: water costs nothing extra", () => {
  const pc = setup([wall("w", across(2), { ground: answer("swim") })]);
  pc.actor.appliedEffects = [{ name: "Water Walking" }];
  assert.equal(P.pricePlan(pc, [walk(4)]).cost, 20);
});
await test("setting off and Free move leave walls to Foundry", () => {
  const pc = setup([wall("w", across(2))]);
  assert.equal(P.pricePlan(pc, [walk(4)], { override: { free: true } }).steps.length, 5);
  settings.set("wallCrossing", false);
  assert.equal(P.pricePlan(pc, [walk(4)]).wallAsk, null);
});
await test("a wall freed from movement asks nothing", () => {
  const pc = setup([wall("w", across(2), { move: 0 })]);
  assert.equal(P.pricePlan(pc, [walk(4)]).wallAsk, null);
});
await test("jumps: a Real wall stops them, any other answer passes free", () => {
  const jump = x => ({ ...at(x), elevation: 0, action: "jump" });
  let pc = setup([wall("w", across(2), { ground: answer("real") })]);
  assert.equal(P.pricePlan(pc, [jump(2)]).wall, true);
  pc = setup([wall("w", across(2), { ground: answer("climb", 20) })]);
  assert.equal(P.pricePlan(pc, [jump(2)]).cost, P.pricePlan(setup(), [jump(2)]).cost);
});
await test("a teleport passes a Real wall with no question", () => {
  globalThis.CONFIG.Token.movement.actions.blink = { teleport: true, walls: null };
  const pc = setup([wall("w", across(2), { ground: answer("real") })]);
  pc.actor.items = [{ name: "Misty Step", type: "spell", system: {} }];
  const p = P.pricePlan(pc, [{ ...at(4), elevation: 0, action: "blink", fpTeleport: { id: "misty-step" } }]);
  assert.deepEqual([p.wall, p.wallAsk, p.steps.at(-1).x], [false, null, 400]);
});
await test("the preview constraint skips answered crossings only", () => {
  const pc = setup([wall("w", across(2), { ground: answer("normal") })]);
  const calls = [];
  const constrain = (steps, options = {}) => { calls.push([steps.length, !!options.ignoreWalls]); return [steps, false]; };
  P.pricePlan(pc, [walk(4)], { constrain });
  assert.deepEqual(calls, [[2, false], [2, true], [3, false]]);
});
await test("drop: a fall card for N ft, the rest of the plan cleared, damage for N ft", async () => {
  const pc = setup([wall("w", across(2), { ground: answer("drop", 20) })]);
  await go(pc, [walk(4)]);
  assert.equal(pc._source.x, 200);
  assert.equal(saved(pc).length, 0);
  const [card] = cards("fall");
  assert.match(card.content, /Falls 20 ft/);
  const posted = [];
  globalThis.dnd5e = { rules: { postFallDamage: async (tokens, feet) => posted.push([tokens.length, feet]) } };
  docs.set(pc.uuid, pc);
  const FA = await import("../scripts/falls.mjs");
  await FA.dropNow(card);
  assert.deepEqual(posted, [[1, 20]]);
});
await test("a flier does not fall at a drop", () => {
  const pc = setup([wall("w", across(2), { ground: answer("drop", 20) })]);
  pc.actor.system.attributes.movement.speeds.fly = 30;
  const p = P.pricePlan(pc, [{ ...at(4), elevation: 0, action: "fly" }]);
  assert.deepEqual([p.walls.fall, p.steps.length], [null, 5]);
});
await test("errors reach the logger", async () => {
  const pc = setup([wall("w", across(2))]);
  Object.defineProperty(scene, "walls", { configurable: true, get() { throw new Error("walls broke"); } });
  await go(pc, [walk(4)]);
  Object.defineProperty(scene, "walls", { configurable: true, writable: true, value: [] });
  assert.ok(errors.some(e => String(e).includes("walls broke")), JSON.stringify(errors));
});

console.log(`\n${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
