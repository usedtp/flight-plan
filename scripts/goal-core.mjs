/**
 * Goals with lit squares (05 section 17i, 0.26.0). Pure: no Foundry calls, so Node tests can check every rule.
 *
 * Range rules (2024 PHB, PDF pages): reach 5 ft, Reach weapons +5 (36, 276); touch spells within reach (304); ranged
 * weapons: normal range green, long range amber (Disadvantage), beyond not lit (36, 276); a ranged attack roll with an
 * enemy within 5 ft that can see you: amber (36); spells: within range, with a clear path (305). Same rules as Table
 * Check (09, rules.mjs rangeSpec).
 * Feats, matched by item name (not in dnd5e 6.1.2 packs): Sharpshooter p262, Crossbow Expert p256, Spell Sniper p263.
 */
import { isHostile } from "./geometry.mjs";

export const FEATS = { sharpshooter: "Sharpshooter", crossbow: "Crossbow Expert", sniper: "Spell Sniper" };
/** Thrown gear that replaces one attack of the Attack action, by range in feet (PHB lines 8853 to 9024; knowledge/rules-2024.md). */
const FLASKS = { acid: 20, "alchemist's fire": 20, "holy water": 20, net: 15, oil: 20 };
const CROSSBOWS = ["handcrossbow", "heavycrossbow", "lightcrossbow"];
const FEET = { ft: 1, mi: 5280, m: 10 / 3, km: 10000 / 3 };
const norm = s => String(s ?? "").trim().toLowerCase();
const feet = (value, units = "ft") => (Number(value) > 0 ? Number(value) * (FEET[units || "ft"] ?? 1) : null);
const list = c => (Array.isArray(c) ? c : Array.from(c?.values?.() ?? []));

/** Which of the three range feats this creature has, from its item names (exact names only). */
export function featsOf(names = []) {
  const have = new Set(names.map(norm));
  return new Set(Object.entries(FEATS).filter(([, n]) => have.has(norm(n))).map(([id]) => id));
}

/**
 * One weapon or spell, as the goals see it. null when it is not something to aim (unequipped on a character, a Self
 * spell with no area, no range at all).
 * @returns {{id, name, kind: "weapon"|"spell", melee: boolean, ranged: boolean, reach: number|null, normal: number|null,
 *   long: number|null, crossbow: boolean, attackRoll: boolean, area: boolean}|null}
 */
export function useOf(item, { character = true } = {}) {
  const sys = item?.system ?? {};
  const thrown = FLASKS[String(item?.name ?? "").trim().toLowerCase().replace(/\u2019/g, "'")];
  if (thrown) {
    if (Number(sys.quantity ?? 1) <= 0) return null;
    return { id: item.id, name: item.name, kind: "flask", melee: false, ranged: true, reach: null, normal: thrown, long: thrown, crossbow: false, attackRoll: false, area: false, line2: `replaces one attack, ${thrown} ft` };
  }
  const acts = list(sys.activities);
  const attackKinds = acts.filter(a => a.type === "attack").map(a => a.attack?.type?.value).filter(Boolean);
  if (item?.type === "weapon") {
    if (character && !sys.equipped) return null;
    const type = String(sys.type?.value ?? "");
    const r = sys.range ?? {};
    const units = r.units || "ft";
    const normal = feet(r.value, units);
    const long = feet(r.long, units) ?? normal;
    const melee = /M$/.test(type) || (type === "natural" || !type ? attackKinds.includes("melee") : false);
    const ranged = /R$/.test(type) || (melee && !!normal) || (!/[MR]$/.test(type) && attackKinds.includes("ranged"));
    if (!melee && !ranged) return null;
    const light = list(sys.properties).includes("lgt");
    const unarmed = /^unarmed strike/i.test(String(item.name ?? "").trim());
    return {
      id: item.id, name: item.name, kind: "weapon", melee, ranged, light, unarmed,
      // 2024 PHB Monk: Simple Melee weapons and Martial Melee weapons with the Light property.
      monk: unarmed || type === "simpleM" || (type === "martialM" && light),
      reach: melee ? feet(r.reach, units) ?? 5 : null,
      normal: ranged ? normal : null, long: ranged ? long : null,
      crossbow: CROSSBOWS.includes(sys.type?.baseItem), attackRoll: true, area: false
    };
  }
  if (item?.type === "spell") {
    const r = sys.range ?? {};
    const area = !!sys.target?.template?.type;
    const attackRoll = acts.some(a => a.type === "attack"); // 0.48.0: an attack activity, whatever its type field says
    const damage = acts.some(a => list(a.damage?.parts).length > 0); // goal-tree.mjs tagsOf "damage"
    const base = { id: item.id, name: item.name, kind: "spell", crossbow: false, attackRoll, area, damage, normal: null, long: null, reach: null };
    if (area) return { ...base, melee: false, ranged: false };
    if (r.units === "touch") return { ...base, melee: true, ranged: false, reach: 5 };
    const range = feet(r.value, r.units);
    if (!range) return null; // Self with no area, Special, Any, Unlimited
    return { ...base, melee: false, ranged: true, normal: range, long: range };
  }
  return null;
}

