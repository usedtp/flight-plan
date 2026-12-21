/** The goal picks on the bar (17i, 05b 18): each changes the session, then redraws. */
import { record } from "./movement-log.mjs";
import { teleportsOf } from "./teleport.mjs";
import { avoidFor } from "./avoid.mjs";
import { litGoal } from "./goal-core.mjs";
import { usesFor } from "./goals.mjs";
import { RETREAT_TOGGLES, retreatChoice, WHEN_DEFAULT } from "./goal-tree.mjs";
import { aoePick, freshAoe } from "./aoe.mjs";
import { freshHinder, isHinder } from "./hinder.mjs";
import { freshAssist, isAssist } from "./help.mjs";
import { freshAway } from "./away.mjs";
import { freshExplore } from "./explore.mjs";
import { MOVE_ACTIONS, session } from "./planner-state.mjs";
import { SPELL_GOALS } from "./planner-view.mjs";
import { redraw } from "./planner-draw.mjs";
import { focusedCreature, targetOnly, untargetOne } from "./fp-targets.mjs";
import { targetsFor } from "./goals.mjs";
import { firstGuess, focusedUnseen, squareUses } from "./unseen.mjs";
import { canSee } from "./sight.mjs";

/* ---- 17i goals with lit squares (0.26.0) ---- */

/** Start a goal on the open planner. Picks from an earlier goal are dropped. */
export function setGoal(id) {
  if (!session) return;
  session.goal = id ?? null;
  session.choice = null; // level 2 (05b 18.0)
  session.aoe = freshAoe();
  session.hinder = freshHinder();
  session.assist = freshAssist();
  session.away = freshAway();
  session.explore = freshExplore();
  session.when = WHEN_DEFAULT; session.trigger = null;
  session.pick = { use: null, target: null, dash: false, card: null }; // card: the level 3 spell or item picked (B60 builds on it)
  const all = litGoal(id)?.use ? usesFor(session.tokenDoc, id) : [];
  const uses = focusedUnseen(session.tokenDoc) ? squareUses(session.tokenDoc, all) : all;
  if (uses.length === 1) session.pick.use = uses[0].id;
  if (litGoal(id)?.target) session.pick.target = focusTarget(id);
  // 05f 30.12: the goal is about a creature out of sight: no creature is picked, a square is.
  const gone = focusedUnseen(session.tokenDoc);
  session.unseen = gone ? { target: gone.target.id, guess: firstGuess(session.tokenDoc, gone.target) } : null;
  if (gone) session.pick.target = null;
  session.litKey = "";
  // 05b 18.7: Disengage, Dash and the Fey steed's Teleport are goals of their own: they set how the path is travelled.
  const how = { disengage: "disengageMove", dash: "dash", teleport: "teleport" }[session.goal];
  if (how) applyHow(session.goal, how);
  record("planner.goal", { token: session.tokenDoc.uuid, goal: session.goal });
  redraw(); session.onChange?.();
}

/** The creature picked from the list, when this goal can be about it. */
function focusTarget(goal) {
  const id = focusedCreature();
  return id && targetsFor(session.tokenDoc, goal).some(t => t.id === id) ? id : null;
}

/** With row: the weapon or spell. Target row: the creature. Dash: lit squares within movement plus a Dash. */
export function setGoalUse(id) { return pickGoal({ use: session?.pick.use === id ? null : id }); }

/**
 * Target row: the creature. 0.70.0: in Attack and Bonus Action attack the press also targets it in Foundry (only it), so the
 * roll on the sheet goes at it; a second press unpicks it and drops that target. A creature the GM's NPC can't see gets no
 * target mark (a mark shows to every user): its square is attacked instead (05f 30.12).
 */
export function setGoalTarget(id) {
  if (!session) return;
  const next = session.pick.target === id ? null : id;
  pickGoal({ target: next });
  if (litGoal(session.goal)?.target !== "enemy") return;
  if (!next) untargetOne(session.tokenDoc.parent?.tokens.get(id) ?? null);
  else { const token = rollTarget(session); if (token) targetOnly(token); }
}

