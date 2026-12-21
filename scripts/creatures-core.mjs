/**
 * The creature list's rules (05f 30.6 to 30.9, B67 30B). Pure: plain creature records in, row text out.
 * A creature: { tokenId, name, img, hidden, friendly, hp, max, npc, death, dead, defeated, statuses, concealed, exhaustion }.
 * The documents are creatures.mjs.
 */
import { conditionKeys, conditionWords } from "./coach-core.mjs";

/** The hurt word: nothing at full. Never numbers. At 0 a character's death saves. */
export function hurtWord({ hp, max, npc, death, dead, defeated } = {}) {
  if (!Number.isFinite(hp) || !Number.isFinite(max)) return null;
  if (hp <= 0) {
    if (npc) return dead || defeated ? "Dead" : "Down";
    const s = Number(death?.success) || 0, f = Number(death?.failure) || 0;
    if (dead || f >= 3) return "Dead";
    if (s >= 3) return "Stable";
    return `Dying: ${s} success${s === 1 ? "" : "es"}, ${f} failure${f === 1 ? "" : "s"}`;
  }
  if (hp >= max) return null;
  if (hp <= max / 4) return "Near death";
  return hp <= max / 2 ? "Bloodied" : "Hurt";
}

/** The words after the name, without Hit Points. */
export function wordsOf(c, traits = null) {
  return [hurtWord(c), ...conditionWords(c.statuses, { concealed: c.concealed, exhaustion: c.exhaustion }), traits ? traitWords(traits) : null]
    .filter(Boolean).join(" · ");
}

export const conditionsOf = c => conditionKeys(c.statuses, { concealed: c.concealed });

/** What the owner keeps about each creature seen now: the last words, place and round, for this combat. */
export function memoryNext(memory = {}, seen = [], round = 1, combat = null, traits = {}) {
  const tokens = { ...(memory.combat === combat ? memory.tokens : {}) };
  for (const c of seen) tokens[c.tokenId] = { name: c.name, img: c.img ?? null, words: wordsOf(c, traits[c.tokenId]), x: c.x ?? null, y: c.y ?? null, round };
  const casts = memory.combat === combat ? memory.casts : null;
  return { combat, tokens, ...(casts ? { casts } : {}) };
}

const ago = n => (n <= 0 ? "last seen this round" : `last seen ${n} round${n === 1 ? "" : "s"} ago`);

/**
 * The rows for a viewer, in the combat's turn order.
 * view: { gm, seen: Set of token ids seen now, memory, round, traits: { tokenId: {fire: "resistance"} } }
 */
export function listFor(view, creatures = []) {
  const { gm = false, seen = new Set(), memory = {}, round = 1, traits = {} } = view;
  const rows = [];
  for (const c of creatures) {
    if (!gm && c.hidden) continue;
    const live = gm || c.friendly || seen.has(c.tokenId);
    const past = live ? null : memory.tokens?.[c.tokenId];
    if (!live && !past) continue;
    const name = past?.name ?? c.name;
    const words = past ? past.words : wordsOf(c, traits[c.tokenId]);
    const hp = gm && Number.isFinite(c.hp) ? `${c.hp} of ${c.max} HP` : null;
    const text = [hp, words].filter(Boolean).join(" · ");
    rows.push({
      tokenId: c.tokenId, name, img: past?.img ?? c.img ?? null, friendly: c.friendly, live: !past, words, hurt: past ? null : hurtWord(c),
      conditions: past ? [] : conditionsOf(c), line1: text ? `${name}: ${text}` : name, line2: past ? ago(round - past.round) : null
    });
  }
  return rows;
}

/* ---- 30.8 allies in danger ---- */

const rank = w => (w?.startsWith("Dying") ? 0 : w === "Stable" ? 1 : w === "Near death" ? 2 : w === "Bloodied" ? 3 : null);

