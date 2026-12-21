/**
 * Rules for forced movement, grapples, restraints and "token follows token" (2024 PHB; DMG items by name).
 * No Foundry globals, so it can be tested in Node. Footprints are in grid squares: {x, y, w, h}.
 */

import { squareFeet } from "./geometry.mjs";
import { MODULE_ID } from "./movement-log.mjs";

const SIZES = ["tiny", "sm", "med", "lg", "huge", "grg"];
const sizeIndex = s => { const i = SIZES.indexOf(s); return i < 0 ? 2 : i; };

/* -------------------------------------------- */
/*  Grapples and restraints                      */
/* -------------------------------------------- */

/** "escape DC 12" written out in a description. A DC given as a formula is not read. */
export function parseEscapeDC(text) {
  const m = /escape\s+DC\s*(\d{1,2})\b/i.exec(String(text ?? "").replace(/<[^>]+>/g, " "));
  return m ? Number(m[1]) : null;
}

/** PHB Unarmed Strike: 8 + Strength modifier + Proficiency Bonus. A Monk may use Dexterity. */
export function unarmedDC({ str = 0, dex = 0, prof = 0, monk = false }) {
  return 8 + (monk ? Math.max(str, dex) : str) + prof;
}

/**
 * How to escape a restraint, by effect or source name. dc "spell" is the caster's spell save DC.
 * helper: another creature within reach may make the check. range: ends beyond this many feet.
 */
export const RESTRAINTS = [
  { names: ["Net", "Sticky Net"], skills: ["ath"], dc: 10, helper: true },
  { names: ["Earthquake"], skills: ["ath"], dc: "spell" },
  { names: ["Freezing Sphere", "Otiluke's Freezing Sphere"], skills: ["ath"], dc: "spell" },
  { names: ["Rope"], skills: ["acr"], dc: 15 },
  { names: ["Manacles"], skills: ["slt"], dc: 20 },
  { names: ["Ensnaring Strike"], skills: ["ath"], dc: "spell", helper: true },
  { names: ["Entangle"], skills: ["ath"], dc: "spell" },
  { names: ["Evard's Black Tentacles", "Black Tentacles"], skills: ["ath"], dc: "spell" },
  { names: ["Web"], skills: ["ath"], dc: "spell" },
  { names: ["Rope of Entanglement"], skills: ["ath", "acr"], dc: 15 },
  { names: ["Iron Bands of Bilarro", "Iron Bands"], skills: ["ath"], dc: 20, helper: true },
  { names: ["Arrow of Restraint"], skills: ["ath"], dc: 20 },
  { names: ["Tentacle Rod"], skills: [], dc: null, range: 15 }
];

export function restraintFor(names) {
  const wanted = names.filter(Boolean).map(n => String(n).trim().toLowerCase());
  return RESTRAINTS.find(r => r.names.some(n => wanted.includes(n.toLowerCase()))) ?? null;
}

/**
 * Extra feet of movement per foot while dragging a grappled creature (PHB, Grappled: Movable).
 * None if it is Tiny or two or more sizes smaller; Grappler feat: none if your size or smaller.
 */
export function dragExtra(grapplerSize, targetSize, { grapplerFeat = false } = {}) {
  const diff = sizeIndex(grapplerSize) - sizeIndex(targetSize);
  if (sizeIndex(targetSize) === 0 || diff >= 2) return 0;
  if (grapplerFeat && diff >= 0) return 0;
  return 1;
}

/** Cumulative costs with the drag surcharge added. */
export function dragCosts(costs, distances, extra, free = () => false) {
  let walked = 0;
  return costs.map((c, i) => {
    if (i && !free(i)) walked += distances[i] - distances[i - 1];
    return c + walked * extra;
  });
}

/* -------------------------------------------- */
/*  Footprints                                   */
/* -------------------------------------------- */

export const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Next to each other, including diagonally. */
export const adjacent = (a, b) => !overlaps(a, b)
  && a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;

/**
 * Where a dragged or carried creature goes as its leader walks: it stays put while adjacent,
 * otherwise steps toward where the leader was until it is adjacent again.
 * @param {object[]} leader    the leader's footprint at every step, the start first
 * @param {object} follower    its footprint at the start
 * @param {object} [o]
 * @param {{dx, dy}} [o.side]  keep it beside the leader on this side instead of trailing (Mick 2026-12-03, B75)
 * @returns {object[]}         its footprint at every step
 */
