/**
 * Wiring for Reaction tracking, check cards, GM overrides and house rules.
 * Kept in one place so main.mjs and a pre-release dry run connect the same things.
 */
import { chooseForArea, letPass, registerSpellAreaHooks } from "./spell-areas.mjs";
import { registerSizeHooks } from "./size.mjs";
import { deleted } from "./compat.mjs";
import { addShowControls, onCombatantCreated } from "./show.mjs";
import { FAMILIAR_SIGHT_CHOICES } from "./familiar-sight-core.mjs";
import { clearLook } from "./familiar-sight.mjs";
import { log } from "./diag.mjs";
import { acting } from "./copy.mjs";
import { cloakTurnEnd, hasSurge, onClassFeatureMessage, openSurgeMenu, onTurnStartFeatures, registerClassButtons, registerClassHooks, returnGone } from "./class-features.mjs";
import { onBookAttack, onBookEffect, onBookEffectGone, onBookHp, onBookMessage, onBookMove, onBookPreHp, onBookTurnEnd, onBookUse, openReverseGravity, registerBookButtons } from "./book-moves.mjs";
import { addBarButton } from "./tracker-button.mjs";
import { keepAloft, onDismountMessage, onInfluenceMessage, onMountDashMessage, onMountEffect, onMountCombatStart, onMountForced, onMountMessage, onMountMove, onTokenGone, onTokenHud, registerMountButtons } from "./mounts.mjs";
import { onUrgeMessage, registerExploreButtons } from "./explore.mjs";
import { registerLeapButtons } from "./leaps.mjs";
import { afterForced, swapBlink } from "./forced.mjs";
import { dropLinked } from "./spaces.mjs";
import { isSkipped, skipEntry, turnGroup } from "./companions.mjs";
import { MODULE_ID } from "./movement-log.mjs";
import { gmOnly, handlers, markAllowed } from "./cards.mjs";
import { onRouteRequest, onRouteWithdraw } from "./approval.mjs";
import { activeCombat, label, remainingFor, speedFor, updateLedger } from "./tokens.mjs";
import { standCostOf, onJumpActivity, onJumpBoost } from "./jump.mjs";
import { record } from "./movement-log.mjs";
import { answerCommand, answerTerror, onTerrorMessage, answerWhispers, completeSuggestion, endEffect, onCommandMessage, onCompelActivity, onCompelSpell, onDirectionMessage, onEffectGone, onSaveRoll, onTurnChangeCompel, onTurnStartCompel, pickDirection, setSuggestion } from "./compel.mjs";
import { descend, descendButton, dropNow, intoWater, onFallingEffect } from "./falls.mjs";
import { askFearSource, pickFearSource } from "./fear.mjs";
import { onTurnEndSpaces, undoProne } from "./spaces.mjs";
import { clearReaction, markTracker, onAttackRoll, onReactionActivity, onReactionMessage } from "./reaction.mjs";
import { markPlans, onPlanChange } from "./plan-mark.mjs";
import { gravity, surge, answerAllow, clearOverride, onAllowRequest, onOtherMove, setOverride, getOverride } from "./override.mjs";
import { accept, applyAccept, applyCheckOption, applyResult, decide, onRestCompleted, resolveNow, rollCheck, setMode, useOption } from "./checks.mjs";
import { applyAlacrity, chooseDesignated, confirmHit, expireEffects, onAuraActivity, onAuraMessage, onHitMessage, onHitRoll, clearEffects } from "./blocks.mjs";
import { executePlan, isBusy, resolvePause, running } from "./execute.mjs";
import { getPlan } from "./plan.mjs";
import { onMoveToken } from "./npc-oa.mjs";
import { allowForced, answerPlate, answerStandOne, onForcedMessage, onPlateMessage, onStandOneMessage } from "./forced.mjs";
import { allowHide, keepHidden, markFound, markNotFound, onHiddenMove, onHideAttack, onHideAttackRoll, onHideCast, onHideMessage, onHideNoise, onHideSearch, onHideSearchMessage, refuseHide, spotFound, spotStays } from "./hide.mjs";
import { allowSkipped } from "./oa-skip.mjs";
import { markDone } from "./requests.mjs";
import { ensureHaltStatus, guardButton, guardSkipButton, haltBackButton, haltButton, liftHalt, onStrikeMessage, onStrikeMove, onStrikeRoll, strikeButton } from "./strikes.mjs";
import { allowTeleport, blink, bringButton, bringDoneButton, onBringMessage, onDnd5ePostTeleport, onDnd5eTeleport, onRefused, onTeleportCost, onTeleported } from "./teleport.mjs";
import { clearStale, onExtraActivity, onExtraAttack, onExtraMessage, onReadyMessage, onReadiedMessage, onLetGoReadied, onSkipMessage, planExtra, requestReadied, skipButton, allowExtraButton, allyButton, onTurnStartReady, onReadyConcentrationEnd, registerReadyQuery } from "./extra.mjs";
import { answerCard, onWallAsk } from "./walls.mjs";
import { refreshPlanner } from "./planner.mjs";
import { DIAGONAL_CHOICES, onCoreDiagonals, onDiagonalRow, onDiagonalSwitch } from "./diagonals.mjs";
import { featherButton, onChargeAttack, onChargeMessage, onDashActivity, onDashMessage, onUndashMessage, onFeatherMessage, onHasteEnd, onLevitateEnd, onStepActivity, onStepMessage, onWaterWalk, carryButton, clearCarries } from "./spells.mjs";
import { checkWorld, dataFixButton, dataLeaveButton, onItemAdded } from "./data-check.mjs";
import { checkHolds, onDragMessage, onEscapeArtist, onEscapeMessage, onHoldActivity, onHoldEffect, onHoldMove, onLetGoMessage, onSlipMessage, registerHoldButtons } from "./grapple.mjs";

