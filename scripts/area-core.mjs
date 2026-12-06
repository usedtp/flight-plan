/**
 * Areas of effect on the grid (05b 18.2, B60). Pure: no Foundry calls. Every length here is in grid squares, except
 * the area's size and width, a spell's range and Speed, which are in feet (5 ft a square).
 *
 * A square counts when the area covers at least half of it (DMG 2024 p46); a bigger creature counts when any square it
 * occupies counts (no book rule: inferred). A square counts only if a straight line from the point of origin reaches
 * it: Total Cover cuts the area (PHB 2024 p519, rulebooks/phb-2024.txt line 16376); dnd5e does not do this
 * (template-placement.mjs:143). Shapes: PHB p519 and p523 (a cone is as wide as its distance from the origin).
 */

import { nearestOffset, squareFeet } from "./geometry.mjs";

export const FEET = 5;
const EPS = 1e-9;
const N = 6; // samples per side of a square: half of 36 is "at least half"
const CONE_HALF = Math.atan(0.5);

const kindOf = type => ({ sphere: "circle", cylinder: "circle", circle: "circle", cone: "cone", cube: "rect", square: "rect", rect: "rect", line: "line", wall: "line", radius: "emanation", emanation: "emanation" })[type] ?? null;
export const areaKind = kindOf;

/** Is the point inside the shape? origin: point of origin (a cube or square: its top-left corner); source: the creature an Emanation surrounds. */
function holds(kind, size, width, p, origin, direction, source) {
  if (kind === "emanation") {
    const dx = Math.max(source.x - p.x, p.x - (source.x + source.width), 0);
    const dy = Math.max(source.y - p.y, p.y - (source.y + source.height), 0);
    const inside = p.x > source.x && p.x < source.x + source.width && p.y > source.y && p.y < source.y + source.height;
    return !inside && Math.hypot(dx, dy) <= size + EPS;
  }
  const dx = p.x - origin.x, dy = p.y - origin.y;
  if (kind === "circle") return Math.hypot(dx, dy) <= size + EPS;
  if (kind === "rect") return dx >= -EPS && dy >= -EPS && dx <= size + EPS && dy <= size + EPS;
  const dir = (direction * Math.PI) / 180;
  const along = dx * Math.cos(dir) + dy * Math.sin(dir);
  const across = -dx * Math.sin(dir) + dy * Math.cos(dir);
  if (kind === "line") return along >= -EPS && along <= size + EPS && Math.abs(across) <= width / 2 + EPS;
  const dist = Math.hypot(dx, dy);
  if (dist > size + EPS) return false;
  return dist < EPS || Math.abs(Math.atan2(across, along)) <= CONE_HALF + 1e-6;
}

/** Do the two segments touch or cross? */
function crosses(a, b, c, d) {
  const side = (p, q, r) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  const s1 = side(a, b, c), s2 = side(a, b, d), s3 = side(c, d, a), s4 = side(c, d, b);
  return s1 * s2 <= 0 && s3 * s4 <= 0 && !(s1 === 0 && s2 === 0);
}

/** (a, b) => is the straight line blocked, from wall segments [x1, y1, x2, y2] and/or a caller's own test. */
function blocker({ walls, blocked }) {
  if (!walls?.length && !blocked) return null;
  return (a, b) => (walls ?? []).some(w => crosses(a, b, { x: w[0], y: w[1] }, { x: w[2], y: w[3] })) || !!blocked?.(a, b);
}

const COVER_POINTS = [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]];

/**
 * The squares {x, y} (top-left, in squares) an area covers.
 * @param {{type: string, size: number, width?: number}} area   size and width in feet
 * @param {object} o  origin {x, y}, direction (degrees), source {x, y, width, height}, walls, blocked(a, b), bounds
 */
export function coveredSquares(area, { origin = null, direction = 0, source = null, walls = null, blocked = null, bounds = null } = {}) {
  const kind = kindOf(area?.type);
  const size = Number(area?.size) / FEET;
  if (!kind || !(size > 0)) return [];
  const width = Number(area.width || FEET) / FEET;
  const from = kind === "emanation" ? { x: source.x + source.width / 2, y: source.y + source.height / 2 } : origin;
  const reach = size + width;
  const box = kind === "emanation" ? { x0: source.x - size, y0: source.y - size, x1: source.x + source.width + size, y1: source.y + source.height + size }
    : kind === "rect" ? { x0: origin.x, y0: origin.y, x1: origin.x + size, y1: origin.y + size }
      : { x0: origin.x - reach, y0: origin.y - reach, x1: origin.x + reach, y1: origin.y + reach };
  const cut = blocker({ walls, blocked });
  const out = [];
  for (let x = Math.floor(box.x0); x < Math.ceil(box.x1); x++) {
    for (let y = Math.floor(box.y0); y < Math.ceil(box.y1); y++) {
      if (bounds && (x < 0 || y < 0 || x >= bounds.width || y >= bounds.height)) continue;
      let n = 0;
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
        if (holds(kind, size, width, { x: x + (i + 0.5) / N, y: y + (j + 0.5) / N }, origin, direction, source)) n++;
      }
      if (n * 2 < N * N) continue;
      if (cut && COVER_POINTS.every(([u, v]) => cut(from, { x: x + u, y: y + v }))) continue;
      out.push({ x, y });
    }
  }
  return out;
}

