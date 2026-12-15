/**
 * Pure movement math. No Foundry globals here, so it can be tested in Node.
 */

/** Statuses that stop a creature from making an Opportunity Attack. */
export const NO_REACTION_STATUSES = ["incapacitated", "paralyzed", "petrified", "stunned", "unconscious", "dead"];

/**
 * Are two dispositions hostile to each other?
 * Friendly (1) vs hostile (-1 or secret -2). Neutral (0) is never hostile.
 */
export function isHostile(a, b) {
  const norm = d => (d === -2 ? -1 : d);
  a = norm(a); b = norm(b);
  if (!a || !b) return false;
  return a !== b;
}

/**
 * Last step index the mover can reach with the movement it has left.
 * @param {number[]} cumulativeCosts  cost from the start to each step (index 0 is the start, cost 0)
 * @param {number} remaining          movement left this turn
 * @returns {number} index of the last reachable step (0 means it cannot move)
 */
export function lastReachableIndex(cumulativeCosts, remaining) {
  let last = 0;
  for (let i = 1; i < cumulativeCosts.length; i++) {
    const c = cumulativeCosts[i];
    if (!Number.isFinite(c) || c > remaining + 1e-6) break;
    last = i;
  }
  return last;
}

/**
 * Find every point where the mover leaves a hostile's reach.
 * @param {object[]} steps        path steps; steps[i].teleport marks a step reached by teleporting
 * @param {object[]} hostiles     hostile creatures (any shape; passed to inReach)
 * @param {(step, hostile) => boolean} inReach
 * @param {number} [lastIndex]    stop checking after this step
 * @param {(hostile, nextStep, index) => any} [exempt]  truthy: leaving reach here provokes nothing from this hostile
 * @returns {{index:number, hostiles:object[]}[]}  index = the step the mover is on right before leaving reach
 */
export function findOpportunityAttacks(steps, hostiles, inReach, lastIndex = steps.length - 1, exempt = () => null) {
  const out = [];
  const used = new Set(); // one Opportunity Attack per hostile per move (one Reaction per round)
  for (let i = 0; i < Math.min(lastIndex, steps.length - 1); i++) {
    const next = steps[i + 1];
    if (next.teleport) continue; // teleporting never provokes
    const leaving = [];
    for (const h of hostiles) {
      if (used.has(h)) continue;
      if (!inReach(steps[i], h) || inReach(next, h) || exempt(h, next, i)) continue;
      leaving.push(h);
      used.add(h);
    }
    if (leaving.length) out.push({ index: i, hostiles: leaving });
  }
  return out;
}

/**
 * Split a step path into the pieces the token walks, stopping at each Opportunity Attack.
 * @param {number[]} stops  step indices to stop at (Opportunity Attacks), any order
 * @param {number} end      last step index to move to
 * @returns {{from:number, to:number, pause:boolean}[]}
 */
export function segmentsFor(stops, end) {
  const pts = [...new Set(stops.filter(s => s > 0 && s < end))].sort((a, b) => a - b);
  const segs = [];
  let from = 0;
  for (const p of pts) { segs.push({ from, to: p, pause: true }); from = p; }
  if (end > from) segs.push({ from, to: end, pause: false });
  // An Opportunity Attack right at the start (index 0) pauses before any movement.
  if (stops.includes(0)) segs.unshift({ from: 0, to: 0, pause: true });
  return segs;
}

/** Feet to a square dx, dy squares away when every diagonal is 5 ft. Live callers pass tokens.mjs gridFeet instead. */
export const squareFeet = (dx, dy) => Math.max(Math.abs(dx), Math.abs(dy)) * 5;

/** Squares along x and along y from creature a to the nearest square of creature b: 0 when they share that line. */
export function nearestOffset(a, b) {
  const along = (p, w, q, v) => Math.max(0, q - (p + w - 1), p - (q + v - 1));
  return [along(a.x, a.width ?? 1, b.x, b.width ?? 1), along(a.y, a.height ?? 1, b.y, b.height ?? 1)];
}

/**
 * Distance in grid units between two creatures' occupied spaces, 5e style:
 * horizontal grid distance between the closest pair of spaces, combined with height difference.
 * @param {{x:number,y:number}[]} spacesA  centers of the spaces A occupies (pixels)
 * @param {{x:number,y:number}[]} spacesB
 * @param {number} elevA
 * @param {number} elevB
 * @param {(a, b) => number} measure  horizontal distance in grid units between two points
 */
export function spaceDistance(spacesA, spacesB, elevA, elevB, measure) {
  let best = Infinity;
  for (const a of spacesA) for (const b of spacesB) best = Math.min(best, measure(a, b));
  const vertical = Math.abs((elevA ?? 0) - (elevB ?? 0));
  return Math.max(best, vertical);
}

/**
 * Movement left this turn.
 * @param {object} p
 * @param {number} p.speed   the speed that applies (after conditions)
 * @param {number} p.used    movement already spent this turn (from movement history)
 * @param {number} p.bonus   movement the GM added (Dash and similar)
 * @param {number} p.extra   movement spent on things that are not moves (Stand Up)
 */
export function movementLeft({ speed = 0, used = 0, bonus = 0, extra = 0 }) {
  return Math.max(0, speed + bonus - used - extra);
}

/** Cost of standing up: half Speed, rounded down; 5 ft with Athlete. Not possible at Speed 0. */
export function standUpCost(speed, athlete = false) {
  if (!speed) return null;
  return athlete ? Math.min(5, speed) : Math.floor(speed / 2);
}

/** Effects that stop a creature from standing up (Tasha's Hideous Laughter). */
export const NO_STAND_UP = ["Tasha's Hideous Laughter", "Hideous Laughter"];

/** May the creature with these effect names stand up? */
export const standUpAllowed = effectNames => !effectNames.some(n => NO_STAND_UP.some(x => String(n).replace(/’/g, "'").trim().toLowerCase() === x.toLowerCase()));
