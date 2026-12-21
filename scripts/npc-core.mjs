/**
 * 05f 30.15 and 30.16 (30F): NPC style and the GM's suggestion. Pure rules, no Foundry documents.
 * Rules: Intelligence and Wisdom bands for how a creature fights and picks targets, and the DMG 2024 Fight or Flight
 * rule (dmg-2024.txt line 1616) for when it flees. The documents are npc.mjs.
 */

export const STYLES = ["mindless", "instinct", "pack", "cunning", "leader"];

/** Creature types that fight without thought when Int is 3 or less (Zombie, mm-2024.txt line 24973). */
const MINDLESS_TYPES = ["undead", "construct", "ooze", "plant"];

/**
 * Stat block features that lead or help allies (MM 2024 has no "Leadership"): Aura of Authority (Hobgoblin Captain and
 * Warlord, mm-2024.txt lines 14600, 14632), Frenzied Rush (Berserker Commander, 6904), Bolster (Empyrean, 11184),
 * Maneuver (Warrior Commander, 23607).
 */
export const LEADER_NAMES = ["aura of authority", "frenzied rush", "bolster", "maneuver"];

const norm = s => String(s ?? "").trim().toLowerCase().replace(/\u2019/g, "'");
const hasItem = (items, name) => (items ?? []).some(i => norm(i) === name);
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

/** The NPC's style: npcStyles[kind] when the GM set one, else the first match Mindless, Leader, Pack, Cunning, Instinct. */
export function styleOf(npc, overrides = {}) {
  const set = overrides?.[npc.kind];
  if (STYLES.includes(set)) return set;
  if (MINDLESS_TYPES.includes(norm(npc.type)) && npc.int <= 3) return "mindless";
  if (npc.helpsAllies || (npc.items ?? []).some(i => LEADER_NAMES.includes(norm(i)))) return "leader";
  if (hasItem(npc.items, "pack tactics") || npc.sameName >= 3) return "pack";
  if (npc.int >= 12) return "cunning";
  return "instinct";
}

/** Bloodied by the DMG: at or below half its Hit Points, Near death included. */
const bloodied = hurt => hurt === "Bloodied" || hurt === "Near death";

/** DMG 2024 Fight or Flight, at turn start: is this NPC likely to flee? */
export function fleeCheck(state) {
  if (state.style === "mindless") return false;
  if (!bloodied(state.hurt)) return false;
  // Wisdom 7 or less flees too late: only at Near death.
  if (state.wis <= 7 && state.hurt !== "Near death") return false;
  const routed = state.alliesDown * 2 > state.alliesTotal && state.enemiesDown === 0;
  return state.frightened || routed;
}

/** The suggested goal id: "retreat", "special", an ally feature row id, or "attack". */
export function suggestGoal(state) {
  if (state.flee) return "retreat";
  if (state.style === "leader" && state.allyRow) return state.allyRow;
  if (state.special?.ready && state.special.best >= 2) return "special";
  return "attack";
}

/** The nearest of a list; the first on a tie. */
const nearestOf = list => list.reduce((best, e) => (e.distance < best.distance ? e : best));
const pick = (e, reason) => ({ tokenId: e.tokenId, reason });

/** Cunning and Leader: the parts of an enemy's score, biggest first, with the words for each. */
function scoreParts(e, lowestAc) {
  return [
    e.concentrating ? { n: 3, text: `Concentrating on ${e.concentrating}` } : null,
    e.bloodied ? { n: 2, text: "Bloodied" } : null,
    e.alone ? { n: 1, text: "alone" } : null,
    e.ac === lowestAc ? { n: 1, text: "lowest AC" } : null
  ].filter(Boolean);
}

/** The suggested target among enemies the NPC sees and can reach this turn: { tokenId, reason } or null. */
export function suggestTarget(npc, enemies = []) {
  const pool = enemies.filter(e => e.reach);
  if (!pool.length) return null;
  const nearest = nearestOf(pool);
  if (npc.style === "instinct" && npc.wis >= 12) {
    const hurt = pool.filter(e => e.bloodied);
    if (hurt.length) return pick(nearestOf(hurt), "Bloodied");
    const lone = pool.filter(e => e.alone);
    if (lone.length) return pick(nearestOf(lone), "alone");
  }
  if (npc.style === "pack") {
    const mateOf = e => (e.npcAlliesNear ?? []).find(a => !a.incapacitated);
    const near = pool.filter(mateOf);
    if (near.length) {
      const e = nearestOf(near);
      const said = `${mateOf(e).name} is next to it`;
      return pick(e, hasItem(npc.items, "pack tactics") ? `Pack Tactics: ${said} (Advantage)` : said);
    }
  }
  if (npc.style === "cunning" || npc.style === "leader") {
    const lowestAc = Math.min(...pool.map(e => e.ac ?? Infinity));
    const scored = pool.map(e => ({ e, parts: scoreParts(e, lowestAc) })).map(s => ({ ...s, n: s.parts.reduce((a, p) => a + p.n, 0) }));
    const top = scored.reduce((best, s) => (s.n > best.n || (s.n === best.n && s.e.distance < best.e.distance) ? s : best));
    if (top.n > 0) return pick(top.e, top.parts[0].text);
  }
  return pick(nearest, "nearest");
}

/** Line 2 of the suggested goal row: "<Style> style: Int <n>, Wis <n>". */
export function styleLine(style, { int, wis } = {}) {
  return `${cap(style)} style: Int ${int}, Wis ${wis}`;
}

/** Added to line 2 when the suggestion is Retreat (DMG 2024 Fight or Flight). */
export const FLEE_LINE = "likely to flee (DMG), or DC 10 Wisdom save";