const k = (x, y) => (x + 512) * 4096 + (y + 512);
function cellsOf(c) {
  const out = [];
  for (let i = 0; i < (c.width ?? 1); i++) for (let j = 0; j < (c.height ?? 1); j++) out.push({ x: c.x + i, y: c.y + j });
  return out;
}

/** Is a creature {x, y, width, height} in the covered squares? Any one of its squares counts. */
export function inArea(creature, squares) {
  const set = new Set(squares.map(s => k(s.x, s.y)));
  return cellsOf(creature).some(c => set.has(k(c.x, c.y)));
}

/** Squares between two spaces: 0 when they touch (so 5 ft apart). */
const gap = (a, b) => Math.max(a.x - (b.x + (b.width ?? 1)), b.x - (a.x + (a.width ?? 1)), a.y - (b.y + (b.height ?? 1)), b.y - (a.y + (a.height ?? 1)), 0);
const overlaps = (a, b) => a.x < b.x + (b.width ?? 1) && b.x < a.x + (a.width ?? 1) && a.y < b.y + (b.height ?? 1) && b.y < a.y + (a.height ?? 1);

/** Where a self-origin area can start, round a creature standing at (0, 0): faces and corners, aimed outward. */
function selfPlacements(kind, size, w, h) {
  if (kind === "emanation") return [{ origin: null, direction: 0 }];
  if (kind === "rect") {
    const s = Math.ceil(size);
    const out = [];
    for (let y = 1 - s; y < h; y++) out.push({ origin: { x: w, y } }, { origin: { x: -s, y } });
    for (let x = 1 - s; x < w; x++) out.push({ origin: { x, y: h } }, { origin: { x, y: -s } });
    out.push({ origin: { x: w, y: h } }, { origin: { x: -s, y: h } }, { origin: { x: w, y: -s } }, { origin: { x: -s, y: -s } });
    return out;
  }
  const points = [[w, h / 2, 0], [w, h, 45], [w / 2, h, 90], [0, h, 135], [0, h / 2, 180], [0, 0, 225], [w / 2, 0, 270], [w, 0, 315]];
  return points.flatMap(([x, y, dir]) => [-22.5, 0, 22.5].map(turn => ({ origin: { x, y }, direction: (dir + turn + 360) % 360 })));
}

/**
 * Where to stand and place an area, best first (05b 18.2 step 4): every Must hit creature inside, then most enemies,
 * then fewest allies, then least movement. The module only suggests: the player clicks the square.
 * @param {object} o
 *   area {type, size, width}, self (starts from the caster), range (ft, for a point), caster {x, y, width, height},
 *   speed (ft of movement left), creatures [{id, side: "enemy"|"ally", x, y, width, height, reach}], mustHit [ids],
 *   you "safe" (out of enemy reach) | "any", allies {mode: "avoid"|"pick"|"max", avoid: [ids], safe: [ids]},
 *   walls, blocked, bounds {width, height}, limit
 * @returns {{stand, origin, direction, squares, enemies, allies, moved}[]}  "caster" among allies: your own area catches you
 */
