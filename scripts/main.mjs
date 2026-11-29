/**
 * Flight Plan: players draw a path, submit it on their turn, and the token walks it.
 * Movement is priced by dnd5e and Foundry, stops when movement runs out,
 * and pauses before each Opportunity Attack for the GM.
 */
import { log } from "./diag.mjs";
import { MODULE_ID, CHANNEL, record, receiveLog, flush, setLocalHandler } from "./movement-log.mjs";
import { onPreMoveToken, drawPlans, getPlan } from "./plan.mjs";
import { refreshPlanner } from "./planner.mjs";
import { executePlan, resolvePause, rollback } from "./execute.mjs";
import { handlers, registerCardHooks } from "./cards.mjs";
import { renderPanel, onToggleKey, showBar } from "./panel.mjs";
import { registerDismissSetting, turnRestores } from "./dismiss.mjs";
import { label, speedFor, updateLedger, remainingFor } from "./tokens.mjs";
import { standUpCost } from "./geometry.mjs";
import { onProposalReply } from "./proposals.mjs";
import { suite } from "./selftest.mjs";
import { onActivityUsed, onDisengage, setDisengaged } from "./disengage.mjs";
import { onExtraRequest, approveExtra, denyExtra, onBack, undoLastLeg, markDone } from "./requests.mjs";
import { registerDragSetting } from "./drag.mjs";
import { markReaction, reactionUsed } from "./reaction.mjs";
import { cantOpportunityAttack } from "./blocks.mjs";
import { onFeatureMessage, registerFeatureButtons, registerFeatureHooks, registerFeatureSettings, registerHouseRules } from "./features.mjs";

Hooks.once("init", () => {
  game.settings.register(MODULE_ID, "enabled", {
    name: "Enable Flight Plan",
    hint: "During combat, players' drags become movement plans that run on their turn.",
    scope: "world", config: true, type: Boolean, default: true,
    onChange: () => { renderPanel(); drawPlans(); }
  });
  game.settings.register(MODULE_ID, "gmProposals", {
    name: "GM can propose paths",
    hint: "When the GM plans a path for a player character, it is sent to that player to Accept, Edit or Decline instead of replacing their plan.",
    scope: "world", config: true, type: Boolean, default: true,
    onChange: () => renderPanel()
  });
  registerDragSetting();
  registerDismissSetting();
  registerFeatureSettings(() => renderPanel());
  game.keybindings.register(MODULE_ID, "toggleBar", {
    name: "Show or hide the Flight Plan bar",
    editable: [{ key: "KeyF", modifiers: ["Shift"] }],
    // Key handlers must answer synchronously, so they can't use the async guard.
    onDown: () => {
      try { return onToggleKey(); } catch (err) { log().error("toggle bar key", err); return false; }
    }
  });
  // Register card hooks early so cards rendered while the world loads get their buttons.
  registerCardHooks();
  registerButtons();
  registerFeatureButtons();
});

// Table Rules sets its api in "init", so house rules are registered in "setup".
Hooks.once("setup", () => log().guard("setup", registerHouseRules));

Hooks.once("ready", () => log().guard("ready", () => {
  log().info("ready", { gm: game.user.isGM });
  game.socket.on(CHANNEL, msg => log().guard("socket", () => onSocket(msg)));
  setLocalHandler(msg => log().guard("local message", () => onSocket(msg)));
  record("ready", { gm: game.user.isGM });
  renderPanel();
  try {
    (game.modules.get("usedtp-logger")?.api ?? globalThis.UsedtpLogger)?.selfTest?.register(MODULE_ID, suite, { title: "Flight Plan" });
  } catch (err) { log().error("self-test register", err); }
}));

/* -------------------------------------------- */
/*  Hooks                                       */
/* -------------------------------------------- */

// preMoveToken must return false synchronously to stop the move, so it can't use the async guard.
Hooks.on("preMoveToken", (doc, movement) => {
  try { return onPreMoveToken(doc, movement); } catch (err) { log().error("preMoveToken", err, { token: doc?.uuid }); }
});
/** Run a hook handler through the logger: any error is logged and shown, never thrown into Foundry. */
const hook = (name, fn) => Hooks.on(name, (...args) => log().guard(name, () => fn(...args)));

registerFeatureHooks(() => renderPanel());
hook("dnd5e.postUseActivity", onActivityUsed);
hook("canvasReady", () => { drawPlans(); renderPanel(); });
hook("updateToken", (doc, change) => {
  if (doc.parent?.id !== canvas?.scene?.id) return;
  if (change.flags?.[MODULE_ID] !== undefined || "x" in change || "y" in change || "_movementHistory" in change) drawPlans();
  renderPanel();
  refreshPlanner();
});
hook("controlToken", () => renderPanel());
hook("updateCombat", () => { renderPanel(); drawPlans(); });
hook("deleteCombat", () => renderPanel());
hook("combatTurnChange", async (combat, prior, current) => {
  if (turnRestores(combat, prior, current)) await showBar();
  const t = combat.combatant?.token;
  const plan = t ? getPlan(t) : null;
  if (!plan) return;
  // "Run on my turn": the GM's browser starts the first leg as the turn begins.
  if (plan.armed && game.user.isActiveGM) {
    record("plan.autoRun", { token: t.uuid });
    await executePlan({ type: "submit", tokenUuid: t.uuid, waypoints: plan.legs[0].waypoints, fromPlan: true, planId: foundry.utils.randomID(), from: plan.by });
    return;
  }
  if (!plan.armed && t.isOwner && !game.user.isGM) {
    ui.notifications.info("Your turn. Your plan is ready: press Next on the Flight Plan bar.");
  }
});
hook("updateActor", () => renderPanel());

