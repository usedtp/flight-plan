/**
 * Teleporting rules (2024 PHB, DMG, Monster Manual). No Foundry globals, so it can be tested in Node.
 */

export const norm = s => String(s ?? "").replace(/’/g, "'").trim().toLowerCase();

/** A name without a trailing bracket ('Hill's Tumble (Hill Giant)' is 'hill's tumble'): the name every table match uses (B43 28.0). */
export const baseName = s => norm(String(s ?? "").replace(/\s*\([^)]*\)\s*$/, ""));

/**
 * Teleports by name. sight: "a space you can see". verbal: casting or speaking ends hiding.
 * passengers: {max, within (feet from you), land (feet from your destination), needs (an item), grappled}
 * occupied: "fail" when the effect says an occupied space makes it fail (Dimension Door).
 */
export const TELEPORTS = [
  { id: "misty-step", name: "Misty Step", names: ["Misty Step"], range: 30, sight: true, verbal: true,
    passengers: { max: 1, within: 5, land: 5, needs: "Misty Wanderer" } },
  { id: "dimension-door", name: "Dimension Door", names: ["Dimension Door"], range: 500, sight: false, verbal: true,
    occupied: "fail", passengers: { max: 1, within: 5, land: 5 } },
  { id: "cape", name: "Cape of the Mountebank", names: ["Cape of the Mountebank"], range: 500, sight: false,
    occupied: "fail", passengers: { max: 1, within: 5, land: 5 }, smoke: true },
  { id: "clouds-jaunt", name: "Cloud's Jaunt", names: ["Cloud's Jaunt", "Cloud's Jaunt (Cloud Giant)"], range: 30, sight: true },
  { id: "shadow-step", name: "Shadow Step", names: ["Shadow Step"], range: 60, sight: true, dim: "Improved Shadow Step" },
  { id: "moonlight-step", name: "Moonlight Step", names: ["Moonlight Step"], range: 30, sight: true,
    passengers: { max: 1, within: 10, land: 10, needs: "Lunar Form" } },
  { id: "arcane-charge", name: "Arcane Charge", names: ["Arcane Charge"], range: 30, sight: true },
  { id: "travel-tree", name: "Travel along the Tree", names: ["Travel along the Tree"], range: 60, sight: true },
  { id: "travel-tree-150", name: "Travel along the Tree, once per Rage", names: ["Travel along the Tree"], range: 150, sight: true,
    passengers: { max: 6, within: 10, land: 10 } },
  { id: "blink-steps", name: "Blink Steps", names: ["Boon of Dimensional Travel", "Blink Steps"], range: 30, sight: true },
  { id: "psychic-teleport", name: "Psychic Teleportation", names: ["Psychic Teleportation", "Soul Blades"], range: 60, sight: true, askRange: true },
  { id: "shadowy-dodge", name: "Shadowy Dodge", names: ["Shadowy Dodge"], range: 30, sight: true },
  { id: "warping-implosion", name: "Warping Implosion", names: ["Warping Implosion"], range: 120, sight: true },
  // Teleport to within 5 ft of a target within 30 ft.
  { id: "steel-wind", name: "Steel Wind Strike", names: ["Steel Wind Strike"], range: 35, sight: true },
  { id: "fey-step", name: "Fey Step", names: ["Fey Step"], range: 30, sight: true, steedRange: 60 },
  // B43 28.2a. cost: movement spent ("half" Speed or feet). toVisited: only a square of this turn's path.
  // toHolder: also next to a creature holding one of the caster's maps. beside: next to a chosen creature.
  { id: "portal-jumper", name: "Portal Step", names: ["Portal Step", "Portal Jumper"], range: 15, sight: true, cost: 15, oncePerTurn: true },
  { id: "portal-jump", name: "Portal Jump", names: ["Portal Jump", "Mapping Magic"], range: 10, sight: true, cost: "half",
    toHolder: { effects: ["Carrying Magical Map", "Carrying Superior Map"], item: "Adventurer's Atlas", within: 30, land: 5 } },
  { id: "winding-path", name: "Boots of the Winding Path", names: ["Boots of the Winding Path"], range: 15, sight: true, toVisited: true },
  { id: "djinnis-escape", name: "Djinni's Escape", names: ["Djinni's Escape"], range: 30, sight: true },
  { id: "inspired-eclipse", name: "Inspired Eclipse", names: ["Inspired Eclipse"], range: 30, sight: true },
  { id: "bloodthirst", name: "Bloodthirst", names: ["Bloodthirst"], range: 30, sight: true, beside: { within: 30, land: 5 } },
  { id: "benign-transposition", name: "Benign Transposition", names: ["Benign Transposition"], range: 30, sight: true },
  // Monster Manual: from within 5 ft of a Large tree to within 5 ft of a second tree no more than 60 ft from it.
  { id: "tree-stride", name: "Tree Stride", names: ["Tree Stride"], range: 70, sight: false }
];

