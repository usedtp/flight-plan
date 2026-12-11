/**
 * The Flight Plan bar at the bottom of the screen.
 * Player: Plan path (click the map), New leg, Execute / Run on my turn, Stand up, report.
 * GM: movement left for the current combatant, Dash, +5, -5, Run their plan.
 */
import { log } from "./diag.mjs";
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { standUpCost } from "./geometry.mjs";
import { activeCombat, extraMoveOf, inCombat, isTurnOf, label, ledger, remainingFor, speedFor, speeds, actionsOf, tokenSpeed, updateLedger, usedThisTurn } from "./tokens.mjs";
import { dismiss, isDismissed, restore } from "./dismiss.mjs";
import { companionInfo, companionsOn, gmRuns } from "./companion-core.mjs";
import { clearPlan, getPlan, savePlan, setArmed, submit } from "./plan.mjs";
import { changeElevation, clearAll, isPlanning, legCosts, MOVE_ACTIONS, newLeg, nextElevation, nextLeg, plannedProne, session, setAction, setProne, startPlanning, stopPlanning, summary, undoPoint, setPoint, endSquare, bringable, openBringMenu, placing, howChoices, howNow, oaWarning, openNote, setAvoid, setAoe, setHinder, setAssist, setGoal, setGoalUse, setGoalTarget, toggleGoalDash, goalState, setSight, reopenGoal, setWhen, setTrigger, setTriggerText } from "./planner.mjs";
import { litText } from "./goals.mjs";
import { DASH_GOALS } from "./goal-core.mjs";
import { avoidFor } from "./avoid.mjs";
import { openTeleportMenu } from "./teleport.mjs";
import { constraintText } from "./constraints.mjs";
import { openCompelMenu } from "./compel.mjs";
import { postCheckCard } from "./checks.mjs";
import { openReport } from "./report.mjs";
import { askBeyond } from "./walls.mjs";
import { addTitleDrag, applyPos, resetPos } from "./drag.mjs";
import { isDisengaged, requestDisengage } from "./disengage.mjs";
import { movedLegs, requestBack, requestExtraMovement, undoLastLeg } from "./requests.mjs";
import { reactionUsed, toggleReaction, trackingOn } from "./reaction.mjs";
import { askAllow, describeOverride, getOverride, openOverrideMenu } from "./override.mjs";
import { cantOpportunityAttack, effectsOn, openEffectsMenu } from "./blocks.mjs";
import { openForcedMenu, openSwapMenu } from "./forced.mjs";
import { holdBar } from "./hold-bar.mjs";
import { holdText } from "./grapple.mjs";
import { cantJump, isAthlete, jumpingOn, limitText, openJumpMultiplier } from "./jump.mjs";
import { isHalted } from "./strikes.mjs";
import { NO_CLIMB_CHECK } from "./movement-traits.mjs";
import { dashButton, featureMovesOn, hasted, onRetreat, playerDashButton, retreating } from "./spells.mjs";
import { allMessages, answerWaiting, getRequest, needsApproval, takeBack, waitingByToken, waitingList } from "./approval.mjs";
import { openCompanionMenu, switchTo } from "./companions.mjs";
import { layoutBar, pickerRows } from "./layout.mjs";
import { goalById, goalItems, GROUPS, level2, level3, readyAllowed, readyWarnings, stepsFor, whenOpen, whenRows, RETREAT_TOGGLES } from "./goal-tree.mjs";
import { barOpened, barTree } from "./most-used.mjs";
import { summaryFor } from "./goal-scene.mjs";
import { accepts, controlOf, dismountBlock, dismountNow, influenceNow, influenceWait, mountBlock, mountDashNow, mountNow, mountOf, mountText, mountsOn, openAcceptMenu, rideable, ridersOf } from "./mounts.mjs";
import { mountCost } from "./mounts-core.mjs";
import { dismountHere, lastPoint, mountable, mountHere, setAway, setExplore, setGoalCard, setGoalChoice } from "./planner.mjs";
import { requestEscape as askEscape } from "./grapple.mjs";
import { requestUrge } from "./explore.mjs";
import { openExtraMenu, readyOf, requestReadied, skipExtra } from "./extra.mjs";
import { triggerWords } from "./ready-core.mjs";
import { costOfHide, endHiding, hiddenState, hideOn, isHidden, requestHide } from "./hide.mjs";
import { acceptProposal, declineProposal, getProposal, plansAsProposal, sendProposal, takeProposalForEdit, withdrawProposal } from "./proposals.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
let el = null;

function enabled() {
  try { return game.settings.get(MODULE_ID, "enabled"); } catch { return false; }
}

/** "Walk 10 / Fly 30": what is left for each Speed the creature has. */
function speedsLeft(t) {
  const l = ledger(t);
  const used = usedThisTurn(t);
  const own = Object.keys(MOVE_ACTIONS).filter(a => !["crawl", "jump"].includes(a) && (a === "walk" || Number(speeds(t.actor)[a]) > 0));
  if (own.length < 2) return "";
  return own.map(a => `${MOVE_ACTIONS[a]} ${l.ended ? 0 : Math.max(0, tokenSpeed(t, [a]) + l.bonus - l.extra - used)}`).join(" / ");
}

/** A rider the user switched to, so the bar stays on it instead of its controlled mount. */
let showRider = null;

/** Which token the bar is about: on a rider's turn, its controlled mount. */
function subject() {
  const t = chosen();
  const mount = t ? mountOf(t) : null;
  return mount && showRider !== t.id && controlOf(mount) === "controlled" && mount.isOwner && isTurnOf(mount) ? mount : t;
}

function chosen() {
  if (!canvas?.scene || !activeCombat()) return null;
  if (game.user.isGM) {
    // The selected combatant token, else whoever's turn it is.
    const sel = canvas.tokens?.controlled?.map(o => o.document).find(t => inCombat(t));
    if (sel) return sel;
    const c = activeCombat();
    return c.combatant?.token && c.combatant.token.parent?.id === canvas.scene.id ? c.combatant.token : null;
  }
  const owned = canvas.scene.tokens.filter(t => t.isOwner && inCombat(t));
  const controlled = owned.find(t => t.object?.controlled);
  // The character before the companion that shares its turn.
  return controlled ?? owned.find(t => isTurnOf(t) && !companionInfo(t)) ?? owned.find(t => isTurnOf(t)) ?? owned[0] ?? null;
}

/** Open menus stay open across redraws (17b.4). */
const menus = { fix: false, more: false };
const TOGGLES = {
  fix: ["fa-solid fa-screwdriver-wrench", "Fix", "Speed, position and setup fixes."],
  more: ["fa-solid fa-ellipsis", "More", "Every other button: plan a path, Dash, Disengage, Hide and more."]
};

/** The combat's creatures on this scene, in initiative order, for the picker (17h). */
function pickerEntries() {
  const combat = activeCombat();
  if (!combat || !canvas?.scene) return [];
  const seen = new Set();
  const out = [];
  const waiting = game.user.isGM ? waitingByToken(allMessages()) : null;
  for (const c of Array.from(combat.turns ?? [])) {
    const tok = c.token;
    if (!tok || tok.parent?.id !== canvas.scene.id || seen.has(tok.id)) continue;
    seen.add(tok.id);
    out.push({ id: tok.id, name: tok.name, pc: !!tok.actor?.hasPlayerOwner, owned: !!tok.isOwner, defeated: !!c.isDefeated, turn: c.id === combat.combatant?.id,
      pending: waiting?.get(tok.uuid) ?? 0 });
  }
  return out;
}

/** Picker: the bar becomes about this creature. A path being drawn is saved first; then select and centre on it. */
export async function pickCreature(tokenId) {
  const o = canvas.scene?.tokens.get(tokenId);
  if (!o) return;
  if (isPlanning()) await stopPlanning(true);
  const mount = mountOf(o);
  showRider = mount && controlOf(mount) === "controlled" ? o.id : null;
  switchTo(o);
  if (o.object) canvas.animatePan({ x: o.object.center.x, y: o.object.center.y });
  return renderPanel();
}

/** A goal button: plan with that goal's cards and steps on the bar (05b 18), and its With, Target and Dash rows and lit squares (17i). */
async function startGoal(tokenDoc, goal) {
  startPlanning(tokenDoc, () => renderPanel());
  setGoal(goal);
  record("goal", { token: tokenDoc.uuid, goal, who: game.user.name });
  return renderPanel();
}

