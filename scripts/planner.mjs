/**
 * Point-and-click planner.
 * Click the map to add a point, right-click to remove the last one, New leg to start the next move.
 * Shows the running cost at every point against the movement left, and where a wall stops the path.
 */
import { log } from "./diag.mjs";
import { MODULE_ID, record } from "./movement-log.mjs";
import { lastReachableIndex } from "./geometry.mjs";
import { actionsOf, remainingFor, strip } from "./tokens.mjs";
import { getPlan, legStart, savePlan } from "./plan.mjs";
import { getOverride } from "./override.mjs";
import { getProposal, plansAsProposal, saveProposal } from "./proposals.mjs";

/** The planning session, or null. */
export let session = null;
let gfx = null;
let labels = null;
let downAt = null;
const listeners = [];

const OK = 0x3fbf5f;     // within movement left
const OVER = 0xd9534f;   // beyond movement left, or blocked

export function isPlanning(tokenDoc) {
  return !!session && (!tokenDoc || session.tokenDoc.id === tokenDoc.id);
}

/** Start planning for a token, continuing any saved plan. */
export function startPlanning(tokenDoc, onChange) {
  stopPlanning(false);
  const asProposal = plansAsProposal(tokenDoc);
  const saved = asProposal ? getProposal(tokenDoc) : getPlan(tokenDoc);
  session = {
    tokenDoc,
    asProposal,
    onChange,
    legs: saved ? foundry.utils.deepClone(saved.legs) : [],
    current: saved ? saved.legs.length - 1 : 0,
    preview: null
  };
  if (!session.legs.length) session.legs.push({ waypoints: [] });
  session.current = session.legs.length - 1;
  // Listen on window in the capture phase, before Foundry's canvas handlers see the click.
  const view = canvas.app.view;
  const onBoard = fn => ev => { if (ev.target === view) fn(ev); };
  const on = (type, fn) => { const h = onBoard(fn); window.addEventListener(type, h, true); listeners.push([type, h]); };
  on("pointerdown", ev => log().guard("planner.down", () => {
    // Mac: Ctrl+click is a right-click. Trackpad two-finger tap arrives as button 2.
    const remove = ev.button === 2 || (ev.button === 0 && ev.ctrlKey && isMac());
    downAt = { x: ev.clientX, y: ev.clientY, button: remove ? 2 : ev.button, pointerType: ev.pointerType };
    if (ev.button === 0) { ev.stopPropagation(); ev.preventDefault(); } // left click or tap: ours. Right drag still pans.
  }));
  on("pointerup", ev => log().guard("planner.up", () => onPointerUp(ev)));
  on("contextmenu", ev => { ev.preventDefault(); ev.stopPropagation(); });
  document.addEventListener("keydown", onKey, true);
  canvas.app.view.style.cursor = "crosshair";
  record("planner.start", { token: tokenDoc.uuid, legs: session.legs.length });
  redraw();
  onChange?.();
}

/** End planning. save=true keeps the plan on the token. */
export async function stopPlanning(save = true) {
  if (!session) return;
  const s = session;
  session = null;
  const view = canvas.app?.view;
  for (const [type, fn] of listeners.splice(0)) window.removeEventListener(type, fn, true);
  document.removeEventListener("keydown", onKey, true);
  if (view) view.style.cursor = "";
  gfx?.clear(); labels?.removeChildren().forEach(c => c.destroy());
  if (save) {
    if (s.asProposal) await saveProposal(s.tokenDoc, s.legs, "draft");
    else await savePlan(s.tokenDoc, s.legs);
    record("planner.save", { token: s.tokenDoc.uuid, legs: s.legs.map(l => l.waypoints.length) });
  }
  s.onChange?.();
}

export function undoPoint() {
  if (!session) return;
  const leg = session.legs[session.current];
  if (leg.waypoints.length) leg.waypoints.pop();
  else if (session.legs.length > 1) { session.legs.pop(); session.current = session.legs.length - 1; }
  redraw(); session.onChange?.();
}

