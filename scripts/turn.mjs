/**
 * The turn row on the documents (05 29.3 and 29.4). Kept on the token: flag turn = { combat, round, turn, steps }.
 * Another turn's flag reads as empty, so the row clears at that creature's turn start. The rules are turn-core.mjs.
 */
import { log } from "./diag.mjs";
import { record } from "./movement-log.mjs";
import { activeCombat, isTurnOf, ledger, tokenSpeed, usedThisTurn } from "./tokens.mjs";
import { landed, moveStep, onHitThings, recordRoll, removeStep, setResult, sheetUse, swapThing, takeBack, turnFor, turnSteps } from "./turn-core.mjs";
import { attacksPerAction } from "./abilities-core.mjs";
import { goalById, level2, level3 } from "./goal-tree.mjs";
import { usesFor } from "./goals.mjs";
import { summaryFor } from "./goal-scene.mjs";
import { getPlan } from "./plan-store.mjs";
import { movedLegs } from "./requests.mjs";
import { legCosts } from "./planner-measure.mjs";
import { hitResult } from "./blocks.mjs";
import { tokenOfActor } from "./spells.mjs";
import { session } from "./planner-state.mjs";
import { aimOf } from "./unseen.mjs";
import { setGoal, setGoalCard, setGoalChoice, setGoalTarget, setGoalUse, startPlanning } from "./planner.mjs";

const MODULE_ID = "flight-plan";
const items = t => Array.from(t?.actor?.items ?? []);
const featNames = t => items(t).filter(i => i.type === "feat").map(i => i.name);

/** The creature's steps as the bar shows them: a walked move is done, a deleted path takes its move with it. */
export function turnView(t, combat = activeCombat()) {
  const walked = movedLegs(t).length;
  const planned = getPlan(t)?.legs?.filter(l => l.waypoints?.length).length ?? 0;
  let k = 0;
  const steps = [];
  for (const s of turnFor(t, combat).steps) {
    if (s.kind !== "move") { steps.push(s); continue; }
    if (k < walked) steps.push({ ...s, done: true });
    else if (k < walked + planned) steps.push({ ...s, done: false });
    k++;
  }
  return { steps };
}

/** Feet moved, still planned, and the whole Speed this turn: the budget line's numbers. */
export function turnFeet(t) {
  const plan = getPlan(t);
  const planned = plan ? legCosts(t, plan.legs).reduce((n, c) => n + (c ?? 0), 0) : 0;
  return { moved: usedThisTurn(t), planned, speed: tokenSpeed(t, ["walk"]) + ledger(t).bonus };
}

async function write(t, steps, combat = activeCombat()) {
  if (!combat) return;
  await t.setFlag(MODULE_ID, "turn", { combat: combat.id, round: combat.round, turn: combat.turn, steps });
}

/** A use and a roll of the same thing arrive together: one write at a time, so neither is lost. */
let queue = Promise.resolve();
const inTurn = fn => (queue = queue.then(fn, fn));

/** A thing used from the sheet or a card on the creature's own turn (05f 30.2). */
export const recordSheet = (t, use) => inTurn(async () => {
  const steps = turnView(t).steps;
  const next = sheetUse(steps, use);
  if (next === steps) return;
  await write(t, next);
  record("turn.sheet", { token: t.uuid, name: use.name, who: game.user.name });
});

/**
 * 0.82.0, public api: another module says an Action or Bonus Action was spent on this creature's own turn, with no use on
 * the sheet (usedtp Rage Tracker: extending a Rage). undo takes that mark back. GM only. Answers whether it was marked.
 * @param {TokenDocument} t
 * @param {{name: string, cost: "action"|"bonus", undo?: boolean}} what
 */
export async function markUsed(t, { name, cost, undo = false } = {}) {
  if (!game.user.isGM || !name || !["action", "bonus"].includes(cost) || !isTurnOf(t)) return false;
  if (undo) await inTurn(() => change(t, steps => takeBack(steps, name)));
  else await recordSheet(t, { name, cost });
  return true;
}