/** The weapons a Bonus Action attack can use, by its level 2 pick: Martial Arts (Unarmed Strike, Monk weapons) or the Light property's extra attack. */
const BONUS_USES = { "Martial Arts": u => u.monk, "Second Light weapon": u => u.light };
/**
 * The uses a goal asks about: Attack takes melee and ranged weapons and damage spells (05 22.1); "next" only melee and touch,
 * "range" only ranged. Bonus Action attack (0.48.0) takes weapons only: those of its pick, or of either pick before one.
 */
export function usesForGoal(uses, goal, choice = null) {
  const bonus = u => u.kind === "weapon" && (BONUS_USES[choice] ?? (x => x.monk || x.light))(u);
  const pick = goal === "attack" ? u => u.melee || u.ranged : goal === "baAttack" ? bonus : goal === "next" ? u => u.melee : goal === "range" ? u => u.ranged : () => false;
  const kindOrder = u => (u.kind === "weapon" ? 0 : 1);
  return uses.filter(Boolean).filter(u => u.kind !== "spell" || u.damage).filter(pick).sort((a, b) => kindOrder(a) - kindOrder(b));
}

/** The With what list of Attack for a creature's items (05b 18.2). */
export const attackUses = (items, options) => usesForGoal(Array.from(items ?? [], i => useOf(i, options)), "attack");

/** How far a use reaches for a goal, in feet. normal: beyond it is long range (Disadvantage). */
export function rangeOf(use, goal, feats = new Set()) {
  if (!use) return null;
  if (goal === "next") return { max: use.reach ?? 5, normal: null };
  if (use.kind === "weapon") {
    const long = feats.has("sharpshooter");
    return { max: use.long ?? use.normal, normal: !long && use.normal && use.long > use.normal ? use.normal : null };
  }
  const sniper = feats.has("sniper") && use.attackRoll && use.normal >= 10 ? 60 : 0;
  return { max: use.normal + sniper, normal: null };
}

/** Does being within 5 ft of an enemy give this use Disadvantage? (PHB p36; feats pp256, 262, 263.) */
export function nearHurts(use, feats = new Set()) {
  if (!use?.attackRoll) return false;
  if (use.kind === "weapon") return !(feats.has("sharpshooter") || (use.crossbow && feats.has("crossbow")));
  return !feats.has("sniper");
}

/**
 * The shade of one square.
 * @param {string} goal
 * @param {object} o
 *   use, feats, feet (to the target), clear (a clear path to the target: no wall that blocks sight), unseen (clear, but you can't see it: Disadvantage), enemyNear (an
 *   enemy within 5 ft that can see you), inReach (an enemy's reach covers it), seen (an enemy can see it)
 * @returns {{shade: "lit"|"green"|"amber", why: string}|null}  null: not lit
 */
