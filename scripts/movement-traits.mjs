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
