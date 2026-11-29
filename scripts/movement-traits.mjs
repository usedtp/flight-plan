/**
 * Features, spells and items that change movement in ways a speed number can't express, matched by name.
 * Later releases add entries here; everything else reads them through traitsFor() and actorTraits().
 * Entry: { id: "feather-fall", names: ["Feather Fall"], ...data used by the feature that reads it }
 * Names match the whole item or activity name, ignoring case.
 */
export const TRAITS = [];

/** Entries matching any of these item or activity names. */
export function traitsFor(names, list = TRAITS) {
  const wanted = new Set(names.filter(Boolean).map(n => String(n).trim().toLowerCase()));
  return list.filter(t => t.names.some(n => wanted.has(n.toLowerCase())));
}

/** Entries an actor has through its items. */
export function actorTraits(actor, list = TRAITS) {
  return traitsFor(Array.from(actor?.items ?? [], i => i.name), list);
}

/**
 * Compelled movement (2024 PHB), matched on a creature's effect. `item` is the spell or feature the effect came from,
 * so a generic effect name such as "Charmed" or "Frightened" is matched only for that source.
 *   kind: away | toward | direction | stay | note | confusion
 *   dash: takes the Dash action; useAll: must use all its movement; minDistance: enough once that far away
 */
export const COMPEL = [
  { id: "fear", effect: "Fear", kind: "away", dash: true, useAll: true, text: "Fear: Dash and move away from the caster by the safest route", saveAtTurnEnd: "wis" },
  { id: "eyebite", effect: "Panicked", kind: "away", dash: true, useAll: true, minDistance: 60, text: "Eyebite: Dash and move away from the caster" },
  { id: "antipathy", effect: "Antipathy", kind: "away", useAll: true, text: "Antipathy: get as far away as possible" },
  { id: "antipathy-fear", effect: "Frightened", item: "Antipathy/Sympathy", kind: "away", useAll: true, text: "Antipathy: get as far away as possible" },
  { id: "sympathy", effect: "Sympathy", kind: "toward", useAll: true, minDistance: 0, text: "Sympathy: get as close as possible. Within 5 ft, can't willingly move away" },
  { id: "sympathy-charm", effect: "Charmed", item: "Antipathy/Sympathy", kind: "toward", useAll: true, text: "Sympathy: get as close as possible. Within 5 ft, can't willingly move away" },
  { id: "turned", effect: "Turned", kind: "away", useAll: true, text: "Turn Undead: move as far away as it can" },
  { id: "mace-of-terror", effect: "Frightened", item: "Mace of Terror", kind: "away", useAll: true, text: "Mace of Terror: move as far away as it can. Only Dash or escape" },
  { id: "symbol-fear", effect: "Frightened", item: "Symbol", kind: "away", useAll: true, minDistanceMoved: 30, text: "Symbol: move at least 30 ft away from the glyph" },
  { id: "compulsion", effect: "Charmed", item: "Compulsion", kind: "direction", useAll: true, text: "Compulsion: use as much movement as possible in the caster's direction" },
  { id: "confusion", effect: "Confused", kind: "confusion", text: "Confusion" },
  { id: "confusion-2", effect: "Confusion", kind: "confusion", text: "Confusion" },
  { id: "dance", effect: "Irresistible Dance", kind: "stay", text: "Irresistible Dance: dances in place" },
  { id: "short-dance", effect: "Short Dance", kind: "stay", text: "Irresistible Dance: dances in place" },
  { id: "abjured", effect: "Abjured", kind: "note", text: "Abjure Foes: only one of move, action or Bonus Action" },
  { id: "suggestion", effect: "Pursuing Suggestion", kind: "note", text: "Suggestion: pursues it" },
  { id: "mass-suggestion", effect: "Charmed", item: "Mass Suggestion", kind: "note", text: "Mass Suggestion: pursues it" }
];

/** Command words (2024 PHB). */
export const COMMANDS = {
  approach: { label: "Approach", kind: "toward", stop5: true, useAll: true, text: "Command, Approach: move toward the caster by the shortest route. The turn ends within 5 ft" },
  flee: { label: "Flee", kind: "away", dash: true, fastest: true, useAll: true, text: "Command, Flee: spend the turn moving away by the fastest means" },
  halt: { label: "Halt", kind: "stay", text: "Command, Halt: doesn't move. No action or Bonus Action" },
  grovel: { label: "Grovel", kind: "stay", prone: true, endTurn: true, text: "Command, Grovel: Prone, then the turn ends" },
  drop: { label: "Drop", kind: "stay", endTurn: true, text: "Command, Drop: drops what it holds, then the turn ends" }
};

/** An aura that suppresses Frightened for the Paladin and allies inside the Aura of Protection. */
export const FEAR_SUPPRESSORS = [{ id: "courage", feature: "Aura of Courage", radius: 10, radiusAt18: 30 }];

/** Slow falls: descend this far each round instead of dropping, no damage. */
export const SLOW_FALL = [{ item: "Winged Boots", feet: 30 }];