export function shadeFor(goal, { use = null, feats = new Set(), feet: d = Infinity, clear = true, unseen = false, enemyNear = false, inReach = false, seen = false } = {}) {
  if (goal === "next") {
    const r = rangeOf(use, goal, feats);
    return r && d <= r.max + 1e-6 ? { shade: "lit", why: "within reach" } : null;
  }
  if (goal === "range") {
    const r = rangeOf(use, goal, feats);
    if (!r || d > r.max + 1e-6 || !clear) return null;
    // Unseen gives an attack roll Disadvantage; a spell with no attack roll that needs sight can't target it (0.48.0).
    if (unseen) return { shade: "amber", why: use?.kind === "spell" && !use.attackRoll ? "can't see it: a spell that needs sight can't target it" : "can't see it: Disadvantage" };
    if (r.normal && d > r.normal + 1e-6) return { shade: "amber", why: "long range: Disadvantage" };
    if (enemyNear && nearHurts(use, feats)) return { shade: "amber", why: "an enemy within 5 ft: Disadvantage" };
    return { shade: "green", why: "in range" };
  }
  if (goal === "away") return inReach ? null : { shade: "lit", why: "out of reach" };
  if (goal === "hide") return seen ? null : { shade: "lit", why: "out of sight" };
  if (goal === "retreat") {
    if (inReach) return null;
    return seen ? { shade: "amber", why: "out of reach, in sight" } : { shade: "green", why: "out of reach and sight" };
  }
  if (goal === "protect") return d <= 5 + 1e-6 ? { shade: "lit", why: "within 5 ft" } : null;
  return null;
}

/** Goals of the tree (05b 18.1) that light squares, and what they ask for first. Attack, Bonus Action attack, Retreat, Hide, Protect an ally reuse the 0.26 rules. */
export const LIT_GOALS = { attack: { use: true, target: "enemy" }, baAttack: { use: true, target: "enemy" }, retreat: {}, hide: {}, protect: { target: "ally" } };
/** The 0.26 modes shadeFor and litSquares work in: the mode, not the goal, decides a square's shade. */
const MODES = { next: { use: true, target: "enemy" }, range: { use: true, target: "enemy" }, away: {} };
/** Goals that get the Dash toggle: the squares they light depend on how far you can move (17i). */
export const DASH_GOALS = ["attack"];
export const litGoal = id => LIT_GOALS[id] ?? MODES[id] ?? null;
/** Which side a goal's Target row lists: "enemy", "ally" or null. */
export const targetSide = goal => litGoal(goal)?.target ?? null;
/** Creatures on that side of the mover: enemy = hostile to it; ally = its own disposition. */
export function sideFilter(side, mine, others) {
  if (side === "enemy") return others.filter(t => isHostile(mine, t.disposition));
  if (side === "ally") return others.filter(t => t.disposition === mine);
  return others;
}
/** The goal's With and Target rows on the bar. Protect an ally picks the ally at level 2 and lights its guard spots (05b 18.4): none. */
export const ruleNow = id => (id === "protect" ? null : litGoal(id));
/** The mode a goal lights squares in. Attack: melee (reach) or ranged (range rings) by the picked weapon or spell; null until one is picked. */
export function modeOf(goal, use = null) {
  if (goal === "attack" || goal === "baAttack") return use ? (use.melee ? "next" : "range") : null;
  return LIT_GOALS[goal] ? goal : null;
}

/** The goal in words for the GM (17i: "the GM sees the goal in words"). */
export function goalLine(goal) {
  if (!goal?.label) return "";
  const target = goal.target ? (goal.id === "range" ? ` of ${goal.target}` : goal.id === "attack" || goal.id === "next" ? ` ${goal.target}` : `: ${goal.target}`) : "";
  const verb = goal.id === "next" ? "Get next to" : goal.label;
  const use = goal.use ? ` with ${goal.use}` : "";
  return `Goal: ${verb}${target}${use}`;
}
