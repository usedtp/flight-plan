/**
 * The Ready action (05 section 23). No Foundry globals, so it can be tested in Node.
 * Token flag ready: {kind: "move"|"action", goal, choice, use, label, trigger: {type: "reach"|"text", text},
 *   round, conc, waypoints}
 */
import { findEntries } from "./strike-core.mjs";
import { goalLabel } from "./goal-tree.mjs";

/** A saved flag; a 0.16.0 flag {waypoints, trigger: "text"} is a readied move. */
export function normalizeReady(flag) {
  if (!flag) return null;
  if (flag.kind) return flag;
  return { ...flag, kind: "move", goal: "movement", label: "move", use: null, trigger: { type: "text", text: String(flag.trigger ?? "") } };
}

/** What Apply readies, from the bar's picks. */
export function readyFrom({ goal, choice = null, weapon = null, card = null, use = null, trigger, waypoints = [] }) {
  const kind = goal === "movement" ? "move" : "action";
  const label = kind === "move" ? "move" : weapon && goal === "attack" ? `${weapon} attack` : card ?? goalLabel(goal) ?? goal;
  return { kind, goal, choice, use, label, trigger, ...(kind === "move" ? { waypoints } : {}) };
}

/** The trigger as the card words it. */
export const triggerWords = trigger => (trigger?.type === "reach" ? "an enemy enters their reach" : String(trigger?.text ?? ""));

/**
 * Where a path enters the reach of a creature holding a readied action.
 * @returns {Map<number, any[]>} index of the first step inside, to the readiers entered there
 */
export function readyStops(steps, readiers, { inReach, hostile, sees, end = steps.length - 1 }) {
  const out = new Map();
  for (const [index, found] of findEntries(steps, readiers.filter(hostile), inReach, end)) {
    const seeing = found.filter(r => sees(r, steps[index]));
    if (seeing.length) out.set(index, seeing);
  }
  return out;
}

/** The GM's list (05 25.1): every readied action on the scene, players and NPCs, by turn (no combatant last), then name. */
export function readiedList(entries) {
  const turn = e => (Number.isInteger(e.turnIndex) ? e.turnIndex : Number.MAX_SAFE_INTEGER);
  const lines = players => entries.filter(e => !!e.playerOwned === players)
    .sort((a, b) => turn(a) - turn(b) || a.name.localeCompare(b.name))
    .map(e => ({ tokenUuid: e.tokenUuid, id: e.id, name: e.name, label: e.ready.label, text: `${e.name}: ${e.ready.label}. When ${triggerWords(e.ready.trigger)}` }));
  return { players: lines(true), npcs: lines(false) };
}

/** The same in the player's words. */
export const playerTriggerWords = trigger => (trigger?.type === "reach" ? "an enemy enters your reach" : triggerWords(trigger));
export const playerReadiedText = ready => `${ready.label}. When ${playerTriggerWords(ready.trigger)}`;
