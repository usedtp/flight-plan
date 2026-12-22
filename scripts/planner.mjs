/**
 * Point-and-click planner.
 * A click sets the end square of the leg; a click elsewhere moves it; clicking it again or Set waypoint locks it
 * (05b 18.10). Right-click undoes, New leg starts the next move, Apply saves.
 * Shows the running cost at every point against the movement left, and where a wall stops the path.
 * Shift+wheel or [ and ] set the height of the end square, else of the next point. The bar picks how the creature moves.
 * This file starts and ends a session. The parts: planner-state (the session; imports nothing), -measure (leg prices),
 * -view (what the goal shows), -draw (the canvas), -goals, -edit, -reach (the bar's and the board's changes), -input (clicks).
 */
import { releaseTargets, setAim, turnMark } from "./fp-targets.mjs";
import { writeLook } from "./familiar-sight.mjs";
import { log } from "./diag.mjs";
import { record, sendToGM } from "./movement-log.mjs";
import { activeCombat } from "./tokens.mjs";
import { getPlan, savePlan } from "./plan.mjs";
import { getProposal, plansAsProposal, saveProposal } from "./proposals.mjs";
import { WHEN_DEFAULT } from "./goal-tree.mjs";
import { castReadied } from "./extra.mjs";
import { countUse } from "./most-used.mjs";
import { aimOf, clearUnseen, markApply } from "./unseen.mjs";
import { freshAoe } from "./aoe.mjs";
import { dragChange, freshHinder } from "./hinder.mjs";
import { freshAssist } from "./help.mjs";
import { freshAway } from "./away.mjs";
import { freshExplore } from "./explore.mjs";
import { requestDrag } from "./grapple.mjs";
import { lock, session, setSession } from "./planner-state.mjs";
import { goalWords, isReady, lookRow, readyPlan } from "./planner-view.mjs";
import { clearDrawings, redraw } from "./planner-draw.mjs";
import { changeElevation, undoPoint } from "./planner-edit.mjs";
import { closeReachMenu } from "./planner-reach.mjs";
import { onPointerDown, onPointerUp } from "./planner-input.mjs";
import { rollTarget } from "./planner-goals.mjs";

const listeners = [];

/** Start planning for a token, continuing any saved plan. */
export function startPlanning(tokenDoc, onChange) {
  stopPlanning(false);
  const asProposal = plansAsProposal(tokenDoc);
  const saved = asProposal ? getProposal(tokenDoc) : getPlan(tokenDoc);
  setSession({
    tokenDoc,
    asProposal,
    onChange,
    legs: saved ? foundry.utils.deepClone(saved.legs) : [],
    current: saved ? saved.legs.length - 1 : 0,
    preview: null,
    action: null,      // null: walk, or fly when the point is in the air
    jump: null,        // "long" or "high" while action is jump
    teleport: null,    // {id, range} while the next point is a teleport
    picking: null,     // passengers still to place: {point, queue:[id]}
    elevation: null,   // height of the next point; null: same as the last one
    pending: null,     // Drop prone or Stand up before the leg's first point
    avoid: saved?.avoid ?? null, // Avoid row pick (17g.3): {id, label, cost, kind}
    note: saved?.note ?? "",       // "Something else...": a note for the GM (17g.1)
    goal: null,        // goal id (17i), set by the bar's goal buttons
    choice: null,      // level 2 of the goal tree (05b 18.0)
    pick: { use: null, target: null, dash: false, card: null }, // 17i: weapon or spell id, target token id, Dash planned; level 3 card
    aoe: freshAoe(),   // the AoE steps' picks (05b 18.2)
    area: null,        // what the AoE steps show now (aoe.mjs aoeInfo), or null
    hinder: freshHinder(), // the Grapple and Shove picks (05b 18.3); who is pick.target
    away: freshAway(),     // the spot picked for a Get away or Stay safe goal (05b 18.5)
    explore: freshExplore(), // who and which spot, for Search, Study, Utilize and Influence (05b 18.6)
    held: null,        // what those steps show now (hinder.mjs hinderInfo), or null
    assist: freshAssist(), // the Help, Protect and Summon picks (05b 18.4); the ally is pick.target
    aid: null,         // what those steps show now (help.mjs assistInfo), or null
    when: WHEN_DEFAULT, // 05 23.1: Now or Ready
    editing: null,      // 05 29.3: the turn row step being planned again
    trigger: null,      // {type: "reach"|"text", text}
    unseen: null,       // 05f 30.12: {target, guess: "col,row", npc?} for a creature out of sight
    sightCache: null,  // the Targets card rows for the open spell (05d 20.3): {key, info}
    lit: null,         // lit squares for the goal, or null when the goal lights none or is not picked yet
    litKey: ""         // what the lit squares were computed for (recomputed only when it changes)
  });
  if (!session.legs.length) session.legs.push({ waypoints: [] });
  session.current = session.legs.length - 1;
  // Listen on window in the capture phase, before Foundry's canvas handlers see the click.
  const view = canvas.app.view;
  const onBoard = fn => ev => { if (ev.target === view) fn(ev); };
  const on = (type, fn) => { const h = onBoard(fn); window.addEventListener(type, h, true); listeners.push([type, h]); };
  on("pointerdown", ev => log().guard("planner.down", () => onPointerDown(ev)));
  on("pointerup", ev => log().guard("planner.up", () => onPointerUp(ev)));
  on("contextmenu", ev => { ev.preventDefault(); ev.stopPropagation(); });
  // Shift + wheel: height. Taken before Foundry rotates the token with it. A Mac sends it sideways.
  let turned = 0;
  const wheel = ev => {
    if (!session || !ev.shiftKey || ev.target !== view) return;
    ev.preventDefault(); ev.stopPropagation();
    turned += ev.deltaY || ev.deltaX;
    if (Math.abs(turned) < 40) return;
    const step = turned < 0 ? 1 : -1;
    turned = 0;
    try { changeElevation(step * canvas.grid.distance); } catch (err) { log().error("planner.wheel", err); }
  };
  window.addEventListener("wheel", wheel, { capture: true, passive: false });
  listeners.push(["wheel", wheel]);
  document.addEventListener("keydown", onKey, true);
  canvas.app.view.style.cursor = "crosshair";
  record("planner.start", { token: tokenDoc.uuid, legs: session.legs.length });
  redraw();
  onChange?.();
}

