/**
 * Goals with lit squares (05 section 17i, 0.26.0): which weapon or spell, which creature, and the squares that serve
 * the goal. The player clicks the square; the module never chooses.
 *
 * Speed (measured live 2026-12-01, B51): a full price is about 1 ms a square, sight 0.2 to 0.4 ms. So squares are
 * filtered by distance, the goal's rule and occupancy first; only the rest are priced. Computed once per pick, not
 * on mouse move.
 *
 * Players see only what their character could know: enemies they can see, and 5 ft reach for every enemy (17g.2).
 */
import { log } from "./diag.mjs";
import { canSee } from "./sight.mjs";
import { pricePlan } from "./pricing.mjs";
import { occupantAt } from "./spaces.mjs";
import { activeCombat, canReact, hostilesOf, origin, reachTester, tokenDistance } from "./tokens.mjs";
import { isHostile } from "./geometry.mjs";
import { featsOf, litGoal, shadeFor, sideFilter, useOf, usesForGoal } from "./goal-core.mjs";
import { thoughtReach } from "./reach.mjs";
import { canFlank, flankingOn } from "./flank.mjs";
import { clearPath } from "./familiar-sight.mjs";
import { flanksAny } from "./flank-core.mjs";

const EPS = 1e-6;
const MAX_SQUARES = 2500;
/** Main-thread time one lighting may take (FP-3). Squares are checked nearest first, so a cut keeps the near ones. */
export const LIT_BUDGET_MS = 250;

/** The weapons and spells a goal asks about, for this creature. */
export function usesFor(tokenDoc, goal, choice = null) {
  const actor = tokenDoc?.actor;
  const character = actor?.type === "character";
  return usesForGoal(Array.from(actor?.items ?? [], i => useOf(i, { character })), goal, choice);
}

export const featsFor = tokenDoc => featsOf(Array.from(tokenDoc?.actor?.items ?? [], i => i.name));

/** Enemies this user can see (the GM sees all). */
const seenHostiles = (tokenDoc, gm) => hostilesOf(tokenDoc).filter(h => gm || h.object?.isVisible !== false);

/**
 * The creatures a goal can be about: others in the combat on this scene that this user can see, nearest first.
 * Protect lists only creatures that are not hostile to the mover.
 */
export function targetsFor(tokenDoc, goal, { gm = !!game.user?.isGM } = {}) {
  const need = litGoal(goal)?.target;
  if (!need) return [];
  const combat = activeCombat(tokenDoc.parent);
  const inCombat = new Set(Array.from(combat?.combatants ?? [], c => c.tokenId));
  const seen = Array.from(tokenDoc.parent?.tokens ?? []).filter(t => t.id !== tokenDoc.id && t.actor && !t.hidden && inCombat.has(t.id)
    && (gm || t.object?.isVisible !== false));
  const out = sideFilter(need, tokenDoc.disposition, seen);
  return out.map(t => ({ token: t, feet: tokenDistance(tokenDoc, t) })).sort((a, b) => a.feet - b.feet).map(x => x.token);
}

/** Allies that could flank this foe with the mover: in the combat, not hostile to the mover, seen, able to act. */
function flankersFor(from, foe) {
  const combat = activeCombat(from.parent);
  const inCombat = new Set(Array.from(combat?.combatants ?? [], c => c.tokenId));
  return Array.from(from.parent?.tokens ?? []).filter(t => t.id !== from.id && t.id !== foe.id && t.actor && !t.hidden && inCombat.has(t.id)
    && !isHostile(from.disposition, t.disposition) && canFlank(t));
}

/**
 * The lit squares.
 * @param {object} from      the mover where the current leg starts (the token, or a stand-in for a later leg)
 * @param {object} o
 * @param {string} o.goal
 * @param {object} [o.use]       from usesFor
 * @param {object} [o.target]    target TokenDocument
 * @param {object[]} [o.prior]   points already on the current leg; squares are lit from the last one
 * @param {number} o.budget      feet this leg may spend in all (movement left, plus Dash if picked)
 * @param {boolean} [o.gm]
 * @param {Function} [o.constrain]  the planner's wall constraint, passed to pricePlan
 * @param {object} [o.override]
 * @param {boolean} [o.current]  false for a later leg (priced as if it starts there)
 * @returns {{x: number, y: number, shade: string, why: string}[]}
 */
