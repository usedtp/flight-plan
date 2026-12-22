/**
 * "You can still" and the coaching hints on the documents (05f 30.1 to 30.5): the settings, what is left this turn, the
 * sheet uses that count, the hints a player has learned, the end-turn box and the GM's Legendary Action rows.
 * The rules are coach-core.mjs.
 */
import { log } from "./diag.mjs";
import { MODULE_ID } from "./movement-log.mjs";
import { activeCombat, betweenTurns, isTurnOf, tokenSpeed } from "./tokens.mjs";
import { reactionUsed } from "./reaction.mjs";
import { attacksPerAction } from "./abilities-core.mjs";
import { tokenOfActor } from "./spells.mjs";
import { summaryFor } from "./goal-scene.mjs";
import { turnFeet, turnView, recordSheet } from "./turn.mjs";
import { getPlan } from "./plan-store.mjs";
import { barTree } from "./most-used.mjs";
import {
  endBoxNeeded, endBoxText, endRows, grantOf, hintShown, itemRowFor, learn, learnCombat, leftOf, legendaryRows, stillTree
} from "./coach-core.mjs";

const items = actor => Array.from(actor?.items ?? []);
const featNames = actor => items(actor).filter(i => i.type === "feat").map(i => i.name);

/* ---- settings ---- */

const WHEN = { waiting: "Only while others take their turns", timer: "While waiting, and the first seconds of their own turn", always: "Always" };
const END = { off: "Never", planned: "When they planned before their turn", always: "Always" };
const FADE = { uses: "After their own uses", combats: "After combats", perPlayer: "Set per player", usesOverride: "After own uses, with a per-player override", never: "Never fade", off: "No hints" };
const REASONS = { always: "Always", ownTurn: "While waiting and on their own turn, fading after their own uses", hints: "Like the other hints" };
const USER_MODES = ["Auto", "Full", "Off"];

const setting = (key, fallback) => { try { return game.settings.get(MODULE_ID, key) ?? fallback; } catch { return fallback; } };

export function registerCoachSettings(rerender) {
  const add = (key, data) => game.settings.register(MODULE_ID, key, { scope: "world", config: true, onChange: () => rerender(), ...data });
  add("coachWhen", { name: "When hints show (coaching)", hint: "The 'not used yet' marks and other hints.", type: String, default: "waiting", choices: WHEN });
  add("coachTimer", { name: "Hint seconds on their own turn", hint: "Only used with 'first seconds of their own turn'.", type: Number, default: 30 });
  add("coachEndBox", { name: "Ask before a player ends their turn with something left", type: String, default: "off", choices: END });
  add("coachFade", { name: "When hints fade", type: String, default: "uses", choices: FADE });
  add("coachFadeCount", { name: "Uses or combats before a hint fades", type: Number, default: 3 });
  add("coachReasons", { name: "Target reasons for players", hint: "Why a creature is worth targeting, on its row (Sneak Attack, a weakness, your Hex).", type: String, default: "always", choices: REASONS });
  add("coachUsers", { name: "Coaching per player", config: false, type: Object, default: {} });
  // 05f 30.15, 30.16 (npc.mjs): the GM's NPC suggestion, and the style the GM picked for each kind of NPC.
  add("npcSuggest", { name: "NPC suggestions on the GM bar", hint: "On an NPC's turn, mark a suggested goal and target with the reason from its stat block.", type: Boolean, default: true });
  add("npcStyles", { name: "NPC styles", config: false, type: Object, default: {} });
  const Base = globalThis.foundry?.applications?.api?.ApplicationV2;
  if (Base) {
    class CoachingMenu extends Base {
      async render() { await openPlayerCoaching(); return this; }
    }
    game.settings.registerMenu(MODULE_ID, "coachingPerPlayer", {
      name: "Coaching per player", label: "Set per player", hint: "Used by 'Set per player' and the per-player override.",
      icon: "fa-solid fa-graduation-cap", type: CoachingMenu, restricted: true
    });
  }
}

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

export async function openPlayerCoaching() {
  const users = game.users.filter(u => !u.isGM);
  const now = setting("coachUsers", {});
  const rows = users.map(u => `<div class="form-group"><label>${esc(u.name)}</label><select name="${u.id}">`
    + USER_MODES.map(m => `<option${(now[u.id] ?? "Auto") === m ? " selected" : ""}>${m}</option>`).join("") + "</select></div>").join("");
  const picked = await foundry.applications.api.DialogV2.wait({
    window: { title: "Coaching per player" }, content: rows || "<p>No players.</p>",
    buttons: [{ action: "save", label: "Save", default: true, callback: (_e, button) => Object.fromEntries(users.map(u => [u.id, button.form.elements[u.id].value])) }],
    rejectClose: false
  });
  if (picked && typeof picked === "object") await game.settings.set(MODULE_ID, "coachUsers", picked);
}

/* ---- what is left ---- */

