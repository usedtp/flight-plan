/**
 * Foundry and dnd5e adapters: speed, movement used, reach, hostiles, path steps.
 */
import { MODULE_ID } from "./movement-log.mjs";
import { isHostile, movementLeft, NO_REACTION_STATUSES, spaceDistance } from "./geometry.mjs";
import { reducesSpeed } from "./effects.mjs";
import { alignSteps, speedOfAction } from "./movement-core.mjs";
import { FREEDOM } from "./block-traits.mjs";
import { movesWith } from "./companion-core.mjs";

/** The combat running on this scene, if any. */
export function activeCombat(scene = canvas?.scene) {
  const c = game.combat;
  if (!c?.started || !scene) return null;
  if (c.scene && c.scene.id !== scene.id) return null;
  return c;
}

/** Is this token a combatant in the active combat? */
export function inCombat(tokenDoc) {
  const c = activeCombat(tokenDoc?.parent);
  return !!c?.combatants.find(cb => cb.tokenId === tokenDoc.id);
}

/** Is it this token's turn? A companion that moves on its owner's turn has the owner's. */
export function isTurnOf(tokenDoc) {
  const c = activeCombat(tokenDoc?.parent);
  if (!c) return false;
  const owner = movesWith(c, tokenDoc);
  return owner ? c.combatant?.id === owner.id : c.combatant?.tokenId === tokenDoc.id;
}

/** 0.79.0: a monster no player owns, with Legendary Action Uses, in the fight, on another creature's turn (MM 2024 "Legendary Actions"). */
export function betweenTurns(t, combat = activeCombat(t?.parent)) {
  const actor = t?.actor;
  return !!combat && actor?.type === "npc" && !actor.hasPlayerOwner && Number(actor.system?.resources?.legact?.max) > 0 && !isTurnOf(t)
    && Array.from(combat.combatants ?? []).some(c => c.tokenId === t.id);
}

/** A key that changes every turn, so per-turn data resets itself. */
export function turnKey(combat = game.combat) {
  return combat ? `${combat.id}.${combat.round}.${combat.turn}` : "none";
}

/** Per-turn data the GM adds: Dash and similar (bonus), Stand Up and similar (extra). */
export function ledger(tokenDoc) {
  const l = tokenDoc.getFlag(MODULE_ID, "ledger");
  if (!l || l.key !== turnKey()) return { key: turnKey(), bonus: 0, extra: 0, notes: [] };
  return { bonus: 0, extra: 0, notes: [], ...l };
}

export async function updateLedger(tokenDoc, change) {
  const l = ledger(tokenDoc);
  const next = {
    ...l,
    bonus: l.bonus + (change.bonus ?? 0),
    extra: l.extra + (change.extra ?? 0),
    notes: change.note ? [...l.notes, change.note] : l.notes,
    disengaged: change.disengaged ?? !!l.disengaged,
    ended: change.ended ?? !!l.ended,
    ...(change.set ?? {})
  };
  await writeLedger(tokenDoc, next);
  return next;
}

/** setFlag merges objects, so an earlier turn's entries (Jump x, jump doubled) would come back: remove them first. */
export async function writeLedger(tokenDoc, next) {
  const old = tokenDoc.getFlag(MODULE_ID, "ledger");
  if (old && old.key !== next.key) await tokenDoc.unsetFlag(MODULE_ID, "ledger");
  await tokenDoc.setFlag(MODULE_ID, "ledger", next);
}

/**
 * The actor as it would be without certain effect changes, so dnd5e computes the Speeds itself.
 * drop(effect, change) says which changes to leave out. Returns the actor unchanged when none match.
 */
export function without(actor, drop) {
  const hit = e => (e.system?.changes ?? e.changes ?? []).some(c => drop(e, c));
  if (!actor?.clone || !Array.from(actor.effects ?? []).some(hit)) return actor;
  const effects = Array.from(actor.effects, e => {
    const data = e.toObject();
    if (hit(e)) data.system = { ...data.system, changes: (data.system?.changes ?? []).filter(c => !drop(e, c)) };
    return data;
  });
  return actor.clone({ effects }, { keepId: true });
}

/** Freedom of Movement: magic can't reduce Speed (dnd5e does not apply this itself). */
function freed(actor) {
  try { if (game.settings.get(MODULE_ID, "movementEffects") === false) return actor; } catch { return actor; }
  const names = FREEDOM.map(n => n.toLowerCase());
  const has = Array.from(actor?.appliedEffects ?? actor?.effects ?? []).some(e => !e.disabled && names.includes(String(e.name).toLowerCase()));
  return has ? without(actor, (e, c) => !!e.system?.magical && reducesSpeed(c)) : actor;
}

