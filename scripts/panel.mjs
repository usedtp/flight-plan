/**
 * The small Flight Plan bar at the bottom of the screen.
 * Player: movement left, Go, Clear, Stand up, report.
 * GM: movement left for the current combatant, Dash, +5, -5.
 */
import { MODULE_ID, log, safe, sendToGM } from "./log.mjs";
import { standUpCost } from "./geometry.mjs";
import { activeCombat, inCombat, isTurnOf, label, remainingFor, speedFor, actionsOf } from "./tokens.mjs";
import { clearPlan, submit } from "./plan.mjs";
import { reportBar } from "./report.mjs";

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

export const renderPanel = safe("panel", () => {
  const t = enabled() ? subject() : null;
  if (!t) { el?.remove(); el = null; return; }
  if (!el) {
    el = document.createElement("div");
    el.id = "flight-plan-panel";
    document.body.append(el);
  }
  const plan = t.getFlag(MODULE_ID, "plan");
  const actions = actionsOf(plan?.waypoints ?? []);
  const left = remainingFor(t, actions);
  const myTurn = isTurnOf(t);
  const prone = t.actor?.statuses?.has("prone");
  const standCost = standUpCost(speedFor(t.actor, ["walk"]));

  const btn = (fp, icon, text, title = "") => `<button type="button" data-fp="${fp}" title="${esc(title)}"><i class="${icon}"></i> ${esc(text)}</button>`;
  let buttons = "";
  if (game.user.isGM) {
    buttons += btn("dash", "fa-solid fa-person-running", "Dash", "Add movement equal to their Speed (Dash, Cunning Action and similar).");
    buttons += btn("plus", "fa-solid fa-plus", "5 ft", "Add 5 ft of movement.");
    buttons += btn("minus", "fa-solid fa-minus", "5 ft", "Remove 5 ft of movement.");
    if (plan?.waypoints?.length) buttons += btn("go", "fa-solid fa-play", "Run their plan");
  } else {
    if (myTurn && plan?.waypoints?.length) buttons += btn("go", "fa-solid fa-play", "Go", "Move along your plan.");
    if (myTurn && prone && standCost !== null && left >= standCost) buttons += btn("stand", "fa-solid fa-person-arrow-up-from-line", `Stand up (${standCost} ft)`);
    if (plan?.waypoints?.length) buttons += btn("clear", "fa-solid fa-xmark", "Clear plan");
  }

  const status = plan?.waypoints?.length
    ? (myTurn ? "Plan ready" : "Plan saved for your turn")
    : (myTurn ? "Drag your token to move" : "Drag your token to plan");
  el.innerHTML = `
    <div class="fp-main">
      <span class="fp-name">${esc(label(t))}</span>
      <span class="fp-left"><b>${left}</b> ft left</span>
      <span class="fp-status">${game.user.isGM ? "" : esc(status)}</span>
      <span class="fp-buttons">${buttons}</span>
    </div>`;
  el.append(reportBar({ source: "panel", kind: "panel", text: [`${label(t)}: ${left} ft left`, status], flags: { token: t.uuid, lastMove: t.getFlag(MODULE_ID, "lastMove"), plan } }));

  const on = (fp, fn) => el.querySelector(`[data-fp=${fp}]`)?.addEventListener("click", safe(`panel.${fp}`, fn));
  on("go", () => submit(t));
  on("clear", () => clearPlan(t));
  on("stand", () => sendToGM({ type: "standUp", tokenUuid: t.uuid }));
  on("dash", () => adjust(t, speedFor(t.actor, actions), "Dash"));
  on("plus", () => adjust(t, 5, "+5 ft"));
  on("minus", () => adjust(t, -5, "-5 ft"));
});

async function adjust(tokenDoc, bonus, note) {
  const { updateLedger } = await import("./tokens.mjs");
  await updateLedger(tokenDoc, { bonus, note });
  log("ledger.adjust", { token: tokenDoc.uuid, bonus, note });
}