export function followPath(leader, follower, { side = null } = {}) {
  const out = [{ ...follower }];
  for (let i = 1; i < leader.length; i++) {
    const now = leader[i], was = leader[i - 1];
    if (side) { out.push({ ...follower, x: now.x + side.dx, y: now.y + side.dy }); continue; }
    let at = { ...out[i - 1] };
    for (let guard = 0; guard < 20 && !overlaps(at, now) && !adjacent(at, now); guard++) {
      at = { ...at, x: at.x + Math.sign(was.x - at.x), y: at.y + Math.sign(was.y - at.y) };
      if (at.x === was.x && at.y === was.y) break;
    }
    // The leader walked into it, or it can't reach: it takes the square the leader left.
    if (overlaps(at, now) || !adjacent(at, now)) at = { ...at, x: was.x, y: was.y };
    // A bigger follower may still overlap: back it off, away from the leader.
    for (let guard = 0; guard < 8 && overlaps(at, now); guard++) {
      at = { ...at, x: at.x + (Math.sign(was.x - now.x) || 0), y: at.y + (Math.sign(was.y - now.y) || 0) };
    }
    out.push(at);
  }
  return out;
}

/* -------------------------------------------- */
/*  Forced movement                              */
/* -------------------------------------------- */

const COMPASS = { n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0], nw: [-1, -1] };

/**
 * The squares of a straight push or pull, the start first: as far as the first square that reaches `budget` feet.
 * Where the grid's diagonal rule can't land on that number exactly, it goes over (Mick 2026-12-05, B110).
 * @param {object} target             footprint
 * @param {object} o
 * @param {"away"|"toward"|string} o.mode  away from or toward `source`, or a compass key
 * @param {object} [o.source]         footprint (a point is {x, y, w: 0, h: 0})
 * @param {number} o.squares          the most squares: how far when every square is 5 ft
 * @param {(dx, dy) => number} [o.feet]  feet to a square that far off (live: tokens.mjs gridFeet)
 * @param {number} [o.budget]         how far, in feet
 */
export function forcedPath(target, { mode, source = null, squares, feet = squareFeet, budget = squares * 5 }) {
  let dx, dy;
  if (COMPASS[mode]) [dx, dy] = COMPASS[mode];
  else {
    if (!source) return [{ ...target }];
    const sign = mode === "toward" ? -1 : 1;
    dx = sign * ((target.x + target.w / 2) - (source.x + source.w / 2));
    dy = sign * ((target.y + target.h / 2) - (source.y + source.h / 2));
  }
  // The longer axis moves one square per step; the grid's rule says what the squares cost.
  const scale = Math.max(Math.abs(dx), Math.abs(dy));
  const out = [{ ...target }];
  if (!scale) return out;
  for (let i = 1; i <= squares; i++) {
    const next = { ...target, x: target.x + Math.round(dx * i / scale), y: target.y + Math.round(dy * i / scale) };
    // A pull stops next to its source.
    if (mode === "toward" && source?.w && overlaps(next, source)) break;
    out.push(next);
    if (feet(next.x - target.x, next.y - target.y) >= budget) break;
  }
  return out;
}

/** The farthest square on the straight line to dx, dy that costs no more than `budget` feet: movement can't go over. */
export function lineWithin(dx, dy, budget, feet = squareFeet) {
  if (feet(dx, dy) <= budget) return [dx, dy];
  const scale = Math.max(Math.abs(dx), Math.abs(dy));
  for (let i = Math.ceil(scale) - 1; i > 0; i--) {
    const spot = [Math.round(dx * i / scale), Math.round(dy * i / scale)];
    if (feet(...spot) <= budget) return spot;
  }
  return [0, 0];
}

/**
 * A forced path after a reduction (Dwarven Plate): the move that would happen, less at least `reduce` feet.
 * @param {object[]} path   from forcedPath
 * @param {object} o
 * @param {number} o.asked  the feet of the push
 * @param {number} o.reduce feet taken off
 */
export function reducePath(path, { asked, reduce, feet = squareFeet }) {
  if (!reduce) return path;
  const cost = spot => feet(spot.x - path[0].x, spot.y - path[0].y);
  const left = Math.min(asked, cost(path.at(-1))) - reduce;
  return path.filter((spot, i) => !i || cost(spot) <= left);
}

