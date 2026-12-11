// Jumping (0.14.0): limits, running start, High Jump landings, Difficult Terrain, ledger flags.
// Run: node tests/jump.mjs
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
return { P, E, T, C, F, mover, makeToken, at, reset, settings, chat, errors, docs, go, tick, game };`)(escapeHTML);
const { P, E, T, C, mover, at, reset, settings, chat, errors, go, tick } = env;
const J = await import("../scripts/jump-core.mjs");
const JM = await import("../scripts/jump.mjs");
const FA = await import("../scripts/falls.mjs");

await test("limits: Long, High, standing, double, multiplier, Peerless", () => {
  assert.equal(J.jumpLimit({ kind: "long", score: 16, mod: 3, running: true }), 16);
  assert.equal(J.jumpLimit({ kind: "long", score: 16, mod: 3 }), 8);
  assert.equal(J.jumpLimit({ kind: "high", score: 16, mod: 3, running: true }), 6);
  assert.equal(J.jumpLimit({ kind: "high", score: 16, mod: 3 }), 3);
  assert.equal(J.jumpLimit({ kind: "high", score: 3, mod: -4, running: true }), 0);
  assert.equal(J.jumpLimit({ kind: "long", score: 16, running: true, double: true }), 32);
  assert.equal(J.jumpLimit({ kind: "long", score: 16, running: false, multiplier: 3, plus: 10 }), 34);
  assert.equal(J.ledgeReach(6, 5), 13.5);
});
await test("run-up: only what comes right before, and only the allowed movement", () => {
  const steps = [{}, { action: "walk" }, { action: "crawl" }, { action: "walk" }, { action: "jump" }];
  const d = [0, 5, 10, 15, 20];
  assert.equal(J.runUp(steps, d, 3), 15);
  assert.equal(J.runUp(steps, d, 3, { actions: ["walk"] }), 5);
  assert.equal(J.runUp(steps, d, 3, { breaks: new Set([2]) }), 5);
});

// A Str 16 creature on a 5 ft grid.
function jumper(opts = {}) {
  const t = mover({ id: "pc", x: 0, ...opts });
  t.actor.system.abilities = { str: { value: 16, mod: 3 }, dex: { value: 10, mod: 0 } };
  t.actor.appliedEffects = [];
  t.actor.createEmbeddedDocuments = async (type, data) => { t.actor.appliedEffects.push(...data); };
  t._findSupportingSurface = () => ({ elevation: 0 });
  // Foundry also steps straight up or down.
  const complete = t.getCompleteMovementPath.bind(t);
  t.getCompleteMovementPath = path => path.slice(1).reduce((out, b) => {
    const a = out.at(-1);
    return out.concat(a.x === b.x ? [{ ...b }] : complete([a, b]).slice(1));
  }, [{ ...path[0] }]);
  const move = t.move;
  t.move = async function (piece) { await move.call(this, piece); this._source.elevation = piece.at(-1).elevation ?? 0; return true; };
  return t;
}
const jump = (x, kind = "long", elevation = 0) => ({ ...at(x), elevation, action: "jump", fpJump: kind });
const walk = x => ({ ...at(x), elevation: 0, action: "walk" });

await test("running Long Jump: 15 ft is fine, 20 ft is red", () => {
  reset();
  const pc = jumper();
  const ok = P.pricePlan(pc, [walk(2), jump(5)]);
  assert.equal(ok.why, null);
  assert.equal(ok.jumps[0].running, true);
  assert.equal(ok.cost, 25);
  assert.equal(ok.marks[1].text, "15 ft long jump, running (limit 16)");
  const far = P.pricePlan(pc, [walk(2), jump(6)]);
  assert.match(far.why, /Long Jump 20 ft: limit 16 ft/);
  assert.equal(far.end, 2, "stops at the take-off");
  assert.equal(P.pricePlan(pc, [walk(2), jump(6)], { override: { allow: true } }).why, null);
});
await test("standing Long Jump is half, and 5 ft of walking is not a running start without Athlete", () => {
  reset();
  const pc = jumper();
  assert.match(P.pricePlan(pc, [jump(2)]).why, /limit 8 ft/);
  assert.match(P.pricePlan(pc, [walk(1), jump(4)]).why, /limit 8 ft/);
  pc.actor.items = [{ name: "Athlete" }];
  assert.equal(P.pricePlan(pc, [walk(1), jump(4)]).why, null);
});
await test("Athlete stands up for 5 ft", () => {
  reset();
  const pc = jumper();
  pc.actor.statuses.add("prone");
  pc.actor.items = [{ name: "Athlete" }];
  const p = P.pricePlan(pc, [{ ...walk(2), fpBefore: "stand" }]);
  assert.equal(p.standCost, 5);
});
await test("no jumping while Prone or at Speed 0", () => {
  reset();
  const pc = jumper();
  pc.actor.statuses.add("prone");
  assert.match(P.pricePlan(pc, [jump(1)]).why, /Prone/);
  assert.equal(JM.cantJump(pc, true), "Prone");
  const still = jumper({ id: "still", speed: 0 });
  assert.equal(JM.cantJump(still, false), "Speed 0");
});
await test("High Jump with no ledge comes back down for free", () => {
  reset();
  const pc = jumper();
  const p = P.pricePlan(pc, [walk(2), jump(2, "high", 6)]);
  assert.equal(p.why, null);
  assert.equal(p.steps.at(-1).elevation, 0);
  assert.equal(p.cost, 16);
  assert.equal(p.falls, 0);
  assert.match(P.pricePlan(pc, [walk(2), jump(2, "high", 7)]).why, /High Jump 7 ft: limit 6 ft/);
  assert.match(P.pricePlan(pc, [jump(0, "high", 4)]).why, /limit 3 ft/);
});
await test("High Jump: a ledge within arm's reach is caught", () => {
  reset();
  const pc = jumper();
  pc._findSupportingSurface = ({ position }) => ({ elevation: position.x === 300 ? 10 : 0 });
  const p = P.pricePlan(pc, [walk(2), jump(3, "high", 10)]);
  assert.equal(p.why, null);
  assert.equal(p.jumps[0].caught, true);
  assert.equal(p.steps.at(-1).elevation, 10);
  assert.equal(p.cost, 16, "10 walked and the 6 ft jumped");
});
await test("house rule: coming down is a fall", () => {
  reset();
  settings.set("homebrew", true); settings.set("highJumpDescent", "fall");
  const pc = jumper();
  const p = P.pricePlan(pc, [walk(2), jump(2, "high", 6)]);
  assert.equal(p.steps.at(-1).elevation, 6);
});
await test("jumping setting off: no limits", () => {
  reset();
  settings.set("jumping", false);
  assert.equal(P.pricePlan(jumper(), [jump(6)]).why, null);
});
await test("Step of the Wind and the Jump spell", () => {
  reset();
  const pc = jumper();
  assert.equal(JM.limitFor(pc, "long", true), 16);
  pc.actor.appliedEffects = [{ name: "Jump" }];
  const p = P.pricePlan(pc, [jump(6)]);
  assert.equal(p.why, null);
  assert.equal(p.cost, 10);
  assert.equal(p.jumps[0].spring, "Jump spell");
  const twice = P.pricePlan(pc, [jump(6), jump(12)]);
  assert.match(twice.why, /limit 16 ft/, "once a turn");
});
await test("a run too far executes only up to the take-off, and the jump is saved", async () => {
  reset();
  const pc = jumper();
  await go(pc, [walk(2), jump(6)]);
  await tick();
  assert.equal(pc._source.x, 200);
  const plan = pc.getFlag("flight-plan", "plan");
  const left = (plan?.legs ?? plan)?.[0]?.waypoints.at(-1);
  assert.equal(left?.fpJump, "long");
  assert.deepEqual(errors, []);
});
await test("a Long Jump into Difficult Terrain asks for DC 10 Acrobatics; a failure is Prone", async () => {
  reset();
  const pc = jumper();
  pc.measureMovementPath = steps => ({ waypoints: steps.map((_, i) => ({ cost: i * 10, distance: i * 5 })) });
  await go(pc, [jump(1)]);
  await tick();
  const card = [...chat.values()].find(m => m.flags["flight-plan"].check?.purpose === "jumpLand");
  assert.ok(card, "check card");
  assert.equal(card.flags["flight-plan"].check.dc, 10);
  await C.checkHandlers.jumpLand(card, { tokenUuid: pc.uuid, result: { success: false }, data: {} });
  assert.ok(pc.actor.statuses.has("prone"));
});
await test("no fall card in the middle of a jump", async () => {
  reset();
  const pc = jumper();
  JM.midJump.add(pc.actor.uuid);
  await FA.onFallingEffect({ parent: Object.assign(pc.actor, { documentName: "Actor" }), statuses: ["falling"] });
  assert.equal(chat.size, 0);
  JM.midJump.clear();
});
await test("a Long Jump can't gain height", () => {
  reset();
  assert.match(P.pricePlan(jumper(), [jump(1, "long", 10)]).why, /can't gain height/);
});
await test("Boots of Striding and Springing: the Over capacity cap does not apply", async () => {
  reset();
  await import("../scripts/grapple.mjs");
  const pc = jumper();
  mover({ id: "dragged", x: 1 });
  await pc.setFlag("flight-plan", "drag", { ids: [], carry: ["dragged"], over: true });
  assert.equal(T.speedFor(pc.actor, ["walk"]), 30);
  assert.equal(T.tokenSpeed(pc, ["walk"]), 5);
  pc.actor.items = [{ name: "Boots of Striding and Springing", system: { equipped: true } }];
  assert.equal(T.tokenSpeed(pc, ["walk"]), 30);
});
await test("a new turn's ledger drops the earlier turn's Jump x, though setFlag merges", async () => {
  reset();
  const pc = jumper();
  const set = pc.setFlag;
  // Foundry merges an object flag into the stored one.
  pc.setFlag = (m, k, v) => set(m, k, { ...pc.getFlag(m, k), ...v });
  await pc.setFlag("flight-plan", "ledger", { key: "earlier", bonus: 0, extra: 0, notes: [], jumpMultiplier: 2 });
  await T.updateLedger(pc, { set: { jumpDouble: true } });
  assert.equal(pc.getFlag("flight-plan", "ledger").jumpDouble, true);
  assert.equal(pc.getFlag("flight-plan", "ledger").jumpMultiplier, undefined);
});
await test("an error while jumping reaches the logger", async () => {
  reset();
  const pc = jumper();
  pc.move = async () => { throw new Error("boom"); };
  await go(pc, [jump(1)]);
  assert.deepEqual(errors, [["executePlan", "boom"]]);
  assert.equal(JM.midJump.size, 0);
});

console.log(`\n${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