/** dnd5e speeds after conditions and Exhaustion. */
export function speeds(actor) {
  actor = freed(actor);
  const m = actor?.system?.attributes?.movement ?? {};
  return m.speeds ?? m;
}

/**
 * The speed that applies to a path, given the movement actions it uses: the best of them.
 * A climb or swim speed replaces walking; without one, the walking Speed is used (at extra cost).
 */
export function speedFor(actor, actions = ["walk"]) {
  const s = speeds(actor);
  let best = 0;
  for (const a of new Set(actions.length ? actions : ["walk"])) {
    const v = speedOfAction(s, a);
    if (Number.isFinite(v)) best = Math.max(best, v);
  }
  return best;
}

/** The actor without Prone, for pricing what comes after "Stand up here" (Prone zeroes special speeds). */
export function upright(actor) {
  const prone = e => Array.from(e.statuses ?? []).includes("prone");
  if (!actor?.clone || !actor.statuses?.has("prone")) return actor;
  const effects = Array.from(actor.effects ?? []).filter(e => !prone(e)).map(e => e.toObject());
  return actor.clone({ effects }, { keepId: true });
}

/** Movement spent this turn. Core records history during combat and clears it at turn start. */
export function usedThisTurn(tokenDoc) {
  // A GM override can make a recorded movement count as something else (ledger.counted: movement id to feet).
  const counted = ledger(tokenDoc).counted ?? {};
  const replaced = new Set();
  let sum = 0;
  for (const w of tokenDoc.movementHistory ?? []) {
    if (w.movementId && w.movementId in counted) replaced.add(w.movementId);
    else if (Number.isFinite(w.cost)) sum += w.cost;
  }
  for (const id of replaced) sum += counted[id];
  return sum;
}

/** Rules that change a token's Speed by where it is (areas). Each gets (tokenDoc, actions, speed). */
export const speedAdjusters = [];

export function tokenSpeed(tokenDoc, actions) {
  return speedAdjusters.reduce((speed, fn) => fn(tokenDoc, actions, speed), speedFor(tokenDoc.actor, actions));
}

/** An extra move waiting this turn (Withdraw, Ready and the like), or null. */
export function extraMoveOf(tokenDoc) {
  const x = tokenDoc?.getFlag?.(MODULE_ID, "extraMove");
  return x && x.turn === turnKey() ? x : null;
}

export function remainingFor(tokenDoc, actions) {
  const l = ledger(tokenDoc);
  const x = extraMoveOf(tokenDoc);
  if (x) return tokenDoc.actor?.statuses?.has("fphalted") ? 0 : x.feet;
  // Halted (Sentinel): Speed 0, whatever was added this turn.
  if (l.ended || tokenDoc.actor?.statuses?.has("fphalted")) return 0;
  return movementLeft({ speed: tokenSpeed(tokenDoc, actions), used: usedThisTurn(tokenDoc), bonus: l.bonus, extra: l.extra });
}

/** Melee reach in feet: longest melee weapon (equipped, or any for NPCs), default 5. */
export function reachOf(actor) {
  let reach = 5;
  for (const item of actor?.items ?? []) {
    if (item.type !== "weapon") continue;
    const sys = item.system;
    if (actor.type === "character" && !sys.equipped) continue;
    const r = Number(sys.range?.reach);
    if (Number.isFinite(r) && r > reach) reach = r;
  }
  return reach;
}

/** Can this creature make an Opportunity Attack at all right now? */
export function canReact(tokenDoc) {
  const st = tokenDoc.actor?.statuses;
  if (!tokenDoc.actor) return false;
  if (st && NO_REACTION_STATUSES.some(s => st.has(s))) return false;
  const hp = tokenDoc.actor.system?.attributes?.hp?.value;
  return !(Number.isFinite(hp) && hp <= 0);
}

/** Hostile, conscious creatures on the scene that could make an Opportunity Attack against the mover. */
export function hostilesOf(tokenDoc) {
  return tokenDoc.parent.tokens.filter(t =>
    t.id !== tokenDoc.id && t.actor && !t.hidden
    && isHostile(tokenDoc.disposition, t.disposition) && canReact(t));
}

/** Centers of the grid spaces a token covers at a position. */
export function spaceCenters(tokenDoc, pos) {
  const grid = canvas.grid;
  const saved = tokenDoc._source ?? tokenDoc;
  const data = {
    x: pos.x, y: pos.y, elevation: pos.elevation ?? saved.elevation,
    width: pos.width ?? saved.width, height: pos.height ?? saved.height, shape: pos.shape ?? saved.shape
  };
  let offsets = [];
  try { offsets = tokenDoc.getOccupiedGridSpaceOffsets(data); } catch { offsets = []; }
  if (offsets.length) return offsets.map(o => grid.getCenterPoint(o));
  // Gridless: use the token center.
  return [{ x: data.x + (data.width * grid.size) / 2, y: data.y + (data.height * grid.size) / 2 }];
}

