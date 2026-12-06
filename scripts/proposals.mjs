/**
 * GM-proposed plans (world setting "GM can propose paths").
 * The GM plans a path for a player character and sends it. The player sees it drawn on the map
 * and chooses Accept, Edit or Decline. Accepting makes it their plan; nothing moves until they run it.
 *
 * Stored on the token: flags.flight-plan.proposal = { legs, by, status: "draft"|"sent", t, avoid, note }
 * avoid and note (17g, B59) are the Avoid pick and the "Something else..." note; they become the plan's on Accept or Edit.
 */
import { MODULE_ID, CHANNEL, record, sendToGM } from "./movement-log.mjs";
import { label } from "./tokens.mjs";
import { getPlan, savePlan } from "./plan.mjs";

export function proposalsOn() {
  try { return game.settings.get(MODULE_ID, "gmProposals"); } catch { return false; }
}

/** Should the GM's planner write a proposal (instead of the plan) for this token? */
export function plansAsProposal(tokenDoc) {
  return game.user.isGM && proposalsOn() && tokenDoc.hasPlayerOwner;
}

export function getProposal(tokenDoc) {
  const p = tokenDoc?.getFlag(MODULE_ID, "proposal");
  const legs = (p?.legs ?? []).filter(l => l?.waypoints?.length);
  return legs.length ? { ...p, legs } : null;
}

export async function saveProposal(tokenDoc, legs, status = "draft", { avoid = null, note = "" } = {}) {
  const clean = (legs ?? []).filter(l => l?.waypoints?.length);
  await tokenDoc.unsetFlag(MODULE_ID, "proposal");
  if (!clean.length) return;
  await tokenDoc.setFlag(MODULE_ID, "proposal", { legs: clean, by: game.user.id, status, t: Date.now(), avoid, note });
}

/** GM: send the draft to the player. */
export async function sendProposal(tokenDoc) {
  const p = getProposal(tokenDoc);
  if (!p) return ui.notifications.warn("Flight Plan: plan a path for this character first.");
  await tokenDoc.setFlag(MODULE_ID, "proposal", { ...p, status: "sent", t: Date.now() });
  game.socket.emit(CHANNEL, { type: "notify", tokenUuid: tokenDoc.uuid, text: "The GM suggested a path for you. Review it on the Flight Plan bar." });
  record("proposal.sent", { token: tokenDoc.uuid, legs: p.legs.length });
  ui.notifications.info(`Flight Plan: path sent to ${label(tokenDoc)}'s player.`);
}

/** GM: withdraw a proposal. */
export async function withdrawProposal(tokenDoc) {
  await tokenDoc.unsetFlag(MODULE_ID, "proposal");
  record("proposal.withdrawn", { token: tokenDoc.uuid });
}

/** Player: accept. The proposal becomes their plan (replacing any plan they had). */
export async function acceptProposal(tokenDoc) {
  const p = getProposal(tokenDoc);
  if (!p) return;
  await savePlan(tokenDoc, p.legs, { armed: false, avoid: p.avoid ?? null, note: p.note ?? "" });
  await tokenDoc.unsetFlag(MODULE_ID, "proposal");
  sendToGM({ type: "proposalReply", tokenUuid: tokenDoc.uuid, answer: "accepted" });
  record("proposal.accepted", { token: tokenDoc.uuid });
}

/** Player: decline. Their own plan, if any, stays. */
export async function declineProposal(tokenDoc) {
  await tokenDoc.unsetFlag(MODULE_ID, "proposal");
  sendToGM({ type: "proposalReply", tokenUuid: tokenDoc.uuid, answer: "declined" });
  record("proposal.declined", { token: tokenDoc.uuid });
}

/** Player: edit. The proposal is loaded into their planner; saving makes it their plan. */
export async function takeProposalForEdit(tokenDoc) {
  const p = getProposal(tokenDoc);
  if (!p) return;
  await savePlan(tokenDoc, p.legs, { armed: false, avoid: p.avoid ?? null, note: p.note ?? "" });
  await tokenDoc.unsetFlag(MODULE_ID, "proposal");
  sendToGM({ type: "proposalReply", tokenUuid: tokenDoc.uuid, answer: "is editing" });
}

/** GM: hear the answer. */
export async function onProposalReply(msg) {
  const t = await fromUuid(msg.tokenUuid);
  const user = game.users.get(msg.from);
  ui.notifications.info(`Flight Plan: ${user?.name ?? "The player"} ${msg.answer} your path for ${label(t)}.`);
  record("proposal.reply", { token: msg.tokenUuid, answer: msg.answer, user: user?.name });
}

export { getPlan };