const hasted = actor => !!actor?.statuses?.has?.("hasted") || Array.from(actor?.appliedEffects ?? []).some(e => !e.disabled && /^haste/i.test(e.name ?? ""));

/** The features that give a resource back and still have a use (05f 30.2). */
export function grantsOf(actor) {
  return items(actor).flatMap(i => {
    const g = i.type === "feat" ? grantOf(i.name) : null;
    if (!g?.gives.action) return [];
    const max = Number(i.system?.uses?.max) || 0;
    const uses = max ? Math.max(0, max - Number(i.system.uses.spent ?? 0)) : null;
    return uses === 0 ? [] : [{ name: i.name, label: g.label, gives: g.gives, uses }];
  });
}

/** What this creature has left, only on its own turn; off it, nothing is used. */
export function coachLeft(t, combat = activeCombat()) {
  // 0.79.0: between its turns a monster with Legendary Actions has only those and its Reaction (MM 2024 "Legendary Actions").
  if (t && combat && !isTurnOf(t) && betweenTurns(t, combat)) {
    const legact = t.actor.system.resources.legact;
    return { used: true, action: false, bonus: false, reaction: !reactionUsed(t), legendary: Math.max(0, Number(legact.max) - (Number(legact.spent) || 0)), feet: 0, attacks: 0 };
  }
  if (!t || !combat || !isTurnOf(t)) return { used: false, action: true, bonus: true, reaction: true, feet: 0, attacks: 0 };
  const { steps } = turnView(t, combat);
  const feet = turnFeet(t);
  return leftOf({
    steps, uses: steps.filter(s => s.sheet).map(s => s.label), speed: feet.speed, base: tokenSpeed(t, ["walk"]),
    moved: feet.moved, planned: feet.planned, reaction: !!reactionUsed(t), hasted: hasted(t.actor)
  });
}

/* ---- hints ---- */

const turnStarts = new Map(); // combat:round:turn -> time
const planned = new Map(); // token id -> it had a saved plan when its turn started
const turnKey = c => (c ? `${c.id}.${c.round}.${c.turn}` : null);
const safeKey = k => String(k).replaceAll(".", "_");

const learnedFor = actor => game.user.getFlag?.(MODULE_ID, "coachLearned")?.[actor?.id] ?? {};
async function saveLearned(actor, next) {
  if (next !== learnedFor(actor)) await game.user.setFlag(MODULE_ID, "coachLearned", { [actor.id]: next });
}

export function hintState(t, combat = activeCombat()) {
  return {
    when: setting("coachWhen", "waiting"), timer: setting("coachTimer", 30), fade: setting("coachFade", "uses"),
    fadeCount: setting("coachFadeCount", 3), userMode: setting("coachUsers", {})[game.user.id] ?? "Auto",
    ownTurn: !!combat && isTurnOf(t), turnStart: turnStarts.get(turnKey(combat)) ?? Date.now(), combat: combat?.id ?? null,
    learned: learnedFor(t.actor)
  };
}

/** The goals that show "not used yet": a free Action or Bonus Action spell or item row whose hint is still on. Never the GM. */
export function hintedGoals(t, summary, left, tree) {
  if (game.user.isGM) return new Set();
  const state = hintState(t);
  const free = left.used ? left : { ...left, action: true, bonus: true, reaction: true };
  const out = new Set();
  let learned = state.learned;
  for (const g of tree.groups.flatMap(x => x.goals)) {
    if (g.grant) continue;
    const row = itemRowFor(g.id, summary, free);
    if (!row) continue;
    const key = safeKey(`row:${row.name ?? row.label}`);
    if (!hintShown(key, { ...state, learned })) continue;
    out.add(g.id);
    if (state.fade === "combats") learned = learnCombat(learned, key, state.combat);
  }
  if (learned !== state.learned) log().guard("coach seen", () => saveLearned(t.actor, learned));
  return out;
}

/** The bar's level 1 for this creature: what can still be done, the heading and the marked goals. */
export function coachView(t, summary) {
  if (!t.actor) return { tree: { concentration: null, groups: [] }, left: null, hinted: new Set() };
  summary.grants = grantsOf(t.actor);
  const left = coachLeft(t);
  const tree = stillTree(barTree(t.actor, summary), left, summary);
  return { tree, left, hinted: hintedGoals(t, summary, left, tree) };
}

/** 05f 30.14: a use against a creature whose row showed a reason. Counts although the line was on screen, once per turn. */
export async function learnReasons(actor, keys) {
  const combat = activeCombat();
  if (!combat || game.user.isGM || !keys.length) return;
  let learned = learnedFor(actor);
  for (const key of keys.map(safeKey)) learned = learn(learned, key, { turn: turnKey(combat) });
  await saveLearned(actor, learned);
}

/* ---- sheet uses ---- */

const COSTS = { action: "action", bonus: "bonus", reaction: "reaction" };
let wentBack = null; // the turn where the player went back from the end box

