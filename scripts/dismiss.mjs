/**
 * Lets the user hide the Flight Plan bar. Per user and per browser (client setting "barHidden").
 * The bar comes back:
 *  - with the "Show or hide the bar" key (default Shift+F),
 *  - when a player's own turn starts, or for the GM when an NPC's turn starts,
 *  - in a different combat,
 *  - for a player, when the GM sends them a new suggested path.
 */
import { MODULE_ID } from "./movement-log.mjs";
import { movesWith } from "./companion-core.mjs";

const KEY = "barHidden";

export function registerDismissSetting() {
  game.settings.register(MODULE_ID, KEY, { scope: "client", config: false, type: Object, default: null });
}

const saved = () => { try { return game.settings.get(MODULE_ID, KEY); } catch { return null; } };

/** Suggested paths waiting on this player's tokens, one id per suggestion. */
function suggestions() {
  if (game.user.isGM) return [];
  return Array.from(canvas?.scene?.tokens ?? []).flatMap(t => {
    const p = t.isOwner ? t.getFlag(MODULE_ID, "proposal") : null;
    return p?.status === "sent" ? [`${t.id}.${p.t}`] : [];
  });
}

/** Is the bar hidden in this combat? A suggestion that arrived after hiding shows it again. */
export function isDismissed(combat) {
  const v = saved();
  if (!v || !combat || v.combatId !== combat.id) return false;
  return suggestions().every(s => v.seen?.includes(s));
}

export async function dismiss(combat) {
  await game.settings.set(MODULE_ID, KEY, { combatId: combat.id, seen: suggestions() });
}

export async function restore() {
  if (saved()) await game.settings.set(MODULE_ID, KEY, null);
}

/** Does the turn that just started bring the bar back for this user? */
export function turnRestores(combat, prior, current) {
  if (saved()?.combatId !== combat?.id) return false;
  // Adding or removing a combatant can renumber turns without starting a new one.
  if (prior && current && prior.round === current.round && prior.combatantId === current.combatantId) return false;
  const t = combat.combatant?.token;
  // A companion's own entry is passed over; its owner's turn is the one that counts.
  if (!t || movesWith(combat, t)) return false;
  return game.user.isGM ? !t.hasPlayerOwner : !!t.isOwner;
}
