/**
 * Wiring for Reaction tracking, check cards, GM overrides and house rules.
 * Kept in one place so main.mjs and a pre-release dry run connect the same things.
 */
import { log } from "./diag.mjs";
import { MODULE_ID } from "./movement-log.mjs";
import { handlers, markAllowed } from "./cards.mjs";
import { activeCombat } from "./tokens.mjs";
import { clearReaction, markTracker, onAttackRoll, onReactionActivity, onReactionMessage } from "./reaction.mjs";
import { answerAllow, clearOverride, onAllowRequest, onOtherMove, setOverride } from "./override.mjs";
import { accept, applyAccept, applyCheckOption, applyResult, decide, resolveNow, rollCheck, setMode, useOption } from "./checks.mjs";
import { applyAlacrity, chooseDesignated, confirmHit, expireEffects, onAuraActivity, onAuraMessage, onHitMessage, onHitRoll, clearEffects } from "./blocks.mjs";
import { executePlan, isBusy } from "./execute.mjs";
import { getPlan } from "./plan.mjs";
import { onMoveToken } from "./npc-oa.mjs";

export function registerFeatureSettings(rerender = () => {}) {
  const add = (key, data) => {
    if (game.settings.settings?.has?.(`${MODULE_ID}.${key}`)) return;
    game.settings.register(MODULE_ID, key, data);
  };
  add("trackReactions", {
    name: "Track Reactions",
    hint: "One Reaction per round (2024 PHB). A creature that used its Reaction is not offered an Opportunity Attack until its next turn.",
    scope: "world", config: true, type: Boolean, default: true,
    onChange: () => { rerender(); ui.combat?.render?.(); }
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
  add("homebrew", {
    name: "Allow house rules (homebrew)",
    hint: "Off: every Flight Plan house rule acts at its default.",
    scope: "world", config: !game.modules.get("table-rules")?.active, type: Boolean, default: false
  });
}

/** Table Rules shows every module's house rules in one window. */
export function registerHouseRules() {
  const hub = game.modules.get("table-rules");
  if (hub?.active) hub.api?.register(MODULE_ID, {
    title: "Flight Plan", allowKey: "homebrew",
    rules: [{
      key: "areaSlow", type: "choice", label: "Halved Speed inside an area during a move",
      hint: "Spirit Guardians and similar.", phb: "PHB: does not say. Flight Plan halves.",
      choices: { halve: "Halve (default)", doubleCost: "Each foot costs 1 extra" }
    }]
  });
}

/** Module messages handled here. Called on the active GM only. Returns true when handled. */
export function onFeatureMessage(msg) {
  const fn = {
    reaction: onReactionMessage, allowRequest: onAllowRequest, checkResult: applyResult,
    checkOption: applyCheckOption, checkAccept: applyAccept, hit: onHitMessage, aura: onAuraMessage
  }[msg.type];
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

export function registerFeatureButtons() {
  const gmOnly = fn => async (...args) => {
    if (!game.user.isGM) return ui.notifications.warn("Flight Plan: only the GM can use this button.");
    return fn(...args);
  };
  handlers["fp-allow"] = gmOnly(m => allowOverSpeed(m));
  handlers["fp-allow-yes"] = gmOnly(m => answerAllow(m, true));
  handlers["fp-allow-no"] = gmOnly(m => answerAllow(m, false));
  handlers["fp-check-roll"] = (m, button, root, event) => rollCheck(m, { event });
  handlers["fp-check-option"] = (m, button) => useOption(m, ...button.dataset.value.split("|"));
  handlers["fp-check-accept"] = m => accept(m);
  handlers["fp-check-resolve"] = gmOnly(m => resolveNow(m));
  handlers["fp-hit"] = gmOnly(m => confirmHit(m));
  handlers["fp-aura"] = gmOnly(async m => {
    const t = await fromUuid(m.getFlag(MODULE_ID, "tokenUuid"));
    if (t) await chooseDesignated(t);
  });
  handlers["fp-check-adv"] = gmOnly(m => setMode(m, "advantage"));
  handlers["fp-check-dis"] = gmOnly(m => setMode(m, "disadvantage"));
  handlers["fp-check-success"] = gmOnly(m => decide(m, true));
  handlers["fp-check-failure"] = gmOnly(m => decide(m, false));
}

export function registerFeatureHooks(rerender = () => {}) {
  const hook = (name, fn) => Hooks.on(name, (...args) => log().guard(name, () => fn(...args)));
  hook("dnd5e.postUseActivity", onReactionActivity);
  hook("dnd5e.rollAttackV2", onAttackRoll);
  hook("dnd5e.rollAttackV2", onHitRoll);
  hook("dnd5e.postUseActivity", onAuraActivity);
  hook("renderCombatTracker", markTracker);
  hook("updateCombatant", () => rerender());
  hook("combatTurnChange", async (combat, prior, current) => {
    if (!game.user.isActiveGM) return;
    // A renumbered turn is not a new turn.
    if (prior && current && prior.round === current.round && prior.combatantId === current.combatantId) return;
    await clearReaction(combat.combatant);
    if (prior?.combatantId && current?.combatantId) await expireEffects(combat, prior, current);
    if (combat.combatant?.token) await applyAlacrity(combat.combatant.token);
  });
  hook("moveToken", async (tokenDoc, movement, operation, user) => {
    if (!game.user.isActiveGM || !activeCombat(tokenDoc.parent)) return onMoveToken(tokenDoc, movement, operation, user);
    // The NPC check reads the override before it is spent.
    const npc = onMoveToken(tokenDoc, movement, operation, user);
    if (!isBusy(tokenDoc.id)) await onOtherMove(tokenDoc, movement);
    return npc;
  });
  hook("deleteCombat", async combat => {
    if (!game.user.isActiveGM) return;
    for (const cb of combat.combatants) {
      if (!cb.token) continue;
      await clearOverride(cb.token);
      await clearEffects(cb.token);
    }
  });
}