/** A stat block teleport: "teleports up to 30 feet to an unoccupied space it can see". */
export function parseTeleport(name, text) {
  const plain = String(text ?? "").replace(/<[^>]+>/g, " ");
  // The name says teleport, or the text has "teleports" or "teleport to" (Temporal Disruption, Tear Through Space).
  // A Multiattack that mentions a teleport is not a teleport of its own.
  if (!/teleport/i.test(String(name ?? "")) && (/^multiattack/i.test(String(name ?? "")) || !/teleports\b|teleport to\b|can teleport up to\b/i.test(plain))) return null;
  // "teleports itself up to", "teleports [itself or a willing demon] of itself up to" (Balor), "teleports, along with
  // allies of its choice, up to" (Warp Step), "can teleport up to" (Arcane Prowl); or "teleports to an unoccupied space
  // it can see within N feet" (Toxic Escape). "Teleport the target" moves someone else: not the creature's own teleport.
  const amount = "(?:(\\d+)\\s*(?:feet|ft)|\\[\\[lookup @range\\.value)";
  const m = new RegExp(`teleports?(?:\\s+\\[\\[[^\\]]*\\]\\]\\s+of)?(?:\\s+itself)?(?:,[\\s\\S]{0,200}?,)?\\s+up to\\s+${amount}`, "i").exec(plain)
    ?? new RegExp(`teleports\\s+to an unoccupied space(?: it can see)? within\\s+${amount}`, "i").exec(plain);
  if (!m) return null;
  const range = m[1] ? Number(m[1]) : null;
  const passengers = /creature it is grappling/i.test(plain) ? { max: 1, within: 30, land: 5, grappled: true } : null;
  return { range, sight: /(?:it|they|\})\s+can see/i.test(plain), passengers };
}

/**
 * Every teleport a creature has.
 * @param {{name:string, items:{name:string, type:string, description?:string, range?:number}[]}} creature
 */
export function listTeleports(creature) {
  const items = creature?.items ?? [];
  const has = name => items.some(i => norm(i.name) === norm(name));
  const used = new Set();
  const out = [];
  for (const t of TELEPORTS) {
    const item = items.find(i => t.names.some(n => norm(n) === norm(i.name)));
    if (!item) continue;
    used.add(item);
    const passengers = t.passengers && (!t.passengers.needs || has(t.passengers.needs)) ? t.passengers : null;
    const range = t.steedRange && /steed/i.test(creature.name ?? "") ? t.steedRange : t.range;
    out.push({ ...t, range, passengers });
  }
  for (const item of items) {
    if (used.has(item) || item.type !== "feat") continue;
    const parsed = parseTeleport(item.name, item.description);
    const range = parsed?.range ?? item.range;
    if (!parsed || !(range > 0)) continue;
    out.push({ id: `item-${norm(item.name).replace(/[^a-z0-9]+/g, "-")}`, name: item.name, names: [item.name], range, sight: parsed.sight, passengers: parsed.passengers });
  }
  // Wild Magic Surge: a teleport of 20 ft while the effect lasts (PHB, Wild Magic Surge table).
  if ((creature?.effects ?? []).some(e => norm(e) === "wild magic: teleport")) {
    out.push({ id: "wild-magic-teleport", name: "Wild Magic: Teleport", names: ["Wild Magic: Teleport"], range: 20, sight: true });
  }
  return out;
}

