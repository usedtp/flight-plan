/**
 * The Flight Plan bar at the bottom of the screen.
 * Player: Plan path (click the map), New leg, Execute / Run on my turn, Stand up, report.
 * GM: movement left for the current combatant, Dash, +5, -5, Run their plan.
 */
import { log } from "./diag.mjs";
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { standUpCost } from "./geometry.mjs";
import { activeCombat, inCombat, isTurnOf, label, remainingFor, speedFor, actionsOf, updateLedger } from "./tokens.mjs";
import { dismiss, isDismissed, restore } from "./dismiss.mjs";
import { clearPlan, getPlan, setArmed, submit } from "./plan.mjs";
import { clearAll, isPlanning, legCosts, newLeg, startPlanning, stopPlanning, summary, undoPoint } from "./planner.mjs";
import { reportBar } from "./report.mjs";
import { addGrip, applyPos } from "./drag.mjs";
import { isDisengaged, requestDisengage } from "./disengage.mjs";
import { movedLegs, requestBack, requestExtraMovement, undoLastLeg } from "./requests.mjs";
import { reactionUsed, toggleReaction, trackingOn } from "./reaction.mjs";
import { askAllow, describeOverride, getOverride, openOverrideMenu } from "./override.mjs";
import { cantOpportunityAttack, effectsOn, openEffectsMenu } from "./blocks.mjs";
import { acceptProposal, declineProposal, getProposal, plansAsProposal, sendProposal, takeProposalForEdit, withdrawProposal } from "./proposals.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
let el = null;

function enabled() {
  try { return game.settings.get(MODULE_ID, "enabled"); } catch { return false; }
}

/** Which token the bar is about. */
function subject() {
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
  return controlled ?? owned.find(t => isTurnOf(t)) ?? owned[0] ?? null;
}

const btn = (fp, icon, text, title = "", cls = "") =>
  `<button type="button" class="${cls}" data-fp="${fp}" title="${esc(title)}"><i class="${icon}"></i> ${esc(text)}</button>`;

