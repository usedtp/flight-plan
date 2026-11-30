import { MODULE_ID, flush } from "./movement-log.mjs";
import { companionsOn } from "./companion-core.mjs";
import { setCompanion } from "./companions.mjs";
import { executePlan, resolvePause, rollback, running } from "./execute.mjs";
import { getPlan, savePlan } from "./plan.mjs";
import { isTurnOf, remainingFor, speedFor } from "./tokens.mjs";
import { setDisengaged } from "./disengage.mjs";
import { markReaction, reactionUsed } from "./reaction.mjs";
import { answerAllow, getOverride, onAllowRequest, setMovementLeft, setOverride } from "./override.mjs";
import { accept, checkHandlers, decide, hasInspiration, openOptions, postCheckCard, resolveNow, rollCheck, useInspiration, useOption } from "./checks.mjs";
import { addSpeedEffect, cantOpportunityAttack, cantReact, clearEffects, setAura } from "./blocks.mjs";
import { renderPanel, hideBar } from "./panel.mjs";
import { ledger } from "./tokens.mjs";
import { pricePlan } from "./pricing.mjs";
import { compelledOf } from "./constraints.mjs";
import { answerWhispers, onCommandMessage, onCompelSpell, setCompelled } from "./compel.mjs";
import { answerSpot, onStandUp } from "./features.mjs";
import { forcedMove, swapPlaces } from "./forced.mjs";
import { holdsOn, keepHold, onDragMessage, onEscapeMessage } from "./grapple.mjs";
import { allowHide, endHiding, hiddenState, isHidden, onHideMessage, setHidden, spotStays } from "./hide.mjs";
import { canSee } from "./sight.mjs";
import { guardButton, isHalted, liftHalt, polearmHolders } from "./strikes.mjs";
import { polearmReach } from "./strike-core.mjs";
import { cantJump, jumpingOn } from "./jump.mjs";
import { uiSteps } from "./selftest-ui.mjs";
import { scenarios } from "./scenarios.mjs";
import { stopPlanning } from "./planner.mjs";
import { moreUiSteps } from "./selftest-ui2.mjs";
import { teleportOn } from "./teleport.mjs";
import { offerExtra, onReadiedMessage, onReadyMessage, readyOf } from "./extra.mjs";
import { featureMovesOn, onFeatherMessage } from "./spells.mjs";
import { dropNow, descend } from "./falls.mjs";
import { answeredChains, onWallAsk, setAnswer, wallCrossingOn } from "./walls.mjs";
import { sideOf } from "./walls-core.mjs";
import { extraMoveOf } from "./tokens.mjs";
import { askToStayOn, controlOf, doDismount, doMount, influenceCheck, influenceWait, mountBlock, mountOf, mountsOn, onInfluenceMessage, setAccepts, unlink } from "./mounts.mjs";

/*
 * Live self-test, run by usedtp Logger in the GM's browser once per module version.
 * In a hidden combat: a test fighter (Speed 30) moves inside its speed, runs out of movement, is rolled back,
 * is paused before a test goblin's Opportunity Attack, then continues, and after Disengage is not paused. The movement log is written.
 * A used Reaction stops the pause until the goblin's turn; the GM overrides and a check card with Heroic Inspiration work.
 * Roll options, blocked Reactions and Opportunity Attacks, Speed effects and Spirit Guardians work.
 * Movement types, speed switching, Prone, falls, creature spaces, Frightened and compelled movement work.
 * Forced movement, swapping, grapple escape and automatic end, dragging and restraints work.
 * Hide, hidden movement, finding, what ends hiding, sight for Opportunity Attacks, Flyby and Agile work.
 * Sentinel (Guardian, Halt) and Polearm Master (Reactive Strike) work.
 * Long and High Jump limits, a High Jump with no ledge, Prone, Athlete, the Jump spell and a landing in Difficult Terrain work.
 * Planned teleports (range, sight, no movement used, no pause) and a Dimension Door passenger work.
 * Haste doubles Speed, Withdraw, a readied move and Feather Fall work.
 * A familiar can't attack; a beast companion moves on its owner's turn and its own entry is passed over.
 * Mount here and Dismount here cost half Speed, the rider follows (also in the air), a controlled mount's turn is
 * passed over, mounting is refused Prone or short of movement, falling off, and Influence.
 * Bar buttons, card buttons and windows, dnd5e roll bonuses and Speed effects, and sight in a dark scene work.
 * Planner clicks and keys, and the 0.14.0 to 0.19.0 buttons, cards and windows work.
 * Crossing walls: swim, Normal ground, climb, Real wall, unanswered, drop, Free move, teleport and the setting off.
 */

const SQ = 100; // grid size; one square is 5 ft