/**
 * Walk a forced path until something stops it.
 * @param {object[]} path                      from forcedPath
 * @param {(from, to) => string|null} blocked  why a step can't be taken: "wall", "creature" or null
 */
export function clipPath(path, blocked) {
  const out = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const why = blocked(path[i - 1], path[i]);
    if (why) return { path: out, stoppedBy: why };
    out.push(path[i]);
  }
  return { path: out, stoppedBy: null };
}

/** Forced movement presets (2024 PHB). */
export const PRESETS = [
  { id: "shove", label: "Shove: push 5 ft", mode: "away", feet: 5 },
  { id: "push-mastery", label: "Push mastery: push 10 ft", mode: "away", feet: 10 },
  { id: "thunderwave", label: "Thunderwave: push 10 ft", mode: "away", feet: 10 },
  { id: "smite", label: "Thunderous Smite: push 10 ft and Prone", mode: "away", feet: 10, prone: true },
  { id: "repelling", label: "Repelling Blast: push 10 ft", mode: "away", feet: 10 },
  { id: "open-hand", label: "Open Hand Push: push 15 ft", mode: "away", feet: 15 },
  { id: "pushing-attack", label: "Pushing Attack: push 15 ft", mode: "away", feet: 15 },
  { id: "forceful-blow", label: "Forceful Blow: push 15 ft", mode: "away", feet: 15 },
  { id: "gust", label: "Gust of Wind: 15 ft along the line (pick a direction)", mode: "n", feet: 15 },
  { id: "shield-bash", label: "Shield Master: push 5 ft", mode: "away", feet: 5 },
  { id: "charger", label: "Charger: push 10 ft", mode: "away", feet: 10 },
  { id: "crusher", label: "Crusher: move 5 ft (pick a direction)", mode: "n", feet: 5 },
  { id: "thorn-whip", label: "Thorn Whip: pull 10 ft", mode: "toward", feet: 10, maxSize: "lg" },
  { id: "vine", label: "Grasping Vine: pull 30 ft", mode: "toward", feet: 30 },
  { id: "telekinesis", label: "Telekinesis: move 30 ft (pick a direction)", mode: "n", feet: 30, maxSize: "huge", restrain: "sourceEnd" },
  { id: "ram", label: "Ring of the Ram: push 5 ft per charge", mode: "away", feet: 5 },
  { id: "cavalier", label: "Shield of the Cavalier: push 10 ft and Prone", mode: "away", feet: 10, prone: true },
  { id: "telekinetic-thrust-move", label: "Telekinetic Thrust: move 10 ft (pick a direction)", mode: "n", feet: 10 },
  { id: "telekinetic-thrust-prone", label: "Telekinetic Thrust: Prone", mode: "away", feet: 0, prone: true },
  { id: "elemental-away", label: "Elemental Attunement: push 10 ft", mode: "away", feet: 10 },
  { id: "elemental-toward", label: "Elemental Attunement: pull 10 ft", mode: "toward", feet: 10 },
  { id: "topple", label: "Open Hand Topple: Prone", mode: "away", feet: 0, prone: true },
  { id: "wrath-sea", label: "Wrath of the Sea: push 15 ft", mode: "away", feet: 15 },
  { id: "eldritch-smite", label: "Eldritch Smite: Prone (Huge or smaller)", mode: "away", feet: 0, prone: true, maxSize: "huge" },
  { id: "wilds-ram", label: "Power of the Wilds, Ram: Prone (Large or smaller)", mode: "away", feet: 0, prone: true, maxSize: "lg" },
  { id: "beasts-strike", label: "Beast's Strike: Prone (Large or smaller)", mode: "away", feet: 0, prone: true, maxSize: "lg" },
  { id: "telekinetic-movement", label: "Telekinetic Movement: move 30 ft (pick a direction)", mode: "n", feet: 30 },
  // B43 28.1c. grapple {dc}: Grappled with that escape DC after the move; restrain "sourceEnd": Restrained until the end of the
  // source's next turn; smallerThanSource: the target is at least one size smaller than the user; origin "pick": away from a picked token.
  { id: "telekinetic-shove-away", label: "Telekinetic Shove: push 5 ft", mode: "away", feet: 5 },
  { id: "telekinetic-shove-toward", label: "Telekinetic Shove: pull 5 ft", mode: "toward", feet: 5 },
  { id: "shield-bash-prone", label: "Shield Master: Prone", mode: "away", feet: 0, prone: true },
  { id: "hills-tumble", label: "Hill's Tumble: Prone (Large or smaller)", mode: "away", feet: 0, prone: true, maxSize: "lg" },
  { id: "yolande", label: "Yolande's Regal Presence: push 10 ft and Prone", mode: "away", feet: 10, prone: true },
  { id: "knock-prone-med", label: "Prone on a hit (Medium or smaller): Wolf, Sled Dog, Arcane Whip, Crooked Staff", mode: "away", feet: 0, prone: true, maxSize: "med" },
  { id: "knock-prone-lg", label: "Prone on a hit (Large or smaller): Dire Wolf, Mastiff, Brown Bear, Tiger, Battering Mace", mode: "away", feet: 0, prone: true, maxSize: "lg" },
  { id: "charge-prone-med", label: "Charge: Prone (Medium or smaller): Boar", mode: "away", feet: 0, prone: true, maxSize: "med" },
  { id: "charge-prone-lg", label: "Charge: Prone (Large or smaller): Elk, Giant Goat, Warhorse, Triceratops", mode: "away", feet: 0, prone: true, maxSize: "lg" },
  { id: "charge-prone-huge", label: "Charge: Prone (Huge or smaller): Elephant", mode: "away", feet: 0, prone: true, maxSize: "huge" },
  { id: "erupting-spellpower", label: "Erupting Spellpower: Prone", mode: "away", feet: 0, prone: true },
  { id: "energy-pulse", label: "Energy Pulse: Prone (Medium or smaller)", mode: "away", feet: 0, prone: true, maxSize: "med" },
  { id: "marids-surge", label: "Marid's Surge: Prone", mode: "away", feet: 0, prone: true },
  { id: "tramontane", label: "Grasping Tendrils: pull 20 ft and Grappled", mode: "toward", feet: 20, grapple: { dc: 15 } },
  { id: "dissuader-repel", label: "Dissuader, Repel: push 30 ft", mode: "away", feet: 30 },
  { id: "force-demolisher-away", label: "Force Demolisher: push 10 ft", mode: "away", feet: 10, smallerThanSource: true },
  { id: "force-demolisher-toward", label: "Force Demolisher: pull 10 ft", mode: "toward", feet: 10, smallerThanSource: true },
  { id: "guardian-pull", label: "Guardian Armor: pull 25 ft (Huge or smaller)", mode: "toward", feet: 25, maxSize: "huge" },
  { id: "repulsion-shield", label: "Repulsion Shield: push 15 ft (Large or smaller)", mode: "away", feet: 15, maxSize: "lg" },
  { id: "force-ballista", label: "Force Ballista: push 5 ft from the cannon", mode: "away", feet: 5, origin: "pick" },
  // 2024 Monster Manual pushes and pulls (0.69.0). The creature using it is the source; sizes as its stat block says.
  { id: "mm-repulsion-30", label: "Repulsion Breath (Bronze Dragon Wyrmling): push 30 ft and Prone", mode: "away", feet: 30, prone: true },
  { id: "mm-repulsion-40", label: "Repulsion Breath (Young Bronze Dragon): push 40 ft and Prone", mode: "away", feet: 40, prone: true },
  { id: "mm-repulsion-60", label: "Repulsion Breath (adult and ancient bronze dragons): push 60 ft and Prone", mode: "away", feet: 60, prone: true },
  { id: "mm-cold-gale", label: "Cold Gale: push 30 ft", mode: "away", feet: 30 },
  { id: "mm-whirlwind", label: "Whirlwind (Air Elemental): push 20 ft and Prone", mode: "away", feet: 20, prone: true },
  { id: "mm-water-jet", label: "Water Jet (Marid): push 20 ft and Prone (Huge or smaller)", mode: "away", feet: 20, prone: true, maxSize: "huge" },
  { id: "mm-brutal-gore", label: "Brutal Gore (Goristro): push 20 ft and Prone (Huge or smaller)", mode: "away", feet: 20, prone: true, maxSize: "huge" },
  { id: "mm-colossus-slam", label: "Slam (Colossus): push 20 ft", mode: "away", feet: 20 },
  { id: "mm-hammer-throw", label: "Hammer Throw (Fire Giant): push 15 ft", mode: "away", feet: 15 },
  { id: "mm-poltergeist", label: "Telekinetic Thrust (Poltergeist): push 30 ft", mode: "away", feet: 30 },
  { id: "mm-watery-rebuke", label: "Watery Rebuke (Merfolk Wavebender): push 30 ft (Large or smaller)", mode: "away", feet: 30, maxSize: "lg" },
  { id: "mm-warhammer", label: "Warhammer (Tough Boss): push 10 ft (Large or smaller)", mode: "away", feet: 10, maxSize: "lg" },
  { id: "mm-satyr-hooves", label: "Hooves (Satyr): push 10 ft (Medium or smaller)", mode: "away", feet: 10, maxSize: "med" },
  { id: "mm-flame-whip", label: "Flame Whip (Balor): pull 25 ft and Prone (Huge or smaller)", mode: "toward", feet: 25, prone: true, maxSize: "huge" },
  { id: "mm-reel-roper", label: "Reel (Roper): pull 30 ft", mode: "toward", feet: 30 },
  { id: "mm-reel-ettercap", label: "Reel (Ettercap): pull 25 ft", mode: "toward", feet: 25 },
  { id: "mm-infernal-chain", label: "Conjure Infernal Chain (Chain Devil): pull 30 ft (Large or smaller)", mode: "toward", feet: 30, maxSize: "lg" },
  { id: "mm-harpoon", label: "Harpoon (Merrow): pull 15 ft (Large or smaller)", mode: "toward", feet: 15, maxSize: "lg" },
  { id: "mm-grasping-root", label: "Grasping Root (Tree Blight): pull 10 ft and Grappled", mode: "toward", feet: 10, grapple: { dc: 16 } },
  { id: "mm-squid", label: "Tentacle (Giant Squid): pull 10 ft (Huge or smaller)", mode: "toward", feet: 10, maxSize: "huge" },
  { id: "mm-charged-tendril", label: "Charged Tendril (Shambling Mound): pull 5 ft (Medium or smaller)", mode: "toward", feet: 5, maxSize: "med" },
  { id: "mm-hook-toward", label: "Hook (Hook Horror): pull 5 ft (Large or smaller)", mode: "toward", feet: 5, maxSize: "lg" },
  { id: "mm-hook-away", label: "Hook (Hook Horror): push 5 ft (Large or smaller)", mode: "away", feet: 5, maxSize: "lg" },
  { id: "mm-elemental-claw-toward", label: "Elemental Claw (cultist): pull 10 ft (Medium or smaller)", mode: "toward", feet: 10, maxSize: "med" },
  { id: "mm-elemental-claw-away", label: "Elemental Claw (cultist): push 10 ft (Medium or smaller)", mode: "away", feet: 10, maxSize: "med" }
];