/**
 * The goal's cards (05b 18.0): finished levels fold into one line, then level 2 and level 3 as cards. Each card has a
 * blue pill heading; choices are full-width rows (name, then a small grey line 2); one picked choice per level has a
 * yellow outline; magic items have a blue outline; nothing is greyed. The steps follow.
 */
export function goalCards(goal, summary, state) {
  const group = GROUPS.find(g => g.id === goal.group);
  const choices = summary ? level2(goal.id, summary) : [];
  const pickedChoice = choices.find(c => c.id === state?.choice) ?? null;
  // 05 22.7: a level card shows only while it has no pick. Retreat's two toggles keep their card (05 22.4).
  const toggles = goal.id === "retreat" && (!state?.choice || state.choice === "disengageDash" || RETREAT_TOGGLES.includes(state.choice));
  const choiceLabel = state?.choice === "disengageDash" && goal.id === "retreat" ? "Disengage and Dash" : pickedChoice?.label;
  const fold = [group?.label, goal.label, choiceLabel, state?.pick?.card].filter(Boolean).map(esc).join(" › ");
  const isOn = id => id === state?.choice || (state?.choice === "disengageDash" && RETREAT_TOGGLES.includes(id));
  const row = (fp, data, r, on) => `<button type="button" class="fp-opt${on ? " fp-on" : ""}${r.item ? " fp-item" : ""}" data-fp="${fp}" ${data} aria-pressed="${on}">`
    + `<span class="fp-l1">${esc(r.label ?? r.name)}</span>${r.line2 ? `<small class="fp-l2">${esc(r.line2)}</small>` : ""}</button>${on && r.warning ? `<div class="fp-warn">${esc(r.warning)}</div>` : ""}`;
  let cards = "";
  if (choices.length && (!pickedChoice || toggles)) cards += `<div class="fp-card"><span class="fp-pill">${esc(goal.label)}</span>${choices.map(c => row("choice", `data-choice="${esc(c.id)}"`, c, isOn(c.id))).join("")}</div>`;
  if (pickedChoice && goal.id !== "baAttack" && !state?.pick?.card) {
    const rows = level3(goal.id, pickedChoice.id, summary);
    if (rows.length) {
      let when = "";
      const body = rows.map(r => { const head = r.when !== when ? `<div class="fp-when">${esc(r.when)}</div>` : ""; when = r.when; return head + row("card", `data-card="${esc(r.name)}"`, r, r.name === state?.pick?.card); }).join("");
      cards += `<div class="fp-card"><span class="fp-pill">${esc(pickedChoice.label)}</span>${body}</div>`;
    }
  }
  const spell = summary?.spells.find(x => x.name === state?.pick?.card) ?? null;
  if (state?.area) cards += aoeCard(state.area, row);
  if (state?.sight && state.when !== "ready") cards += sightCard(state.sight, row);
  if (state?.hinder) cards += hinderCard(state.hinder, row);
  if (state?.assist) cards += assistCard(state.assist, row);
  if (state?.away) cards += awayCard(state.away, row);
  if (state?.explore) cards += exploreCard(state.explore, row);
  cards += whenCard(goal, summary, state, choices.length > 0 && !pickedChoice, row);
  let steps = stepsFor(goal.id, state?.choice ?? null, spell, { ...summary, flank: !!state?.flank });
  if (state?.when === "ready") steps = steps.filter(x => x.id !== "who" && x.id !== "targets");
  const next = choices.length && !pickedChoice && steps[0]?.id === "targets" ? null : nextStep(steps, state); // the open card is the next thing
  return `<div class="fp-goal" data-goal="${esc(goal.id)}"><button type="button" class="fp-fold" data-fp="reopen" title="Open this goal again.">${fold}</button>${cards}${next ? `<div class="fp-next">Next: ${esc(next.label)}</div>` : ""}</div>`;
}

/** 05 23.1: after the last pick, Now or Ready; Ready asks for the trigger. */
function whenCard(goal, summary, state, choosing, row) {
  if (!summary?.canReady || !state || state.proposal || choosing || !whenOpen(state.area)) return "";
  if (goal.id === "attack" && !state.pick?.use) return "";
  const rows = state.choice ? level3(goal.id, state.choice, summary) : [];
  if (rows.length && !state.pick?.card) return "";
  const picked = rows.find(r => r.name === state.pick?.card) ?? null;
  if (!readyAllowed(goal.id, picked)) return "";
  const ready = state.when === "ready";
  const warn = ready && summary.spells.some(x => x.name === picked?.name) ? readyWarnings(picked.name, summary) : [];
  let out = `<div class="fp-card"><span class="fp-pill">When</span>${whenRows().map(w => row("when", `data-when="${w.id}"`, w, w.id === (state.when ?? "now"))).join("")}`
    + `${warn.map(w => `<div class="fp-warn">${esc(w)}</div>`).join("")}</div>`;
  if (ready) {
    const type = state.trigger?.type;
    out += `<div class="fp-card"><span class="fp-pill">Trigger</span>`
      + row("trigger", 'data-trigger="reach"', { label: "An enemy enters my reach", line2: "Flight Plan stops it there" }, type === "reach")
      + row("trigger", 'data-trigger="text"', { label: "Something else" }, type === "text")
      + (type === "text" ? `<input type="text" data-fp="triggertext" maxlength="120" value="${esc(state.trigger.text)}" placeholder="e.g. the door opens">` : "")
      + `</div>`;
  }
  return out;
}

/** The step the goal waits for now (05 22.7). */
function nextStep(steps, state) {
  const find = id => steps.find(x => x.id === id || x.id === `${id}s` || `${x.id}s` === id);
  const open = state?.area?.step ?? state?.hinder?.step ?? state?.assist?.step ?? state?.explore?.step
    ?? (state?.sight ? (state.pick?.target ? "range" : "targets") : null)
    ?? (state?.id === "attack" ? (!state.pick?.target ? "who" : !state.pick?.use ? "with" : "where") : null);
  return (open && find(open)) || (state?.choice && ["way", "how", "spell"].includes(steps[0]?.id) ? steps[1] : steps[0]) || null;
}

/** The Targets step of a Single or Multiple target spell (05d 20.3, B72): creatures you can target, nearest first. */
function sightCard(info, row) {
  const body = info.rows.map(r => row("sight", `data-token="${esc(r.id)}"`, r, r.id === info.picked)).join("")
    || '<div class="fp-warn">No creature you can target from here.</div>';
  return `<div class="fp-card"><span class="fp-pill">Targets</span>${body}</div>`;
}

/** The AoE steps (05b 18.2): finished steps fold into one line each; the open step is one card. */
function aoeCard(info, row) {
  const a = info.picks;
  const named = ids => ids.map(id => (id === "caster" ? "you" : info.creatures.find(c => c.id === id)?.name ?? "?")).join(", ");
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const done = [];
  if (a.must !== null) done.push(a.must.length ? `Enemy that must be hit: ${named(a.must)}` : "Any enemy");
  if (a.you !== null) done.push(`You: ${a.you === "safe" ? "Out of enemy reach" : "In reach is fine"}`);
  if (info.ids.includes("allies") && a.allies !== null) done.push(`Allies: ${info.allyRows.find(r => r.id === a.allies)?.label}${a.allies === "pick" && a.avoid.length ? ` (${named(a.avoid)})` : ""}${a.safe.length ? ` · Careful Spell: ${named(a.safe)}` : ""}`);
  const pickRows = (fp, side, picked) => info.creatures.filter(c => c.side === side).map(c => row(fp, `data-token="${esc(c.id)}"`, { name: c.name }, picked.includes(c.id))).join("");
  const ok = '<button type="button" class="fp-primary" data-fp="aoeok">Done</button>';
  let title = "Spots, best first", body = "";
  if (info.step === "mustHit") {
    title = "Which enemy must be hit?";
    body = pickRows("aoemust", "enemy", a.mustSel) + (a.mustSel.length ? ok : "") + '<button type="button" class="fp-opt" data-fp="aoeskip">Any enemy</button>';
  } else if (info.step === "you") {
    title = "You";
    body = [["safe", "Out of enemy reach"], ["any", "In reach is fine (max damage)"]].map(([id, label]) => row("aoeyou", `data-you="${id}"`, { label }, false)).join("");
  } else if (info.step === "allies" && a.picking) {
    title = a.picking === "careful" ? "Careful Spell: allies to protect" : "Pick allies to avoid";
    body = pickRows("aoeally", "ally", a.allySel) + ok;
  } else if (info.step === "allies") {
    title = "Allies";
    body = info.allyRows.map(r => row("aoeallies", `data-mode="${r.id}"`, r, r.id === "careful" && a.safe.length > 0)).join("");
  } else {
    body = info.spots.map((s, i) => row("aoespot", `data-spot="${i}"`, {
      label: `Spot ${i + 1}: ${count(s.enemies.length, "enemy", "enemies")}`,
      line2: [s.allies.length ? `hits ${named(s.allies)}` : "no ally", s.moved ? `move ${s.moved} ft` : "stay here"].join(" · ")
    }, a.spot === i)).join("") || '<div class="fp-warn">No spot fits. Press the line at the top to start over.</div>';
  }
  return `${done.map(d => `<div class="fp-fold">${esc(d)}</div>`).join("")}<div class="fp-card fp-aoe"><span class="fp-pill">${esc(title)}</span>${body}</div>`;
}