/** Movement a teleport costs, in feet: half Speed (round down), a fixed number, or nothing. */
export const teleportCostFeet = (trait, speed) => trait?.cost === "half" ? Math.floor(speed / 2) : trait?.cost ?? 0;

/** Why a teleport that costs movement or is once per turn can't be taken now, or null. */
export function costRefusal(trait, { speed, left, usedTurn }) {
  if (trait?.oncePerTurn && usedTurn) return `${trait.name}: once per turn`;
  const feet = teleportCostFeet(trait, speed);
  if (!trait?.cost) return null;
  if (!speed) return `${trait.name}: not at Speed 0`;
  return left < feet ? `${trait.name}: costs ${feet} ft of movement, ${left} ft left` : null;
}

/** Why the landing space breaks the teleport's own rule, or null. */
export function placeRefusal(trait, { feet, visited = false, holderNear = false, besideNear = false }) {
  if (trait?.toVisited && !visited) return `${trait.name}: only a space you were in this turn`;
  if (trait?.toHolder && feet > trait.range && !holderNear) return `${trait.name}: ${trait.range} ft, or within ${trait.toHolder.land} ft of a creature holding your map`;
  if (trait?.beside && !besideNear) return `${trait.name}: land within ${trait.beside.land} ft of the Bloodied enemy`;
  return null;
}

/** Where a creature comes back: its old space, or the nearest free one. `within`: rings of squares to search. */
export function returnSpot(from, free, size, within = 10) {
  for (const { dx, dy } of rings(within)) {
    const spot = { ...from, x: from.x + dx * size, y: from.y + dy * size };
    if (free(spot)) return spot;
  }
  return from;
}

/** The entry for a used activity: by activity name, then item name. */
export function matchTeleport(list, names) {
  for (const name of names.filter(Boolean).map(norm)) {
    const hit = list.find(t => norm(t.name) === name || t.names.some(n => norm(n) === name));
    if (hit) return hit;
  }
  return null;
}

/**
 * Regions the GM named "no teleport" (no way in or out) or "no teleport in" (Forbiddance: no way in).
 * A dnd5e antimagic area (28.2a) blocks a teleport into or out of it.
 * @param {{name:string, from:boolean, to:boolean, antimagic?:boolean}[]} regions  which end of the teleport each region holds
 */
export function regionBlock(regions) {
  for (const r of regions) {
    if (r.antimagic && (r.from || r.to)) return r.name;
    const name = norm(r.name);
    if (!name.includes("no teleport")) continue;
    if (r.to || (!name.includes("no teleport in") && r.from)) return r.name;
  }
  return null;
}

/** Teleporting expends no movement (2024 PHB): take each teleport step out of the running cost. */
export function freeTeleports(costs, isTeleport) {
  let off = 0;
  return costs.map((c, i) => {
    if (i && isTeleport(i)) off += c - costs[i - 1];
    return c - off;
  });
}

/** Grid offsets around a square, nearest first. */
export function rings(max) {
  const out = [];
  for (let dx = -max; dx <= max; dx++) for (let dy = -max; dy <= max; dy++) out.push({ dx, dy });
  return out.sort((a, b) => Math.max(Math.abs(a.dx), Math.abs(a.dy)) - Math.max(Math.abs(b.dx), Math.abs(b.dy))
    || Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy));
}

/** The item that cast this spell (a cast activity, such as a wondrous item's), or null. */
export function castSource(activity) {
  const ref = activity?.item?.flags?.dnd5e?.cachedFor;
  if (!ref) return null;
  const id = /Item\.([^.]+)/.exec(ref)?.[1];
  return activity.actor?.items?.get?.(id) ?? null;
}
