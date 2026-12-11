// Node tests with a mocked Foundry (part of the old tests/run.mjs). Run: node tests/run-ready.mjs
import assert from "node:assert/strict";
import { combat, R, GT, labels, ids, test, done } from "./support/run-env.mjs";

// ---- B69 Ready any action (05 section 23) ----
const readyFighter = (o = {}) => ({ canReady: true, spells: [], items: [{ name: "Longsword", kind: "weapon" }], ...o });
await test("B69 When shown: the steps end with When, then The path; rows are Now (picked) and Ready", () => {
  const labels = GT.stepsFor("attack", "single", { name: "Longsword" }, readyFighter()).map(s => s.label);
  assert.deepEqual(labels.slice(-2), ["When", "The path"], labels.join(" | "));
  assert.deepEqual(GT.whenRows().map(r => r.label), ["Now", "Ready"]);
  assert.deepEqual(GT.whenRows().map(r => r.line2), ["your Action this turn", "your Reaction when the trigger happens"]);
  assert.equal(GT.whenRows()[0].id, GT.WHEN_DEFAULT);
});
await test("B69 When not shown: Reaction used, Bonus Action attack, Healing Word, Dodge, Arms of Hadar", () => {
  const ids = (...a) => GT.stepsFor(...a).map(s => s.id);
  const now = { combat: true, ownTurn: true, reactionUsed: null, cantReact: null };
  assert.equal(GT.canReadyNow(now), true);
  assert.equal(GT.canReadyNow({ ...now, reactionUsed: "Shield" }), false);
  assert.equal(GT.canReadyNow({ ...now, cantReact: "Arms of Hadar" }), false);
  assert.equal(GT.canReadyNow({ ...now, combat: false }), false);
  assert.equal(GT.canReadyNow({ ...now, ownTurn: false }), false);
  assert.ok(ids("attack", "single", null, readyFighter()).includes("when"), "control: it is there when allowed");
  assert.ok(!ids("attack", "single", null, readyFighter({ canReady: false })).includes("when"));
  assert.ok(!ids("baAttack", "Shortsword", null, readyFighter()).includes("when"));
  assert.ok(!ids("healing", "single", { name: "Healing Word", action: "Bonus Action" }, readyFighter()).includes("when"));
  assert.ok(!ids("dodge", null, null, readyFighter()).includes("when"));
  for (const g of ["retreat", "sneakAway", "hazard", "escape", "standUp", "mount", "dismount", "hide", "cover"]) assert.ok(!ids(g, null, null, readyFighter()).includes("when"), g);
  assert.deepEqual(ids("movement", "walk", null, readyFighter()), ["how", "when", "path", "rest"]);
  assert.deepEqual(ids("control", "single", { name: "Hold Person", action: "Action" }, readyFighter()), ["targets", "range", "movement", "when", "rest"]);
});
await test("B69 Ready on a spell: it is held with Concentration, and the old Concentration ends", () => {
  assert.deepEqual(GT.readyWarnings("Hold Person", { concentratingOn: "Bless" }),
    ["Ready holds Hold Person with Concentration until your next turn", "Bless will end"]);
  assert.deepEqual(GT.readyWarnings("Hold Person", { concentratingOn: null }), ["Ready holds Hold Person with Concentration until your next turn"]);
});
await test("B69 ready flag: from the picks, and a 0.16.0 flag reads as a move", async () => {
  const R = await import("../scripts/ready-core.mjs");
  const made = R.readyFrom({ goal: "attack", choice: "single", weapon: "Longsword", use: "Item.x", trigger: { type: "reach" } });
  assert.deepEqual({ kind: made.kind, goal: made.goal, label: made.label, use: made.use, trigger: made.trigger },
    { kind: "action", goal: "attack", label: "Longsword attack", use: "Item.x", trigger: { type: "reach" } });
  assert.equal(R.readyFrom({ goal: "control", card: "Hold Person", trigger: { type: "reach" } }).label, "Hold Person");
  assert.equal(R.readyFrom({ goal: "movement", trigger: { type: "reach" } }).label, "move");
  assert.equal(R.readyFrom({ goal: "movement", trigger: { type: "reach" } }).kind, "move");
  assert.equal(R.readyFrom({ goal: "help", choice: "check", trigger: { type: "text", text: "the door opens" } }).label, "Help");
  const a = { x: 1, y: 2 };
  const old = R.normalizeReady({ waypoints: [a], trigger: "door" });
  assert.deepEqual({ kind: old.kind, waypoints: old.waypoints, trigger: old.trigger }, { kind: "move", waypoints: [a], trigger: { type: "text", text: "door" } });
  assert.equal(R.normalizeReady(null), null);
});
await test("B69 enters reach: the first square inside; a teleport's landing; not an ally; not unseen", async () => {
  const R = await import("../scripts/ready-core.mjs");
  const readier = { id: "r", x: 0 };
  const inReach = (step, h) => Math.abs(step.x - h.x) <= 5;
  const walk = [20, 15, 10, 5].map(x => ({ x }));
  const at = (steps, o = {}) => [...R.readyStops(steps, [readier], { inReach, hostile: () => true, sees: () => true, end: steps.length - 1, ...o }).keys()];
  assert.deepEqual(at(walk), [3]);
  assert.deepEqual(at([{ x: 60 }, { x: 5, action: "blink" }]), [1]);
  assert.deepEqual(at(walk, { hostile: () => false }), []);
  assert.deepEqual(at(walk, { sees: () => false }), []);
});

await test("B69 AoE: the When card waits for the picked spot, so the AoE steps keep the bar short", () => {
  assert.equal(GT.whenOpen(null), true, "not an AoE");
  assert.equal(GT.whenOpen({ step: "allies", picks: { spot: null } }), false);
  assert.equal(GT.whenOpen({ step: "spots", picks: { spot: null } }), false);
  assert.equal(GT.whenOpen({ step: "spots", picks: { spot: 0 } }), true);
});

await test("FP-2: bar redraws in one burst share one draw; FP-8: self-test code is not imported at load; FP-9: render guards don't toast", async () => {
  const P = await import("../scripts/panel.mjs");
  const a = P.renderPanel(), b = P.renderPanel(), c = P.renderPanel();
  assert.ok(a === b && b === c, "one pending draw for three calls");
  await a;
  assert.notEqual(P.renderPanel(), a, "a later call schedules a new draw");
  const fs = await import("node:fs");
  const main = fs.readFileSync(new URL("../scripts/main.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(main, /^import .* from "\.\/(selftest|scenarios)\.mjs";$/m, "no static import of the self-test or scenarios");
  const panel = fs.readFileSync(new URL("../scripts/panel.mjs", import.meta.url), "utf8");
  assert.match(panel, /const drawPanel = \(\) => log\(\)\.guard\("panel"[\s\S]*?\n\}, \{ notify: false \}\);/, "bar draw: no toast");
  const cards = fs.readFileSync(new URL("../scripts/cards.mjs", import.meta.url), "utf8");
  assert.match(cards, /guard\("renderCard"[\s\S]*?\}, \{ notify: false \}\)\);/, "card render: no toast");
});

done();
