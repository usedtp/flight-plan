// 0.70.0: Attack's target on the bar. The goal card's "Next" line follows the bar's rows (With, then Target, then Where),
// and one press on the creature in the Target row picks it and targets it for the roll (no separate crosshair).
// Live run 2026-12-21: the card said "Next: Who" while the bar asked for the weapon, and the Target row's name button
// did not target the creature, so the roll on the sheet had no target.
// Run: node --test --test-reporter=spec tests/attack-target.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dnd5e2024 } from "usedtp-logger/test-kit";
import { flightWorld, GRID } from "./support/world.mjs";

const env = flightWorld();
// KIT-GAP: the planner listens for keys on document; kept here so a test can press one.
const keys = [];
globalThis.document = { addEventListener(type, fn) { keys.push([type, fn]); }, removeEventListener(type, fn) { const i = keys.findIndex(k => k[1] === fn); if (i >= 0) keys.splice(i, 1); } };
// KIT-GAP: PIXI and the canvas layers the planner draws on; drawing is not what this test checks.
const noop = () => new Proxy(function () {}, { set: () => true, get: (o, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : k === "children" ? [] : noop()), apply: () => noop(), construct: () => noop() });
globalThis.PIXI = noop();
window.removeEventListener ??= () => {}; // KIT-GAP: the world helper's window has only addEventListener
const P = await import("../scripts/planner.mjs");
const { goalCards } = await import("../scripts/panel-cards.mjs");
const { goalById } = await import("../scripts/goal-tree.mjs");
const { barItems } = await import("../scripts/panel-items.mjs");
// Characters: the fixture's real dnd5e 2024 fighter (not in the compendiums); weapon and monster: dnd5e's 2024 compendiums.
const PCS = JSON.parse(readFileSync(new URL("./fixtures/npc-2024.json", import.meta.url), "utf8"));

/** A fighter with a Longsword and a Shortbow, a Goblin Warrior 2 squares away and an ally, in a combat on the fighter's turn. */
function fight() {
  for (const s of Array.from(globalThis.game.scenes ?? [])) s.delete?.();
  const scene = env.gridScene();
  Object.assign(globalThis.canvas, { app: { view: { style: {} } }, interface: noop(), stage: noop() });
  const combat = env.combatOn(scene);
  const pc = structuredClone(PCS.fighter);
  // Two weapons in hand, as on the character sheet, so the bar does not pick the only one for you.
  const weapons = ["Longsword", "Shortbow"].map(n => { const w = dnd5e2024("equipment", n); w.system.equipped = true; return w; });
  const ft = env.mover(scene, { id: "ft", x: 2 * GRID, y: 2 * GRID, name: pc.name, actor: { ...pc, _id: "a-ft", items: weapons } });
  const gob = env.mover(scene, { id: "gob", x: 4 * GRID, y: 2 * GRID, disposition: -1, owner: false, name: "Goblin Warrior", actor: { ...dnd5e2024("monsters", "Goblin Warrior"), _id: "a-gob" } });
  const ally = env.mover(scene, { id: "ally", x: 2 * GRID, y: 4 * GRID, name: "Ally", actor: { ...structuredClone(PCS.wizard), _id: "a-ally" } });
  for (const t of [ft, gob, ally]) { for (const it of t.actor.items) env.liveActivities(it); combat.join(t); }
  combat.turnOf(ft);
  globalThis.game.user = globalThis.game.users.get("gm");
  globalThis.game.user.updateTokenTargets([]);
  return { ft, gob, ally };
}
const targeted = () => Array.from(globalThis.game.user.targets, x => x.document.id);
const nextLine = () => /Next: ([^<]*)</.exec(goalCards(goalById(P.goalState().id), null, P.goalState()))?.[1] ?? null;
const sword = ft => P.goalState().uses.find(u => u.name === "Longsword") ?? assert.fail(`no Longsword in ${JSON.stringify(P.goalState().uses)} for ${ft.name}`);

test("0.70.0 Attack's Next line: With, then Target, then Where (the bar's row order)", async () => {
  const { ft, gob } = fight();
  P.startPlanning(ft, () => {});
  P.setGoal("attack");
  if (P.goalState().pick.target) P.setGoalTarget(P.goalState().pick.target); // nothing picked from the creature list
  assert.equal(nextLine(), "With", "nothing picked: the weapon first");
  P.setGoalTarget(gob.id);
  assert.equal(nextLine(), "With", "the creature first: still the weapon");
  P.setGoalTarget(gob.id);
  P.setGoalUse(sword(ft).id);
  assert.equal(nextLine(), "Target", "the weapon picked: then the creature");
  P.setGoalTarget(gob.id);
  assert.equal(nextLine(), "Where", "both picked: then the square");
  await P.stopPlanning(false);
});

test("0.70.0 a Ready attack skips Target: the trigger picks the creature", async () => {
  const { ft } = fight();
  P.startPlanning(ft, () => {});
  P.setGoal("attack");
  P.setGoalUse(sword(ft).id);
  const state = { ...P.goalState(), when: "ready", pick: { ...P.goalState().pick, target: null } };
  assert.equal(/Next: ([^<]*)</.exec(goalCards(goalById("attack"), null, state))?.[1], "Where");
  await P.stopPlanning(false);
});