const DESCENT_CHOICES = { notFall: "Not a fall (default)", fall: "A fall" };
const RUNUP_CHOICES = { walk: "Walking only (default)", walkOrCrawl: "Walking or crawling" };

const PRONE_CHOICES = { standFirst: "Stand up first (default)", allowed: "Allowed" };
const FRIGHT_TP_CHOICES = { block: "Block (default)", allow: "Allow" };
const HASTE_CHOICES = { manual: "The GM applies it (default)", auto: "Apply Lethargy automatically" };
const DISMOUNT_CHOICES = { ownTurns: "Keeps the new Initiative and takes turns (default)", nextRound: "No turn until the next round" };

const PAM_CHOICES = {
  raw: "Any entry into reach (default)",
  ownMove: "Only the creature's own movement",
  noTeleport: "Own and forced movement, never teleport"
};

export function registerFeatureSettings(rerender = () => {}) {
  const add = (key, data) => {
    if (game.settings.settings?.has?.(`${MODULE_ID}.${key}`)) return;
    game.settings.register(MODULE_ID, key, data);
  };
  add("selfTestEveryPart", {
    name: "Self-test: run every part next time",
    hint: "The run after a release leaves out parts that rarely change. Tick this and the next self-test run (after an update, or from usedtp Logger's run macro) takes every part; it unticks itself when that run starts.",
    scope: "world", config: true, type: Boolean, default: false
  });
  add("trackReactions", {
    name: "Track Reactions",
    hint: "One Reaction per round (2024 PHB). A creature that used its Reaction is not offered an Opportunity Attack until its next turn.",
    scope: "world", config: true, type: Boolean, default: true,
    onChange: () => { rerender(); ui.combat?.render?.(); }
  });
  add("trackerShow", {
    name: "Combat tracker: show a creature",
    hint: "How you open a creature's sheet and find it on the map from the combat tracker.",
    scope: "client", config: true, type: String, default: "icon", choices: { icon: "A Show icon on each row", name: "A click on the name" },
    onChange: () => ui.combat?.render?.()
  });
  add("numberSameNames", {
    name: "Number creatures with the same name",
    hint: "Creatures added to a combat with the same name get numbers (Goblin 1, Goblin 2) on the map and in the tracker.",
    scope: "world", config: true, type: Boolean, default: true
  });
  add("rollOptions", {
    name: "Check card roll options",
    hint: "Rerolls, added dice and set results on Flight Plan check cards (2024 PHB and DMG).",
    scope: "world", config: true, type: Boolean, default: true
  });
  add("movementEffects", {
    name: "Movement effects",
    hint: "Blocked Reactions and Opportunity Attacks, Speed effects, Spirit Guardians and Freedom of Movement.",
    scope: "world", config: true, type: Boolean, default: true,
    onChange: () => rerender()
  });
  add("areaSlow", {
    name: "Halved Speed inside an area during a move (house rule)",
    hint: "The PHB does not say. Halve: inside, movement left is half Speed minus feet moved. Double cost: each foot inside costs 1 extra.",
    scope: "world", config: !game.modules.get("table-rules")?.active, type: String, default: "halve",
    choices: { halve: "Halve (default)", doubleCost: "Each foot costs 1 extra" }
  });
  add("creatureSpaces", {
    name: "Moving around creatures (end in a space, Prone at turn end)",
    hint: "A move can't end in another creature's space. Ending a turn there makes the creature Prone (2024 PHB).",
    scope: "world", config: true, type: Boolean, default: true,
    onChange: () => rerender()
  });
  add("grapple", {
    name: "Grapple escape and dragging",
    hint: "Escape checks, Let go, ending a grapple by distance or Incapacitated, dragging and carrying (2024 PHB).",
    scope: "world", config: true, type: Boolean, default: true,
    onChange: () => rerender()
  });
  add("hide", {
    name: "Hide checks and hidden movement",
    hint: "The Hide action, what ends it, finding, and moving into an enemy's sight. Also: an Opportunity Attack needs sight of the creature, tested with walls, light and Darkvision (2024 PHB). Off: none of this, though a Blinded attacker or an Invisible mover still gets no Opportunity Attack.",
    scope: "world", config: true, type: Boolean, default: true,
    onChange: () => rerender()
  });
  add("sentinel", {
    name: "Sentinel: Guardian and Halt",
    hint: "Offers the Opportunity Attack when a creature within 5 ft Disengages or hits someone else. A Sentinel's Opportunity Attack that hits sets Speed 0 for the turn (2024 PHB).",
    scope: "world", config: true, type: Boolean, default: true
  });
  add("polearmMaster", {
    name: "Polearm Master: Reactive Strike",
    hint: "Pauses a move that enters the reach of a creature with the feat holding a Quarterstaff, Spear, or Heavy Reach weapon (2024 PHB).",
    scope: "world", config: true, type: Boolean, default: true
  });
  add("pamTrigger", {
    name: "Polearm Master: what triggers Reactive Strike (house rule)",
    hint: "The PHB: any entry into reach.",
    scope: "world", config: !game.modules.get("table-rules")?.active, type: String, default: "raw", choices: PAM_CHOICES
  });
  add("jumping", {
    name: "Jump limits and landing checks",
    hint: "Long and High Jump distances, running start, and the Acrobatics check on a landing in Difficult Terrain (2024 PHB).",
    scope: "world", config: true, type: Boolean, default: true,
    onChange: () => rerender()
  });
  add("highJumpDescent", {
    name: "Coming down from a High Jump with no ledge (house rule)",
    hint: "The PHB does not say. Default: not a fall.",
    scope: "world", config: !game.modules.get("table-rules")?.active, type: String, default: "notFall", choices: DESCENT_CHOICES
  });
  add("highJumpRunUp", {
    name: "High Jump running start on foot (house rule)",
    hint: "The PHB: 10 feet on foot. It does not say whether crawling counts.",
    scope: "world", config: !game.modules.get("table-rules")?.active, type: String, default: "walk", choices: RUNUP_CHOICES
  });
  add("teleport", {
    name: "Teleport range, sight and passengers",
    hint: "Checks range, sight and the landing space, and brings willing creatures (2024 PHB). Teleporting never uses movement, whether this is on or off.",
    scope: "world", config: true, type: Boolean, default: true,
    onChange: () => rerender()
  });
  add("featureMoves", {
    name: "Extra moves and movement traits from features",
    hint: "Extra moves (Withdraw, Tactical Shift and the like), Ready move, Dash traits, Feather Fall, Water Walk, Levitate, Gust of Wind (2024 PHB).",
    scope: "world", config: true, type: Boolean, default: true,
    onChange: () => rerender()
  });
  add("companions", {
    name: "Companions (familiars, steeds, beasts)",
    hint: "Familiars, steeds, beast companions and summoned creatures take their turns as the 2024 PHB says.",
    scope: "world", config: true, type: Boolean, default: true,
    onChange: () => rerender()
  });
  add("mounts", {
    name: "Mounts",
    hint: "Mounting, dismounting, controlled and independent mounts, Influence and falling off (2024 PHB).",
    scope: "world", config: true, type: Boolean, default: true,
    onChange: () => rerender()
  });
  add("wallCrossing", {
    name: "Crossing walls: ask the GM what is beyond (climb, swim, terrain, drop)",
    hint: "A wall may be a cliff or a water's edge. The GM answers once per wall chain and side. Off: walls just block.",
    scope: "world", config: true, type: Boolean, default: true,
    onChange: () => rerender()
  });
  add("proneMount", {
    name: "Mounting while Prone (house rule)",
    hint: "Default: stand up first.",
    scope: "world", config: !game.modules.get("table-rules")?.active, type: String, default: "standFirst", choices: PRONE_CHOICES
  });
  add("multiRider", {
    name: "More than one rider per mount (house rule)",
    hint: "A Carpet of Flying allows several either way.",
    scope: "world", config: !game.modules.get("table-rules")?.active, type: Boolean, default: false
  });
  add("mountAfterDismount", {
    name: "A controlled mount after its rider dismounts (house rule)",
    hint: "The PHB does not say.",
    scope: "world", config: !game.modules.get("table-rules")?.active, type: String, default: "ownTurns", choices: DISMOUNT_CHOICES
  });
  add("choiceAllies", {
    name: "Allies step for spells where you choose who is affected (house rule)",
    hint: "Sleep and the like. Off: the AoE plan skips the Allies step, since you choose who is affected. On: all five steps.",
    scope: "world", config: !game.modules.get("table-rules")?.active, type: Boolean, default: false,
    onChange: () => rerender()
  });
  add("flanking", {
    name: "Flanking (house rule)",
    hint: "You and an ally on opposite sides of a foe have Advantage on melee attacks against it (the 2014 DMG optional rule). Flight Plan marks the flanking squares.",
    scope: "world", config: !game.modules.get("table-rules")?.active, type: Boolean, default: false,
    onChange: () => rerender()
  });
  add("familiarSight", {
    name: "Seeing through a familiar's eyes (house rule)",
    hint: "Spells that need a creature you can see may use what your familiar sees. A clear path from you is still needed. Starts on, with Allow house rules.",
    scope: "world", config: !game.modules.get("table-rules")?.active, type: String, default: "both", choices: FAMILIAR_SIGHT_CHOICES,
    onChange: () => rerender()
  });
  add("frightenedTeleport", {
    name: "Frightened: teleport toward the source (house rule)",
    hint: "Default: a Frightened creature can't teleport closer to the source of its fear.",
    scope: "world", config: !game.modules.get("table-rules")?.active, type: String, default: "block", choices: FRIGHT_TP_CHOICES
  });
  add("hasteLethargy", {
    name: "Haste: apply Lethargy when Haste ends (house rule)",
    hint: "Auto: when a Haste spell ends, the target is Incapacitated with Speed 0 until the end of its next turn. A Potion of Speed never causes it.",
    scope: "world", config: !game.modules.get("table-rules")?.active, type: String, default: "manual", choices: HASTE_CHOICES
  });
  add("diagonals", {
    name: "Diagonal movement (house rule)",
    hint: "Sets Foundry's grid diagonal rule. As set in Foundry: Flight Plan leaves it alone.",
    scope: "world", config: !game.modules.get("table-rules")?.active, type: String, default: "foundry", choices: DIAGONAL_CHOICES,
    onChange: () => log().guard("diagonal row", onDiagonalRow)
  });
  add("homebrew", {
    name: "Allow house rules (homebrew)",
    hint: "Off: every Flight Plan house rule acts at its default.",
    scope: "world", config: !game.modules.get("table-rules")?.active, type: Boolean, default: false,
    onChange: () => log().guard("diagonal switch", onDiagonalSwitch)
  });
}

