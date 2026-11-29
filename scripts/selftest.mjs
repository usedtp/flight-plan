import { MODULE_ID, flush } from "./movement-log.mjs";
import { executePlan, resolvePause, rollback, running } from "./execute.mjs";
import { getPlan, savePlan } from "./plan.mjs";
import { remainingFor } from "./tokens.mjs";
import { setDisengaged } from "./disengage.mjs";
import { renderPanel, hideBar } from "./panel.mjs";

/*
 * Live self-test, run by usedtp Logger in the GM's browser once per module version.
 * In a hidden combat: a test fighter (Speed 30) moves inside its speed, runs out of movement, is rolled back,
 * is paused before a test goblin's Opportunity Attack, then continues, and after Disengage is not paused. The movement log is written.
 */

const SQ = 100; // grid size; one square is 5 ft

export async function suite(t) {
  await t.scene({ width: 1400, height: 1000, grid: { size: SQ } });
  const fighter = await t.actor({
    name: "Test Fighter", type: "character",
    system: { attributes: { movement: { walk: 30 }, hp: { value: 12, max: 12 } } },
    prototypeToken: { actorLink: true, disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY }
  });
  const goblin = await t.actor({
    name: "Test Goblin", type: "npc",
    system: { attributes: { movement: { walk: 30 }, hp: { value: 7, max: 7 } } },
    prototypeToken: { actorLink: true, disposition: CONST.TOKEN_DISPOSITIONS.HOSTILE }
  });
  const ft = await t.token(fighter, { x: 2 * SQ, y: 2 * SQ });
  const gt = await t.token(goblin, { x: 10 * SQ, y: 8 * SQ });
  // Opportunity Attacks are checked only for player-owned movers. Pretend, for this token only, without giving a player access.
  Object.defineProperty(ft, "hasPlayerOwner", { get: () => true, configurable: true });
  const combat = await t.combat([ft, gt]);
  // Core records movement only for the combat the tracker is showing. Another started combat in the world can take
  // the tracker over after a move, so keep it on the sandbox combat before every move.
  const view = () => { if (game.combat?.id !== combat.id) ui.combat?.initialize?.({ combat, render: false }); };
  view();
  await t.waitFor(() => game.combat?.combatant?.tokenId === ft.id, { message: "fighter's turn" });

  const run = (waypoints, extra = {}) => {
    view();
    return executePlan({ type: "submit", tokenUuid: ft.uuid, waypoints, planId: foundry.utils.randomID(), from: game.user.id, ...extra });
  };
  const at = (x, y) => ft.x === x && ft.y === y;
  const card = kind => game.messages.contents.findLast(m => m.getFlag(MODULE_ID, "kind") === kind && m.getFlag(MODULE_ID, "tokenUuid") === ft.uuid);

  await t.step("a path inside the fighter's speed is walked to the end", async () => {
    t.equal(remainingFor(ft, ["walk"]), 30, "30 ft at the start of the turn");
    await run([{ x: 4 * SQ, y: 2 * SQ }]);
    await t.waitFor(() => at(4 * SQ, 2 * SQ), { timeout: 10000, message: "token 2 squares east" });
    t.equal(remainingFor(ft, ["walk"]), 20, "20 ft left");
  });

  await t.step("a path longer than movement left stops where movement runs out", async () => {
    await run([{ x: 12 * SQ, y: 2 * SQ }]);
    await t.waitFor(() => at(8 * SQ, 2 * SQ), { timeout: 15000, message: "token stops 4 more squares east (20 ft)" });
    await t.waitFor(() => remainingFor(ft, ["walk"]) === 0, { timeout: 10000, message: "no movement left" });
    const plan = getPlan(ft);
    t.ok(plan, "the rest is saved as a plan");
    const last = plan.legs[0].waypoints.at(-1);
    t.equal(last.x, 12 * SQ, "saved plan ends at the planned point");
    const msg = await t.waitFor(() => card("overspeed"), { message: "Movement ran out card" });
    t.ok(msg.content.includes('data-action="fp-rollback"'), "card has Roll back");
  });

  await t.step("Roll back undoes the move and restores the plan", async () => {
    const f = card("overspeed").flags[MODULE_ID];
    view();
    await rollback(f.tokenUuid, f.movementIds, f.original, f.laterLegs);
    await t.waitFor(() => at(4 * SQ, 2 * SQ), { timeout: 15000, message: "token back 2 squares east" });
    await t.waitFor(() => remainingFor(ft, ["walk"]) === 20, { timeout: 10000, message: "movement given back (20 ft)" });
    t.equal(getPlan(ft)?.legs[0].waypoints.at(-1).x, 12 * SQ, "original plan restored");
    await savePlan(ft, []);
  });

  await t.step("leaving a hostile's reach pauses for the Opportunity Attack, then continues", async () => {
    await gt.update({ x: 5 * SQ, y: 3 * SQ }); // diagonal to the fighter: inside 5 ft reach
    await t.waitFor(() => gt.x === 5 * SQ && gt.y === 3 * SQ, { message: "goblin next to the fighter" });
    const done = run([{ x: 2 * SQ, y: 2 * SQ }]);
    const msg = await t.waitFor(() => card("oa"), { timeout: 10000, message: "Opportunity Attack card" })
      .catch(err => { throw new Error(`${err.message}; token at ${ft.x},${ft.y}, ${remainingFor(ft, ["walk"])} ft left`); });
    t.ok(msg.content.includes("fp-continue") && msg.content.includes("fp-stop"), "card has Continue and Stop");
    t.ok(at(4 * SQ, 2 * SQ), "token waits inside the goblin's reach");
    const planId = msg.getFlag(MODULE_ID, "planId");
    t.ok(running.has(planId), "plan is waiting for the GM");
    t.ok(resolvePause(planId, "continue"), "Continue accepted");
    await done;
    await t.waitFor(() => at(2 * SQ, 2 * SQ), { timeout: 10000, message: "token finishes the path" });
  });

  await t.step("after Disengage, leaving reach does not pause", async () => {
    await gt.update({ x: 3 * SQ, y: 3 * SQ });
    await t.waitFor(() => gt.x === 3 * SQ, { message: "goblin next to the fighter again" });
    await setDisengaged(ft, true, "self-test");
    const before = game.messages.contents.filter(m => m.getFlag(MODULE_ID, "kind") === "oa").length;
    await run([{ x: 1 * SQ, y: 2 * SQ }]);
    await t.waitFor(() => at(1 * SQ, 2 * SQ), { timeout: 10000, message: "token walks out of reach" });
    const after = game.messages.contents.filter(m => m.getFlag(MODULE_ID, "kind") === "oa").length;
    t.equal(after, before, "no new Opportunity Attack card");
  });

  await t.step("the bar can be hidden and comes back on the next NPC turn", async () => {
    if (!game.settings.get(MODULE_ID, "enabled")) return; // no bar to test while Flight Plan is switched off
    const before = game.settings.get(MODULE_ID, "barHidden") ?? null;
    const bar = () => document.getElementById("flight-plan-panel");
    try {
      view();
      await game.settings.set(MODULE_ID, "barHidden", null);
      await renderPanel();
      await t.waitFor(() => bar()?.querySelector("[data-fp=dismiss]"), { message: "bar with a hide button" });
      await hideBar();
      await t.waitFor(() => !bar(), { message: "bar hidden" });
      await combat.nextTurn();
      view();
      await t.waitFor(() => bar(), { timeout: 10000, message: "bar back on the goblin's turn" });
    } finally {
      await game.settings.set(MODULE_ID, "barHidden", before);
      await renderPanel();
    }
  });

  if (game.user.isActiveGM) {
    await t.step("the movement log is written to a .json file in today's folder", async () => {
      await flush();
      const day = new Date().toISOString().slice(0, 10);
      const FP = foundry.applications.apps.FilePicker.implementation;
      const res = await FP.browse("data", `modules/${MODULE_ID}/storage/logs/${day}`);
      t.ok(res.files.some(f => f.endsWith(".json")), "a .json batch file exists");
    });
  }
}