/** What an attack with this item can do on a hit. */
function thingsFor(t, item) {
  const use = usesFor(t, "attack").find(u => u.id === item?.id) ?? usesFor(t, "baAttack").find(u => u.id === item?.id);
  const sys = item?.system ?? {};
  const ability = sys.abilityMod ?? (use?.melee ? "str" : "dex");
  const has = key => !!(sys.properties?.has?.(key) ?? sys.properties?.includes?.(key));
  return onHitThings({
    weapon: {
      name: item?.name, mastery: sys.mastery, baseItem: sys.type?.baseItem, type: sys.type?.value,
      melee: use?.melee, ranged: use?.ranged && !use?.melee, light: use?.light, unarmed: use?.unarmed, finesse: has("fin"),
      mod: t.actor?.system?.abilities?.[ability]?.mod ?? 0
    },
    known: t.actor?.system?.traits?.weaponProf?.mastery?.value ?? [],
    features: featNames(t)
  });
}

/** Which of the turn's costs the goal takes. */
function costOf(t, s) {
  const card = s.pick?.card;
  if (card) {
    const when = level3(s.goal, s.choice, summaryFor(t)).find(r => r.name === card)?.when;
    if (when) return when === "Bonus Action" ? "bonus" : when === "Reaction" ? "reaction" : "action";
  }
  if (s.goal === "baAttack") return "bonus";
  if (s.goal === "special") return level2("special", summaryFor(t)).find(c => c.id === s.choice)?.when === "Bonus Action" ? "bonus" : "action";
  if (s.goal === "retreat") return ["disengageMove", "disengageDash", "dash"].includes(s.choice) ? "action" : "none";
  return !s.goal || ["movement", "teleport", "mount", "dismount", "prone", "standUp"].includes(s.goal) ? "none" : "action";
}

/** An applied (or otherwise finished) goal becomes steps. Only on the creature's own turn. */
export async function recordGoal(s, { ready = false } = {}) {
  const t = s.tokenDoc;
  const combat = activeCombat();
  if (!combat || !isTurnOf(t)) return;
  const pick = s.pick ?? {};
  const use = pick.use ? usesFor(t, s.goal, s.choice).find(u => u.id === pick.use) : null;
  const target = pick.target ? t.parent?.tokens.get(pick.target) : null;
  const item = use ? items(t).find(i => i.id === use.id) : null;
  const legs = s.legs.filter(l => l.waypoints.length);
  const moves = legCosts(t, legs).map(c => ({ feet: c ?? 0 })).filter(m => m.feet > 0);
  if (!s.goal && !moves.length) return;
  // 29.2 Nick: the second Light weapon attack takes no Bonus Action.
  const nick = s.goal === "baAttack" && /\(Nick\)/.test(level2("baAttack", summaryFor(t)).find(r => r.id === s.choice)?.label ?? "");
  const attack = s.goal === "attack" && !ready;
  const add = {
    goal: s.goal, goalLabel: goalById(s.goal)?.label ?? null, use: use?.name ?? pick.card ?? (s.goal === "special" ? s.choice : null), useId: use?.id ?? null,
    target: pick.target ?? null, targetName: target?.name ?? null, targetAt: target ? { x: target._source.x, y: target._source.y } : null,
    choice: s.choice ?? null, card: pick.card ?? null, editing: s.editing ?? null, ready, nick,
    n: attack ? attacksPerAction({ features: featNames(t) }, item) : 1,
    cost: nick ? "none" : costOf(t, s), light: !!use?.light, reach: use?.reach ?? 5,
    range: use ? Math.max(use.reach ?? 0, use.long ?? use.normal ?? 0) || 5 : 5,
    things: (attack || s.goal === "baAttack") && item ? thingsFor(t, item) : [], moves,
    unseen: aimOf(t, s)?.kind === "square" ? s.unseen.guess : null
  };
  await write(t, turnSteps(turnView(t, combat).steps, add), combat);
  record("turn.step", { token: t.uuid, goal: s.goal, who: game.user.name });
}