/** Allies that are Dying, Stable, Near death or Bloodied, worst first. */
export function allyRows(allies = []) {
  return allies.map(c => ({ c, hurt: hurtWord(c) })).filter(x => rank(x.hurt) !== null)
    .sort((a, b) => rank(a.hurt) - rank(b.hurt) || (Number(b.c.death?.failure) || 0) - (Number(a.c.death?.failure) || 0))
    .map(({ c, hurt }) => ({ tokenId: c.tokenId, name: c.name, hurt, words: wordsOf(c) }));
}

/** Line 2 of an ally in danger: the healing row that reaches, then who stands next to it. */
export function allyLine2({ heal = null, distance = 0, feet = 0, enemies = 0 } = {}) {
  const reach = !heal ? null : distance <= heal.range ? `${heal.name}: in range`
    : distance <= heal.range + feet ? `${heal.name}: move ${distance - heal.range} ft` : null;
  const next = enemies ? `${enemies} ${enemies === 1 ? "enemy" : "enemies"} next to it` : "no enemy next to it";
  return [reach, next].filter(Boolean).join(" · ");
}

/* ---- 30.9 targeting ---- */

/** 0.71.0: pressing a creature's words targets an enemy for a player only: a target mark shows to every user, and the GM's never may. */
export const wordsTarget = ({ gm, disposition }) => !gm && disposition !== 1;

export function reachLine({ reach, distance, feet }) {
  const need = distance - reach;
  if (need <= 0) return "in reach";
  return need <= feet ? `move ${need} ft, then attack` : "out of reach this turn";
}

export const KNOCKOUT = "Melee: you can knock it out instead (take a prisoner)";
const MELEE_GOALS = ["attack", "baAttack"];

/** The knock-out hint: a melee attack on a Near death creature. */
export const rowLine2 = ({ hurt, goal, weapon }) => (hurt === "Near death" && MELEE_GOALS.includes(goal) && weapon?.melee ? KNOCKOUT : null);

/* ---- 30.11 the bar card and the combat tracker ---- */

/** The card: Allies in danger, then nearest first. A creature out of sight goes last: its place now must not show. */
export function cardRows({ danger = [], rows = [] }, { self = null, distance = () => 0, max = 6 } = {}) {
  const near = rows.map(r => ({ r, d: r.live === false ? Infinity : distance(r.tokenId) }))
    .sort((a, b) => (a.d === b.d ? 0 : a.d - b.d)).map(x => x.r);
  const all = [...danger, ...near].filter(r => r.tokenId !== self);
  return { rows: all.slice(0, max), more: Math.max(0, all.length - max) };
}

/** What a tracker row says under the name: the words without the name, "last seen ...", or "not seen". */
export function trackerText({ danger = [], rows = [] }, tokenId) {
  const row = [...danger, ...rows].find(r => r.tokenId === tokenId) ?? null;
  if (!row) return { text: "not seen", row };
  if (!row.live) return { text: row.line2 ?? "", row };
  const words = row.line1.startsWith(`${row.name}: `) ? row.line1.slice(row.name.length + 2) : "";
  return { text: [words, row.line2].filter(Boolean).join(" · "), row };
}

/* ---- damage traits seen ---- */

const TRAITS = { immunity: "Immunity", resistance: "Resistance", vulnerability: "Vulnerability" };

/** dnd5e nests the flags: active.type.resistance, active.all.immunity, a subtype one level deeper. */
const marked = (o, key) => !!o && typeof o === "object" && (o[key] === true || Object.values(o).some(v => marked(v, key)));

/** From dnd5e's damage summary: which types this damage showed. */
export function traitsFrom(parts = []) {
  const out = {};
  for (const p of parts ?? []) {
    const hit = Object.keys(TRAITS).find(k => marked(p.active, k));
    if (hit && p.type) out[p.type] = hit;
  }
  return out;
}

/** The flag key of a creature: Foundry splits a key at its dots, and a token actor's uuid has four. */
export const traitKey = uuid => String(uuid ?? "").replaceAll(".", "_");

export const traitWords = traits => Object.entries(traits ?? {}).map(([type, kind]) => `${type[0].toUpperCase()}${type.slice(1)}: ${TRAITS[kind] ?? kind}`).join(" · ");