/** End planning. save=true keeps the plan on the token. */
export async function stopPlanning(save = true, { applied = false, finished = false } = {}) {
  if (!session) return;
  const s = session;
  // A token deleted while its path was planned (the GM removed it): close, write nothing to it (0.65.1).
  const onScene = s.tokenDoc?.parent?.tokens;
  if (typeof onScene?.has === "function" && !onScene.has(s.tokenDoc.id)) save = false;
  if (save) s.legs.forEach(lock);
  const drag = save && !s.asProposal ? dragChange(s.goal, s.pick.target, s.hinder, s.held) : null;
  const look = save && !s.asProposal && !!lookRow(s);
  // 05 23.2: Apply with Ready picked. Without a trigger the planner stays open.
  const hold = applied && s.goal && isReady(s) ? readyPlan(s) : null;
  if (hold?.why) return ui.notifications.warn(`Flight Plan: ${hold.why}`);
  setSession(null);
  // 05f 30.12: before any await, so the very next attack roll finds its square.
  const heard = applied && s.unseen && aimOf(s.tokenDoc, s)?.kind === "hear" ? s.pick.card : null;
  // 0.71.0: an attack's picked creature is kept in this browser, with no target mark, and targeted when the attack is used.
  if (applied) { releaseTargets(); setAim(s.tokenDoc.actor?.uuid, rollTarget(s)?.id ?? null, turnMark(activeCombat(s.tokenDoc.parent))); markApply(s); clearUnseen(); }
  const view = canvas.app?.view;
  for (const [type, fn] of listeners.splice(0)) window.removeEventListener(type, fn, true);
  document.removeEventListener("keydown", onKey, true);
  if (view) view.style.cursor = "";
  clearDrawings();
  if (save) {
    if (s.asProposal) await saveProposal(s.tokenDoc, s.legs, "draft", { avoid: s.avoid, note: s.note });
    else await savePlan(s.tokenDoc, s.legs, { avoid: s.avoid, note: s.note, goal: goalWords(s) });
    if (drag) requestDrag(s.tokenDoc, drag);
    // 18.11: only Apply (the button or Enter) is a use; Esc and switching creature save without counting.
    if (applied && !s.asProposal) await countUse(s.tokenDoc.actor, s.goal, activeCombat());
    // 05 29.3: a finished goal is a step of the turn row. A readied one reads "Ready: ...".
    if ((applied || finished) && !s.asProposal) await (await import("./turn.mjs")).recordGoal(s, { ready: !!hold });
    if (look) await writeLook(s.tokenDoc);
    if (hold?.ready) await castReadied(s.tokenDoc, hold.ready);
    if (heard && sendToGM({ type: "unseenHear", tokenUuid: s.tokenDoc.uuid, target: s.unseen.target, spell: heard }) !== "sent") ui.notifications.warn("Flight Plan: no GM is online.");
    record("planner.save", { token: s.tokenDoc.uuid, legs: s.legs.map(l => l.waypoints.length) });
  }
  s.onChange?.();
}

function onKey(ev) {
  if (!session) return;
  if (ev.key === "[" || ev.key === "]") {
    if (ev.target?.closest?.("input, textarea, [contenteditable]")) return;
    ev.stopPropagation(); ev.preventDefault(); changeElevation((ev.key === "]" ? 1 : -1) * canvas.grid.distance);
  } else if (ev.key === "Escape") {
    ev.stopPropagation(); ev.preventDefault();
    if (session.reachMenu) closeReachMenu(); // 05a 17j: Escape closes the menu first, planning goes on
    else stopPlanning(true);
  }
  else if (ev.key === "Enter") { ev.stopPropagation(); ev.preventDefault(); stopPlanning(true, { applied: true }); }
  else if (ev.key === "Backspace" || ev.key === "Delete" || (ev.key === "z" && (ev.metaKey || ev.ctrlKey))) {
    if (ev.target?.closest?.("input, textarea, [contenteditable]")) return; // typing in chat
    ev.stopPropagation(); ev.preventDefault(); undoPoint();
  }
}

// Everything the bar, the tests and the self-test use stays importable from this file.
export { endSquare, isPlanning, JUMPS, lastPoint, MOVE_ACTIONS, session } from "./planner-state.mjs";
export { legCosts, nextLeg } from "./planner-measure.mjs";
export { goalState, oaWarning } from "./planner-view.mjs";
export { refreshPlanner, reachLabels } from "./planner-draw.mjs";
export { reopenGoal, setAoe, setAssist, setAway, setExplore, setGoal, setGoalCard, setGoalChoice, setGoalTarget, setGoalUse, setHinder, setSight, setTrigger, setTriggerText, setWhen, toggleGoalDash } from "./planner-goals.mjs";
export { bringable, changeElevation, clearAll, dismountHere, howChoices, howNow, mountable, mountHere, newLeg, nextElevation, openBringMenu, openNote, placing, plannedProne, setAction, setAvoid, setNote, setPoint, setProne, summary, teleportChoices, undoPoint } from "./planner-edit.mjs";
export { closeReachMenu, pickReach, reachMenu } from "./planner-reach.mjs";
