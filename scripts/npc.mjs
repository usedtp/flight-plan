/**
 * 05f 30.15 and 30.16 (30F): the GM's NPC style and suggestion on the bar. Reads the NPC, its side and its enemies
 * into plain data for npc-core.mjs, and draws the marks: the suggested goal row with its style words, the style menu
 * and the suggested target's mark and reason. Only on the GM's bar, on the NPC's turn or after its Legendary row.
 */
import { log } from "./diag.mjs";
import { MODULE_ID } from "./movement-log.mjs";
import { activeCombat, isTurnOf, spaceCenters, turnKey, tokenDistance } from "./tokens.mjs";
import { isHostile } from "./geometry.mjs";
import { canSee } from "./sight.mjs";
import { hurtWord } from "./creatures-core.mjs";
import { coachLeft } from "./coach.mjs";
import { usesFor } from "./goals.mjs";
import { areaCreatures } from "./aoe.mjs";
import { aoeSpots } from "./area-core.mjs";
import { level2, level3 } from "./goal-tree.mjs";
import { FIGHTING, FLEE_LINE, LEADER_NAMES, STYLES, edgeLines, fightingStyle, fleeCheck, motiveOf, pickAbility, speaks, styleLine, styleOf, suggestGoal, suggestTarget, talkLine } from "./npc-core.mjs";
import { areaTargets } from "./statblock-core.mjs";
import { summaryFor } from "./goal-scene.mjs";
import { session } from "./planner-state.mjs";
import { brightAt, sunAt } from "./surface.mjs";
import { analyzeWalls } from "./walls.mjs";

const setting = (key, fallback) => { try { return game.settings.get(MODULE_ID, key) ?? fallback; } catch { return fallback; } };
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const list = v => (Array.isArray(v) ? v : Array.from(v?.values?.() ?? Object.values(v ?? {})));
const norm = s => String(s ?? "").trim().toLowerCase();
const hpOf = actor => ({ hp: Number(actor?.system?.attributes?.hp?.value), max: Number(actor?.system?.attributes?.hp?.max) });

/** Down or Incapacitated: out of the fight for Fight or Flight and for Pack Tactics. */
export const isDown = actor => !!actor?.statuses?.has?.("incapacitated") || hpOf(actor).hp <= 0;

/** The kind the GM's style applies to: the actor's compendium source, else its name. All NPCs of a kind follow. */
export const npcKind = actor => actor?._stats?.compendiumSource ?? actor?.name ?? "";

/* ---- when it shows ---- */

let legendary = null; // { tokenId, key }: the bar was opened from this creature's Legendary row this turn

/** The GM pressed a Legendary row: that creature's bar shows its suggestion until the turn changes. */
export function legendaryOpened(tokenId) {
  legendary = { tokenId, key: turnKey(activeCombat()) };
}

/** The GM's bar for an NPC on its turn, or opened from its Legendary row; with suggestions on. */
export function suggestsFor(t) {
  if (!game.user.isGM || t?.actor?.type !== "npc" || !setting("npcSuggest", true)) return false;
  const combat = activeCombat(t.parent);
  if (!combat) return false;
  return isTurnOf(t) || (legendary?.tokenId === t.id && legendary.key === turnKey(combat));
}

/* ---- reading the fight ---- */

const othersIn = (t, combat) => Array.from(combat?.combatants ?? [], c => c.token).filter(o => o?.actor && o.id !== t.id);
const sameSide = (a, b) => !isHostile(a.disposition, b.disposition) && a.disposition === b.disposition;

