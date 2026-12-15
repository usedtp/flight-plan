/**
 * B43 release 2 (05e 28.2): who is offered what and when. No Foundry globals, so it can be tested in Node.
 */
import { baseName } from "./teleport-core.mjs";

const has = (list, ...names) => names.some(n => (list ?? []).some(x => baseName(x) === baseName(n)));
const SIZES = ["tiny", "sm", "med", "lg", "huge", "grg"];
const rank = s => { const i = SIZES.indexOf(s); return i < 0 ? 2 : i; };

/** Bloodthirst: an enemy within 30 ft that it sees takes damage and is Bloodied after it, not killed. */
export const bloodthirstOffer = ({ before, after, max, feet, sees, hostile, reactionUsed, uses }) =>
  !!(hostile && sees && !reactionUsed && uses > 0 && feet <= 30 && after < before && after > 0 && after <= max / 2);

/**
 * Is a creature that is gone due back? until.at: "turnEnd" (built, the default), "turnStart", "effectEnds".
 * @param {{prior?: object, current?: object, effect?: string}} now  a turn change, or an effect that ended
 */
export function goneDue(gone, { prior = null, current = null, effect = null }) {
  const u = gone?.until;
  if (!u) return false;
  if (u.at === "effectEnds") return !!effect && u.effect === effect;
  const c = u.at === "turnStart" ? current : prior;
  return !!c && c.combatantId === u.combatantId && c.round >= u.round;
}

export const blinkGoes = d6 => d6 >= 4;

export const dashRefusal = effectNames => has(effectNames, "Hampered") ? "Uncertain Footing: can't take the Dash action" : null;
export const disengageRefusal = effectNames => has(effectNames, "Rimed Hunter's Mark") ? "Hunter's Rime: can't Disengage" : null;

/** Standing up costs 5 ft (Athlete, Order's Resilience: Resurge). */
export const quickStand = items => has(items, "Athlete", "Order's Resilience");

/** Hustle: through the space of a larger creature. */
export const hustlePasses = (items, moverSize, otherSize) => has(items, "Hustle") && rank(otherSize) > rank(moverSize);

/** Faerie Trod Trotter: after Disengage, Difficult Terrain costs no extra that turn. */
export const easyGround = items => has(items, "Faerie Trod Trotter", "Fairy Trickster");

/** Passes through creatures' spaces as Difficult Terrain: Cloak of Shadows, Phase Walk, Frozen Haunt. */
export const passesAll = ({ effects, items }) => has(effects, "Cloak of Shadows", "Otherworldly Familiar", "Frozen Haunt") || has(items, "Phase Walk");

export const safeHavenFits = ({ hp, holds, cartographer }) => hp <= 0 && !!holds && !!cartographer;

export const warCasterFits = items => has(items, "War Caster");

/** Vigilant Guardian (Mark of Sentinel): an ally within 5 ft is hit; swap places and take the hit. */
export const guardianFits = ({ items, reactionUsed, feet, friendly, self, attacker }) =>
  !!(has(items, "Mark of Sentinel", "Greater Mark of Sentinel", "Vigilant Guardian") && !reactionUsed && feet <= 5 && friendly && !self && !attacker);
