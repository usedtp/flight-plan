/**
 * Companions (2024 PHB): rules only, no Foundry documents are changed here.
 * Marked by the GM as actor flag flags.flight-plan.companion = { owner: actorUuid, type }.
 *   turn: "own"   acts on its own entry in the tracker.
 *   turn: "owner" moves on its owner's turn; its own entry is skipped. While the owner is Incapacitated it
 *                 is not skipped and the GM runs it.
 *   place: its Initiative is kept right after its owner's.
 */
import { NO_REACTION_STATUSES } from "./geometry.mjs";

const ID = "flight-plan";

export const TYPES = {
  familiar: { label: "Familiar (own turn, can't attack)", turn: "own", noAttack: true },
  steed: { label: "Steed (owner's turn)", turn: "owner", place: true },
  beast: { label: "Beast companion (owner's turn)", turn: "owner", place: true, note: "Primal Companion: moves and uses its Reaction on its own; only Dodge unless commanded" },
  summon: { label: "Summoned or created creature (turn right after the owner's)", turn: "own", place: true },
  own: { label: "Other: own turn", turn: "own" },
  with: { label: "Other: owner's turn", turn: "owner", place: true }
};

export function companionsOn() {
  try { return globalThis.game.settings.get(ID, "companions") !== false; } catch { return false; }
}

export function mountsOn() {
  try { return globalThis.game.settings.get(ID, "mounts") !== false; } catch { return false; }
}

/** The mount token's rider link, or null. */
export const riderFlag = tokenDoc => {
  const f = tokenDoc?.getFlag?.(ID, "rider");
  return f?.ids?.length ? f : null;
};

const CONTROLLED = { label: "Controlled mount", turn: "owner", place: true, note: "Controlled mount: only Dash, Disengage or Dodge" };

/** { owner, type, ...TYPES[type] } or null. A controlled mount counts as its rider's companion (2024 PHB). */
export function companionInfo(tokenDoc) {
  const ride = mountsOn() ? riderFlag(tokenDoc) : null;
  if (ride?.control === "controlled" && ride.owner) return { ...CONTROLLED, owner: ride.owner, type: "mount" };
  if (!companionsOn()) return null;
  const f = tokenDoc?.actor?.getFlag?.(ID, "companion");
  return f?.owner && TYPES[f.type] ? { ...TYPES[f.type], owner: f.owner, type: f.type } : null;
}

export function ownerCombatant(combat, info) {
  return Array.from(combat?.combatants ?? []).find(c => (c.token?.actor?.uuid ?? c.actor?.uuid) === info?.owner) ?? null;
}

export function incapacitated(actor) {
  const hp = actor?.system?.attributes?.hp?.value;
  return NO_REACTION_STATUSES.some(s => actor?.statuses?.has(s)) || (Number.isFinite(hp) && hp <= 0);
}

/** The owner's combatant when this creature moves on its owner's turn right now, else null. */
export function movesWith(combat, tokenDoc) {
  const info = companionInfo(tokenDoc);
  if (info?.turn !== "owner") return null;
  const owner = ownerCombatant(combat, info);
  // An owner that is itself moving with someone else would pass every entry over.
  if (!owner?.token || companionInfo(owner.token)?.turn === "owner") return null;
  return incapacitated(owner.token.actor) ? null : owner;
}

/** A companion that would move with its owner, but the owner is Incapacitated: the GM runs it. */
export function gmRuns(combat, tokenDoc) {
  const info = companionInfo(tokenDoc);
  if (info?.turn !== "owner") return false;
  return incapacitated(ownerCombatant(combat, info)?.token?.actor);
}

/** A familiar can't attack, so it makes no Opportunity Attack, Guardian or Reactive Strike. */
export const cantAttack = tokenDoc => !!companionInfo(tokenDoc)?.noAttack;

/** The tokens in the combat that move on this combatant's turn. */
export function companionsMovingWith(combat, combatant) {
  if (!combatant) return [];
  return Array.from(combat?.combatants ?? []).map(c => c.token).filter(t => t && movesWith(combat, t)?.id === combatant.id);
}

/**
 * Initiative values that keep placed companions right after their owners.
 * @returns {{id:string, initiative:number}[]} only the combatants that have to change
 */
export function placements(combat) {
  const out = [];
  const count = new Map();
  for (const c of Array.from(combat?.combatants ?? [])) {
    const info = companionInfo(c.token);
    if (!info?.place) continue;
    const owner = ownerCombatant(combat, info);
    if (!Number.isFinite(owner?.initiative)) continue;
    const n = (count.get(owner.id) ?? 0) + 1;
    count.set(owner.id, n);
    const initiative = Math.round((owner.initiative - n / 100) * 100) / 100;
    if (c.initiative !== initiative) out.push({ id: c.id, initiative });
  }
  return out;
}

/** Did the tracker step backwards? */
export function wentBack(prior, current) {
  if (!prior || !current) return false;
  return current.round < prior.round || (current.round === prior.round && current.turn < prior.turn);
}
