/**
 * Price one leg of a plan: what each step costs, which Speed applies there, and where the move stops.
 * Used by the planner (preview) and by the GM when running it, so both agree.
 */
import { ZEPHYR_NAME } from "./mounts-core.mjs";
import { lastReachableIndex } from "./geometry.mjs";
import { brightAt, floorAt } from "./surface.mjs";
import { extraMoveOf, label, ledger, measurePlan, origin, speeds, spaceCenters, speedFor, strip, tokenSpeed, upright, usedThisTurn } from "./tokens.mjs";
import { applyProne, eventSteps, FREE_ACTIONS, standCosts, stepSegments } from "./movement-core.mjs";
import { areaReach } from "./effects.mjs";
import { areaNames, areaSlowMode, insideAreas, slowingAreas, unhalved } from "./blocks.mjs";
import { checkPath, underUseNote } from "./constraints.mjs";
import { creatureSpacesOn, occupantAt, occupantsAt, sharers } from "./spaces.mjs";
import { deadlyWhy } from "./leap-core.mjs";
import { dragSurcharge, draggedBy } from "./grapple.mjs";
import { dragCosts } from "./hold-core.mjs";
import { addDescents, standCostOf, jumpText, priceJumps } from "./jump.mjs";
import { freeTeleports } from "./teleport-core.mjs";
import { teleportViolation } from "./teleport.mjs";
import { gustExtra, levitating } from "./spells.mjs";
import { levitateViolation } from "./spell-core.mjs";
import { compelViolation } from "./movement-core.mjs";
import { analyzeWalls, hasClimbSpeed, passesEveryWall, waterWalker } from "./walls.mjs";
import { areaCosts, areaNotes, areasOn, barrierCut } from "./spell-areas.mjs";
import { climbCost } from "./walls-core.mjs";
import { iceWalker } from "./book-moves-core.mjs";
import { distancesTo } from "./constraints.mjs";
import { hasFalling, isFalling } from "./compat.mjs";

const EPS = 1e-6;
const isTeleport = a => !!CONFIG.Token?.movement?.actions?.[a]?.teleport || a === "fall";
const round = n => Math.round(n * 10) / 10;
const hasItem = (actor, name) => Array.from(actor?.items ?? []).some(i => String(i.name).toLowerCase() === name.toLowerCase());

const GROUNDED = new Set(["walk", "crawl", "climb", "swim"]);

/** Foundry's constraint, joined around the steps that pass an answered wall. */
function constrainThrough(steps, passAt, constrain) {
  let from = 0;
  for (const i of [...passAt, steps.length]) {
    if (i - 1 > from) {
      const [kept, cut] = constrain(steps.slice(from, i));
      if (cut) return [steps.slice(0, from + kept.length), true];
    }
    if (i < steps.length) {
      const [, cut] = constrain(steps.slice(i - 1, i + 1), { ignoreWalls: true });
      if (cut) return [steps.slice(0, i), true];
    }
    from = i;
  }
  return [steps, false];
}

/** Fire Form (Monster Manual): the creatures whose space the path enters, each named once. */
function fireFormBurns(tokenDoc, steps) {
  const seen = new Map();
  for (const s of steps) for (const t of occupantsAt(tokenDoc, s)) seen.set(t.id, label(t));
  return [...seen.values()];
}

