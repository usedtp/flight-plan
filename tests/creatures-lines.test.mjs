// The Creatures list and card (05f 30.x): lines the nightly break check listed as caught by no test, each with a test that
// fails when its line is broken, and 0.71.0's rule that the GM's press on a creature's words sets no target mark.
// Characters: the fixture's real dnd5e 2024 fighter and wizard; weapons, Sneak Attack and monsters: dnd5e's 2024 compendiums.
// Run: node --test --test-reporter=spec tests/creatures-lines.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dnd5e2024 } from "usedtp-logger/test-kit";
import { flightWorld, GRID, MODULE } from "./support/world.mjs";

const env = flightWorld();
globalThis.document ??= { addEventListener() {}, removeEventListener() {} }; // KIT-GAP: the planner listens for keys
// KIT-GAP: PIXI and the canvas layers the planner draws on; drawing is not what this test checks.
const noop = () => new Proxy(function () {}, { set: () => true, get: (o, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : k === "children" ? [] : noop()), apply: () => noop(), construct: () => noop() });
globalThis.PIXI = noop();
window.removeEventListener ??= () => {}; // KIT-GAP: the world helper's window has only addEventListener
const C = await import("../scripts/creatures.mjs");
const P = await import("../scripts/planner.mjs");
const { registerCoachSettings } = await import("../scripts/coach.mjs");
C.registerCreatureSettings();
registerCoachSettings(() => {});
const PCS = JSON.parse(readFileSync(new URL("./fixtures/npc-2024.json", import.meta.url), "utf8"));
const held = name => { const w = dnd5e2024("equipment", name); w.system.equipped = true; return w; };

/** A rogue (the fixture fighter with a Rapier and Sneak Attack, owned by player p1), a Goblin Warrior and an ally next to it. */
function fight() {
  for (const s of Array.from(globalThis.game.scenes ?? [])) s.delete?.();
  const scene = env.gridScene();
  Object.assign(globalThis.canvas, { app: { view: { style: {} } }, interface: noop(), stage: noop() });
  const combat = env.combatOn(scene);
  const rogue = env.mover(scene, { id: "rog", x: 2 * GRID, y: 2 * GRID, name: "Test Rogue",
    actor: { ...structuredClone(PCS.fighter), _id: "a-rog", name: "Test Rogue", items: [held("Rapier"), dnd5e2024("classes", "Sneak Attack")] } });
  const gob = env.mover(scene, { id: "gob", x: 4 * GRID, y: 2 * GRID, disposition: -1, owner: false, name: "Goblin Warrior", actor: { ...dnd5e2024("monsters", "Goblin Warrior"), _id: "a-gob" } });
  const ally = env.mover(scene, { id: "ally", x: 5 * GRID, y: 2 * GRID, name: "Test Ally", actor: { ...structuredClone(PCS.wizard), _id: "a-ally", name: "Test Ally" } });
  for (const t of [rogue, gob, ally]) { for (const it of t.actor.items) env.liveActivities(it); combat.join(t); }
  combat.started = true;
  combat.turnOf(rogue);
  env.clearSight(rogue, gob, ally);
  globalThis.game.user = globalThis.game.users.get("gm");
  for (const u of Array.from(globalThis.game.users)) u.updateTokenTargets?.([]);
  return { combat, rogue, gob, ally };
}
const asPlayer = async fn => {
  globalThis.game.user = globalThis.game.users.get("p1");
  try { return await fn(); } finally { globalThis.game.user = globalThis.game.users.get("gm"); }
};
const rapierId = t => Array.from(t.actor.items).find(i => i.name === "Rapier").id;
const targetedBy = user => Array.from(user.targets, x => x.document.id);

/** The bar card's rows, wired as fillCard wires them; returns a function that fires an event on one row part. */
async function cardRows(t) {
  env.setSetting("creatureList", "card");
  const handlers = {};
  const box = { addEventListener(type, fn) { handlers[type] = fn; }, contains: () => true, set innerHTML(v) {} };
  await C.fillCard({ querySelector: sel => (sel === '[data-fp="ccard"]' ? box : null) }, t);
  return async (type, fp, token) => { handlers[type]({ target: { closest: () => ({ dataset: { fp, token } }) } }); await env.settle(); };
}

