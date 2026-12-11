/**
 * Plan storage on the token, with no feature imports, so any feature can read or save a plan without pulling in
 * approval, teleport and the rest (FP-5). A plan is { legs: [{ waypoints }], armed, by, t, avoid, note, goal }.
 */
import { MODULE_ID } from "./movement-log.mjs";
import { keep } from "./tokens.mjs";
import { goalFromOldPlan } from "./goal-tree.mjs";

/** Read a plan, upgrading the old single-path format. */
export function getPlan(tokenDoc) {
  const p = tokenDoc?.getFlag(MODULE_ID, "plan");
  if (!p) return null;
  const legs = p.legs ?? (p.waypoints?.length ? [{ waypoints: p.waypoints }] : []);
  const clean = legs.filter(l => l?.waypoints?.length);
  // 0.26 goals (Get next to, Break away...) read as the 0.27 tree's goals (05b 18.1).
  return clean.length ? { ...p, legs: clean, armed: !!p.armed, ...(p.goal ? { goal: goalFromOldPlan(p.goal) } : {}) } : null;
}

export async function savePlan(tokenDoc, legs, extra = {}) {
  const clean = (legs ?? []).filter(l => l?.waypoints?.length).map(l => ({ waypoints: l.waypoints.map(keep) }));
  if (!clean.length) return tokenDoc.unsetFlag(MODULE_ID, "plan");
  const prev = getPlan(tokenDoc);
  // Replace the whole object so stale legs never linger.
  await tokenDoc.unsetFlag(MODULE_ID, "plan");
  // 17g: the Avoid pick and the note for the GM go with the plan; kept when a later save does not name them.
  const avoid = extra.avoid !== undefined ? extra.avoid : prev?.avoid ?? null;
  const note = extra.note !== undefined ? extra.note : prev?.note ?? "";
  // 17i (0.26.0): the goal in words for the GM: {id, label, use, target}.
  const goal = extra.goal !== undefined ? extra.goal : prev?.goal ?? null;
  return tokenDoc.setFlag(MODULE_ID, "plan", { legs: clean, armed: extra.armed ?? prev?.armed ?? false, by: prev?.by ?? game.user.id, t: Date.now(), avoid, note, goal });
}