test("0.70.0 pressing the creature in Attack's Target row targets it for the roll; again unpicks and untargets", async () => {
  const { ft, gob, ally } = fight();
  globalThis.game.user.updateTokenTargets([ally.id]); // an earlier target by hand
  P.startPlanning(ft, () => {});
  P.setGoal("attack");
  P.setGoalUse(sword(ft).id);
  P.setGoalTarget(gob.id);
  assert.equal(P.goalState().pick.target, gob.id, "picked for the goal");
  assert.deepEqual(targeted(), [gob.id], "targeted, and only it");
  P.setGoalTarget(gob.id);
  assert.equal(P.goalState().pick.target, null, "unpicked");
  assert.deepEqual(targeted(), [], "its target dropped");
  await P.stopPlanning(false);
});

test("0.70.0 Protect's ally pick sets no Foundry target", async () => {
  const { ft, ally } = fight();
  P.startPlanning(ft, () => {});
  P.setGoal("protect");
  P.setGoalTarget(ally.id);
  assert.deepEqual(targeted(), []);
  await P.stopPlanning(false);
});

test("0.70.0 the Target row has one button per creature, with no crosshair beside it", async () => {
  const { ft, gob } = fight();
  P.startPlanning(ft, () => {});
  P.setGoal("attack");
  P.setGoalUse(sword(ft).id);
  const aims = barItems(ft).items.filter(i => i.fp === "aim").map(i => i.html);
  assert.equal(aims.length, 1, aims.join("\n"));
  assert.ok(aims[0].includes(`data-token="${gob.id}"`) && aims[0].includes("Goblin Warrior"), aims[0]);
  assert.ok(!aims[0].includes("ctarget"), `no crosshair: ${aims[0]}`);
  assert.ok(aims[0].includes("targets it for the roll"), `the button says what it does: ${aims[0]}`);
  await P.stopPlanning(false);
});

test("0.70.0 the GM's NPC picking a character it can't see marks no target (a mark shows to every user)", async () => {
  const { ft, gob } = fight();
  gob.actor.statuses.add("unconscious"); // a status that leaves it unable to see (sight.mjs), the simplest the kit can model
  P.startPlanning(gob, () => {});
  P.setGoal("attack");
  P.setGoalTarget(ft.id);
  assert.equal(P.goalState().pick.target, ft.id, "still picked: its square is attacked");
  assert.ok(P.goalState().unseen?.npc, "the square attack (05f 30.12)");
  assert.deepEqual(targeted(), [], "no target mark");
  await P.stopPlanning(false);
  gob.actor.statuses.delete("unconscious");
});

test("0.70.0 Apply keeps an attack's picked creature targeted for the roll; the attack roll releases it", async () => {
  const { ft, gob } = fight();
  P.startPlanning(ft, () => {});
  P.setGoal("attack");
  P.setGoalUse(sword(ft).id);
  P.setGoalTarget(gob.id);
  await P.stopPlanning(true, { applied: true });
  assert.deepEqual(targeted(), [gob.id], "still targeted after Apply");
  const { releaseTargets } = await import("../scripts/fp-targets.mjs");
  releaseTargets(); // what the dnd5e.rollAttackV2 hook calls (creatures.mjs)
  assert.deepEqual(targeted(), [], "released by the roll");
});

test("0.70.0 Apply still releases a target the goal did not pick (Get away, or Attack with no creature picked)", async () => {
  const { ft, gob } = fight();
  const { targetOnly } = await import("../scripts/fp-targets.mjs");
  P.startPlanning(ft, () => {});
  P.setGoal("attack");
  if (P.goalState().pick.target) P.setGoalTarget(P.goalState().pick.target);
  targetOnly(gob); // as the crosshair in the Creatures window does
  await P.stopPlanning(true, { applied: true });
  assert.deepEqual(targeted(), [], "released at Apply, as before");
});

test("the bar: the GM's NPC sees \"can't see it\" on a character it can't see in the Target row", async () => {
  const { ft, gob } = fight();
  gob.actor.statuses.add("unconscious");
  P.startPlanning(gob, () => {});
  P.setGoal("attack");
  const aim = barItems(gob).items.find(i => i.fp === "aim" && i.html.includes(`data-token="${ft.id}"`));
  assert.ok(aim?.html.includes("see it: attack a square you choose"), aim?.html);
  await P.stopPlanning(false);
  gob.actor.statuses.delete("unconscious");
});

test("the player's bar while planning has New leg; on their turn with no plan there is no Go button, with a plan there is", async () => {
  const { ft } = fight();
  globalThis.game.user = globalThis.game.users.get("p1"); // the fighter's owner
  try {
    P.startPlanning(ft, () => {});
    assert.ok(barItems(ft).items.some(i => i.fp === "leg"), "New leg while planning");
    await P.stopPlanning(false);
    assert.ok(!barItems(ft).items.some(i => i.fp === "go"), "no plan: no Go");
    await ft.setFlag("flight-plan", "plan", { legs: [{ waypoints: [{ x: 3 * GRID, y: 2 * GRID, action: "walk" }] }] });
    assert.ok(barItems(ft).items.some(i => i.fp === "go"), "a plan on your turn: Go");
    await ft.unsetFlag("flight-plan", "plan");
  } finally { globalThis.game.user = globalThis.game.users.get("gm"); }
});

test("Escape while planning saves and closes, and the key goes no further (Foundry's own Escape does not also run)", async () => {
  const { ft } = fight();
  P.startPlanning(ft, () => {});
  const onKey = keys.find(k => k[0] === "keydown")?.[1];
  assert.ok(onKey, "the planner listens for keys");
  const ev = { key: "Escape", stopped: false, prevented: false, stopPropagation() { this.stopped = true; }, preventDefault() { this.prevented = true; } };
  onKey(ev);
  assert.ok(ev.stopped && ev.prevented, "stopped");
  await env.settle();
  assert.equal(P.isPlanning(), false, "closed");
});