test("30.14 Sneak Attack shows for the rogue's target with an ally next to it, and not when that ally is Incapacitated", async () => {
  const { rogue, gob, ally } = fight();
  await asPlayer(async () => {
    const line = () => C.aimInfo(rogue, gob.id, { goal: "attack", useId: rapierId(rogue) }).line2 ?? "";
    assert.match(line(), /Sneak Attack works: Test Ally is next to it/);
    ally.actor.statuses.add("incapacitated");
    assert.doesNotMatch(line(), /Sneak Attack/);
    ally.actor.statuses.delete("incapacitated");
  });
});

test("30.14 the rogue's attack on that target teaches it the Sneak Attack reason (it was the attacker's own view)", async () => {
  const { rogue, gob } = fight();
  await asPlayer(async () => {
    globalThis.game.user.updateTokenTargets([gob.id]);
    const attack = Array.from(rogue.actor.items).find(i => i.name === "Rapier").system.activities.find(a => a.type === "attack");
    const flags = () => JSON.stringify(globalThis.game.user.getFlag(MODULE, "coachLearned") ?? {});
    const before = flags();
    await C.onActivity(attack);
    assert.notEqual(flags(), before, "a reason was learned");
    assert.match(flags(), /sneak/, flags());
  });
});

test("0.71.0 the GM's press on a creature's words in the card sets no target mark; a player's press still targets it", async () => {
  const { rogue, gob } = fight();
  const fire = await cardRows(rogue);
  await fire("click", "cwords", gob.id);
  assert.deepEqual(targetedBy(globalThis.game.user), [], "the GM: no mark");
  await P.stopPlanning(false);
  await asPlayer(async () => {
    await fire("click", "cwords", gob.id);
    assert.deepEqual(targetedBy(globalThis.game.user), [gob.id], "a player: targeted");
    await P.stopPlanning(false);
  });
});

test("the card's picture: hovering a creature's face lights its token, leaving it puts it back", async () => {
  const { rogue, gob } = fight();
  const calls = [];
  Object.assign(gob.object, { _onHoverIn: () => calls.push("in"), _onHoverOut: () => calls.push("out") });
  const fire = await cardRows(rogue);
  await fire("mouseover", "cface", gob.id);
  assert.deepEqual(calls, ["in"], "hovering only lights it");
  await fire("mouseout", "cface", gob.id);
  assert.deepEqual(calls, ["in", "out"], "leaving only puts it back");
});

test("traits a character saw are added to what it knew (GM side); a message without a target name writes nothing", async () => {
  const { rogue, gob } = fight();
  await C.onTraits({ actorUuid: rogue.actor.uuid, target: gob.actor.uuid, traits: { fire: "resistance" } });
  assert.match(JSON.stringify(rogue.actor.getFlag(MODULE, "traits")), /resistance/);
  await rogue.actor.unsetFlag(MODULE, "traits");
  await C.onTraits({ actorUuid: rogue.actor.uuid, target: 7, traits: { fire: "resistance" } });
  assert.equal(rogue.actor.getFlag(MODULE, "traits"), undefined);
});

test("the Creatures window opens and is returned to its caller", async () => {
  fight();
  env.setSetting("creatureList", "window");
  const app = await C.openCreatures({ gm: true });
  assert.ok(app, "the window");
  await C.closeCreatures();
});

test("the creature hooks are registered: usage cards and activity uses", () => {
  C.registerCreatureHooks();
  assert.equal(env.hookCount("createChatMessage"), 1);
  assert.equal(env.hookCount("dnd5e.postUseActivity"), 1);
});

test("releasing Flight Plan's targets forgets them", async () => {
  const { gob } = fight();
  const T = await import("../scripts/fp-targets.mjs");
  T.targetOnly(gob);
  assert.equal(T.targetedByPlan(), 1);
  T.releaseTargets();
  assert.equal(T.targetedByPlan(), 0);
  assert.deepEqual(targetedBy(globalThis.game.user), []);
});
