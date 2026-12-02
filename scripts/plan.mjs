/**
 * Plans: storage, drag capture, submit, and drawing saved plans for their owner and the GM.
 *
 * A plan is stored on the token: { legs: [{ waypoints: [...] }, ...], armed: boolean, by, t }
 * Each leg is one move (move, act, move again). Execute runs the first leg.
 * "armed" means: run the first leg automatically when this token's turn starts.
 */
import { dnd5eTeleporting } from "./teleport.mjs";
import { log } from "./diag.mjs";
import { MODULE_ID, CHANNEL, record } from "./movement-log.mjs";
import { inCombat, isTurnOf, keep, origin, strip } from "./tokens.mjs";
import { getRequest, needsApproval, sendRoute } from "./approval.mjs";
import { goalFromOldPlan } from "./goal-tree.mjs";

function enabled() {
  try { return game.settings.get(MODULE_ID, "enabled"); } catch { return false; }
}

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

export async function setArmed(tokenDoc, armed) {
  const p = getPlan(tokenDoc);
  if (!p) return;
  await tokenDoc.setFlag(MODULE_ID, "plan", { ...p, armed });
  record("plan.armed", { token: tokenDoc.uuid, armed });
}

/** Where a leg starts: the token, or the end of the previous leg. */
export function legStart(tokenDoc, legs, index) {
  if (index === 0) return origin(tokenDoc);
  const prev = legs[index - 1]?.waypoints?.at(-1);
  return prev ? { ...origin(tokenDoc), ...prev } : origin(tokenDoc);
}

/** Waypoints of a movement, excluding the starting position. */
function pathOf(tokenDoc, movement) {
  const start = origin(tokenDoc);
  const all = [...(movement.passed?.waypoints ?? []), ...(movement.pending?.waypoints ?? [])].map(strip);
  return all.filter((w, i) => !(i === 0 && w.x === start.x && w.y === start.y && (w.elevation ?? start.elevation) === start.elevation));
}

/**
 * preMoveToken: players' drags and arrow keys during combat go through Flight Plan.
 * On their turn they run now. Otherwise they become a one-leg plan.
 * Returns false to stop Foundry from moving the token directly.
 */
export function onPreMoveToken(tokenDoc, movement) {
  if (!enabled() || game.user.isGM) return;
  if (!inCombat(tokenDoc) || !tokenDoc.isOwner) return;
  if (!["dragging", "keyboard"].includes(movement.method)) return;
  const waypoints = pathOf(tokenDoc, movement);
  // dnd5e's Teleport button is not a drag.
  if (!waypoints.length || dnd5eTeleporting(tokenDoc)) return;
  record("plan.drawn", { token: tokenDoc.uuid, method: movement.method, count: waypoints.length, turn: isTurnOf(tokenDoc) });
  if (!isTurnOf(tokenDoc)) savePlan(tokenDoc, [{ waypoints }]);
  // Route approval (17b.1): the drag becomes the plan and a request to the GM.
  else if (needsApproval()) askFor(tokenDoc, waypoints);
  else sendMove(tokenDoc, waypoints, false);
  return false;
}

/** Execute: run the first leg of the saved plan, or with route approval on, send it to the GM. */
export function submit(tokenDoc) {
  const plan = getPlan(tokenDoc);
  if (!plan) return ui.notifications.warn("Flight Plan: no plan yet. Press Plan path and click the map.");
  if (needsApproval()) {
    if (getRequest(tokenDoc)) return ui.notifications.info("Flight Plan: the GM has your route already.");
    return sendRoute(tokenDoc, plan.legs[0].waypoints, true);
  }
  return sendMove(tokenDoc, plan.legs[0].waypoints, true);
}

async function askFor(tokenDoc, waypoints) {
  try {
    if (getRequest(tokenDoc)) return ui.notifications.info("Flight Plan: the GM has a route of yours already. Take it back first.");
    await savePlan(tokenDoc, [{ waypoints }]);
    await sendRoute(tokenDoc, waypoints, true);
  } catch (err) { log().error("route request", err, { token: tokenDoc.uuid }); }
}

/** Send a move to the GM's browser, which runs it. */
export function sendMove(tokenDoc, waypoints, fromPlan) {
  if (!game.users.activeGM) {
    if (!fromPlan) savePlan(tokenDoc, [{ waypoints }]);
    return ui.notifications.warn("Flight Plan: no GM is online to move your token. Your plan is saved.");
  }
  const planId = foundry.utils.randomID();
  const msg = { type: "submit", tokenUuid: tokenDoc.uuid, waypoints, fromPlan, planId, from: game.user.id };
  record("plan.submit", { planId, token: tokenDoc.uuid, count: waypoints.length, fromPlan });
  if (game.user.isActiveGM) return import("./execute.mjs").then(m => m.executePlan(msg));
  game.socket.emit(CHANNEL, msg);
}

export async function clearPlan(tokenDoc) {
  await tokenDoc.unsetFlag(MODULE_ID, "plan");
  record("plan.cleared", { token: tokenDoc.uuid });
}

/* -------------------------------------------- */
/*  Drawing saved plans                          */
/* -------------------------------------------- */

let layer = null;

export function drawPlans() {
  if (!canvas?.ready) return;
  if (!layer || layer.destroyed) {
    layer = new PIXI.Graphics();
    layer.name = "flight-plan-paths";
    (canvas.interface ?? canvas.stage).addChild(layer);
  }
  layer.clear();
  const size = canvas.grid.size;
  for (const t of canvas.scene.tokens) {
    if (!(game.user.isGM || t.isOwner)) continue; // GM and owner only
    // A GM-proposed path: drawn white and thin until the player accepts it.
    const prop = t.getFlag(MODULE_ID, "proposal");
    if (prop?.legs?.length) {
      const c2 = w => ({ x: w.x + ((w.width ?? t.width) * size) / 2, y: w.y + ((w.height ?? t.height) * size) / 2 });
      prop.legs.forEach((leg, i) => {
        if (!leg.waypoints?.length) return;
        const pts = [legStart(t, prop.legs, i), ...leg.waypoints].map(c2);
        layer.lineStyle({ width: 2, color: 0xffffff, alpha: 0.9 });
        layer.moveTo(pts[0].x, pts[0].y); for (const p of pts.slice(1)) layer.lineTo(p.x, p.y);
        for (const p of pts.slice(1)) { layer.beginFill(0xffffff, 0.9); layer.drawRect(p.x - 5, p.y - 5, 10, 10); layer.endFill(); }
      });
    }
    const plan = getPlan(t);
    if (!plan) continue;
    const color = Number(game.users.get(plan.by)?.color ?? 0xffcc00);
    const center = w => ({ x: w.x + ((w.width ?? t.width) * size) / 2, y: w.y + ((w.height ?? t.height) * size) / 2 });
    plan.legs.forEach((leg, i) => {
      const pts = [legStart(t, plan.legs, i), ...leg.waypoints].map(center);
      const alpha = i === 0 ? 0.95 : 0.55;
      layer.lineStyle({ width: 6, color: 0x000000, alpha: 0.4 * alpha });
      layer.moveTo(pts[0].x, pts[0].y); for (const p of pts.slice(1)) layer.lineTo(p.x, p.y);
      layer.lineStyle({ width: 3, color, alpha });
      layer.moveTo(pts[0].x, pts[0].y); for (const p of pts.slice(1)) layer.lineTo(p.x, p.y);
      for (const p of pts.slice(1)) { layer.beginFill(color, alpha); layer.drawCircle(p.x, p.y, i === 0 ? 6 : 4); layer.endFill(); }
    });
  }
}
