/** What the open goal shows: its Targets card, steps, lit squares and the words saved with the plan. Reads the session, changes only its cached views. */
import { familiarSightMode, sightTargets } from "./familiar-sight.mjs";
import { SEE_THROUGH_STEP } from "./familiar-sight-core.mjs";
import { log } from "./diag.mjs";
import { record } from "./movement-log.mjs";
import { activeCombat, remainingFor, tokenSpeed } from "./tokens.mjs";
import { legStart } from "./plan.mjs";
import { getOverride } from "./override.mjs";
import { warningText } from "./avoid-core.mjs";
import { modeOf, ruleNow, useOf } from "./goal-core.mjs";
import { litSquares, plannerConstrain, targetsFor, usesFor } from "./goals.mjs";
import { goalById, level3, readyAllowed } from "./goal-tree.mjs";
import { readyFrom } from "./ready-core.mjs";
import { aoeInfo } from "./aoe.mjs";
import { summaryFor } from "./goal-scene.mjs";
import { hinderInfo, isHinder } from "./hinder.mjs";
import { assistInfo, isAssist } from "./help.mjs";
import { awayInfo, isAway } from "./away.mjs";
import { exploreInfo, isExplore } from "./explore.mjs";
import { aimOf, squareUses } from "./unseen.mjs";
import { lockedPoints, session } from "./planner-state.mjs";
import { startingAt } from "./planner-measure.mjs";


export const isReady = s => s.when === "ready" && !s.asProposal && !!summaryFor(s.tokenDoc).canReady;

/** What Apply would ready, or null with the reason it cannot yet. */
export function readyPlan(s) {
  const trigger = s.trigger?.type === "reach" ? { type: "reach" }
    : s.trigger?.type === "text" && s.trigger.text.trim() ? { type: "text", text: s.trigger.text.trim() } : null;
  if (!trigger) return { why: "name the trigger." };
  const actor = s.tokenDoc.actor;
  const weapon = s.goal === "attack" && s.pick.use ? actor.items.get(s.pick.use) : null;
  const item = weapon ?? (s.pick.card ? actor.items.find(i => i.name === s.pick.card) : null);
  const waypoints = s.legs.find(l => l.waypoints.length)?.waypoints ?? [];
  if (s.goal === "movement" && !waypoints.length) return { why: "plan the path first." };
  const row = s.pick.card ? level3(s.goal, s.choice, summaryFor(s.tokenDoc)).find(r => r.name === s.pick.card) : null;
  if (!readyAllowed(s.goal, row)) return { why: "that does not use your Action." };
  return { ready: readyFrom({ goal: s.goal, choice: s.choice, weapon: weapon?.name ?? null, card: s.pick.card, use: item?.uuid ?? null, trigger, waypoints }) };
}

/** What the bar shows for the goal: its rows' choices, the picks and the lit squares. */
export function goalState() {
  if (!session?.goal) return null;
  const t = session.tokenDoc;
  const rule = ruleNow(session.goal);
  const use = rule?.use ? usesFor(t, session.goal, session.choice).find(u => u.id === session.pick.use) ?? null : null;
  return {
    id: session.goal, rule, choice: session.choice ?? null, mode: modeOf(session.goal, use),
    uses: !rule?.use ? [] : session.unseen && !session.unseen.npc ? squareUses(t, usesFor(t, session.goal, session.choice)) : usesFor(t, session.goal, session.choice),
    targets: rule?.target && !(session.unseen && !session.unseen.npc) ? targetsFor(t, session.goal) : [],
    unseen: session.unseen ? { ...session.unseen, kind: aimOf(t, session)?.kind ?? null, token: t, target: t.parent?.tokens.get(session.unseen.target) } : null,
    pick: { ...session.pick },
    when: session.when,
    proposal: session.asProposal,
    trigger: session.trigger,
    flank: !!session.lit?.some(s => s.flank),
    area: session.area,
    hinder: session.held,
    assist: session.aid,
    away: session.out,
    explore: session.found,
    sight: sightNow(t),
    lit: session.lit
  };
}

