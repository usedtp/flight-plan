/**
 * Route approval and the GM's "Waiting for you" list (05 section 17b.1, 17b.2).
 *
 * World setting "routeApproval" (on by default): a player's route never runs by itself. The player presses
 * Send to GM (or drags on their turn); the bar says "Waiting for the GM" with Take it back. The GM gets a card,
 * and a line in Waiting for you, with Show, Approve, Change and Refuse. Approve runs the leg.
 *
 * The request lives on the token as flags.flight-plan.request = { id, waypoints, by, t } so both sides can draw it.
 * The chat card is the GM's copy. Answering on the card or on the bar runs the same handler, which closes the card,
 * and an answered card drops out of Waiting for you.
 */
import { log } from "./diag.mjs";
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { notifyOwners } from "./gm-messages.mjs";
import { gmOnly, handlers, postCard } from "./cards.mjs";
import { label } from "./tokens.mjs";
import { getPlan, savePlan } from "./plan-store.mjs";
import { plansAsProposal, saveProposal } from "./proposals.mjs";
import { markDone } from "./requests.mjs";
import { howText, routeLine } from "./avoid-core.mjs";
import { goalLine } from "./goal-core.mjs";
import { TELEPORTS } from "./teleport-core.mjs";

/**
 * 17g.4: how the route is travelled and what is used, in words, from the points and the saved plan's Avoid pick and note;
 * 17i: then the goal ("Goal: Get in range of Test Goblin with Longbow").
 * "Walk, Teleport: Misty Step · Avoid: Disengage (Cunning Action), Bonus Action · Note: over the table"
 */
export function routeHow(tokenDoc, waypoints) {
  const plan = getPlan(tokenDoc);
  const name = id => TELEPORTS.find(t => t.id === id)?.name ?? id;
  return routeLine({ how: howText(waypoints, name), avoid: plan?.avoid ?? null, note: plan?.note ?? "", goal: goalLine(plan?.goal) });
}

const gm = () => ChatMessage.getWhisperRecipients("GM").map(u => u.id);
const notify = (tokenDoc, text) => notifyOwners(tokenDoc, text);

export function registerApprovalSetting(rerender = () => {}) {
  if (game.settings.settings?.has?.(`${MODULE_ID}.routeApproval`)) return;
  game.settings.register(MODULE_ID, "routeApproval", {
    name: "Player routes need GM approval",
    hint: "A player's route waits for the GM: Send to GM, then the GM approves, changes or refuses it. Off: routes run at once.",
    scope: "world", config: true, type: Boolean, default: true,
    onChange: () => rerender()
  });
}

export function approvalOn() {
  try { return game.settings.get(MODULE_ID, "routeApproval") === true; } catch { return false; }
}

/** A player's move must be asked for. The GM's never is. */
export const needsApproval = () => approvalOn() && !game.user.isGM;

export const getRequest = tokenDoc => tokenDoc?.getFlag(MODULE_ID, "request") ?? undefined;

/* -------------------------------------------- */
/*  Player                                      */
/* -------------------------------------------- */

/** Player: ask the GM to run this route. */
export async function sendRoute(tokenDoc, waypoints, fromPlan = true) {
  if (!game.users.activeGM) {
    if (!fromPlan) await savePlan(tokenDoc, [{ waypoints }]);
    return ui.notifications.warn("Flight Plan: no GM is online to approve your route. Your plan is saved.");
  }
  const requestId = foundry.utils.randomID();
  const how = routeHow(tokenDoc, waypoints);
  await tokenDoc.setFlag(MODULE_ID, "request", { id: requestId, waypoints, by: game.user.id, t: Date.now(), how });
  sendToGM({ type: "routeRequest", tokenUuid: tokenDoc.uuid, waypoints, fromPlan, requestId, how });
  record("route.request", { token: tokenDoc.uuid, requestId, count: waypoints.length, fromPlan });
}

/** Player: Take it back. */
export async function takeBack(tokenDoc) {
  const req = getRequest(tokenDoc);
  if (!req) return;
  await tokenDoc.unsetFlag(MODULE_ID, "request");
  sendToGM({ type: "routeWithdraw", tokenUuid: tokenDoc.uuid, requestId: req.id });
  record("route.takeBack", { token: tokenDoc.uuid, requestId: req.id });
}

/* -------------------------------------------- */
/*  GM                                          */
/* -------------------------------------------- */

const openRoute = requestId => Array.from(game.messages?.values?.() ?? []).findLast(m =>
  m.flags?.[MODULE_ID]?.kind === "route" && m.flags[MODULE_ID].requestId === requestId && isOpen(m));

