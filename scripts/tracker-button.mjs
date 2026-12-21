/**
 * The Flight Plan button in the combat tracker's header (0.73.0): shows or hides this user's own bar, like the bar's X
 * and the Shift+F key. It reads only this user's own bar, so a player's button tells them nothing about the GM's
 * plans or anyone else's bar.
 *  - Combat on this scene, not started: the button is there but greyed, "opens when combat starts".
 *  - Combat started, bar hidden: pressing it shows the bar.
 *  - Bar open: pressing it hides the bar, as the X does (it comes back on the next turn, or with the button).
 *  - Nobody for the bar to be about (a player with no creature in the fight): greyed, and says why.
 */
import { log } from "./diag.mjs";
import { activeCombat } from "./tokens.mjs";
import { isDismissed } from "./dismiss.mjs";
import { afterDraw, enabled, esc, subject } from "./panel-state.mjs";
import { hideBar, showBar } from "./panel-wire.mjs";

/** An original drawing: a d20 with a feathered wing each side. Heavy strokes so it stays clear at button size. */
export const WINGED_D20 = '<svg class="fp-winged-d20" viewBox="0 0 36 24" width="27" height="18" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round">'
  + '<path d="M18 2 25.5 6.3 25.5 15.7 18 20 10.5 15.7 10.5 6.3Z"/><path d="M18 7.2 22.2 14.2H13.8Z"/>'
  + '<path fill="currentColor" stroke-width="0.8" d="M10.5 7.6C8 4.6 4.6 2.3 0.8 2.2L2.6 5.4 1.2 5.9 4 8.6 2.6 9.3 5.8 11.4 4.8 12.2 8.8 13.4 10.5 13.2Z"/>'
  + '<path fill="currentColor" stroke-width="0.8" transform="matrix(-1 0 0 1 36 0)" d="M10.5 7.6C8 4.6 4.6 2.3 0.8 2.2L2.6 5.4 1.2 5.9 4 8.6 2.6 9.3 5.8 11.4 4.8 12.2 8.8 13.4 10.5 13.2Z"/></svg>';

export const OPEN = "Hide the Flight Plan bar";
export const SHOW = "Show the Flight Plan bar";
export const NOT_STARTED = "The Flight Plan bar opens when combat starts.";
export const NO_ONE_GM = "Select a creature in this combat to open the Flight Plan bar.";
export const NO_ONE_PLAYER = "None of your creatures is in this combat, so there is no Flight Plan bar.";

/** Is this combat on the scene being viewed (a combat with no scene shows on every scene)? */
const onThisScene = combat => !!canvas?.scene && (!combat.scene || combat.scene.id === canvas.scene.id);

/**
 * What the button shows for this user: null for no button, else { open, disabled, title }.
 * @param {Combat} [combat] the combat the tracker shows
 */
export function barButtonState(combat = ui.combat?.viewed ?? game.combat) {
  if (!enabled() || !combat || !onThisScene(combat)) return null;
  if (!combat.started) return { open: false, disabled: true, title: NOT_STARTED };
  if (activeCombat() !== combat) return null;
  if (!subject()) return { open: false, disabled: true, title: game.user.isGM ? NO_ONE_GM : NO_ONE_PLAYER };
  if (isDismissed(combat)) return { open: false, disabled: false, title: SHOW };
  return { open: true, disabled: false, title: OPEN };
}

export function barButtonHtml(state) {
  return `<button type="button" class="fp-bar-button${state.open ? " fp-on" : ""}" aria-pressed="${state.open}" aria-label="${esc(state.title)}" data-tooltip="${esc(state.title)}"${state.disabled ? " disabled" : ""}>${WINGED_D20}</button>`;
}

/** The button: show the bar when it is hidden, hide it when it is open. Returns what it did. */
export async function pressBarButton() {
  const combat = activeCombat();
  if (!enabled() || !combat) return "none";
  if (isDismissed(combat)) { await showBar(); return "shown"; }
  if (!subject()) return "none";
  await hideBar();
  return "hidden";
}

/** renderCombatTracker: one button in the header's controls, drawn fresh each time. */
export function addBarButton(app, element) {
  const root = element?.querySelector ? element : element?.[0];
  if (!root) return;
  root.querySelector(".fp-bar-button")?.remove();
  const state = barButtonState(app?.viewed ?? game.combat);
  if (!state) return;
  const host = root.querySelector(".encounter-controls .control-buttons.right") ?? root.querySelector(".encounter-controls")
    ?? root.querySelector(".combat-tracker-header") ?? root;
  host.insertAdjacentHTML(host === root ? "afterbegin" : "beforeend", barButtonHtml(state));
  host.querySelector(".fp-bar-button")?.addEventListener("click", event => {
    event.preventDefault();
    event.stopPropagation();
    return log().guard("tracker bar button", pressBarButton);
  });
}

/** After each bar draw: every tracker button on the page (sidebar and pop-out) shows the bar as it is now. */
export function syncBarButtons() {
  const buttons = globalThis.document?.querySelectorAll?.(".fp-bar-button");
  if (!buttons?.length) return;
  const state = barButtonState();
  for (const b of buttons) {
    b.hidden = !state;
    if (!state) continue;
    b.classList.toggle("fp-on", state.open);
    b.setAttribute("aria-pressed", String(state.open));
    b.setAttribute("aria-label", state.title);
    b.setAttribute("data-tooltip", state.title);
    b.disabled = state.disabled;
  }
}

/** init (main.mjs): the button on every tracker render, and brought up to date after every bar draw. */
export function registerBarButton() {
  Hooks.on("renderCombatTracker", (app, element) => log().guard("tracker bar button", () => addBarButton(app, element), { notify: false }));
  afterDraw(() => log().guard("bar button", syncBarButtons, { notify: false }));
}
