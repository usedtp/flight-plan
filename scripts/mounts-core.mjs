/**
 * Mounted combat rules (2024 PHB and DMG). No Foundry globals, so they can be tested in Node.
 */

const SIZES = ["tiny", "sm", "med", "lg", "huge", "grg"];
const sizeRank = size => { const i = SIZES.indexOf(size); return i < 0 ? 2 : i; };

/** Objects that accept riders: no size rule (DMG). */
export const RIDDEN_OBJECTS = /^(broom|carpet) of flying/i;
export const isCarpet = name => /^carpet of flying/i.test(String(name ?? ""));
export const isBroom = name => /^broom of flying/i.test(String(name ?? ""));

export const SADDLE_NAME = "Saddle of the Cavalier";
export const ZEPHYR_NAME = "Horseshoes of a Zephyr";

/** A mount must be at least one size larger than its rider. */
export const bigEnough = (riderSize, mountSize, object = false) => object || sizeRank(mountSize) > sizeRank(riderSize);

/** Mounting and dismounting cost half the rider's Speed, rounded down. */
export const mountCost = speed => Math.floor((Number(speed) || 0) / 2);

/** Why the rider can't mount or dismount now, or null. */
export function costBlock({ speed, left, prone = false, proneMount = "standFirst", dismount = false }) {
  if (!(speed > 0)) return "Speed 0";
  if (!dismount && prone && proneMount !== "allowed") return "Prone: stand up first";
  const cost = mountCost(speed);
  if (left < cost) return `Needs ${cost} ft, ${Math.max(0, left)} ft left`;
  return null;
}

/** Why a creature can't take one more rider, or null. */
export function seatBlock({ riders = [], multiRider = false, carpet = false }) {
  return riders.length && !multiRider && !carpet ? "Already has a rider" : null;
}

/** Influence (2024 PHB): the check the GM is offered first, by the creature's type. */
export const influenceSkill = creatureType => (["beast", "monstrosity"].includes(creatureType) ? "ani" : "per");
export const INFLUENCE_SKILLS = { ani: "Animal Handling", dec: "Deception", itm: "Intimidation", prf: "Performance", per: "Persuasion" };
/** DC 15 or the creature's Intelligence score, whichever is higher. */
export const influenceDc = int => Math.max(15, Number(int) || 0);
export const attitudeMode = attitude => (attitude === "friendly" ? "advantage" : attitude === "hostile" ? "disadvantage" : null);
/** A failed urging can't be repeated for 24 hours. */
export const INFLUENCE_WAIT = 86400;
export const waitLeft = (until, now) => Math.max(0, (Number(until) || 0) - now);
export const waitText = seconds => (seconds >= 3600 ? `${Math.ceil(seconds / 3600)} hours` : `${Math.ceil(seconds / 60)} minutes`);

/** A saddle is needed to ride a mount through the air or water. */
export const needsSaddle = (speeds, itemNames, object = false) =>
  !object && (Number(speeds?.fly) > 0 || Number(speeds?.swim) > 0) && !itemNames.some(n => /saddle/i.test(n));
