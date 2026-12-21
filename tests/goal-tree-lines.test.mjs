// goal-tree.mjs lines the nightly break check found untested, each checked on real dnd5e 2024 creatures.
// Run: node --test --test-reporter=spec tests/goal-tree-lines.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { flightWorld } from "./support/world.mjs";

const env = flightWorld();
const GT = await import("../scripts/goal-tree.mjs");
const ids = s => GT.goalTree(s).groups.flatMap(g => g.goals.map(x => x.id));

test("Find Steed: the 2024 Otherworldly Steed's Bonus Action follows its creature type", () => {
  for (const [type, goal, name] of [["celestial", "healing", "Healing Touch (Celestial Only)"], ["fiend", "debuff", "Fell Glare (Fiend Only)"], ["fey", "teleport", "Fey Step (Fey Only)"]]) {
    const steed = env.actor2024("Otherworldly Steed", { name: `Test Steed (${type})` });
    steed.system.details.type.value = type;
    const s = GT.summarise(steed, { helper: "controlledMount" });
    assert.ok(ids(s).includes(goal), `${type}: ${ids(s)}`);
    assert.equal(GT.level3(goal, "single", s)[0]?.name, name, `${type}: its own feature`);
  }
});

test("a familiar (2024 Pseudodragon) can stabilize a dying ally with its own first aid", () => {
  const s = GT.summarise(env.actor2024("Pseudodragon", { name: "Test Pseudodragon" }), { helper: "familiar", downAlly: true });
  assert.ok(ids(s).includes("healing"), `${ids(s)}`);
  assert.ok(GT.level3("healing", "stabilize", s).some(r => r.name === "First aid"), JSON.stringify(GT.level3("healing", "stabilize", s)));
});

test("Utilize > Find a way offers the door beside a 2024 Guard, and only there", () => {
  const s = GT.summarise(env.actor2024("Guard", { name: "Test Guard" }), { doorNear: true });
  const names = choice => GT.level3("utilize", choice, s).map(r => r.name);
  assert.ok(names("way").length > 0 && names("way").some(n => /door/i.test(n)), `way: ${names("way")}`);
  for (const other of ["light", "climb"]) assert.ok(!names(other).some(n => /door/i.test(n)), `${other}: ${names(other)}`);
});

test("a Pact of the Chain familiar (2024 Imp) attacks instead of one of your attacks", () => {
  const s = GT.summarise(env.actor2024("Imp", { name: "Test Imp" }), { helper: "familiar", chain: true });
  assert.ok(ids(s).includes("attack"), `${ids(s)}`);
  assert.deepEqual(GT.level2("attack", s).map(c => c.label), ["Instead of one of your attacks"]);
});

test("Study: escaping a Maze needs no 'Which one' step, lore does", () => {
  const s = GT.summarise(env.actor2024("Guard", { name: "Test Guard" }), { inMaze: true });
  const steps = choice => GT.stepsFor("study", choice, null, s).map(x => x.id);
  assert.ok(!steps("maze").includes("which"), `maze: ${steps("maze")}`);
  assert.ok(steps("lore").includes("which"), `lore: ${steps("lore")}`);
});
