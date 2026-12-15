/**
 * Movement core rules (2024 PHB). No Foundry globals, so it can be tested in Node.
 *   - Speed switching: each speed has (that speed + extra - movement already spent) left.
 *   - Prone and crawling plan points.
 *   - Can't Approach (Frightened) and compelled movement, checked step by step.
 */

const EPS = 1e-6;

/** Movement types whose cost falls back to the walking Speed when the creature lacks the special speed. */
const WALK_FALLBACK = new Set(["walk", "crawl", "climb", "swim", "jump"]);

/** Movement actions that spend no movement and never provoke. */
export const FREE_ACTIONS = new Set(["blink", "displace", "teleport", "fall"]);

/** The Speed that applies to one movement action. */
export function speedOfAction(speeds, action = "walk") {
  const walk = Number(speeds?.walk) || 0;
  if (FREE_ACTIONS.has(action)) return Infinity;
  if (action === "walk" || action === "crawl" || action === "jump") return walk;
  const own = Number(speeds?.[action]) || 0;
  if (own > 0) return own;
  return WALK_FALLBACK.has(action) ? walk : 0;
}

/**
 * For each path step, which waypoint it travels to (index into waypoints).
 * @param {object[]} steps      full path; steps[0] is the start
 * @param {object[]} waypoints  the plan's points, in order
 */
export function stepSegments(steps, waypoints) {
  let k = 0;
  return steps.map((s, i) => {
    if (i === 0) return 0;
    const at = Math.min(k, waypoints.length - 1);
    const w = waypoints[at];
    if (w && !s.intermediate && Math.round(s.x) === Math.round(w.x) && Math.round(s.y) === Math.round(w.y)
      && (w.elevation === undefined || s.elevation === undefined || s.elevation === w.elevation)) k++;
    return at;
  });
}

/**
 * Adding terrain can insert extra points where a path crosses a region's edge.
 * For each original step, its index in the longer path.
 */
export function alignSteps(steps, path) {
  const same = (a, b) => Math.round(a.x) === Math.round(b.x) && Math.round(a.y) === Math.round(b.y) && (a.elevation ?? 0) === (b.elevation ?? 0);
  let from = 0;
  return steps.map((s, i) => {
    if (i === 0) return 0;
    for (let j = from + 1; j < path.length; j++) if (same(s, path[j])) { from = j; return j; }
    return from;
  });
}

/**
 * Prone along a plan. A point may carry fpBefore (first point only: done before leaving the start)
 * or fpAfter ("drop" or "stand", done on arriving there).
 * @returns {{points:object[], events:{at:number, type:string}[]}}
 *   points: waypoints with the action rewritten to crawl while Prone.
 *   events: at = index of the waypoint reached when it happens, -1 for the start.
 */
export function applyProne(waypoints, startProne, isTeleport = () => false) {
  let prone = !!startProne;
  const events = [];
  const change = (type, at) => {
    if (!type) return;
    if (type === "drop" && !prone) { prone = true; events.push({ at, type }); }
    if (type === "stand" && prone) { prone = false; events.push({ at, type }); }
  };
  const points = waypoints.map((w, i) => {
    if (i === 0) change(w.fpBefore, -1);
    // A jump while Prone stays a jump, so it can be refused by name.
    const action = isTeleport(w.action) || w.action === "jump" ? w.action : prone ? "crawl" : w.action === "crawl" ? "walk" : w.action;
    const out = { ...w, action, fpProne: prone };
    change(w.fpAfter, i);
    return out;
  });
  return { points, events, endsProne: prone };
}

/**
 * The step at which each Prone event happens: the last step travelling to that waypoint.
 * An event whose waypoint the path never reaches (a wall) is left out.
 */
export function eventSteps(events, segments) {
  return events.map(e => ({ ...e, step: e.at < 0 ? 0 : segments.lastIndexOf(e.at) })).filter(e => e.step >= 0);
}

/**
 * Movement spent standing up before each step, and the first Stand up that is not possible.
 * Stand up: half Speed (round down); not at Speed 0 or without that much movement left (PHB, Prone).
 * @returns {{extraAt:number[], blockedStep:number|null}}  blockedStep: last step that can still be reached
 */
export function standCosts(stepCount, events, standCost) {
  const extraAt = new Array(stepCount).fill(0);
  let blockedStep = null;
  for (const e of events) {
    if (e.type !== "stand") continue;
    if (standCost === null) { blockedStep = blockedStep ?? e.step; continue; }
    for (let i = e.step + 1; i < stepCount; i++) extraAt[i] += standCost;
  }
  return { extraAt, blockedStep };
}

