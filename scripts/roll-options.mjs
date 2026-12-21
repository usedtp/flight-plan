/**
 * Which roll options apply, and what they do to a total. No Foundry globals, so it can be tested in Node.
 * roller / holder: { items: [{name, uses: {max, value}, equippedOk}], effects: [names], flags: {}, inspiration }
 */
import { ROLL_TRAITS } from "./roll-traits.mjs";
import { baseName } from "./teleport-core.mjs";

const norm = s => baseName(s);
export const findItem = (who, names = [], { worn = false } = {}) =>
  who.items?.find(i => names.some(n => norm(n) === norm(i.name)) && (!worn || i.worn !== false)) ?? null;
const hasEffect = (who, names = []) => names.some(n => (who.effects ?? []).some(e => norm(e) === norm(n)));
const hasName = (list = [], names = []) => names.some(n => list.some(x => norm(x) === norm(n)));

/** The aura's range for a creature: a longer one from a class level (Holy Avenger: 30 ft for a level 17 Paladin). */
const auraRange = (aura, levels = {}) => (aura.longer && (Number(levels[aura.longer.cls]) || 0) >= aura.longer.level ? aura.longer.range : aura.range);

/**
 * Is there a friendly creature within the aura's range with its item or effect? The holder's own count too.
 * aura.worn: the item counts only equipped (and attuned when it needs it); near creatures list those in `worn`.
 */
function auraHeld(aura, holder) {
  if ((aura.items && findItem(holder, aura.items, { worn: aura.worn })) || (aura.effects && hasEffect(holder, aura.effects))) return true;
  return (holder.near ?? []).some(n => n.friendly && n.distance <= auraRange(aura, n.levels)
    && (hasName(aura.worn ? n.worn : n.items, aura.items) || hasName(n.effects, aura.effects)));
}

/** The item whose uses pay for this option, or null when there is no counter. */
export function poolItem(trait, holder) {
  const item = findItem(holder, trait.pool ?? []);
  return item?.uses?.max > 0 ? item : null;
}

/** Does this creature have the option at all (and something left to pay with)? */
export function holds(trait, holder) {
  if (trait.inspiration) return !!holder.inspiration;
  if (trait.notStatuses && trait.notStatuses.some(st => (holder.statuses ?? []).includes(st))) return false;
  if (trait.perDawn && (holder.dawnUsed ?? []).includes(trait.id)) return false;
  if (trait.needsChange && !(holder.changeKeys ?? []).includes(trait.needsChange)) return false;
  if (trait.flag && holder.flags?.[trait.flag]) return false;
  if (trait.oncePerRound && (holder.roundUsed ?? []).includes(trait.id)) return false;
  if (trait.needsEffects && !hasEffect(holder, trait.needsEffects)) return false;
  if (trait.familiarNear && !holder.familiarNear) return false;
  if (trait.aura) return auraHeld(trait.aura, holder);
  // The condition is on the card's source, not on the roller: fits() already checked it.
  if ((trait.casterItems || trait.casterEffects) && !trait.items && !trait.effects) return true;
  const starts = trait.effectStarts && (holder.effects ?? []).some(e => norm(e).startsWith(norm(trait.effectStarts)));
  const item = trait.items ? findItem(holder, trait.items, { worn: trait.worn }) : null;
  if (!item && !starts && !(trait.effects && hasEffect(holder, trait.effects))) return false;
  const pool = poolItem(trait, holder);
  if (trait.needsUses && !pool) return false;
  return !pool || pool.uses.value > 0;
}

function fits(trait, check) {
  if (!trait.types?.includes(check.roll.type)) return false;
  if (trait.keys && !trait.keys.includes(check.roll.key)) return false;
  if (trait.abilities && !trait.abilities.includes(check.ability ?? check.roll.key)) return false;
  if (trait.purposes && !trait.purposes.includes(check.purpose)) return false;
  if (trait.notPurposes && trait.notPurposes.includes(check.purpose)) return false;
  if (trait.proficient && !check.proficient) return false;
  // The creature the card is about (the caster, the hider): its type, items and effects.
  const source = check.source;
  if (trait.fromTypes && !trait.fromTypes.includes(source?.type)) return false;
  if (trait.casterItems && !hasName(source?.items, trait.casterItems)) return false;
  if (trait.casterEffects && !hasName(source?.effects, trait.casterEffects)) return false;
  if (trait.damageTypes && !(source?.damageTypes ?? []).some(d => trait.damageTypes.includes(d))) return false;
  return true;
}

const BEFORE = ["advantage", "disadvantage", "portent", "noMode", "preAdd", "preSubtract"];
const AUTOMATIC = ["floor", "penalty", "autoAdvantage", "autoDisadvantage", "totalFloor", "autoBonus"];

/**
 * Options one creature may use on a check card now.
 * @param {object} check   {roll, purpose, result, resolved, used: [ids], proficient}
 * @param {object} holder  the creature that would use it
 * @param {object} rel     {self: boolean, distance: feet, reactionFree: boolean}
 */