export function litSquares(from, { goal, use = null, target = null, prior = [], budget = 0, gm = !!game.user?.isGM, constrain = null, override = null, action = null, current = true, timeBudget = LIT_BUDGET_MS } = {}) {
  const rule = litGoal(goal);
  if (!rule || (rule.use && !use) || (rule.target && !target)) return [];
  const grid = canvas.grid;
  const feet = grid.distance || 5;
  const size = grid.size;
  const end = prior.at(-1) ?? origin(from);
  let spent = 0;
  if (prior.length) {
    try { spent = pricePlan(from, prior, { override, constrain, current }).cost ?? 0; } catch (err) { log().warn("goals: could not price the path so far", { message: err.message }); }
  }
  const left = budget - spent;
  if (left < feet - EPS) return [];
  const feats = featsFor(from);
  const hostiles = seenHostiles(from, gm);
  const inReach = reachTester(from, h => thoughtReach(from, h, { gm }));
  const near = reachTester(from, () => 5);
  // 18.8 Flanking (house rule): melee weapons and Unarmed Strike only.
  const flankers = goal === "next" && use?.kind === "weapon" && target && flankingOn() ? flankersFor(from, target) : [];
  const square = (doc, at) => ({ x: at.x / size, y: at.y / size, width: doc.width ?? 1, height: doc.height ?? 1 });
  const n = Math.floor(left / feet);
  const candidates = [];
  for (let dx = -n; dx <= n; dx++) {
    for (let dy = -n; dy <= n; dy++) {
      if (!dx && !dy) continue;
      const p = { x: end.x + dx * size, y: end.y + dy * size, elevation: end.elevation ?? origin(from).elevation };
      if (p.x < 0 || p.y < 0 || p.x >= canvas.dimensions.width || p.y >= canvas.dimensions.height) continue;
      if (grid.measurePath([end, p]).distance > left + EPS) continue;
      candidates.push(p);
      if (candidates.length >= MAX_SQUARES) break;
    }
  }
  const out = [];
  const far = p => Math.max(Math.abs(p.x - end.x), Math.abs(p.y - end.y));
  candidates.sort((a, b) => far(a) - far(b));
  const until = (globalThis.performance?.now?.() ?? Date.now()) + timeBudget;
  for (const [i, p] of candidates.entries()) {
    if ((globalThis.performance?.now?.() ?? Date.now()) > until) {
      out.stopped = candidates.length - i;
      log().warn("goals: lit squares stopped at the time budget", { goal, checked: i, left: out.stopped });
      break;
    }
    // The goal's rule first (cheap), then sight, then occupancy, then the full price.
    const facts = { use, feats };
    if (target) facts.feet = tokenDistance(from, target, { posA: p });
    if (goal === "next" || goal === "protect" || goal === "range") {
      if (shadeFor(goal, { ...facts, clear: true }) === null) continue;
    }
    if (goal === "away" || goal === "retreat") facts.inReach = hostiles.some(h => inReach(p, h));
    if ((goal === "away" || goal === "retreat") && facts.inReach) continue;
    if (goal === "range") {
      // 05d 20.3 (B72): a clear path is walls only; darkness or Invisible make the shot unseen (Disadvantage), not blocked.
      facts.clear = clearPath(from, target, { from: p });
      if (!facts.clear) continue;
      facts.unseen = canSee(from, target, { from: p }) === false;
      facts.enemyNear = hostiles.some(h => canReact(h) && near(p, h) && canSee(h, from, { to: p, unhidden: true }) !== false);
    }
    if (goal === "hide" || goal === "retreat") facts.seen = hostiles.some(h => canSee(h, from, { to: p, unhidden: true }) === true);
    const shade = shadeFor(goal, facts);
    if (!shade) continue;
    if (occupantAt(from, p)) continue;
    const best = cheapest(from, prior, { ...p, action: action ?? "walk" }, { override, constrain, current, budget });
    if (!best) continue;
    const flank = flankers.length && flanksAny(square(from, p), flankers.map(t => square(t, origin(t))), [square(target, origin(target))]);
    out.push({ x: p.x, y: p.y, shade: shade.shade, why: shade.why, ...(best.via ? { via: best.via } : {}), ...(flank ? { flank: true } : {}) });
  }
  return out;
}

