// Attack's target on the bar. 0.70.0: the goal card's "Next" line follows the bar's rows (With, then Target, then Where),
// and the creature in the Target row is one button (no separate crosshair). 0.71.0: a pick shows nothing to other users
// while planning (a Foundry target mark shows to every user): the creature is targeted when the attack is used or rolled.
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
const { setFocus } = await import("../scripts/fp-targets.mjs");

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
  for (const u of Array.from(globalThis.game.users)) u.updateTokenTargets?.([]);
  setFocus(null); // a creature picked from the list in an earlier test would be picked for the goal
  return { ft, gob, ally, combat };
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

test("0.71.0 pressing the creature in Attack's Target row picks it with no target mark (every user would see one)", async () => {
  const { ft, gob } = fight();
  P.startPlanning(ft, () => {});
  P.setGoal("attack");
  P.setGoalUse(sword(ft).id);
  P.setGoalTarget(gob.id);
  assert.equal(P.goalState().pick.target, gob.id, "picked for the goal");
  assert.deepEqual(targeted(), [], "no target mark while planning");
  P.setGoalTarget(gob.id);
  assert.equal(P.goalState().pick.target, null, "a second press unpicks");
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
  assert.ok(aims[0].includes("becomes your target when you use the attack"), `the button says what it does: ${aims[0]}`);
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

const C = await import("../scripts/creatures.mjs");
const attackOf = t => Array.from(t.actor.items).find(i => i.name === "Longsword").system.activities.find(a => a.type === "attack");

test("0.71.0 Apply sets no target mark; using the attack targets the picked creature, and only an attack does", async () => {
  const { ft, gob } = fight();
  P.startPlanning(ft, () => {});
  P.setGoal("attack");
  P.setGoalUse(sword(ft).id);
  P.setGoalTarget(gob.id);
  await P.stopPlanning(true, { applied: true });
  assert.deepEqual(targeted(), [], "no target mark after Apply");
  C.aimAtUse({ type: "heal", actor: ft.actor });
  assert.deepEqual(targeted(), [], "another kind of activity sets none");
  const attack = attackOf(ft);
  assert.equal(attack?.type, "attack", "the Longsword's own dnd5e attack activity");
  C.aimAtUse(attack);
  assert.deepEqual(targeted(), [gob.id], "the attack targets the picked creature");
});

test("0.71.0 the attack keeps a target picked by hand, and an aim lasts until the same turn comes round again", async () => {
  const { ft, gob, ally, combat } = fight();
  P.startPlanning(ft, () => {});
  P.setGoal("attack");
  P.setGoalUse(sword(ft).id);
  P.setGoalTarget(gob.id);
  await P.stopPlanning(true, { applied: true });
  globalThis.game.user.updateTokenTargets([ally.id]);
  C.aimAtUse(attackOf(ft));
  assert.deepEqual(targeted(), [ally.id], "a target picked by hand stays");
  globalThis.game.user.updateTokenTargets([]);
  const round = combat.round;
  combat.round = round + 1; // the fighter's next turn, with no new plan
  C.aimAtUse(attackOf(ft));
  assert.deepEqual(targeted(), [], "last round's plan aims at nothing");
  combat.round = round;
});

test("Apply still releases a target the goal did not pick (Get away, or Attack with no creature picked)", async () => {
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

test("0.71.0 the GM pressing a creature's words sets no target mark; a player's press still targets an enemy", async () => {
  const { wordsTarget } = await import("../scripts/creatures-core.mjs");
  assert.equal(wordsTarget({ gm: true, disposition: -1 }), false);
  assert.equal(wordsTarget({ gm: false, disposition: -1 }), true);
  assert.equal(wordsTarget({ gm: false, disposition: 0 }), true, "neutral");
  assert.equal(wordsTarget({ gm: false, disposition: 1 }), false, "an ally");
});

test("0.71.0 dnd5e's pre-use and pre-roll hooks target the picked creature, once registered", async () => {
  const { ft, gob } = fight();
  C.registerCreatureHooks();
  assert.equal(env.hookCount("dnd5e.preUseActivity"), 1);
  assert.equal(env.hookCount("dnd5e.preRollAttackV2"), 1);
  P.startPlanning(ft, () => {});
  P.setGoal("attack");
  P.setGoalUse(sword(ft).id);
  P.setGoalTarget(gob.id);
  await P.stopPlanning(true, { applied: true });
  globalThis.Hooks.call("dnd5e.preUseActivity", attackOf(ft), {}, {}, {});
  assert.deepEqual(targeted(), [gob.id], "pre-use");
  globalThis.game.user.updateTokenTargets([]);
  globalThis.Hooks.call("dnd5e.preRollAttackV2", { subject: attackOf(ft) }, {}, {});
  assert.deepEqual(targeted(), [gob.id], "pre-roll");
});

test("0.71.0 a new Apply with no creature picked drops the earlier aim", async () => {
  const { ft, gob } = fight();
  for (const pick of [gob.id, null]) {
    P.startPlanning(ft, () => {});
    P.setGoal("attack");
    P.setGoalUse(sword(ft).id);
    if (pick) P.setGoalTarget(pick);
    await P.stopPlanning(true, { applied: true });
  }
  C.aimAtUse(attackOf(ft));
  assert.deepEqual(targeted(), []);
});

test("a Multiple target spell's tick box adds a target up to the spell's count, and a second tick drops it", async () => {
  const { gob, ally } = fight();
  const warned = [];
  const warn = ui.notifications.warn;
  ui.notifications.warn = m => warned.push(m);
  try {
    C.tickTarget(gob.id, 1);
    assert.deepEqual(targeted(), [gob.id]);
    C.tickTarget(ally.id, 1);
    assert.deepEqual(targeted(), [gob.id], "the count is full");
    assert.equal(warned.length, 1, warned.join());
    C.tickTarget(gob.id, 1);
    assert.deepEqual(targeted(), [], "ticked again: dropped");
  } finally { ui.notifications.warn = warn; }
});

test("Get away, Retreat: Disengage and Dash are two toggles that make one choice", async () => {
  const { ft } = fight();
  P.startPlanning(ft, () => {});
  P.setGoal("retreat");
  P.setGoalChoice("dash");
  assert.equal(P.goalState().choice, "dash");
  P.setGoalChoice("disengageMove");
  assert.equal(P.goalState().choice, "disengageDash");
  P.setGoalChoice("dash");
  assert.equal(P.goalState().choice, "disengageMove");
  await P.stopPlanning(false);
});

test("0.71.0 the creature card's words: the GM's press sets no target mark", async () => {
  const { ft, gob } = fight();
  C.registerCreatureSettings();
  env.setSetting("creatureList", "card");
  const handlers = {};
  const box = { addEventListener(type, fn) { handlers[type] = fn; }, contains: () => true, set innerHTML(v) {} };
  const el = { querySelector: sel => (sel === '[data-fp="ccard"]' ? box : null) };
  await C.fillCard(el, ft).catch(() => {}); // wiring is what this test needs; the card's rows are other tests'
  handlers.click({ target: { closest: () => ({ dataset: { fp: "cwords", token: gob.id } }) } });
  await env.settle();
  assert.deepEqual(targeted(), [], "no target mark");
  await P.stopPlanning(false);
  // A player's press still targets a creature they see: the live step "Can't see it now" checks it (the kit has no vision).
});

test("0.71.0 the turn row records the hit on the creature Flight Plan targeted for the attack, though Flight Plan releases it on the same roll", async () => {
  const { ft, gob } = fight();
  const TR = await import("../scripts/turn.mjs");
  const { releaseTargets } = await import("../scripts/fp-targets.mjs");
  P.startPlanning(ft, () => {});
  P.setGoal("attack");
  P.setGoalUse(sword(ft).id);
  P.setGoalTarget(gob.id);
  await P.stopPlanning(true, { applied: true });
  await env.settle();
  const attack = () => TR.turnView(ft).steps.find(s => s.kind === "attack");
  assert.ok(attack(), `the turn row has the attack: ${JSON.stringify(TR.turnView(ft).steps)}`);
  C.aimAtUse(attackOf(ft)); // dnd5e's pre-roll: Flight Plan targets the goblin
  const done = TR.onTurnRoll([{ total: 18, options: { target: 15 } }], { subject: attackOf(ft) });
  releaseTargets(); // what creatures.mjs does on the same dnd5e.rollAttackV2 hook (live run of 0.70.0: the row never saw the hit)
  await done;
  await env.settle();
  assert.equal(attack()?.result, "hit", JSON.stringify(TR.turnView(ft).steps));
});

test("a turn row step still to do opens its goal again with its choice, weapon and creature picked", async () => {
  const { ft, gob, combat } = fight();
  const TR = await import("../scripts/turn.mjs");
  const step = { id: "s9", kind: "attack", goal: "baAttack", choice: "Second Light weapon", useId: Array.from(ft.actor.items).find(i => i.name === "Longsword").id, target: gob.id, done: false, cost: "bonus" };
  await ft.setFlag("flight-plan", "turn", { combat: combat.id, round: combat.round, turn: combat.turn, steps: [step] });
  // The bar is on and about the fighter (main.mjs registers "enabled"), so its redraw keeps the planner open.
  if (!env.settingDefs.has("flight-plan.enabled") && !env.settingDefs.has("enabled")) globalThis.game.settings.register("flight-plan", "enabled", { scope: "client", config: false, type: Boolean, default: true });
  env.setSetting("enabled", true);
  ft.object.control({ releaseOthers: true });
  assert.equal(await TR.openStep(ft, "s9"), true);
  const last = P.goalState();
  assert.equal(last?.id, "baAttack");
  assert.equal(last?.choice, "Second Light weapon");
  assert.equal(last?.pick.target, gob.id);
  assert.deepEqual(targeted(), [], "no target mark from reopening the plan");
  if (P.isPlanning()) await P.stopPlanning(false);
});

test("0.72.0 the attack's card names the picked creature: dnd5e copied the targets into the message config before the hook", async () => {
  const { ft, gob } = fight();
  P.startPlanning(ft, () => {});
  P.setGoal("attack");
  P.setGoalUse(sword(ft).id);
  P.setGoalTarget(gob.id);
  await P.stopPlanning(true, { applied: true });
  // dnd5e's message config as its pre-use and pre-roll hooks get it, targets copied from the map (none here).
  const config = (targets = []) => ({ data: { system: { targets } } });
  const message = config();
  globalThis.Hooks.call("dnd5e.preUseActivity", attackOf(ft), {}, {}, message);
  assert.deepEqual(message.data.system.targets.map(d => [d.token, d.actor, d.name]), [[gob.uuid, gob.actor.uuid, gob.name]]);
  const roll = config();
  globalThis.game.user.updateTokenTargets([]);
  C.aimAtUse(attackOf(ft), roll);
  assert.equal(roll.data.system.targets[0]?.token, gob.uuid, "the attack roll's message too");
  const mine = config([{ token: "picked by hand" }]);
  globalThis.game.user.updateTokenTargets([]);
  C.aimAtUse(attackOf(ft), mine);
  assert.equal(mine.data.system.targets[0].token, "picked by hand", "a target already on the card stays");
});