/** 0.70.0: the creature an attack goal's roll goes at (Target row pick, seen), or null. Apply keeps it targeted until the roll. */
export function rollTarget(s) {
  if (litGoal(s?.goal)?.target !== "enemy" || !s.pick?.target || s.unseen) return null;
  return s.tokenDoc.parent?.tokens.get(s.pick.target) ?? null;
}
export function toggleGoalDash() { return pickGoal({ dash: !session?.pick.dash }); }

/** Level 2 (Single target, Multiple target, AoE, ...): one picked; a new one drops the level 3 pick. */
export function setGoalChoice(id) {
  if (!session) return;
  if (session.goal === "retreat" && RETREAT_TOGGLES.includes(id)) {
    const on = { disengage: ["disengageMove", "disengageDash"].includes(session.choice), dash: ["dash", "disengageDash"].includes(session.choice) };
    const key = id === "dash" ? "dash" : "disengage";
    on[key] = !on[key];
    return chooseGoal(retreatChoice(on));
  }
  return chooseGoal(session.choice === id ? null : id);
}

/** The fold line: the goal again from level 2, everything below it cleared (05 22.7). */
export function reopenGoal() {
  if (!session?.goal) return;
  chooseGoal(null);
}

function chooseGoal(id) {
  session.choice = id;
  session.pick.card = null;
  session.when = WHEN_DEFAULT; session.trigger = null;
  if (isHinder(session.goal) || isAssist(session.goal)) session.pick.target = null;
  if (id === null) session.pick.target = null;
  if (session.goal === "protect") session.pick.target = session.choice; // the ally is the level 2 choice
  if (SPELL_GOALS.includes(session.goal)) session.pick.target = null;
  // 0.48.0: a Bonus Action attack's weapons follow its pick (Martial Arts or a second Light weapon); one weapon is picked for you.
  if (session.goal === "baAttack") {
    const all = usesFor(session.tokenDoc, "baAttack", id);
    const uses = session.unseen && !session.unseen.npc ? squareUses(session.tokenDoc, all) : all;
    session.pick.use = uses.length === 1 ? uses[0].id : uses.some(u => u.id === session.pick.use) ? session.pick.use : null;
  }
  session.assist = freshAssist();
  session.aoe = freshAoe();
  session.hinder = freshHinder();
  session.away = freshAway();
  session.explore = freshExplore();
  if (isHow(session.goal)) applyHow(session.goal, session.choice);
  record("planner.goalChoice", { token: session.tokenDoc.uuid, goal: session.goal, choice: session.choice });
  redraw(); session.onChange?.();
}

/** Goals whose level 2 is a how (05b 18.5): it sets how the next points are travelled. */
const isHow = goal => goal === "movement" || goal === "hazard" || goal === "retreat" || goal === "sneakAway";

function applyHow(goal, how) {
  const move = { walk: "", climb: "climb", swim: "swim", crawl: "crawl", longjump: "longjump", highjump: "highjump", fly: "fly", burrow: "burrow" };
  const trait = how === "teleport" ? teleportsOf(session.tokenDoc)[0] : null;
  const action = trait ? `tp:${trait.id}` : move[how] ?? "";
  session.jump = { longjump: "long", highjump: "high" }[action] ?? null;
  session.teleport = trait ? { id: trait.id, name: trait.name, range: trait.range } : null;
  session.action = trait ? "blink" : session.jump ? "jump" : MOVE_ACTIONS[action] ? action : null;
  session.elevation = null;
  session.pick.dash = how === "dash" || how === "disengageDash";
  const disengage = ["disengageMove", "disengageDash", "both", "disengage"].includes(how);
  session.avoid = disengage ? avoidFor(session.tokenDoc).find(a => a.id === "disengage") ?? null : null;
}