export function newLeg() {
  if (!session) return;
  if (!session.legs[session.current].waypoints.length) return ui.notifications.info("Flight Plan: add at least one point to this leg first.");
  session.legs.push({ waypoints: [] });
  session.current = session.legs.length - 1;
  redraw(); session.onChange?.();
}

export function clearAll() {
  if (!session) return;
  session.legs = [{ waypoints: [] }];
  session.current = 0;
  redraw(); session.onChange?.();
}

/** Summary for the bar: cost of each leg, and whether the first is within movement left. */
export function summary() {
  if (!session) return null;
  return { legs: session.legs.map(l => l.waypoints.length), current: session.current, preview: session.preview };
}

function isMac() {
  return /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
}

function onKey(ev) {
  if (!session) return;
  if (ev.key === "Escape") { ev.stopPropagation(); ev.preventDefault(); stopPlanning(true); }
  else if (ev.key === "Enter") { ev.stopPropagation(); ev.preventDefault(); stopPlanning(true); }
  else if (ev.key === "Backspace" || ev.key === "Delete" || (ev.key === "z" && (ev.metaKey || ev.ctrlKey))) {
    if (ev.target?.closest?.("input, textarea, [contenteditable]")) return; // typing in chat
    ev.stopPropagation(); ev.preventDefault(); undoPoint();
  }
}

function onPointerUp(ev) {
  if (!session || !downAt) return;
  const moved = Math.hypot(ev.clientX - downAt.x, ev.clientY - downAt.y);
  const button = downAt.button;
  // Trackpads and touch wobble a few pixels during a tap; more than this is a drag (panning).
  // Mac trackpads report as "mouse", so allow some wobble for everyone.
  const slop = downAt.pointerType === "touch" || downAt.pointerType === "pen" ? 16 : 10;
  if (moved > slop) { downAt = null; return; }
  downAt = null;
  if (button === 2) { ev.stopPropagation(); undoPoint(); return; }
  if (button !== 0) return;
  ev.stopPropagation(); ev.preventDefault();
  const t = session.tokenDoc;
  const p = canvas.canvasCoordinatesFromClient({ x: ev.clientX, y: ev.clientY });
  const size = canvas.grid.size;
  const topLeft = { x: p.x - (t.width * size) / 2, y: p.y - (t.height * size) / 2 };
  const snapped = t.object?.getSnappedPosition?.(topLeft) ?? topLeft;
  const leg = session.legs[session.current];
  const prev = leg.waypoints.at(-1) ?? legStart(t, session.legs, session.current);
  if (Math.round(prev.x) === Math.round(snapped.x) && Math.round(prev.y) === Math.round(snapped.y)) return;
  leg.waypoints.push({ x: Math.round(snapped.x), y: Math.round(snapped.y), elevation: prev.elevation ?? t._source?.elevation ?? t.elevation, action: t.movementAction ?? "walk", explicit: true });
  redraw(); session.onChange?.();
}

/** Measure a leg: steps, cumulative cost, and where walls stop it. */
function measureLeg(t, start, waypoints) {
  const path = [strip(start), ...waypoints.map(strip)];
  let steps = t.getCompleteMovementPath(path);
  if (!steps.length || steps[0].x !== path[0].x || steps[0].y !== path[0].y) steps.unshift({ ...path[0] });
  let blockedAt = null;
  try {
    const [constrained, wasConstrained] = t.object.constrainMovementPath(steps, { preview: true });
    if (wasConstrained) { blockedAt = constrained.length - 1; steps = constrained; }
  } catch { /* no constraint info: show the raw path */ }
  // "Ignore terrain" override: the path is priced by distance.
  const terrain = getOverride(t)?.terrain;
  const costs = (t.object ?? t).measureMovementPath(steps).waypoints.map(w => (terrain ? w.distance ?? w.cost : w.cost));
  return { steps, costs, blockedAt };
}

