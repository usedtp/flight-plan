/**
 * Plan-ready mark on the combat tracker (0.47.0): a route icon beside each creature that has a saved path, so the
 * GM sees before a turn who is ready and who still has to plan. The GM sees every mark, a player only their own.
 */
import { MODULE_ID } from "./movement-log.mjs";
import { getPlan } from "./plan-store.mjs";

/** The tooltip for a saved plan: its goal, and whether it runs by itself when the turn starts. */
export function planMarkTitle(plan) {
  const goal = plan?.goal?.label ? `: ${plan.goal.label}` : "";
  return `Path planned${goal}${plan?.armed ? " (runs when the turn starts)" : ""}`;
}

/** The marks to show in this combat for the signed-in user: [{ combatantId, title, armed }]. */
export function planMarks(combat, user = game.user) {
  const out = [];
  for (const cb of Array.from(combat?.combatants ?? [])) {
    const token = cb.token;
    if (!token || !(user?.isGM || token.isOwner || cb.isOwner)) continue;
    const plan = getPlan(token);
    if (plan) out.push({ combatantId: cb.id, title: planMarkTitle(plan), armed: !!plan.armed });
  }
  return out;
}

const esc = s => foundry.utils.escapeHTML(s);

/** renderCombatTracker: add the marks to the rows. */
export function markPlans(app, element) {
  const root = element?.querySelectorAll ? element : element?.[0];
  const combat = app?.viewed ?? game.combat;
  if (!root || !combat) return;
  for (const m of planMarks(combat)) {
    const row = root.querySelector(`[data-combatant-id="${m.combatantId}"]`);
    if (!row || row.querySelector(".fp-plan-ready")) continue;
    const icon = m.armed ? "fa-solid fa-route fp-plan-ready fp-plan-armed" : "fa-solid fa-route fp-plan-ready";
    (row.querySelector(".token-name") ?? row).insertAdjacentHTML("beforeend", `<i class="${icon}" data-tooltip="${esc(m.title)}" aria-label="${esc(m.title)}"></i>`);
  }
}

/** Did this token update add, change or remove its saved plan? Foundry v14 shows a removal as plan: ForcedDeletion. */
export function planChanged(change) {
  const f = change?.flags?.[MODULE_ID];
  return !!f && typeof f === "object" && "plan" in f;
}

/** updateToken: redraw the tracker when a creature in the shown combat gets or loses a plan. */
export function onPlanChange(tokenDoc, change) {
  if (!planChanged(change)) return false;
  const combat = ui.combat?.viewed ?? game.combat;
  if (!Array.from(combat?.combatants ?? []).some(cb => cb.tokenId === tokenDoc?.id)) return false;
  ui.combat?.render?.();
  return true;
}