export function aoeSpots({ area, self = false, range = 0, caster, speed = 0, creatures = [], mustHit = [], you = "any", allies = { mode: "avoid" }, walls = null, blocked = null, bounds = null, limit = 8, feet = squareFeet } = {}) {
  const kind = kindOf(area?.type);
  const size = Number(area?.size) / FEET;
  if (!kind || !(size > 0) || !caster) return [];
  const w = caster.width ?? 1, h = caster.height ?? 1;
  const safe = new Set(allies?.safe ?? []);
  const avoid = new Set(allies?.avoid ?? []);
  const enemies = creatures.filter(c => c.side === "enemy");
  const cells = creatures.map(c => ({ c, cells: cellsOf(c) }));

  const stands = [];
  const n = Math.floor(speed / FEET);
  for (let dx = -n; dx <= n; dx++) for (let dy = -n; dy <= n; dy++) {
    const s = { x: caster.x + dx, y: caster.y + dy, width: w, height: h };
    if (bounds && (s.x < 0 || s.y < 0 || s.x + w > bounds.width || s.y + h > bounds.height)) continue;
    if (creatures.some(c => overlaps(s, c))) continue;
    if (you === "safe" && enemies.some(e => Math.max(FEET, feet(...nearestOffset(s, e))) <= (e.reach ?? FEET))) continue;
    const moved = feet(dx, dy);
    if (moved <= speed) stands.push({ ...s, moved });
  }
  stands.sort((a, b) => a.moved - b.moved);

  const found = new Map();
  /** One placement: the shape's squares (relative to base) moved to (bx, by); the caster stands at stand. */
  const consider = (shape, bx, by, stand, origin, direction) => {
    const hitE = [], hitA = [];
    for (const { c, cells: own } of cells) {
      if (!own.some(q => shape.set.has(k(q.x - bx, q.y - by)))) continue;
      if (c.side === "enemy") hitE.push(c.id);
      else if (!safe.has(c.id)) hitA.push(c.id);
    }
    if (!self && cellsOf(stand).some(q => shape.set.has(k(q.x - bx, q.y - by)))) hitA.push("caster");
    if (!hitE.length || mustHit.some(id => !hitE.includes(id))) return;
    if (allies?.mode === "avoid" && hitA.length) return;
    if (allies?.mode === "pick" && hitA.some(id => avoid.has(id))) return;
    const key = `${hitE.join()}|${hitA.join()}|${stand.x},${stand.y}`;
    if (!found.has(key)) found.set(key, { stand: { x: stand.x, y: stand.y }, origin, direction, enemies: hitE, allies: hitA, moved: stand.moved, shape, bx, by });
  };
  const shapeAt = o => {
    const squares = coveredSquares(area, o);
    return { squares, set: new Set(squares.map(s => k(s.x, s.y))) };
  };

  if (self) {
    const placed = selfPlacements(kind, size, w, h).map(p => ({ ...p, direction: p.direction ?? 0, shape: shapeAt({ origin: p.origin, direction: p.direction ?? 0, source: { x: 0, y: 0, width: w, height: h } }) }));
    for (const stand of stands) {
      for (const p of placed) consider(p.shape, stand.x, stand.y, stand, p.origin ? { x: stand.x + p.origin.x, y: stand.y + p.origin.y } : null, p.direction);
    }
  } else {
    const shape = shapeAt({ origin: { x: 0, y: 0 } });
    // Only origins that put at least one enemy square in the area.
    const origins = new Map();
    for (const e of enemies) for (const c of cellsOf(e)) for (const s of shape.squares) {
      const o = { x: c.x - s.x, y: c.y - s.y };
      if (!bounds || (o.x >= 0 && o.y >= 0 && o.x <= bounds.width && o.y <= bounds.height)) origins.set(k(o.x, o.y), o);
    }
    const cut = blocker({ walls, blocked });
    for (const o of origins.values()) {
      const reaches = s => feet(Math.max(s.x - o.x, o.x - (s.x + w), 0), Math.max(s.y - o.y, o.y - (s.y + h), 0)) <= range
        && !cut?.({ x: s.x + w / 2, y: s.y + h / 2 }, o);
      const clear = s => !cellsOf(s).some(q => shape.set.has(k(q.x - o.x, q.y - o.y)));
      const stand = stands.find(s => clear(s) && reaches(s)) ?? stands.find(reaches);
      if (stand) consider(shape, o.x, o.y, stand, o, 0);
    }
  }

  const rank = (a, b) => b.enemies.length - a.enemies.length || a.allies.length - b.allies.length || a.moved - b.moved;
  let list = [...found.values()].sort(rank);
  const absolute = s => s.shape.squares.map(q => ({ x: q.x + s.bx, y: q.y + s.by }));
  if (walls?.length || blocked) {
    // Total Cover is worked out only for the best candidates (a wall ray per square); the rest are not offered.
    list = list.slice(0, limit * 5).flatMap(s => {
      const source = { x: s.stand.x, y: s.stand.y, width: w, height: h };
      const squares = coveredSquares(area, { origin: s.origin, direction: s.direction, source, walls, blocked });
      const kept = id => {
        const c = id === "caster" ? source : creatures.find(x => x.id === id);
        return inArea(c, squares);
      };
      const hitE = s.enemies.filter(kept);
      if (!hitE.length || mustHit.some(id => !hitE.includes(id))) return [];
      return [{ ...s, enemies: hitE, allies: s.allies.filter(kept), squares }];
    }).sort(rank);
  }
  return list.slice(0, limit).map(s => ({ stand: s.stand, origin: s.origin, direction: s.direction, squares: s.squares ?? absolute(s), enemies: s.enemies, allies: s.allies, moved: s.moved }));
}