/** Climbing at a wall, and Difficult Terrain beyond one, added to the running cost. */
function wallCosts(tokenDoc, steps, costs, distances, walls, { override, zephyr }) {
  const ignores = tokenDoc.actor?.system?.attributes?.movement?.ignoredDifficultTerrain;
  const surefooted = !!override?.terrain || zephyr || !!ignores?.has?.("all") || !!ignores?.has?.("nonmagical");
  const climbSpeed = hasClimbSpeed(tokenDoc.actor);
  const iceWalk = iceWalker(Array.from(tokenDoc.actor?.items ?? [], it => it.name));
  const climbed = [];
  let added = 0;
  const out = costs.map((c, i) => {
    if (!i) return c;
    const action = steps[i].action ?? "walk";
    if (walls.climbs[i] && action !== "jump") {
      // A flier rises that far instead of climbing.
      const feet = action === "fly" ? walls.climbs[i] : climbCost(walls.climbs[i], { climbSpeed, ignore: !!override?.terrain });
      climbed[i] = { height: walls.climbs[i], feet };
      added += feet;
    }
    // 0.81.0: ice or snow is Difficult Terrain, but not for Ice Walk.
    const rough = walls.ground[i] === "difficult" || (walls.ground[i] === "ice" && !iceWalk);
    if (rough && !surefooted && GROUNDED.has(action) && !difficultAt(tokenDoc, steps[i - 1], steps[i])) {
      added += distances[i] - distances[i - 1];
    }
    // Through a wall as Difficult Terrain (Incorporeal Movement, Tunneler): the step that crosses it.
    else if (!surefooted && walls.passes.some(p => p.step === i && p.difficult) && !difficultAt(tokenDoc, steps[i - 1], steps[i])) added += distances[i] - distances[i - 1];
    return c + added;
  });
  return { costs: out, climbed };
}

/** Does Foundry's own movement measure count height? If not, Flight Plan adds it. */
export { brightAt, floorAt };

export function coreCountsElevation(tokenDoc) {
  const o = origin(tokenDoc);
  const measurer = tokenDoc.object ?? tokenDoc;
  try {
    const up = { ...o, elevation: (o.elevation ?? 0) + 10, action: "fly" };
    const distance = measurer.measureMovementPath([{ ...o, action: "fly" }, up]).waypoints[1].distance;
    return !Number.isFinite(distance) || distance >= 10 - EPS;
  } catch { return true; }
}

/** Extra feet of height not counted by the core measure, cumulative per step (scene diagonal rule). */
function heightExtra(steps) {
  let sum = 0;
  return steps.map((s, i) => {
    if (i) {
      const a = steps[i - 1];
      const flat = canvas.grid.measurePath([{ x: a.x, y: a.y }, { x: s.x, y: s.y }]).distance;
      const full = canvas.grid.measurePath([{ x: a.x, y: a.y, elevation: a.elevation }, { x: s.x, y: s.y, elevation: s.elevation }]).distance;
      sum += Math.max(0, full - flat, Math.abs((s.elevation ?? 0) - (a.elevation ?? 0)) - flat);
    }
    return sum;
  });
}


/** Feet the creature would fall from a position, or 0. */
export function fallsFrom(tokenDoc, position, { prone = false, action = "walk" } = {}) {
  if (action === "climb" || !hasFalling(tokenDoc)) return 0;
  try { if (game.settings.get("dnd5e", "disableFalling")) return 0; } catch { /* not set */ }
  const full = { ...tokenDoc._source, ...position };
  const height = (full.elevation ?? 0) - floorAt(tokenDoc, full);
  if (height <= 0) return 0;
  // A flier that will be Prone at the end falls too.
  const flying = (Number(speeds(tokenDoc.actor).fly) || 0) > 0;
  if (prone && flying && !tokenDoc.actor?.system?.attributes?.movement?.hover) return height;
  return isFalling(tokenDoc, { position: full }) ? height : 0;
}

const regionHas = (tokenDoc, pos, word) => {
  const point = spaceCenters(tokenDoc, pos)[0];
  return Array.from(tokenDoc.parent?.regions ?? []).some(r =>
    String(r.name).toLowerCase().includes(word) && !!r.polygonTree?.testPoint(point));
};

/** Item rules that forbid a step. Returns {index, why} or null. */
function itemViolation(tokenDoc, steps) {
  const actor = tokenDoc.actor;
  const slippers = hasItem(actor, "Slippers of Spider Climbing");
  const bat = hasItem(actor, "Cloak of the Bat");
  if (!slippers && !bat) return null;
  for (let i = 1; i < steps.length; i++) {
    if (slippers && steps[i].action === "climb" && regionHas(tokenDoc, steps[i], "slippery")) return { index: i, why: "Slippers don't work on slippery surfaces" };
    if (bat && steps[i].action === "fly" && brightAt(spaceCenters(tokenDoc, steps[i])[0])) return { index: i, why: "Cloak of the Bat: no flight in Bright Light" };
  }
  return null;
}