/** Table Rules shows every module's house rules in one window. */
export function registerHouseRules() {
  const hub = game.modules.get("table-rules");
  if (hub?.active) hub.api?.register(MODULE_ID, {
    title: "Flight Plan", allowKey: "homebrew",
    rules: [{
      key: "unseenHearing", type: "choice", label: "Hearing a creature you can't see",
      hint: "Vicious Mockery on a creature out of sight.", phb: "PHB: see or hear it. Flight Plan: heard unless hidden or in Silence.",
      choices: { notHidden: "Works unless the creature is hidden (default)", gm: "The GM decides each time" }
    }, {
      key: "diagonals", type: "choice", label: "Diagonal movement",
      hint: "Sets Foundry's grid diagonal rule. With house rules switched off, a 5 and 10 set here goes back to 5 ft.",
      phb: "PHB 2024: every diagonal square is 5 ft. DMG p47 optional rule: alternate 5 and 10.", choices: DIAGONAL_CHOICES
    }, {
      key: "areaSlow", type: "choice", label: "Halved Speed inside an area during a move",
      hint: "Spirit Guardians and similar.", phb: "PHB: does not say. Flight Plan halves.",
      choices: { halve: "Halve (default)", doubleCost: "Each foot costs 1 extra" }
    }, {
      key: "pamTrigger", type: "choice", label: "Polearm Master: what triggers Reactive Strike",
      hint: "Reactive Strike is not an Opportunity Attack.", phb: "PHB: a creature that enters your reach.",
      choices: PAM_CHOICES
    }, {
      key: "highJumpDescent", type: "choice", label: "Coming down from a High Jump with no ledge",
      phb: "PHB: does not say. Flight Plan: not a fall.", choices: DESCENT_CHOICES
    }, {
      key: "highJumpRunUp", type: "choice", label: "High Jump running start on foot",
      phb: "PHB: 10 feet on foot. Flight Plan: walking only.", choices: RUNUP_CHOICES
    }, {
      key: "proneMount", type: "choice", label: "Mounting while Prone",
      phb: "PHB: does not say. Flight Plan: stand up first.", choices: PRONE_CHOICES
    }, {
      key: "multiRider", type: "boolean", label: "More than one rider per mount",
      phb: "PHB: one rider is assumed."
    }, {
      key: "mountAfterDismount", type: "choice", label: "A controlled mount after its rider dismounts",
      phb: "PHB: does not say. Flight Plan: it takes its own turns.", choices: DISMOUNT_CHOICES
    }, {
      key: "choiceAllies", type: "boolean", label: "Allies step for spells where you choose who is affected",
      hint: "Sleep and the like. Off: the AoE plan skips the step.", phb: "PHB: you choose the creatures affected."
    }, {
      key: "flanking", type: "boolean", label: "Flanking",
      hint: "You and an ally on opposite sides of a foe have Advantage on melee attacks against it.", phb: "PHB 2024: no flanking rule (2014 DMG optional rule)."
    }, {
      key: "familiarSight", type: "choice", label: "Seeing through a familiar's eyes",
      hint: "Spells that need a creature you can see may use what your familiar sees. A clear path from you is still needed.",
      phb: "PHB 2024: Find Familiar lets you see through its eyes; it does not say this counts for spells. Rules as written: off.", choices: FAMILIAR_SIGHT_CHOICES
    }, {
      key: "frightenedTeleport", type: "choice", label: "Frightened: teleport toward the source",
      hint: "Walking closer stays blocked.", phb: "PHB 2024: a Frightened creature can't willingly move closer. Flight Plan: a teleport is blocked too.", choices: FRIGHT_TP_CHOICES
    }, {
      key: "hasteLethargy", type: "choice", label: "Haste: apply Lethargy when Haste ends",
      hint: "A Potion of Speed never causes it.", phb: "PHB 2024: the target is Incapacitated with Speed 0 until the end of its next turn. Flight Plan: the GM applies it.", choices: HASTE_CHOICES
    }]
  });
}