/** What styleOf needs about the NPC. */
export function npcFacts(t, combat = activeCombat(t.parent)) {
  const actor = t.actor;
  const sys = actor.system ?? {};
  const items = Array.from(actor.items ?? []);
  const allies = othersIn(t, combat).filter(o => sameSide(t, o));
  return {
    kind: npcKind(actor), name: actor.name, type: sys.details?.type?.value ?? "",
    int: Number(sys.abilities?.int?.value) || 0, wis: Number(sys.abilities?.wis?.value) || 0,
    str: Number(sys.abilities?.str?.value) || 0, dex: Number(sys.abilities?.dex?.value) || 0, con: Number(sys.abilities?.con?.value) || 0,
    items: items.map(i => i.name), voice: speaks(sys.traits?.languages ?? {}),
    helpsAllies: items.some(i => list(i.system?.activities).some(a => a?.target?.affects?.type === "ally")),
    sameName: allies.filter(o => o.actor.name === actor.name).length,
    // 0.80.0: for the light and water traits: can it swim, and is it in Bright Light or sunlight now.
    swims: (Number(sys.attributes?.movement?.swim) || 0) > 0, ...lightAt(t)
  };
}

/** 0.80.0: is the token in Bright Light, and in sunlight. */
function lightAt(t) {
  const at = spaceCenters(t, UsedtpLogger.doors.savedPosition(t))[0];
  return { lit: !!at && brightAt(at), sun: sunAt() };
}

/** 0.80.0: is the enemy in water, as the NPC would reach it: the last wall crossed on the way is "Water: swim". */
function inWater(t, e) {
  const from = UsedtpLogger.doors.savedPosition(t), to = UsedtpLogger.doors.savedPosition(e);
  const walls = analyzeWalls(t, [{ ...from, action: "swim" }, { x: to.x, y: to.y, width: e._source?.width ?? e.width, height: e._source?.height ?? e.height, action: "swim" }]);
  return walls?.ground?.[1] === "swim";
}

/** What fleeCheck needs at the start of the NPC's turn. */
export function fleeState(t, style, wis, combat = activeCombat(t.parent), items = Array.from(t.actor?.items ?? []).map(i => i.name)) {
  const others = othersIn(t, combat);
  const allies = others.filter(o => sameSide(t, o));
  const enemies = others.filter(o => isHostile(t.disposition, o.disposition));
  return {
    style, wis, items, hurt: hurtWord({ ...hpOf(t.actor), npc: true }), frightened: !!t.actor.statuses?.has?.("frightened"),
    alliesDown: allies.filter(o => isDown(o.actor)).length, alliesTotal: allies.length, enemiesDown: enemies.filter(o => isDown(o.actor)).length
  };
}

/** The most enemies one stat block area ability catches from where the NPC can stand this turn (aoe.mjs). */
export function areaBest(t, area) {
  const size = canvas.grid.size;
  const pos = UsedtpLogger.doors.savedPosition(t);
  const spots = aoeSpots({
    area: { type: area.type, size: area.size, width: area.width }, self: area.self, range: area.range,
    caster: { x: Math.round(pos.x / size), y: Math.round(pos.y / size), width: t.width, height: t.height },
    speed: coachLeft(t).feet, creatures: areaCreatures(t, { gm: true }), allies: { mode: "max" }, limit: 1
  });
  return spots[0]?.enemies.length ?? 0;
}

/** 0.77.0: the stat block ability the NPC would use this turn (npc-core pickAbility), or null. Only abilities ready on the bar now. */
export function abilityPick(t, summary, tree) {
  const shown = new Set((tree?.abilities ?? []).filter(a => !a.spent).map(a => a.name));
  const multi = new Set((summary.multiattack?.names ?? []).map(norm));
  const candidates = (summary.abilities ?? []).filter(a => shown.has(a.name)).map(a => ({
    ...a, inMultiattack: multi.has(norm(a.name)), caught: a.area ? areaBest(t, a.area) : 0
  }));
  const combat = activeCombat(t.parent);
  const enemies = othersIn(t, combat).filter(e => isHostile(t.disposition, e.disposition) && !isDown(e.actor) && canSee(t, e) !== false).length;
  return pickAbility(candidates, { enemies, targetsFor: areaTargets });
}

