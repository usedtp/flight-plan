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

/** Is the token's centre inside a template that hurts (its spell has a damage activity)? Guarded: a template that cannot be read says no. */
export function inHazard(tokenDoc) {
  try {
    const pos = tokenDoc._source; // the saved square: doc.x follows the animation
    const at = { x: pos.x + (tokenDoc.width * canvas.grid.size) / 2, y: pos.y + (tokenDoc.height * canvas.grid.size) / 2 };
    return Array.from(tokenDoc.parent?.templates ?? []).some(tpl => {
      // The placeable tests a canvas point (foundry-types 14.370 template.d.mts:194); its shape is relative to the template.
      const obj = tpl.object;
      const hit = typeof obj?.testPoint === "function" ? obj.testPoint(at) : obj?.shape?.contains?.(at.x - tpl.x, at.y - tpl.y);
      if (!hit) return false;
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