/** Flags that end with the combat. */
const COMBAT_FLAGS = ["noBranches", "compelled", "proneChoice", "slowFall", "drag", "extraMove", "ready", "straight", "stepCarry", "wallOnce"];

/** Remove these flags from these tokens: one updateEmbeddedDocuments per scene, only for tokens that have one. */
export async function dropFlags(tokens, keys) {
  const byScene = new Map();
  for (const t of tokens) {
    const gone = keys.filter(k => t.getFlag(MODULE_ID, k));
    if (!gone.length) continue;
    const change = { _id: t.id };
    for (const k of gone) change[`flags.${MODULE_ID}.${k}`] = deleted();
    if (!byScene.has(t.parent)) byScene.set(t.parent, []);
    byScene.get(t.parent).push([t, change, gone]);
  }
  for (const [scene, rows] of byScene) {
    if (typeof scene?.updateEmbeddedDocuments === "function") await scene.updateEmbeddedDocuments("Token", rows.map(r => r[1]));
    else for (const [t, , gone] of rows) for (const k of gone) await t.unsetFlag(MODULE_ID, k);
  }
}

/** Module messages handled here, by type. Built on call: these handlers come from modules in an import cycle. */
const featureMessages = () => ({
    standUp: onStandUp, dropProne: onDropProne, compelSpell: onCompelSpell, command: onCommandMessage, direction: onDirectionMessage,
    reaction: onReactionMessage, allowRequest: onAllowRequest, checkResult: applyResult,
    checkOption: applyCheckOption, checkAccept: applyAccept, hit: onHitMessage, aura: onAuraMessage,
    forced: onForcedMessage, plate: onPlateMessage, standone: onStandOneMessage, terror: onTerrorMessage, escape: onEscapeMessage, slip: onSlipMessage, letGo: onLetGoMessage,
    drag: onDragMessage, escapeArtist: onEscapeArtist,
    strike: onStrikeMessage, jumpBoost: onJumpBoost, wallAsk: onWallAsk,
    teleported: onTeleported, teleportBring: onBringMessage, teleportRefused: onRefused, teleportCost: onTeleportCost,
    extraOffer: onExtraMessage, extraSkip: onSkipMessage, ready: onReadyMessage, readied: onReadiedMessage, letGoReadied: onLetGoReadied,
    routeRequest: onRouteRequest, routeWithdraw: onRouteWithdraw, undash: onUndashMessage,
    dash: onDashMessage, feather: onFeatherMessage, charge: onChargeMessage, stepWind: onStepMessage,
    classFeature: onClassFeatureMessage, bookMove: onBookMessage, mount: onMountMessage, dismount: onDismountMessage, influence: onInfluenceMessage, urge: onUrgeMessage, mountDash: onMountDashMessage,
    hide: onHideMessage, hideAttack: onHideAttack, hideNoise: onHideNoise, hideSearch: onHideSearchMessage
});