/** The planner's wall and creature constraint for a token (the same one the drawn path uses). */
export function plannerConstrain(t) {
  return (steps, options = {}) => {
    try { return t.object.constrainMovementPath(steps, { preview: true, ...options }); }
    catch { return [steps, false]; /* no constraint info: the raw path */ }
  };
}

/** Price one path; null when a wall, a creature's space or a rule stops it, or it costs more than the budget. */
function priceOk(from, points, { override, constrain, current, budget }) {
  let priced;
  try { priced = pricePlan(from, points, { override, constrain, current }); }
  catch (err) { log().warn("goals: could not price a square", { message: err.message }); return null; }
  if (priced.wall || priced.walls?.stop || priced.occupied || (priced.why && priced.why !== "movement")) return null;
  return (priced.cost ?? Infinity) <= budget + EPS ? priced : null;
}

/**
 * The cheapest way to a square: straight, or around a creature in the way. dnd5e prices a creature's space as
 * Difficult Terrain (dnd5e module/canvas/token.mjs:62-82), so a straight line through the target can cost more than
 * walking round it. Then each free square next to a creature on the straight path is tried as a corner.
 * @returns {{cost: number, via: object|null}|null}
 */
export function cheapest(from, prior, p, o) {
  const straight = priceOk(from, [...prior, p], { ...o, budget: Infinity });
  if (straight && straight.cost <= o.budget + EPS) return { cost: straight.cost, via: null };
  // Which creatures are in the way: priced without the constraint, which stops the path at a hostile creature
  // (dnd5e module/canvas/token.mjs:84-120) and so would hide it.
  let steps = [];
  try { steps = pricePlan(from, [...prior, p], { override: o.override, current: o.current }).steps ?? []; }
  catch (err) { log().warn("goals: could not find what is in the way", { message: err.message }); }
  const size = canvas.grid.size;
  const crossed = new Map();
  for (const s of steps.slice(1, -1)) { const who = occupantAt(from, s); if (who) crossed.set(who.id, who); }
  let best = null;
  const tried = new Set();
  for (const who of crossed.values()) {
    const at = origin(who);
    for (let dx = -1; dx <= (who.width ?? 1); dx++) {
      for (let dy = -1; dy <= (who.height ?? 1); dy++) {
        const via = { x: at.x + dx * size, y: at.y + dy * size, elevation: p.elevation, action: p.action, explicit: true };
        const k = `${via.x},${via.y}`;
        if (tried.has(k) || occupantAt(from, via)) continue;
        tried.add(k);
        const priced = priceOk(from, [...prior, via, p], o);
        if (priced && (!best || priced.cost < best.cost)) best = { cost: priced.cost, via };
      }
    }
  }
  return best;
}

/** "8 squares lit (3 amber: long range: Disadvantage)." for the bar's status. */
export function litText(lit) {
  if (!lit) return "";
  if (!lit.length && lit.stopped) return "No near square serves this goal, and farther ones were skipped to keep the game responsive. Place the path by hand.";
  if (!lit.length) return "No square serves this goal within your movement. Try Dash, or another way.";
  const amber = lit.filter(s => s.shade === "amber");
  const whys = [...new Set(amber.map(s => s.why))];
  const cut = lit.stopped ? ` Only the nearest squares were checked (${lit.stopped} farther ones skipped to keep the game responsive).` : "";
  return `${lit.length} square${lit.length === 1 ? "" : "s"} lit${amber.length ? ` (${amber.length} amber: ${whys.join("; ")})` : ""}. Click one.${cut}`;
}
