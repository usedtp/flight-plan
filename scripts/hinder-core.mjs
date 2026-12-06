/**
 * Grapple and Shove (05b 18.3, B75). Pure: no Foundry calls, so Node tests can check every rule. Squares are
 * {x, y} top-left in grid squares, one square 5 ft. A creature is {x, y, width, height, size, side, name}.
 */
import { nearestOffset, squareFeet } from "./geometry.mjs";

const SIZES = ["tiny", "sm", "med", "lg", "huge", "grg"];
const sizeIndex = s => { const i = SIZES.indexOf(s); return i < 0 ? 2 : i; };
const FEET = 5;
const AROUND = [-1, 0, 1].flatMap(dx => [-1, 0, 1].map(dy => ({ dx, dy }))).filter(d => d.dx || d.dy);

const box = c => ({ x: c.x, y: c.y, w: c.width ?? 1, h: c.height ?? 1 });
/** Feet between two creatures: 5 when they are next to each other. */
export function feetBetween(a, b, feet = squareFeet) {
  return Math.max(FEET, feet(...nearestOffset(a, b)));
}
const squares = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const same = (a, b) => a.x === b.x && a.y === b.y;
const holds = (list, c) => list.some(a => same(a, c));
const inside = (c, bounds) => !bounds || (c.x >= 0 && c.y >= 0 && c.x < bounds.width && c.y < bounds.height);
const nearest = (c, allies) => Math.min(...allies.map(a => squares(c, a)));
const hazardAt = (hazards, c) => hazards.find(z => holds(z.squares, c)) ?? null;

/** Enemies this creature can Grapple or Shove from here (PHB: within reach, no more than one size larger). */
export function grappleTargets(you, creatures, reach = FEET, feet = squareFeet) {
  return creatures.filter(c => c.side === "enemy" && feetBetween(you, c, feet) <= reach && sizeIndex(c.size) <= sizeIndex(you.size) + 1);
}

/** Movement it takes to drag a creature `feet` far (PHB, Grappled: each foot costs 1 extra). */
export const dragCost = (feet, extra = 1) => feet * (1 + extra);

/**
 * Where to drag a grappled creature, best first: through a hazard while you walk beside it, off a ledge, away from
 * your ally. It stays beside you, on one side (Mick 2026-12-03).
 * @param {object} o  you, target, speed (feet left), extra (0 or 1), hazards [{name, squares}], ledge(cell) feet of drop,
 *                    allies, occupied [cells], blocked(from, to), bounds {width, height}
 */
export function dragSpots({ you, target, speed = 0, extra = 1, hazards = [], ledge = null, allies = [], occupied = [], blocked = null, bounds = null, limit = 5, feet = squareFeet }) {
  const steps = Math.floor(speed / dragCost(FEET, extra));
  const drop = c => Number(ledge?.(c)) || 0;
  const free = c => inside(c, bounds) && !holds(occupied, c);
  const start = { x: you.x, y: you.y }, held = { x: target.x, y: target.y };
  const found = new Map();
  for (const side of AROUND) {
    const beside = p => ({ x: p.x + side.dx, y: p.y + side.dy });
    let front = [{ path: [start], dragged: [held], hazard: null, drop: 0, diagonals: 0 }];
    const seen = new Set();
    for (let n = 1; n <= steps && front.length; n++) {
      const next = new Map();
      for (const way of front) {
        const from = way.path.at(-1), was = way.dragged.at(-1);
        for (const d of AROUND) {
          const to = { x: from.x + d.dx, y: from.y + d.dy };
          const pulled = beside(to);
          // You never walk into a hazard or off a ledge to put it there.
          if (!free(to) || !free(pulled) || hazardAt(hazards, to) || drop(to) || blocked?.(from, to) || blocked?.(was, pulled)) continue;
          // Diagonals are counted over the whole path: under 5, 10, 5 every second one costs 10 (DMG 2024 p47).
          const diagonals = way.diagonals + (d.dx && d.dy ? 1 : 0);
          const far = feet(diagonals, diagonals) + (n - diagonals) * FEET;
          if (dragCost(far, extra) > speed) continue;
          const zone = way.hazard ?? (hazardAt(hazards, held) ? null : hazardAt(hazards, pulled)?.name ?? null);
          const fall = Math.max(way.drop, drop(pulled));
          const key = `${to.x},${to.y},${zone ?? ""},${fall}`;
          if (seen.has(key) || next.get(key)?.diagonals <= diagonals) continue;
          const w = { path: [...way.path, to], dragged: [...way.dragged, pulled], hazard: zone, drop: fall, diagonals };
          next.set(key, w);
          const end = `${to.x},${to.y},${side.dx},${side.dy}`;
          const spot = { stand: to, side, path: w.path, dragged: w.dragged, feet: far, cost: dragCost(far, extra), hazard: zone, drop: fall,
            note: zone ? `DM call: ${zone} damage` : null, away: allies.length ? nearest(pulled, allies) : 0 };
          const old = found.get(end);
          if (!old || rank(spot, old) < 0) found.set(end, spot);
        }
      }
      for (const key of next.keys()) seen.add(key);
      front = [...next.values()];
    }
  }
  return [...found.values()].sort(rank).slice(0, limit).map(({ away, ...s }) => ({
    ...s,
    line2: [s.hazard ? `through ${s.hazard}` : null, s.drop ? falls(s.drop) : null, `drag ${s.feet} ft (costs ${s.cost} ft)`, s.note].filter(Boolean).join(", ")
  }));
}
const rank = (a, b) => (b.hazard ? 1 : 0) - (a.hazard ? 1 : 0) || b.drop - a.drop || b.away - a.away || a.cost - b.cost;