const SIZE_ORDER = ["tiny", "sm", "med", "lg", "huge", "grg"];
/** May a preset with a size limit act on a creature of this size? */
export const sizeAllowed = (maxSize, size) => !maxSize || !(SIZE_ORDER.indexOf(size) > SIZE_ORDER.indexOf(maxSize));

/** Why a preset can't act on this target, or null (Too big for ..., or not smaller than the user). */
export function presetRefusal(preset, { userSize, targetSize }) {
  if (!sizeAllowed(preset.maxSize, targetSize)) return `Too big for ${preset.label}`;
  if (preset.smallerThanSource && !(sizeIndex(targetSize) < sizeIndex(userSize))) return `Too big for ${preset.label}`;
  return null;
}

/** Groundling Claw and the like: may the grab hit a creature of this size? */
export const grabSizeOk = (entry, size) => sizeAllowed(entry.maxSize, size);

/** Grabs that refuse a target above a size: the source item's name and the start of its creature's name (book: the Claw of a Groundling). */
export const GRAB_LIMITS = [{ item: "Claw", from: "Groundling", maxSize: "med" }];

/**
 * Stand as One (Tyro of the Gauntlet): friends within 5 ft of the creature about to be moved who can stop it.
 * @param {{name, items: string[], reactionUsed: boolean, distance: number, friendly: boolean}[]} others
 */
export const standAsOne = others => others.filter(o => o.friendly && !o.reactionUsed && o.distance <= 5
  && o.items.some(n => String(n).trim().toLowerCase() === "stand as one"));

/** Is Flight Plan's grapple handling on? Here, not in grapple.mjs, so disengage.mjs needs no grapple import (FP-5). */
export function grappleOn() {
  try { return game.settings.get(MODULE_ID, "grapple") !== false; } catch { return false; }
}