/* ---- 05d section 20 (B72): the Targets card for Single and Multiple target spells ---- */

export const SPELL_GOALS = ["spellDamage", "control", "debuff", "buff", "healing"];

/** Where the caster casts from: the plan's last point, else where it stands. */
function castFrom(s) {
  const end = s.legs.at(-1)?.waypoints.at(-1);
  return end ? { x: end.x, y: end.y, elevation: end.elevation ?? s.tokenDoc._source.elevation ?? 0 } : null;
}

/** The Targets card for the picked spell: {spell, rows, picked}, or null when this goal has none. */
function sightNow(t, s = session) {
  if (!s || (s.unseen && !s.unseen.npc) || !SPELL_GOALS.includes(s.goal) || !["single", "multiple"].includes(s.choice) || !s.pick.card) return null;
  const spell = summaryFor(t).spells.find(x => x.name === s.pick.card);
  if (!spell) return null;
  const from = castFrom(s);
  const key = [s.goal, s.choice, spell.name, from?.x, from?.y, t._source.x, t._source.y, activeCombat(t.parent)?.turn, familiarSightMode()].join("|");
  if (s.sightCache?.key !== key) {
    let rows = [];
    try { rows = sightTargets(t, spell, { goal: s.goal, from }); } catch (err) { log().error("planner: the Targets card failed", err, { spell: spell.name }); }
    s.sightCache = { key, info: { spell: spell.name, rows, picked: s.pick.target } };
  }
  const count = Number(t.actor.items.find(i => i.name === spell.name)?.system?.target?.affects?.count) || null;
  return { ...s.sightCache.info, picked: s.pick.target, multiple: s.choice === "multiple", max: count,
    ticked: Array.from(game.user.targets ?? [], o => o.id) };
}

/** The picked target's row when it is seen only through the familiar, else null. */
export const lookRow = s => { const info = sightNow(s.tokenDoc, s); return info?.rows.find(r => r.id === s.pick.target && r.via === "familiar") ?? null; };

/** The goal as saved with the plan: names, so the GM reads it in words. */
export function goalWords(s) {
  if (!s.goal) return undefined;
  const g = goalById(s.goal);
  const use = s.pick.use ? usesFor(s.tokenDoc, s.goal, s.choice).find(u => u.id === s.pick.use)?.name ?? null : s.choice === "aoe" ? s.pick.card ?? null : null;
  const target = s.pick.target ? s.tokenDoc.parent?.tokens.get(s.pick.target)?.name ?? null : null;
  const look = lookRow(s) ? { steps: [`${SEE_THROUGH_STEP}: your Bonus Action`] } : {};
  return { id: s.goal, label: g?.label ?? s.goal, use, target, ...(s.choice ? { choice: s.choice } : {}), ...(s.pick.card ? { card: s.pick.card } : {}), ...look };
}

/** The picked area spell's steps and spots; null when the goal is not an AoE spell. */
export function areaNow(t) {
  if (session.choice !== "aoe" || !session.pick.card || (session.unseen && !session.unseen.npc)) return null;
  const summary = summaryFor(t);
  const spell = summary.spells.find(x => x.name === session.pick.card);
  return aoeInfo(t, session.goal, spell, session.aoe, summary);
}

/** The Grapple or Shove steps for the picks so far; null for any other goal. */
export function heldNow(t) {
  if (!isHinder(session.goal)) return null;
  return hinderInfo(t, session.goal, session.choice, session.pick.target, session.hinder);
}

/** The Help, Protect or Summon steps for the picks so far; null for any other goal. */
export function aidNow(t) {
  if (!isAssist(session.goal)) return null;
  return assistInfo(t, session.goal, session.choice, { ally: session.pick.target, card: session.pick.card }, session.assist, summaryFor(t));
}