/** PHB, Falling: 1d6 per 10 ft, and Prone. */
const falls = feet => `falls ${feet} ft, ${Math.min(20, Math.floor(feet / 10))}d6, Prone`;

/**
 * Where to stand to Shove a creature 5 ft straight away, best first: off a ledge, into a hazard, away from your ally.
 * @param {object} o  as dragSpots; speed is the movement left to reach the square you stand on
 */
export function shoveSpots({ you, target, speed = 0, hazards = [], ledge = null, allies = [], occupied = [], blocked = null, bounds = null, limit = 5, feet = squareFeet }) {
  const drop = c => Number(ledge?.(c)) || 0;
  const free = c => inside(c, bounds) && !holds(occupied, c);
  const out = [];
  for (const d of AROUND) {
    const stand = { x: target.x - d.dx, y: target.y - d.dy };
    const to = { x: target.x + d.dx, y: target.y + d.dy };
    const moved = feet(stand.x - you.x, stand.y - you.y);
    if (moved > speed || !free(stand) || !free(to) || drop(stand) || hazardAt(hazards, stand)) continue;
    if ((moved && blocked?.(you, stand)) || blocked?.(target, to)) continue;
    const fall = drop(to) >= 10 ? drop(to) : 0;
    const zone = hazardAt(hazards, target) ? null : hazardAt(hazards, to)?.name ?? null;
    const gain = allies.length ? nearest(to, allies) - nearest(target, allies) : 0;
    const from = gain > 0 ? allies.reduce((a, b) => (squares(target, b) < squares(target, a) ? b : a)) : null;
    const line2 = fall ? falls(fall) : zone ? `into ${zone}` : from ? `away from ${from.name}` : "push 5 ft";
    out.push({ stand, to, drop: fall, hazard: zone, moved, gain, line2 });
  }
  return out.sort((a, b) => b.drop - a.drop || (b.hazard ? 1 : 0) - (a.hazard ? 1 : 0) || b.gain - a.gain || a.moved - b.moved)
    .slice(0, limit).map(({ gain, ...s }) => s);
}

/** Near a ledge, your Opportunity Attack can be a Shove (an Unarmed Strike): the note, or null. */
export function oaNote({ you, path = [], ledge = null, reach = FEET, feet = squareFeet }) {
  const near = path.some(c => feetBetween(you, c, feet) <= reach && AROUND.some(d => Number(ledge?.({ x: c.x + d.dx, y: c.y + d.dy })) >= 10));
  return near ? "Your Opportunity Attack can be a Shove" : null;
}
