/**
 * Get away and Stay safe spots and ranking (05b 18.5, B76). Pure: squares in, squares out. A square is {x, y}; a creature
 * may have width and height in squares. Spots are suggestions, best first: the player clicks the square.
 */
import { feetTo, reachable, squaresTo } from "./help-core.mjs";

const FEET = 5;
const spot = (s, parts) => ({ stand: { x: s.x, y: s.y }, line2: [...parts, s.cost ? `move ${s.cost} ft` : "stay here"].filter(Boolean).join(" · ") });
const nearest = (s, enemies, feet) => Math.min(Infinity, ...enemies.map(e => feetTo(s, e, feet)));

/** Retreat: out of every enemy's reach; out of sight first, then farthest from the nearest enemy. */
export function retreatSpots({ you, speed = 0, enemies = [], reach = FEET, sees = () => true, occupied = [], blocked = null, bounds = null, limit = 5, feet }) {
  return reachable({ you, speed, occupied, blocked, bounds, feet })
    .filter(s => enemies.every(e => feetTo(s, e, feet) > (e.reach ?? reach)))
    .map(s => ({ ...s, hidden: enemies.every(e => !sees(e, s)), far: nearest(s, enemies, feet) }))
    .sort((a, b) => b.hidden - a.hidden || b.far - a.far || a.cost - b.cost)
    .slice(0, limit)
    .map(s => spot(s, [s.hidden ? "out of sight" : "in sight", Number.isFinite(s.far) ? `${s.far} ft from the nearest enemy` : ""]));
}

/** Hiding spots: no enemy sees the square (PHB Hide: out of any enemy's line of sight), nearest first. */
export function hideSpots({ you, speed = 0, enemies = [], sees = () => true, occupied = [], blocked = null, bounds = null, limit = 5, feet }) {
  return reachable({ you, speed, occupied, blocked, bounds, feet })
    .filter(s => enemies.every(e => !sees(e, s)))
    .sort((a, b) => a.cost - b.cost)
    .slice(0, limit)
    .map(s => spot(s, ["out of every enemy's sight"]));
}

const key = s => `${s.x},${s.y}`;
const line = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Squares outside every area that hurts, nearest first. hazards: [{name, squares}] (hinder.mjs hinderScene). */
export function hazardSquares({ you, speed = 0, hazards = [], occupied = [], blocked = null, bounds = null, limit = 5, feet }) {
  const areas = hazards.map(h => ({ name: h.name, keys: new Set(h.squares.map(key)) }));
  const here = areas.filter(a => a.keys.has(key(you)));
  const names = [...new Set((here.length ? here : areas).map(a => a.name))].join(", ");
  return reachable({ you, speed, occupied, blocked, bounds, feet })
    .filter(s => !areas.some(a => a.keys.has(key(s))))
    .sort((a, b) => a.cost - b.cost || line(a, you) - line(b, you))
    .slice(0, limit)
    .map(s => spot(s, [`outside ${names}`]));
}

const corners = c => {
  const w = c.width ?? 1, h = c.height ?? 1;
  return [{ x: c.x, y: c.y }, { x: c.x + w, y: c.y }, { x: c.x, y: c.y + h }, { x: c.x + w, y: c.y + h }];
};

/**
 * Cover on a grid (DMG p47): from the attacker's best corner to the four corners of the square; 1 or 2 lines blocked is
 * Half Cover (1), 3 or 4 Three-Quarters (2). Total Cover (3) is "cannot be seen": the caller asks that of the sight rules.
 * @param {(from, to) => boolean} blocked  is the line between two grid corners blocked
 */
export function coverLevel(attacker, square, blocked) {
  const best = Math.min(...corners(attacker).map(from => corners(square).filter(to => blocked(from, to)).length));
  return best === 0 ? 0 : best <= 2 ? 1 : 2;
}

const COVER = { 3: "Total Cover", 2: "Three-Quarters Cover", 1: "Half Cover" };

/** Cover spots: behind cover from the most enemies first, then the better cover, then the nearer. */
export function coverSpots({ you, speed = 0, enemies = [], cover = () => 0, occupied = [], blocked = null, bounds = null, limit = 5, feet }) {
  return reachable({ you, speed, occupied, blocked, bounds, feet })
    .map(s => ({ ...s, levels: enemies.map(e => cover(e, s)).filter(Boolean) }))
    .filter(s => s.levels.length)
    .sort((a, b) => b.levels.length - a.levels.length || b.levels.reduce((n, x) => n + x, 0) - a.levels.reduce((n, x) => n + x, 0) || a.cost - b.cost)
    .slice(0, limit)
    .map(s => spot(s, [3, 2, 1].map(l => { const n = s.levels.filter(x => x === l).length; return n ? `${COVER[l]} from ${n}` : ""; })));
}
