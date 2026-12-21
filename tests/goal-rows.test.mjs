// Goal rows and goal cards on the bar: lines the nightly break check listed as caught by no test (issue "Breaks no test
// caught (nightly)"), each with a test that fails when its line is broken. Run: node --test --test-reporter=spec tests/goal-rows.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { dnd5e2024 } from "usedtp-logger/test-kit";
import { flightWorld } from "./support/world.mjs";

flightWorld(); // foundry.utils.escapeHTML for the cards
const GT = await import("../scripts/goal-tree.mjs");
const { goalCards } = await import("../scripts/panel-cards.mjs");
const ids = rows => rows.map(r => r.id);

test("a familiar can Stabilize an ally at 0 Hit Points itself (First aid): level 2 is Stabilize", () => {
  const s = { helper: "familiar", downAlly: true, items: [] };
  assert.deepEqual(ids(GT.level2("healing", s)), ["stabilize"]);
  assert.deepEqual(GT.level3("healing", "stabilize", s).map(r => r.name), ["First aid"]);
});

test("Utilize, Find a way: a stuck door nearby adds its row; Slow down does not", () => {
  const door = "A stuck door, lever, crank or drawbridge";
  assert.ok(GT.level3("utilize", "way", { utility: [], doorNear: true }).some(r => r.name === door));
  assert.ok(!GT.level3("utilize", "slow", { utility: ["Caltrops"], doorNear: true }).some(r => r.name === door));
});

test("a Pact of the Chain familiar's Attack: Command it (Investment of the Chain Master) or Instead of one of your attacks", () => {
  assert.deepEqual(ids(GT.level2("attack", { helper: "familiar", chain: true, investment: true })), ["command", "instead"]);
  assert.deepEqual(ids(GT.level2("attack", { helper: "familiar", chain: true, investment: true, ownerIncapacitated: true })), []);
});

test("a controlled Celestial Steed (dnd5e 2024) heals with its Healing Touch as a Bonus Action", () => {
  const steed = dnd5e2024("monsters", "Celestial Steed");
  const s = GT.summarise(steed, { helper: "controlledMount" });
  assert.deepEqual(s.steed, { goal: "healing", name: "Healing Touch" });
});

test("Study: Escape Maze has only the check; lore asks which one first", () => {
  assert.deepEqual(GT.stepsFor("study", "maze").map(x => x.id), ["check"]);
  assert.deepEqual(GT.stepsFor("study", "lore").map(x => x.id), ["which", "check"]);
});

test("an area spell's steps follow the picked spell: Burning Hands asks Allies, Sleep (creatures of your choice) would not", () => {
  const spells = [
    { name: "Sleep", level: 1, tags: ["control"], scopes: ["aoe"], range: 60, action: "Action", chooses: true, area: { type: "sphere", size: 5 } },
    { name: "Burning Hands", level: 1, tags: ["damage"], scopes: ["aoe"], range: 0, action: "Action", area: { type: "cone", size: 15, self: true } }
  ];
  const area = { step: "allies", picks: { must: [], you: "safe", allies: null, avoid: [], safe: [], mustSel: [], allySel: [] }, ids: ["mustHit", "you", "allies", "spots"], creatures: [], allyRows: [], spots: [] };
  const html = goalCards(GT.goalById("spellDamage"), { spells, items: [], features: [] }, { choice: "aoe", pick: { card: "Burning Hands" }, area });
  assert.ok(html.includes("Next: Allies"), html);
});

test("Get away: the spots card shows with the choice made, and not when the action is the escape check", () => {
  const away = actions => ({ choice: "run", goal: "retreat", title: "Squares far from enemies", actions, spot: null, note: null,
    spots: [{ stand: { x: 100, y: 0 }, line2: "15 ft from the nearest enemy" }] });
  const goal = GT.goalById("retreat");
  assert.ok(goalCards(goal, null, { away: away([{ id: "dash", label: "Dash" }]), pick: {} }).includes('data-fp="wspot"'));
  assert.ok(!goalCards(goal, null, { away: away([{ id: "escape", label: "Escape" }]), pick: {} }).includes('data-fp="wspot"'));
});