/** GM: post the route card. */
export async function onRouteRequest(msg) {
  const tokenDoc = await fromUuid(msg.tokenUuid);
  const user = game.users.get(msg.from);
  if (!tokenDoc || !msg.waypoints?.length) return;
  if (user && !user.isGM && !tokenDoc.testUserPermission(user, "OWNER")) {
    return void log().warn("route request from a user who does not own the token", { token: tokenDoc.uuid, user: user?.name });
  }
  const how = typeof msg.how === "string" && msg.how ? msg.how : routeHow(tokenDoc, msg.waypoints);
  if (getRequest(tokenDoc)?.id !== msg.requestId) {
    await tokenDoc.setFlag(MODULE_ID, "request", { id: msg.requestId, waypoints: msg.waypoints, by: msg.from, t: Date.now(), how });
  }
  const points = msg.waypoints.length;
  return postCard({
    kind: "route",
    whisper: gm(),
    title: "Route request",
    lines: [`${label(tokenDoc)} asks to move along a route (${points} point${points === 1 ? "" : "s"}).`, how ? `How: ${how}` : "", user ? `Sent by ${user.name}.` : ""].filter(Boolean),
    flags: { tokenUuid: tokenDoc.uuid, waypoints: msg.waypoints, fromPlan: !!msg.fromPlan, requestId: msg.requestId, from: msg.from, how },
    buttons: [
      { action: "fp-route-show", label: "Show", icon: "fa-solid fa-eye", gm: true },
      { action: "fp-route-yes", label: "Approve", icon: "fa-solid fa-check", gm: true },
      { action: "fp-route-change", label: "Change", icon: "fa-solid fa-pen", gm: true },
      { action: "fp-route-no", label: "Refuse", icon: "fa-solid fa-xmark", gm: true }
    ]
  });
}

/** Clear the token's request when it is still this one. */
async function clearRequest(tokenDoc, requestId) {
  if (tokenDoc && getRequest(tokenDoc)?.id === requestId) await tokenDoc.unsetFlag(MODULE_ID, "request");
}

const routeOf = async message => {
  const f = message.flags[MODULE_ID];
  return { f, tokenDoc: await fromUuid(f.tokenUuid) };
};

/** GM: Approve runs the leg, as if the player had run it. */
export async function approveRoute(message) {
  const { f, tokenDoc } = await routeOf(message);
  if (!isOpen(message)) return;
  await markDone(message, "Approved");
  await clearRequest(tokenDoc, f.requestId);
  if (!tokenDoc) return;
  notify(tokenDoc, "The GM approved your route.");
  record("route.approved", { token: tokenDoc.uuid, requestId: f.requestId });
  const { executePlan } = await import("./execute.mjs");
  await executePlan({ type: "submit", tokenUuid: tokenDoc.uuid, waypoints: f.waypoints, fromPlan: f.fromPlan, planId: foundry.utils.randomID(), from: f.from });
}

/** GM: Refuse. The player's plan stays. */
export async function refuseRoute(message) {
  const { f, tokenDoc } = await routeOf(message);
  if (!isOpen(message)) return;
  await markDone(message, "Refused");
  await clearRequest(tokenDoc, f.requestId);
  if (!tokenDoc) return;
  if (!f.fromPlan && !getPlan(tokenDoc)) await savePlan(tokenDoc, [{ waypoints: f.waypoints }]);
  notify(tokenDoc, "The GM refused your route. Your plan is kept.");
  record("route.refused", { token: tokenDoc.uuid, requestId: f.requestId });
}

/** GM: Change. The route becomes a suggestion the GM edits and sends back (or, with suggestions off, the plan). */
export async function changeRoute(message, { open = true } = {}) {
  const { f, tokenDoc } = await routeOf(message);
  if (!isOpen(message) || !tokenDoc) return;
  await markDone(message, "Changing it");
  await clearRequest(tokenDoc, f.requestId);
  // The player's Avoid pick and note stay with the route (B122).
  const { avoid = null, note = "" } = getPlan(tokenDoc) ?? {};
  if (plansAsProposal(tokenDoc)) await saveProposal(tokenDoc, [{ waypoints: f.waypoints }], "draft", { avoid, note });
  else await savePlan(tokenDoc, [{ waypoints: f.waypoints }], { avoid, note });
  notify(tokenDoc, "The GM is changing your route.");
  record("route.change", { token: tokenDoc.uuid, requestId: f.requestId });
  if (!open) return;
  tokenDoc.object?.control?.({ releaseOthers: true });
  const { startPlanning } = await import("./planner.mjs");
  const { renderPanel } = await import("./panel.mjs");
  startPlanning(tokenDoc, () => renderPanel());
  renderPanel();
}

/** GM: Show selects the token and centres on it; its route is drawn on the map. */
export async function showRoute(message) {
  const { tokenDoc } = await routeOf(message);
  const o = tokenDoc?.object;
  if (!o) return;
  o.control({ releaseOthers: true });
  canvas.animatePan({ x: o.center.x, y: o.center.y });
}

