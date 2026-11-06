/**
 * Flight Plan: players draw a path, submit it on their turn, and the token walks it.
 * Movement is priced by dnd5e and Foundry, stops when movement runs out,
 * and pauses before each Opportunity Attack for the GM.
 */
import { MODULE_ID, CHANNEL, log, safe, fail, captureGlobalErrors, resendQueued, receiveLog, flush } from "./log.mjs";
import { onPreMoveToken, drawPlans, getPlan } from "./plan.mjs";
import { refreshPlanner } from "./planner.mjs";
import { executePlan, resolvePause, rollback } from "./execute.mjs";
import { onMoveToken } from "./npc-oa.mjs";
import { handlers, registerCardHooks } from "./cards.mjs";
import { renderPanel } from "./panel.mjs";
import { ReportsApp, storeReport } from "./report.mjs";
import { label, speedFor, updateLedger, remainingFor } from "./tokens.mjs";
import { standUpCost } from "./geometry.mjs";
import { onExtraRequest, approveExtra, denyExtra, onBack, undoLastLeg, markDone } from "./requests.mjs";

Hooks.once("init", () => {
  game.settings.register(MODULE_ID, "enabled", {
    name: "Enable Flight Plan",
    hint: "During combat, players' drags become movement plans that run on their turn.",
    scope: "world", config: true, type: Boolean, default: true,
    onChange: () => { renderPanel(); drawPlans(); }
  });
  game.settings.register(MODULE_ID, "debug", {
    name: "Debug logging",
    hint: "Write every plan, cost and pause to the browser console (F12). Turn on when reporting a problem.",
    scope: "client", config: true, type: Boolean, default: false
  });
  game.settings.register(MODULE_ID, "reports", { scope: "world", config: false, type: Array, default: [] });
  game.settings.registerMenu(MODULE_ID, "reportsMenu", {
    name: "Reports",
    label: "Flight Plan reports",
    hint: "Read the Error and Unclear reports sent from movement cards and the Flight Plan bar.",
    icon: "fa-solid fa-flag",
    type: ReportsApp,
    restricted: true
  });
  captureGlobalErrors();
  // Register card hooks early so cards rendered while the world loads get their buttons.
  registerCardHooks();
  registerButtons();
});

Hooks.once("ready", safe("ready", () => {
  game.socket.on(CHANNEL, safe("socket", onSocket));
  setTimeout(() => resendQueued(), 3000);
  log("ready", { gm: game.user.isGM });
  renderPanel();
}));

/* -------------------------------------------- */
/*  Hooks                                       */
/* -------------------------------------------- */

Hooks.on("preMoveToken", safe("preMoveToken", onPreMoveToken, undefined));
Hooks.on("moveToken", safe("moveToken", onMoveToken));
Hooks.on("canvasReady", safe("canvasReady", () => { drawPlans(); renderPanel(); }));
Hooks.on("updateToken", safe("updateToken", (doc, change) => {
  if (doc.parent?.id !== canvas?.scene?.id) return;
  if (change.flags?.[MODULE_ID] !== undefined || "x" in change || "y" in change || "_movementHistory" in change) drawPlans();
  renderPanel();
  refreshPlanner();
}));
Hooks.on("controlToken", safe("controlToken", () => renderPanel()));
Hooks.on("updateCombat", safe("updateCombat", () => { renderPanel(); drawPlans(); }));
Hooks.on("deleteCombat", safe("deleteCombat", () => renderPanel()));
Hooks.on("combatTurnChange", safe("combatTurnChange", async combat => {
  const t = combat.combatant?.token;
  const plan = t ? getPlan(t) : null;
  if (!plan) return;
  // "Run on my turn": the GM's browser starts the first leg as the turn begins.
  if (plan.armed && game.user.isActiveGM) {
    log("plan.autoRun", { token: t.uuid });
    await executePlan({ type: "submit", tokenUuid: t.uuid, waypoints: plan.legs[0].waypoints, fromPlan: true, planId: foundry.utils.randomID(), from: plan.by });
    return;
  }
  if (!plan.armed && t.isOwner && !game.user.isGM) {
    ui.notifications.info("Your turn. Your plan is ready: press Execute on the Flight Plan bar.");
  }
}));
Hooks.on("updateActor", safe("updateActor", () => renderPanel()));
Hooks.on("userConnected", safe("userConnected", (user, connected) => {
  if (connected && user.isGM) setTimeout(() => resendQueued(), 3000);
}));

/* -------------------------------------------- */
/*  Socket                                      */
/* -------------------------------------------- */

