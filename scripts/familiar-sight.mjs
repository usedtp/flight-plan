/**
 * See through a familiar's eyes (house rule, 05d section 20, B72): the canvas reads. The decision itself is the pure
 * sightVerdict in familiar-sight-core.mjs.
 */
import { log } from "./diag.mjs";
import { canSee } from "./sight.mjs";
import { activeCombat, isTurnOf, origin, tokenDistance } from "./tokens.mjs";
import { sideFilter } from "./goal-core.mjs";
import { companionInfo, incapacitated } from "./companion-core.mjs";
import { MODULE_ID } from "./movement-log.mjs";
import { cleanMode, FAMILIAR_LINE_BONUS, isBonusSpell, needsSightFor, sightVerdict } from "./familiar-sight-core.mjs";

/** The house rule: its choice while "Allow house rules" is on, else "off" (pattern of flankingOn). */
export function familiarSightMode() {
  try {
    if (!game.settings.get(MODULE_ID, "homebrew")) return "off";
    return cleanMode(game.settings.get(MODULE_ID, "familiarSight"));
  } catch { return "off"; /* not registered: off */ }
}

/** The token marked familiar whose owner is this caster, on the caster's scene; or null. */
export function familiarOf(caster) {
  const uuid = caster?.actor?.uuid;
  if (!uuid) return null;
  return Array.from(caster.parent?.tokens ?? []).find(t => t.id !== caster.id && t.actor && companionInfo(t)?.type === "familiar" && companionInfo(t).owner === uuid) ?? null;
}

const warned = new Set();
/** canSee answers null when the scene is not on the canvas: that counts as not seen, logged once. */
const sees = (a, b, o) => {
  const r = canSee(a, b, o);
  if (r === null && !warned.has(`${a?.id}:${b?.id}`)) {
    warned.add(`${a?.id}:${b?.id}`);
    log().warn("familiar sight: the scene is not on the canvas, counted as not seen", { observer: a?.id, target: b?.id });
  }
  return r === true;
};

const shape = t => ({ width: t.width, height: t.height, shape: t.shape });

/** Is there a clear path from the caster to the target: not behind Total Cover (a wall that blocks sight)? */
export function clearPath(caster, target, { from = null, to = null } = {}) {
  try {
    if (!globalThis.canvas?.ready || caster.parent?.id !== canvas.scene?.id) return true;
    const eye = caster.getVisionOrigin({ ...(from ?? origin(caster)), ...shape(caster) });
    const place = to ?? origin(target);
    const points = target.getVisibilityTestPoints({ x: place.x, y: place.y, elevation: place.elevation, ...shape(target) });
    const backend = CONFIG.Canvas.polygonBackends.sight; // PointSourcePolygon.testCollision, refs source-polygon.d.mts:165
    const start = { x: eye.x, y: eye.y, elevation: eye.elevation };
    return points.some(p => !backend.testCollision(start, { x: p.x, y: p.y, elevation: p.elevation ?? eye.elevation }, { type: "sight", mode: "any" }));
  } catch (err) {
    log().error("familiar sight: clear path failed", err, { caster: caster?.uuid });
    return true;
  }
}

/** The look flag on the caster's actor: { familiar, combat, round, turn } or null. */
export const lookOf = caster => caster?.actor?.getFlag?.(MODULE_ID, "seeingThrough") ?? null;

/** The look is from the caster's last turn: same combat, and it was not cleared at a turn start. */
export const fresh = (caster, look) => !!look && look.combat === (activeCombat(caster.parent)?.id ?? null);

const awake = fam => !incapacitated(fam.actor) && !fam.actor.statuses?.has("unconscious");

/**
 * "A creature you can see" for a spell, with the reason when not.
 * @param {object} [o]
 * @param {object} [o.from]      the caster's square (default: where it is)
 * @param {string} [o.spell]
 * @param {string} [o.spellAction]
 * @param {number} [o.range]     spell range in feet from the caster; 0 or missing: unlimited
 * @param {boolean} [o.looking]  the plan looks through the familiar this turn
 */
export function seesFor(caster, target, { from = null, spell = "", spellAction = "", range = 0, looking = false } = {}) {
  const mode = familiarSightMode();
  const look = lookOf(caster);
  const fam = mode === "off" ? null : familiarOf(caster);
  const feet = tokenDistance(caster, target, from ? { posA: from } : {});
  const needsSight = needsSightFor(spell);
  const youSee = needsSight ? sees(caster, target, from ? { from } : {}) : false;
  const onTurn = isTurnOf(caster);
  return sightVerdict({
    clear: clearPath(caster, target, { from }), inRange: !range || feet <= range, needsSight, spell, spellAction, youSee, mode,
    looking: looking || (mode === "itsEyes" && fresh(caster, look) && !onTurn),
    familiar: fam ? { feet: tokenDistance(caster, fam), awake: awake(fam) } : null,
    familiarSees: !!fam && needsSight && !youSee ? sees(fam, target) : false,
    onTurn, bonusFree: true, flagFresh: fresh(caster, look)
  });
}

