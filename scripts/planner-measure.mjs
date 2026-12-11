/** Pricing a planned leg, also for the bar's saved plan. */
import { log } from "./diag.mjs";
import { keep } from "./tokens.mjs";
import { pricePlan } from "./pricing.mjs";
import { legStart } from "./plan.mjs";
import { getOverride } from "./override.mjs";

/** Price a leg: steps, cost, where it stops and why. Only the first leg has this turn's limits. */
export function measureLeg(t, legs, index) {
  const leg = legs[index];
  // A later leg is priced from where the earlier one ends.
  const from = index === 0 ? t : startingAt(t, legStart(t, legs, index), legs, index);
  const constrain = (steps, options = {}) => {
    try { return t.object.constrainMovementPath(steps, { preview: true, ...options }); }
    catch { return [steps, false]; /* no constraint info: show the raw path */ }
  };
  return pricePlan(from, leg.waypoints, { override: getOverride(t), current: index === 0, constrain });
}

/** The token as if it stood at a later leg's start. */
export function startingAt(t, start, legs, index) {
  let prone = !!t.actor?.statuses?.has("prone");
  for (const leg of legs.slice(0, index)) {
    for (const w of leg.waypoints) for (const e of [w.fpBefore, w.fpAfter]) { if (e === "drop") prone = true; if (e === "stand") prone = false; }
  }
  const statuses = new Set(t.actor?.statuses ?? []);
  if (prone) statuses.add("prone"); else statuses.delete("prone");
  const actor = t.actor ? new Proxy(t.actor, { get: (a, k) => {
    if (k === "statuses") return statuses;
    const v = Reflect.get(a, k);
    return typeof v === "function" && k !== "constructor" ? v.bind(a) : v;
  } }) : t.actor;
  const source = { ...t._source, ...keep(start) };
  return new Proxy(t, { get: (doc, k) => {
    if (k === "_source") return source;
    if (k === "actor") return actor;
    const v = Reflect.get(doc, k);
    return typeof v === "function" ? v.bind(doc) : v;
  } });
}

/** Cost of each saved leg, for the bar. */
export function legCosts(tokenDoc, legs) {
  return legs.map((leg, i) => {
    try { return Math.round(measureLeg(tokenDoc, legs, i).cost); }
    catch { return null; }
  });
}

/** What the bar needs about the next saved leg: where it stops and why. */
export function nextLeg(tokenDoc, legs) {
  try { return legs?.length ? measureLeg(tokenDoc, legs, 0) : null; }
  catch (err) { log().warn("planner: could not measure the next leg", { message: err.message }); return null; }
}