function redraw() {
  if (!session || !canvas?.ready) return;
  if (!gfx || gfx.destroyed) { gfx = new PIXI.Graphics(); gfx.name = "flight-plan-planner"; (canvas.interface ?? canvas.stage).addChild(gfx); }
  if (!labels || labels.destroyed) { labels = new PIXI.Container(); (canvas.interface ?? canvas.stage).addChild(labels); }
  gfx.clear(); labels.removeChildren().forEach(c => c.destroy());
  const t = session.tokenDoc;
  const size = canvas.grid.size;
  const center = w => ({ x: w.x + ((w.width ?? t.width) * size) / 2, y: w.y + ((w.height ?? t.height) * size) / 2 });
  const all = session.legs.flatMap(l => l.waypoints);
  const remaining = remainingFor(t, actionsOf(all));
  const style = new PIXI.TextStyle({ fontSize: Math.max(14, size / 4), fill: 0xffffff, stroke: 0x000000, strokeThickness: 4, fontWeight: "bold" });

  session.preview = [];
  session.legs.forEach((leg, li) => {
    if (!leg.waypoints.length) { session.preview.push({ cost: 0, over: false, blocked: false }); return; }
    const start = legStart(t, session.legs, li);
    let m;
    try { m = measureLeg(t, start, leg.waypoints); } catch (err) { log().warn("planner: could not measure a leg", { message: err.message }); return; }
    // Only the first leg is priced against movement left this turn; later legs are shown at full length.
    const override = getOverride(t);
    const budget = li === 0 && !override?.allow && !override?.free ? remaining : Infinity;
    const reach = lastReachableIndex(m.costs, budget);
    const pts = m.steps.map(center);
    const width = li === session.current ? 4 : 3;
    for (let i = 1; i < pts.length; i++) {
      const over = i > reach;
      gfx.lineStyle({ width: width + 3, color: 0x000000, alpha: 0.45 });
      gfx.moveTo(pts[i - 1].x, pts[i - 1].y); gfx.lineTo(pts[i].x, pts[i].y);
      gfx.lineStyle({ width, color: over ? OVER : OK, alpha: li === session.current ? 1 : 0.6 });
      gfx.moveTo(pts[i - 1].x, pts[i - 1].y); gfx.lineTo(pts[i].x, pts[i].y);
    }
    // Labels at each clicked point: running cost of this leg.
    for (let i = 1; i < m.steps.length; i++) {
      const s = m.steps[i];
      const last = i === m.steps.length - 1;
      if (s.intermediate && !last) continue;
      const over = i > reach;
      gfx.beginFill(over ? OVER : OK, 1); gfx.drawCircle(pts[i].x, pts[i].y, 7); gfx.endFill();
      const txt = new PIXI.Text(`${Math.round(m.costs[i])} ft`, style);
      txt.anchor.set(0.5, 1.4); txt.position.set(pts[i].x, pts[i].y);
      labels.addChild(txt);
    }
    if (m.blockedAt !== null) {
      const b = pts.at(-1);
      const wallStyle = style.clone(); wallStyle.fill = OVER;
      const txt = new PIXI.Text("Wall", wallStyle);
      txt.anchor.set(0.5, -0.4); txt.position.set(b.x, b.y);
      labels.addChild(txt);
    }
    session.preview.push({ cost: m.costs.at(-1), over: li === 0 && reach < m.steps.length - 1, blocked: m.blockedAt !== null, remaining: li === 0 ? remaining : null });
  });
}

/** Redraw when the token or movement left changes. */
export function refreshPlanner() {
  if (session) redraw();
}

/** Cost of each saved leg, for the bar. */
export function legCosts(tokenDoc, legs) {
  return legs.map((leg, i) => {
    try { return Math.round(measureLeg(tokenDoc, legStart(tokenDoc, legs, i), leg.waypoints).costs.at(-1)); }
    catch { return null; }
  });
}
