/**
 * What the scene says about a creature for the goal tree (05b 18.1): a mount near or under it, a hazard it stands in,
 * ally conditions. summaryFor joins that with the actor's own data (goal-tree.mjs summarise).
 */
import { log } from "./diag.mjs";
import { activeCombat, tokenDistance } from "./tokens.mjs";
import { isHostile } from "./geometry.mjs";
import { accepts, mountOf, rideable } from "./mounts.mjs";
import { summarise } from "./goal-tree.mjs";

/** Conditions of allies the goal End a condition can ask about (05b 18.4). */
const ENDABLE = ["poisoned", "grappled", "unconscious", "incapacitated", "charmed"];

/**
 * Is a canvas point inside a template? Worked out from the template document (position, distance, direction, angle,
 * width), because a v14 placeable's own `shape` can be undefined (seen live 2026-12-02: testPoint threw) .
 * circle: radius `distance`; cone: `distance` long, `angle` wide round `direction`; ray: `distance` long, `width` wide;
 * rect: the box whose diagonal is `distance` long along `direction` (Foundry's rect template).
 * @param {{t: string, x: number, y: number, distance: number, direction?: number, angle?: number, width?: number}} tpl
 * @param {{x: number, y: number}} at
 * @param {number} px  pixels per distance unit (grid size / grid distance)
 */
export function templateHit(tpl, at, px) {
  const dx = at.x - tpl.x, dy = at.y - tpl.y;
  const reach = (tpl.distance ?? 0) * px;
  const dir = ((tpl.direction ?? 0) * Math.PI) / 180;
  const dist = Math.hypot(dx, dy);
  if (tpl.t === "circle") return dist <= reach + 1e-6;
  if (tpl.t === "cone") {
    if (dist > reach + 1e-6) return false;
    if (dist < 1e-6) return true;
    const half = (((tpl.angle ?? 53.13) / 2) * Math.PI) / 180;
    let diff = Math.atan2(dy, dx) - dir;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    return Math.abs(diff) <= half + 1e-6;
  }
  if (tpl.t === "ray") {
    const along = dx * Math.cos(dir) + dy * Math.sin(dir);
    const across = -dx * Math.sin(dir) + dy * Math.cos(dir);
    return along >= -1e-6 && along <= reach + 1e-6 && Math.abs(across) <= ((tpl.width ?? 5) * px) / 2 + 1e-6;
  }
  if (tpl.t === "rect") {
    const ex = reach * Math.cos(dir), ey = reach * Math.sin(dir);
    return dx >= Math.min(0, ex) - 1e-6 && dx <= Math.max(0, ex) + 1e-6 && dy >= Math.min(0, ey) - 1e-6 && dy <= Math.max(0, ey) + 1e-6;
  }
  return false;
}

/** Is the token's centre inside a template that hurts (its spell has a damage activity)? Guarded: a template that cannot be read says no. */
export function inHazard(tokenDoc) {
  try {
    const pos = tokenDoc._source; // the saved square: doc.x follows the animation
    const at = { x: pos.x + (tokenDoc.width * canvas.grid.size) / 2, y: pos.y + (tokenDoc.height * canvas.grid.size) / 2 };
    const px = canvas.grid.size / (canvas.grid.distance || 5);
    return Array.from(tokenDoc.parent?.templates ?? []).some(tpl => {
      if (!templateHit(tpl, at, px)) return false;
      // dnd5e ability-template.mjs:90-91: flags.dnd5e.item is the item's uuid; origin is the activity's.
      const uuid = tpl.flags?.dnd5e?.item;
      const item = uuid ? fromUuidSync(uuid) : null;
      return Array.from(item?.system?.activities ?? []).some(a => Array.from(a.damage?.parts ?? []).length);
    });
  } catch (err) {
    log().warn("goal-scene: could not read the templates", { message: err.message });
    return false;
  }
}

/** The goal-tree summary of a token (05b 18.0). */
export function summaryFor(tokenDoc) {
  const combat = activeCombat(tokenDoc.parent);
  const inCombat = new Set(Array.from(combat?.combatants ?? [], c => c.tokenId));
  const gm = !!game.user?.isGM;
  const allies = Array.from(tokenDoc.parent?.tokens ?? []).filter(t => t.id !== tokenDoc.id && t.actor && inCombat.has(t.id) && !isHostile(tokenDoc.disposition, t.disposition)
    && tokenDistance(tokenDoc, t) <= 120);
  const allyConditions = [...new Set(allies.flatMap(t => Array.from(t.actor.statuses ?? [], s => String(s).toLowerCase()).filter(s => ENDABLE.includes(s))))];
  let mount = { near: false, mounted: false };
  try { mount = { mounted: !!mountOf(tokenDoc), near: rideable(tokenDoc).some(m => gm || accepts(m, tokenDoc)) }; } catch (err) { log().warn("goal-scene: could not read mounts", { message: err.message }); }
  return summarise(tokenDoc.actor, { mount, hazard: inHazard(tokenDoc), allyConditions, objectNear: false });
}
