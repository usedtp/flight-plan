/*
 * Spell areas on the map (B97, 05c section 19). dnd5e draws a cast area as a Region everyone sees and never removes it.
 * Flight Plan removes it when the spell ends and, in combat, shows the time left in its name.
 *   dnd5e.createMeasuredTemplate  runs only in the casting browser: it notes the spell's duration on the Region data
 *   createRegion                  runs everywhere: the active GM turns that note into the area's count
 *   combatTurnChange              the active GM removes areas that are over and counts the others down
 *   deleteActiveEffect            the active GM removes the areas of a Concentration that ended
 * A Region without flight-plan flags is never touched.
 */
import { log } from "./diag.mjs";
import { acting } from "./copy.mjs";
import { areaDue, areaEnd, areaLabel, areaRoundsLeft } from "./game-clock.mjs";
import { MODULE_ID } from "./movement-log.mjs";

const writes = () => game.users.activeGM === game.user;
const flagsOf = region => region.flags?.[MODULE_ID];
const scenes = () => Array.from(game.scenes ?? []);

/** Casting browser, before the Regions exist. Returns nothing, so the cast is never cancelled. */
export function stampCast(activity, regionData) {
  const cast = {
    itemUuid: activity.item.uuid, actorUuid: activity.actor.uuid,
    units: activity.duration?.units, value: activity.duration?.value, concentration: !!activity.duration?.concentration
  };
  for (const data of regionData) data.flags = { ...data.flags, [MODULE_ID]: { ...data.flags?.[MODULE_ID], cast } };
}

/** The started combat the caster is in, and their combatant: the casting token first, else the actor on that scene. */
function casterIn(region, actorUuid) {
  const origin = region.flags?.dnd5e?.origin;
  const combats = [game.combat, ...Array.from(game.combats ?? [])].filter(c => c?.started);
  for (const combat of combats) {
    const list = Array.from(combat.combatants);
    const combatant = list.find(c => c.token && c.token.uuid === origin)
      ?? list.find(c => c.actor?.uuid === actorUuid && c.token?.parent?.id === region.parent?.id);
    if (combatant) return { combat, combatant };
  }
  return null;
}

const nameFor = (area, round) => `${area.baseName}: ${area.end.at === "turnEnd" ? "ends this turn" : areaLabel(areaRoundsLeft(area.end, round))}`;

/** Active GM: store what ends this area, and name it with the time left. Out of combat there is no count. */
export async function onRegionCreated(region) {
  const cast = flagsOf(region)?.cast;
  if (!cast || !writes()) return;
  const { itemUuid, actorUuid, concentration, units, value } = cast;
  const found = casterIn(region, actorUuid);
  const area = { itemUuid, actorUuid, concentration, baseName: region.name, end: null };
  if (found) {
    Object.assign(area, { combatId: found.combat.id, combatantId: found.combatant.id });
    area.end = areaEnd({ units, value, round: found.combat.round, combatantId: found.combatant.id });
  }
  const change = { [`flags.${MODULE_ID}.area`]: area };
  if (area.end) change.name = nameFor(area, found.combat.round);
  await region.update(change);
}

/** Active GM: a new turn removes the areas that are over and counts the others down. */
export async function onTurnChange(combat, prior, current) {
  if (!writes()) return;
  // A renumbered turn is not a new turn.
  if (prior && current && prior.round === current.round && prior.combatantId === current.combatantId) return;
  const order = Array.from(combat.turns, c => c.id);
  for (const scene of scenes()) {
    for (const region of Array.from(scene.regions)) {
      const area = flagsOf(region)?.area;
      if (!area?.end || area.combatId !== combat.id) continue;
      // One area that cannot be changed must not keep the others.
      try {
        if (areaDue(area.end, current, order)) await region.delete();
        else if (region.name !== nameFor(area, current.round)) await region.update({ name: nameFor(area, current.round) });
      } catch (err) {
        log().warn("areas: could not update an area", { message: err.message, region: region.id });
      }
    }
  }
}

/** The ids of the Regions that end with this Concentration effect: same spell, same caster. */
export function concentrationAreas(regions, effect) {
  const itemUuid = effect.flags?.dnd5e?.item?.uuid;
  if (!effect.statuses?.has("concentrating") || effect.parent?.documentName !== "Actor" || !itemUuid) return [];
  return Array.from(regions).filter(r => {
    const area = flagsOf(r)?.area;
    return area?.itemUuid === itemUuid && area.actorUuid === effect.parent.uuid;
  }).map(r => r.id);
}

/** Active GM: every way of ending Concentration deletes its effect (05c 19.4). */
export async function onEffectDeleted(effect) {
  if (!writes()) return;
  for (const scene of scenes()) {
    const ids = concentrationAreas(scene.regions, effect);
    if (ids.length) await scene.deleteEmbeddedDocuments("Region", ids);
  }
}

// Writes: only the acting copy (copy.mjs).
const guarded = (name, fn) => Hooks.on(name, (...args) => { if (acting()) log().guard(name, () => fn(...args)); });

/** main.mjs and the dry run setup both call this, so a dry run tests the branch's own area code. */
export function registerAreaHooks(hook = guarded) {
  hook("dnd5e.createMeasuredTemplate", stampCast);
  hook("createRegion", onRegionCreated);
  hook("combatTurnChange", onTurnChange);
  hook("deleteActiveEffect", onEffectDeleted);
}
