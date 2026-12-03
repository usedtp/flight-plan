/**
 * What the scene says about a creature for the goal tree (05b 18.1): a mount near or under it, a hazard it stands in,
 * ally conditions. summaryFor joins that with the actor's own data (goal-tree.mjs summarise).
 */
import { log } from "./diag.mjs";
import { MODULE_ID } from "./movement-log.mjs";
import { activeCombat, tokenDistance } from "./tokens.mjs";
import { isHostile } from "./geometry.mjs";
import { accepts, mountOf, rideable } from "./mounts.mjs";
import { summarise } from "./goal-tree.mjs";

/** Conditions of allies the goal End a condition can ask about (05b 18.4). */
const ENDABLE = ["poisoned", "grappled", "unconscious", "incapacitated", "charmed"];

/**
 * Is the token's centre inside an area that hurts (its spell has a damage activity)? A cast area in dnd5e 6.1.2 on v14
 * is a Region with flags.dnd5e.item (template-placement.mjs:132-177). Guarded: an area that cannot be read says no.
 */
export function inHazard(tokenDoc) {
  try {
    const pos = tokenDoc._source; // the saved square: doc.x follows the animation
    const size = canvas.grid.size;
    const at = { x: pos.x + (tokenDoc.width * size) / 2, y: pos.y + (tokenDoc.height * size) / 2, elevation: pos.elevation ?? 0 };
    return Array.from(tokenDoc.parent?.regions ?? []).some(region => {
      // flags.dnd5e.item is the item's uuid; activity and origin are other things (knowledge/dnd5e-api.md).
      const uuid = region.flags?.dnd5e?.item;
      if (!uuid || !region.polygonTree?.testPoint(at)) return false;
      const item = fromUuidSync(uuid);
      return Array.from(item?.system?.activities ?? []).some(a => Array.from(a.damage?.parts ?? []).length);
    });
  } catch (err) {
    log().warn("goal-scene: could not read the areas", { message: err.message });
    return false;
  }
}

/** The Allies step for spells where you choose who is affected: a house rule setting, off by default (05b 18.2). */
function choiceAllies() {
  try { return !!game.settings.get(MODULE_ID, "choiceAllies") && !!game.settings.get(MODULE_ID, "homebrew"); }
  catch { return false; /* not registered: off */ }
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
  const downAlly = allies.some(t => Number(t.actor.system?.attributes?.hp?.value) <= 0 && Number(t.actor.system?.attributes?.hp?.max) > 0);
  return summarise(tokenDoc.actor, { mount, hazard: inHazard(tokenDoc), allyConditions, objectNear: false, downAlly, choiceAllies: choiceAllies() });
}
