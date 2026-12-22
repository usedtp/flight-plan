/**
 * Crossing walls: what is beyond (05 section 15). No Foundry globals, so it can be tested in Node.
 *
 * A wall is { id, c: [x0, y0, x1, y1], move, door, ds, dir, levels, ground }.
 * Sides are left and right of the wall's start to end, as seen on the map (y grows southwards).
 * A wall chain is a run of walls joined end to end. It stops where three or more walls meet.
 */

const EPS = 1e-6;

export const GROUND = {
  real: "Real wall",
  normal: "Normal ground",
  difficult: "Difficult Terrain",
  swim: "Water: swim",
  climb: "Climb N ft",
  drop: "Drop N ft",
  stone: "Earth or stone (Earth Glide and Tunneler burrow through)",
  // 0.81.0 (MM 2024): Ice Walk crosses Difficult Terrain of ice or snow at no extra cost; Amorphous moves through a space
  // as narrow as 1 inch at no extra cost. Only the GM knows the ground is ice, or the wall a gap.
  ice: "Ice or snow (Difficult Terrain; Ice Walk crosses it freely)",
  gap: "Narrow gap (only Amorphous squeezes through)"
};
/** Ground that lasts until the next wall crossed. */
const LASTS = new Set(["difficult", "swim", "ice"]);
export const NEEDS_FEET = new Set(["climb", "drop"]);

export const otherSide = side => (side === "left" ? "right" : "left");

/** Which side of a wall a point is on, or null on the line itself. */
export function sideOf(c, p) {
  const [ax, ay, bx, by] = c;
  const cross = (bx - ax) * (p.y - ay) - (by - ay) * (p.x - ax);
  if (Math.abs(cross) < EPS) return null;
  return cross > 0 ? "right" : "left";
}

/**
 * Does the move from a to b cross the wall? A move that starts on the wall does not; one that ends on it does.
 * @returns {{t:number, side:string}|null}  t: how far along the move; side: the side it comes from
 */
export function crossing(a, b, c) {
  const [x0, y0, x1, y1] = c;
  const rx = b.x - a.x, ry = b.y - a.y, sx = x1 - x0, sy = y1 - y0;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < EPS) return null;
  const t = ((x0 - a.x) * sy - (y0 - a.y) * sx) / den;
  const u = ((x0 - a.x) * ry - (y0 - a.y) * rx) / den;
  if (t <= EPS || t > 1 + EPS || u < -EPS || u > 1 + EPS) return null;
  const side = sideOf(c, a);
  return side ? { t, side } : null;
}

const open = w => w.door > 0 && w.ds === 1;

/** Walls that can stop this movement. restriction is the movement action's `walls` setting. */
export function blockingWalls(walls, { restriction = "move", level = null } = {}) {
  if (!restriction) return [];
  return walls.filter(w => (w[restriction] ?? 0) > 0 && !open(w)
    && (!level || !w.levels?.length || w.levels.includes(level)));
}

const key = (x, y) => `${Math.round(x)},${Math.round(y)}`;
const ends = w => [key(w.c[0], w.c[1]), key(w.c[2], w.c[3])];

/**
 * The chain a wall belongs to. Doors are never part of one.
 * @returns {{id:string, flipped:boolean}[]}  flipped: its left is the asked wall's right
 */
export function chainOf(walls, id) {
  const plain = walls.filter(w => !w.door && (w.move ?? 0) > 0);
  const first = plain.find(w => w.id === id);
  if (!first) return [];
  const at = new Map();
  for (const w of plain) for (const p of ends(w)) at.set(p, [...(at.get(p) ?? []), w]);
  const seen = new Map([[first.id, false]]);
  const queue = [first];
  while (queue.length) {
    const w = queue.shift();
    ends(w).forEach((p, end) => {
      const here = at.get(p);
      if (here.length !== 2) return;
      const next = here.find(o => o.id !== w.id);
      if (!next || seen.has(next.id)) return;
      // Drawn the same way: one wall's end is the other's start.
      const same = ends(next).indexOf(p) !== end;
      seen.set(next.id, same ? seen.get(w.id) : !seen.get(w.id));
      queue.push(next);
    });
  }
  return [...seen].map(([wallId, flipped]) => ({ id: wallId, flipped }));
}

/** A usable stored answer, or null. */
export function answerOf(ground) {
  if (!ground || !GROUND[ground.type]) return null;
  const feet = Number(ground.feet) || 0;
  if (NEEDS_FEET.has(ground.type) && feet <= 0) return null;
  return { type: ground.type, feet };
}

