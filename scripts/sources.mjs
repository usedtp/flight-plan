/**
 * Where an effect came from: the spell or feature, and the creature that used it.
 * dnd5e 6 keeps this in effect.system.origin {actor, item, activity}; older effects only in effect.origin.
 */

const read = uuid => {
  if (!uuid) return null;
  try { return fromUuidSync(uuid, { strict: false }) ?? null; } catch { return null; }
};

export function sourceItem(effect) {
  const o = effect?.system?.origin ?? {};
  let item = read(o.item) ?? read(o.activity)?.item ?? null;
  if (!item) {
    const doc = read(effect?.origin);
    item = doc?.documentName === "Item" ? doc : doc?.item ?? (doc?.parent?.documentName === "Item" ? doc.parent : null);
  }
  return item ?? (effect?.parent?.documentName === "Item" ? effect.parent : null);
}

export const sourceItemName = effect => sourceItem(effect)?.name ?? "";

export function sourceActor(effect) {
  if (typeof effect?.getSourceActor === "function") {
    try { const a = effect.getSourceActor(); if (a) return a; } catch { /* fall through */ }
  }
  const o = effect?.system?.origin ?? {};
  const doc = read(o.actor) ?? read(effect?.origin);
  return doc?.documentName === "Actor" ? doc : doc?.actor ?? read(o.item)?.actor ?? null;
}