/** The types onFeatureMessage handles (gm-messages.mjs refuses any other). */
export const featureMessageTypes = () => Object.keys(featureMessages());

/** Module messages handled here. Called on the active GM only. Returns true when handled. */
export function onFeatureMessage(msg) {
  const fn = Object.hasOwn(featureMessages(), msg.type) ? featureMessages()[msg.type] : null;
  if (!fn) return false;
  return Promise.resolve(fn(msg)).then(() => true);
}

/** "Allow anyway" on the Movement ran out card: run the rest of that path now. */
async function allowOverSpeed(message) {
  const tokenDoc = await fromUuid(message.getFlag(MODULE_ID, "tokenUuid"));
  const plan = tokenDoc ? getPlan(tokenDoc) : null;
  if (!plan) return ui.notifications.warn("Flight Plan: there is no saved path left to run.");
  await setOverride(tokenDoc, { allow: true }, { card: message.id });
  await markAllowed(message, ["fp-allow"], "GM: allowed");
  await executePlan({ type: "submit", tokenUuid: tokenDoc.uuid, waypoints: plan.legs[0].waypoints, fromPlan: true, planId: foundry.utils.randomID(), from: game.user.id });
}

/** "Allow anyway" on a Halt: lift it, and let a move that waits go on. */
export async function allowUnhalt(message, button) {
  const target = await fromUuid(JSON.parse(button.dataset.value).target);
  if (target) await liftHalt(target);
  await markAllowed(message, ["fp-unhalt", "fp-halt-back"], "GM: Halt lifted.");
  const planId = message.getFlag(MODULE_ID, "planId");
  if (planId && running.has(planId)) resolvePause(planId, "continue");
}

/** May this sender act for the token? Messages from this browser carry no sender. */
async function ownToken(msg) {
  const t = await fromUuid(msg.tokenUuid);
  const user = game.users.get(msg.from);
  return !t?.actor || (user && !user.isGM && !t.testUserPermission(user, "OWNER")) ? null : t;
}

/** Stand up: costs half Speed and removes Prone (PHB, Prone condition). GM side. */
export async function onStandUp(msg) {
  const t = await ownToken(msg);
  if (!t?.actor.statuses.has("prone")) return;
  const cost = standCostOf(t.actor);
  if (cost === null) return ui.notifications.warn(`Flight Plan: ${label(t)} can't stand up (Speed 0, or Hideous Laughter).`);
  if (remainingFor(t, ["walk"]) < cost) return ui.notifications.warn(`Flight Plan: ${label(t)} doesn't have ${cost} ft left to stand up.`);
  await updateLedger(t, { extra: cost, note: `Stand up (${cost} ft)` });
  await t.actor.toggleStatusEffect("prone", { active: false });
  record("standUp", { token: t.uuid, cost });
}

/** Drop prone: free, not at Speed 0. GM side. */
export async function onDropProne(msg) {
  const t = await ownToken(msg);
  if (!t || t.actor.statuses.has("prone")) return;
  if (!speedFor(t.actor, ["walk"])) return ui.notifications.warn(`Flight Plan: ${label(t)} has Speed 0 and can't drop Prone.`);
  await t.actor.toggleStatusEffect("prone", { active: true });
  record("dropProne", { token: t.uuid });
}