async function onSocket(msg) {
  if (!msg?.type) return;
  // Messages for players
  if (msg.type === "notify") {
    const t = await fromUuid(msg.tokenUuid);
    if (!t || game.user.isGM || !t.isOwner) return;
    ui.notifications.info(msg.text);
    if (msg.openSheet) t.actor?.sheet?.render(true);
    return;
  }
  // Everything else is for the active GM
  if (!game.user.isActiveGM) return;
  switch (msg.type) {
    case "submit": return executePlan(msg);
    case "standUp": return standUp(msg);
    case "extraRequest": return onExtraRequest(msg);
    case "back": return onBack(msg);
    case "report": return storeReport(msg.report);
    case "log": return receiveLog(msg.entry);
  }
}

/** Stand up: costs half Speed and removes Prone (PHB, Prone condition). GM side. */
async function standUp(msg) {
  const t = await fromUuid(msg.tokenUuid);
  const user = game.users.get(msg.from);
  if (!t?.actor || (user && !t.testUserPermission(user, "OWNER"))) return;
  if (!t.actor.statuses.has("prone")) return;
  const cost = standUpCost(speedFor(t.actor, ["walk"]));
  if (cost === null) return ui.notifications.warn(`Flight Plan: ${label(t)} has Speed 0 and can't stand up.`);
  if (remainingFor(t, ["walk"]) < cost) return ui.notifications.warn(`Flight Plan: ${label(t)} doesn't have ${cost} ft left to stand up.`);
  await updateLedger(t, { extra: cost, note: `Stand up (${cost} ft)` });
  await t.actor.toggleStatusEffect("prone", { active: false });
  log("standUp", { token: t.uuid, cost });
}

/* -------------------------------------------- */
/*  Card buttons                                */
/* -------------------------------------------- */

function registerButtons() {
  const gmOnly = fn => async (...args) => {
    if (!game.user.isGM) return ui.notifications.warn("Flight Plan: only the GM can use this button.");
    return fn(...args);
  };
  handlers["fp-continue"] = gmOnly(m => resolvePause(m.getFlag(MODULE_ID, "planId"), "continue"));
  handlers["fp-stop"] = gmOnly(m => resolvePause(m.getFlag(MODULE_ID, "planId"), "stop"));
  handlers["fp-rollback"] = gmOnly(m => rollback(m.getFlag(MODULE_ID, "tokenUuid"), m.getFlag(MODULE_ID, "movementIds"), m.getFlag(MODULE_ID, "original"), m.getFlag(MODULE_ID, "laterLegs")));
  handlers["fp-reaction"] = gmOnly(async (m, button, root) => {
    const uuid = root.querySelector("select[data-fp=reaction]")?.value;
    const activity = uuid ? await fromUuid(uuid) : null;
    if (!activity) return ui.notifications.warn("Flight Plan: that reaction could not be found.");
    log("reaction.use", { activity: uuid, planId: m.getFlag(MODULE_ID, "planId") });
    await activity.use();
  });
  handlers["fp-extra-yes"] = gmOnly(m => approveExtra(m));
  handlers["fp-extra-no"] = gmOnly(m => denyExtra(m));
  handlers["fp-back-yes"] = gmOnly(async m => {
    const t = await fromUuid(m.getFlag(MODULE_ID, "tokenUuid"));
    if (t) await undoLastLeg(t);
    await markDone(m, "Undo allowed");
  });
  handlers["fp-back-no"] = gmOnly(async m => {
    const t = await fromUuid(m.getFlag(MODULE_ID, "tokenUuid"));
    if (t) game.socket.emit(CHANNEL, { type: "notify", tokenUuid: t.uuid, text: "The GM kept your last move." });
    await markDone(m, "Undo refused");
  });
  handlers["fp-grant"] = gmOnly(async (m, button) => {
    const pc = await fromUuid(button.dataset.value);
    const npc = await fromUuid(m.getFlag(MODULE_ID, "npc"));
    if (!pc) return;
    game.socket.emit(CHANNEL, {
      type: "notify", tokenUuid: pc.uuid, openSheet: true,
      text: `Opportunity Attack: ${label(npc)} left your reach. Make one melee attack with your Reaction.`
    });
    log("npc.granted", { pc: pc.uuid, npc: npc?.uuid });
    ui.notifications.info(`Flight Plan: Opportunity Attack granted to ${label(pc)}.`);
  });
}

// Make the flush and the manual tools reachable from the console for troubleshooting.
globalThis.FlightPlan = { flush, log, version: () => game.modules.get(MODULE_ID)?.version };
