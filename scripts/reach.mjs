/**
 * Reach you think (05a 17j, B52). A player's planner uses the reach the character thinks an enemy has: 5 ft unless
 * the player picked 10 or 15 ft. The pick is kept on the mover's actor, by kind of enemy, across fights.
 * The GM sees the real reach. Running the move (execute.mjs), NPC Opportunity Attacks and Reactive Strike keep real reach.
 */
import { MODULE_ID } from "./movement-log.mjs";
import { hostilesOf, origin, reachOf, reachTester } from "./tokens.mjs";
import { REACH_PICKS, thoughtReachCore } from "./avoid-core.mjs";

/** The kind of creature: every token from the same world actor; with no actor, the token name (a dot would nest the flag). */
export const kindOf = doc => doc.actorId ?? String(doc.name ?? "").replace(/\./g, "_");

/** What the mover's character has picked so far: { <kind>: 5|10|15 }. */
export const knownOf = mover => mover?.actor?.getFlag?.(MODULE_ID, "knownReach") ?? {};

/** The reach the mover plans with for this enemy: real for the GM, the pick (else 5 ft) for a player. */
export function thoughtReach(mover, hostile, { gm = !!game.user?.isGM } = {}) {
  return gm ? reachOf(hostile.actor) : thoughtReachCore(knownOf(mover), kindOf(hostile));
}

/** Save a pick on the mover's actor. Returns false for a reach that is not 5, 10 or 15 or a mover with no actor. */
export async function setReachPick(mover, hostile, feet) {
  if (!REACH_PICKS.includes(feet) || !mover?.actor) return false;
  await mover.actor.setFlag(MODULE_ID, "knownReach", { [kindOf(hostile)]: feet });
  return true;
}

/** The enemies the mover can act against that this user can see (the filter pathOAs uses). */
export const seenEnemies = (mover, gm) => (mover?.parent?.tokens ? hostilesOf(mover) : []).filter(h => gm || h.object?.isVisible !== false);

/**
 * One ring per seen enemy: the squares inside the reach the user thinks it has, not counting the enemy's own space.
 * Squares come from reachTester, so the grid's diagonal rule applies. The ring is for a creature of one square.
 * @returns {{id: string, name: string, feet: number, at: object, squares: {x: number, y: number}[]}[]}
 */
export function reachRings(mover, { gm = !!game.user?.isGM } = {}) {
  const size = canvas.grid.size, unit = canvas.grid.distance || 5;
  return seenEnemies(mover, gm).map(h => {
    const feet = thoughtReach(mover, h, { gm });
    const test = reachTester(mover, () => feet);
    const at = origin(h);
    const w = h.width ?? 1, tall = h.height ?? 1, n = Math.ceil(feet / unit);
    const squares = [];
    for (let dx = -n; dx < w + n; dx++) {
      for (let dy = -n; dy < tall + n; dy++) {
        if (dx >= 0 && dx < w && dy >= 0 && dy < tall) continue;
        const step = { x: at.x + dx * size, y: at.y + dy * size, elevation: at.elevation, width: 1, height: 1 };
        if (test(step, h)) squares.push({ x: step.x, y: step.y });
      }
    }
    return { id: h.id, name: h.name, feet, at, width: w, height: tall, squares };
  });
}

/** The seen enemy whose space holds a canvas point, or null. A player only: the GM gets no menu. */
export function enemyAt(mover, p, { gm = !!game.user?.isGM } = {}) {
  if (gm || !mover?.parent?.tokens) return null;
  const size = canvas.grid.size;
  return seenEnemies(mover, false).find(h => {
    const at = origin(h);
    return p.x >= at.x && p.x < at.x + (h.width ?? 1) * size && p.y >= at.y && p.y < at.y + (h.height ?? 1) * size;
  }) ?? null;
}

/** Where the menu and its three buttons stand, beside the enemy's token (canvas pixels). */
export function menuLayout(hostile, size) {
  const at = origin(hostile);
  const x = at.x + (hostile.width ?? 1) * size + 8, h = Math.max(26, Math.round(size * 0.4)), w = Math.round(size * 1.2);
  return { title: { x, y: at.y - h - 4 }, items: REACH_PICKS.map((feet, i) => ({ feet, x, y: at.y + i * (h + 4), w, h })) };
}