/** The Grapple and Shove steps (05b 18.3): finished steps fold into one line each; the open step is one card. */
function hinderCard(info, row) {
  const done = [];
  if (info.who) done.push(`Who: ${info.whoName}`);
  if (info.after) done.push(`And after: ${info.afterRows.find(r => r.id === info.after)?.label}`);
  const card = (title, body) => `<div class="fp-card"><span class="fp-pill">${esc(title)}</span>${body}</div>`;
  let body = "";
  if (info.step === "who") {
    body = card("Who", info.rows.map(r => row("hwho", `data-token="${esc(r.id)}"`, r, false)).join("") || '<div class="fp-warn">No enemy you can reach.</div>');
  } else if (info.step === "after") {
    body = card("And after", info.afterRows.map(r => row("hafter", `data-after="${r.id}"`, r, false)).join(""));
  } else if (info.step === "spots") {
    body = card("Spots, best first", info.spots.map((s, i) => row("hspot",
      `data-spot="${i}" data-stand="${s.stand.x},${s.stand.y}"${s.side ? ` data-side="${s.side.dx},${s.side.dy}"` : ""}`,
      { label: `Spot ${i + 1}`, line2: s.line2 }, info.spot === i)).join("") || '<div class="fp-warn">No spot within your movement.</div>');
  }
  return `${done.map(d => `<div class="fp-fold">${esc(d)}</div>`).join("")}${body}${info.note ? `<div class="fp-warn">${esc(info.note)}</div>` : ""}`;
}

/** The Help, Protect and Summon steps (05b 18.4): finished steps fold into one line each; the open step is one card. */
function assistCard(info, row) {
  const done = info.done.map(d => `<div class="fp-fold">${esc(d)}</div>`).join("");
  let body = "";
  if (info.step === "ally") body = info.rows.map(r => row("sally", `data-token="${esc(r.id)}"`, r, false)).join("") || '<div class="fp-warn">No ally in the fight.</div>';
  else if (info.step === "enemy") body = info.rows.map(r => row("senemy", `data-token="${esc(r.id)}"`, r, false)).join("") || '<div class="fp-warn">No enemy the ally can reach.</div>';
  else if (info.step === "spots") body = info.spots.map((s, i) => row("sspot", `data-spot="${i}" data-stand="${s.stand.x},${s.stand.y}"`, { label: `Spot ${i + 1}`, line2: s.line2 }, info.spot === i)).join("") || '<div class="fp-warn">No spot within reach.</div>';
  else return done;
  return `${done}<div class="fp-card"><span class="fp-pill">${esc(info.title)}</span>${body}</div>`;
}

/** The Get away and Stay safe steps (05b 18.5): spots best first, then the buttons that need no square. */
function awayCard(info, row) {
  const card = (title, body) => `<div class="fp-card"><span class="fp-pill">${esc(title)}</span>${body}</div>`;
  const spots = info.choice && !info.actions.some(a => a.id === "escape")
    ? card(info.title, info.spots.map((s, i) => row("wspot", `data-spot="${i}" data-stand="${s.stand.x},${s.stand.y}"`, { label: `Spot ${i + 1}`, line2: s.line2 }, info.spot === i)).join("")
      || '<div class="fp-warn">No spot within your movement. Try Dash, or another way.</div>') : "";
  const acts = info.actions.length ? card(info.goal === "escape" ? "The check" : "Do it",
    info.actions.map(a => row("wact", `data-act="${a.id}" data-effect="${esc(a.effect ?? "")}" data-skill="${esc(a.skill ?? "")}"`, a, false)).join("")) : "";
  return `${spots}${acts}${info.note ? `<div class="fp-warn">${esc(info.note)}</div>` : ""}`;
}

/** Search, Study, Utilize and Influence (05b 18.6): who, then spots best first, then the roll or the question. */
function exploreCard(info, row) {
  const card = (title, body) => `<div class="fp-card"><span class="fp-pill">${esc(title)}</span>${body}</div>`;
  const done = info.done.map(d => `<div class="fp-fold">${esc(d)}</div>`).join("");
  let body = "";
  if (info.step === "who") body = card("Who", info.rows.map(r => row("xwho", `data-token="${esc(r.id)}"`, r, false)).join("") || '<div class="fp-warn">Nobody you can see.</div>');
  if (info.step === "spots") body = card(info.title, info.spots.map((s, i) => row("xspot", `data-spot="${i}" data-stand="${s.stand.x},${s.stand.y}"`, { label: `Spot ${i + 1}`, line2: s.line2 }, info.spot === i)).join("")
    || '<div class="fp-warn">No spot within your movement.</div>');
  const acts = info.actions.length ? card("The check", info.actions.map(a => row("xact", `data-act="${a.id}" data-skill="${esc(a.skill ?? "")}" data-target="${esc(a.target ?? "")}" data-how="${esc(a.how ?? "")}"`, a, false)).join("")) : "";
  return `${done}${body}${acts}${info.note ? `<div class="fp-warn">${esc(info.note)}</div>` : ""}`;
}

const btn = (fp, icon, text, title = "", cls = "") =>
  `<button type="button" class="${cls}" data-fp="${fp}" title="${esc(title)}"${cls === "fp-off" ? " disabled" : ""}><i class="${icon}"></i> ${esc(text)}</button>`;

let barFor = null; // the token the bar is about

/**
 * Redraw the bar. Calls in one burst (a long rest, a multi-target spell, a turn change writing many flags) share
 * one draw a frame later (FP-2). Resolves after that draw, so `await renderPanel()` still sees the new bar.
 */
let pendingDraw = null;
export const renderPanel = () => (pendingDraw ??= new Promise(resolve => setTimeout(() => {
  pendingDraw = null;
  resolve(drawPanel());
}, DRAW_DELAY_MS)));
const DRAW_DELAY_MS = 16;

