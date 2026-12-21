/** Who the bar is about, which menus are open, and the redraw scheduler. The draw itself is handed in by panel.mjs. */
import { MODULE_ID } from "./movement-log.mjs";
import { activeCombat, inCombat, isTurnOf, ledger, speeds, tokenSpeed, usedThisTurn } from "./tokens.mjs";
import { companionInfo } from "./companion-core.mjs";
import { MOVE_ACTIONS } from "./planner.mjs";
import { allMessages, waitingByToken } from "./approval.mjs";
import { controlOf, mountOf } from "./mounts.mjs";

export const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

export function enabled() {
  try { return game.settings.get(MODULE_ID, "enabled"); } catch { return false; }
}

/** "Walk 10 / Fly 30": what is left for each Speed the creature has. */
export function speedsLeft(t) {
  const l = ledger(t);
  const used = usedThisTurn(t);
  const own = Object.keys(MOVE_ACTIONS).filter(a => !["crawl", "jump"].includes(a) && (a === "walk" || Number(speeds(t.actor)[a]) > 0));
  if (own.length < 2) return "";
  return own.map(a => `${MOVE_ACTIONS[a]} ${l.ended ? 0 : Math.max(0, tokenSpeed(t, [a]) + l.bonus - l.extra - used)}`).join(" / ");
}

/** A rider the user switched to, so the bar stays on it instead of its controlled mount. */
let showRider = null;

/** pickCreature sets it. */
export function setShowRider(id) { showRider = id; }

/** Which token the bar is about: on a rider's turn, its controlled mount. */
export function subject() {
  const t = chosen();
  const mount = t ? mountOf(t) : null;
  return mount && showRider !== t.id && controlOf(mount) === "controlled" && mount.isOwner && isTurnOf(mount) ? mount : t;
}

function chosen() {
  if (!canvas?.scene || !activeCombat()) return null;
  if (game.user.isGM) {
    // The selected combatant token, else whoever's turn it is.
    const sel = canvas.tokens?.controlled?.map(o => o.document).find(t => inCombat(t));
    if (sel) return sel;
    const c = activeCombat();
    return c.combatant?.token && c.combatant.token.parent?.id === canvas.scene.id ? c.combatant.token : null;
  }
  const owned = canvas.scene.tokens.filter(t => t.isOwner && inCombat(t));
  const controlled = owned.find(t => t.object?.controlled);
  // The character before the companion that shares its turn.
  return controlled ?? owned.find(t => isTurnOf(t) && !companionInfo(t)) ?? owned.find(t => isTurnOf(t)) ?? owned[0] ?? null;
}

/** Open menus stay open across redraws (17b.4). */
export const menus = { fix: false, more: false };

export const TOGGLES = {
  fix: ["fa-solid fa-screwdriver-wrench", "Fix", "Speed, position and setup fixes."],
  more: ["fa-solid fa-ellipsis", "More", "Every other button: plan a path, Dash, Disengage, Hide and more."]
};

/** The combat's creatures on this scene, in initiative order, for the picker (17h). */
export function pickerEntries() {
  const combat = activeCombat();
  if (!combat || !canvas?.scene) return [];
  const seen = new Set();
  const out = [];
  const waiting = game.user.isGM ? waitingByToken(allMessages()) : null;
  for (const c of Array.from(combat.turns ?? [])) {
    const tok = c.token;
    if (!tok || tok.parent?.id !== canvas.scene.id || seen.has(tok.id)) continue;
    seen.add(tok.id);
    out.push({ id: tok.id, name: tok.name, pc: !!tok.actor?.hasPlayerOwner, owned: !!tok.isOwner, defeated: !!c.isDefeated, turn: c.id === combat.combatant?.id,
      pending: waiting?.get(tok.uuid) ?? 0 });
  }
  return out;
}

/**
 * Redraw the bar. Calls in one burst (a long rest, a multi-target spell, a turn change writing many flags) share
 * one draw a frame later (FP-2). Resolves after that draw, so `await renderPanel()` still sees the new bar.
 */
let pendingDraw = null;

let drawer = () => {};

/** panel.mjs hands in its draw function when it loads. */
export function setDrawer(fn) { drawer = fn; }

/** What runs after each draw (0.73.0: the combat tracker's bar button). Each must catch its own errors. */
const drawn = [];
export function afterDraw(fn) { drawn.push(fn); }

export const renderPanel = () => (pendingDraw ??= new Promise(resolve => setTimeout(() => {
  pendingDraw = null;
  const out = drawer();
  for (const fn of drawn) fn();
  resolve(out);
}, DRAW_DELAY_MS)));

const DRAW_DELAY_MS = 16;