export function optionsFor(check, holder, rel, list = ROLL_TRAITS) {
  if (check.resolved) return [];
  const used = new Set(check.used ?? []);
  const result = check.result;
  return list.filter(t => {
    if (AUTOMATIC.includes(t.kind)) return false;
    if (BEFORE.includes(t.kind) ? !!result : result?.by === undefined || result.by === "gm") return false;
    if (used.has(t.group ?? t.id)) return false;
    if (rel.self ? (t.other && !t.self) : !t.other) return false;
    if (!rel.self && t.range && !(rel.distance <= t.range)) return false;
    if (t.reaction && !rel.reactionFree) return false;
    if (!fits(t, check)) return false;
    if (result) {
      if (t.on === "fail" && result.success) return false;
      if (t.on === "success" && !result.success) return false;
      if (t.d20 !== undefined && result.d20?.kept !== t.d20) return false;
    }
    return holds(t, holder);
  });
}

/** Minimum d20 face from floors the roller has. Returns {min, label} or null. */
export function floorFor(check, roller, list = ROLL_TRAITS) {
  let best = null;
  for (const t of list) {
    if (t.kind !== "floor" || !fits(t, check)) continue;
    if (holds(t, roller) && (!best || t.min > best.min)) best = { min: t.min, label: t.label };
  }
  return best;
}

/** Penalty dice on the roller. An effect that has its own changes is already applied by dnd5e. */
export function penaltiesFor(check, roller, list = ROLL_TRAITS) {
  return list.filter(t => t.kind === "penalty" && fits(t, check) && hasEffect(roller, t.effects)
    && !hasEffect({ effects: roller.numeric }, t.effects));
}

export const autoAdvantage = (check, roller, list = ROLL_TRAITS) =>
  list.some(t => t.kind === "autoAdvantage" && fits(t, check) && holds(t, roller));

/** Disadvantage that applies by itself. An effect already used up (holder.spent) no longer counts. */
export const autoDisadvantage = (check, roller, list = ROLL_TRAITS) =>
  list.some(t => t.kind === "autoDisadvantage" && fits(t, check) && holds(t, roller)
    && !(t.once && (roller.spent ?? []).some(e => t.effects.some(n => norm(n) === norm(e)))));

/** The flat amount an "add" or "subtract" option gives, or null when it is rolled or asked. */
export function addAmount(trait, owner) {
  if (trait.die === "intMod") return Math.max(1, Number(owner.intMod) || 0);
  return typeof trait.die === "number" ? trait.die : null;
}

/** Automatic flat bonuses on the roller, each with its label: [{label, value}] (Steel Bond: proficiency bonus; a penalty is negative). */
export const autoBonusesFor = (check, roller, list = ROLL_TRAITS) => list
  .filter(t => t.kind === "autoBonus" && fits(t, check) && holds(t, roller))
  .map(t => ({ label: t.label ?? "Proficiency bonus added", value: t.bonus === "prof" ? Number(roller.prof) || 0 : Number(t.bonus) || 0 }));

/** Automatic flat bonus on the roller, summed. */
export const autoBonusFor = (check, roller, list = ROLL_TRAITS) => autoBonusesFor(check, roller, list).reduce((sum, b) => sum + b.value, 0);

/** Indomitable Might: {total, line}; line is null when nothing changed. roller.str is the Strength score. */
export function raiseTotal(check, roller, total, list = ROLL_TRAITS) {
  const t = list.find(x => x.kind === "totalFloor" && fits(x, check) && holds(x, roller));
  if (!t || !(roller.str > total)) return { total, line: null };
  return { total: roller.str, line: `${t.label}: total raised to ${roller.str}` };
}

/**
 * The d20 that counts after one die is replaced. With Advantage or Disadvantage the lower die of the first roll
 * is the one replaced (PHB: reroll only one die).
 */
export function replacedKept(d20, fresh) {
  if (!d20.mode || d20.faces.length < 2) return fresh;
  const high = Math.max(...d20.faces);
  return d20.mode === "advantage" ? Math.max(high, fresh) : Math.min(high, fresh);
}

/**
 * The result after one option.
 * @param {object} result  {total, success, d20: {faces, kept, mode}}
 * @param {object} change  {value: die total or new d20 face, bonus, floor}
 */
export function applyOption(result, trait, change, dc) {
  let { total, d20 } = result;
  let forced = false;
  const swap = face => { total = total - d20.kept + face; d20 = { ...d20, kept: face }; };
  if (trait.kind === "reroll") {
    // Countercharm is a whole new roll with Advantage; every other reroll replaces one die.
    swap(trait.advantage ? change.value : replacedKept(d20, change.value));
    if (change.floor && d20.kept < change.floor) swap(change.floor);
    total += change.bonus ?? 0;
  } else if (trait.kind === "add") total += change.value;
  else if (trait.kind === "subtract") total -= change.value;
  else if (trait.kind === "set") {
    if (trait.succeed) forced = true;
    else swap(trait.d20Value);
  }
  return { ...result, total, d20, success: forced || total >= dc, by: trait.id };
}
