/**
 * Flight Plan: players draw a path, submit it on their turn, and the token walks it.
 * Movement is priced by dnd5e and Foundry, stops when movement runs out,
 * and pauses before each Opportunity Attack for the GM.
 */
import { log } from "./diag.mjs";
import { acting } from "./copy.mjs";
import { MODULE_ID, record, receiveLog, flush, registerLogFlush } from "./movement-log.mjs";
import { knownTypes, notifyOwners, registerMessages, setLocalHandler } from "./gm-messages.mjs";
import { onPreMoveToken, drawPlans, getPlan } from "./plan.mjs";
import { takeSnapshot } from "./most-used.mjs";
import { summaryFor } from "./goal-scene.mjs";
import { refreshPlanner } from "./planner.mjs";
import { executePlan, resolvePause, rollback } from "./execute.mjs";
import { gmOnly, handlers, registerCardHooks } from "./cards.mjs";
import { registerApprovalButtons, registerApprovalSetting, runArmed } from "./approval.mjs";
import { renderPanel, onToggleKey, showBar } from "./panel.mjs";
import { markUsed, registerTurnHooks } from "./turn.mjs";
import { registerCoachHooks, registerCoachSettings } from "./coach.mjs";
import { onTraits, registerCreatureHooks, registerCreatureSettings } from "./creatures.mjs";
import { answerHear, onUnseenAttack, onUnseenDamage, onUnseenHear, registerUnseenHooks, rollUnseenDamage } from "./unseen.mjs";
import { registerDismissSetting, turnRestores } from "./dismiss.mjs";
import { registerBarButton } from "./tracker-button.mjs";
import { setOnCastLoaded } from "./cast-spells.mjs";
import { onObjectAttack, onObjectDamage, registerObjectHooks, rollObjectDamage } from "./objects.mjs";
import { label } from "./tokens.mjs";
import { onProposalReply } from "./proposals.mjs";
// Self-test and Test Bench code (about 7,000 lines) loads only when used: on a run, and for a GM with Test Bench (FP-8).
const suite = async (...args) => (await import("./selftest.mjs")).suite(...args);
const registerScenarios = async () => { if (game.user.isGM && game.modules.get("usedtp-testbench")?.active) return (await import("./scenarios.mjs")).registerScenarios(); return false; };
import { onActivityUsed, onDisengage, setDisengaged } from "./disengage.mjs";
import { onExtraRequest, onBack, markDone, registerRequestButtons } from "./requests.mjs";
import { registerDragSetting } from "./drag.mjs";
import { registerReadySettings } from "./ready-panel.mjs";
import { markReaction, reactionUsed } from "./reaction.mjs";
import { cantOpportunityAttack } from "./blocks.mjs";
import { forcedMove } from "./forced.mjs";
import { ensureHaltStatus, openStrike } from "./strikes.mjs";
import { checkFamiliarVision, registerCompanionHooks, turnGroup } from "./companions.mjs";
import { registerAreaHooks } from "./areas.mjs";
import { patchToken, resetView } from "./familiar-view.mjs";
import { featureMessageTypes, onFeatureMessage, registerFeatureButtons, registerFeatureHooks, registerFeatureSettings, registerHouseRules } from "./features.mjs";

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
  registerBarButton(); // 0.73.0: the winged d20 button in the combat tracker
  registerReadySettings(() => renderPanel());
  registerFeatureSettings(() => renderPanel());
  registerCoachSettings(() => renderPanel());
  registerCreatureSettings();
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
  // Public API: other modules move creatures with game.modules.get("flight-plan").api.forcedMove(), and say with
  // markUsed() that a creature spent its Action or Bonus Action with no use on the sheet.
  const mod = game.modules.get(MODULE_ID);
  if (mod) mod.api = { forcedMove, markUsed };
}));