export const renderPanel = () => log().guard("panel", () => {
  const t = enabled() ? subject() : null;
  if (!t || isDismissed(activeCombat())) {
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
  const disengaged = isDisengaged(t);
  const reaction = reactionUsed(t);
  const override = getOverride(t);
  const blocked = cantOpportunityAttack(t);

  let status = "";
  let buttons = "";
  if (game.user.isGM && !planning) {
    // GM: plan for NPCs (or anyone), step legs, adjust movement.
    const moved = movedLegs(t).length;
    if (plan) status = legCosts(t, plan.legs).map((c, i) => `${i === 0 ? "Next" : `Leg ${moved + i + 1}`}: ${c ?? "?"} ft`).join(" · ");
    if (plansAsProposal(t)) {
      const prop = getProposal(t);
      if (prop) status = prop.status === "sent" ? "Suggested path sent. Waiting for the player." : "Suggested path ready to send.";
      if (plan) status += ` Their own plan: ${legCosts(t, plan.legs).map(c => `${c ?? "?"} ft`).join(" · ")}.`;
      buttons += btn("plan", "fa-solid fa-route", prop ? "Edit suggestion" : "Suggest path", "Plan a path and send it to the player to accept.");
      if (prop && prop.status !== "sent") buttons += btn("send", "fa-solid fa-paper-plane", "Send to player", "", "fp-primary");
      if (prop) buttons += btn("withdraw", "fa-solid fa-trash", "Withdraw");
    } else {
      buttons += btn("plan", "fa-solid fa-route", plan ? "Edit plan" : "Plan path", "Click the map to place each turn of this token's path.");
    }
    if (moved) buttons += btn("gmback", "fa-solid fa-backward-step", "Back", "Undo this token's last leg this turn.");
    if (plan) buttons += btn("go", "fa-solid fa-forward-step", "Next", "Move along the next leg now.", "fp-primary");
    buttons += btn("disengage", "fa-solid fa-person-walking-arrow-right", "Disengage", "This turn their movement provokes no Opportunity Attacks. Click again to remove.", disengaged ? "fp-on" : "");
    if (trackingOn()) {
      buttons += btn("reaction", "fa-solid fa-reply", "Reaction", reaction ? `Used (${reaction.what}). Click to give it back.` : "Mark their Reaction as used.", reaction ? "fp-on" : "");
    }
    buttons += btn("override", "fa-solid fa-unlock-keyhole", "Override", "Rule of cool: allow this plan, free move, no pauses, ignore terrain, set movement left.", override ? "fp-on" : "");
    if (effectsOn()) buttons += btn("effects", "fa-solid fa-hourglass-half", "Effects", "Block Reactions or Opportunity Attacks, change Speed, set Spirit Guardians.", blocked ? "fp-on" : "");
    buttons += btn("dash", "fa-solid fa-person-running", "Dash", "Add movement equal to their Speed (Dash, Cunning Action and similar).");
    buttons += btn("plus", "fa-solid fa-plus", "5 ft", "Add 5 ft of movement.");
    buttons += btn("minus", "fa-solid fa-minus", "5 ft", "Remove 5 ft of movement.");
    if (plan) buttons += btn("clear", "fa-solid fa-xmark", "Clear");
  } else if (planning) {
    const s = summary();
    const first = s?.preview?.[0];
    status = "Click or tap the map to add points. To remove the last one: right-click, two-finger tap, Ctrl+click (Mac) or Backspace. Enter saves.";
    if (first?.over) status = `Leg 1 is longer than the ${left} ft left. The red part won't be reached this turn.`;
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
    const prop = getProposal(t);
    if (prop?.status === "sent") {
      status = "The GM suggested a path (white on the map). " + status;
      buttons += btn("accept", "fa-solid fa-check", "Accept", "Make the GM's path your plan.", "fp-primary");
      buttons += btn("edit", "fa-solid fa-pen", "Edit", "Change the GM's path before using it.");
      buttons += btn("decline", "fa-solid fa-xmark", "Decline", "Keep your own plan.");
    }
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
    if (plan && !override?.allow && !override?.free) {
      const nextCost = legCosts(t, plan.legs.slice(0, 1))[0];
      if (nextCost > left) buttons += btn("ask", "fa-solid fa-hand", "Ask GM to allow", "Your path is longer than the movement left.");
    }
    if (myTurn && !disengaged) buttons += btn("disengage", "fa-solid fa-person-walking-arrow-right", "Disengage", "Take the Disengage action: your movement this turn provokes no Opportunity Attacks.");
    buttons += btn("extra", "fa-solid fa-person-running", "Extra movement", "Ask the GM for extra movement: amount, reason and how long.");
    if (myTurn && prone && standCost !== null && left >= standCost) {
      buttons += btn("stand", "fa-solid fa-person-arrow-up-from-line", `Stand up (${standCost} ft)`, "Costs half your Speed and removes Prone.");
    }
    if (plan) buttons += btn("clear", "fa-solid fa-xmark", "Clear");
  }

  buttons += btn("dismiss", "fa-solid fa-xmark", "", "Hide this bar.", "fp-dismiss");

  el.innerHTML = `
    <div class="fp-main">
      <span class="fp-name">${esc(label(t))}</span>
      <span class="fp-left"><b>${left}</b> ft left${disengaged ? " · Disengaged" : ""}${reaction ? " · Reaction used" : ""}${blocked ? ` · ${esc(blocked)}` : ""}${override ? ` · <span title="${esc(describeOverride(override))}">GM override</span>` : ""}</span>
      <span class="fp-buttons">${buttons}</span>
    </div>
    ${status ? `<div class="fp-status">${esc(status)}</div>` : ""}`;
  addGrip(el);
  applyPos(el);
  el.append(reportBar({ source: "panel", kind: "panel", text: [`${label(t)}: ${left} ft left`, status], flags: { token: t.uuid, lastMove: t.getFlag(MODULE_ID, "lastMove"), plan } }));

  const on = (fp, fn) => el.querySelector(`[data-fp=${fp}]`)?.addEventListener("click", ev => log().guard(`panel.${fp}`, () => fn(ev)));
  on("dismiss", () => hideBar());
  on("plan", () => startPlanning(t, () => renderPanel()));
  on("undo", () => undoPoint());
  on("leg", () => newLeg());
  on("wipe", () => clearAll());
  on("done", () => stopPlanning(true));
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
  on("override", () => openOverrideMenu(t));
  on("effects", () => openEffectsMenu(t));
  on("ask", () => askAllow(t));
  on("stand", () => { if (sendToGM({ type: "standUp", tokenUuid: t.uuid }) !== "sent") ui.notifications.warn("Flight Plan: no GM is online to apply Stand up."); });
  on("dash", () => adjust(t, speedFor(t.actor, actionsOf(allWaypoints)), "Dash"));
  on("plus", () => adjust(t, 5, "+5 ft"));
  on("minus", () => adjust(t, -5, "-5 ft"));
});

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