/** Feet to a square dx, dy squares away, by the scene grid's own diagonal rule. For the pure spot cores. */
export function gridFeet(dx, dy) {
  const size = canvas.grid.size;
  return canvas.grid.measurePath([{ x: 0, y: 0 }, { x: Math.abs(dx) * size, y: Math.abs(dy) * size }]).distance;
}

/** Build an "is this step inside that hostile's reach?" test for a mover. */
export function reachTester(mover, reachFor = h => reachOf(h.actor)) {
  const grid = canvas.grid;
  const measure = (a, b) => grid.measurePath([a, b]).distance;
  const cache = new Map();
  const hostileSpaces = h => {
    // Where the hostile ends up: on Foundry v14 x, y and elevation follow the move animation for a moment.
    if (!cache.has(h.id)) { const at = origin(h); cache.set(h.id, { at, spaces: spaceCenters(h, at), reach: reachFor(h) }); }
    return cache.get(h.id);
  };
  const gridless = grid.type === CONST.GRID_TYPES.GRIDLESS;
  return (step, h) => {
    const hs = hostileSpaces(h);
    let d = spaceDistance(spaceCenters(mover, step), hs.spaces, step.elevation, hs.at.elevation, measure);
    if (gridless) d -= ((hs.at.width + (step.width ?? mover.width)) / 2) * grid.distance; // edge to edge
    return d <= hs.reach + 1e-6;
  };
}

/** Feet between two tokens, edge squares to edge squares, counting height. posA and posB override positions. */
export function tokenDistance(a, b, { posA = null, posB = null } = {}) {
  const pa = posA ?? origin(a);
  const pb = posB ?? origin(b);
  const measure = (x, y) => canvas.grid.measurePath([x, y]).distance;
  return spaceDistance(spaceCenters(a, pa), spaceCenters(b, pb), pa.elevation ?? a._source.elevation, pb.elevation ?? b._source.elevation, measure);
}

/** Position fields the movement API accepts. */
export function strip(w) {
  const out = { x: w.x, y: w.y };
  for (const k of ["elevation", "width", "height", "depth", "shape", "level", "action", "snapped", "explicit", "checkpoint"]) {
    if (w[k] !== undefined && w[k] !== null) out[k] = w[k];
  }
  return out;
}

/** A plan point as saved: the movement fields plus Flight Plan's Prone markers. */
export function keep(w) {
  const out = strip(w);
  for (const k of ["fpBefore", "fpAfter", "fpJump", "fpTeleport", "fpMount", "fpDismount", "fpGround"]) if (w[k]) out[k] = w[k];
  return out;
}

/** The token's current position as a waypoint. */
export function origin(tokenDoc) {
  const s = tokenDoc._source;
  return { x: s.x, y: s.y, elevation: s.elevation, width: s.width, height: s.height, shape: s.shape };
}

/**
 * Every grid step of a planned path, measured. steps[0] is the start.
 * @returns {{steps:object[], costs:number[]}}
 */
export function measurePlan(tokenDoc, waypoints, { preview = false, retag = null } = {}) {
  const path = [origin(tokenDoc), ...waypoints.map(strip)];
  // A teleport has no squares in between.
  const steps = tokenDoc.getCompleteMovementPath(path).filter(s => !(s.intermediate && s.action === "blink"));
  // Make sure steps[0] is the start, so costs line up with steps.
  const s0 = steps[0];
  if (!s0 || s0.x !== path[0].x || s0.y !== path[0].y) steps.unshift({ ...path[0], intermediate: false });
  // Water beyond a wall changes how steps are travelled, before they are priced.
  retag?.(steps);
  const measurer = tokenDoc.object ?? tokenDoc;
  // Region terrain (Difficult Terrain) is only priced once it is written into the path.
  const terrain = measurer.createTerrainMovementPath?.(steps, { preview }) ?? steps;
  const result = measurer.measureMovementPath(terrain);
  const at = alignSteps(steps, terrain);
  const costs = at.map(i => result.waypoints[i].cost);
  const distances = at.map(i => result.waypoints[i].distance ?? result.waypoints[i].cost);
  const actions = CONFIG.Token?.movement?.actions ?? {};
  // Teleporting and falling never provoke.
  for (const s of steps) s.teleport = !!actions[s.action]?.teleport || s.action === "fall" || s.action === "displace";
  return { steps, costs, distances, distance: result.distance, cost: result.cost };
}

/** Movement actions used by a path (for picking the speed). */
export function actionsOf(waypoints) {
  return [...new Set(waypoints.map(w => w.action).filter(Boolean))];
}

/** Name to show for a token: its token name, which the GM controls. */
export function label(tokenDoc) {
  return tokenDoc?.name ?? "Unknown";
}