/** Answer an In sight card, and let a movement that waits for it go on. */
export async function answerSpot(message, answer) {
  await answer(message);
  const planId = message.getFlag(MODULE_ID, "planId");
  if (planId && running.has(planId)) resolvePause(planId, "continue");
}

export function registerFeatureButtons() {
  registerClassButtons();
  registerBookButtons();
  handlers["fp-allow"] = gmOnly(m => allowOverSpeed(m));
  handlers["fp-data-fix"] = gmOnly(m => dataFixButton(m));
  handlers["fp-data-leave"] = gmOnly(m => dataLeaveButton(m));
  handlers["fp-wall-answer"] = gmOnly(m => answerCard(m));
  handlers["fp-allow-yes"] = gmOnly(m => answerAllow(m, true));
  handlers["fp-allow-no"] = gmOnly(m => answerAllow(m, false));
  handlers["fp-check-roll"] = (m, button, root, event) => rollCheck(m, { event });
  handlers["fp-check-option"] = (m, button) => useOption(m, ...button.dataset.value.split("|"));
  handlers["fp-check-accept"] = m => accept(m);
  handlers["fp-check-resolve"] = gmOnly(m => resolveNow(m));
  handlers["fp-hit"] = gmOnly(m => confirmHit(m));
  handlers["fp-area-choose"] = gmOnly(m => chooseForArea(m));
  handlers["fp-barrier-pass"] = gmOnly(m => letPass(m));
  handlers["fp-aura"] = gmOnly(async m => {
    const t = await fromUuid(m.getFlag(MODULE_ID, "tokenUuid"));
    if (t) await chooseDesignated(t);
  });
  handlers["fp-check-adv"] = gmOnly(m => setMode(m, "advantage"));
  handlers["fp-check-dis"] = gmOnly(m => setMode(m, "disadvantage"));
  handlers["fp-check-success"] = gmOnly(m => decide(m, true));
  handlers["fp-check-failure"] = gmOnly(m => decide(m, false));
  handlers["fp-unprone"] = gmOnly(m => undoProne(m));
  handlers["fp-fearsource"] = gmOnly((m, button) => pickFearSource(m, button));
  handlers["fp-direction"] = (m, button) => pickDirection(m, button);
  handlers["fp-command"] = (m, button) => answerCommand(m, button);
  handlers["fp-whispers"] = gmOnly((m, button) => answerWhispers(m, button));
  handlers["fp-suggest"] = gmOnly(m => setSuggestion(m));
  handlers["fp-suggest-done"] = gmOnly(m => completeSuggestion(m));
  handlers["fp-end-effect"] = gmOnly(m => endEffect(m));
  handlers["fp-drop"] = gmOnly(m => dropNow(m));
  handlers["fp-water"] = gmOnly((m, button) => intoWater(m, button));
  handlers["fp-descend"] = gmOnly(m => descendButton(m));
  handlers["fp-forced-yes"] = gmOnly(m => allowForced(m));
  handlers["fp-plate"] = (m, button) => answerPlate(m, button);
  handlers["fp-terror"] = (m, button) => answerTerror(m, button);
  handlers["fp-standone"] = (m, button) => answerStandOne(m, button);
  registerHoldButtons(handlers, gmOnly);
  registerMountButtons(gmOnly);
  registerExploreButtons(gmOnly);
  registerLeapButtons(gmOnly);
  // The Nimble Escape card.
  handlers["fp-hide"] = gmOnly(async m => {
    await onHideMessage({ tokenUuid: m.getFlag(MODULE_ID, "tokenUuid") });
    await markDone(m, "Hide");
  });
  handlers["fp-hide-ok"] = gmOnly(m => allowHide(m));
  handlers["fp-hide-no"] = gmOnly(m => refuseHide(m));
  handlers["fp-hide-keep"] = gmOnly(m => keepHidden(m));
  handlers["fp-found"] = gmOnly(m => markFound(m));
  handlers["fp-notfound"] = gmOnly(m => markNotFound(m));
  handlers["fp-spot-stays"] = gmOnly(m => answerSpot(m, spotStays));
  handlers["fp-spot-found"] = gmOnly(m => answerSpot(m, spotFound));
  handlers["fp-oa-anyway"] = gmOnly((m, button) => allowSkipped(button.dataset.value, m));
  handlers["fp-bring"] = (m, button) => bringButton(m, button);
  handlers["fp-bring-done"] = m => bringDoneButton(m);
  handlers["fp-tp-allow"] = gmOnly(m => allowTeleport(m));
  // Extra moves and spells.
  handlers["fp-x-plan"] = m => planExtra(m);
  handlers["fp-x-skip"] = m => skipButton(m);
  handlers["fp-x-allow"] = gmOnly(m => allowExtraButton(m));
  handlers["fp-x-ally"] = m => allyButton(m);
  handlers["fp-readied"] = async (m, button) => {
    const readier = button?.dataset?.value; // a pause card names who readied; its movement goes on afterwards
    const t = await fromUuid(readier || m.getFlag(MODULE_ID, "tokenUuid"));
    // Such a card's token is the creature that set the trigger off: what was readied aims at it.
    const target = readier ? m.getFlag(MODULE_ID, "tokenUuid") : undefined;
    if (t) requestReadied(t, readier && m.getFlag(MODULE_ID, "solo") ? m.getFlag(MODULE_ID, "planId") : null, target);
  };
  handlers["fp-feather"] = (m, button) => featherButton(m, button);
  handlers["fp-carry"] = (m, button) => carryButton(m, button);
  // Sentinel and Polearm Master.
  handlers["fp-guard"] = gmOnly(m => guardButton(m));
  handlers["fp-guard-skip"] = gmOnly(m => guardSkipButton(m));
  handlers["fp-strike"] = gmOnly((m, button) => strikeButton(m, button));
  handlers["fp-halt"] = gmOnly((m, button) => haltButton(m, button));
  handlers["fp-halt-back"] = gmOnly((m, button) => haltBackButton(m, button));
  handlers["fp-unhalt"] = gmOnly((m, button) => allowUnhalt(m, button));
}

