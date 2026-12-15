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
  { id: "dazed", effect: "Dazed", kind: "note", text: "Daze: on this turn only one of move, action or Bonus Action" },
  { id: "abjured", effect: "Abjured", kind: "note", text: "Abjure Foes: only one of move, action or Bonus Action" },
  { id: "suggestion", effect: "Pursuing Suggestion", kind: "note", text: "Suggestion: pursues it" },
  { id: "mass-suggestion", effect: "Charmed", item: "Mass Suggestion", kind: "note", text: "Mass Suggestion: pursues it" },
  { id: "transfix", effect: "Charmed & Incapacitated", item: "Transfix", kind: "toward", stop5: true, useAll: true, text: "Transfix: moves toward the caster to within 5 ft. Saves again before entering damaging terrain" },
  { id: "luring-song", effect: "Charmed & Incapacitated", item: "Luring Song", kind: "toward", stop5: true, useAll: true, text: "Luring Song: moves toward the harpy to within 5 ft, does not avoid Opportunity Attacks. Saves again before entering damaging terrain" },
  { id: "primal-fear", effect: "Frightened", item: "Primal Fear", kind: "note", text: "Primal Fear: only one of move, action or Bonus Action" },
  { id: "compelled-duel", effect: "Compelled", item: "Compelled Duel", kind: "tether", feet: 30, text: "Compelled Duel: can't willingly move more than 30 ft from the caster" },
  { id: "enervation", effect: "Enervation", kind: "tetherWarn", feet: 60, text: "Enervation: ends if you end more than 60 ft from the caster" },
  { id: "hypnotic-presence", effect: "Hypnotic Presence", kind: "tetherWarn", feet: 10, text: "Hypnotic Presence: ends if you end more than 10 ft from the caster" }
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

/** Slow falls that need no cast, only the item worn (DMG). */
export const WORN_SLOW_FALL = [{ item: "Ring of Feather Falling", feet: 60 }];

/** Feather Fall (PHB): Reaction, a falling creature within 60 ft descends 60 ft per round, no damage. */
export const FEATHER_FALL = { spell: "Feather Fall", range: 60, feet: 60 };

/** Water Walk (PHB): these Difficult Terrain types are walked on as solid ground. */
export const WATER_WALK = { effect: "Water Walking", ignores: ["liquid", "mud", "snow"] };

/** Levitate (PHB): climb-type movement only, altitude changes up to 20 ft a turn. */
export const LEVITATE = { effect: "Levitating", rise: 20 };

/** Gust of Wind (PHB): each foot moved closer to the caster costs 2. The GM marks the Line as a region. */
export const GUST = { spell: "Gust of Wind", region: "gust of wind" };

/**
 * Extra moves from features (2024 PHB): a move outside the normal movement.
 *   amount: half | full Speed. provokes: never | normal | notTarget (not from the creature attacked).
 *   reaction: uses the Reaction. toward: straight toward the target. who: self | targets | choose.
 *   names: activity or item names that offer it. needs: the actor must also have this feature.
 */
export const EXTRA_MOVES = [
  { id: "tactical-shift", label: "Tactical Shift", names: ["Second Wind"], needs: "Tactical Shift", amount: "half", provokes: "never" },
  { id: "withdraw", label: "Withdraw", names: ["Withdraw"], amount: "half", provokes: "never" },
  { id: "remarkable-athlete", label: "Remarkable Athlete", names: [], needs: "Remarkable Athlete", amount: "half", provokes: "never" },
  { id: "instinctive-pounce", label: "Instinctive Pounce", names: ["Rage"], needs: "Instinctive Pounce", amount: "half", provokes: "normal" },
  { id: "forceful-blow", label: "Forceful Blow", names: ["Forceful Blow"], amount: "half", provokes: "never", toward: true,
    note: "Push the target 15 ft first (Forced move)." },
  { id: "relentless-avenger", label: "Relentless Avenger", names: [], needs: "Relentless Avenger", amount: "half", provokes: "never",
    note: "Part of the same Reaction. The target's Speed 0 is a preset under Effects." },
  { id: "inspiring-movement", label: "Inspiring Movement", names: ["Inspiring Movement"], amount: "half", provokes: "never", reaction: true, ally: true },
  { id: "inspiring-ally", label: "Inspiring Movement (ally)", names: [], amount: "half", provokes: "never", reaction: true },
  { id: "mantle", label: "Mantle of Inspiration", names: ["Mantle of Inspiration"], amount: "full", provokes: "never", reaction: true, who: "targets" },
  { id: "maneuvering-attack", label: "Maneuvering Attack", names: ["Maneuvering Attack", "Maneuver: Maneuvering Attack"], amount: "half", provokes: "notTarget", reaction: true, who: "choose" },
  // B43 28.2e. amount may be a number of feet; speedKind: the Speed that counts.
  { id: "swiftstride", label: "Swiftstride", names: [], amount: 10, provokes: "never", reaction: true },
  { id: "masterful-shots", label: "Masterful Shots", names: [], amount: "half", provokes: "never", reaction: true },
  { id: "prowl", label: "Prowl", names: ["Prowl"], amount: "half", provokes: "never", note: "At the end of this move it can take the Hide action." },
  { id: "rallying-surge", label: "Rallying Surge", names: ["Action Surge"], needs: "Rallying Surge", amount: "half", provokes: "never", reaction: true, who: "choose" },
  { id: "spur-beast", label: "Spur Beast", names: ["Spur Beast"], amount: "half", provokes: "normal", reaction: true, who: "choose", beast: true },
  { id: "aquatic-charge", label: "Aquatic Charge", names: ["Aquatic Charge"], amount: "full", speedKind: "swim", provokes: "normal", toward: true },
  { id: "improved-handling", label: "Improved Handling", names: [], amount: "full", provokes: "normal", reaction: true }
];

/** Step of the Wind extras (2024 PHB). */
export const STEP_CARRY = { activity: /step of the wind.*heightened/i, sizes: ["tiny", "sm", "med", "lg"] };
export const DESTRUCTIVE_STRIDE = { needs: "Destructive Stride", activity: /step of the wind/i, feet: 20 };
export const PSI_LEAP = { names: ["Psi-Powered Leap"] };

/** Spider Climb and the like: no check to climb. */
export const NO_CLIMB_CHECK = { items: ["Spider Climb", "Slippers of Spider Climbing", "Cloak of Arachnida"], effects: ["Spider Climb"] };