/** "10 ft climb (+10)" for the part of a path that leads to one clicked point. */
function describe(action, distance, cost, drag = 0) {
  if (action === "blink") return `${round(distance)} ft teleport`;
  const extra = round(cost - distance);
  if (drag) return `${round(distance)} ft${action === "walk" ? "" : ` ${action}`} dragging (+${extra})`;
  if (action === "walk") return extra > 0 ? `${round(distance)} ft difficult (+${extra})` : `${round(distance)} ft`;
  return `${round(distance)} ft ${action}${extra > 0 ? ` (+${extra})` : ""}`;
}

/** Is the last square of a move Difficult Terrain? Priced as a walk into it. */
export function difficultAt(tokenDoc, from, to) {
  try {
    const walk = [from, to].map(s => ({ x: s.x, y: s.y, elevation: s.elevation, width: s.width, height: s.height, shape: s.shape, action: "walk" }));
    const measurer = tokenDoc.object ?? tokenDoc;
    const path = measurer.createTerrainMovementPath?.(walk, { preview: false }) ?? walk;
    const last = measurer.measureMovementPath(path).waypoints.at(-1);
    return last.cost > (last.distance ?? last.cost) + EPS;
  } catch { return false; }
}

/**
 * @param {TokenDocument} tokenDoc
 * @param {object[]} waypoints      the leg's points
 * @param {object} [p]
 * @param {object|null} p.override  the GM override
 * @param {boolean} p.current       false for later legs: priced at full length, no limits
 * @param {function} p.constrain    (steps, options) => [steps, wasConstrained] (walls, planner preview)
 */
