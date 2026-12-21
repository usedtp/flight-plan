/**
 * Effects, spells, items and features that stop Reactions or Opportunity Attacks, give Opportunity Attacks
 * Disadvantage, change Speed after a hit, or free a creature from magical slowing. Matched by name.
 */

import { baseName } from "./teleport-core.mjs";

/** Effects on a creature that stop all its Reactions. `change` tells Slow apart from other "Slowed" effects. */
export const NO_REACTIONS = [
  { effect: "Slowed", change: "system.attributes.ac.bonus", why: "Slow" },
  { effect: "Confused", why: "Confusion" },
  { effect: "Confusion", why: "Confusion" },
  { effect: "Arms of Hadar", why: "Arms of Hadar" },
  { effect: "No Reactions", why: "No Reactions" },
  { effect: "Extinguished", why: "Extinguish Undead" },
  // Slowing Breath (copper dragons): dnd5e's effect halves Speed; the stat block also takes Reactions away.
  { effect: "1/2 Speed | Action Restrictions", why: "Slowing Breath" }
];

/** Why a list of effects ({name, changes: [{key}]}) stops Reactions, or null. Matched by base name. */
export function noReactionsWhy(effects) {
  const hit = NO_REACTIONS.find(entry => effects.some(e => baseName(e.name) === baseName(entry.effect)
    && (!entry.change || (e.changes ?? []).some(c => c.key === entry.change))));
  return hit?.why ?? null;
}

/** Effects on a creature that stop its Opportunity Attacks. */
export const NO_OA = [
  { effect: "Shocked", why: "Shocking Grasp" },
  { effect: "Frightened", from: "Mace of Terror", why: "Mace of Terror" },
  { effect: "Addled", why: "Addle" },
  { effect: "Staggered", why: "Staggering Blow" },
  { effect: "Stony Lethargy", why: "Stony Lethargy" }
];

/** Opportunity Attacks against a creature with one of these have Disadvantage. */
export const OA_DISADVANTAGE = [
  { effect: "Boots of Speed Active", why: "Boots of Speed" },
  { item: "Speedy", why: "Speedy: Agile Movement" },
  { item: "Agile Movement", why: "Agile Movement" },
  { item: "Escape the Horde", why: "Escape the Horde" }
];

/**
 * After a hit by one of these (item or activity name). dnd5e's own effects cover the rest
 * (Hamstring Blow, Stunning Strike, Addle, Staggering Blow, Ray of Frost).
 */
export const ON_HIT = [
  { names: ["Shocking Grasp"], block: "oa", until: "targetStart" },
  { names: ["Bone Whip"], block: "oa", until: "sourceStart" }
];

/** Ready-made blocks in the GM's Effects menu (28.2d). */
export const BLOCK_PRESETS = [
  { id: "lightning-cage", label: "Lightning Cage (no Reactions)", block: "reactions", until: "sourceEnd" }
];

/**
 * Offered to the GM as ready-made effects that check cards read by name (roll-traits.mjs): what dnd5e has no effect for.
 * seconds: how long it lasts; none: until removed.
 */
export const ROLL_PRESETS = [
  { id: "deck-jester", label: "Deck of Many Things, Jester: Advantage on D20 Tests (72 hours)", effect: "Jester", seconds: 72 * 3600 },
  { id: "deck-fool", label: "Deck of Many Things, Fool: Disadvantage on D20 Tests (72 hours)", effect: "Fool", seconds: 72 * 3600 },
  { id: "deck-euryale", label: "Deck of Many Things, Euryale: -2 to saving throws (until the curse ends)", effect: "Euryale's Curse" },
  { id: "theater-die", label: "Bastion Theater: a Theater die to add to one D20 Test", effect: "Theater Die" }
];

/** Offered to the GM as ready-made Speed effects: what dnd5e has no effect for. */
export const SPEED_PRESETS = [
  { id: "steady-aim", label: "Steady Aim (Speed 0)", kind: "zero", until: "turnEnd", magical: false },
  { id: "relentless", label: "Relentless Avenger (Speed 0)", kind: "zero", until: "turnEnd", magical: false },
  { id: "hamstring-blow", label: "Hamstring Blow (-15 ft)", kind: "minus", feet: 15, until: "sourceStart", magical: false, replace: true },
  { id: "hamstring", label: "Hamstring (-10 ft)", kind: "minus", feet: 10, until: "sourceStart", magical: false },
  { id: "frost-chill", label: "Frost's Chill (-10 ft)", kind: "minus", feet: 10, until: "sourceStart", magical: false },
  { id: "stunning-strike", label: "Stunning Strike, saved (halved)", kind: "half", until: "sourceStart", magical: false },
  { id: "stony-lethargy", label: "Stony Lethargy (halved)", kind: "half", until: "targetStart", magical: true },
  { id: "word-of-stasis", label: "Word of Stasis (Speed 0)", kind: "zero", until: "sourceStart", magical: true },
  { id: "shadow-knife", label: "Shadow Knife (-10 ft)", kind: "minus", feet: 10, until: "targetEnd", magical: false },
  { id: "temporal-disruption", label: "Temporal Disruption (halved)", kind: "half", until: "sourceStart", magical: true }
];

/** Effects that give Freedom of Movement (spell, Ring of Free Action, Oil of Slipperiness). */
export const FREEDOM = ["Unrestricted Movement", "Freedom of Movement", "Free Action", "Oil of Slipperiness"];

/** Items that give Freedom of Movement when equipped and attuned (the Ring has no effect in the data). */
export const FREEDOM_ITEMS = ["Ring of Free Action"];

/** items: [{name, equipped, attuned}] */
export const freedomFromItems = items => items.some(i => FREEDOM_ITEMS.some(n => baseName(n) === baseName(i.name)) && i.equipped && i.attuned);

/** Areas that move with a token. */
export const AURAS = {
  "spirit-guardians": { label: "Spirit Guardians", names: ["Spirit Guardians"], radius: 15, halves: true },
  "alacrity": { label: "Aura of Alacrity", feature: ["Aura of Alacrity"], plus: 10 }
};
