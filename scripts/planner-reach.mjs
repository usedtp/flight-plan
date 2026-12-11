/** 05a 17j: reach you think. A click on a seen enemy opens a menu: 5, 10 or 15 ft. */
import { log } from "./diag.mjs";
import { record } from "./movement-log.mjs";
import { menuLayout, setReachPick, thoughtReach } from "./reach.mjs";
import { session } from "./planner-state.mjs";
import { redraw } from "./planner-draw.mjs";

/* ---- 05a 17j: reach you think. A click on a seen enemy opens a menu: 5, 10 or 15 ft. ---- */

/** The open menu for the bar and the tests: who, the reach now thought, the three buttons; or null. */
export function reachMenu() {
  const m = session?.reachMenu;
  if (!m) return null;
  return { id: m.hostile.id, name: m.hostile.name, now: thoughtReach(session.tokenDoc, m.hostile, { gm: false }), items: menuLayout(m.hostile, canvas.grid.size).items };
}

export function openReachMenu(hostile) {
  session.reachMenu = { hostile };
  record("planner.reachMenu", { token: session.tokenDoc.uuid, enemy: hostile.uuid });
  redraw(); session.onChange?.();
}

export function closeReachMenu() {
  if (!session?.reachMenu) return;
  session.reachMenu = null;
  redraw(); session.onChange?.();
}

/** A click while the menu is open: a button picks that reach, anywhere else closes the menu and plans nothing. */
export function reachMenuClick(p) {
  const hit = reachMenu().items.find(i => p.x >= i.x && p.x <= i.x + i.w && p.y >= i.y && p.y <= i.y + i.h);
  return hit ? pickReach(hit.feet) : closeReachMenu();
}

/** Save the pick at once, then redraw the rings and the warning. */
export async function pickReach(feet) {
  const s = session;
  const m = s?.reachMenu;
  if (!m) return;
  s.reachMenu = null;
  try { await setReachPick(s.tokenDoc, m.hostile, feet); }
  catch (err) { log().warn("planner: could not save the reach pick", { message: err.message }); ui.notifications.warn("Flight Plan: could not save the reach you picked."); }
  record("planner.reach", { token: s.tokenDoc.uuid, enemy: m.hostile.uuid, feet });
  if (session !== s) return;
  redraw(); s.onChange?.();
}
