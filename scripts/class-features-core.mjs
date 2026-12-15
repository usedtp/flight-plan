/**
 * Class features (05 section 27, B127): the rules that decide who gets what and when.
 * No Foundry globals, so it can be tested in Node.
 */
const norm = s => String(s ?? "").replace(/’/g, "'").trim().toLowerCase();
const has = (list, ...names) => names.some(n => (list ?? []).some(x => norm(x) === norm(n)));

/** Fleet Step (Open Hand Monk): after any Bonus Action but Step of the Wind, Step of the Wind may follow. */
export function fleetStepFits(items, { type, names }) {
  return has(items, "Fleet Step") && has(items, "Step of the Wind") && type === "bonus" && !has(names, "Step of the Wind");
}

/** Trickster's Transposition (Trickery Cleric): when Invoke Duplicity is used (create or move). */
export const transpositionFits = (items, names) => has(items, "Trickster's Transposition") && names.some(n => norm(n).includes("invoke duplicity"));

export const isLunging = names => has(names, "Lunging Attack", "Maneuver: Lunging Attack");

/** Slow Fall (Monk): the line on the fall damage card, while the Reaction is unused. */
export function slowFallLine({ items, monkLevel, reactionUsed }) {
  if (!has(items, "Slow Fall") || reactionUsed || !(monkLevel > 0)) return null;
  return `Slow Fall: Reaction, use it on the sheet to cut the damage by ${5 * monkLevel}`;
}

/** Dread Ambusher (Gloom Stalker): +10 ft on the first turn of a combat. */
export const ambushBonus = (items, ambushed) => !ambushed && has(items, "Dread Ambusher", "Ambusher's Leap")
  ? { feet: 10, note: "Ambusher's Leap +10 ft" } : null;

/** Steady Aim (Rogue): warn after moving (dnd5e has already used it); Speed 0 unless Roving Aim. */
export const steadyAim = ({ moved, roving }) => ({ warn: moved > 0, slow: !roving });

/** Branches of the Tree (Path of the World Tree). */
export const branchesFit = ({ has: feature, raging, incapacitated, reactionUsed, feet, visible, refused }) =>
  !!(feature && raging && !incapacitated && !reactionUsed && feet <= 30 && visible && !refused);

/** Cloak of Shadows: a turn that ends in an occupied space goes back to the last free one. Null when it ends free. */
export function cloakReturn(history, occupied) {
  if (!history.length || !occupied(history.at(-1))) return null;
  for (let i = history.length - 2; i >= 0; i--) if (!occupied(history[i])) return history[i];
  return null;
}