export async function suite(t) {
  // Lit everywhere, so sight depends only on walls and conditions.
  await t.scene({ width: 1400, height: 1000, grid: { size: SQ }, environment: { globalLight: { enabled: true } } });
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
      await run([{ x: 5 * SQ, y: 5 * SQ }]);
      await arrives(4, 5);
      await t.waitFor(() => remainingFor(ft, ["walk"]) === 0, { timeout: 10000, message: "no movement left" });
    } finally {
      await clearEffects(gt);
      await savePlan(ft, []);
    }
  });

  // Movement core (0.10.0).
  const east = (col, row = 5, extra = {}) => ({ x: col * SQ, y: row * SQ, action: "walk", explicit: true, ...extra });
  // The fighter's turn again, with the goblin far off and no leftovers.
  const clear = async () => {
    await fresh();
    await place(gt, 12, 8);
  };
  const effectOn = (actor, data) => actor.createEmbeddedDocuments("ActiveEffect", [data]).then(([e]) => e);
  const speeds = (actor, change) => actor.update(Object.fromEntries(Object.entries(change).map(([k, v]) => [`system.attributes.movement.${k}`, v])));
  const upright = async () => { if (fighter.statuses.has("prone")) await fighter.toggleStatusEffect("prone", { active: false }); };

  await t.step("the bar draws for a token with a saved plan", async () => {
    // A dry run must leave only the installed bar on screen: the button steps click it.
    if (!game.settings.get(MODULE_ID, "enabled") || globalThis.flightPlanDryRun) return;
    await clear();
    const before = game.settings.get(MODULE_ID, "barHidden") ?? null;
    try {
      await game.settings.set(MODULE_ID, "barHidden", null);
      await savePlan(ft, [{ waypoints: [east(2)] }]);
      view();
      await renderPanel();
      await t.waitFor(() => document.querySelector("#flight-plan-panel [data-fp=go]"), { message: "Next button on the bar" });
    } finally {
      await savePlan(ft, []);
      await game.settings.set(MODULE_ID, "barHidden", before);
      await renderPanel();
    }
  });

  await t.step("climbing 10 ft without a Climb Speed costs 20, and height counts as distance", async () => {
    await clear();
    t.equal(pricePlan(ft, [east(3, 5, { action: "climb" })]).cost, 20, "climb");
    await speeds(fighter, { fly: 30 });
    try { t.equal(pricePlan(ft, [east(1, 5, { action: "fly", elevation: 20 })]).cost, 20, "straight up 20 ft"); }
    finally { await speeds(fighter, { fly: 0 }); }
  });

  await t.step("speed switching: after walking 10 ft, a Fly Speed of 30 has 20 ft left", async () => {
    await clear();
    await speeds(fighter, { fly: 30 });
    try {
      await noPause([east(3)], 3, 5);
      const p = pricePlan(ft, [east(9, 5, { action: "fly" })]);
      t.equal(p.costs[p.end], 20, "flies 20 ft");
    } finally { await speeds(fighter, { fly: 0 }); }
  });

  await t.step("5 ft of Difficult Terrain costs 10", async () => {
    await clear();
    const [region] = await ft.parent.createEmbeddedDocuments("Region", [{
      name: "FP test mud", shapes: [{ type: "rectangle", x: 2 * SQ, y: 5 * SQ, width: SQ, height: SQ }],
      behaviors: [{ type: "dnd5e.difficultTerrain", system: {} }]
    }]);
    try { await t.waitFor(() => pricePlan(ft, [east(2)]).cost === 10, { message: `cost 10, got ${pricePlan(ft, [east(2)]).cost}` }); }
    finally { await region.delete(); }
  });

  await t.step("Stand up costs 15 of 30; Drop prone and a 10 ft crawl costs 20 and ends Prone", async () => {
    await clear();
    try {
      await fighter.toggleStatusEffect("prone", { active: true });
      await onStandUp({ tokenUuid: ft.uuid, from: game.user.id });
      await t.waitFor(() => !fighter.statuses.has("prone") && remainingFor(ft, ["walk"]) === 15, { message: "stood up, 15 ft left" });
      await clear();
      const points = [east(3, 5, { fpBefore: "drop" })];
      t.equal(pricePlan(ft, points).cost, 20, "crawl cost");
      await run(points);
      await arrives(3, 5);
      await t.waitFor(() => fighter.statuses.has("prone"), { message: "Prone" });
    } finally { await upright(); }
  });

  await t.step("a move 20 ft up with no Fly Speed warns, sets Falling and posts the fall card", async () => {
    await clear();
    if (game.settings.get("dnd5e", "disableFalling")) return;
    const points = [east(2, 5, { elevation: 20 })];
    t.equal(pricePlan(ft, points).falls, 20, "Falls 20 ft");
    try {
      await run(points);
      await t.waitFor(() => fighter.statuses.has("falling"), { timeout: 10000, message: "Falling" });
      await t.waitFor(() => card("fall"), { timeout: 10000, message: "fall card" });
    } finally {
      // dnd5e removes Falling itself once the token is down; removing it at the same time fails.
      await ft.update({ elevation: 0 }, { animate: false });
      await fighter._falling;
      await t.waitFor(() => !fighter.statuses.has("falling"), { timeout: 5000, message: "Falling removed on landing" });
    }
  });

  await t.step("a move can't end in another creature's space", async () => {
    await clear();
    await place(gt, 3, 5);
    await run([east(3)]);
    t.ok(ft._source.x === SQ, "refused");
    await savePlan(ft, []);
  });

  await t.step("Frightened: a step closer is not allowed; immunity lifts it", async () => {
    await clear();
    await place(gt, 6, 7);
    const effect = await effectOn(fighter, { name: "FP test fear", statuses: ["frightened"], origin: goblin.uuid });
    try {
      t.equal(pricePlan(ft, [east(5)]).end, 0, "closer is red");
      t.equal(pricePlan(ft, [east(0)]).end, 1, "away is fine");
      await fighter.update({ "system.traits.ci.value": ["frightened"] });
      t.equal(pricePlan(ft, [east(5)]).end, 4, "immune");
    } finally {
      await fighter.update({ "system.traits.ci.value": [] });
      await effect.delete();
    }
  });

  await t.step("Command: Approach stops within 5 ft and ends the turn; gone the turn after", async () => {
    await clear();
    await place(gt, 6, 5);
    await turnOf(gt);
    await onCompelSpell({ what: "command", targets: [ft.uuid], source: goblin.uuid, spell: "Command", dc: 10 });
    const msg = await t.waitFor(() => card("command"), { message: "Command card" });
    await onCommandMessage({ messageId: msg.id, word: "approach" });
    await turnOf(ft);
    await run([east(9)]);
    await arrives(5, 5);
    await t.waitFor(() => remainingFor(ft, ["walk"]) === 0, { message: "turn ended" });
    await turnOf(gt);
    await t.waitFor(() => !compelledOf(ft), { timeout: 10000, message: "constraint gone" });
    await savePlan(ft, []);
  });

  await t.step("Halt forbids moving; a Suggestion is only a warning", async () => {
    await clear();
    await setCompelled(ft, { kind: "stay" });
    t.equal(pricePlan(ft, [east(3)]).end, 0, "Halt");
    await setCompelled(ft, { kind: "toward", amber: true, point: { x: 12 * SQ, y: 5 * SQ } });
    const p = pricePlan(ft, [east(0)]);
    t.ok(p.end === 1 && p.amber.length, "amber and allowed");
    await setCompelled(ft, null);
  });

  await t.step("Fear adds the Dash, suggests a path away and forbids a step closer", async () => {
    await clear();
    await place(ft, 5, 5);
    await place(gt, 8, 5);
    await turnOf(gt);
    const effect = await effectOn(fighter, { name: "Fear", statuses: ["frightened"], origin: goblin.uuid });
    try {
      await turnOf(ft);
      await t.waitFor(() => ledger(ft).bonus === 30, { timeout: 10000, message: "Dash added" });
      await t.waitFor(() => getPlan(ft)?.legs[0].waypoints[0].x < 5 * SQ, { timeout: 10000, message: "path suggested away" });
      t.equal(pricePlan(ft, [east(6)]).end, 0, "closer is red");
    } finally {
      await effect.delete();
      await savePlan(ft, []);
    }
  });

  await t.step("Dissonant Whispers moves the goblin on the fighter's turn and uses its Reaction", async () => {
    await clear();
    await place(gt, 4, 5);
    await onCompelSpell({ what: "whispers", targets: [gt.uuid], source: fighter.uuid, spell: "Dissonant Whispers" });
    const msg = await t.waitFor(() => game.messages.contents.findLast(m => m.getFlag(MODULE_ID, "kind") === "whispers"), { message: "card" });
    await answerWhispers(msg, { dataset: { value: "failed" } });
    await t.waitFor(() => gt._source.x > 4 * SQ, { timeout: 10000, message: "goblin moved away" });
    t.ok(reactionUsed(gt), "Reaction used");
  });

  // Forced movement, Grappled and Restrained, dragging (0.11.0).
  const sits = (doc, x, y) => t.waitFor(() => doc._source.x === x * SQ && doc._source.y === y * SQ,
    { timeout: 10000, message: `${doc.name} at column ${x} row ${y}` })
    .catch(err => { throw new Error(`${err.message}; it is at ${doc._source.x},${doc._source.y}`); });
  const grappled = (actor, by, dc = 10) => effectOn(actor, {
    name: "Grappled", statuses: ["grappled"], description: `<p>escape DC ${dc}</p>`, system: { origin: { actor: by.uuid } }
  });
  const held = token => holdsOn(token).length;
  const drop = async actor => {
    const ids = Array.from(actor.effects).filter(e => ["grappled", "restrained"].some(s => e.statuses.has(s))).map(e => e.id);
    if (ids.length) await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
  };
  // The fighter at column 3, the goblin just west of it. Placed on the goblin's turn, so no movement is used.
  const side = async () => {
    await drop(fighter);
    await drop(goblin);
    await turnOf(gt);
    await place(ft, 3, 5);
    await place(gt, 2, 5);
    await savePlan(ft, []);
    await turnOf(ft);
    await t.waitFor(() => remainingFor(ft, ["walk"]) === 30, { timeout: 10000, message: "30 ft at the start of the turn" });
  };

  await t.step("a push of 10 ft uses no movement and provokes nothing; a pull stops next to the source", async () => {
    await side();
    const before = oaCards();
    await forcedMove(ft, { from: gt, feet: 10 });
    await sits(ft, 5, 5);
    t.equal(remainingFor(ft, ["walk"]), 30, "still 30 ft");
    t.equal(oaCards(), before, "no Opportunity Attack card");
    await forcedMove(ft, { from: gt, feet: 30, direction: "toward" });
    await sits(ft, 3, 5);
  });

  await t.step("a push stops at a wall", async () => {
    await side();
    const [wall] = await ft.parent.createEmbeddedDocuments("Wall", [{ c: [6 * SQ, 4 * SQ, 6 * SQ, 7 * SQ] }]);
    try {
      const r = await forcedMove(ft, { from: gt, feet: 20 });
      t.equal(r.stoppedBy, "wall", "stopped by the wall");
      await sits(ft, 5, 5);
    } finally { await wall.delete(); }
  });

  await t.step("swapping places costs the mover 5 ft", async () => {
    await side();
    await swapPlaces(ft, gt, { cost: true });
    await sits(ft, 2, 5);
    await sits(gt, 3, 5);
    t.equal(remainingFor(ft, ["walk"]), 25, "25 ft left");
  });

  await t.step("Grappled: the holder and DC are read, and an Escape success ends it", async () => {
    await side();
    t.fixDice(0.53);
    const effect = await grappled(fighter, goblin, 10);
    await t.waitFor(() => holdsOn(ft)[0]?.source === gt.id && holdsOn(ft)[0]?.dc === 10, { message: "held by the goblin, DC 10" });
    t.equal(speedFor(fighter, ["walk"]), 0, "Speed 0");
    const msg = await onEscapeMessage({ tokenUuid: ft.uuid, effectId: effect.id, skill: "ath", from: game.user.id });
    await rollCheck(msg, { dialog: { configure: false } });
    await t.waitFor(() => msg.getFlag(MODULE_ID, "check").result, { timeout: 10000, message: "roll recorded" });
    await accept(msg);
    await t.waitFor(() => !held(ft), { timeout: 10000, message: "grapple ended" });
  });

  await t.step("a grapple ends when the grappler is out of range, and the GM can keep it", async () => {
    await side();
    await grappled(fighter, goblin);
    await t.waitFor(() => holdsOn(ft)[0]?.range === 5 && fighter.effects.contents.some(e => e.getFlag(MODULE_ID, "hold")), { message: "hold stored, range 5 ft" });
    await gt.update({ x: 8 * SQ }, { animate: false });
    await t.waitFor(() => !held(ft), { timeout: 10000, message: "grapple ended" });
    const msg = await t.waitFor(() => card("holdend"), { message: "ended card" });
    await keepHold(msg);
    await t.waitFor(() => held(ft), { message: "grapple kept" });
    await drop(fighter);
  });

  await t.step("Drag: 10 ft costs 20, the grappled goblin follows, and Over capacity caps Speed at 5", async () => {
    await side();
    await grappled(goblin, fighter);
    await t.waitFor(() => holdsOn(gt)[0]?.source === ft.id, { message: "held by the fighter" });
    await onDragMessage({ tokenUuid: ft.uuid, targetId: gt.id, on: true, from: game.user.id });
    t.equal(pricePlan(ft, [east(5)]).cost, 20, "cost");
    await noPause([east(5)], 5, 5);
    await sits(gt, 4, 5);
    await t.waitFor(() => remainingFor(ft, ["walk"]) === 10, { timeout: 10000, message: `10 ft left, got ${remainingFor(ft, ["walk"])}` });
    t.ok(held(gt), "still grappled");
    await onDragMessage({ tokenUuid: ft.uuid, over: true, from: game.user.id });
    t.equal(remainingFor(ft, ["walk"]), 0, "over capacity: nothing left of 5 ft");
    await onDragMessage({ tokenUuid: ft.uuid, over: false, from: game.user.id });
    await onDragMessage({ tokenUuid: ft.uuid, targetId: gt.id, on: false, from: game.user.id });
  });

  await t.step("an Incapacitated grappler lets go", async () => {
    await side();
    await grappled(goblin, fighter);
    await t.waitFor(() => held(gt), { message: "goblin grappled" });
    try {
      await fighter.toggleStatusEffect("incapacitated", { active: true });
      await t.waitFor(() => !held(gt), { timeout: 10000, message: "grapple ended" });
    } finally { await fighter.toggleStatusEffect("incapacitated", { active: false }); }
  });

  await t.step("a Net restraint is DC 10 Athletics and another creature may help", async () => {
    await side();
    const effect = await effectOn(fighter, { name: "Net", statuses: ["restrained"] });
    try {
      await t.waitFor(() => holdsOn(ft)[0]?.dc === 10, { message: "DC 10" });
      const h = holdsOn(ft)[0];
      t.ok(h.skills.includes("ath") && h.helper, "Athletics, with help");
    } finally { await effect.delete(); }
  });

  // Sight and Hide (0.12.0).
  const lastCard = kind => card(kind) ?? null;
  const wallAt = (x1, y1, x2, y2) => ft.parent.createEmbeddedDocuments("Wall", [{ c: [x1 * SQ, y1 * SQ, x2 * SQ, y2 * SQ] }]).then(([w]) => w);
  const unhide = () => endHiding(ft, "self-test");

  await t.step("Hide: the card says who can see the fighter, and behind a wall nobody can", async () => {
    await clear();
    const open = await onHideMessage({ tokenUuid: ft.uuid, from: game.user.id });
    t.ok(open.content.includes("Test Goblin can see Test Fighter"), `in sight: ${open.content}`);
    const wall = await wallAt(6, 0, 6, 10);
    try {
      await t.waitFor(() => canSee(gt, ft) === false, { message: "the wall blocks sight" });
      const hidden = await onHideMessage({ tokenUuid: ft.uuid, from: game.user.id });
      t.ok(hidden.content.includes("Test Goblin can't see Test Fighter"), `behind the wall: ${hidden.content}`);
      // The runner rolls d20 = ceil((1 - n) * 20): 0.22 is a 16, 0.12 an 18.
      t.fixDice(0.22);
      const check = await allowHide(hidden);
      await rollCheck(check, { dialog: { configure: false } });
      await t.waitFor(() => state(check).result, { timeout: 10000, message: "Stealth rolled" });
      t.ok(state(check).result.success, `Stealth succeeds, total ${state(check).result.total}`);
      await accept(check);
      await t.waitFor(() => isHidden(ft), { timeout: 10000, message: "Hiding" });
      t.ok(fighter.statuses.has("invisible"), "Invisible");
      t.equal(hiddenState(ft).dc, state(check).result.total, "the total is the DC to find it");
    } finally {
      await wall.delete();
      await unhide();
    }
  });

  await t.step("Hidden movement: coming into the goblin's sight pauses; Stays hidden walks on", async () => {
    await turnOf(gt);
    await place(ft, 2, 2);
    await place(gt, 8, 2);
    await savePlan(ft, []);
    await turnOf(ft);
    const wall = await wallAt(5, 0, 5, 5);
    try {
      await t.waitFor(() => canSee(gt, ft, { unhidden: true }) === false, { message: "the wall blocks sight" });
      await setHidden(ft, 16);
      const done = run([{ x: 2 * SQ, y: 8 * SQ }]);
      const msg = await t.waitFor(() => lastCard("spot"), { timeout: 10000, message: "In sight card" });
      t.ok(ft._source.y < 8 * SQ, "waiting on the way");
      await answerSpot(msg, spotStays);
      await done;
      await t.waitFor(() => ft._source.y === 8 * SQ, { timeout: 15000, message: "walks on" });
      t.ok(isHidden(ft) && hiddenState(ft).seen.includes(gt.id), "still hidden, goblin remembered");
    } finally {
      for (const planId of running.keys()) resolvePause(planId, "stop");
      await wall.delete();
      await unhide();
      await savePlan(ft, []);
    }
  });

  await t.step("a goblin's Perception 18 offers Found first, and an attack roll ends hiding", async () => {
    await clear();
    await setHidden(ft, 16);
    try {
      t.fixDice(0.12);
      await goblin.rollSkill({ skill: "prc" }, { configure: false });
      const find = await t.waitFor(() => lastCard("find"), { timeout: 10000, message: "Search card" });
      t.ok(find.content.indexOf("fp-found") < find.content.indexOf("fp-notfound"), `Found first: ${find.content}`);
      t.fixDice(0.53);
      const spell = fighter.items.find(i => i.name === "Shocking Grasp") ?? (await t.items(fighter, "dnd5e.spells24", ["Shocking Grasp"]))[0];
      t.target(gt);
      await spell.system.activities.find(a => a.type === "attack").rollAttack({}, { configure: false });
      await t.waitFor(() => !isHidden(ft), { timeout: 10000, message: "no longer hidden" });
      await t.waitFor(() => lastCard("hideend"), { message: "Keep hidden card" });
    } finally {
      await unhide();
      await clearEffects(gt);
    }
  });

  await t.step("no Opportunity Attack on a hidden fighter, or from a Blinded goblin", async () => {
    await fresh();
    await setHidden(ft, 16);
    try {
      await noPause([east(4)], 4, 5);
      await t.waitFor(() => lastCard("oaskip")?.content.includes("see them"), { message: "GM note" });
    } finally { await unhide(); }
    await fresh();
    try {
      await goblin.toggleStatusEffect("blinded", { active: true });
      await noPause([east(4)], 4, 5);
    } finally { await goblin.toggleStatusEffect("blinded", { active: false }); }
  });

  await t.step("Flyby when flying, and Agile, provoke nothing", async () => {
    await fresh();
    await speeds(fighter, { fly: 30 });
    const flyby = await feat(fighter, "Flyby");
    try { await noPause([east(4, 5, { action: "fly" })], 4, 5); }
    finally { await flyby.delete(); await speeds(fighter, { fly: 0 }); }
    await fresh();
    const agile = await feat(fighter, "Agile");
    try { await noPause([east(4)], 4, 5); }
    finally { await agile.delete(); }
  });

  // Sentinel and Polearm Master (0.13.0).
  const spearFor = async actor => {
    const [spear] = await t.items(actor, "dnd5e.equipment24", ["Spear"]);
    await spear.update({ "system.equipped": true });
    return spear;
  };
  const stab = async (weapon, target) => {
    // 0.22 is a 16 on the d20.
    t.fixDice(0.22);
    t.target(target);
    await weapon.system.activities.find(a => a.type === "attack").rollAttack({}, { configure: false });
  };
  const cardAbout = (kind, token) => game.messages.contents.findLast(m => m.getFlag(MODULE_ID, "kind") === kind && m.getFlag(MODULE_ID, "tokenUuid") === token.uuid);
  const unhalt = async () => { for (const token of [ft, gt]) if (isHalted(token)) await liftHalt(token); };

  await t.step("Sentinel: a Disengage within 5 ft offers the attack; its hit Halts until the turn ends", async () => {
    await fresh();
    await goblin.update({ "system.attributes.ac": { calc: "flat", flat: 5 } });
    const sentinel = await feat(fighter, "Sentinel");
    const spear = await spearFor(fighter);
    try {
      await setDisengaged(gt, true, "self-test");
      const msg = await t.waitFor(() => lastCard("sentinel"), { message: "Sentinel card" });
      await guardButton(msg);
      t.ok(reactionUsed(ft), "Reaction used");
      await stab(spear, gt);
      await t.waitFor(() => isHalted(gt), { timeout: 10000, message: "goblin Halted" });
      await t.waitFor(() => speedFor(goblin, ["walk"]) === 0, { message: "Speed 0" });
      await turnOf(gt);
      await t.waitFor(() => !isHalted(gt), { timeout: 10000, message: "Halt gone when the turn ends" });
    } finally {
      await unhalt();
      await spear.delete();
      await sentinel.delete();
    }
  });

  await t.step("Sentinel: a hit from the paused Opportunity Attack Halts the mover and keeps the rest of the path", async () => {
    await fresh();
    const sentinel = await feat(goblin, "Sentinel");
    const spear = await spearFor(goblin);
    try {
      const before = card("oa")?.id;
      const done = run([east(4)]);
      const msg = await t.waitFor(() => (card("oa")?.id !== before ? card("oa") : null), { timeout: 10000, message: "Opportunity Attack card" });
      await stab(spear, ft);
      await t.waitFor(() => isHalted(ft), { timeout: 10000, message: "fighter Halted" });
      await t.waitFor(() => msg.content.includes("fp-unhalt"), { message: "Allow anyway on the card" });
      t.ok(!msg.content.includes('data-action="fp-continue"'), "no Continue while Halted");
      resolvePause(msg.getFlag(MODULE_ID, "planId"), "stop");
      await done;
      t.equal(remainingFor(ft, ["walk"]), 0, "no movement left");
      t.equal(getPlan(ft)?.legs[0].waypoints.at(-1).x, 4 * SQ, "the rest is the next plan");
    } finally {
      for (const planId of running.keys()) resolvePause(planId, "stop");
      await unhalt();
      await spear.delete();
      await sentinel.delete();
      await savePlan(ft, []);
    }
  });

  await t.step("Polearm Master: a move into reach pauses on the first square inside", async () => {
    await fresh();
    await place(gt, 5, 5);
    const master = await feat(fighter, "Polearm Master");
    const spear = await spearFor(fighter);
    try {
      await turnOf(gt);
      await t.waitFor(() => !reactionUsed(ft), { message: "fighter's Reaction free" });
      // The goblin was just moved to set up. Its whole Speed has to be back before it plans.
      await gt.clearMovementHistory();
      await t.waitFor(() => remainingFor(gt, ["walk"]) === 30, { timeout: 10000, message: "goblin has 30 ft" });
      view();
      const done = executePlan({ type: "submit", tokenUuid: gt.uuid, waypoints: [east(2), east(2, 3)], planId: foundry.utils.randomID(), from: game.user.id });
      const msg = await t.waitFor(() => cardAbout("pam", gt), { timeout: 15000, message: "Reactive Strike card" });
      t.equal(gt._source.x, 2 * SQ, "stopped just inside reach");
      t.equal(gt._source.y, 5 * SQ, "stopped just inside reach");
      t.ok(msg.content.includes("fp-continue"), `Continue on the card: ${msg.content}`);
      t.ok(msg.content.includes("fp-strike"), `Grant on the card: ${msg.content}`);
      await stab(spear, gt);
      await t.waitFor(() => reactionUsed(ft)?.what === "Reactive Strike", { timeout: 10000, message: "Reaction used" });
      resolvePause(msg.getFlag(MODULE_ID, "planId"), "continue");
      await done;
      await t.waitFor(() => gt._source.y === 3 * SQ, { timeout: 15000, message: "goblin finishes" });
      t.equal(cardAbout("pam", gt).id, msg.id, "a planned move posts no second card");

      // A push into reach can't be paused: the GM is told it is available.
      await fresh();
      await place(gt, 4, 5);
      view();
      await t.waitFor(() => !reactionUsed(ft), { timeout: 10000, message: "fighter's Reaction free again" });
      const before = cardAbout("pam", gt)?.id;
      // What the move hook saw, so a failure names its cause.
      const seen = [];
      const watch = Hooks.on("moveToken", (doc, movement, operation) => {
        if (doc.id !== gt.id) return;
        const pos = w => `${(w?.x ?? NaN) / SQ},${(w?.y ?? NaN) / SQ}`;
        seen.push(`from ${pos(movement.origin)} via ${(movement.passed?.waypoints ?? []).map(pos).join(" ")} displaced=${!!operation?.[MODULE_ID]?.displaced} method=${movement.method}`);
      });
      let after;
      try {
        const moved = await forcedMove(gt, { feet: 10, direction: "w", noAsk: true });
        after = await t.waitFor(() => (cardAbout("pam", gt)?.id !== before ? cardAbout("pam", gt) : null), { timeout: 10000, message: "Reactive Strike available card" })
          .catch(err => {
            throw new Error(`${err.message}; moved=${JSON.stringify(moved)} goblin=${gt._source.x / SQ},${gt._source.y / SQ} hooks=[${seen.join(" | ")}] testCombat=${game.combat?.id === combat.id} used=${JSON.stringify(reactionUsed(ft))} holders=${polearmHolders(gt).length} reach=${polearmReach(fighter)}`);
          });
      } finally { Hooks.off("moveToken", watch); }
      t.ok(!after.content.includes('data-action="fp-continue"'), "nothing waits");
    } finally {
      for (const planId of running.keys()) resolvePause(planId, "stop");
      await spear.delete();
      await master.delete();
      await savePlan(gt, []);
    }
  });

  // The same features through their buttons and windows, dnd5e's numbers and a dark scene (0.20.0).
  await uiSteps(t, { ft, gt, fighter, goblin, fresh, view, feat, noPause, east, SQ });

  // Jumping (0.14.0). The fighter has Strength 16: Long Jump 16 ft, High Jump 6 ft; half when standing.
  const leap = (col, kind = "long", elevation = 0) => ({ x: col * SQ, y: 5 * SQ, elevation, action: "jump", explicit: true, fpJump: kind });
  if (jumpingOn()) {
    await fighter.update({ "system.abilities.str.value": 16 });

    await t.step("Long Jump: 15 ft running is fine, 20 ft is red, standing is 8 ft; a high jump reaches 6 ft", async () => {
      await clear();
      const ok = pricePlan(ft, [east(3), leap(6)]);
      t.ok(ok.why === null && ok.jumps[0]?.running, `15 ft running allowed (${ok.why})`);
      t.equal(ok.cost, 25, "each foot jumped costs a foot");
      t.ok(/limit 16 ft/.test(pricePlan(ft, [east(3), leap(7)]).why ?? ""), "20 ft is red");
      t.ok(/limit 8 ft/.test(pricePlan(ft, [leap(3)]).why ?? ""), "standing 10 ft is red");
      t.ok(pricePlan(ft, [east(3), leap(3, "high", 6)]).why === null, "6 ft up running");
      t.ok(/limit 3 ft/.test(pricePlan(ft, [leap(1, "high", 4)]).why ?? ""), "4 ft up standing is red");
    });

    await t.step("a High Jump with no ledge comes back down: no Falling, 16 of 30 ft used", async () => {
      await clear();
      const before = card("fall")?.id;
      await run([east(3), leap(3, "high", 6)]);
      await arrives(3, 5);
      await t.waitFor(() => remainingFor(ft, ["walk"]) === 14, { timeout: 10000, message: `14 ft left, got ${remainingFor(ft, ["walk"])}` });
      t.equal(ft._source.elevation, 0, "back on the ground");
      await fighter._falling;
      t.ok(!fighter.statuses.has("falling") && card("fall")?.id === before, "no fall");
    });

    await t.step("no jumping while Prone; Athlete stands up for 5 ft", async () => {
      await clear();
      const athlete = await feat(fighter, "Athlete");
      try {
        await fighter.toggleStatusEffect("prone", { active: true });
        t.equal(cantJump(ft, true), "Prone", "picker disabled");
        t.ok(/Prone/.test(pricePlan(ft, [leap(2)]).why ?? ""), "red while Prone");
        t.equal(pricePlan(ft, [east(2, 5, { fpBefore: "stand" })]).standCost, 5, "Athlete");
      } finally {
        await upright();
        await athlete.delete();
      }
    });

    await t.step("the Jump spell: one jump of 30 ft for 10 ft", async () => {
      await clear();
      const spell = await effectOn(fighter, { name: "Jump" });
      try {
        const p = pricePlan(ft, [leap(7)]);
        t.ok(p.why === null, `allowed (${p.why})`);
        t.equal(p.cost, 10, "10 ft");
      } finally { await spell.delete(); }
    });

    await t.step("a Long Jump into Difficult Terrain asks DC 10 Acrobatics; a failure is Prone", async () => {
      await clear();
      t.equal(pricePlan(ft, [leap(2)]).jumps[0]?.difficult, false, "clear ground is not difficult");
      const [region] = await ft.parent.createEmbeddedDocuments("Region", [{
        name: "FP test rubble", shapes: [{ type: "rectangle", x: 2 * SQ, y: 5 * SQ, width: SQ, height: SQ }],
        behaviors: [{ type: "dnd5e.difficultTerrain", system: {} }]
      }]);
      try {
        await t.waitFor(() => pricePlan(ft, [leap(2)]).jumps[0]?.difficult, { message: "landing seen as Difficult Terrain" });
        t.equal(pricePlan(ft, [leap(2)]).cost, 5, "the ground under a jump is not priced");
        await run([leap(2)]);
        await arrives(2, 5);
        const msg = await t.waitFor(() => game.messages.contents.findLast(m => m.getFlag(MODULE_ID, "check")?.purpose === "jumpLand"
          && m.getFlag(MODULE_ID, "tokenUuid") === ft.uuid), { timeout: 10000, message: "landing check card" });
        await decide(msg, false);
        await t.waitFor(() => fighter.statuses.has("prone"), { timeout: 10000, message: "Prone" });
      } finally {
        await upright();
        await region.delete();
        await savePlan(ft, []);
      }
    });
    await fighter.update({ "system.abilities.str.value": 10 });
  }

  // Teleporting (0.15.0). The goblin starts diagonal to the fighter, so a teleport away leaves its reach.
  const port = (col, id, extra = {}) => ({ x: col * SQ, y: 5 * SQ, elevation: 0, action: "blink", explicit: true, fpTeleport: { id, ...extra } });
  if (teleportOn()) {
    await t.step("Cloud's Jaunt: 30 ft with no movement used and no pause; 35 ft and an unseen space are red", async () => {
      await clear();
      await place(gt, 2, 6);
      const jaunt = await feat(fighter, "Cloud's Jaunt");
      try {
        t.ok(/range 30 ft/.test(pricePlan(ft, [port(8, "clouds-jaunt")]).why ?? ""), "35 ft is red");
        const wall = await wallAt(4, 0, 4, 10);
        try {
          await t.waitFor(() => /must see/.test(pricePlan(ft, [port(7, "clouds-jaunt")]).why ?? ""), { message: `unseen space is red, got ${pricePlan(ft, [port(7, "clouds-jaunt")]).why}` });
        } finally { await wall.delete(); }
        await t.waitFor(() => pricePlan(ft, [port(7, "clouds-jaunt")]).why === null, { message: `seen space allowed, got ${pricePlan(ft, [port(7, "clouds-jaunt")]).why}` });
        await noPause([port(7, "clouds-jaunt")], 7, 5);
        t.equal(remainingFor(ft, ["walk"]), 30, "no movement used");
      } finally {
        await jaunt.delete();
        await savePlan(ft, []);
      }
    });

    await t.step("Dimension Door: an unseen space works and brings the creature within 5 ft", async () => {
      await clear();
      await place(gt, 2, 6);
      const door = await feat(fighter, "Dimension Door");
      const wall = await wallAt(4, 0, 4, 10);
      try {
        await noPause([port(9, "dimension-door", { passengers: [{ id: gt.id }] })], 9, 5);
        await t.waitFor(() => gt._source.x > 4 * SQ, { timeout: 10000, message: `passenger arrived, at ${gt._source.x / SQ},${gt._source.y / SQ}` });
        t.ok(Math.abs(gt._source.x - ft._source.x) <= SQ && Math.abs(gt._source.y - ft._source.y) <= SQ, "within 5 ft");
        t.equal(remainingFor(ft, ["walk"]), 30, "no movement used");
      } finally {
        await wall.delete();
        await door.delete();
        await savePlan(ft, []);
        await place(gt, 12, 8);
      }
    });
  }

  // Spells and features (0.16.0).
  if (featureMovesOn()) {
    await t.step("a Haste effect doubles Speed", async () => {
      await clear();
      const haste = await effectOn(fighter, { name: "Hasted", system: { changes: [{ key: "system.attributes.movement.multiplier", type: "multiply", value: 2 }] } });
      try { await t.waitFor(() => remainingFor(ft, ["walk"]) === 60, { message: `60 ft, got ${remainingFor(ft, ["walk"])}` }); }
      finally { await haste.delete(); }
    });

    await t.step("Withdraw: 15 ft away from an enemy, no Opportunity Attack, no movement used", async () => {
      await fresh();
      await offerExtra(ft, "withdraw");
      t.equal(remainingFor(ft, ["walk"]), 15, "half Speed");
      await noPause([east(4)], 4, 5);
      await t.waitFor(() => !extraMoveOf(ft) && remainingFor(ft, ["walk"]) === 30, { timeout: 10000, message: `30 ft still left, got ${remainingFor(ft, ["walk"])}` });
    });

    await t.step("Ready: the held path runs on the goblin's turn and uses the Reaction", async () => {
      await clear();
      try {
        await savePlan(ft, [{ waypoints: [east(3)] }]);
        await onReadyMessage({ tokenUuid: ft.uuid, from: game.user.id, trigger: "self-test", waypoints: [east(3)] });
        t.ok(readyOf(ft), "held");
        await turnOf(gt);
        await onReadiedMessage({ tokenUuid: ft.uuid, from: game.user.id });
        await arrives(3, 5);
        await t.waitFor(() => reactionUsed(ft), { timeout: 10000, message: "Reaction used" });
        t.ok(!readyOf(ft), "readied move spent");
      } finally { await savePlan(ft, []); }
    });

    await t.step("Feather Fall: the fall card offers it; the faller lands with no damage and not Prone", async () => {
      await clear();
      if (game.settings.get("dnd5e", "disableFalling")) return;
      const [spell] = await goblin.createEmbeddedDocuments("Item", [{ name: "Feather Fall", type: "spell" }]);
      const hp = fighter.system.attributes.hp.value;
      try {
        await run([east(2, 5, { elevation: 20 })]);
        const msg = await t.waitFor(() => game.messages.contents.findLast(m => m.getFlag(MODULE_ID, "kind") === "fall"
          && m.getFlag(MODULE_ID, "tokenUuid") === ft.uuid && m.content.includes("fp-feather")), { timeout: 10000, message: "fall card with Feather Fall" });
        await onFeatherMessage({ tokenUuid: ft.uuid, caster: gt.uuid, messageId: msg.id, from: game.user.id });
        t.equal(ft.getFlag(MODULE_ID, "slowFall"), 60, "slow fall");
        t.ok(reactionUsed(gt), "caster's Reaction used");
        await descend(ft);
        await t.waitFor(() => ft._source.elevation === 0, { timeout: 10000, message: "landed" });
        await fighter._falling;
        await t.waitFor(() => !fighter.statuses.has("falling"), { timeout: 5000, message: "Falling removed" });
        t.equal(fighter.system.attributes.hp.value, hp, "no damage");
        t.ok(!fighter.statuses.has("prone"), "not Prone");
      } finally {
        if (ft._source.elevation) await ft.update({ elevation: 0 }, { animate: false });
        await fighter._falling;
        await upright();
        await spell.delete();
        await ft.unsetFlag(MODULE_ID, "slowFall");
        await savePlan(ft, []);
      }
    });
  }

  // Crossing walls (0.19.0). Walls are removed before tokens are placed again.
  if (wallCrossingOn()) {
    const made = [];
    // A north-south wall on the line between two columns, covering one row each piece.
    const fence = async (line, rows = [5], data = {}) => {
      const docs = await ft.parent.createEmbeddedDocuments("Wall", rows.map(row => ({
        c: [line * SQ, row * SQ, line * SQ, (row + 1) * SQ], ...data
      })));
      made.push(...docs.map(w => w.id));
      return docs;
    };
    const unfence = async () => {
      const ids = made.splice(0).filter(id => ft.parent.walls.get(id));
      if (ids.length) await ft.parent.deleteEmbeddedDocuments("Wall", ids);
    };
    // The side a creature west of the line comes from.
    const west = wall => sideOf(Array.from(wall.c), { x: wall.c[0] - SQ / 2, y: (wall.c[1] + wall.c[3]) / 2 });
    const where = () => `at ${ft._source.x / SQ},${ft._source.y / SQ}, ${remainingFor(ft, ["walk"])} ft left, plan ${JSON.stringify(getPlan(ft)?.legs[0]?.waypoints.map(w => [w.x / SQ, w.y / SQ, w.action]))}`;
    const wallStep = (name, fn) => t.step(name, async () => {
      await unfence();
      await clear();
      try { await fn(); }
      finally {
        for (const planId of running.keys()) resolvePause(planId, "stop");
        await unfence();
        await savePlan(ft, []);
      }
    });

    await wallStep("water beyond a wall costs 30 for 20 ft, and the answer covers the whole chain", async () => {
      const [top, middle, bottom] = await fence(4, [4, 5, 6]);
      await setAnswer(ft.parent, middle.id, west(middle), { type: "swim" });
      t.equal(top.getFlag(MODULE_ID, "ground")?.[west(top)]?.type, "swim", "top piece has the answer");
      t.equal(bottom.getFlag(MODULE_ID, "ground")?.[west(bottom)]?.type, "swim", "bottom piece has the answer");
      t.equal(answeredChains(ft.parent).length, 1, "listed once");
      const other = west(bottom) === "left" ? "right" : "left";
      await setAnswer(ft.parent, bottom.id, other, { type: "normal" });
      const plan = pricePlan(ft, [east(5)]);
      t.equal(plan.cost, 30, `cost: ${JSON.stringify(plan.costs)}`);
      await run([east(5)]);
      await sits(ft, 5, 5);
      await t.waitFor(() => remainingFor(ft, ["walk"]) === 0, { timeout: 10000, message: "no movement left" })
        .catch(err => { throw new Error(`${err.message}; ${where()}`); });
      // Back through another piece of the same wall, on a new turn: Normal ground, no question.
      await turnOf(gt);
      await turnOf(ft);
      await t.waitFor(() => remainingFor(ft, ["walk"]) === 30, { timeout: 10000, message: "30 ft again" });
      const back = pricePlan(ft, [east(5, 6), east(3, 6)]);
      t.equal(back.wallAsk, null, "no question");
      t.equal(back.cost, 15, `back costs normal ground: ${JSON.stringify(back.costs)}`);
      await run([east(5, 6), east(3, 6)]);
      await sits(ft, 3, 6);
    });

    await wallStep("a 10 ft climb at a wall costs 30 for 10 ft, with no Falling, and rolls back", async () => {
      const [wall] = await fence(3);
      await setAnswer(ft.parent, wall.id, west(wall), { type: "climb", feet: 10 });
      await run([east(3)]);
      await sits(ft, 3, 5);
      await t.waitFor(() => remainingFor(ft, ["walk"]) === 0, { timeout: 10000, message: "no movement left" })
        .catch(err => { throw new Error(`${err.message}; ${where()}`); });
      t.equal(ft._source.elevation, 0, "elevation unchanged");
      t.ok(!fighter.statuses.has("falling"), "not Falling");
      const last = ft.getFlag(MODULE_ID, "lastMove");
      view();
      await rollback(ft.uuid, last.movementIds, last.waypoints, []);
      await sits(ft, 1, 5);
    });

    await wallStep("a Real wall cuts the plan there", async () => {
      const [wall] = await fence(3);
      await setAnswer(ft.parent, wall.id, west(wall), { type: "real" });
      await run([east(5)]);
      await sits(ft, 2, 5);
      t.ok(!getPlan(ft)?.legs.length, `nothing saved: ${where()}`);
    });

    await wallStep("an unanswered wall stops the move, keeps the rest and the player can ask", async () => {
      const [wall] = await fence(3);
      const plan = pricePlan(ft, [east(5)]);
      t.equal(plan.wallAsk?.wallId, wall.id, "the plan says which wall");
      await run([east(5)]);
      await sits(ft, 2, 5);
      t.equal(getPlan(ft)?.legs[0]?.waypoints.at(-1).x, 5 * SQ, `rest saved: ${where()}`);
      await onWallAsk({ type: "wallAsk", tokenUuid: ft.uuid, wallId: wall.id, side: plan.wallAsk.side, from: game.user.id });
      const msg = await t.waitFor(() => card("wallask"), { timeout: 10000, message: "request card" });
      t.ok(msg.content.includes("fp-wall-answer"), "card has Answer");
    });

    await wallStep("a 20 ft drop posts a 20 ft fall card, clears the plan, and Drop now posts damage", async () => {
      const [wall] = await fence(3);
      await setAnswer(ft.parent, wall.id, west(wall), { type: "drop", feet: 20 });
      const before = card("fall")?.id;
      await run([east(5)]);
      await sits(ft, 3, 5);
      const msg = await t.waitFor(() => (card("fall")?.id !== before ? card("fall") : null), { timeout: 10000, message: "fall card" });
      t.ok(msg.content.includes("Falls 20 ft"), msg.content);
      t.ok(!getPlan(ft)?.legs.length, `plan cleared: ${where()}`);
      const count = game.messages.size;
      await dropNow(msg);
      await t.waitFor(() => game.messages.size > count, { timeout: 10000, message: "fall damage card" });
    });

    await wallStep("Free move is still stopped by a wall, and the setting off leaves walls alone", async () => {
      await fence(3);
      t.equal(pricePlan(ft, [east(5)], { override: { free: true } }).walls, null, "Free move asks nothing");
      await setOverride(ft, { free: true });
      await run([east(5)]);
      await t.waitFor(() => !running.size, { timeout: 10000, message: "move finished" });
      t.ok(ft._source.x < 3 * SQ, `Free move stopped: ${where()}`);
      const was = game.settings.get(MODULE_ID, "wallCrossing");
      try {
        await game.settings.set(MODULE_ID, "wallCrossing", false);
        t.equal(pricePlan(ft, [east(5)]).walls, null, "setting off");
      } finally { await game.settings.set(MODULE_ID, "wallCrossing", was); }
    });

    if (teleportOn()) {
      await wallStep("Misty Step passes a Real wall with no question", async () => {
        // Blocks movement only: Misty Step still needs to see the destination.
        const [wall] = await fence(3, [5], { sight: 0, light: 0 });
        await setAnswer(ft.parent, wall.id, west(wall), { type: "real" });
        t.ok(pricePlan(ft, [east(5)]).wall, "walking is stopped");
        const spell = await fighter.createEmbeddedDocuments("Item", [{ name: "Misty Step", type: "spell" }]).then(([i]) => i);
        try {
          const jump = { x: 5 * SQ, y: 5 * SQ, elevation: 0, action: "blink", explicit: true, fpTeleport: { id: "misty-step" } };
          const plan = pricePlan(ft, [jump]);
          t.equal(plan.wallAsk, null, "no question");
          t.equal(plan.why, null, `teleport allowed, got ${plan.why}`);
          await run([jump]);
          await sits(ft, 5, 5);
        } finally { await spell.delete(); }
      });
    }
    await unfence();
    await clear();
  }

  if (companionsOn()) {
    await t.step("a familiar can't attack: leaving its reach does not pause", async () => {
      await clear();
      await fresh();
      await setCompanion(gt, fighter.uuid, "familiar");
      try {
        await noPause([east(4)], 4, 5);
        const note = await t.waitFor(() => card("oaskip"), { timeout: 10000, message: "No Opportunity Attack card" });
        t.ok(note.content.includes("familiar"), `card says familiar: ${note.content}`);
      } finally {
        await setCompanion(gt, null, "");
        await savePlan(ft, []);
      }
    });

    await t.step("a beast companion: right after its owner, moves on the owner's turn, its entry is passed over", async () => {
      await clear();
      const wolf = await t.actor({
        name: "Test Wolf", type: "npc",
        system: { attributes: { movement: { walk: 40 }, hp: { value: 11, max: 11 } } },
        prototypeToken: { actorLink: true, disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY }
      });
      const wt = await t.token(wolf, { x: 8 * SQ, y: 2 * SQ });
      const [cb] = await combat.createEmbeddedDocuments("Combatant", [{ tokenId: wt.id, sceneId: wt.parent.id, actorId: wt.actorId, initiative: 1 }]);
      const now = () => combat.combatant?.token?.name;
      const turn = async (step, token) => {
        view();
        await combat[step]();
        view();
        await t.waitFor(() => combat.combatant?.tokenId === token.id, { timeout: 10000, message: `${token.name}'s turn, got ${now()}` });
      };
      try {
        await setCompanion(wt, fighter.uuid, "beast");
        const order = () => combat.turns.map(c => c.token?.name).join(", ");
        await t.waitFor(() => combat.turns.findIndex(c => c.id === cb.id) === combat.turns.findIndex(c => c.tokenId === ft.id) + 1,
          { timeout: 10000, message: `wolf right after the fighter, got ${order()}` });
        t.equal(now(), ft.name, "still the fighter's turn");
        t.ok(isTurnOf(wt), "the wolf can move on the fighter's turn");
        view();
        await executePlan({ type: "submit", tokenUuid: wt.uuid, waypoints: [east(10, 2)], planId: foundry.utils.randomID(), from: game.user.id });
        await t.waitFor(() => wt._source.x === 10 * SQ, { timeout: 15000, message: "wolf 2 squares east" });
        await t.waitFor(() => remainingFor(wt, ["walk"]) === 30, { timeout: 10000, message: `30 ft left, got ${remainingFor(wt, ["walk"])}` });
        t.equal(remainingFor(ft, ["walk"]), 30, "the fighter's movement is its own");
        await markReaction(wt, "self-test");
        await turn("nextTurn", gt);
        await turn("previousTurn", ft);
        await turn("nextTurn", gt);
        await turn("nextTurn", ft);
        await t.waitFor(() => !reactionUsed(wt) && remainingFor(wt, ["walk"]) === 40,
          { timeout: 10000, message: `wolf reset at the fighter's turn: Reaction ${reactionUsed(wt)?.what ?? "free"}, ${remainingFor(wt, ["walk"])} ft` });
        await fighter.toggleStatusEffect("incapacitated", { active: true });
        t.ok(!isTurnOf(wt), "owner Incapacitated: not on the fighter's turn");
        await turn("nextTurn", wt);
      } finally {
        if (fighter.statuses.has("incapacitated")) await fighter.toggleStatusEffect("incapacitated", { active: false });
        await setCompanion(wt, null, "");
        await combat.deleteEmbeddedDocuments("Combatant", [cb.id]);
        view();
      }
    });
  }

  // Mounts (0.18.0).
  if (mountsOn()) {
    const mounted = () => mountOf(ft);
    const cardOf = (kind, purpose) => game.messages.contents.findLast(m => m.getFlag(MODULE_ID, "kind") === kind
      && m.getFlag(MODULE_ID, "tokenUuid") === ft.uuid && (!purpose || m.getFlag(MODULE_ID, "check")?.purpose === purpose));
    const big = async (name, disposition) => {
      const actor = await t.actor({
        name, type: "npc",
        system: { traits: { size: "lg" }, abilities: { int: { value: 2 } }, attributes: { movement: { walk: 60, fly: 60 }, hp: { value: 20, max: 20 } } },
        prototypeToken: { actorLink: true, width: 2, height: 2, disposition }
      });
      return { actor, token: await t.token(actor, { x: 3 * SQ, y: 0 }) };
    };
    const horse = await big("Test Horse", CONST.TOKEN_DISPOSITIONS.FRIENDLY);
    const hs = horse.token;
    const entry = () => combat.combatants.find(c => c.tokenId === hs.id);
    const step = async (token) => {
      view();
      await combat.nextTurn();
      view();
      await t.waitFor(() => combat.combatant?.tokenId === token.id, { timeout: 10000, message: `${token.name}'s turn, got ${combat.combatant?.token?.name}` });
    };
    const drive = waypoints => {
      view();
      return executePlan({ type: "submit", tokenUuid: hs.uuid, waypoints, planId: foundry.utils.randomID(), from: game.user.id });
    };
    // The fighter's turn, off any mount, with the horse ahead of it.
    const stable = async () => {
      if (mounted()) await unlink(ft, "self-test");
      await place(hs, 12, 0);
      await clear();
      await upright();
      await place(hs, 3, 4);
    };

    await t.step("Mount here at the end of a path costs 15 ft; the horse goes right after the rider", async () => {
      await stable();
      await setAccepts(hs, "trained");
      await run([east(2, 5, { fpMount: { id: hs.id, control: "controlled" } })]);
      await t.waitFor(() => mounted()?.id === hs.id, { timeout: 15000, message: "mounted" });
      await t.waitFor(() => ft._source.x === 3.5 * SQ && ft._source.y === 4.5 * SQ, { timeout: 10000, message: `rider centered, at ${ft._source.x},${ft._source.y}` });
      t.equal(remainingFor(ft, ["walk"]), 10, "5 ft walked and 15 ft to mount");
      t.equal(controlOf(hs), "controlled", "controlled");
      const order = () => combat.turns.map(c => c.token?.name).join(", ");
      await t.waitFor(() => combat.turns.findIndex(c => c.id === entry()?.id) === combat.turns.findIndex(c => c.tokenId === ft.id) + 1,
        { timeout: 10000, message: `horse right after the fighter, got ${order()}` });
      t.ok(isTurnOf(hs), "the horse moves on the fighter's turn");
    });

    await t.step("the rider follows the horse, through the air too, and does not fall", async () => {
      await drive([east(6, 4, { action: "fly", elevation: 10 })]);
      await t.waitFor(() => ft._source.x === 6.5 * SQ && ft._source.elevation === 10, { timeout: 15000, message: `rider with the horse, at ${ft._source.x},${ft._source.elevation}` });
      await fighter._falling;
      t.ok(!fighter.statuses.has("falling"), "rider is not Falling");
      t.equal(remainingFor(ft, ["walk"]), 10, "following uses none of the rider's movement");
      await drive([east(6, 4, { action: "fly", elevation: 0 })]);
      await t.waitFor(() => ft._source.elevation === 0, { timeout: 15000, message: "landed with the horse" });
    });

    await t.step("the horse's tracker entry is passed over; Dismount here mid-path costs 15 ft", async () => {
      await step(gt);
      await step(ft);
      await t.waitFor(() => remainingFor(ft, ["walk"]) === 30, { timeout: 10000, message: `30 ft, got ${remainingFor(ft, ["walk"])}` });
      await drive([east(8, 4, { fpDismount: true }), east(11, 4)]);
      await t.waitFor(() => hs._source.x === 8 * SQ, { timeout: 15000, message: `horse stops at the Dismount here point, at ${hs._source.x / SQ}` });
      await t.waitFor(() => cardOf("dismount"), { timeout: 10000, message: "Dismount here card" });
      await doDismount(ft, { x: 10 * SQ, y: 4 * SQ });
      await t.waitFor(() => !mounted() && ft._source.x === 10 * SQ, { timeout: 10000, message: "off, next to the horse" });
      t.equal(remainingFor(ft, ["walk"]), 15, "half Speed to dismount");
      await step(hs);
    });

    await t.step("mounting is refused while Prone and with under 15 ft left", async () => {
      await stable();
      await place(hs, 2, 4);
      await fighter.toggleStatusEffect("prone", { active: true });
      t.equal(mountBlock(ft, hs), "Prone: stand up first", "Prone");
      t.equal(await doMount(ft, hs), false, "not mounted while Prone");
      await upright();
      await setMovementLeft(ft, 10);
      t.equal(mountBlock(ft, hs), "Needs 15 ft, 10 ft left", "short of movement");
      t.equal(await doMount(ft, hs), false, "not mounted");
    });

    await t.step("a horse knocked Prone asks for a Dex save; failing it unseats the rider Prone", async () => {
      await stable();
      await place(hs, 2, 4);
      await doMount(ft, hs, { free: true });
      await horse.actor.toggleStatusEffect("prone", { active: true });
      const msg = await t.waitFor(() => cardOf("check", "fallOff"), { timeout: 10000, message: "Stay mounted card" });
      await decide(msg, true);
      t.ok(mounted(), "success: still mounted");
      await horse.actor.toggleStatusEffect("prone", { active: false });
      const again = await askToStayOn(ft, "Self-test.", { auto: true });
      await decide(again, false);
      await t.waitFor(() => !mounted() && fighter.statuses.has("prone"), { timeout: 10000, message: "off and Prone" });
      await upright();
    });

    const ogre = await big("Test Ogre", CONST.TOKEN_DISPOSITIONS.NEUTRAL);
    await t.step("Influence: a failed try blocks another; a success mounts for half Speed", async () => {
      const og = ogre.token;
      await stable();
      await place(hs, 12, 0);
      await place(og, 2, 4);
      const before = game.messages.contents.length;
      await onInfluenceMessage({ tokenUuid: ft.uuid, mountId: og.id, from: game.user.id });
      t.ok(game.messages.contents.length > before, "Influence card");
      await decide(await influenceCheck(ft, og, { skill: "per" }), false);
      await t.waitFor(() => influenceWait(ft, og), { message: "24 hour wait" });
      await onInfluenceMessage({ tokenUuid: ft.uuid, mountId: og.id, from: game.user.id });
      t.ok(cardOf("influence").content.includes("fp-inf-clear"), "the next try offers only the GM's bypass");
      await ogre.actor.unsetFlag(MODULE_ID, "urged");
      await decide(await influenceCheck(ft, og, { skill: "per" }), true);
      await t.waitFor(() => mounted()?.id === og.id, { timeout: 10000, message: "mounted the ogre" });
      t.equal(controlOf(og), "independent", "untrained: independent");
      t.equal(remainingFor(ft, ["walk"]), 15, "half Speed");
      await unlink(ft, "self-test");
      await place(og, 12, 3);
    });

    if (mounted()) await unlink(ft, "self-test");
    await upright();
    if (entry()) await combat.deleteEmbeddedDocuments("Combatant", [entry().id]);
    await place(hs, 12, 0);
    view();
  }

  // The 0.14.0 to 0.19.0 features through the map, the bar, cards and windows (0.21.0).
  await moreUiSteps(t, { ft, gt, fighter, goblin, combat, fresh, view, feat, SQ, east, turnOf, place, run });

  if (!globalThis.flightPlanDryRun) {
    await t.step("other modules can call api.forcedMove", async () => {
      t.equal(typeof game.modules.get(MODULE_ID).api?.forcedMove, "function", "api");
    });
  }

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

  // Test Bench scenarios (0.22.0): every setup and step preparation builds, and no check passes before the GM acts.
  // Last, because each one makes and shows its own scene.
  const helpers = { t, control: token => token.object?.control({ releaseOthers: true }) };
  for (const scenario of scenarios) {
    await t.step(`Scenario builds: ${scenario.title}`, async () => {
      const before = [];
      let at = "settings";
      try {
        for (const s of scenario.settings ?? []) {
          before.push([s.key, game.settings.get(MODULE_ID, s.key)]);
          await game.settings.set(MODULE_ID, s.key, s.value);
        }
        at = "setup";
        const data = await scenario.setup(t);
        for (const step of scenario.steps) {
          at = `${step.id} prepare`;
          await step.prepare?.(data, helpers);
          if (!step.check) continue;
          at = `${step.id} check`;
          const r = await step.check(data, helpers);
          t.ok(r && r.ok === false, `${step.id}: check should fail before the GM acts: ${JSON.stringify(r)}`);
        }
      } catch (err) {
        throw new Error(`${at}: ${err.message}`);
      } finally {
        await stopPlanning(false);
        for (const planId of running.keys()) resolvePause(planId, "stop");
        for (const [key, value] of before.reverse()) await game.settings.set(MODULE_ID, key, value);
      }
    });
  }
}