Hooks.once("ready", () => log().guard("ready", () => {
  log().info("ready", { gm: game.user.isGM });
  knownTypes([...Object.keys(GM_MESSAGES), ...featureMessageTypes()]);
  registerMessages(msg => onGMMessage(msg), receiveLog);
  registerLogFlush();
  setLocalHandler(msg => log().guard("local message", () => onGMMessage(msg)));
  record("ready", { gm: game.user.isGM });
  setOnCastLoaded(() => { renderPanel(); refreshPlanner(); }); // a magic item's spell read from its compendium (cast-spells.mjs)
  renderPanel();
  try {
    (game.modules.get("usedtp-logger")?.api ?? globalThis.UsedtpLogger)?.selfTest?.register(MODULE_ID, suite, { title: "Flight Plan" });
  } catch (err) { log().error("self-test register", err); }
  registerScenarios().catch(err => log().error("scenario register", err));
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
const hook = (name, fn, options) => Hooks.on(name, (...args) => log().guard(name, () => fn(...args), options));
/** Hot hooks that only redraw: an error is logged, with no "failed" notice on every token update. */
const QUIET = { notify: false };

registerFeatureHooks(() => renderPanel());
registerCompanionHooks();
registerAreaHooks();
// A dry run registers its own: only the acting copy (copy.mjs).
hook("dnd5e.postUseActivity", (...args) => (acting() ? onActivityUsed(...args) : undefined));
hook("canvasReady", () => { resetView(); drawPlans(); renderPanel(); });
hook("drawToken", token => patchToken(token), QUIET);
hook("updateToken", (doc, change) => {
  if (doc.parent?.id !== canvas?.scene?.id) return;
  if (change.flags?.[MODULE_ID] !== undefined || "x" in change || "y" in change || "_movementHistory" in change) drawPlans();
  renderPanel();
  refreshPlanner();
}, QUIET);
hook("controlToken", () => renderPanel(), QUIET);
// 05 29.4 and 29.5: the turn row follows the rolls, what lands on the map and who is Prone.
registerTurnHooks(() => renderPanel());
// 05f 30: what is left, the sheet uses that count and the end-turn box.
registerCoachHooks(() => renderPanel());
// 05f 30.6 to 30.10: the creature list, its window and the damage traits seen.
registerCreatureHooks();
// 05f 30.12: attacks on a creature you can't see now.
registerUnseenHooks();
registerObjectHooks();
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
hook("updateActor", () => renderPanel(), QUIET);
// Waiting for you (17b.2) lists the open request cards: redraw the GM's bar when cards change.
const onCard = message => { if (game.user.isGM && message?.flags?.[MODULE_ID]?.kind) renderPanel(); };
hook("createChatMessage", onCard, QUIET);
hook("updateChatMessage", onCard, QUIET);
hook("deleteChatMessage", onCard, QUIET);

/* -------------------------------------------- */
/*  Socket                                      */
/* -------------------------------------------- */

/** Messages main.mjs handles itself; features.mjs handles the rest (featureMessageTypes). */
const GM_MESSAGES = {
  submit: msg => executePlan(msg), extraRequest: msg => onExtraRequest(msg), back: msg => onBack(msg),
  proposalReply: msg => onProposalReply(msg), disengage: msg => onDisengage(msg), traits: msg => onTraits(msg),
  unseenAttack: msg => onUnseenAttack(msg), unseenHear: msg => onUnseenHear(msg), unseenDamage: msg => onUnseenDamage(msg),
  objectAttack: msg => onObjectAttack(msg), objectDamage: msg => onObjectDamage(msg)
};

/**
 * A module message on the active GM. Reaches here only through gm-messages.mjs, which checked the sender
 * (mayAct) and set msg.from to the real sender, or from this browser (the active GM itself).
 */
async function onGMMessage(msg) {
  if (!msg?.type || !game.user.isActiveGM) return;
  if (await onFeatureMessage(msg)) return;
  if (Object.hasOwn(GM_MESSAGES, msg.type)) return GM_MESSAGES[msg.type](msg);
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
  handlers["fp-unseen-damage"] = m => rollUnseenDamage(m);
  handlers["fp-object-damage"] = m => rollObjectDamage(m);
  handlers["fp-hear-yes"] = gmOnly(m => answerHear(m, true));
  handlers["fp-hear-no"] = gmOnly(m => answerHear(m, false));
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
    notifyOwners(pc, `Opportunity Attack: ${label(npc)} left your reach. Make one melee attack with your Reaction.`, true);
    record("npc.granted", { pc: pc.uuid, npc: npc?.uuid });
    ui.notifications.info(`Flight Plan: Opportunity Attack granted to ${label(pc)}.`);
  });
}

// Write the buffered movement log now (e.g. before closing the world), from the console.
globalThis.FlightPlan = { flush, version: () => game.modules.get(MODULE_ID)?.version };