/** A use of these things by the player: each counts when its hint was not on screen (05f 30.4). */
export async function learnHints(actor, keys) {
  const t = tokenOfActor(actor);
  const combat = activeCombat();
  if (!t || !combat || game.user.isGM) return;
  const state = hintState(t, combat);
  let learned = state.learned;
  for (const key of keys.map(safeKey)) learned = learn(learned, key, { shown: hintShown(key, { ...state, learned }), turn: turnKey(combat) });
  await saveLearned(actor, learned);
}

/** dnd5e.postUseActivity, in the browser of whoever used it: a thing used on its own turn joins the turn row. */
export async function onSheetUse(activity) {
  const item = activity?.item;
  const t = item && activity.actor ? tokenOfActor(activity.actor) : null;
  const combat = activeCombat();
  if (!t?.isOwner || !combat || !isTurnOf(t)) return;
  const grant = grantOf(item.name);
  const cost = COSTS[activity.activation?.type] ?? (grant ? "none" : null);
  if (!cost) return;
  const attack = item.type === "weapon" && activity.type === "attack";
  await recordSheet(t, { name: item.name, useId: item.id, cost, attack, n: attack ? attacksPerAction({ features: featNames(t.actor) }, item) : 1 });
  if (game.user.isGM) return;
  const state = hintState(t, combat);
  let learned = state.learned;
  const key = safeKey(`row:${item.name}`);
  learned = learn(learned, key, { shown: hintShown(key, state), turn: turnKey(combat) });
  if (wentBack === turnKey(combat) && cost !== "none") learned = learn(learned, "endbox", { shown: false, turn: turnKey(combat) });
  await saveLearned(t.actor, learned);
}

/* ---- the end-turn box ---- */

let endOk = null; // the combat whose turn the player confirmed

/** The rows left, or [] when no box is due. */
export function endBoxFor(t, combat = activeCombat(), { gm = game.user.isGM } = {}) {
  const mode = setting("coachEndBox", "off");
  if (mode === "off" || gm) return [];
  const summary = summaryFor(t);
  const left = coachLeft(t, combat);
  const rows = endRows(summary, left.used ? left : { ...left, action: true, bonus: true });
  const state = { ...hintState(t, combat), when: "always" };
  const had = planned.get(t.id) || turnView(t, combat).steps.length > 0;
  return hintShown("endbox", state) && endBoxNeeded({ mode, planned: had, rows }) ? rows : [];
}

async function ask(combat, rows) {
  const goOn = await foundry.applications.api.DialogV2.wait({
    window: { title: "End your turn?" }, content: `<p>${esc(endBoxText(rows))}</p>`,
    buttons: [{ action: "end", label: "End turn", default: true }, { action: "back", label: "Go back" }], rejectClose: false
  });
  if (goOn !== "end") { wentBack = turnKey(combat); return; }
  endOk = combat.id;
  try { await combat.nextTurn(); } finally { endOk = null; }
}

/** preUpdateCombat: synchronous, so the dialog runs after the update is cancelled. False cancels the turn change. */
export function preEndTurn(combat, changed, userId, { gm = game.user.isGM } = {}) {
  if (userId !== game.user.id || gm || endOk === combat.id) return true;
  if (!("turn" in changed) && !("round" in changed)) return true;
  const t = combat.combatant?.token;
  if (!t?.isOwner) return true;
  const rows = endBoxFor(t, combat, { gm });
  if (!rows.length) return true;
  log().guard("end turn box", () => ask(combat, rows));
  return false;
}

/* ---- the GM's Legendary Action rows ---- */

export function legendaryFor(combat = activeCombat()) {
  if (!game.user.isGM || !combat) return [];
  const npcs = Array.from(combat.combatants ?? [], c => c.token).filter(t => t?.actor).map(t => ({
    name: t.name, tokenId: t.id, isNPC: t.actor.type === "npc", legact: t.actor.system?.resources?.legact,
    incapacitated: !!t.actor.statuses?.has?.("incapacitated") || Number(t.actor.system?.attributes?.hp?.value) <= 0, items: t.actor.items
  }));
  return legendaryRows(npcs, combat.combatant?.token?.id ?? null);
}

/** main.mjs registers these, and so does a dry run, with the branch's code. */
export function registerCoachHooks(redraw) {
  const hook = (name, fn) => Hooks.on(name, (...args) => log().guard(name, () => fn(...args), { notify: false }));
  hook("dnd5e.postUseActivity", async activity => { await onSheetUse(activity); await redraw(); });
  hook("combatTurnChange", combat => {
    const t = combat?.combatant?.token;
    turnStarts.set(turnKey(combat), Date.now());
    if (t?.id) planned.set(t.id, !!getPlan(t));
  });
  Hooks.on("preUpdateCombat", (...args) => {
    try { return preEndTurn(args[0], args[1], args[3]); } catch (err) { log().error("end turn box", err); return true; }
  });
}
