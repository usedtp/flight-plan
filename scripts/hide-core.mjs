/**
 * Pure rules for Hide and Opportunity Attacks (2024 PHB and Monster Manual). No Foundry globals.
 */

const norm = s => String(s ?? "").trim().toLowerCase();

/**
 * Why leaving reach provokes no Opportunity Attack, or null.
 * Flyby: only when it flies out of reach. Agile: any movement. Exact trait names, so Agile Movement is not Agile.
 * @param {string[]} names   item names on the creature that moves
 * @param {string} action    movement action of the step that leaves reach
 */
export function provokeExempt(names, action) {
  const list = names.map(norm);
  if (list.includes("agile")) return "Agile";
  if (action === "fly" && list.some(n => /^flyby(\s*\(.*\))?$/.test(n))) return "Flyby";
  return null;
}

/** What the Hide action costs this creature. */
export function hideCost(names, effects = []) {
  if (names.map(norm).some(n => n === "cunning action" || n === "nimble escape")) return "Bonus Action";
  if (effects.map(norm).some(n => n === "hasted" || n === "haste")) return "Haste action";
  return "Action";
}

/**
 * The first step at which an observer who could not see the start of the path sees it, or null.
 * @param {number} end                  last step walked
 * @param {(i: number) => boolean} sees
 */
export function firstSpotted(end, sees) {
  if (end < 1 || sees(0)) return null;
  for (let i = 1; i <= end; i++) if (sees(i)) return i;
  return null;
}
