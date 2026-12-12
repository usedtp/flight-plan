// Movement core (0.10.0): types, speed switching, Prone, creature spaces, Frightened, compelled movement.
// Run: node --test tests/movement.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { F, T, M, P, CN, CP, SP, at, reset, mover, go, errors, hooks } from "./support/move-env.mjs";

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
  assert.deepEqual(errors().at(-1), ["deleteActiveEffect", "boom"]);
});