export function pricePlan(tokenDoc, waypoints, { override = null, current = true, constrain = null } = {}) {
  const actor = tokenDoc.actor;
  const startProne = !!actor?.statuses?.has("prone");
  const prone = applyProne(waypoints.map(w => ({ ...w })), startProne, isTeleport);
  // The way back down from a High Jump is added to the path.
  const marked = prone.points.map((w, i) => ({ ...strip(w), fpProne: w.fpProne, fpJump: waypoints[i].fpJump, fpTeleport: waypoints[i].fpTeleport, fpAfter: waypoints[i].fpAfter, fpBefore: waypoints[i].fpBefore, fpMount: waypoints[i].fpMount, fpDismount: waypoints[i].fpDismount, fpGround: waypoints[i].fpGround }));
  const expanded = addDescents(tokenDoc, marked, floorAt);
  const points = expanded.map(strip);
  // Prone events are counted by point: move them past the added ones.
  const shifted = prone.events.map(e => ({ ...e, at: e.at < 0 ? e.at : expanded.indexOf(expanded.filter(w => !w.fpDown)[e.at]) }));

  // Walls the GM has answered about, and the water they lead into.
  let walls = null;
  const retag = path => {
    walls = analyzeWalls(tokenDoc, path, { override, start: waypoints[0]?.fpGround ?? null });
    if (!walls || override?.terrain || waterWalker(actor)) return;
    path.forEach((s, i) => {
      if (walls.ground[i] !== "swim" || !["walk", "crawl"].includes(s.action ?? "walk")) return;
      s.fpAction = s.action ?? "walk";
      s.action = "swim";
    });
  };
  const measured = measurePlan(tokenDoc, points, { preview: !!constrain, retag });
  let { steps, costs, distances } = measured;
  // The whole path, for saving what is left when it stops.
  const allSteps = steps;
  let wall = false;
  const cutAt = length => { steps = steps.slice(0, length); costs = costs.slice(0, length); distances = distances.slice(0, length); };
  if (walls && walls.length < steps.length) {
    wall = !!walls.stop;
    cutAt(walls.length);
  }
  // Spell walls stop the move at their edge (05e 28.3b).
  const barrier = override?.free ? null : barrierCut(tokenDoc, steps);
  if (barrier) { wall = true; cutAt(barrier.index); }
  if (constrain) {
    const passAt = [...new Set(walls?.passes.map(x => x.step) ?? [])].filter(i => i < steps.length);
    // Blade of Disaster passes walls and Wall of Force (05e 28.2d).
    if (passesEveryWall(tokenDoc)) passAt.splice(0, passAt.length, ...steps.map((_, i) => i).slice(1));
    const [kept, constrained] = passAt.length ? constrainThrough(steps, passAt, constrain) : constrain(steps);
    if (constrained) { wall = true; cutAt(kept.length); }
  }
  // Stopped at a wall nobody has answered: only when the path got that far.
  const wallAsk = walls?.stop?.ask && steps.length === walls.stop.index ? { wallId: walls.stop.wallId, side: walls.stop.side } : null;
  if (!coreCountsElevation(tokenDoc)) {
    const extra = heightExtra(steps);
    costs = costs.map((c, i) => c + extra[i]);
    distances = distances.map((d, i) => d + extra[i]);
  }
  // "Ignore terrain", and Horseshoes of a Zephyr on a mount (DMG): priced by distance.
  const zephyr = hasItem(actor, ZEPHYR_NAME) && points.every(w => (w.action ?? "walk") === "walk");
  if (override?.terrain || zephyr) costs = distances;
  const segments = stepSegments(steps, points);
  const events = eventSteps(shifted, segments);
  // Each foot jumped costs a foot: jumps are priced by their own length. Steps carry what the jump is.
  for (let i = 1; i < steps.length; i++) if (expanded[segments[i]]?.fpDown) steps[i].fpDown = true;
  const jumping = priceJumps(tokenDoc, { points: expanded, steps, segments, costs, distances, events, current, startProne });
  ({ costs, distances } = jumping);
  const jumps = jumping.jumps;
  for (const j of jumps) steps[j.to].fpJump = j.kind;
  // Dragging a grappled creature: each foot costs 1 extra.
  const drag = dragSurcharge(tokenDoc);
  if (drag) costs = dragCosts(costs, distances, drag, i => isTeleport(steps[i].action));

  // Gust of Wind: moving toward the caster inside the Line.
  const beforeGust = costs.at(-1) ?? 0;
  if (!override?.terrain && !zephyr) costs = gustExtra(tokenDoc, steps, costs, distances);
  const gust = (costs.at(-1) ?? 0) > beforeGust + EPS;

  // Climbing and Difficult Terrain beyond a wall.
  let climbed = [];
  if (walls) ({ costs, climbed } = wallCosts(tokenDoc, steps, costs, distances, walls, { override, zephyr }));

  // Spell areas that cost more to move through (05e 28.3a).
  const areasIn = override?.free ? [] : areasOn(tokenDoc, steps);
  if (!override?.terrain && !zephyr) costs = areaCosts(costs, distances, areasIn);

  // Planned teleports expend no movement (2024 PHB).
  const planned = steps.map((s, i) => (i && s.action === "blink" ? expanded[segments[i]]?.fpTeleport ?? null : null));
  costs = freeTeleports(costs, i => !!planned[i]);
  const teleports = planned.map((p, i) => (p ? { from: i - 1, to: i, ...p } : null)).filter(Boolean);

  const standCost = standCostOf(actor);
  const { extraAt, blockedStep } = standCosts(steps.length, events, standCost);

  // The Speed at each step. After standing up, the creature's Speeds are no longer Prone's.
  let stood = false;
  const standing = new Set(events.filter(e => e.type === "stand").map(e => e.step));
  const up = standing.size ? upright(actor) : actor;
  const speedAt = steps.map((s, i) => {
    if (i && standing.has(i - 1)) stood = true;
    const action = s.action ?? "walk";
    if (FREE_ACTIONS.has(action) || isTeleport(action)) return Infinity;
    return stood ? speedFor(up, [action]) : tokenSpeed(tokenDoc, [action]);
  });
  if (standing.has(0)) for (let i = 1; i < steps.length; i++) speedAt[i] = Number.isFinite(speedAt[i]) ? speedFor(up, [steps[i].action ?? "walk"]) : Infinity;

  const l = ledger(tokenDoc);
  // An extra move has its own feet: movement already used, Dash and the like don't count.
  const x = current ? extraMoveOf(tokenDoc) : null;
  if (x) for (let i = 0; i < speedAt.length; i++) if (Number.isFinite(speedAt[i])) speedAt[i] = speedAt[i] > 0 ? x.feet : 0;
  const used = current && !x ? usedThisTurn(tokenDoc) : 0;
  const bonus = current && !x ? l.bonus : 0;
  const extra = current && !x ? l.extra : 0;
  // Halted (Sentinel): Speed 0 for the rest of the turn, whatever was added.
  const halted = !!actor?.statuses?.has("fphalted");
  const left = speedAt.map((s, i) => ((l.ended && !x) || halted) && current ? 0 : s + bonus - used - extra - extraAt[i]);

  const unlimited = !current || !!(override?.allow || override?.free);
  // Deadly Leap lands on creatures: it needs at least one of the right size in the landing space.
  const lastJump = jumps.find(j => j.deadly && j.to === steps.length - 1 && !j.why);
  if (current && lastJump) {
    const sizes = occupantsAt(tokenDoc, steps[lastJump.to]).map(t => t.actor?.system?.traits?.size ?? "med");
    lastJump.why = deadlyWhy(lastJump.deadly, { length: lastJump.length, occupants: sizes });
  }
  const deadlyEnd = jumps.find(j => j.kind === "deadly" && j.to === steps.length - 1);
  const jumpBad = current ? jumps.find(j => j.why) : null;
  let end = steps.length - 1;
  let why = null;
  const stopAt = (index, reason) => { if (index < end) { end = Math.max(0, index); why = reason; } };

  const areas = current ? slowingAreas(tokenDoc) : [];
  let stoppedIn = [];
  if (areas.length) {
    // dnd5e's own area effect is taken off first, so the halving is applied once, step by step.
    const full = unhalved(actor);
    const reach = areaReach(costs, insideAreas(tokenDoc, steps, areas), {
      speeds: x ? steps.map(() => x.feet) : steps.map(s => speedFor(full, [s.action ?? "walk"])), bonus, extra, used, mode: areaSlowMode(), extraAt
    });
    costs = reach.costs;
    if (!unlimited) stopAt(reach.end, "movement");
    if (why === "movement") stoppedIn = areaNames(tokenDoc, steps, areas);
  } else if (!unlimited) {
    let last = 0;
    for (let i = 1; i < steps.length; i++) {
      const free = costs[i] - costs[i - 1] <= EPS;
      if (!Number.isFinite(costs[i]) || (!free && costs[i] > left[i] + EPS)) break;
      last = i;
    }
    stopAt(last, "movement");
  }
  if (l.ended && !x && !unlimited) stopAt(0, "The turn has ended");
  // Halted stops movement, not a teleport.
  if (halted && !unlimited) {
    const walk = steps.findIndex((s, i) => i && !planned[i]);
    if (walk > 0) stopAt(walk - 1, "Halted (Sentinel)");
  }

  // Rules that forbid a step. The GM override runs them as drawn.
  const willing = !unlimited;
  const check = current ? checkPath(tokenDoc, steps) : { stopBefore: null, stopAt: null, amber: [] };
  const item = current ? itemViolation(tokenDoc, steps) : null;
  let forbidden = null;
  if (willing) {
    if (check.stopBefore !== null) forbidden = { index: check.stopBefore, why: check.why };
    if (item && (!forbidden || item.index < forbidden.index)) forbidden = item;
    if (blockedStep !== null && (!forbidden || blockedStep + 1 < forbidden.index)) forbidden = { index: blockedStep + 1, why: "Speed 0: can't stand up" };
    if (jumpBad && (!forbidden || jumpBad.from + 1 < forbidden.index)) forbidden = { index: jumpBad.from + 1, why: jumpBad.why };
    const tp = teleports.length ? teleportViolation(tokenDoc, steps, planned) : null;
    if (tp && (!forbidden || tp.index < forbidden.index)) forbidden = tp;
    const lev = levitating(tokenDoc) ? levitateViolation(steps) : null;
    if (lev && (!forbidden || lev.index < forbidden.index)) forbidden = lev;
    // Forceful Blow: straight toward the target.
    const distanceTo = x?.toward ? distancesTo(tokenDoc, steps, { source: x.toward }) : null;
    const away = distanceTo ? compelViolation({ kind: "toward" }, { steps, distances: distanceTo }) : null;
    if (away !== null && (!forbidden || away < forbidden.index)) forbidden = { index: away, why: `${x.label}: move straight toward the target` };
    if (forbidden) stopAt(forbidden.index - 1, forbidden.why);
    if (check.stopAt !== null) stopAt(check.stopAt, "turn ends");
  }

  // A move can't willingly end in another creature's space.
  let occupied = null;
  if (willing && current && creatureSpacesOn() && steps.length > 1 && !(deadlyEnd && !deadlyEnd.why)) {
    // "Mount here" may be clicked on the mount itself.
    const along = [...draggedBy(tokenDoc).map(d => d.token.id), waypoints.at(-1)?.fpMount?.id, ...sharers(tokenDoc)];
    const other = occupantAt(tokenDoc, steps.at(-1), along);
    if (other && end === steps.length - 1) occupied = other;
    // Running out of movement inside a space: stop at the last free step.
    while (end > 0 && occupantAt(tokenDoc, steps[end], along)) end--;
  }

  // Standing up needs the movement for it.
  const short = willing && standCost !== null && events.find(e => e.type === "stand" && e.step <= end && left[e.step] - costs[e.step] < standCost - EPS);
  if (short) stopAt(short.step, "movement");
  // A jump can't stop half way: stay at the take-off.
  for (const j of jumps) if (end > j.from && end < j.to) { end = j.from; why = why ?? "movement"; }
  const eventsInReach = events.filter(e => e.step <= end && e !== short);
  const amber = [...check.amber];
  const spent = costs[end] ?? 0;
  const under = current && !wall && !x ? underUseNote(tokenDoc, { spent, available: left[end] ?? 0, end, steps }) : null;
  if (under) amber.push(under);
  if (current) amber.push(...areaNotes(tokenDoc, steps, distances, areasIn, end));
  const burned = current && hasItem(actor, "Fire Form") ? fireFormBurns(tokenDoc, steps.slice(1, end + 1)) : [];
  if (burned.length) amber.push(`Fire Form: ${burned.join(", ")} take its fire damage (first time this turn)`);

  // Labels at each clicked point.
  const marks = [];
  let from = 0;
  points.forEach((w, k) => {
    const to = segments.lastIndexOf(k);
    if (to < 0) return;
    if (expanded[k].fpDown) { from = to; return; }
    const jump = jumps.find(j => j.k === k);
    const climbs = climbed.slice(from + 1, to + 1).filter(Boolean);
    const climbFeet = climbs.reduce((sum, c) => sum + c.feet, 0);
    const swum = steps[to].fpAction ? "swim" : w.action ?? "walk";
    let text = jump && !drag ? jumpText(jump) : describe(swum, distances[to] - distances[from], costs[to] - costs[from] - climbFeet, drag);
    for (const c of climbs) text += `, Climb ${c.height} ft at the wall (+${c.feet})`;
    marks.push({ step: to, cost: costs[to], prone: !!expanded[k].fpProne, text });
    from = to;
  });

  for (const j of jumps) if (j.kind === "long") j.difficult = difficultAt(tokenDoc, steps[j.to - 1], steps[j.to]);
  const last = steps.at(-1);
  const falls = fallsFrom(tokenDoc, last, { prone: prone.endsProne, action: last.action });
  return {
    points, steps, allSteps, costs, distances, speedAt, left, end, why, occupied, wall, wallAsk, walls, falls, amber, marks, stoppedIn,
    areas: areasIn, barrier,
    events: eventsInReach, jumps, teleports, drag, gust, zephyr, extraMove: x, standCost, startProne, endsProne: prone.endsProne,
    turnEnds: willing && check.stopAt !== null && end >= check.stopAt,
    cost: costs.at(-1) ?? 0, distance: distances.at(-1) ?? 0,
    maxIndex: lastReachableIndex(costs, Infinity)
  };
}
