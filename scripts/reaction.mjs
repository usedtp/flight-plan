/**
 * Reactions (2024 PHB): one per round; after taking one, none until the start of your next turn.
 * Stored on the combatant: flags.flight-plan.reaction = { used, round, what }. Cleared when its own turn starts.
 * Marked used by: a dnd5e activity with a Reaction activation, an attack roll made while its Opportunity Attack
 * card is open, the GM granting an Opportunity Attack, or the GM's Reaction button on the bar.
 */
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { activeCombat, label } from "./tokens.mjs";

export function trackingOn() {
  try { return game.settings.get(MODULE_ID, "trackReactions") !== false; } catch { return false; }
}

export function combatantOf(tokenDoc) {
  const c = activeCombat(tokenDoc?.parent);
  return c?.combatants.find(cb => cb.tokenId === tokenDoc.id) ?? null;
}

/** The used Reaction ({ used, round, what }), or null when it is free or tracking is off. */
export function reactionUsed(tokenDoc) {
  if (!trackingOn()) return null;
  const r = combatantOf(tokenDoc)?.getFlag?.(MODULE_ID, "reaction");
  return r?.used ? r : null;
}

/** GM side. */
export async function markReaction(tokenDoc, what) {
  if (!trackingOn()) return;
  const cb = combatantOf(tokenDoc);
  if (!cb) return;
  await cb.setFlag(MODULE_ID, "reaction", { used: true, round: activeCombat(tokenDoc.parent).round, what });
  record("reaction.used", { token: tokenDoc.uuid, what });
}

export async function clearReaction(cb) {
  if (cb?.getFlag?.(MODULE_ID, "reaction")) await cb.unsetFlag(MODULE_ID, "reaction");
}

/** The combatant token of an actor, preferring the one whose turn it is. */
function tokenOfActor(actor) {
  const c = activeCombat();
  if (!c || !actor) return null;
  const mine = c.combatants.filter(cb => cb.token && (cb.token.actor === actor || cb.token.actor?.uuid === actor.uuid));
  return (mine.find(cb => cb.id === c.combatant?.id) ?? mine[0])?.token ?? null;
}

/** dnd5e.postUseActivity, in the browser of whoever used it. */
export function onReactionActivity(activity) {
  if (!trackingOn() || activity?.activation?.type !== "reaction") return;
  const tokenDoc = tokenOfActor(activity.actor);
  if (!tokenDoc) return;
  sendToGM({ type: "reaction", tokenUuid: tokenDoc.uuid, what: activity.item?.name ?? activity.name });
}

/** GM side: a Reaction message from any browser. */
export async function onReactionMessage(msg) {
  const tokenDoc = await fromUuid(msg.tokenUuid);
  const user = game.users.get(msg.from);
  if (!tokenDoc || (user && !user.isGM && !tokenDoc.testUserPermission(user, "OWNER"))) return;
  await markReaction(tokenDoc, msg.what);
}

/** Open Opportunity Attack pauses: planId to the attacking token documents. */
export const awaiting = new Map();

/** dnd5e.rollAttackV2: an attack by a creature with an open Opportunity Attack card is its Reaction. */
export async function onAttackRoll(rolls, data) {
  const actor = data?.subject?.actor;
  if (!actor) return;
  for (const hostiles of awaiting.values()) {
    const h = hostiles.find(t => t.actor === actor || (t.actor?.uuid && t.actor.uuid === actor.uuid));
    if (!h) continue;
    const what = hostiles.what ?? "Opportunity Attack";
    if (game.user.isActiveGM) await markReaction(h, what);
    else sendToGM({ type: "reaction", tokenUuid: h.uuid, what });
    return;
  }
}

/** GM bar button. */
export async function toggleReaction(tokenDoc) {
  if (reactionUsed(tokenDoc)) {
    await clearReaction(combatantOf(tokenDoc));
    record("reaction.cleared", { token: tokenDoc.uuid });
  } else await markReaction(tokenDoc, "marked by the GM");
}

/** Combat tracker marker. The GM sees every used Reaction, players only their own. */
export function markTracker(app, element) {
  const root = element?.querySelectorAll ? element : element?.[0];
  const combat = app?.viewed ?? game.combat;
  if (!root || !combat || !trackingOn()) return;
  for (const row of root.querySelectorAll("[data-combatant-id]")) {
    const cb = combat.combatants.get(row.dataset.combatantId);
    const r = cb?.getFlag?.(MODULE_ID, "reaction");
    if (!r?.used || !(game.user.isGM || cb.isOwner) || row.querySelector(".fp-reaction-used")) continue;
    const mark = document.createElement("i");
    mark.className = "fa-solid fa-reply fp-reaction-used";
    mark.title = `Reaction used (${r.what})`;
    (row.querySelector(".token-name") ?? row).append(mark);
  }
}

export const reactionNote = tokenDoc => {
  const r = reactionUsed(tokenDoc);
  return r ? `${label(tokenDoc)}: Reaction used (${r.what})` : null;
};
