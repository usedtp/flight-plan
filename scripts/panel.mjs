/**
 * The Flight Plan bar at the bottom of the screen.
 * Player: Plan path (click the map), New leg, Execute / Run on my turn, Stand up, report.
 * GM: movement left for the current combatant, Dash, +5, -5, Run their plan.
 */
import { MODULE_ID, log, safe, sendToGM } from "./log.mjs";
import { standUpCost } from "./geometry.mjs";
import { activeCombat, inCombat, isTurnOf, label, remainingFor, speedFor, actionsOf, updateLedger } from "./tokens.mjs";
import { clearPlan, getPlan, setArmed, submit } from "./plan.mjs";
import { clearAll, isPlanning, legCosts, newLeg, startPlanning, stopPlanning, summary, undoPoint } from "./planner.mjs";
import { reportBar } from "./report.mjs";
import { movedLegs, requestBack, requestExtraMovement } from "./requests.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
let el = null;

function enabled() {
  try { return game.settings.get(MODULE_ID, "enabled"); } catch { return false; }
}

/** Which token the bar is about. */
function subject() {
  if (!canvas?.scene || !activeCombat()) return null;
  if (game.user.isGM) {
    const c = activeCombat();
    return c.combatant?.token && c.combatant.token.parent?.id === canvas.scene.id ? c.combatant.token : null;
  }
  const owned = canvas.scene.tokens.filter(t => t.isOwner && inCombat(t));
  const controlled = owned.find(t => t.object?.controlled);
  return controlled ?? owned.find(t => isTurnOf(t)) ?? owned[0] ?? null;
}

const btn = (fp, icon, text, title = "", cls = "") =>
  `<button type="button" class="${cls}" data-fp="${fp}" title="${esc(title)}"><i class="${icon}"></i> ${esc(text)}</button>`;

export const renderPanel = safe("panel", () => {
  const t = enabled() ? subject() : null;
  if (!t) {
    if (isPlanning()) stopPlanning(true);
    el?.remove(); el = null; return;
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
  const standCost = standUpCost(speedFor(t.actor, ["walk"]));
  const planning = isPlanning(t);

  let status = "";
  let buttons = "";
  if (game.user.isGM) {
    buttons += btn("dash", "fa-solid fa-person-running", "Dash", "Add movement equal to their Speed (Dash, Cunning Action and similar).");
    buttons += btn("plus", "fa-solid fa-plus", "5 ft", "Add 5 ft of movement.");
    buttons += btn("minus", "fa-solid fa-minus", "5 ft", "Remove 5 ft of movement.");
    if (plan) buttons += btn("go", "fa-solid fa-play", "Run their plan", "Run the first leg of their plan now.");
  } else if (planning) {
    const s = summary();
    const first = s?.preview?.[0];
    status = "Click the map to add points. Right-click removes the last one.";
    if (first?.over) status = `Leg 1 is longer than your ${left} ft. The red part won't be reached this turn.`;
    if (s?.preview?.some(p => p?.blocked)) status = "A wall blocks the path. The token will stop at the wall.";
    buttons += btn("undo", "fa-solid fa-rotate-left", "Undo", "Remove the last point (or right-click, or Backspace).");
    buttons += btn("leg", "fa-solid fa-code-branch", "New leg", "Start the next move, for after your action (move, act, move).");
    buttons += btn("wipe", "fa-solid fa-eraser", "Start over");
    buttons += btn("done", "fa-solid fa-check", "Done", "Save the plan (or press Esc).", "fp-primary");
  } else {
    const moved = movedLegs(t).length;
    const total = moved + (plan?.legs.length ?? 0);
    if (plan) {
      const costs = legCosts(t, plan.legs);
      const parts = costs.map((c, i) => `${i === 0 ? "Next" : `Leg ${moved + i + 1}`}: ${c ?? "?"} ft`);
      status = `${moved ? `Moved ${moved} of ${total} legs. ` : ""}${parts.join(" · ")}`;
    } else status = moved ? `Moved ${moved} leg${moved > 1 ? "s" : ""} this turn.` : (myTurn ? "Your turn: plan your path" : "Plan your path before your turn");
    buttons += btn("plan", "fa-solid fa-route", plan ? "Edit plan" : "Plan path", "Click the map to place each turn of your path.");
    if (myTurn && moved) buttons += btn("back", "fa-solid fa-backward-step", "Back", "Undo your last leg this turn and put it back in your plan.");
    if (plan && myTurn) {
      const nextCost = legCosts(t, plan.legs.slice(0, 1))[0];
      buttons += btn("go", "fa-solid fa-forward-step", total > 1 ? `Next (${nextCost ?? "?"} ft)` : "Go", "Move along the next leg. Later legs wait for the next click.", "fp-primary");
    }
    if (plan && !myTurn) {
      buttons += btn("arm", plan.armed ? "fa-solid fa-square-check" : "fa-regular fa-square", "Run on my turn",
        "Move the first leg automatically as soon as your turn starts. Later legs wait for Next.", plan.armed ? "fp-on" : "");
    }
    buttons += btn("extra", "fa-solid fa-person-running", "Extra movement", "Ask the GM for extra movement: amount, reason and how long.");
    if (myTurn && prone && standCost !== null && left >= standCost) {
      buttons += btn("stand", "fa-solid fa-person-arrow-up-from-line", `Stand up (${standCost} ft)`, "Costs half your Speed and removes Prone.");
    }
    if (plan) buttons += btn("clear", "fa-solid fa-xmark", "Clear");
  }

  el.innerHTML = `
    <div class="fp-main">
      <span class="fp-name">${esc(label(t))}</span>
      <span class="fp-left"><b>${left}</b> ft left</span>
      <span class="fp-buttons">${buttons}</span>
    </div>
    ${status ? `<div class="fp-status">${esc(status)}</div>` : ""}`;
  el.append(reportBar({ source: "panel", kind: "panel", text: [`${label(t)}: ${left} ft left`, status], flags: { token: t.uuid, lastMove: t.getFlag(MODULE_ID, "lastMove"), plan } }));

  const on = (fp, fn) => el.querySelector(`[data-fp=${fp}]`)?.addEventListener("click", safe(`panel.${fp}`, fn));
  on("plan", () => startPlanning(t, () => renderPanel()));
  on("undo", () => undoPoint());
  on("leg", () => newLeg());
  on("wipe", () => clearAll());
  on("done", () => stopPlanning(true));
  on("go", () => submit(t));
  on("arm", () => setArmed(t, !plan.armed));
  on("clear", () => clearPlan(t));
  on("back", () => requestBack(t));
  on("extra", () => requestExtraMovement(t));
  on("stand", () => sendToGM({ type: "standUp", tokenUuid: t.uuid }));
  on("dash", () => adjust(t, speedFor(t.actor, actionsOf(allWaypoints)), "Dash"));
  on("plus", () => adjust(t, 5, "+5 ft"));
  on("minus", () => adjust(t, -5, "-5 ft"));
});

async function adjust(tokenDoc, bonus, note) {
  await updateLedger(tokenDoc, { bonus, note });
  log("ledger.adjust", { token: tokenDoc.uuid, bonus, note });
}
