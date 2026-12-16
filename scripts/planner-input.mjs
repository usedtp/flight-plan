/** Clicks on the board while planning: set, move or lock points, place passengers, open the reach menu. */
import { legStart } from "./plan.mjs";
import { openWallWindow } from "./walls.mjs";
import { landingOk } from "./teleport.mjs";
import { enemyAt } from "./reach.mjs";
import { endSquare, lockedPoints, session } from "./planner-state.mjs";
import { redraw } from "./planner-draw.mjs";
import { actionFor, moveTeleport, nextElevation, setPoint, undoPoint } from "./planner-edit.mjs";
import { openReachMenu, reachMenuClick } from "./planner-reach.mjs";
import { pickCell } from "./unseen.mjs";

let downAt = null;

/** A click that places a passenger. */
function placePassenger(snapped) {
  const { point, trait, queue } = session.picking;
  const t = session.tokenDoc;
  const passenger = Array.from(t.parent.tokens).find(x => x.id === queue[0]);
  const spot = { x: Math.round(snapped.x), y: Math.round(snapped.y), elevation: point.elevation };
  if (passenger && !landingOk(t, passenger, spot, point, trait.passengers.land)) {
    return ui.notifications.warn(`Flight Plan: pick a free space within ${trait.passengers.land} ft of your destination.`);
  }
  const entry = point.fpTeleport.passengers.find(p => p.id === queue[0]);
  if (entry) Object.assign(entry, spot);
  queue.shift();
  if (!queue.length) session.picking = null;
  redraw(); session.onChange?.();
}

function isMac() {
  return /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
}

/** A press on the board: where it was, and which button. A left click or tap is ours before Foundry sees it. */
export function onPointerDown(ev) {
  // Mac: Ctrl+click is a right-click. Trackpad two-finger tap arrives as button 2.
  const remove = ev.button === 2 || (ev.button === 0 && ev.ctrlKey && isMac());
  downAt = { x: ev.clientX, y: ev.clientY, button: remove ? 2 : ev.button, pointerType: ev.pointerType };
  if (ev.button === 0) { ev.stopPropagation(); ev.preventDefault(); } // left click or tap: ours. Right drag still pans.
}

export function onPointerUp(ev) {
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
  if (session.picking) {
    const passenger = Array.from(t.parent.tokens).find(x => x.id === session.picking.queue[0]) ?? t;
    const corner = { x: p.x - (passenger.width * size) / 2, y: p.y - (passenger.height * size) / 2 };
    return placePassenger(passenger.object?.getSnappedPosition?.(corner) ?? corner);
  }
  // 05a 17j: the menu is open (a button picks, anywhere else closes it), or a player clicked a seen enemy (opens it).
  if (session.reachMenu) return reachMenuClick(p);
  // 05f 30.12: a lit square (or an area centre) for a creature you can't see; a click elsewhere plans movement.
  if (session.unseen && pickCell(session, p)) { redraw(); return session.onChange?.(); }
  const seen = enemyAt(t, p);
  if (seen) return openReachMenu(seen);
  const topLeft = { x: p.x - (t.width * size) / 2, y: p.y - (t.height * size) / 2 };
  const snapped = t.object?.getSnappedPosition?.(topLeft) ?? topLeft;
  const leg = session.legs[session.current];
  const open = endSquare();
  const at = w => Math.round(w.x) === Math.round(snapped.x) && Math.round(w.y) === Math.round(snapped.y);
  // The end square again, at the same height: Set waypoint.
  if (open && at(open) && (session.elevation === null || session.elevation === open.elevation)) return setPoint();
  const placed = lockedPoints(leg);
  const prev = placed.at(-1) ?? legStart(t, session.legs, session.current);
  const elevation = nextElevation();
  const before = prev.elevation ?? t._source?.elevation ?? t.elevation;
  // The same square is a point only when it goes up or down.
  if (at(prev) && elevation === before) return;
  const point = { x: Math.round(snapped.x), y: Math.round(snapped.y), elevation, explicit: true, open: true };
  point.action = actionFor(t, point);
  if (point.action === "jump" && session.jump) point.fpJump = session.jump;
  if (session.teleport) {
    point.fpTeleport = { ...session.teleport };
    // The next point is ordinary movement again.
    session.teleport = null;
    session.action = null;
  } else if (open?.fpTeleport && !session.action) moveTeleport(open, point);
  // What was set on the old end square goes with it.
  for (const k of ["fpBefore", "fpAfter", "fpMount", "fpDismount"]) if (open?.[k]) point[k] = open[k];
  if (!placed.length && session.pending) { point.fpBefore = session.pending; session.pending = null; }
  // 17i: a lit square reached round a creature: its corner point goes in first, so the path drawn is the one priced.
  // A drag or push spot has a whole route (05b 18.3): its turns go in the same way, from the token's own square.
  const here = !point.fpTeleport && session.lit?.find(sq => (sq.via || sq.route) && sq.x === point.x && sq.y === point.y);
  const corners = here?.via ? [here.via] : here?.route && !placed.length && session.current === 0 ? here.route : [];
  leg.waypoints.length = placed.length; // the old end square and its corners go
  for (const c of corners) leg.waypoints.push({ x: c.x, y: c.y, elevation: point.elevation, explicit: true, action: point.action, corner: true });
  leg.waypoints.push(point);
  session.elevation = null;
  redraw(); session.onChange?.();
  // The GM is asked at once what is beyond an unanswered wall.
  const ask = session.preview?.[session.current]?.wallAsk;
  if (ask && game.user.isGM) openWallWindow(t, ask.wallId, ask.side);
}
