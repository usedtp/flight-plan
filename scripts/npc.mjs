/**
 * 05f 30.15 and 30.16 (30F): the GM's NPC style and suggestion on the bar. Reads the NPC, its side and its enemies
 * into plain data for npc-core.mjs, and draws the marks: the suggested goal row with its style words, the style menu
 * and the suggested target's mark and reason. Only on the GM's bar, on the NPC's turn or after its Legendary row.
 */
import { log } from "./diag.mjs";
import { MODULE_ID } from "./movement-log.mjs";
import { activeCombat, isTurnOf, turnKey, tokenDistance } from "./tokens.mjs";
import { isHostile } from "./geometry.mjs";
import { canSee } from "./sight.mjs";
import { hurtWord } from "./creatures-core.mjs";
import { coachLeft } from "./coach.mjs";
import { usesFor } from "./goals.mjs";
import { areaCreatures } from "./aoe.mjs";
import { aoeSpots } from "./area-core.mjs";
import { level2, level3 } from "./goal-tree.mjs";
import { FLEE_LINE, LEADER_NAMES, STYLES, fleeCheck, styleLine, styleOf, suggestGoal, suggestTarget } from "./npc-core.mjs";

const setting = (key, fallback) => { try { return game.settings.get(MODULE_ID, key) ?? fallback; } catch { return fallback; } };
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const list = v => (Array.isArray(v) ? v : Array.from(v?.values?.() ?? Object.values(v ?? {})));
const norm = s => String(s ?? "").trim().toLowerCase();
const hpOf = actor => ({ hp: Number(actor?.system?.attributes?.hp?.value), max: Number(actor?.system?.attributes?.hp?.max) });

/** Down or Incapacitated: out of the fight for Fight or Flight and for Pack Tactics. */
export const isDown = actor => !!actor?.statuses?.has?.("incapacitated") || hpOf(actor).hp <= 0;

/** The kind the GM's style applies to: the actor's compendium source, else its name. All NPCs of a kind follow. */
export const npcKind = actor => actor?._stats?.compendiumSource ?? actor?.name ?? "";

/* ---- settings ---- */

/** World settings, registered at init beside the coaching ones; a change redraws the bar. */
export function registerNpcSettings(rerender) {
  const add = (key, data) => game.settings.register(MODULE_ID, key, { scope: "world", config: true, onChange: () => rerender(), ...data });
  add("npcSuggest", { name: "NPC suggestions on the GM bar", hint: "On an NPC's turn, mark a suggested goal and target with the reason from its stat block.", type: Boolean, default: true });
  add("npcStyles", { name: "NPC styles", config: false, type: Object, default: {} });
}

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
    items: items.map(i => i.name),
    helpsAllies: items.some(i => list(i.system?.activities).some(a => a?.target?.affects?.type === "ally")),
    sameName: allies.filter(o => o.actor.name === actor.name).length
  };
}

/** What fleeCheck needs at the start of the NPC's turn. */
export function fleeState(t, style, wis, combat = activeCombat(t.parent)) {
  const others = othersIn(t, combat);
  const allies = others.filter(o => sameSide(t, o));
  const enemies = others.filter(o => isHostile(t.disposition, o.disposition));
  return {
    style, wis, hurt: hurtWord({ ...hpOf(t.actor), npc: true }), frightened: !!t.actor.statuses?.has?.("frightened"),
    alliesDown: allies.filter(o => isDown(o.actor)).length, alliesTotal: allies.length, enemiesDown: enemies.filter(o => isDown(o.actor)).length
  };
}

/** The most enemies the NPC's best ready area feature catches from where it can stand this turn (aoe.mjs). */
export function specialBest(t, summary) {
  const names = new Set((summary.special ?? []).map(s => s.name));
  const size = canvas.grid.size;
  const pos = UsedtpLogger.doors.savedPosition(t);
  const creatures = areaCreatures(t, { gm: true });
  let best = 0;
  for (const item of Array.from(t.actor.items ?? []).filter(i => names.has(i.name))) {
    for (const a of list(item.system?.activities)) {
      const tpl = a?.target?.template;
      if (!Number(tpl?.size)) continue;
      const spots = aoeSpots({
        area: { type: tpl.type, size: Number(tpl.size), width: Number(tpl.width) || null }, self: a.range?.units === "self", range: Number(a.range?.value) || 0,
        caster: { x: Math.round(pos.x / size), y: Math.round(pos.y / size), width: t.width, height: t.height },
        speed: coachLeft(t).feet, creatures, allies: { mode: "max" }, limit: 1
      });
      best = Math.max(best, spots[0]?.enemies.length ?? 0);
    }
  }
  return best;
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
  const special = inTree(tree, "special") ? { ready: true, best: specialBest(t, summary) } : { ready: false, best: 0 };
  const allyRow = style === "leader" ? allyGoal(t, tree, summary) : null;
  const goal = suggestGoal({ style, flee, special, allyRow });
  const line = [styleLine(style, facts), goal === "retreat" ? FLEE_LINE : null].filter(Boolean).join(", ");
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
    ac: Number(e.actor.system?.attributes?.ac?.value) || 0,
    npcAlliesNear: others.filter(o => o.id !== e.id && sameSide(t, o) && tokenDistance(o, e) <= 5).map(o => ({ name: o.name, incapacitated: isDown(o.actor) }))
  };
}

const AIM_GOALS = ["attack", "baAttack"];

/** The suggested target on the Targets step of this goal: { tokenId, reason } or null. Only enemies the NPC sees, still up. */
export function npcAim(t, goalId) {
  if (!AIM_GOALS.includes(goalId) || !suggestsFor(t)) return null;
  const combat = activeCombat(t.parent);
  const facts = npcFacts(t, combat);
  const style = styleOf(facts, setting("npcStyles", {}));
  const ctx = { combat, feet: coachLeft(t).feet, reach: reachOf(t) };
  const enemies = othersIn(t, combat).filter(e => isHostile(t.disposition, e.disposition) && !isDown(e.actor) && canSee(t, e) !== false);
  return suggestTarget({ style, wis: facts.wis, items: facts.items }, enemies.map(e => enemyFacts(t, e, ctx)));
}

/* ---- drawing ---- */

const MARK = '<span class="fp-suggest" data-fp="suggest">suggested</span>';

/** The goal row's mark and style words, when this is the suggested goal. */
export function goalMark(view, goalId) {
  if (!view?.goal || view.goal !== goalId) return null;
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
