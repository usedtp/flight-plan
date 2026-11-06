/**
 * Player side: turn a drag into a plan, keep it until their turn, submit with one click,
 * and draw saved plans for their owner and the GM.
 */
import { MODULE_ID, CHANNEL, log } from "./log.mjs";
import { inCombat, isTurnOf, origin, strip } from "./tokens.mjs";

function enabled() {
  try { return game.settings.get(MODULE_ID, "enabled"); } catch { return false; }
}

/** Waypoints of a movement, excluding the starting position. */
function pathOf(tokenDoc, movement) {
  const start = origin(tokenDoc);
  const all = [...(movement.passed?.waypoints ?? []), ...(movement.pending?.waypoints ?? [])].map(strip);
  return all.filter((w, i) => !(i === 0 && w.x === start.x && w.y === start.y && (w.elevation ?? start.elevation) === start.elevation));
}

/**
 * preMoveToken: players' moves during combat become plans.
 * Returns false to stop Foundry from moving the token directly.
 */
export function onPreMoveToken(tokenDoc, movement) {
  if (!enabled() || game.user.isGM) return;
  if (!inCombat(tokenDoc) || !tokenDoc.isOwner) return;
  if (!["dragging", "keyboard"].includes(movement.method)) return;

  let waypoints = pathOf(tokenDoc, movement);
  if (!waypoints.length) return;

  if (movement.method === "keyboard") {
    // Arrow keys add a step to the end of the saved plan.
    const saved = tokenDoc.getFlag(MODULE_ID, "plan")?.waypoints ?? [];
    if (saved.length) {
      const start = origin(tokenDoc);
      const last = saved.at(-1);
      const dest = waypoints.at(-1);
      waypoints = [...saved, { ...dest, x: last.x + (dest.x - start.x), y: last.y + (dest.y - start.y),
        elevation: (last.elevation ?? start.elevation) + ((dest.elevation ?? start.elevation) - start.elevation) }];
    }
  }

  const plan = { waypoints, by: game.user.id, t: Date.now() };
  log("plan.drawn", { token: tokenDoc.uuid, method: movement.method, count: waypoints.length, turn: isTurnOf(tokenDoc) });
  if (isTurnOf(tokenDoc)) submit(tokenDoc, plan);
  else tokenDoc.setFlag(MODULE_ID, "plan", plan);
  return false;
}

/** Send a plan to the GM to run. */
export function submit(tokenDoc, plan = tokenDoc.getFlag(MODULE_ID, "plan")) {
  if (!plan?.waypoints?.length) return ui.notifications.warn("Flight Plan: no plan to submit. Drag your token to draw one.");
  if (!game.users.activeGM) {
    tokenDoc.setFlag(MODULE_ID, "plan", plan);
    return ui.notifications.warn("Flight Plan: no GM is online to move your token. Your plan is saved.");
  }
  const planId = foundry.utils.randomID();
  const msg = { type: "submit", tokenUuid: tokenDoc.uuid, waypoints: plan.waypoints, planId, from: game.user.id };
  log("plan.submit", { planId, token: tokenDoc.uuid, count: plan.waypoints.length });
  if (game.user.isActiveGM) return import("./execute.mjs").then(m => m.executePlan(msg));
  game.socket.emit(CHANNEL, msg);
}

export async function clearPlan(tokenDoc) {
  await tokenDoc.unsetFlag(MODULE_ID, "plan");
  log("plan.cleared", { token: tokenDoc.uuid });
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
    const plan = t.getFlag(MODULE_ID, "plan");
    if (!plan?.waypoints?.length) continue;
    const color = Number(game.users.get(plan.by)?.color ?? 0xffcc00);
    const center = w => ({ x: w.x + ((w.width ?? t.width) * size) / 2, y: w.y + ((w.height ?? t.height) * size) / 2 });
    const pts = [origin(t), ...plan.waypoints].map(center);
    layer.lineStyle({ width: 6, color: 0x000000, alpha: 0.5 });
    layer.moveTo(pts[0].x, pts[0].y);
    for (const p of pts.slice(1)) layer.lineTo(p.x, p.y);
    layer.lineStyle({ width: 3, color, alpha: 0.9 });
    layer.moveTo(pts[0].x, pts[0].y);
    for (const p of pts.slice(1)) layer.lineTo(p.x, p.y);
    for (const p of pts.slice(1)) { layer.beginFill(color, 0.9); layer.drawCircle(p.x, p.y, 6); layer.endFill(); }
  }
}