/** A Leader's goal row that holds its ally feature, when the bar still has it. */
export function allyGoal(t, tree, summary) {
  const actor = t.actor;
  const names = new Set(Array.from(actor.items ?? []).filter(i => LEADER_NAMES.includes(norm(i.name))
    || list(i.system?.activities).some(a => a?.target?.affects?.type === "ally")).map(i => norm(i.name)));
  const rows = goal => level2(goal, summary).flatMap(c => level3(goal, c.id, summary));
  const goals = tree.groups.filter(g => g.id !== "used").flatMap(g => g.goals);
  return goals.find(g => rows(g.id).some(r => names.has(norm(r.name ?? r.label))))?.id ?? null;
}

const inTree = (tree, id) => tree.groups.some(g => g.goals.some(x => x.id === id));

/** The suggestion for the bar: { kind, name, style, line, goal } or null. goal is null when the bar lacks the row. */
export function npcView(t, summary, tree) {
  if (!suggestsFor(t)) return null;
  const facts = npcFacts(t);
  const style = styleOf(facts, setting("npcStyles", {}));
  const flee = fleeCheck(fleeState(t, style, facts.wis));
  const ability = abilityPick(t, summary, tree);
  const allyRow = style === "leader" ? allyGoal(t, tree, summary) : null;
  const goal = suggestGoal({ style, flee, ability, allyRow });
  const caught = goal === "ability" && ability.area ? `catches ${ability.caught}` : null;
  const said = [styleLine(style, facts), goal === "retreat" ? FLEE_LINE : null, caught].filter(Boolean).join(", ");
  // 0.78.0: what it wants by its type, and whether it may talk, after the style words.
  const line = [said, FIGHTING[fightingStyle(facts)], ...edgeLines(facts.items, facts), motiveOf(facts.type), talkLine(facts.wis, facts.voice)].filter(Boolean).join("; ");
  if (goal === "ability") return { kind: facts.kind, name: facts.name, style, line, goal: ability.goal, ability: ability.name, save: ability.save ?? null };
  return { kind: facts.kind, name: facts.name, style, line, goal: inTree(tree, goal) ? goal : null };
}

/* ---- the target ---- */

/** The NPC's melee reach, or its longest normal range when it has no melee attack. */
function reachOf(t) {
  const uses = usesFor(t, "attack");
  const melee = uses.filter(u => u.melee).map(u => u.reach ?? 5);
  if (melee.length) return Math.max(...melee);
  return Math.max(0, ...uses.map(u => u.normal ?? 0)) || 5;
}

/** One enemy as suggestTarget reads it, from the NPC's side. */
export function enemyFacts(t, e, { combat, feet, reach }) {
  const others = othersIn(t, combat);
  const distance = tokenDistance(t, e);
  const conc = Array.from(e.actor.concentration?.effects ?? [])[0];
  const hurt = hurtWord({ ...hpOf(e.actor), npc: e.actor.type === "npc" });
  return {
    tokenId: e.id, name: e.name, distance, reach: distance <= feet + reach,
    bloodied: hurt === "Bloodied" || hurt === "Near death",
    alone: !others.some(o => o.id !== e.id && sameSide(e, o) && !isDown(o.actor) && tokenDistance(o, e) <= 5),
    concentrating: conc ? String(conc.name).replace(/^concentrating:\s*/i, "") : null,
    // 0.78.0: for the traits that pick a target (npc-core TRAITS): below full Hit Points, and has spells.
    hurt: (() => { const hp = hpOf(e.actor); return hp.hp < hp.max; })(),
    caster: Array.from(e.actor.items ?? []).some(i => i.type === "spell"),
    // 0.80.0: for the light and water traits (npc-core TRAITS).
    ...lightAt(e), wet: inWater(t, e), swims: (Number(e.actor.system?.attributes?.movement?.swim) || 0) > 0,
    ac: Number(e.actor.system?.attributes?.ac?.value) || 0,
    saves: Object.fromEntries(Object.entries(e.actor.system?.abilities ?? {}).map(([k, a]) => [k, Number(a?.save?.value ?? a?.save) || 0])),
    npcAlliesNear: others.filter(o => o.id !== e.id && sameSide(t, o) && tokenDistance(o, e) <= 5).map(o => ({ name: o.name, incapacitated: isDown(o.actor) }))
  };
}

