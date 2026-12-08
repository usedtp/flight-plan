/**
 * Flight Plan: players draw a path, submit it on their turn, and the token walks it.
 * Movement is priced by dnd5e and Foundry, stops when movement runs out,
 * and pauses before each Opportunity Attack for the GM.
 */
import { log } from "./diag.mjs";
import { MODULE_ID, CHANNEL, record, receiveLog, flush, setLocalHandler } from "./movement-log.mjs";
import { onPreMoveToken, drawPlans, getPlan } from "./plan.mjs";
import { takeSnapshot } from "./most-used.mjs";
import { summaryFor } from "./goal-scene.mjs";
import { refreshPlanner } from "./planner.mjs";
import { executePlan, resolvePause, rollback } from "./execute.mjs";
import { gmOnly, handlers, registerCardHooks } from "./cards.mjs";
import { registerApprovalButtons, registerApprovalSetting, runArmed } from "./approval.mjs";
import { renderPanel, onToggleKey, showBar } from "./panel.mjs";
import { registerDismissSetting, turnRestores } from "./dismiss.mjs";
import { label } from "./tokens.mjs";
import { onProposalReply } from "./proposals.mjs";
import { suite } from "./selftest.mjs";
import { registerScenarios } from "./scenarios.mjs";
import { onActivityUsed, onDisengage, setDisengaged } from "./disengage.mjs";
import { onExtraRequest, onBack, markDone, registerRequestButtons } from "./requests.mjs";
import { registerDragSetting } from "./drag.mjs";
import { markReaction, reactionUsed } from "./reaction.mjs";
import { cantOpportunityAttack } from "./blocks.mjs";
import { forcedMove } from "./forced.mjs";
import { ensureHaltStatus, openStrike } from "./strikes.mjs";
import { checkFamiliarVision, registerCompanionHooks, turnGroup } from "./companions.mjs";
import { registerAreaHooks } from "./areas.mjs";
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
  registerApprovalSetting(() => renderPanel());
  ensureHaltStatus();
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
Hooks.once("setup", () => log().guard("setup", () => {
  registerHouseRules();
  // Public API: other modules move creatures with game.modules.get("flight-plan").api.forcedMove().
  const mod = game.modules.get(MODULE_ID);
  if (mod) mod.api = { forcedMove };
}));

Hooks.once("ready", () => log().guard("ready", () => {
  log().info("ready", { gm: game.user.isGM });
  game.socket.on(CHANNEL, msg => log().guard("socket", () => onSocket(msg)));
  setLocalHandler(msg => log().guard("local message", () => onSocket(msg)));
  record("ready", { gm: game.user.isGM });
  renderPanel();
  try {
    (game.modules.get("usedtp-logger")?.api ?? globalThis.UsedtpLogger)?.selfTest?.register(MODULE_ID, suite, { title: "Flight Plan" });
  } catch (err) { log().error("self-test register", err); }
  try { registerScenarios(); } catch (err) { log().error("scenario register", err); }
  checkFamiliarVision();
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
registerCompanionHooks();
registerAreaHooks();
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
  // A renumbered turn is not a new turn.
  if (prior && current && prior.round === current.round && prior.combatantId === current.combatantId) return;
  // The creature whose turn it is, then the companions that move on it.
  for (const t of turnGroup(combat, combat.combatant)) {
    // 18.11: the Most used row changes here, never mid-turn.
    if (game.user.isActiveGM && t.actor) await takeSnapshot(t.actor, summaryFor(t));
    const plan = getPlan(t);
    if (!plan) continue;
    // "Run on my turn": the GM's browser starts the first leg as the turn begins.
    // With route approval on, a player's plan is sent to the GM instead (17b.1).
    if (plan.armed && game.user.isActiveGM) {
      await runArmed(t, plan);
      continue;
    }
    if (!plan.armed && t.isOwner && !game.user.isGM) {
      ui.notifications.info(`${label(t)}'s turn. The plan is ready: press Next on the Flight Plan bar.`);
    }
  }
});
hook("updateActor", () => renderPanel());
// Waiting for you (17b.2) lists the open request cards: redraw the GM's bar when cards change.
const onCard = message => { if (game.user.isGM && message?.flags?.[MODULE_ID]?.kind) renderPanel(); };
hook("createChatMessage", onCard);
hook("updateChatMessage", onCard);
hook("deleteChatMessage", onCard);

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
    case "extraRequest": return onExtraRequest(msg);
    case "back": return onBack(msg);
    case "proposalReply": return onProposalReply(msg);
    case "disengage": return onDisengage(msg);
    case "log": return receiveLog(msg.entry);
  }
}

/* -------------------------------------------- */
/*  Card buttons                                */
/* -------------------------------------------- */

function registerButtons() {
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
  registerRequestButtons();
  registerApprovalButtons();
  handlers["fp-grant"] = gmOnly(async (m, button) => {
    const pc = await fromUuid(button.dataset.value);
    const npc = await fromUuid(m.getFlag(MODULE_ID, "npc"));
    if (!pc) return;
    if (reactionUsed(pc)) return ui.notifications.warn(`Flight Plan: ${label(pc)} has already used their Reaction.`);
    const blocked = cantOpportunityAttack(pc);
    if (blocked) return ui.notifications.warn(`Flight Plan: ${label(pc)}: ${blocked}.`);
    await markReaction(pc, "Opportunity Attack");
    openStrike(pc, npc, { messageId: m.id, back: m.getFlag(MODULE_ID, "back")?.find(b => b.pc === pc.uuid)?.pos ?? null });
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