/**
 * The first step that moves closer to any source of fear (PHB, Frightened: Can't Approach).
 * @param {number[][]} distances  for each source, the distance from it at every step
 * @returns {number|null}
 */
export function approachViolation(distances) {
  let first = null;
  for (const d of distances) {
    for (let i = 1; i < d.length; i++) {
      if (d[i] < d[i - 1] - EPS) { first = first === null ? i : Math.min(first, i); break; }
    }
  }
  return first;
}

export const DIRECTIONS = { n: "north", ne: "north-east", e: "east", se: "south-east", s: "south", sw: "south-west", w: "west", nw: "north-west" };
const BEARING = { n: 0, ne: 45, e: 90, se: 135, s: 180, sw: 225, w: 270, nw: 315 };

/** The unit vector of a compass direction on the map (y grows southwards). */
export function vectorOf(dir) {
  const r = (BEARING[dir] ?? 0) * Math.PI / 180;
  return { x: Math.round(Math.sin(r) * 1000) / 1000, y: Math.round(-Math.cos(r) * 1000) / 1000 };
}

/** Confusion, behavior 1: 1 north, 2 east, 3 south, 4 west. */
export const confusionDirection = d4 => ["n", "e", "s", "w"][d4 - 1] ?? "n";

/** Confusion table: what a d10 means for movement. */
export function confusionBehavior(d10) {
  if (d10 === 1) return "direction";
  if (d10 <= 8) return "stay";
  return "free";
}

function offBearing(a, b, dir) {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (!dx && !dy) return false;
  const v = vectorOf(dir);
  const cos = (dx * v.x + dy * v.y) / (Math.hypot(dx, dy) * Math.hypot(v.x, v.y));
  return cos < Math.cos(45.5 * Math.PI / 180);
}

/**
 * The first step that breaks a compelled movement.
 *   away       no step reduces the distance to the source
 *   toward     no step increases it
 *   direction  each step within 45 degrees of the direction
 *   stay       no movement at all
 * @param {object} c      {kind, dir}
 * @param {object} path   {steps: [{x,y,elevation}], distances: number[]|null}
 * @returns {number|null}
 */
export function compelViolation(c, { steps, distances }) {
  for (let i = 1; i < steps.length; i++) {
    const a = steps[i - 1], b = steps[i];
    if (c.kind === "stay" && (a.x !== b.x || a.y !== b.y || a.elevation !== b.elevation)) return i;
    if (c.kind === "away" && distances && distances[i] < distances[i - 1] - EPS) return i;
    if (c.kind === "toward" && distances && distances[i] > distances[i - 1] + EPS) return i;
    if (c.kind === "direction" && c.dir && offBearing(a, b, c.dir)) return i;
  }
  // Compelled Duel: the plan may not end farther than `feet` from the caster.
  if (c.kind === "tether" && distances && steps.length > 1 && !tetherOk(c, distances[steps.length - 1])) return steps.length - 1;
  return null;
}

/** Compelled Duel: a willing move may not end more than entry.feet from the caster. */
export const tetherOk = (entry, distance) => !(distance > entry.feet + EPS);

/** Enervation, Hypnotic Presence: the effect ends past entry.feet. A warning only: the move is allowed. */
export const tetherWarning = (entry, distance) => entry.kind === "tetherWarn" && !tetherOk(entry, distance) ? `${entry.effect} ends at this distance` : null;

/**
 * Boon of Terror: creatures that may use it on a Frightened creature at the start of its turn.
 * @param {{name, items: string[], reactionUsed: boolean, distance: number, friendly: boolean}[]} others
 */
export const terrorWatchers = others => others.filter(o => !o.friendly && !o.reactionUsed && o.distance <= 60
  && o.items.some(n => String(n).trim().toLowerCase() === "boon of terror"));

/** Approach: the turn ends on the first step within 5 ft of the target. */
export function withinStep(distances, feet = 5) {
  const i = distances.findIndex((d, k) => k > 0 && d <= feet + EPS);
  return i > 0 ? i : null;
}

/** Does this compelled kind require using movement? Used for the amber "uses less than all movement". */
export function underUses(c, { spent, available, endDistance }) {
  if (!c || !c.useAll) return false;
  if (c.minDistance && endDistance >= c.minDistance) return false;
  if (c.minDistanceMoved && spent >= c.minDistanceMoved) return false;
  return available - spent >= 5;
}