/* -------------------------------------------- */
/*  Socket                                      */
/* -------------------------------------------- */

async function onSocket(msg) {
  if (!msg?.type) return;
  // Messages for players
  if (msg.type === "notify") {
    const t = await fromUuid(msg.tokenUuid);
    if (!t || game.user.isGM || !t.isOwner) return;
    ui.notifications.info(msg.text);
    if (msg.openSheet) t.actor?.sheet?.render(true);
    return;
  }
  // Everything else is for the active GM
  if (!game.user.isActiveGM) return;
  if (await onFeatureMessage(msg)) return;
  switch (msg.type) {
    case "submit": return executePlan(msg);
    case "standUp": return standUp(msg);
    case "extraRequest": return onExtraRequest(msg);
    case "back": return onBack(msg);
    case "proposalReply": return onProposalReply(msg);
    case "disengage": return onDisengage(msg);
    case "log": return receiveLog(msg.entry);
  }
}

/** Stand up: costs half Speed and removes Prone (PHB, Prone condition). GM side. */
async function standUp(msg) {
  const t = await fromUuid(msg.tokenUuid);
  const user = game.users.get(msg.from);
  if (!t?.actor || (user && !t.testUserPermission(user, "OWNER"))) return;
  if (!t.actor.statuses.has("prone")) return;
  const cost = standUpCost(speedFor(t.actor, ["walk"]));
  if (cost === null) return ui.notifications.warn(`Flight Plan: ${label(t)} has Speed 0 and can't stand up.`);
  if (remainingFor(t, ["walk"]) < cost) return ui.notifications.warn(`Flight Plan: ${label(t)} doesn't have ${cost} ft left to stand up.`);
  await updateLedger(t, { extra: cost, note: `Stand up (${cost} ft)` });
  await t.actor.toggleStatusEffect("prone", { active: false });
  record("standUp", { token: t.uuid, cost });
}

/* -------------------------------------------- */
/*  Card buttons                                */
/* -------------------------------------------- */

function registerButtons() {
  const gmOnly = fn => async (...args) => {
    if (!game.user.isGM) return ui.notifications.warn("Flight Plan: only the GM can use this button.");
    return fn(...args);
  };
  handlers["fp-continue"] = gmOnly(m => resolvePause(m.getFlag(MODULE_ID, "planId"), "continue"));
  handlers["fp-stop"] = gmOnly(m => resolvePause(m.getFlag(MODULE_ID, "planId"), "stop"));
  handlers["fp-rollback"] = gmOnly(m => rollback(m.getFlag(MODULE_ID, "tokenUuid"), m.getFlag(MODULE_ID, "movementIds"), m.getFlag(MODULE_ID, "original"), m.getFlag(MODULE_ID, "laterLegs")));
  handlers["fp-reaction"] = gmOnly(async (m, button, root) => {
    const uuid = root.querySelector("select[data-fp=reaction]")?.value;
    const activity = uuid ? await fromUuid(uuid) : null;
    if (!activity) return ui.notifications.warn("Flight Plan: that reaction could not be found.");
    record("reaction.use", { activity: uuid, planId: m.getFlag(MODULE_ID, "planId") });
    await activity.use();
  });
  handlers["fp-disengage"] = gmOnly(async m => {
    const t = await fromUuid(m.getFlag(MODULE_ID, "tokenUuid"));
    if (t) await setDisengaged(t, true, "Nimble Escape");
    await markDone(m, "Disengage");
  });
  handlers["fp-hide"] = gmOnly(m => markDone(m, "Hide"));
  handlers["fp-extra-yes"] = gmOnly(m => approveExtra(m));
  handlers["fp-extra-no"] = gmOnly(m => denyExtra(m));
  handlers["fp-back-yes"] = gmOnly(async m => {
    const t = await fromUuid(m.getFlag(MODULE_ID, "tokenUuid"));
    if (t) await undoLastLeg(t);
    await markDone(m, "Undo allowed");
  });
  handlers["fp-back-no"] = gmOnly(async m => {
    const t = await fromUuid(m.getFlag(MODULE_ID, "tokenUuid"));
    if (t) game.socket.emit(CHANNEL, { type: "notify", tokenUuid: t.uuid, text: "The GM kept your last move." });
    await markDone(m, "Undo refused");
  });
  handlers["fp-grant"] = gmOnly(async (m, button) => {
    const pc = await fromUuid(button.dataset.value);
    const npc = await fromUuid(m.getFlag(MODULE_ID, "npc"));
    if (!pc) return;
    if (reactionUsed(pc)) return ui.notifications.warn(`Flight Plan: ${label(pc)} has already used their Reaction.`);
    const blocked = cantOpportunityAttack(pc);
    if (blocked) return ui.notifications.warn(`Flight Plan: ${label(pc)}: ${blocked}.`);
    await markReaction(pc, "Opportunity Attack");
    game.socket.emit(CHANNEL, {
      type: "notify", tokenUuid: pc.uuid, openSheet: true,
      text: `Opportunity Attack: ${label(npc)} left your reach. Make one melee attack with your Reaction.`
    });
    record("npc.granted", { pc: pc.uuid, npc: npc?.uuid });
    ui.notifications.info(`Flight Plan: Opportunity Attack granted to ${label(pc)}.`);
  });
}

// Write the buffered movement log now (e.g. before closing the world), from the console.
globalThis.FlightPlan = { flush, version: () => game.modules.get(MODULE_ID)?.version };
