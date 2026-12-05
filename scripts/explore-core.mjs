/**
 * Exploration spots and ranking (05b 18.6, B76). Pure: squares in, squares out. Spots are suggestions, best first:
 * the player clicks the square.
 */
import { reachable, squaresTo } from "./help-core.mjs";

const FEET = 5;
const inReach = (s, enemies) => enemies.some(e => squaresTo(s, e) * FEET <= (e.reach ?? FEET));
const straight = (s, you) => Math.hypot(s.x - you.x, s.y - you.y);
const reachText = s => (s.safe ? "out of enemy reach" : "in enemy reach");
const spot = (s, parts) => ({ stand: { x: s.x, y: s.y }, line2: [...parts, s.cost ? `move ${s.cost} ft` : "stay here"].filter(Boolean).join(" · ") });
const safest = you => (a, b) => b.safe - a.safe || a.cost - b.cost || straight(a, you) - straight(b, you);

/** Search: a clear line to the target (when there is one), out of enemy reach first, then the shortest move. */
export function searchSpots({ you, speed = 0, enemies = [], target = null, sees = () => true, occupied = [], blocked = null, bounds = null, limit = 5 }) {
  return reachable({ you, speed, occupied, blocked, bounds })
    .filter(s => !target || sees(s, target))
    .map(s => ({ ...s, safe: !inReach(s, enemies) }))
    .sort(safest(you))
    .slice(0, limit)
    .map(s => spot(s, [target ? `clear line to ${target.name ?? "it"}` : "", reachText(s)]));
}

/** Squares within `within` feet of a creature or a door: out of enemy reach first, then the shortest move. */
export function nearSpots({ you, speed = 0, enemies = [], target, within = FEET, occupied = [], blocked = null, bounds = null, limit = 5 }) {
  return reachable({ you, speed, occupied, blocked, bounds })
    .filter(s => squaresTo(s, target) * FEET <= within && squaresTo(s, target) > 0)
    .map(s => ({ ...s, safe: !inReach(s, enemies) }))
    .sort(safest(you))
    .slice(0, limit)
    .map(s => spot(s, [`within ${within} ft`, reachText(s)]));
}

/** Where to lay gear that slows enemies down: out of their reach, as close to the nearest as that allows. */
export function slowSpots({ you, speed = 0, enemies = [], occupied = [], blocked = null, bounds = null, limit = 5 }) {
  const near = s => Math.min(Infinity, ...enemies.map(e => squaresTo(s, e)));
  return reachable({ you, speed, occupied, blocked, bounds })
    .map(s => ({ ...s, safe: !inReach(s, enemies), far: near(s) }))
    .sort((a, b) => b.safe - a.safe || a.far - b.far || a.cost - b.cost || straight(a, you) - straight(b, you))
    .slice(0, limit)
    .map(s => spot(s, [reachText(s), Number.isFinite(s.far) ? `${s.far * FEET} ft from the nearest enemy` : ""]));
}