/**
 * Everything each step of a path crosses.
 * @param {{x:number,y:number}[]} centers  the token's centre at each step
 * @param {function} walls    (stepIndex) => walls that can stop that step
 * @param {function} answer   (wall, side) => answer or null
 * @param {function} skip     (stepIndex) => true for a step that passes walls anyway (teleport)
 * @param {function} oneWay   (wall, a, b) => false when a one-way wall lets this step pass
 * @returns {Map<number, {wall, side, answer, door}[]>}  nearest wall first
 */
export function crossingsOf(centers, { walls, answer, skip = () => false, oneWay = () => true }) {
  const out = new Map();
  for (let i = 1; i < centers.length; i++) {
    if (skip(i)) continue;
    const a = centers[i - 1], b = centers[i];
    const found = [];
    for (const wall of walls(i)) {
      const hit = crossing(a, b, wall.c);
      if (!hit || (wall.dir && !oneWay(wall, a, b))) continue;
      found.push({ wall, side: hit.side, t: hit.t, door: !!wall.door, answer: wall.door ? { type: "real", feet: 0 } : answer(wall, hit.side) });
    }
    if (found.length) out.set(i, found.sort((x, y) => x.t - y.t));
  }
  return out;
}

/**
 * Walk the crossings in order. The path ends before a Real, unanswered or (for a jump) nothing else.
 * Difficult Terrain and Water: swim last until the next wall crossed.
 * @param {number} count             steps in the path
 * @param {Map} crossings            from crossingsOf
 * @param {function} isJump          (stepIndex) => the step is a jump
 * @param {function} flies           (stepIndex) => the step is flown: a Drop is no fall
 * @param {string|null} start        ground the path starts in
 */
export function walkWalls(count, crossings, { isJump = () => false, flies = () => false, start = null, through = () => null } = {}) {
  const ground = new Array(count).fill(null);
  const climbs = new Array(count).fill(0);
  const passes = [];
  const drops = [];
  let now = start;
  let stop = null;
  for (let i = 1; i < count; i++) {
    const here = crossings.get(i);
    if (here) {
      // through(i, x): {difficult} when this creature passes the wall anyway (Incorporeal Movement, Earth Glide).
      const past = here.map(x => through(i, x));
      const bad = here.find((x, k) => !past[k] && (!x.answer || x.answer.type === "real" || x.answer.type === "stone" || x.answer.type === "gap"));
      if (bad) {
        stop = { index: i, wallId: bad.wall.id, side: bad.side, ask: !bad.answer && !bad.door };
        break;
      }
      for (const [k, x] of here.entries()) {
        if (past[k]) {
          const beyond = x.answer?.type;
          if (!isJump(i)) now = LASTS.has(beyond) ? beyond : null;
          passes.push({ step: i, wallId: x.wall.id, side: x.side, type: "through", feet: 0, jump: isJump(i), difficult: !!past[k].difficult });
          continue;
        }
        const type = x.answer.type;
        // A jump passes over: it is not priced by the ground.
        if (!isJump(i)) {
          now = LASTS.has(type) ? type : null;
          if (type === "climb") climbs[i] += x.answer.feet;
          if (type === "drop" && !flies(i)) drops.push({ step: i, feet: x.answer.feet });
        } else now = null;
        passes.push({ step: i, wallId: x.wall.id, side: x.side, type, feet: x.answer.feet, jump: isJump(i) });
      }
    }
    if (!isJump(i)) ground[i] = now;
  }
  // A fall ends the move.
  const fall = drops[0] ?? null;
  const length = Math.min(stop ? stop.index : count, fall ? fall.step + 1 : count);
  return { ground, climbs, passes, stop: stop && stop.index <= length ? stop : null, fall, length };
}

/** Movement for climbing N ft at a wall: N x 2, or N with a Climb Speed. Ignore terrain: N. */
export const climbCost = (feet, { climbSpeed = false, ignore = false } = {}) => (climbSpeed || ignore ? feet : feet * 2);

/** "from the north side": the compass direction of a side of a wall. */
export function sideName(c, side) {
  const [ax, ay, bx, by] = c;
  // The right-hand normal on a map whose y grows southwards.
  let nx = -(by - ay), ny = bx - ax;
  if (side === "left") { nx = -nx; ny = -ny; }
  const bearing = (Math.atan2(nx, -ny) * 180 / Math.PI + 360) % 360;
  return ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"][Math.round(bearing / 45) % 8];
}
