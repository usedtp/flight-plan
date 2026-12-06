/**
 * Help allies spots and ranking (05b 18.4, B93). Pure: squares in, squares out. A square is {x, y}; a creature may have
 * width and height in squares. Spots are suggestions, best first: the player clicks the square.
 */
import { flanksAny } from "./flank-core.mjs";
import { nearestOffset, squareFeet } from "./geometry.mjs";

const FEET = 5;
const FLANK = "Flanking (house rule)";
const box = c => ({ x: c.x, y: c.y, w: c.width ?? 1, h: c.height ?? 1 });
/** Squares between a square and a creature: 0 inside it, 1 beside it. */
export function squaresTo(s, c) {
  const b = box(c);
  return Math.max(b.x - s.x, s.x - (b.x + b.w - 1), b.y - s.y, s.y - (b.y + b.h - 1), 0);
}
/** Feet from a square to a creature, by the grid's diagonal rule. */
export const feetTo = (s, c, feet = squareFeet) => feet(...nearestOffset(s, c));
const centre = c => ({ x: c.x + (c.width ?? 1) / 2, y: c.y + (c.height ?? 1) / 2 });
const line = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Free squares within movement (or within a range) of where you stand. */
export function reachable({ you, speed, occupied = [], blocked = null, bounds = null, feet = squareFeet }) {
  const out = [];
  const n = Math.floor(speed / FEET);
  for (let x = you.x - n; x <= you.x + n; x++) {
    for (let y = you.y - n; y <= you.y + n; y++) {
      const s = { x, y };
      if (bounds && (x < 0 || y < 0 || x >= bounds.width || y >= bounds.height)) continue;
      if (occupied.some(c => squaresTo(s, c) === 0)) continue;
      const cost = feet(x - you.x, y - you.y);
      if (cost > speed || (cost && blocked?.(you, s))) continue;
      out.push({ ...s, cost });
    }
  }
  return out;
}

const spot = (s, parts) => ({ stand: { x: s.x, y: s.y }, line2: [...parts, s.cost ? `move ${s.cost} ft` : "stay here"].filter(Boolean).join(" · ") });

/** Which ally: who gains most from Advantage first (Sneak Attack), then the nearest. */
export function helpAllies(list) {
  const gain = a => ((a.features ?? []).includes("Sneak Attack") ? 0 : 1);
  return [...list].sort((a, b) => gain(a) - gain(b) || (a.feet ?? 0) - (b.feet ?? 0));
}

/** Spots within 5 ft of the creature to distract (or to help): beside the ally first, then beside fewer other enemies. */
export function helpSpots({ you, enemy, ally = null, speed = 0, enemies = [], occupied = [], blocked = null, bounds = null, limit = 5, flankers = [], feet }) {
  // 18.8: flankers is empty while the house rule is off. Helping a check passes the ally as the enemy: nothing to flank.
  const flank = s => (ally !== enemy && flanksAny(s, flankers, [enemy]) ? 1 : 0);
  const withAlly = s => (ally && ally !== enemy && squaresTo(s, ally) === 1 ? 1 : 0);
  const others = s => enemies.filter(e => e !== enemy && squaresTo(s, e) === 1).length;
  return reachable({ you, speed, occupied: [...occupied, enemy], blocked, bounds, feet })
    .filter(s => squaresTo(s, enemy) === 1)
    .sort((a, b) => flank(b) - flank(a) || withAlly(b) - withAlly(a) || others(a) - others(b) || a.cost - b.cost)
    .slice(0, limit)
    .map(s => spot(s, [flank(s) ? FLANK : "", withAlly(s) ? "beside the ally too" : "", others(s) ? `${others(s)} more enemy beside you` : ""]));
}

/**
 * Guard spots: between the ally and the most enemies and touching them, so going round you leaves your reach
 * (Opportunity Attack). With Protection or Interception, within 5 ft of the ally first (PHB p265).
 */
export function guardSpots({ you, ally, enemies = [], protection = false, speed = 0, occupied = [], blocked = null, bounds = null, limit = 5, flankers = [], feet }) {
  const score = s => {
    const between = enemies.filter(e => squaresTo(s, e) + squaresTo(s, ally) <= squaresTo(ally, e)).length;
    const contact = enemies.filter(e => squaresTo(s, e) === 1).length;
    const off = enemies.reduce((sum, e) => sum + line(centre(s), centre(e)) + line(centre(s), centre(ally)) - line(centre(ally), centre(e)), 0);
    return { between, contact, near: squaresTo(s, ally) === 1 ? 1 : 0, off, flank: flanksAny(s, flankers, enemies) ? 1 : 0 };
  };
  return reachable({ you, speed, occupied: [...occupied, ally, ...enemies], blocked, bounds, feet })
    .map(s => ({ ...s, ...score(s) }))
    .filter(s => s.between || (protection && s.near))
    .sort((a, b) => b.flank - a.flank || (protection ? b.near - a.near : 0) || b.between - a.between || b.contact - a.contact || b.near - a.near || a.off - b.off || a.cost - b.cost)
    .slice(0, limit)
    .map(s => spot(s, [s.flank ? FLANK : "", s.between ? `between ${s.between} ${s.between === 1 ? "enemy" : "enemies"}` : "", s.contact ? "you can attack" : "",
      protection && s.near ? "Protection or Interception reaches" : ""]));
}

/** Where a summon appears: a fighting one beside the nearest enemy in range, a steed or helper beside you. */
export function summonSpots({ kind, you, enemies = [], range = 0, occupied = [], blocked = null, bounds = null, limit = 5, feet }) {
  const free = reachable({ you, speed: range, occupied: [...occupied, you], blocked, bounds, feet });
  const near = kind === "beside" ? [...enemies].sort((a, b) => squaresTo(you, a) - squaresTo(you, b)).find(e => free.some(s => squaresTo(s, e) === 1)) : null;
  const at = near ?? you;
  return free.filter(s => squaresTo(s, at) === 1).sort((a, b) => a.cost - b.cost).slice(0, limit)
    .map(s => ({ stand: { x: s.x, y: s.y }, line2: [near ? `beside ${near.name ?? "the enemy"}` : "beside you", `${s.cost} ft away`].join(" · ") }));
}