/** GM: the player took it back. */
export async function onRouteWithdraw(msg) {
  const tokenDoc = await fromUuid(msg.tokenUuid);
  const user = game.users.get(msg.from);
  if (!tokenDoc || (user && !user.isGM && !tokenDoc.testUserPermission(user, "OWNER"))) return;
  const message = openRoute(msg.requestId);
  if (message) await markDone(message, "Taken back by the player");
  await clearRequest(tokenDoc, msg.requestId);
  record("route.withdrawn", { token: tokenDoc.uuid, requestId: msg.requestId });
}

/** Turn start with "Run on my turn": a player's plan is asked for; the GM's own runs. */
export async function runArmed(tokenDoc, plan) {
  const by = game.users.get(plan.by);
  const msg = { type: "submit", tokenUuid: tokenDoc.uuid, waypoints: plan.legs[0].waypoints, fromPlan: true, planId: foundry.utils.randomID(), from: plan.by };
  if (approvalOn() && by && !by.isGM) {
    record("plan.autoAsk", { token: tokenDoc.uuid });
    return onRouteRequest({ ...msg, type: "routeRequest", requestId: foundry.utils.randomID() });
  }
  record("plan.autoRun", { token: tokenDoc.uuid });
  const { executePlan } = await import("./execute.mjs");
  return executePlan(msg);
}

export function registerApprovalButtons() {
  handlers["fp-route-show"] = gmOnly(m => showRoute(m));
  handlers["fp-route-yes"] = gmOnly(m => approveRoute(m));
  handlers["fp-route-change"] = gmOnly(m => changeRoute(m));
  handlers["fp-route-no"] = gmOnly(m => refuseRoute(m));
}

/* -------------------------------------------- */
/*  Waiting for you (17b.2)                     */
/* -------------------------------------------- */

/** The request cards, their answer buttons, and the button that shows a card is still open. */
export const WAIT_KINDS = {
  route: { title: "Route", open: "fp-route-yes", buttons: [["fp-route-show", "Show"], ["fp-route-yes", "Approve"], ["fp-route-change", "Change"], ["fp-route-no", "Refuse"]] },
  extra: { title: "More movement", open: "fp-extra-yes", buttons: [["fp-extra-yes", "Approve"], ["fp-extra-no", "Deny"]] },
  allow: { title: "Ask to allow", open: "fp-allow-yes", buttons: [["fp-allow-yes", "Allow"], ["fp-allow-no", "Refuse"]] },
  wallask: { title: "What is beyond", open: "fp-wall-answer", buttons: [["fp-wall-answer", "Answer"]] },
  back: { title: "Undo leg", open: "fp-back-yes", buttons: [["fp-back-yes", "Allow undo"], ["fp-back-no", "Refuse"]] }
};

/** A request card nobody has answered: its answer button is still on it. */
export function isOpen(message) {
  const kind = WAIT_KINDS[message?.flags?.[MODULE_ID]?.kind];
  return !!kind && String(message.content ?? "").includes(`data-action="${kind.open}"`);
}

const nameOfToken = uuid => { try { return fromUuidSync(uuid)?.name ?? "?"; } catch { return "?"; } };

/** One line per open request, oldest first. Pure apart from nameOf. */
export function waitingList(messages, nameOf = nameOfToken) {
  return Array.from(messages ?? []).filter(isOpen).map(m => {
    const f = m.flags[MODULE_ID];
    const kind = WAIT_KINDS[f.kind];
    const extra = f.kind === "extra" && f.amount ? `, +${f.amount} ft` : f.kind === "route" && f.how ? `. ${f.how}` : "";
    return { id: m.id, kind: f.kind, tokenUuid: f.tokenUuid, text: `${kind.title}: ${nameOf(f.tokenUuid)}${extra}`, buttons: kind.buttons.map(([action, text]) => ({ action, label: text })) };
  });
}

/** Open requests for one token (the picker shows the count). */
export const waitingCount = (messages, tokenUuid) => Array.from(messages ?? []).filter(m => isOpen(m) && m.flags[MODULE_ID].tokenUuid === tokenUuid).length;

/** Open requests by token uuid, from one pass over the chat log (FP-2: the picker used one pass per creature). */
export function waitingByToken(messages) {
  const out = new Map();
  for (const m of messages ?? []) {
    if (!isOpen(m)) continue;
    const uuid = m.flags[MODULE_ID].tokenUuid;
    out.set(uuid, (out.get(uuid) ?? 0) + 1);
  }
  return out;
}

export const allMessages = () => Array.from(game.messages?.values?.() ?? []);

/** GM: answer from the bar. Runs the card's own handler, so the card closes too. */
export async function answerWaiting(messageId, action) {
  const message = game.messages?.get?.(messageId);
  const fn = handlers[action];
  if (!message || !fn) return ui.notifications.warn("Flight Plan: that request is gone.");
  record("waiting.answer", { message: messageId, action });
  return fn(message, { dataset: {} }, null);
}
