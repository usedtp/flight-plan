/**
 * Opportunity Attack warning while planning, and the Avoid row (05 section 17g).
 *
 * Player: only enemies this user can see, and every enemy is assumed to have 5 ft reach (Mick 2026-11-30; B52 asks
 * the player). GM: every enemy, with its real reach. The pause when the move runs still uses real reach (execute.mjs).
 */
import { findOpportunityAttacks } from "./geometry.mjs";
import { provokeExempt } from "./hide-core.mjs";
import { hostilesOf, ledger, reachTester } from "./tokens.mjs";
import { teleportOn, teleportsOf } from "./teleport.mjs";
import { activationCost, avoidOptions } from "./avoid-core.mjs";
import { thoughtReach } from "./reach.mjs";

const list = c => (Array.isArray(c) ? c : Array.from(c?.values?.() ?? []));
/**
 * Item names and activity names. dnd5e 6.1.2 ships the 2024 Monk's Patient Defense and Step of the Wind as activities
 * on the item "Monk's Focus" ("Patient Defense (Focus Point)" and so on), not as items (M16).
 */
const featureNames = actor => Array.from(actor?.items ?? []).flatMap(i => [i.name, ...list(i.system?.activities).map(a => a.name)]).filter(Boolean);
const effectNames = actor => Array.from(actor?.appliedEffects ?? actor?.effects ?? [], e => e.name).filter(Boolean);

/** The cost of a teleport, from its item's first activity. */
function teleportCost(actor, trait) {
  const norm = s => String(s ?? "").trim().toLowerCase();
  const item = Array.from(actor?.items ?? []).find(i => trait.names?.some(n => norm(n) === norm(i.name)) || norm(i.name) === norm(trait.name));
  const activity = item?.system?.activities?.contents?.[0] ?? Array.from(item?.system?.activities?.values?.() ?? [])[0];
  const level = item?.type === "spell" ? Number(item.system?.level) || 0 : 0;
  return activationCost(activity?.activation?.type, level) ?? undefined;
}

/** The Avoid row for this creature. */
export function avoidFor(tokenDoc) {
  const actor = tokenDoc?.actor;
  const teleports = teleportOn() ? teleportsOf(tokenDoc).map(t => ({ id: t.id, name: t.name, range: t.range, cost: teleportCost(actor, t) })) : [];
  return avoidOptions({ names: featureNames(actor), effects: effectNames(actor), teleports });
}

/**
 * Where a planned path provokes, and from whom.
 * @param {object} tokenDoc  the mover (or a stand-in at a later leg's start)
 * @param {object[]} steps   priced steps; a "blink" step is a teleport
 * @param {number} [end]     last step it can walk
 * @param {{gm?: boolean, avoid?: {kind: string, label: string}|null}} [o]
 * @returns {{list: {index: number, names: string[]}[], why: string|null}}  why: what removes the warning
 */
export function pathOAs(tokenDoc, steps, end = steps.length - 1, { gm = !!game.user?.isGM, avoid = null } = {}) {
  if (ledger(tokenDoc).disengaged) return { list: [], why: "Disengaged" };
  if (avoid?.kind === "disengage") return { list: [], why: avoid.label };
  const hostiles = hostilesOf(tokenDoc).filter(h => gm || h.object?.isVisible !== false);
  const inReach = reachTester(tokenDoc, h => thoughtReach(tokenDoc, h, { gm }));
  const names = Array.from(tokenDoc.actor?.items ?? [], i => i.name);
  const marked = steps.map(s => ({ ...s, teleport: s.teleport || s.action === "blink" }));
  const found = findOpportunityAttacks(marked, hostiles, inReach, end, (h, next) => provokeExempt(names, next.action));
  return { list: found.map(o => ({ index: o.index, names: o.hostiles.map(h => h.name) })), why: null };
}