// A bar bug must not toast on every world update mid-combat (FP-9): logged, no notice.
const drawPanel = () => log().guard("panel", () => {
  const t = enabled() ? subject() : null;
  if (!t || isDismissed(activeCombat())) {
    if (isPlanning()) stopPlanning(true);
    el?.remove(); el = null; barFor = null; return;
  }
  if (!el) {
    el = document.createElement("div");
    el.id = "flight-plan-panel";
    document.body.append(el);
  }
  const plan = getPlan(t);
  const allWaypoints = plan?.legs.flatMap(l => l.waypoints) ?? [];
  const left = remainingFor(t, actionsOf(allWaypoints));
  const myTurn = isTurnOf(t);
  const prone = t.actor?.statuses?.has("prone");
  const standCost = standUpCost(speedFor(t.actor, ["walk"]), isAthlete(t.actor));
  const noSpeed = standCost === null;
  const constraint = constraintText(t);
  const planning = isPlanning(t);
  const next = plan && !planning ? nextLeg(t, plan.legs) : null;
  const choose = myTurn && prone && !!plan && !!t.getFlag(MODULE_ID, "proneChoice");
  // Spider Climb needs no check to climb.
  const spider = Array.from(t.actor?.items ?? []).some(i => NO_CLIMB_CHECK.items.some(n => n.toLowerCase() === i.name.toLowerCase()))
    || Array.from(t.actor?.appliedEffects ?? []).some(e => !e.disabled && NO_CLIMB_CHECK.effects.includes(e.name));
  const x = extraMoveOf(t);
  const ready = readyOf(t);
  const climbs = plan?.legs[0]?.waypoints.some(w => w.action === "swim" || (w.action === "climb" && !spider));
  const disengaged = isDisengaged(t);
  const reaction = reactionUsed(t);
  const override = getOverride(t);
  const blocked = cantOpportunityAttack(t);
  const hiding = hideOn() && isHidden(t);
  const hideDc = hiding ? hiddenState(t)?.dc : null;
  const cost = hideOn() ? costOfHide(t.actor) : "";
  const dashes = ledger(t).dashes ?? [];
  const request = getRequest(t);
  const asks = !game.user.isGM && needsApproval();

  let status = "";
  let items = [];
  const addButton = (fp, icon, text, title = "", cls = "") => items.push({ fp, html: btn(fp, icon, text, title, cls) });
  if (game.user.isGM && !planning) {
    // GM: plan for NPCs (or anyone), step legs, adjust movement.
    const moved = movedLegs(t).length;
    if (plan) status = legCosts(t, plan.legs).map((c, i) => `${i === 0 ? "Next" : `Leg ${moved + i + 1}`}: ${c ?? "?"} ft`).join(" · ");
    if (plansAsProposal(t)) {
      const prop = getProposal(t);
      if (prop) status = prop.status === "sent" ? "Suggested path sent. Waiting for the player." : "Suggested path ready to send.";
      if (plan) status += ` Their own plan: ${legCosts(t, plan.legs).map(c => `${c ?? "?"} ft`).join(" · ")}.`;
      addButton("plan", "fa-solid fa-route", prop ? "Edit suggestion" : "Suggest path", "Plan a path and send it to the player to accept.");
      if (prop && prop.status !== "sent") addButton("send", "fa-solid fa-paper-plane", "Send to player", "", "fp-primary");
      if (prop) addButton("withdraw", "fa-solid fa-trash", "Withdraw");
    } else {
      addButton("plan", "fa-solid fa-route", plan ? "Edit plan" : "Plan path", "Click the map to place each turn of this token's path.");
    }
    if (featureMovesOn()) {
      addButton("extramove", "fa-solid fa-shoe-prints", "Give a move", "Give a move that uses no movement (Withdraw, Tactical Shift and the like).", x ? "fp-on" : "");
    }
    if (moved) addButton("gmback", "fa-solid fa-backward-step", "Undo leg", "Undo this token's last leg this turn.");
    if (plan) addButton("go", "fa-solid fa-forward-step", "Next", "Move along the next leg now.", "fp-primary");
    addButton("disengage", "fa-solid fa-person-walking-arrow-right", "Disengage", "This turn their movement provokes no Opportunity Attacks. Click again to remove.", disengaged ? "fp-on" : "");
    if (hideOn() && !hiding) addButton("hide", "fa-solid fa-eye-slash", "Hide", `Hide (${cost}): check who can see them, then a Stealth card.`);
    if (hiding) {
      addButton("found", "fa-solid fa-eye", "Found", "Hiding ends: an enemy found them.");
      addButton("noise", "fa-solid fa-volume-high", "Made noise", "Hiding ends: a sound louder than a whisper.");
    }
    if (trackingOn()) {
      addButton("reaction", "fa-solid fa-reply", reaction ? "Reaction: used" : "Reaction: free", reaction ? `Used (${reaction.what}). Click to give it back.` : "Mark their Reaction as used.", reaction ? "fp-on" : "");
    }
    addButton("override", "fa-solid fa-unlock-keyhole", "Override", "Rule of cool: allow this plan, free move, no pauses, ignore terrain, set movement left.", override ? "fp-on" : "");
    if (effectsOn()) addButton("effects", "fa-solid fa-hourglass-half", "Effects", "Block Reactions or Opportunity Attacks, change Speed, set Spirit Guardians.", blocked ? "fp-on" : "");
    addButton("dash", "fa-solid fa-person-running", "Dash", "Add movement equal to the Speed you pick (Dash, Cunning Action and similar).");
    addButton("plus", "fa-solid fa-plus", "5 ft", "Add 5 ft of movement.");
    addButton("minus", "fa-solid fa-minus", "5 ft", "Remove 5 ft of movement.");
    if (!prone && !noSpeed) addButton("drop", "fa-solid fa-person-falling", "Drop prone", "Free. Not at Speed 0.");
    if (prone && !noSpeed) addButton("stand", "fa-solid fa-person-arrow-up-from-line", `Stand up (${standCost} ft)`, "Costs half its Speed and removes Prone.");
    addButton("compel", "fa-solid fa-hand-point-right", "Compel", "Make it move away, toward, in a direction or not at all, or switch that off.", constraint ? "fp-on" : "");
    addButton("forced", "fa-solid fa-arrows-left-right", "Forced move", "Push, pull or move it. Uses no movement and provokes nothing.");
    addButton("swap", "fa-solid fa-right-left", "Swap", "Swap places with a creature within 5 ft.");
    addButton("teleport", "fa-solid fa-person-from-portal", "Teleport", "Click where it appears. Uses no movement and provokes nothing.");
    if (jumpingOn()) addButton("jumpx", "fa-solid fa-up-long", "Jump multiplier", "Multiply their jump distance until the turn ends.", (ledger(t).jumpMultiplier ?? 1) !== 1 ? "fp-on" : "");
    if (jumpingOn() && plan?.legs[0]?.waypoints.some(w => w.action === "jump")) addButton("obstacle", "fa-solid fa-road-barrier", "Obstacle check", "DM option: DC 10 Strength (Athletics) to clear a low obstacle with a Long Jump.");
    if (climbs) addButton("climb", "fa-solid fa-mountain", "Athletics check", "DM option: DC 15 Strength (Athletics) for a slippery climb or rough water.");
    if (plan) addButton("clear", "fa-solid fa-trash", "Delete path", "Delete the saved path.");
  } else if (planning) {
    const s = summary();
    const first = s?.preview?.[0];
    status = "Click a square: end square. Click it again or Set waypoint to lock it. Right-click or Backspace: Undo. Enter: Apply.";
    if (first?.over) status = `Leg 1 is longer than the ${left} ft left. The red part won't be reached this turn.`;
    if (first?.why && first.why !== "movement") status = `${first.why}. The red part won't be walked.`;
    if (s?.preview?.some(p => p?.blocked)) status = "A wall blocks the path. The token will stop at the wall.";
    if (s?.preview?.some(p => p?.wallAsk)) status = "Wall: ask the GM what is beyond.";
    if (first?.occupied) status = `Can't end in ${first.occupied}'s space.`;
    const fall = s?.preview?.find(p => p?.falls);
    if (fall) status = `Falls ${fall.falls} ft. ${status}`;
    const parts = s?.preview?.[s.current]?.marks?.join(", ");
    status = `Press Apply before you select another token. Next point: ${nextElevation()} ft up (Shift+wheel or [ ]). ${parts ? `${parts}. ` : ""}${status}`;
    const noJump = cantJump(t, plannedProne());
    if (session.jump && jumpingOn()) status = `${limitText(t, session.jump)} ${status}`;
    // 17g.1 How row: only what this creature has.
    const picked = howNow();
    for (const [value, text, off] of howChoices(t, { jumping: jumpingOn(), noJump })) {
      const on = value !== "other" && picked === value;
      const title = value === "other" ? "Send the GM a note on how you move, with the route." : off ? `Not now: ${off}` : `The next points: ${text}`;
      items.push({ fp: "how", html: `<button type="button" class="${on ? "fp-on" : ""}" data-fp="how" data-how="${esc(value)}" aria-pressed="${on}" title="${esc(title)}"${off ? " disabled" : ""}>${esc(text)}${value === "other" && session.note ? " (note)" : ""}</button>` });
    }
    addButton("lower", "fa-solid fa-arrow-down", "", "Next point 5 ft lower ( [ )");
    addButton("raise", "fa-solid fa-arrow-up", "", "Next point 5 ft higher ( ] )");
    if (!noSpeed) {
      if (plannedProne()) addButton("standhere", "fa-solid fa-person-arrow-up-from-line", "Stand up here", `Costs ${standCost} ft.`);
      else addButton("drophere", "fa-solid fa-person-falling", "Drop prone here", "Free. The path is a crawl from here.");
    }
    // 17g.3 Avoid row: only what this creature has, each with its cost. The use is spent on the sheet.
    for (const a of avoidFor(t)) {
      if (a.id === "disengage" && session.goal === "retreat") continue; // 05 22.4: the Retreat card has it
      const on = session.avoid?.id === a.id || (a.kind === "teleport" && howNow() === a.how) || (a.kind === "fly" && howNow() === "fly");
      items.push({ fp: "avoid", html: `<button type="button" class="${on ? "fp-on" : ""}" data-fp="avoid" data-avoid="${esc(a.id)}" aria-pressed="${on}" title="${esc(`${a.cost}. Spend it on the sheet; Flight Plan does not.`)}">${esc(a.label)} <small>${esc(a.cost)}</small></button>` });
    }
    // 17i: which weapon or spell, which creature, Dash; then the lit squares.
    const g = goalState();
    if (g?.rule) {
      for (const u of g.uses) {
        const on = g.pick.use === u.id;
        const range = u.line2 ?? (u.melee && g.id === "next" ? `${u.reach} ft reach` : u.normal ? `${u.normal}${u.long > u.normal ? `/${u.long}` : ""} ft` : "");
        items.push({ fp: "use", html: `<button type="button" class="${on ? "fp-on" : ""}" data-fp="use" data-use="${esc(u.id)}" aria-pressed="${on}" title="${esc(`Light the squares for ${u.name}${range ? ` (${range})` : ""}.`)}">${esc(u.name)}${range ? ` <small>${esc(range)}</small>` : ""}</button>` });
      }
      if (DASH_GOALS.includes(g.id)) {
        items.push({ fp: "goaldash", html: `<button type="button" class="${g.pick.dash ? "fp-on" : ""}" data-fp="goaldash" aria-pressed="${g.pick.dash}" title="Light squares you could reach with a Dash too. Take the Dash on its own button or the sheet.">Dash</button>` });
      }
      for (const tk of g.when === "ready" ? [] : g.targets) { // 05 23.1: the trigger picks the creature
        const on = g.pick.target === tk.id;
        items.push({ fp: "aim", html: `<button type="button" class="${on ? "fp-on" : ""}" data-fp="aim" data-token="${tk.id}" aria-pressed="${on}" title="${esc(`The goal is about ${tk.name}.`)}">${esc(tk.name)}</button>` });
      }
      let ask = "";
      if (g.rule.use && !g.uses.length) ask = g.id === "next" ? "No melee weapon or touch spell to use. " : "No ranged weapon or spell to use. ";
      else if (g.rule.use && !g.pick.use) ask = "Pick the weapon or spell (With). ";
      else if (g.rule.target && !g.pick.target && g.when !== "ready") ask = g.targets.length ? "Pick the creature (Target). " : "No creature you can see in the combat. ";
      status = `${ask || `${litText(g.lit)} `}${status}`;
    }
    // 17g.2 the warning, and what removed it.
    const warn = oaWarning();
    if (warn.text) status = `${warn.text} ${status}`;
    else if (warn.why && s?.preview?.some(p => p?.marks?.length)) status = `No Opportunity Attacks: ${warn.why}. ${status}`;
    if (session.note) status = `Note for the GM: ${session.note}. ${status}`;
    if ((session.area && session.aoe.spot !== null) || ((session.held || (session.aid && session.goal !== "summon")) && session.lit?.length)) status = `Click the lit square to stand there, then Apply. ${status}`;
    if (bringable()) addButton("bring", "fa-solid fa-people-arrows", "Bring", "Take willing creatures along.");
    if (placing()) status = `Click where ${placing()} lands (within the allowed distance). ${status}`;
    if (endSquare()) addButton("setpoint", "fa-solid fa-location-dot", "Set waypoint", "Lock the end square (or click it again). The next click goes on from it.");
    addButton("undo", "fa-solid fa-rotate-left", "Undo", "Remove the end square, or the last waypoint (right-click, two-finger tap, Ctrl+click on a Mac, or Backspace).");
    addButton("leg", "fa-solid fa-code-branch", "New leg", "Start the next move, for after your action (move, act, move).");
    addButton("wipe", "fa-solid fa-eraser", "Start over");
    addButton("apply", "fa-solid fa-check", "Apply", "Save the path (or press Enter or Esc).", "fp-primary");
  } else {
    const moved = movedLegs(t).length;
    const total = moved + (plan?.legs.length ?? 0);
    if (plan) {
      const costs = legCosts(t, plan.legs);
      const parts = costs.map((c, i) => `${i === 0 ? "Next" : `Leg ${moved + i + 1}`}: ${c ?? "?"} ft`);
      status = `${moved ? `Moved ${moved} of ${total} legs. ` : ""}${parts.join(" · ")}`;
    } else status = moved ? `Moved ${moved} leg${moved > 1 ? "s" : ""} this turn.` : (myTurn ? "Your turn: plan your path" : "Plan your path before your turn");
    const prop = getProposal(t);
    if (prop?.status === "sent") {
      status = "The GM suggested a path (white on the map). " + status;
      addButton("accept", "fa-solid fa-check", "Accept", "Make the GM's path your plan.", "fp-primary");
      addButton("edit", "fa-solid fa-pen", "Edit", "Change the GM's path before using it.");
      addButton("decline", "fa-solid fa-xmark", "Decline", "Keep your own plan.");
    }
    addButton("plan", "fa-solid fa-route", plan ? "Edit plan" : "Plan path", "Click the map to place each turn of your path.");
    if (myTurn && moved) addButton("back", "fa-solid fa-backward-step", "Undo leg", "Undo your last leg this turn and put it back in your plan.");
    if (request) {
      // 17b.1: the route waits for the GM.
      status = `Waiting for the GM to approve your route. ${status}`;
      addButton("takeback", "fa-solid fa-hand-holding", "Take it back", "Withdraw the route you sent to the GM.");
    } else if (plan && (myTurn || x)) {
      const nextCost = legCosts(t, plan.legs.slice(0, 1))[0];
      if (asks) addButton("go", "fa-solid fa-paper-plane", `Send to GM (${nextCost ?? "?"} ft)`, "The GM approves the next leg, then it moves. Later legs wait for the next click.", "fp-primary");
      else addButton("go", "fa-solid fa-forward-step", total > 1 ? `Next (${nextCost ?? "?"} ft)` : "Go", "Move along the next leg. Later legs wait for the next click.", "fp-primary");
    }
    if (plan && !myTurn && !x && !request) {
      addButton("arm", plan.armed ? "fa-solid fa-square-check" : "fa-regular fa-square", asks ? "Send on my turn" : "Run on my turn",
        asks ? "Send the first leg to the GM as soon as your turn starts." : "Move the first leg automatically as soon as your turn starts. Later legs wait for Next.", plan.armed ? "fp-on" : "");
    }
    if (plan && !override?.allow && !override?.free) {
      const nextCost = legCosts(t, plan.legs.slice(0, 1))[0];
      const refused = next?.why && next.why !== "movement";
      if (nextCost > left || refused) addButton("ask", "fa-solid fa-hand", "Ask GM to allow", refused ? next.why : "Your path is longer than the movement left.");
    }
    if (choose) {
      status = `You are Prone. Stand up (${standCost ?? "-"} ft) or crawl? ${status}`;
      if (!noSpeed) addButton("choosestand", "fa-solid fa-person-arrow-up-from-line", "Stand up, then move", "", "fp-primary");
      addButton("choosecrawl", "fa-solid fa-person-praying", "Crawl");
    }
    if (myTurn && !prone && !noSpeed) addButton("drop", "fa-solid fa-person-falling", "Drop prone", "Free. Not at Speed 0.");
    if (myTurn) addButton("dash", "fa-solid fa-person-running", "Dash", "Take the Dash action: your Speed is added now. Using Dash on your sheet as well does not add it twice.");
    if (myTurn && !disengaged) addButton("disengage", "fa-solid fa-person-walking-arrow-right", "Disengage", "Take the Disengage action: your movement this turn provokes no Opportunity Attacks.");
    if (myTurn && hideOn() && !hiding) addButton("hide", "fa-solid fa-eye-slash", `Hide (${cost})`, "Ask the GM to Hide: DC 15 Stealth.");
    if (featureMovesOn()) {
      if (myTurn && retreating(t.actor) && !ledger(t).retreatDash) addButton("retreat", "fa-solid fa-person-running", "Dash (Bonus Action)", "Expeditious Retreat.");
    }
    addButton("extra", "fa-solid fa-person-running", "More movement", "Ask the GM for extra movement: amount, reason and how long.");
    if (myTurn && prone && !choose && standCost !== null && left >= standCost) {
      addButton("stand", "fa-solid fa-person-arrow-up-from-line", `Stand up (${standCost} ft)`, "Costs half your Speed and removes Prone.");
    }
    if (plan) addButton("clear", "fa-solid fa-trash", "Delete path", "Delete the saved path.");
  }

  // Companions: the GM's mark. Changing creature is the picker at the top (17h).
  const mate = companionInfo(t);
  if (game.user.isGM && !planning && companionsOn()) addButton("companion", "fa-solid fa-paw", "Companion of...", "Mark this creature as a familiar, steed, beast or summoned creature.", mate ? "fp-on" : "");
  if (!game.user.isGM && !planning && gmRuns(activeCombat(), t)) {
    status = `Owner Incapacitated: the GM runs ${label(t)}. ${status}`;
    items = items.filter(i => !["go", "back", "arm"].includes(i.fp));
  }

  // A wall nobody has answered, on the path being drawn or the next leg.
  const beyond = planning ? summary()?.preview?.find(p => p?.wallAsk)?.wallAsk : next?.wallAsk;
  if (beyond) {
    if (game.user.isGM) addButton("beyond", "fa-solid fa-dungeon", "What is beyond?", "Say what is beyond the wall on this path.");
    else addButton("beyond", "fa-solid fa-dungeon", "Ask GM what is beyond", "The path reaches a wall. The GM says what is on the other side.");
  }

  if (!planning && dashes.length && (game.user.isGM || myTurn)) {
    addButton("undash", "fa-solid fa-rotate-left", "Remove Dash", `Take back the last Dash (${dashes.at(-1).feet} ft).`);
  }
  if (!planning) {
    if (ready) addButton("readied", "fa-solid fa-bolt", `Readied ${ready.label} now`, `Trigger: ${triggerWords(ready.trigger)}. Uses the Reaction.`, "fp-primary");
    if (x) addButton("skipextra", "fa-solid fa-ban", "Skip extra move");
  }

  // Mounts. The rider of the token shown: itself, or the one steering this controlled mount.
  const steered = controlOf(t) === "controlled" ? ridersOf(t)[0] ?? null : null;
  const rider = mountOf(t) ? t : steered;
  if (mountsOn() && !planning) {
    const may = game.user.isGM || myTurn;
    if (rider && may) {
      const why = dismountBlock(rider);
      addButton("dismount", "fa-solid fa-person-arrow-down-to-line", `Dismount now (${mountCost(speedFor(rider.actor, ["walk"]))} ft)`,
        why ?? "Then click a space within 5 ft.", why && !game.user.isGM ? "fp-off" : "");
    }
    if (!rider && may) {
      const near = rideable(t);
      const willing = near.filter(m => accepts(m, t) || game.user.isGM);
      if (willing.length) {
        const whys = willing.map(m => mountBlock(t, m));
        const why = whys.every(Boolean) ? whys[0] : null;
        addButton("mount", "fa-solid fa-horse", why && !game.user.isGM ? `Mount: ${why}` : "Mount now",
          why ?? `Costs ${mountCost(speedFor(t.actor, ["walk"]))} ft.`, why && !game.user.isGM ? "fp-off" : "");
      }
      const unwilling = near.filter(m => !accepts(m, t));
      if (unwilling.length && !game.user.isGM) {
        const wait = unwilling.every(m => influenceWait(t, m)) ? influenceWait(t, unwilling[0]) : null;
        addButton("influence", "fa-solid fa-comment", wait ? `Influence: wait ${wait}` : "Influence", "Urge it to accept you as a rider. Uses your Action.", wait ? "fp-off" : "");
      }
    }
    if (steered) {
      items = items.filter(i => i.fp !== "hide");
      if (may && !ledger(t).mountDash) addButton("mountdash", "fa-solid fa-person-running", "Mount Dash", "The mount takes the Dash action.");
    }
    if (game.user.isGM) addButton("accepts", "fa-solid fa-horse-head", "Rider...", "Mark whether this creature accepts a rider.", t.actor?.getFlag?.(MODULE_ID, "mount")?.accepts ? "fp-on" : "");
  }
  if (mountsOn() && planning) {
    const point = lastPoint();
    if (point?.fpMount || mountable().length) addButton("mounthere", "fa-solid fa-horse", "Mount here", `Mount at the last point (+${mountCost(speedFor(t.actor, ["walk"]))} ft).`, point?.fpMount ? "fp-on" : "");
    if (ridersOf(t).length) addButton("dismounthere", "fa-solid fa-person-arrow-down-to-line", "Dismount here", "The mount stops at the last point and the rider gets off.", point?.fpDismount ? "fp-on" : "");
    if (point?.fpMount) status = `Mounts at the end (+${mountCost(speedFor(t.actor, ["walk"]))} ft). ${status}`;
    if (point?.fpDismount) status = `The rider dismounts at the end. ${status}`;
  }

  // Escape, Let go, Drag, Carry.
  const holds = planning ? [] : holdBar(t);
  for (const h of holds) items.push({ fp: h.fp, place: h.place, html: btn(h.fp, h.icon, h.text, h.title, h.on ? "fp-on" : "") });

  if (!planning) {
    const notes = [mate?.note ?? "", mountsOn() ? mountText(t) : "", x ? `${x.label}: ${x.feet} ft extra move` : "", ready ? `Readied ${ready.label}: ${triggerWords(ready.trigger)}` : "",
      featureMovesOn() && hasted(t.actor) ? "Hasted: one extra action (Attack once, Dash, Disengage, Hide, Utilize)" : "", holdText(t), isHalted(t) ? "Halted: Speed 0 until the turn ends" : "", constraint, noSpeed && prone ? "Speed 0: can't stand up" : noSpeed ? "Speed 0" : "",
      next?.falls ? `Falls ${next.falls} ft` : "", next?.occupied ? `Can't end in ${next.occupied.name}'s space` : "",
      next?.why && next.why !== "movement" ? next.why : "", ...(next?.amber ?? [])].filter(Boolean);
    if (notes.length) status = `${notes.join(". ")}. ${status}`;
    if (next?.amber?.length && game.user.isGM && t.getFlag(MODULE_ID, "compelled")?.amber) {
      addButton("amberok", "fa-solid fa-check", "Accept, don't warn again");
    }
  }
  const bySpeed = speedsLeft(t);

  addButton("dismiss", "fa-solid fa-xmark", "", "Hide this bar.", "fp-dismiss");

  const gm = game.user.isGM;
  // 05b 18.1: level 1, the goals this creature has now, grouped by intent; level 2 and 3 are cards under the picked goal.
  const mine = t.actor ? summaryFor(t) : null;
  const tree = mine ? barTree(t.actor, mine) : { concentration: null, groups: [] };
  // 18.11: the bar has just opened for this creature.
  if (mine && barFor !== t.id) { barFor = t.id; log().guard("mostUsed", () => barOpened(t, mine, activeCombat())); }
  if (!planning) items.push(...goalItems(tree));
  const goal = planning ? goalById(session?.goal) : null;
  const layout = layoutBar(items, { gm, planning, fixOpen: menus.fix, moreOpen: menus.more });
  const itemHtml = i => i.html ?? `<button type="button" data-fp="${i.fp}" title="${esc(`Plan with this goal: ${i.label}. ${stepsFor(i.goal)[0]?.label ?? ""}`)}">${esc(i.label)}</button>`;
  const toggle = id => {
    const [icon, text, title] = TOGGLES[id];
    return `<button type="button" class="fp-toggle${menus[id] ? " fp-on" : ""}" data-fp="${id}" aria-expanded="${!!menus[id]}" title="${esc(title)}"><i class="${icon}"></i> ${esc(text)}</button>`;
  };
  // Menu buttons sit at the right of the last goal row, GM and player (05 22.5).
  const goalRows = layout.rows.filter(r => r.id.startsWith("g-"));
  const toggleRow = goalRows.at(-1)?.id ?? null;
  // 05 22.6: the heading above the goals.
  const askLine = r => (r === goalRows[0] ? `<div class="fp-ask" data-fp-ask>What do you want to do?</div>` : "");
  const rowHtml = r => `<div class="fp-row" data-row="${r.id}"${r.menu ? ` data-fp-menu="${r.menu}"` : ""}${r.hidden ? " hidden" : ""}>`
    + `${r.label ? `<span class="fp-k">${esc(r.label)}</span>` : ""}${r.items.map(itemHtml).join("")}`
    + `${r.id === toggleRow && layout.toggles.length ? `<span class="fp-right">${layout.toggles.map(toggle).join("")}</span>` : ""}</div>`;
  let rows = layout.rows.map(r => askLine(r) + rowHtml(r)).join("");
  if (layout.toggles.length && !layout.rows.some(r => r.id === toggleRow)) rows += `<div class="fp-row"><span class="fp-right">${layout.toggles.map(toggle).join("")}</span></div>`;
  const head = id => layout.header.filter(i => i.fp === id).map(itemHtml).join("");
  const picker = pickerRows(pickerEntries(), { gm }).map(r => `<div class="fp-row fp-picker" data-row="${r.id}"><span class="fp-k">${esc(r.label)}</span><span class="fp-scroll">`
    + r.items.map(e => `<button type="button" class="${e.id === t.id ? "fp-on" : ""}" data-fp="pick" data-token="${e.id}" aria-pressed="${e.id === t.id}" title="Make the bar about ${esc(e.text)}">${esc(e.text)}${e.turn ? " (turn)" : ""}${e.pending ? ` (${e.pending})` : ""}</button>`).join("")
    + `</span></div>`).join("");
  // 17b.2: one line per open request, from any token, above everything else on the GM's bar.
  const waiting = gm ? waitingList(allMessages()) : [];
  const waitHtml = waiting.map(w => `<div class="fp-row fp-wait" data-row="wait" data-msg="${w.id}"><span class="fp-k">Waiting for you</span><span class="fp-wait-text">${esc(w.text)}</span>`
    + w.buttons.map(b => `<button type="button" data-fp="wait" data-action="${b.action}" data-msg="${w.id}">${esc(b.label)}</button>`).join("") + `</div>`).join("");
  const goalBox = goal ? goalCards(goal, mine, goalState()) : "";
  const concentration = !planning && tree.concentration ? `<div class="fp-conc" data-fp-conc>${esc(tree.concentration)}</div>` : "";

  // Title strip like a Foundry window: title at the left, menu and close at the right, drag by the strip.
  const strip = `<div class="fp-titlebar"><span class="fp-title">Flight Plan</span><span class="fp-bar-tools">`
    + `<button type="button" class="fp-menu-btn" data-fp="menu" aria-haspopup="true" aria-expanded="false" title="Options"><i class="fa-solid fa-ellipsis-vertical"></i></button>${head("dismiss")}</span>`
    + `<div class="fp-menu" hidden><button type="button" data-fp="report-error" title="Report something wrong: cost, path, pause, or numbers.">Report: Error</button>`
    + `<button type="button" data-fp="report-unclear" title="Report something hard to understand.">Report: Unclear</button>`
    + `<button type="button" data-fp="reset-pos" title="Put the bar back in its default spot.">Reset bar position</button></div></div>`;
  el.innerHTML = `
    ${strip}
    ${waitHtml}
    ${picker}
    <div class="fp-main">
      <span class="fp-name">${esc(label(t))}</span>
      <span class="fp-left"><b>${left}</b> ft left${bySpeed ? ` (${esc(bySpeed)})` : ""}${prone ? " · Prone" : ""}${dashes.length ? ` · Dashed${dashes.length > 1 ? ` x${dashes.length}` : ""}` : ""}${disengaged ? " · Disengaged" : ""}${hiding ? ` · Hidden${Number.isFinite(hideDc) ? ` (DC ${hideDc})` : ""}` : ""}${reaction ? " · Reaction used" : ""}${blocked ? ` · ${esc(blocked)}` : ""}${override ? ` · <span title="${esc(describeOverride(override))}">GM override</span>` : ""}</span>
      <span class="fp-right fp-head">${head("reaction")}</span>
    </div>
    ${concentration}${goalBox}
    <div class="fp-rows">${rows}</div>
    ${status ? `<div class="fp-status">${esc(status)}</div>` : ""}`;
  addTitleDrag(el);
  const reportCtx = { source: "panel", kind: "panel", text: [`${label(t)}: ${left} ft left`, status], flags: { token: t.uuid, lastMove: t.getFlag(MODULE_ID, "lastMove"), plan } };
  applyPos(el);
  const menu = el.querySelector(".fp-menu");
  const menuBtn = el.querySelector("[data-fp=menu]");
  const setMenu = open => {
    menu.hidden = !open;
    menuBtn.setAttribute("aria-expanded", String(open));
    if (open) setTimeout(() => document.addEventListener("click", ev => { if (!menu.contains(ev.target)) setMenu(false); }, { once: true }), 0);
  };
  menuBtn.addEventListener("click", ev => { ev.stopPropagation(); setMenu(menu.hidden); });
  for (const [fp, fn] of [["report-error", () => openReport("error", reportCtx)], ["report-unclear", () => openReport("unclear", reportCtx)], ["reset-pos", () => resetPos(el)]]) {
    el.querySelector(`[data-fp=${fp}]`).addEventListener("click", () => { setMenu(false); log().guard(`panel.${fp}`, fn); });
  }

  for (const b of el.querySelectorAll("[data-fp=how]")) {
    b.addEventListener("click", () => log().guard("panel.how", () => (b.dataset.how === "other" ? openNote() : setAction(b.dataset.how))));
  }
  for (const b of el.querySelectorAll("[data-fp=avoid]")) b.addEventListener("click", () => log().guard("panel.avoid", () => setAvoid(b.dataset.avoid)));
  for (const b of el.querySelectorAll("[data-fp=choice]")) b.addEventListener("click", () => log().guard("panel.choice", () => setGoalChoice(b.dataset.choice)));
  for (const b of el.querySelectorAll("[data-fp=reopen]")) b.addEventListener("click", () => log().guard("panel.reopen", () => reopenGoal()));
  for (const b of el.querySelectorAll("[data-fp=card]")) b.addEventListener("click", () => log().guard("panel.card", () => setGoalCard(b.dataset.card)));
  for (const [fp, kind] of [["aoemust", "must"], ["aoeskip", "skip"], ["aoeok", "ok"], ["aoeyou", "you"], ["aoeallies", "allies"], ["aoeally", "ally"], ["aoespot", "spot"]]) {
    for (const b of el.querySelectorAll(`[data-fp=${fp}]`)) b.addEventListener("click", () => log().guard(`panel.${fp}`, () => setAoe(kind, b.dataset.you ?? b.dataset.mode ?? b.dataset.token ?? b.dataset.spot)));
  }
  for (const [fp, kind] of [["hwho", "who"], ["hafter", "after"], ["hspot", "spot"]]) {
    for (const b of el.querySelectorAll(`[data-fp=${fp}]`)) b.addEventListener("click", () => log().guard(`panel.${fp}`, () => setHinder(kind, b.dataset.token ?? b.dataset.after ?? b.dataset.spot)));
  }
  for (const [fp, kind] of [["sally", "ally"], ["senemy", "enemy"], ["sspot", "spot"]]) {
    for (const b of el.querySelectorAll(`[data-fp=${fp}]`)) b.addEventListener("click", () => log().guard(`panel.${fp}`, () => setAssist(kind, b.dataset.token ?? b.dataset.spot)));
  }
  for (const b of el.querySelectorAll("[data-fp=when]")) b.addEventListener("click", () => log().guard("panel.when", () => setWhen(b.dataset.when)));
  for (const b of el.querySelectorAll("[data-fp=trigger]")) b.addEventListener("click", () => log().guard("panel.trigger", () => setTrigger(b.dataset.trigger)));
  const typed = el.querySelector("[data-fp=triggertext]");
  typed?.addEventListener("input", () => log().guard("panel.triggertext", () => setTriggerText(typed.value)));
  for (const b of el.querySelectorAll("[data-fp=sight]")) b.addEventListener("click", () => log().guard("panel.sight", () => setSight(b.dataset.token)));
  for (const b of el.querySelectorAll("[data-fp=use]")) b.addEventListener("click", () => log().guard("panel.use", () => setGoalUse(b.dataset.use)));
  for (const b of el.querySelectorAll("[data-fp=aim]")) b.addEventListener("click", () => log().guard("panel.aim", () => setGoalTarget(b.dataset.token)));
  const on = (fp, fn) => el.querySelector(`[data-fp=${fp}]`)?.addEventListener("click", ev => log().guard(`panel.${fp}`, () => fn(ev)));
  on("dismiss", () => hideBar());
  for (const id of layout.toggles) on(id, () => { menus[id] = !menus[id]; return renderPanel(); });
  for (const g of layout.rows.flatMap(r => r.items).filter(i => i.goal)) on(g.fp, () => startGoal(t, g.goal));
  for (const b of el.querySelectorAll("[data-fp=wait]")) {
    b.addEventListener("click", () => log().guard("panel.wait", () => answerWaiting(b.dataset.msg, b.dataset.action)));
  }
  for (const b of el.querySelectorAll("[data-fp=pick]")) {
    b.addEventListener("click", () => log().guard("panel.pick", () => pickCreature(b.dataset.token)));
  }
  on("goaldash", () => toggleGoalDash());
  on("plan", () => startPlanning(t, () => renderPanel()));
  on("undo", () => undoPoint());
  on("leg", () => newLeg());
  on("wipe", () => clearAll());
  on("setpoint", () => setPoint());
  on("apply", () => stopPlanning(true, { applied: true }));
  on("go", () => submit(t));
  on("arm", () => setArmed(t, !plan.armed));
  on("clear", () => clearPlan(t));
  on("back", () => requestBack(t));
  on("gmback", () => undoLastLeg(t));
  on("send", () => sendProposal(t));
  on("withdraw", () => withdrawProposal(t));
  on("accept", () => acceptProposal(t));
  on("decline", () => declineProposal(t));
  on("edit", async () => { await takeProposalForEdit(t); startPlanning(t, () => renderPanel()); });
  on("extra", () => requestExtraMovement(t));
  on("disengage", () => requestDisengage(t));
  on("reaction", () => toggleReaction(t));
  on("hide", () => requestHide(t));
  on("found", () => endHiding(t, "found"));
  on("noise", () => endHiding(t, "made a noise"));
  on("forced", () => openForcedMenu(t));
  on("swap", () => openSwapMenu(t));
  on("teleport", () => openTeleportMenu(t));
  on("bring", () => openBringMenu());
  for (const h of holds) on(h.fp, h.run);
  on("companion", () => openCompanionMenu(t));
  on("mount", () => mountNow(t));
  on("dismount", () => dismountNow(rider));
  on("influence", () => influenceNow(t));
  on("mountdash", () => mountDashNow(t, actionsOf(allWaypoints)[0]));
  on("accepts", () => openAcceptMenu(t));
  on("mounthere", () => mountHere());
  on("dismounthere", () => dismountHere());
  on("override", () => openOverrideMenu(t));
  on("effects", () => openEffectsMenu(t));
  on("ask", () => askAllow(t));
  on("beyond", () => askBeyond(t, isPlanning() ? summary()?.preview?.find(p => p?.wallAsk)?.wallAsk : nextLeg(t, getPlan(t)?.legs)?.wallAsk));
  const ask = (type, what, extra = {}) => { if (sendToGM({ type, tokenUuid: t.uuid, ...extra }) !== "sent") ui.notifications.warn(`Flight Plan: no GM is online to apply ${what}.`); };
  on("stand", () => ask("standUp", "Stand up"));
  on("drop", () => ask("dropProne", "Drop prone"));
  for (const b of el.querySelectorAll("[data-fp=wspot]")) b.addEventListener("click", () => log().guard("panel.wspot", () => setAway(b.dataset.spot)));
  // 05b 18.5: the buttons of Escape, Drop prone, Stand up, Mount, Dismount and Hide. A drawn path is saved first.
  const act = {
    escape: b => askEscape(t, b.dataset.effect, b.dataset.skill), hide: () => requestHide(t),
    drop: () => ask("dropProne", "Drop prone"), standUp: () => ask("standUp", "Stand up"), mount: () => mountNow(t), dismount: () => dismountNow(rider ?? t)
  };
  for (const b of el.querySelectorAll("[data-fp=wact]")) b.addEventListener("click", () => log().guard("panel.wact", async () => {
    if (isPlanning()) await stopPlanning(true);
    return act[b.dataset.act]?.(b);
  }));
  for (const b of el.querySelectorAll("[data-fp=xwho]")) b.addEventListener("click", () => log().guard("panel.xwho", () => setExplore("who", b.dataset.token)));
  for (const b of el.querySelectorAll("[data-fp=xspot]")) b.addEventListener("click", () => log().guard("panel.xspot", () => setExplore("spot", b.dataset.spot)));
  for (const b of el.querySelectorAll("[data-fp=xact]")) b.addEventListener("click", () => log().guard("panel.xact", async () => {
    const { act: what, skill, target, how } = b.dataset;
    if (isPlanning()) await stopPlanning(true);
    return what === "urge" ? requestUrge(t, target, how) : t.actor.rollSkill({ skill });
  }));
  on("lower", () => changeElevation(-canvas.grid.distance));
  on("raise", () => changeElevation(canvas.grid.distance));
  on("drophere", () => setProne("drop"));
  on("standhere", () => setProne("stand"));
  on("choosestand", async () => {
    const legs = foundry.utils.deepClone(plan.legs);
    legs[0].waypoints[0].fpBefore = "stand";
    await savePlan(t, legs);
    await t.unsetFlag(MODULE_ID, "proneChoice");
  });
  on("choosecrawl", () => t.unsetFlag(MODULE_ID, "proneChoice"));
  on("compel", () => openCompelMenu(t));
  on("jumpx", () => openJumpMultiplier(t));
  on("obstacle", () => postCheckCard(t, { roll: { type: "skill", key: "ath" }, dc: 10, title: "Low obstacle", reason: "No taller than a quarter of the jump. On a failure the creature hits it (DM option).", purpose: "obstacle" }));
  on("climb", () => postCheckCard(t, { roll: { type: "skill", key: "ath" }, dc: 15, title: "Climb or swim", reason: "Slippery climb or rough water (DM option).", purpose: "climb" }));
  on("amberok", async () => {
    await t.setFlag(MODULE_ID, "compelled", { ...t.getFlag(MODULE_ID, "compelled"), kind: "note" });
    record("override", { token: t.uuid, who: game.user.name, what: "Suggestion warnings off" });
  });
  on("dash", () => (game.user.isGM ? dashButton(t, actionsOf(allWaypoints)) : playerDashButton(t, actionsOf(allWaypoints))));
  on("undash", () => { if (sendToGM({ type: "undash", tokenUuid: t.uuid }) !== "sent") ui.notifications.warn("Flight Plan: no GM is online."); });
  on("takeback", () => takeBack(t));
  on("retreat", () => onRetreat(t));
  on("extramove", () => openExtraMenu(t));
  on("readied", () => requestReadied(t));
  on("skipextra", () => skipExtra(t));
  on("plus", () => adjust(t, 5, "+5 ft"));
  on("minus", () => adjust(t, -5, "-5 ft"));
}, { notify: false });

/** Hide the bar. A path being planned is saved first. */
export async function hideBar() {
  const combat = activeCombat();
  if (!combat) return;
  if (isPlanning()) await stopPlanning(true);
  await dismiss(combat);
  renderPanel();
  const until = game.user.isGM ? "the next NPC turn" : "your next turn";
  ui.notifications.info(`Flight Plan: bar hidden until ${until}. Shift+F shows it (or your key in Configure Controls).`);
}

export async function showBar() {
  await restore();
  renderPanel();
}

/**
 * The "Show or hide the bar" key. Returns false when there is no bar to act on, so the key is not consumed.
 * Must answer at once, so the work runs on its own under the logger.
 */
export function onToggleKey() {
  const combat = activeCombat();
  if (!enabled() || !combat) return false;
  if (isDismissed(combat)) { log().guard("bar show", showBar); return true; }
  if (!subject()) return false;
  log().guard("bar hide", hideBar);
  return true;
}

async function adjust(tokenDoc, bonus, note) {
  await updateLedger(tokenDoc, { bonus, note });
  record("ledger.adjust", { token: tokenDoc.uuid, bonus, note });
}
