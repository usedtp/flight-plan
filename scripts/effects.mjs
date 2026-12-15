/**
 * Pure rules for movement effects: how long they last, what a Speed effect changes, slowing areas,
 * and Freedom of Movement. No Foundry globals, so it can be tested in Node.
 */

export const UNTIL = {
  turnEnd: "End of this turn",
  sourceStart: "Start of the source's next turn",
  targetStart: "Start of the target's next turn",
  targetEnd: "End of the target's next turn",
  sourceEnd: "End of the source's next turn",
  rounds: "Number of rounds",
  removed: "Until removed"
};

/**
 * Has a timed effect run out at this turn change?
 * @param {object} t        {until, source, target, round, turn, rounds}: combatant token ids and when it was set
 * @param {object} prior    {round, turn, tokenId} of the turn that just ended
 * @param {object} current  {round, turn, tokenId} of the turn that starts
 */
export function isExpired(t, prior, current) {
  const setThisTurn = at => at.round === t.round && at.turn === t.turn;
  switch (t.until) {
    case "turnEnd": return !setThisTurn(current);
    case "sourceStart": return !setThisTurn(current) && current.tokenId === (t.source ?? t.target);
    case "targetStart": return !setThisTurn(current) && current.tokenId === t.target;
    case "targetEnd": return prior.tokenId === t.target && !setThisTurn(prior);
    case "sourceEnd": return prior.tokenId === (t.source ?? t.target) && !setThisTurn(prior);
    case "rounds": return current.round > t.round + t.rounds - 1 && (current.round > t.round + t.rounds || current.turn >= t.turn);
    default: return false;
  }
}

export const SPEED_KINDS = { zero: "Speed 0", half: "Speed halved", minus: "Speed minus N ft", plus: "Speed plus N ft" };

/** The Active Effect changes of a Speed effect, so dnd5e computes the numbers. */
export function speedChanges(kind, feet = 0) {
  if (kind === "zero") return [{ key: "system.attributes.movement.multiplier", type: "override", value: 0 }];
  if (kind === "half") return [{ key: "system.attributes.movement.multiplier", type: "multiply", value: 0.5 }];
  const n = Math.abs(Number(feet) || 0);
  return [{ key: "system.attributes.movement.bonus", type: "add", value: kind === "minus" ? -n : n }];
}

/** Does this effect change lower Speed? */
export function reducesSpeed(change) {
  const key = String(change.key ?? "");
  if (!key.startsWith("system.attributes.movement.")) return false;
  const field = key.slice("system.attributes.movement.".length);
  if (!/^(multiplier|bonus|walk|fly|swim|climb|burrow|speeds)/.test(field)) return false;
  const v = Number(change.value);
  if (change.type === "subtract") return v > 0;
  if (change.type === "multiply") return v < 1;
  if (change.type === "add") return v < 0;
  if (change.type === "override") return field === "multiplier" ? v < 1 : v === 0;
  return false;
}

/**
 * Furthest step reachable when part of the path is inside an area that halves Speed.
 *   halve       inside, movement left = half Speed minus feet already moved; outside, full Speed minus feet moved.
 *   doubleCost  each foot inside costs 1 extra foot.
 * @param {number[]} costs    cumulative cost to each step
 * @param {boolean[]} inside  is each step inside the area
 * @param {object} p          {speed, bonus, used, extra, mode, speeds, extraAt}
 *   speeds: the Speed that applies at each step (speed switching); extraAt: movement spent before each step (Stand up).
 * @returns {{end:number, costs:number[]}}
 */
export function areaReach(costs, inside, { speed, bonus = 0, used = 0, extra = 0, mode = "halve", speeds = null, extraAt = null }) {
  const out = [costs[0] ?? 0];
  let end = 0;
  let open = true;
  for (let i = 1; i < costs.length; i++) {
    const delta = costs[i] - costs[i - 1];
    out.push(out[i - 1] + delta * (mode === "doubleCost" && inside[i] ? 2 : 1));
    const here = speeds ? speeds[i] : speed;
    const limit = (mode === "halve" && inside[i] ? Math.floor(here / 2) : here) + bonus - used - extra - (extraAt?.[i] ?? 0);
    // A step that costs nothing (teleport) is always reachable.
    if (open && Number.isFinite(out[i]) && (out[i] <= limit + 1e-6 || delta === 0)) end = i;
    else open = false;
  }
  return { end, costs: out };
}
