// Lines the nightly break check listed as caught by no test, in main.mjs, goal-tree.mjs and turn-core.mjs (0.82.0
// changes those files). Run: node --test --test-reporter=spec tests/nightly-bar-lines.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { dnd5e2024 } from "usedtp-logger/test-kit";
import { flightWorld, GRID } from "./support/world.mjs";

const env = flightWorld();
await import("../scripts/main.mjs");
const GT = await import("../scripts/goal-tree.mjs");
const T = await import("../scripts/turn-core.mjs");
const { handlers } = await import("../scripts/cards.mjs");
const { isDisengaged } = await import("../scripts/disengage.mjs");
const { setLocalHandler } = await import("../scripts/gm-messages.mjs");
const { renderPanel, setDrawer } = await import("../scripts/panel-state.mjs");

/** A fighter on its turn, with the GM at the screen. */
function fighter(id) {
  game.user = game.users.get("gm");
  const scene = env.gridScene();
  const ft = env.mover(scene, { id, name: "Test Fighter", x: 2 * GRID, y: 2 * GRID });
  const combat = env.combatOn(scene);
  combat.join(ft); combat.turnOf(ft);
  return ft;
}

test("selecting a token draws the bar again", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let drawn = 0;
  setDrawer(async () => { drawn++; });
  Hooks.callAll("controlToken", null, true);
  t.mock.timers.tick(1000);
  await env.settle();
  assert.equal(drawn, 1);
});

test("Disengage used from the sheet reaches the GM as a Disengage", async () => {
  const ft = fighter("disengager"), sent = [];
  setLocalHandler(msg => { sent.push(msg); });
  Hooks.callAll("dnd5e.postUseActivity", { name: "Disengage", item: { name: "Disengage", type: "feat" }, actor: ft.actor });
  await env.settle();
  assert.deepEqual(sent.filter(m => m.type === "disengage").map(m => [m.tokenUuid, m.source]), [[ft.uuid, "Disengage"]]);
  assert.equal(isDisengaged(ft), false, "the GM's side marks it, not this browser");
});

test("after init, a route request card's four buttons answer", () => {
  assert.equal(handlers["fp-route-yes"], undefined, "not before init");
  Hooks.callAll("init");
  assert.deepEqual(["show", "yes", "change", "no"].map(k => typeof handlers[`fp-route-${k}`]), Array(4).fill("function"));
});

test("a familiar ends a condition its own way, each way once; healing does not list those ways", () => {
  const s = { helper: "familiar", items: [{ name: "Antitoxin", cures: ["poisoned", "diseased"] }], allyConditions: ["poisoned", "diseased"], touch: [], spells: [], features: [] };
  assert.equal(GT.level3("endCondition", "own", s).filter(r => r.name === "Antitoxin").length, 1);
  assert.deepEqual(GT.level3("healing", "own", s).filter(r => r.name === "Antitoxin"), []);
});

test("Utilize asks who only when it binds a creature", () => {
  const ids = choice => GT.stepsFor("utilize", choice).map(x => x.id);
  assert.ok(ids("bind").includes("who"));
  assert.ok(!ids("slow").includes("who"));
});

test("Utilize gear is the mundane gear the rules name; a 2024 Crocodile's Bite, with its escape DC, is a grapple attack", () => {
  const actor = env.actor({ ...dnd5e2024("monsters", "Crocodile"), _id: "a-croc" });
  for (const item of actor.items) env.liveActivities(item);
  env.item2024(actor, "equipment", "Manacles");
  env.item2024(actor, "equipment", "Greataxe");
  const s = GT.summarise(actor);
  assert.deepEqual(s.utility, ["Manacles"]);
  assert.deepEqual(s.grappleAttacks, ["Bite"]);
});

test("a goal that is applied is a done step", () => {
  assert.equal(T.turnSteps([], { goal: "dodge", goalLabel: "Dodge", cost: "action" })[0].done, true);
});