/** A step still to do, pressed: its goal again with the picks kept. False for a step that opens nothing. */
export async function openStep(t, id) {
  const step = turnView(t).steps.find(s => s.id === id);
  if (!step || step.done || step.kind === "ifHit") return false;
  const { renderPanel } = await import("./panel-state.mjs");
  startPlanning(t, () => renderPanel());
  if (step.goal) {
    setGoal(step.goal);
    session.editing = step.id;
    // The setters toggle: what is picked already stays picked.
    if (step.choice && session.choice !== step.choice) setGoalChoice(step.choice);
    if (step.card && session.pick.card !== step.card) setGoalCard(step.card);
    if (step.useId && session.pick.use !== step.useId) setGoalUse(step.useId);
    if (step.target && session.pick.target !== step.target) setGoalTarget(step.target);
  }
  await renderPanel();
  return true;
}

async function change(t, fn) {
  const steps = turnView(t).steps;
  const next = fn(steps);
  if (next !== steps) await write(t, next);
}

export const removeFromTurn = (t, id) => change(t, steps => removeStep(steps, id));
export const answerHit = (t, id, hit) => change(t, steps => setResult(steps, id, hit));
export const swapInTurn = (t, id, key) => change(t, steps => swapThing(steps, id, key));

/** Drag and drop. Returns the line to show when a rule refuses it. */
export async function moveInTurn(t, id, index) {
  const { steps, error } = moveStep(turnView(t).steps, id, index);
  if (!error) await write(t, steps);
  return error;
}

/** dnd5e.rollAttackV2, in the roller's browser: the roll goes on the next attack of the row. */
export function onTurnRoll(rolls, data) {
  // 0.71.0: read the targets now, before the queue: Flight Plan releases the targets it set on this same hook (creatures.mjs).
  const targets = Array.from(game.user.targets ?? [], x => x.document ?? x);
  return inTurn(() => rollOnTurn(rolls, data, targets));
}

async function rollOnTurn(rolls, data, targets) {
  const activity = data?.subject;
  const t = activity?.actor ? tokenOfActor(activity.actor) : null;
  if (!t?.isOwner || !isTurnOf(t)) return;
  const steps = turnView(t).steps;
  if (!steps.length) return;
  const one = targets.length === 1 ? targets[0] : null;
  const item = activity.item;
  const next = recordRoll(steps, {
    useId: item?.id, hit: one ? hitResult(rolls?.[0]) : null, things: item ? thingsFor(t, item) : [],
    target: one?.id ?? null, targetName: one?.name ?? null
  });
  if (next !== steps) await write(t, next);
}

/** The creature whose turn it is, when its row waits for something on the map. The active GM writes. */
async function lands(what) {
  const combat = activeCombat();
  const t = combat?.combatant?.token;
  if (!game.user.isActiveGM || !t) return;
  const steps = turnView(t, combat).steps;
  const next = landed(steps, what);
  if (next.some((s, i) => s.done !== steps[i].done)) await write(t, next, combat);
}

export function onTurnEffect(effect) {
  const actor = effect?.parent?.documentName === "Item" ? effect.parent.actor : effect?.parent;
  const on = canvas?.scene?.tokens.find(x => x.actor === actor || (actor?.uuid && x.actor?.uuid === actor.uuid))?.id ?? null;
  if (!on) return;
  return log().guard("turn effect", () => lands({ on, status: Array.from(effect.statuses ?? []), effect: effect.name }));
}

export function onTurnMoved(doc, changes) {
  if (!("x" in changes) && !("y" in changes)) return;
  return log().guard("turn moved", () => lands({ moved: doc.id }));
}

/** The row's own hooks: main.mjs registers them, and so does a dry run, with the branch's code. */
export function registerTurnHooks(redraw) {
  const hook = (name, fn) => Hooks.on(name, (...args) => log().guard(name, () => fn(...args), { notify: false }));
  hook("dnd5e.rollAttackV2", onTurnRoll);
  hook("createActiveEffect", async effect => { await onTurnEffect(effect); await redraw(); });
  hook("deleteActiveEffect", () => redraw());
  hook("updateToken", onTurnMoved);
}
