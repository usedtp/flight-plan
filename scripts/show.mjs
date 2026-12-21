/**
 * Show a creature (B94, 05 26.2 and 26.3): sheet, map and ping, from the bar, the readied list and the combat tracker.
 * And numbers for creatures of one name added to a combat (26.5).
 */
import { log } from "./diag.mjs";
import { MODULE_ID } from "./movement-log.mjs";
import { sameNameNumbers, showPlan } from "./show-core.mjs";

/** Open the sheet, centre the map on the token and ping it, as far as this user may see it. */
export async function showToken(doc, actor = doc?.actor) {
  const sameScene = !!doc && doc.parent?.id === canvas.scene?.id;
  const token = sameScene ? doc.object : null;
  const plan = showPlan({
    observer: !!actor?.testUserPermission?.(game.user, "OBSERVER"), visible: !!token && token.isVisible !== false,
    hidden: !!doc?.hidden, sameScene, isGM: !!game.user.isGM
  });
  if (plan.sheet) actor.sheet?.render(true);
  if (!sameScene) ui.notifications.info("Not on this scene");
  if (!plan.pan) return;
  const c = token.center;
  await canvas.animatePan({ x: c.x, y: c.y });
  // canvas.ping goes to every user: a hidden token is drawn on this screen only.
  if (plan.ping === "local") canvas.controls.drawPing(c, { user: game.user });
  else canvas.ping?.(c);
}

export async function showCreature(tokenId) {
  const doc = canvas.scene?.tokens.get(tokenId);
  if (doc) return showToken(doc);
}

/* ---- the combat tracker ---- */

const BUTTON = `<button type="button" class="inline-control icon fa-solid fa-location-crosshairs fp-show" data-action="fpShowCreature" aria-label="Show: sheet, map and ping" title="Show: sheet, map and ping"></button>`;
const mode = () => game.settings.get(MODULE_ID, "trackerShow");
const wired = new WeakSet();

/** A click on the tracker: the Show button, or the name with that setting. Runs before Foundry's own click. */
function onTrackerClick(app, event) {
  const { target } = event;
  const button = target.closest(".fp-show");
  const name = !button && mode() === "name" && !target.closest("button, a, input, .token-effects") && target.closest(".token-name");
  if (!button && !name) return;
  event.preventDefault();
  event.stopPropagation();
  if (event.type === "dblclick") return;
  const combatant = app.viewed?.combatants.get(target.closest("[data-combatant-id]")?.dataset.combatantId);
  if (!combatant) return;
  // What Foundry's own click on the name does: control the token when it is yours.
  if (name) combatant.token?.object?.control({ releaseOthers: true });
  return log().guard("tracker.show", () => showToken(combatant.token, combatant.actor ?? combatant.token?.actor));
}

/** renderCombatTracker: the buttons, and one click listener on the tracker. */
export function addShowControls(app, element) {
  const root = element?.[0] ?? element;
  if (!root) return;
  if (mode() === "icon") {
    for (const row of root.querySelectorAll("li.combatant[data-combatant-id]")) {
      if (!row.querySelector(".fp-show")) row.insertAdjacentHTML("beforeend", BUTTON);
    }
  }
  if (wired.has(root)) return;
  wired.add(root);
  for (const type of ["click", "dblclick"]) root.addEventListener(type, event => onTrackerClick(app, event), true);
}

/* ---- same names ---- */

async function numberNames(combatant) {
  // flightPlanKeepNames: a self-test run places creatures of one name and asserts it.
  if (!game.user.isActiveGM || globalThis.flightPlanKeepNames || !game.settings.get(MODULE_ID, "numberSameNames")) return;
  const combat = combatant.parent, scene = canvas.scene;
  if (!combat || !scene || combatant.sceneId !== scene.id) return;
  const entries = Array.from(combat.turns?.length ? combat.turns : combat.combatants).filter(c => c.sceneId === scene.id);
  const tokens = [...new Set(entries.map(c => scene.tokens.get(c.tokenId)).filter(Boolean))];
  const names = sameNameNumbers(tokens.map(t => t.name));
  for (const [i, t] of tokens.entries()) {
    const old = t.name;
    if (names[i] === old) continue;
    await t.update({ name: names[i] });
    // The tracker keeps the name it first read: set it on the combatant too, unless it was given a name of its own.
    for (const c of entries.filter(x => x.tokenId === t.id)) {
      if (!c._source?.name || c._source.name === old) await c.update({ name: names[i] });
    }
  }
}

let queue = Promise.resolve();
/** createCombatant: one at a time, so creatures added together never take the same number. */
export function onCombatantCreated(combatant) {
  queue = queue.then(() => numberNames(combatant)).catch(err => log().error("number same names", err));
  return queue;
}
