/**
 * What limits a creature's willing movement right now: compelled movement (2024 PHB) and Frightened.
 * Token flag compelled = {kind, dir, source, point, text, useAll, minDistance, stop5, endTurn, amber, time}
 *   kind "off" is the GM switching a listed effect off. time: see effects.mjs isExpired().
 */
import { MODULE_ID } from "./movement-log.mjs";
import { spaceCenters, tokenDistance, turnKey } from "./tokens.mjs";
import { COMPEL } from "./movement-traits.mjs";
import { sourceActor, sourceItemName } from "./sources.mjs";
import { activeEffects, effectsEnabled, fearSources } from "./fear.mjs";
import { approachViolation, compelViolation, DIRECTIONS, tetherWarning, underUses, withinStep } from "./movement-core.mjs";

const norm = s => String(s ?? "").trim().toLowerCase();

/** The listed effect on this creature, if any: {entry, effect}. */
export function listedEffect(actor) {
  for (const effect of activeEffects(actor)) {
    const entry = COMPEL.find(c => norm(c.effect) === norm(effect.name)
      && (!c.item || norm(sourceItemName(effect)).startsWith(norm(c.item))));
    if (entry) return { entry, effect };
  }
  return null;
}

function tokenOfActor(tokenDoc, actor) {
  if (!actor) return null;
  return Array.from(tokenDoc.parent?.tokens ?? []).find(t => t.id !== tokenDoc.id && t.actor?.uuid === actor.uuid) ?? null;
}

/** The compelled movement on a token, or null. */
export function compelledOf(tokenDoc) {
  if (!effectsEnabled() || !tokenDoc?.actor) return null;
  const flag = tokenDoc.getFlag?.(MODULE_ID, "compelled") ?? null;
  const listed = listedEffect(tokenDoc.actor);
  // A flag for one turn (Confusion's roll, Compulsion's direction) only counts in that turn.
  const live = flag && (!flag.turn || flag.turn === turnKey());
  if (live) return flag.kind === "off" ? null : flag;
  if (!listed || listed.entry.kind === "confusion") return null;
  const e = listed.entry;
  // Compulsion has no direction until the caster sets one this turn.
  if (e.kind === "direction") return { ...e, kind: "note" };
  return { ...e, source: tokenOfActor(tokenDoc, sourceActor(listed.effect))?.id ?? null };
}

/** House rule: a teleport toward the source of fear is allowed. Only with house rules on. */
function frightenedTeleportAllowed() {
  try { return !!game.settings.get(MODULE_ID, "homebrew") && game.settings.get(MODULE_ID, "frightenedTeleport") === "allow"; } catch { return false; }
}

/** Feet from a source (token id or map point) at every step of a path. null when there is no source. */
export function distancesTo(tokenDoc, steps, { source = null, point = null }) {
  const token = source ? Array.from(tokenDoc.parent?.tokens ?? []).find(t => t.id === source) : null;
  if (token) return steps.map(s => tokenDistance(token, tokenDoc, { posB: s }));
  if (!point) return null;
  return steps.map(s => Math.min(...spaceCenters(tokenDoc, s).map(c => canvas.grid.measurePath([c, point]).distance)));
}

/**
 * Check a path against the creature's constraints.
 * @returns {{stopBefore:number|null, why:string|null, stopAt:number|null, amber:string[]}}
 *   stopBefore: the first step that is not allowed. stopAt: the step where the turn ends.
 */
export function checkPath(tokenDoc, steps, { teleport = false } = {}) {
  const out = { stopBefore: null, why: null, stopAt: null, amber: [] };
  const block = (index, why) => {
    if (index === null || (out.stopBefore !== null && out.stopBefore <= index)) return;
    out.stopBefore = index; out.why = why;
  };
  const afraidOf = teleport && frightenedTeleportAllowed() ? [] : fearSources(tokenDoc);
  block(approachViolation(afraidOf.map(s => distancesTo(tokenDoc, steps, { source: s.id }))), "Frightened: can't move closer");
  const c = compelledOf(tokenDoc);
  if (!c) return out;
  const distances = distancesTo(tokenDoc, steps, c);
  const bad = compelViolation(c, { steps, distances });
  const past = distances && steps.length > 1 ? tetherWarning(c, distances[steps.length - 1]) : null;
  if (past) out.amber.push(past);
  if (c.amber) {
    if (bad !== null) out.amber.push("Goes against the suggestion");
    return out;
  }
  const why = c.kind === "stay" ? "Can't move" : c.kind === "away" ? "Must move away" : c.kind === "toward" ? "Must move toward" : c.kind === "tether" ? "Must stay within 30 ft"
    : `Must move ${DIRECTIONS[c.dir] ?? ""}`.trim();
  block(bad, why);
  if (c.stop5 && distances) out.stopAt = withinStep(distances);
  return out;
}

/** The amber note when a compelled creature uses less than the rule requires. */
export function underUseNote(tokenDoc, { spent, available, end, steps }) {
  const c = compelledOf(tokenDoc);
  if (!c || c.stop5 && withinStep(distancesTo(tokenDoc, steps, c) ?? [])) return null;
  const endDistance = distancesTo(tokenDoc, [steps[end] ?? steps[0]], c)?.[0];
  return underUses(c, { spent, available, endDistance }) ? "Uses less than all movement" : null;
}

/** What the bar shows. */
export function constraintText(tokenDoc) {
  const c = compelledOf(tokenDoc);
  if (c) return c.text ?? `Compelled: ${c.kind}`;
  return fearSources(tokenDoc).length ? `Frightened: can't move closer to ${fearSources(tokenDoc).map(t => t.name).join(", ")}` : "";
}