/**
 * A space the caster must "see" (Summon spots, Misty Step): the same verdict, for a square instead of a creature.
 * `space` is a position {x, y, elevation}; the caster's own body stands in for the test.
 */
export function spaceVerdict(caster, space, { from = null, spell = "", spellAction = "" } = {}) {
  const mode = familiarSightMode();
  const fam = mode === "off" ? null : familiarOf(caster);
  const onTurn = isTurnOf(caster);
  return sightVerdict({
    clear: true, inRange: true, needsSight: true, spell, spellAction, youSee: canSee(caster, caster, { from, to: space, unhidden: true }) !== false, mode,
    looking: false, familiar: fam ? { feet: tokenDistance(caster, fam), awake: awake(fam) } : null,
    familiarSees: !!fam && sees(fam, caster, { to: space, unhidden: true }), onTurn, bonusFree: true, flagFresh: fresh(caster, lookOf(caster))
  });
}

/**
 * What a player may be shown (05d 21.2). Foundry shows a player only the selected token's vision, never the familiar's
 * (token.mjs:985-1003), so the screen cannot decide a familiar's rows: those need the familiar's vision switched on.
 * Every other row needs the creature on the player's screen now, as the other Flight Plan lists do.
 */
const onPlayerScreen = (caster, target, via) => (via === "familiar" ? familiarOf(caster)?.sight?.enabled === true : target.object?.isVisible !== false);

/**
 * The Targets card rows: creatures in the combat that pass the verdict, nearest first.
 * @returns {{id: string, name: string, via: string|null, line2: string}[]}
 */
export function sightTargets(caster, spell, { goal = null, from = null, gm = !!game.user?.isGM } = {}) {
  const ids = new Set(Array.from(activeCombat(caster.parent)?.combatants ?? [], c => c.tokenId));
  const rows = [];
  for (const t of caster.parent?.tokens ?? []) {
    if (t.id === caster.id || !t.actor || t.hidden || !ids.has(t.id)) continue;
    const v = seesFor(caster, t, { from, spell: spell.name, spellAction: spell.action, range: spell.touch ? 5 : spell.range });
    if (v.ok && (gm || onPlayerScreen(caster, t, v.via))) rows.push({ id: t.id, name: t.name, via: v.via, feet: tokenDistance(caster, t, from ? { posA: from } : {}) });
  }
  rows.sort((a, b) => a.feet - b.feet || a.name.localeCompare(b.name));
  const dispositionOf = id => caster.parent.tokens.get?.(id)?.disposition ?? Array.from(caster.parent.tokens).find(t => t.id === id)?.disposition;
  const out = rows.map(r => ({ id: r.id, name: r.name, via: r.via, line2: [`${r.feet} ft`, r.via === "familiar" && !isBonusSpell(spell.name, spell.action) ? FAMILIAR_LINE_BONUS : r.via === "familiar" ? "Through your familiar's eyes (house rule)" : ""].filter(Boolean).join(" · "), disposition: dispositionOf(r.id) }));
  return sideRows(goal, caster, out, spell).map(({ disposition, ...r }) => r);
}

/** Which side a spell goal lists (05 22.2): Healing and Buff allies, Spell damage, Debuff and Control enemies. */
export const sideOf = goal => (goal === "healing" || goal === "buff" ? "ally" : ["spellDamage", "debuff", "control"].includes(goal) ? "enemy" : null);
/** The rows on that side; for allies you come first, unless the spell is for another creature only. */
export function sideRows(goal, caster, rows, spell = {}) {
  const side = sideOf(goal);
  const kept = sideFilter(side, caster.disposition, rows);
  if (side !== "ally" || spell.otherOnly) return kept;
  return [{ id: caster.id, name: "You", via: null, line2: "you", disposition: caster.disposition }, ...kept];
}

/** Apply: the plan looked through the familiar. Replaces the flag (unsetFlag first: setFlag merges). */
export async function writeLook(caster) {
  const fam = familiarOf(caster);
  const combat = activeCombat(caster.parent);
  if (!fam || !caster.actor) return;
  await caster.actor.unsetFlag(MODULE_ID, "seeingThrough");
  await caster.actor.setFlag(MODULE_ID, "seeingThrough", { familiar: fam.id, combat: combat?.id ?? null, round: combat?.round ?? 0, turn: combat?.turn ?? 0 });
}

/** The caster's next turn starts: the look ends. Active GM only. */
export async function clearLook(combatant) {
  const actor = combatant?.token?.actor ?? combatant?.actor;
  if (actor?.getFlag?.(MODULE_ID, "seeingThrough")) await actor.unsetFlag(MODULE_ID, "seeingThrough");
}
