/**
 * Attacking an object (2024 rules). Pure: no Foundry documents.
 * PHB 2024 chapter 1 "Breaking Objects" and Rules Glossary "Breaking Objects" (web print p. 521): the Object Armor Class
 * and Object Hit Points tables, Immunity to Poison and Psychic damage, damage threshold, no ability scores.
 * Rules Glossary "Damage Threshold": below it an instance does nothing; at or above it the whole instance counts.
 * DMG 2024 "Doors" (web print p. 68): AC and Hit Points of common doors, which are Medium objects.
 */

/** PHB Object Armor Class table. */
export const OBJECT_AC = {
  cloth: { label: "Cloth, paper or rope", ac: 11 }, crystal: { label: "Crystal, glass or ice", ac: 13 }, wood: { label: "Wood", ac: 15 },
  stone: { label: "Stone", ac: 17 }, iron: { label: "Iron or steel", ac: 19 }, mithral: { label: "Mithral", ac: 21 }, adamantine: { label: "Adamantine", ac: 23 }
};
/** PHB Object Hit Points table (the average of each die): Large or smaller. */
export const OBJECT_HP = {
  tiny: { label: "Tiny (bottle, lock)", fragile: 2, resilient: 5 }, small: { label: "Small (chest, lute)", fragile: 3, resilient: 10 },
  medium: { label: "Medium (barrel, chandelier)", fragile: 4, resilient: 18 }, large: { label: "Large (cart, dining table)", fragile: 5, resilient: 27 }
};
/** DMG Doors table. */
export const DOORS = {
  glass: { label: "Glass door", ac: 13, hp: 4 }, metal: { label: "Metal door", ac: 19, hp: 72 },
  stone: { label: "Stone door", ac: 17, hp: 40 }, wooden: { label: "Wooden door", ac: 15, hp: 18 }
};
/** Objects have Immunity to Poison and Psychic damage (PHB Breaking Objects). */
export const IMMUNE = ["poison", "psychic"];

/**
 * An object's statistics from the GM's picks: a door (DMG) or a substance, a size and fragile or resilient (PHB).
 * @returns {{name, ac, hp, max, threshold, door: boolean}|null}  null when a pick is not in the tables
 */
export function objectStats({ name = "", door = null, substance = null, size = null, fragile = false, threshold = 0 } = {}) {
  const th = Math.max(0, Math.floor(Number(threshold) || 0));
  if (door) {
    const d = DOORS[door];
    return d ? { name: String(name || d.label), ac: d.ac, hp: d.hp, max: d.hp, threshold: th, door: true } : null;
  }
  const a = OBJECT_AC[substance];
  const h = OBJECT_HP[size];
  if (!a || !h) return null;
  const hp = fragile ? h.fragile : h.resilient;
  return { name: String(name || `${a.label.split(/,| or /)[0]} object`), ac: a.ac, hp, max: hp, threshold: th, door: false };
}

/** Does an attack roll hit the object? A natural 1 misses and a natural 20 hits (PHB D20 Tests, Attack Rolls). */
export const hitsObject = ({ total, natural, ac }) => Number(natural) !== 1 && (Number(natural) === 20 || Number(total) >= Number(ac));

/**
 * Damage to an object. parts: one attack or effect's damage, [{ value, type }]. Poison and Psychic do nothing; with a
 * damage threshold the whole instance does nothing unless its total meets it.
 * @returns {{taken: number, hp: number, destroyed: boolean, why: string}}
 */
export function damageObject(obj, parts = []) {
  const counted = parts.filter(p => !IMMUNE.includes(String(p.type ?? "").toLowerCase()));
  let taken = counted.reduce((n, p) => n + Math.max(0, Math.floor(Number(p.value) || 0)), 0);
  let why = counted.length < parts.length ? "Immune to Poison and Psychic" : "";
  if (obj.threshold && taken < obj.threshold) { why = `under its damage threshold of ${obj.threshold}`; taken = 0; }
  const hp = Math.max(0, Number(obj.hp) - taken);
  return { taken, hp, destroyed: hp === 0, why };
}

/** The row on a player's bar: what the book says, never the damage done so far. GM: also the Hit Points left. */
export function objectLine(obj, { gm = false } = {}) {
  const hp = gm ? `${obj.hp} of ${obj.max} HP` : `${obj.max} HP`;
  return [`AC ${obj.ac}`, hp, obj.threshold ? `damage threshold ${obj.threshold}` : null].filter(Boolean).join(", ");
}

/** A tile's object flag read back, or null when it is not an object or the data is not whole. */
export function readObject(flag) {
  if (!flag || typeof flag !== "object") return null;
  const ac = Number(flag.ac), hp = Number(flag.hp), max = Number(flag.max);
  if (![ac, hp, max].every(Number.isFinite) || max <= 0) return null;
  return { name: String(flag.name ?? "Object"), ac, hp: Math.max(0, Math.min(hp, max)), max, threshold: Math.max(0, Number(flag.threshold) || 0), door: !!flag.door, wall: flag.wall ?? null };
}
