/** What each button on the drawn bar does, and the bar's show, hide and pick actions. */
import { log } from "./diag.mjs";
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { activeCombat, label, actionsOf, updateLedger } from "./tokens.mjs";
import { dismiss, isDismissed, restore } from "./dismiss.mjs";
import { clearPlan, getPlan, savePlan, setArmed, submit } from "./plan.mjs";
import { changeElevation, clearAll, isPlanning, newLeg, nextLeg, setAction, setProne, startPlanning, stopPlanning, summary, undoPoint, setPoint, openBringMenu, openNote, setAvoid, setAoe, setHinder, setAssist, setGoal, setGoalUse, setGoalTarget, toggleGoalDash, setSight, reopenGoal, setWhen, setTrigger, setTriggerText, goalState } from "./planner.mjs";
import { openTeleportMenu } from "./teleport.mjs";
import { openCompelMenu } from "./compel.mjs";
import { postCheckCard } from "./checks.mjs";
import { openReport } from "./report.mjs";
import { askBeyond } from "./walls.mjs";
import { addTitleDrag, applyPos, resetPos } from "./drag.mjs";
import { requestDisengage } from "./disengage.mjs";
import { requestBack, requestExtraMovement, undoLastLeg } from "./requests.mjs";
import { toggleReaction } from "./reaction.mjs";
import { askAllow, openOverrideMenu } from "./override.mjs";
import { openEffectsMenu } from "./blocks.mjs";
import { openForcedMenu, openSwapMenu } from "./forced.mjs";
import { openJumpMultiplier } from "./jump.mjs";
import { dashButton, onRetreat, playerDashButton } from "./spells.mjs";
import { answerWaiting, takeBack } from "./approval.mjs";
import { openCompanionMenu, switchTo } from "./companions.mjs";
import { controlOf, dismountNow, influenceNow, mountDashNow, mountNow, mountOf, openAcceptMenu } from "./mounts.mjs";
import { dismountHere, mountHere, setAway, setExplore, setGoalCard, setGoalChoice } from "./planner.mjs";
import { requestEscape as askEscape } from "./grapple.mjs";
import { requestUrge } from "./explore.mjs";
import { openExtraMenu, requestLetGo, requestReadied, skipExtra } from "./extra.mjs";
import { barFolds } from "./ready-panel.mjs";
import { endHiding, requestHide } from "./hide.mjs";
import { acceptProposal, declineProposal, sendProposal, takeProposalForEdit, withdrawProposal } from "./proposals.mjs";
import { enabled, menus, renderPanel, setShowRider, subject } from "./panel-state.mjs";
import { showCreature } from "./show.mjs";
import { crosshair, tickTarget, toggleCreatures } from "./creatures.mjs";
import { legendaryOpened } from "./npc.mjs";

export { showCreature };


/** Picker: the bar becomes about this creature. A path being drawn is saved first; then select and centre on it. */
export async function pickCreature(tokenId) {
  const o = canvas.scene?.tokens.get(tokenId);
  if (!o) return;
  if (isPlanning()) await stopPlanning(true);
  const mount = mountOf(o);
  setShowRider(mount && controlOf(mount) === "controlled" ? o.id : null);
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

/** 0.77.0: a stat block ability's own button: its goal, with the ability picked (level 2 its scope, level 3 the ability). */
export async function startAbility(tokenDoc, { goal, choice, ability }) {
  startPlanning(tokenDoc, () => renderPanel());
  setGoal(goal);
  setGoalChoice(choice);
  if (goal !== "special") setGoalCard(ability);
  record("goal", { token: tokenDoc.uuid, goal, ability, who: game.user.name });
  return renderPanel();
}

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

/** Wire the drawn bar: menus, the goal cards' rows and every button. */
export function wireBar(el, { t, plan, allWaypoints, holds, rider, layout, status, left }) {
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
  for (const b of el.querySelectorAll("[data-fp=tagteam]")) b.addEventListener("click", () => log().guard("panel.tagteam", () => {
    if (sendToGM({ type: "bookMove", what: "tagteam", tokenUuid: t.uuid, other: b.dataset.token }) !== "sent") ui.notifications.warn("Flight Plan: no GM is online.");
  }));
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
  for (const b of el.querySelectorAll("[data-fp=who], [data-fp=showname]")) {
    const go = () => log().guard("panel.who", () => showCreature(b.dataset.token));
    b.addEventListener("click", go);
    b.addEventListener("keydown", ev => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); go(); } });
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
  for (const g of layout.rows.flatMap(r => r.items).filter(i => i.goal)) on(g.fp, () => (g.ability ? startAbility(t, g) : startGoal(t, g.goal)));
  for (const b of el.querySelectorAll("[data-fp=wait]")) {
    b.addEventListener("click", () => log().guard("panel.wait", () => answerWaiting(b.dataset.msg, b.dataset.action)));
  }
  // 05 25.2: the GM's Readied list and its folding rows.
  const tokenOf = b => canvas.scene?.tokens.get(b.dataset.token);
  const onEach = (fp, fn) => {
    for (const b of el.querySelectorAll(`[data-fp=${fp}]`)) b.addEventListener("click", () => log().guard(`panel.${fp}`, () => fn(b)));
  };
  onEach("readied-show", b => pickCreature(b.dataset.token));
  onEach("readied-now", b => { const d = tokenOf(b); if (d) requestReadied(d); });
  onEach("readied-letgo", b => { const d = tokenOf(b); if (d) requestLetGo(d); });
  for (const key of ["wait", "readied"]) {
    onEach(`fold-${key}`, () => game.settings.set(MODULE_ID, "barFolds", { ...barFolds(), [key]: !barFolds()[key] }));
  }
  for (const b of el.querySelectorAll("[data-fp=pick]")) {
    b.addEventListener("click", () => log().guard("panel.pick", () => pickCreature(b.dataset.token)));
  }
  on("goaldash", () => toggleGoalDash());
  onEach("grant", b => Array.from(t.actor?.items ?? []).find(i => i.name === b.dataset.item)?.system?.activities?.contents?.[0]?.use());
  onEach("legendary", b => { legendaryOpened(b.dataset.token); return pickCreature(b.dataset.token); });
  on("plan", () => startPlanning(t, () => renderPanel()));
  on("undo", () => undoPoint());
  on("creatures", () => toggleCreatures());
  for (const b of Array.from(el.querySelectorAll("[data-fp=ctarget]")).filter(b => !b.closest("[data-fp=ccard]"))) b.addEventListener("click", ev => log().guard("panel.ctarget", () => crosshair(b.dataset.token, ev.shiftKey)));
  for (const b of el.querySelectorAll("[data-fp=ctick]")) b.addEventListener("click", () => log().guard("panel.ctick", async () => { tickTarget(b.dataset.token, Number(b.dataset.max) || null); await renderPanel(); }));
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
    if (isPlanning()) await stopPlanning(true, { finished: true });
    return act[b.dataset.act]?.(b);
  }));
  for (const b of el.querySelectorAll("[data-fp=xwho]")) b.addEventListener("click", () => log().guard("panel.xwho", () => setExplore("who", b.dataset.token)));
  for (const b of el.querySelectorAll("[data-fp=xspot]")) b.addEventListener("click", () => log().guard("panel.xspot", () => setExplore("spot", b.dataset.spot)));
  for (const b of el.querySelectorAll("[data-fp=xact]")) b.addEventListener("click", () => log().guard("panel.xact", async () => {
    const { act: what, skill, target, how } = b.dataset;
    if (isPlanning()) await stopPlanning(true, { finished: true });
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
}
