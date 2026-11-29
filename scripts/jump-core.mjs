/**
 * Jumping rules (2024 PHB, Rules Glossary). No Foundry globals, so it can be tested in Node.
 *   Long Jump: up to your Strength score in feet after 10 ft of movement; standing, half.
 *   High Jump: 3 + Strength modifier feet (minimum 0) after 10 ft on foot; standing, half.
 *   Each foot jumped costs a foot of movement.
 */

/** Jump spell and Boots of Striding and Springing: once a turn, up to 30 ft for 10 ft of movement. */
export const SPRING = { feet: 30, cost: 10 };

/** The running start needed. Athlete needs only 5 ft. */
export const runUpNeeded = athlete => (athlete ? 5 : 10);

/**
 * The longest jump, in feet. Order of the changes (the PHB does not say): halve for standing,
 * then double (Step of the Wind) and the GM's multiplier, then add Peerless Athlete's 10 ft.
 */
export function jumpLimit({ kind, score = 10, mod = 0, running = false, double = false, multiplier = 1, plus = 0 }) {
  let feet = kind === "high" ? Math.max(0, 3 + mod) : Math.max(0, score);
  if (!running) feet /= 2;
  if (double) feet *= 2;
  feet *= Number(multiplier) > 0 ? Number(multiplier) : 1;
  return feet + plus;
}

/** High jump: how high a ledge can be caught, arms up. */
export const ledgeReach = (limit, height) => limit + 1.5 * height;

/** A point drawn with Foundry's own jump action has no type: up is a High Jump. */
export const jumpKind = (point, from) => point.fpJump
  ?? ((point.elevation ?? from?.elevation ?? 0) > (from?.elevation ?? 0) && point.x === from?.x && point.y === from?.y ? "high" : "long");

/**
 * The jumps in a path: for each jump point, the take-off step and the landing step.
 * @param {number[]} segments  for each step, the index of the point it travels to
 */
export function findJumps(points, segments) {
  const out = [];
  points.forEach((w, k) => {
    if (w.action !== "jump") return;
    const to = segments.lastIndexOf(k);
    if (to < 1) return;
    let from = to;
    while (from > 0 && segments[from] === k) from--;
    out.push({ k, from, to });
  });
  return out;
}

/**
 * Feet moved right before a step, going back until something else interrupts.
 * @param {object[]} steps        steps[i].action: how step i was reached
 * @param {number[]} distances    cumulative
 * @param {object} [p]
 * @param {string[]|null} p.actions  only these actions count (High Jump: on foot)
 * @param {Set<number>} p.breaks     steps where something else happened (Stand up): nothing before counts
 */
export function runUp(steps, distances, from, { actions = null, breaks = new Set() } = {}) {
  let feet = 0;
  for (let i = from; i > 0 && !breaks.has(i); i--) {
    const action = steps[i].action ?? "walk";
    if (["blink", "displace", "teleport", "fall"].includes(action)) break;
    if (actions && !actions.includes(action)) break;
    feet += distances[i] - distances[i - 1];
  }
  return feet;
}

/** Replace what a stretch of the path costs. values[i - from] is the total from the take-off to step i. */
export function replaceStretch(totals, from, to, values) {
  const shift = (totals[to] - totals[from]) - values[to - from];
  return totals.map((v, i) => (i <= from ? v : i <= to ? totals[from] + values[i - from] : v - shift));
}
