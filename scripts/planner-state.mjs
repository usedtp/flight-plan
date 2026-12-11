/** The planner's session and the leg helpers every planner part shares. Imports nothing, so any part may import it. */

/** The planning session, or null. */
export let session = null;

/** Start (an object) or end (null) the session. Only planner.mjs calls it. */
export function setSession(s) { session = s; }

export const OK = 0x3fbf5f;     // within movement left
export const OVER = 0xd9534f;   // beyond movement left, or blocked
export const AMBER = 0xf0ad4e;  // allowed, but against a suggestion or using too little
export const LIT = 0x5bc0de;    // a square that serves the goal (17i), no colour rule

export const MOVE_ACTIONS = { walk: "Walk", fly: "Fly", climb: "Climb", swim: "Swim", burrow: "Burrow", crawl: "Crawl", jump: "Jump" };
export const JUMPS = { long: "Long Jump", high: "High Jump" };

export function isPlanning(tokenDoc) {
  return !!session && (!tokenDoc || session.tokenDoc.id === tokenDoc.id);
}

/* ---- The end square (05b 18.10): the leg's last point while it is open. ---- */

/** The end square of the current leg, or null. */
export function endSquare() {
  const last = session?.legs[session.current].waypoints.at(-1);
  return last?.open ? last : null;
}

/** The leg's points without the end square and the corner that goes with it: the last of these is locked. */
export function lockedPoints(leg) {
  const w = leg.waypoints;
  if (!w.at(-1)?.open) return w;
  let end = w.length - 1;
  while (end > 0 && w[end - 1].corner) end--;
  return w.slice(0, end);
}

/** Lock a leg's end square, with its corner. */
export function lock(leg) {
  const end = leg.waypoints.at(-1);
  if (!end?.open) return;
  delete end.open;
  for (let i = leg.waypoints.length - 2; i >= 0 && leg.waypoints[i].corner; i--) delete leg.waypoints[i].corner;
}

/** The point being planned last, or null. */
export const lastPoint = () => session?.legs[session.current].waypoints.at(-1) ?? null;