const AIM_GOALS = ["attack", "baAttack"];

/**
 * The suggested target on the Targets step of this goal: { tokenId, reason } or null. Only enemies the NPC sees, still up.
 * 0.77.0: also for a stat block ability with a save (card: the picked ability): a Cunning or Leader NPC aims at the worst save.
 */
export function npcAim(t, goalId, card = session?.pick?.card ?? null) {
  const own = card ? (summaryFor(t).abilities ?? []).find(a => a.name === card && a.goal === goalId) : null;
  if ((!AIM_GOALS.includes(goalId) && !own) || !suggestsFor(t)) return null;
  const combat = activeCombat(t.parent);
  const facts = npcFacts(t, combat);
  const style = styleOf(facts, setting("npcStyles", {}));
  const ctx = { combat, feet: coachLeft(t).feet, reach: own ? own.range || 5 : reachOf(t) };
  const enemies = othersIn(t, combat).filter(e => isHostile(t.disposition, e.disposition) && !isDown(e.actor) && canSee(t, e) !== false);
  return suggestTarget({ style, wis: facts.wis, items: facts.items, swims: facts.swims, save: own?.save ?? null }, enemies.map(e => enemyFacts(t, e, ctx)));
}

/* ---- drawing ---- */

const MARK = '<span class="fp-suggest" data-fp="suggest">suggested</span>';

/** The goal row's mark and style words, when this is the suggested goal; 0.77.0: or the suggested stat block ability's button. */
export function goalMark(view, goalId, ability = null) {
  if (!view?.goal || view.goal !== goalId || (view.ability ?? null) !== ability) return null;
  return { cls: " fp-suggested", mark: MARK, line: `<span class="fp-npcstyle" data-fp="npcstyle" role="button" tabindex="0" title="Change the style of every ${esc(view.name)}">${esc(view.line)}</span>` };
}

/** The target row's mark and reason, when this is the suggested target. */
export function aimMark(aim, tokenId) {
  if (!aim || aim.tokenId !== tokenId) return null;
  return { mark: MARK, line: aim.reason };
}

let menuFor = null; // the kind whose style menu is open

/** The style menu under the bar's name, while the GM has it open for this NPC's kind. */
export function styleMenu(view) {
  if (!view || menuFor !== view.kind) return "";
  const label = s => (s === "auto" ? "Auto" : s.charAt(0).toUpperCase() + s.slice(1));
  return `<div class="fp-row" data-row="npcstyle"><span class="fp-k">Style for every ${esc(view.name)}</span>`
    + ["auto", ...STYLES].map(s => `<button type="button" class="${s === view.style ? "fp-on" : ""}" data-fp="npcstyle-pick" data-style="${s}">${label(s)}</button>`).join("")
    + "</div>";
}

/** The GM picks a style for this NPC's kind; Auto goes back to the guess. */
export async function pickStyle(t, style) {
  const kind = npcKind(t.actor);
  const now = { ...setting("npcStyles", {}) };
  if (style === "auto") delete now[kind];
  else now[kind] = style;
  menuFor = null;
  await game.settings.set(MODULE_ID, "npcStyles", now);
}

/** The style words open or close the menu (and do not start the goal); a style button picks. */
export function wireNpc(el, t, redraw) {
  for (const b of el.querySelectorAll("[data-fp=npcstyle]")) {
    b.addEventListener("click", ev => {
      ev.stopPropagation();
      const kind = npcKind(t.actor);
      menuFor = menuFor === kind ? null : kind;
      log().guard("panel.npcstyle", () => redraw());
    });
  }
  for (const b of el.querySelectorAll("[data-fp=npcstyle-pick]")) {
    b.addEventListener("click", () => log().guard("panel.npcstyle-pick", async () => { await pickStyle(t, b.dataset.style); await redraw(); }));
  }
}