export function registerFeatureHooks(rerender = () => {}) {
  ensureHaltStatus();
  // A hook that writes runs only in the acting copy (copy.mjs); one marked redraw runs in both, for the installed bar.
  const hook = (name, fn, options) => Hooks.on(name, (...args) => (options?.redraw || acting() ? log().guard(name, () => fn(...args), options) : undefined));
  const only = (name, fn) => Hooks.on(name, (...args) => (acting() ? fn(...args) : undefined));
  // Hot hooks that only redraw: an error is logged, with no "failed" notice each time.
  const QUIET = { notify: false };
  const REDRAW = { notify: false, redraw: true };
  registerReadyQuery();
  // Book data check: at the active GM's ready, and when an actor gets an item.
  hook("createItem", onItemAdded, QUIET);
  if (game.ready) log().guard("dataCheck", checkWorld, QUIET);
  else Hooks.once("ready", () => log().guard("dataCheck", checkWorld, QUIET));
  hook("dnd5e.postUseActivity", onReactionActivity);
  registerClassHooks(hook);
  hook("dnd5e.postUseActivity", onJumpActivity);
  hook("dnd5e.rollAttackV2", onAttackRoll);
  hook("dnd5e.rollAttackV2", onHitRoll);
  hook("dnd5e.rollAttackV2", onStrikeRoll);
  hook("dnd5e.postUseActivity", onAuraActivity);
  hook("dnd5e.postUseActivity", onCompelActivity);
  hook("dnd5e.rollSavingThrow", onSaveRoll);
  hook("dnd5e.restCompleted", onRestCompleted);
  hook("dnd5e.postUseActivity", onHoldActivity);
  hook("dnd5e.rollAttackV2", onHideAttackRoll);
  hook("dnd5e.postUseActivity", onHideCast);
  hook("dnd5e.rollSkillV2", onHideSearch);
  hook("dnd5e.postUseActivity", onExtraActivity);
  hook("dnd5e.postUseActivity", onDashActivity);
  hook("dnd5e.postUseActivity", onStepActivity);
  hook("dnd5e.rollAttackV2", onExtraAttack);
  hook("dnd5e.rollAttackV2", onChargeAttack);
  // dnd5e.teleport can cancel the move, so it must answer at once and can't use the async guard.
  only("dnd5e.teleport", (activity, plans) => onDnd5eTeleport(activity, plans));
  hook("dnd5e.postTeleport", onDnd5ePostTeleport);
  hook("createActiveEffect", async effect => {
    if (!game.user.isActiveGM) return;
    await onHoldEffect(effect);
    // A grappler that becomes Incapacitated lets go.
    if (effect.statuses?.size) await checkHolds();
  });
  hook("createActiveEffect", async effect => {
    if (!game.user.isActiveGM) return;
    await onFallingEffect(effect);
    await askFearSource(effect);
  });
  hook("deleteActiveEffect", async effect => { if (game.user.isActiveGM) await onEffectGone(effect); });
  hook("createActiveEffect", async effect => { if (game.user.isActiveGM) await onWaterWalk(effect); });
  // Mounts: a creature carried by its mount is not falling (must answer at once), and Prone may unseat a rider.
  only("preCreateActiveEffect", effect => keepAloft(effect));
  hook("createActiveEffect", onMountEffect);
  hook("deleteToken", onTokenGone);
  hook("renderTokenHUD", onTokenHud, REDRAW);
  afterForced.fn = onMountForced;
  swapBlink.fn = blink;
  surge.has = hasSurge;
  surge.open = openSurgeMenu;
  gravity.open = openReverseGravity;
  hook("dnd5e.postUseActivity", onBookUse);
  hook("dnd5e.rollAttackV2", onBookAttack);
  // Must answer at once: keeps the old Hit Points for the update hook.
  only("preUpdateActor", onBookPreHp);
  hook("updateActor", onBookHp, QUIET);
  hook("createActiveEffect", onBookEffect);
  hook("deleteActiveEffect", onBookEffectGone);
  hook("combatStart", onMountCombatStart);
  Hooks.on("dnd5e.determineOccupiedGridSpaceBlocking", dropLinked);
  Hooks.on("dnd5e.determineOccupiedGridSpaceDifficult", dropLinked);
  hook("deleteActiveEffect", async effect => { if (game.user.isActiveGM) { await onWaterWalk(effect); await onLevitateEnd(effect); await onHasteEnd(effect); await onReadyConcentrationEnd(effect); } });
  hook("renderCombatTracker", markTracker, REDRAW);
  // 0.47.0: a route icon beside each creature with a saved path; redrawn when a plan is saved or dropped.
  hook("renderCombatTracker", markPlans, REDRAW);
  hook("updateToken", onPlanChange, REDRAW);
  // 05 26.2 and 26.5: Show on the tracker, and numbers for creatures of one name.
  hook("renderCombatTracker", addShowControls, REDRAW);
  // 0.73.0: the winged d20 button in the tracker's header shows or hides this user's bar.
  hook("renderCombatTracker", addBarButton, REDRAW);
  hook("createCombatant", onCombatantCreated);
  // Foundry's diagonal rule: the first change creates the setting, later ones update it.
  const diagonals = async setting => { if (await onCoreDiagonals(setting)) { refreshPlanner(); rerender(); } };
  hook("createSetting", diagonals);
  hook("updateSetting", diagonals);
  // A wall answered or changed: reprice the path being drawn and the bar.
  hook("updateWall", () => { refreshPlanner(); rerender(); }, REDRAW);
  // The bar shows Hidden.
  hook("createActiveEffect", () => rerender(), REDRAW);
  hook("deleteActiveEffect", () => rerender(), REDRAW);
  // B83: goals read the creature's items (spells, weapons, gear), so the bar redraws when one is added, changed or removed.
  const onCreature = item => { if (item?.parent?.documentName === "Actor") rerender(); };
  for (const name of ["createItem", "updateItem", "deleteItem"]) hook(name, onCreature, REDRAW);
  hook("updateCombatant", () => rerender(), REDRAW);
  hook("combatTurnChange", async (combat, prior, current) => {
    if (!game.user.isActiveGM) return;
    // A renumbered turn is not a new turn.
    if (prior && current && prior.round === current.round && prior.combatantId === current.combatantId) return;
    // A companion that moves on its owner's turn has no turn of its own: its entry starts and ends nothing.
    const skipped = isSkipped(combat, combat.combatant);
    const group = turnGroup(combat, combat.combatant);
    if (prior?.combatantId && current?.combatantId) {
      await expireEffects(combat, prior, current);
      const before = Array.from(combat.combatants).find(c => c.id === prior.combatantId);
      for (const ended of turnGroup(combat, before)) { await cloakTurnEnd(ended); await onTurnEndSpaces(ended); await onBookTurnEnd(ended); }
      await returnGone(combat, prior, { current });
      await onTurnChangeCompel(combat, prior, current);
    }
    await clearStale(combat);
    await clearCarries(combat);
    for (const t of group) {
      const cb = Array.from(combat.combatants).find(c => c.token?.id === t.id) ?? combat.combatant;
      await clearReaction(cb);
      await clearLook(cb); // 05d 20.4: the look through a familiar's eyes ends at the caster's next turn
      // Core clears movement history only at a creature's own entry.
      if (cb.id !== combat.combatant.id) await cb.clearMovementHistory();
      await onTurnStartReady(t);
      await applyAlacrity(t);
      await descend(t);
      await onTurnStartCompel(t);
      await onTurnStartFeatures(t, cb, combat);
    }
    if (!skipped && !combat.combatant?.token) await clearReaction(combat.combatant);
    if (skipped) await skipEntry(combat, prior, current);
  });
  hook("moveToken", async (tokenDoc, movement, operation, user) => {
    const follow = log().guard("mount move", () => onMountMove(tokenDoc, movement, operation));
    // A rider carried along (or put down) did not move by itself.
    if (operation?.[MODULE_ID]?.mountFollow) return game.user.isActiveGM ? checkHolds() : follow;
    if (game.user.isActiveGM) await log().guard("manacle move", () => onBookMove(tokenDoc, movement));
    // Drag followers and end grapples the move broke. Not the work of the player's browser.
    const holds = game.user.isActiveGM ? log().guard("hold move", () => onHoldMove(tokenDoc, movement, operation)) : null;
    // Polearm Master, for moves Flight Plan did not run. Read the override before it is spent.
    const strikes = game.user.isActiveGM && !isBusy(tokenDoc.id)
      ? log().guard("reactive strike move", () => onStrikeMove(tokenDoc, movement, operation, { override: getOverride(tokenDoc) })) : null;
    // A creature moved for it (dragged, pushed, swapped) spends nothing and provokes no Opportunity Attack.
    if (operation?.[MODULE_ID]?.displaced) { await strikes; return holds; }
    if (!game.user.isActiveGM || !activeCombat(tokenDoc.parent)) return onMoveToken(tokenDoc, movement, operation, user);
    // The NPC check reads the override before it is spent.
    const npc = onMoveToken(tokenDoc, movement, operation, user);
    if (!isBusy(tokenDoc.id)) {
      await onHiddenMove(tokenDoc, movement);
      await onOtherMove(tokenDoc, movement);
    }
    await holds;
    await strikes;
    return npc;
  });
  hook("deleteCombat", async combat => {
    if (!game.user.isActiveGM) return;
    const tokens = Array.from(combat.combatants, cb => cb.token).filter(Boolean);
    await returnGone(combat, null, { all: true });
    // Each token's own clean-up in parallel, then the leftover flags in one write per scene (FP-4: was up to 9 a token).
    await Promise.all(tokens.map(async t => { await clearOverride(t); await clearEffects(t); }));
    await dropFlags(tokens, COMBAT_FLAGS);
  });
  // Last: tests and the hooks above keep their order.
  registerSpellAreaHooks(hook);
  registerSizeHooks(hook);
}
