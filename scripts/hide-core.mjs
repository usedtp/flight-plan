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

/**
 * What the Hide action costs this creature. dim: it stands in Dim Light or Darkness (Shadow Stealth, MM), or null
 * when not known.
 */
export function hideCost(names, effects = [], { dim = null } = {}) {
  const list = names.map(n => norm(n).replace(/\s*\(.*\)$/, ""));
  if (list.some(n => n === "cunning action" || n === "nimble escape")) return "Bonus Action";
  if (list.includes("shadow stealth") && dim !== false) return dim ? "Bonus Action" : "Bonus Action in Dim Light or Darkness, else Action";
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

/**
 * Sight a reaction needs, from conditions alone (2024 PHB): an Opportunity Attack, or a readied "enters my reach",
 * needs a creature the reactor can see. Unconscious or dead: sees nothing. Blinded: only Blindsight. Invisible
 * target: Blindsight, Truesight or See Invisibility. Ranges are not compared: these senses reach past melee reach.
 * @param {{ statuses?: Iterable<string>, senses?: { blindsight?: number, truesight?: number, seeInvisibility?: number } }} observer
 * @param {{ statuses?: Iterable<string> }} target
 */
export function conditionSight(observer, target) {
  const has = (o, s) => new Set(o?.statuses ?? []).has(s);
  const sense = k => Number(observer?.senses?.[k]) > 0;
  if (has(observer, "unconscious") || has(observer, "dead")) return false;
  if (has(observer, "blinded") && !sense("blindsight")) return false;
  if (has(target, "invisible") && !["blindsight", "truesight", "seeInvisibility"].some(sense)) return false;
  return true;
}
