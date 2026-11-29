import { MODULE_ID, flush } from "./movement-log.mjs";
import { executePlan, resolvePause, rollback, running } from "./execute.mjs";
import { getPlan, savePlan } from "./plan.mjs";
import { remainingFor, speedFor } from "./tokens.mjs";
import { setDisengaged } from "./disengage.mjs";
import { reactionUsed } from "./reaction.mjs";
import { answerAllow, getOverride, onAllowRequest, setMovementLeft, setOverride } from "./override.mjs";
import { accept, checkHandlers, hasInspiration, openOptions, postCheckCard, resolveNow, rollCheck, useInspiration, useOption } from "./checks.mjs";
import { addSpeedEffect, cantOpportunityAttack, cantReact, clearEffects, setAura } from "./blocks.mjs";
import { renderPanel, hideBar } from "./panel.mjs";

/*
 * Live self-test, run by usedtp Logger in the GM's browser once per module version.
 * In a hidden combat: a test fighter (Speed 30) moves inside its speed, runs out of movement, is rolled back,
 * is paused before a test goblin's Opportunity Attack, then continues, and after Disengage is not paused. The movement log is written.
 * A used Reaction stops the pause until the goblin's turn; the GM overrides and a check card with Heroic Inspiration work.
 * Roll options, blocked Reactions and Opportunity Attacks, Speed effects and Spirit Guardians work.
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
    // No bar to test while Flight Plan is switched off. A pre-release dry run has the installed bar on screen too.
    if (!game.settings.get(MODULE_ID, "enabled") || globalThis.flightPlanDryRun) return;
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

  // Start a token's turn.
  const turnOf = async token => {
    for (let i = 0; i < 4 && combat.combatant?.tokenId !== token.id; i++) { await combat.nextTurn(); view(); }
    await t.waitFor(() => game.combat?.combatant?.tokenId === token.id, { message: `${token.name}'s turn` });
  };
  const place = async (doc, x, y) => {
    await doc.update({ x: x * SQ, y: y * SQ }, { animate: false });
    await t.waitFor(() => doc._source.x === x * SQ && doc._source.y === y * SQ, { message: `${doc.name} placed` });
  };
  // Each step below starts on the fighter's turn in a new round, with the fighter at column 1 and the goblin diagonal to it.
  const fresh = async () => {
    // Place them on the goblin's turn: a move on the fighter's own turn would use its movement.
    await turnOf(gt);
    await place(ft, 1, 5);
    await place(gt, 2, 6);
    await savePlan(ft, []);
    await turnOf(ft);
    await t.waitFor(() => remainingFor(ft, ["walk"]) === 30, { timeout: 10000, message: "30 ft at the start of the turn" });
  };
  const oaCards = () => game.messages.contents.filter(m => m.getFlag(MODULE_ID, "kind") === "oa").length;
  const arrives = (x, y) => t.waitFor(() => ft._source.x === x * SQ && ft._source.y === y * SQ, { timeout: 15000, message: `fighter at column ${x}` });
  // A run that waits for an Opportunity Attack card would hang the suite: stop it and fail instead.
  const noPause = async (waypoints, x, y) => {
    const before = oaCards();
    const done = run(waypoints);
    await arrives(x, y).catch(err => {
      for (const planId of running.keys()) resolvePause(planId, "stop");
      throw err;
    });
    await done;
    t.equal(oaCards(), before, "no Opportunity Attack card");
  };

  await t.step("a used Reaction stops the Opportunity Attack pause until the creature's next turn", async () => {
    if (!game.settings.get(MODULE_ID, "trackReactions")) return;
    await fresh();
    const [item] = await goblin.createEmbeddedDocuments("Item", [{
      name: "Test Parry", type: "feat",
      system: { activities: { fptestreaction01: { _id: "fptestreaction01", type: "utility", activation: { type: "reaction" } } } }
    }]);
    await item.system.activities.get("fptestreaction01").use({ subsequentActions: false, consume: false }, { configure: false });
    await t.waitFor(() => reactionUsed(gt), { timeout: 10000, message: "goblin's Reaction marked used" });
    await noPause([{ x: 4 * SQ, y: 5 * SQ }], 4, 5);
    await turnOf(gt);
    await t.waitFor(() => !reactionUsed(gt), { message: "Reaction back on the goblin's turn" });
  });

  await t.step("GM Free move: 60 ft at Speed 30, no movement used and no pause", async () => {
    await fresh();
    await setOverride(ft, { free: true });
    await noPause([{ x: 13 * SQ, y: 5 * SQ }], 13, 5);
    await t.waitFor(() => remainingFor(ft, ["walk"]) === 30, { message: "still 30 ft left" });
    t.equal(getOverride(ft), null, "the override is spent after one move");
  });

  await t.step("Set movement left, Ask GM to allow, then Allow runs a red path", async () => {
    await fresh();
    await place(gt, 10, 8);
    await setMovementLeft(ft, 5);
    t.equal(remainingFor(ft, ["walk"]), 5, "movement left set to 5 ft");
    const card1 = await onAllowRequest({ tokenUuid: ft.uuid, from: game.user.id });
    t.ok(card1.content.includes("fp-allow-yes"), "request card has Allow");
    await answerAllow(card1, true);
    t.ok(getOverride(ft)?.allow, "Allow this plan is set");
    t.ok(card1.content.includes("GM: allowed"), "card says GM: allowed");
    await noPause([{ x: 4 * SQ, y: 5 * SQ }], 4, 5);
    t.equal(remainingFor(ft, ["walk"]), 0, "movement still counts");
  });

  await t.step("a check card rolls, and Heroic Inspiration rerolls it and is spent", async () => {
    t.fixDice(0.53);
    await fighter.update({ "system.attributes.inspiration": true });
    const msg = await postCheckCard(ft, { roll: { type: "ability", key: "str" }, dc: 10, title: "Test check" });
    await rollCheck(msg, { dialog: { configure: false } });
    await t.waitFor(() => msg.getFlag(MODULE_ID, "check").result?.by === "roll", { timeout: 10000, message: "roll recorded" });
    t.ok(msg.content.includes(`inspiration|${ft.uuid}`), "reroll offered");
    t.ok(hasInspiration(fighter), "fighter has Heroic Inspiration");
    await useInspiration(msg);
    await t.waitFor(() => msg.getFlag(MODULE_ID, "check").result?.by === "inspiration", { timeout: 10000, message: "reroll recorded" });
    t.ok(!hasInspiration(fighter), "Heroic Inspiration spent");
    await accept(msg);
    t.ok(msg.getFlag(MODULE_ID, "check").resolved, "Accept closes the card when no one else has an option");
  });

  const feat = (actor, name, uses) => actor.createEmbeddedDocuments("Item", [{ name, type: "feat", system: uses ? { uses: { max: String(uses), spent: 0 } } : {} }])
    .then(([item]) => item);
  const state = msg => msg.getFlag(MODULE_ID, "check");
  const offered = (msg, id) => openOptions(state(msg), ft).some(o => o.trait.id === id);
  const checkFor = async (type, dc) => {
    const msg = await postCheckCard(ft, { roll: { type, key: "str" }, dc, title: "Test check", purpose: "selftest" });
    await rollCheck(msg, { dialog: { configure: false } });
    await t.waitFor(() => state(msg).result, { timeout: 10000, message: "roll recorded" });
    return msg;
  };

  await t.step("Indomitable is offered only on a failed save, rerolls once and spends a use", async () => {
    t.fixDice(0.53);
    const item = await feat(fighter, "Indomitable", 1);
    try {
      t.ok(!offered(await checkFor("save", 1), "indomitable"), "not offered on a success");
      const msg = await checkFor("save", 99);
      t.ok(offered(msg, "indomitable"), "offered on a failed save");
      const before = state(msg).result.total;
      await useOption(msg, "indomitable");
      await t.waitFor(() => state(msg).result.by === "indomitable", { timeout: 10000, message: "reroll recorded" });
      t.equal(state(msg).result.total, before, "same die, and no Fighter levels to add");
      await t.waitFor(() => item.system.uses.spent === 1, { message: "one use spent" });
      t.ok(!offered(msg, "indomitable"), "only once per roll");
    } finally { await item.delete(); }
  });

  await t.step("a card another creature can still change waits for the GM", async () => {
    await fresh();
    t.fixDice(0.53);
    const items = [await feat(goblin, "Cutting Words"), await feat(goblin, "Bardic Inspiration", 2)];
    let heard = 0;
    checkHandlers.selftest = () => heard++;
    try {
      const msg = await checkFor("ability", 1);
      t.ok(offered(msg, "cutting-words"), "goblin may use Cutting Words");
      await accept(msg);
      t.ok(!state(msg).resolved && heard === 0, "still open after Accept");
      await resolveNow(msg);
      t.ok(state(msg).resolved && heard === 1, "GM Resolve closes it");
    } finally {
      delete checkHandlers.selftest;
      for (const i of items) await i.delete();
    }
  });

  await t.step("a Shocking Grasp hit stops the Opportunity Attack until the goblin's next turn", async () => {
    await fresh();
    t.fixDice(0.53);
    await goblin.update({ "system.attributes.ac": { calc: "flat", flat: 1 } });
    const [spell] = await t.items(fighter, "dnd5e.spells24", ["Shocking Grasp"]);
    const activity = spell.system.activities.find(a => a.type === "attack");
    t.target(gt);
    await activity.rollAttack({}, { configure: false });
    await t.waitFor(() => cantOpportunityAttack(gt), { timeout: 10000, message: "goblin blocked by the hit" });
    await noPause([{ x: 4 * SQ, y: 5 * SQ }], 4, 5);
    await turnOf(gt);
    await t.waitFor(() => !cantOpportunityAttack(gt), { timeout: 10000, message: "block gone on the goblin's turn" });
  });

  await t.step("an Arms of Hadar effect stops Reactions", async () => {
    const [effect] = await goblin.createEmbeddedDocuments("ActiveEffect", [{ name: "Arms of Hadar" }]);
    try { t.equal(cantReact(gt), "Arms of Hadar", "goblin can't take Reactions"); } finally { await effect.delete(); }
  });

  await t.step("a -15 ft Speed effect lasts until the start of the fighter's next turn", async () => {
    await fresh();
    await turnOf(gt);
    await turnOf(ft);
    await addSpeedEffect(gt, { kind: "minus", feet: 15, until: "sourceStart", source: ft });
    await t.waitFor(() => speedFor(goblin, ["walk"]) === 15, { message: "goblin Speed 15" });
    await turnOf(gt);
    await turnOf(ft);
    await t.waitFor(() => speedFor(goblin, ["walk"]) === 30, { timeout: 10000, message: "goblin Speed back to 30" });
  });

  await t.step("Freedom of Movement: magical slowing does not count", async () => {
    const made = await fighter.createEmbeddedDocuments("ActiveEffect", [
      { name: "Unrestricted Movement" },
      { name: "Test slow", system: { magical: true, changes: [{ key: "system.attributes.movement.bonus", type: "add", value: -10 }] } }
    ]);
    try { t.equal(speedFor(fighter, ["walk"]), 30, "Speed stays 30"); }
    finally { await fighter.deleteEmbeddedDocuments("ActiveEffect", made.map(e => e.id)); }
  });

  await t.step("Spirit Guardians: a path into the area stops at 15 ft of a Speed of 30", async () => {
    // The goblin stands 25 ft east, so the second square of the path is inside its 15 ft area.
    await fresh();
    await place(gt, 6, 5);
    try {
      await setAura(gt, "spirit-guardians", []);
      await run([{ x: 8 * SQ, y: 5 * SQ }]);
      await arrives(4, 5);
      await t.waitFor(() => remainingFor(ft, ["walk"]) === 0, { timeout: 10000, message: "no movement left" });
    } finally {
      await clearEffects(gt);
      await savePlan(ft, []);
    }
  });

  if (game.modules.get("table-rules")?.active) {
    await t.step("Flight Plan is listed in Table Rules", async () => {
      const mine = game.modules.get("table-rules").api.rules().find(m => m.moduleId === MODULE_ID);
      t.ok(mine, "registered with Table Rules");
    });
  }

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