/** The Get away and Stay safe steps for the picks so far; null for any other goal. */
export function outNow(t) {
  if (!isAway(session.goal)) return null;
  return awayInfo(t, session.goal, session.choice, session.away, summaryFor(t));
}

/** The Search, Study, Utilize and Influence steps for the picks so far; null for any other goal. */
export function exploreNow(t) {
  if (!isExplore(session.goal)) return null;
  return exploreInfo(t, session.goal, session.choice, { ...session.explore, card: session.pick.card }, summaryFor(t));
}

/**
 * Healing an ally (0.48.0): the picked spell or item as a use, so its squares light like Attack's. A spell reaches as far
 * as its range (touch: 5 ft); a potion, Battle Medic and other gear reach 5 ft; null for a self-only row (Second Wind),
 * an area spell, or before the card and the ally are picked.
 */
export function healUse(t, s = session) {
  if (s?.goal !== "healing" || !["single", "multiple"].includes(s.choice) || !s.pick.card || !s.pick.target) return null;
  const item = Array.from(t.actor?.items ?? []).find(i => i.name === s.pick.card);
  if (item?.type === "spell") {
    const use = useOf(item, { character: false });
    return use && (use.melee || use.ranged) ? use : null;
  }
  const row = summaryFor(t).items.find(x => x.name === s.pick.card);
  if (!row || /\bself\b/i.test(row.line2 ?? "")) return null;
  return { id: item?.id ?? row.name, name: row.name, kind: "gear", melee: true, ranged: false, reach: 5, attackRoll: false, area: false };
}

/** Recompute the lit squares only when the goal, a pick or the current leg's points change. */
export function relight(t) {
  const rule = ruleNow(session.goal);
  const heal = rule ? null : healUse(t);
  if (!rule && !heal) { session.lit = null; session.litKey = ""; return; }
  const placed = lockedPoints(session.legs[session.current]); // an end square does not move the goal's squares
  const aimed = session.pick.target ? t.parent?.tokens?.get?.(session.pick.target)?._source : null; // 05 29.5: they follow the target
  const key = JSON.stringify([session.goal, session.choice, session.pick, session.current, placed.map(w => [w.x, w.y, w.elevation]), aimed ? [aimed.x, aimed.y] : null]);
  if (key === session.litKey) return;
  session.litKey = key;
  const use = heal ?? (rule.use ? usesFor(t, session.goal, session.choice).find(u => u.id === session.pick.use) ?? null : null);
  const target = heal || rule.target ? t.parent?.tokens.get(session.pick.target) ?? null : null;
  if ((rule?.use && !use) || ((heal || rule.target) && !target)) { session.lit = null; return; }
  const mode = heal ? (heal.melee ? "next" : "range") : modeOf(session.goal, use);
  const earlier = (session.preview ?? []).slice(0, session.current).reduce((sum, p) => sum + (p?.cost ?? 0), 0);
  const budget = remainingFor(t, ["walk"]) + (session.pick.dash ? tokenSpeed(t, ["walk"]) : 0) - earlier;
  const from = session.current === 0 ? t : startingAt(t, legStart(t, session.legs, session.current), session.legs, session.current);
  const constrain = plannerConstrain(t);
  const t0 = performance.now();
  session.lit = litSquares(from, { goal: mode, use, target, prior: placed, budget, constrain, override: getOverride(t), current: session.current === 0 });
  record("planner.lit", { token: t.uuid, goal: session.goal, mode, squares: session.lit.length, ms: Math.round(performance.now() - t0) });
}

/** The Opportunity Attack warning for the bar (17g.2): names across the legs, and what removed it. */
export function oaWarning() {
  const legs = session?.preview ?? [];
  const names = [...new Set(legs.flatMap(p => p?.oa ?? []).flatMap(o => o.names))];
  const why = legs.find(p => p?.oaWhy)?.oaWhy ?? null;
  return { names, why, text: warningText(names) };
}