/** A press on a spot or button of a Get away or Stay safe goal. */
export function setAway(spot) {
  if (!session) return;
  session.away.spot = Number(spot);
  record("planner.away", { token: session.tokenDoc.uuid, goal: session.goal, spot: session.away.spot });
  redraw(); session.onChange?.();
}

/** A press on a creature or spot of Search, Study, Utilize or Influence (05b 18.6). */
export function setExplore(kind, value) {
  if (!session) return;
  if (kind === "who") session.explore = freshExplore();
  session.explore[kind] = kind === "spot" ? Number(value) : value;
  record("planner.explore", { token: session.tokenDoc.uuid, goal: session.goal, kind, value });
  redraw(); session.onChange?.();
}

/** Level 3 card (a spell or item): one picked. */
export function setGoalCard(name) {
  if (!session) return;
  session.when = WHEN_DEFAULT; session.trigger = null;
  session.explore = freshExplore();
  session.aoe = freshAoe();
  session.assist = freshAssist();
  if (SPELL_GOALS.includes(session.goal)) session.pick.target = null;
  return pickGoal({ card: session.pick.card === name ? null : name });
}

/** 05 23.1: the When card and its Trigger card. */
export function setWhen(id) {
  if (!session) return;
  session.when = id;
  session.trigger = null;
  record("planner.when", { token: session.tokenDoc.uuid, when: id });
  redraw(); session.onChange?.();
}

export function setTrigger(type) {
  if (!session) return;
  session.trigger = { type, text: session.trigger?.text ?? "" };
  record("planner.trigger", { token: session.tokenDoc.uuid, type });
  redraw(); session.onChange?.();
}

/** Typing: no redraw, so the box keeps the focus. */
export function setTriggerText(text) {
  if (session) session.trigger = { type: "text", text: String(text ?? "").slice(0, 120) };
}

/** A press in the AoE card (05b 18.2). */
export function setAoe(kind, value) {
  if (!session) return;
  aoePick(session.aoe, kind, value);
  record("planner.aoe", { token: session.tokenDoc.uuid, kind, value: value ?? null });
  redraw(); session.onChange?.();
}

/** A press in the Grapple or Shove cards (05b 18.3): who, after, spot. */
export function setHinder(kind, value) {
  if (!session) return;
  if (kind === "who") { session.hinder = freshHinder(); return pickGoal({ target: value }); }
  session.hinder[kind] = kind === "spot" ? Number(value) : value;
  if (kind === "after") session.hinder.spot = null;
  record("planner.hinder", { token: session.tokenDoc.uuid, kind, value });
  redraw(); session.onChange?.();
}

/** A press in the Help, Protect or Summon cards (05b 18.4): ally, enemy, spot. */
export function setAssist(kind, value) {
  if (!session) return;
  if (kind === "ally") { session.assist = freshAssist(); return pickGoal({ target: value }); }
  session.assist[kind] = kind === "spot" ? Number(value) : value;
  if (kind === "enemy") session.assist.spot = null;
  record("planner.assist", { token: session.tokenDoc.uuid, kind, value });
  redraw(); session.onChange?.();
}

function pickGoal(change) {
  if (!session) return;
  Object.assign(session.pick, change);
  if ("target" in change) npcUnseen(change.target);
  record("planner.goalPick", { token: session.tokenDoc.uuid, goal: session.goal, ...session.pick });
  redraw(); session.onChange?.();
}

/** 05f 30.12: the GM's NPC picks a character it can't see: the same square attack, first guess its square. */
function npcUnseen(id) {
  if (session.unseen && !session.unseen.npc) return;
  const t = session.tokenDoc;
  const target = id ? t.parent?.tokens.get(id) : null;
  const gone = game.user.isGM && t.actor?.type === "npc" && target?.actor?.type === "character" && canSee(t, target) === false;
  session.unseen = gone ? { target: id, guess: firstGuess(t, target), npc: true } : null;
}

/** A press on a creature in the Targets card. */
export function setSight(id) {
  if (!session) return;
  pickGoal({ target: session.pick.target === id ? null : id });
}
