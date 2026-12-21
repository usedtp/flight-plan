/**
 * Pure rules for spells, features and extra moves (0.16.0). No Foundry globals, so it can be tested in Node.
 */
import { EXTRA_MOVES, LEVITATE } from "./movement-traits.mjs";

const norm = s => String(s ?? "").trim().toLowerCase();
const EPS = 1e-6;

export const extraById = id => EXTRA_MOVES.find(e => e.id === id) ?? null;

/** A name without a trailing bracket: "Prowl (Tiger or Hybrid Form Only)" is "prowl". */
const bare = s => norm(String(s ?? "").replace(/\s*\([^)]*\)\s*$/, ""));

/**
 * Extra moves offered by using something. names: activity and item names; items: the actor's item names.
 * npc: the user is an NPC, so Monster Manual moves (matched without a bracket) count and player-only ones don't.
 */
export function extrasFor(names, items, { npc = false } = {}) {
  const used = new Set(names.filter(Boolean).map(norm));
  const usedBare = new Set(names.filter(Boolean).map(bare));
  const has = new Set(items.map(norm));
  return EXTRA_MOVES.filter(e => (e.npc ? npc : !(e.pc && npc))
    && e.names.some(n => (e.npc ? usedBare : used).has(norm(n))) && (!e.needs || has.has(norm(e.needs))));
}

/** Half Speed rounds down. */
export const extraFeet = (amount, speed) => typeof amount === "number" ? amount
  : Math.max(0, amount === "half" ? Math.floor(speed / 2) : speed);

/**
 * Levitate: the first step that is not climbing, or more than 20 ft above or below the start.
 * @returns {{index:number, why:string}|null}
 */
export function levitateViolation(steps) {
  for (let i = 1; i < steps.length; i++) {
    const s = steps[i];
    if (!["climb", "blink", "displace", "fall"].includes(s.action)) return { index: i, why: "Levitating: move only by climbing along a surface" };
    if (Math.abs((s.elevation ?? 0) - (steps[0].elevation ?? 0)) > LEVITATE.rise + EPS) return { index: i, why: `Levitating: ${LEVITATE.rise} ft up or down a turn` };
  }
  return null;
}

/**
 * Gust of Wind: each foot moved closer to the caster inside the Line costs 1 extra.
 * @param {number[]} costs      cumulative cost to each step
 * @param {number[]} distances  cumulative distance to each step
 * @param {boolean[]} inside    is each step inside the Line
 * @param {number[]} toCaster   distance from the caster at each step
 */
export function gustCosts(costs, distances, inside, toCaster) {
  let sum = 0;
  return costs.map((c, i) => {
    if (i && inside[i] && toCaster[i] < toCaster[i - 1] - EPS) sum += distances[i] - distances[i - 1];
    return c + sum;
  });
}

/**
 * The straight line a path ends with: where it starts, and how many squares it covers.
 * @param {{x:number,y:number}[]} steps
 */
export function straightEnd(steps) {
  if (steps.length < 2) return null;
  const dir = (a, b) => `${Math.sign(Math.round(b.x - a.x))},${Math.sign(Math.round(b.y - a.y))}`;
  let i = steps.length - 1;
  const want = dir(steps[i - 1], steps[i]);
  if (want === "0,0") return null;
  while (i > 0 && dir(steps[i - 1], steps[i]) === want) i--;
  return { from: steps[i], to: steps.at(-1), index: i };
}

/** A monster attack's charge rider: "moved 20+ feet straight toward it immediately before the hit" gives 20, else null. */
export function chargeNeed(text) {
  const m = /moved\s+(\d+)\+?\s*(?:feet|ft)\s+straight toward/i.exec(String(text ?? ""));
  return m ? Number(m[1]) : null;
}
