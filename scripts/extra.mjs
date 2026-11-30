/**
 * Extra moves from features, and the readied move (2024 PHB). One flow: a move with its own feet that uses no
 * movement, may provoke nothing, may use the Reaction, and may happen on another creature's turn.
 * Token flags: extraMove = {id, label, feet, provokes, from, toward, reaction, turn, saved: legs}
 *              ready = {waypoints, trigger}
 * An extra move lasts until the turn changes. The saved plan is set aside and comes back afterwards.
 */
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { postCard, markAllowed } from "./cards.mjs";
import { actionsOf, activeCombat, extraMoveOf, keep, label, speedFor, tokenDistance, turnKey } from "./tokens.mjs";
import { getPlan, savePlan } from "./plan.mjs";
import { markReaction, reactionUsed } from "./reaction.mjs";
import { cantReact, hitResult } from "./blocks.mjs";
import { EXTRA_MOVES } from "./movement-traits.mjs";
import { extraById, extraFeet, extrasFor } from "./spell-core.mjs";
import { featureMovesOn, tokenOfActor } from "./spells.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const norm = s => String(s ?? "").trim().toLowerCase();
const gmIds = () => ChatMessage.getWhisperRecipients("GM").map(u => u.id);
const whisperFor = t => [...new Set([...gmIds(), ...(game.users?.filter?.(u => t.testUserPermission?.(u, "OWNER")).map(u => u.id) ?? [])])];
const hasItem = (actor, name) => Array.from(actor?.items ?? []).some(i => norm(i.name) === norm(name));
const targetUuids = () => Array.from(game.user.targets ?? [], t => (t.document ?? t).uuid);
const allowed = (t, from) => { const u = game.users.get(from); return !!t && (!u || u.isGM || t.testUserPermission(u, "OWNER")); };

export const readyOf = tokenDoc => (featureMovesOn() ? tokenDoc?.getFlag?.(MODULE_ID, "ready") ?? null : null);

/* -------------------------------------------- */
/*  Offering                                    */
/* -------------------------------------------- */

async function setExtra(tokenDoc, data) {
  const old = tokenDoc.getFlag(MODULE_ID, "extraMove");
  const saved = old?.saved ?? getPlan(tokenDoc)?.legs ?? [];
  await savePlan(tokenDoc, []);
  await tokenDoc.unsetFlag(MODULE_ID, "extraMove");
  await tokenDoc.setFlag(MODULE_ID, "extraMove", { ...data, turn: turnKey(), saved });
}

/**
 * GM side: give a creature an extra move and tell its owners.
 * @param {object} [o]  {from: uuid it doesn't provoke from, toward: token id, force: ignore a used Reaction}
 */
export async function offerExtra(tokenDoc, id, { from = null, toward = null, force = false } = {}) {
  const spec = extraById(id);
  if (!spec || !tokenDoc?.actor || !activeCombat(tokenDoc.parent)) return null;
  const spent = spec.reaction && !force ? reactionUsed(tokenDoc)?.what ?? cantReact(tokenDoc) : null;
  if (spent) {
    return postCard({
      kind: "extramove", whisper: gmIds(), title: spec.label,
      lines: [`${label(tokenDoc)} can't use a Reaction (${spent}).`],
      flags: { tokenUuid: tokenDoc.uuid, extra: { id, from, toward } },
      buttons: [{ action: "fp-x-allow", label: "Allow anyway", icon: "fa-solid fa-unlock-keyhole", gm: true }]
    });
  }
  const feet = extraFeet(spec.amount, speedFor(tokenDoc.actor, ["walk"]));
  await setExtra(tokenDoc, { id, label: spec.label, feet, provokes: spec.provokes, from: spec.provokes === "notTarget" ? from : null, toward: spec.toward ? toward : null, reaction: !!spec.reaction });
  record("extraMove.offer", { token: tokenDoc.uuid, id, feet });
  const provokes = spec.provokes === "never" ? "It provokes no Opportunity Attacks."
    : spec.provokes === "notTarget" ? "No Opportunity Attack from the creature attacked." : "Opportunity Attacks apply as normal.";
  return postCard({
    kind: "extramove", whisper: whisperFor(tokenDoc), title: `${spec.label}: ${feet} ft`,
    lines: [
      `${label(tokenDoc)} may move up to ${feet} ft${spec.toward ? " straight toward the target" : ""}. Uses no movement. ${provokes}`,
      ...(spec.reaction ? ["Moving uses the Reaction."] : []),
      ...(spec.note ? [spec.note] : []),
      "Plan the path, then press Go (or Next). It lasts until the turn changes."
    ],
    flags: { tokenUuid: tokenDoc.uuid },
    buttons: [
      { action: "fp-x-plan", label: "Plan the move", icon: "fa-solid fa-route", owner: tokenDoc.uuid },
      { action: "fp-x-skip", label: "Skip", icon: "fa-solid fa-ban", owner: tokenDoc.uuid },
      ...(spec.ally ? [{ action: "fp-x-ally", label: "Ally moves too", icon: "fa-solid fa-user-plus", owner: tokenDoc.uuid }] : [])
    ]
  });
}

/** The extra move is over: used, skipped or run out of time. The set-aside plan comes back. */
export async function finishExtra(tokenDoc, { used = false, falling = false } = {}) {
  const x = tokenDoc.getFlag(MODULE_ID, "extraMove");
  if (!x) return;
  await tokenDoc.unsetFlag(MODULE_ID, "extraMove");
  if (used && x.reaction) await markReaction(tokenDoc, x.label);
  if (!falling) await savePlan(tokenDoc, x.saved ?? [], { armed: false });
  record("extraMove.end", { token: tokenDoc.uuid, id: x.id, used });
}

/** GM side, at a turn change. */
export async function clearStale(combat) {
  for (const cb of combat.combatants) {
    const x = cb.token?.getFlag?.(MODULE_ID, "extraMove");
    if (x && x.turn !== turnKey()) await finishExtra(cb.token);
  }
}

/* -------------------------------------------- */
/*  Triggers                                    */
/* -------------------------------------------- */

/** dnd5e.postUseActivity, in the user's browser. */
export function onExtraActivity(activity) {
  if (!featureMovesOn() || !activity?.actor) return;
  const specs = extrasFor([activity.name, activity.item?.name], Array.from(activity.actor.items ?? [], i => i.name));
  const t = specs.length ? tokenOfActor(activity.actor) : null;
  if (!t) return;
  const targets = targetUuids();
  for (const spec of specs) sendToGM({ type: "extraOffer", tokenUuid: t.uuid, id: spec.id, targets });
}

/** dnd5e.rollAttackV2: Remarkable Athlete (Critical Hit), Relentless Avenger (a hit with an Opportunity Attack). */
export function onExtraAttack(rolls, data) {
  const actor = data?.subject?.actor;
  if (!featureMovesOn() || !actor) return;
  const crit = !!rolls?.[0]?.isCritical && hasItem(actor, "Remarkable Athlete");
  const avenger = hitResult(rolls?.[0]) !== false && hasItem(actor, "Relentless Avenger");
  const t = crit || avenger ? tokenOfActor(actor) : null;
  if (!t) return;
  if (crit) sendToGM({ type: "extraOffer", tokenUuid: t.uuid, id: "remarkable-athlete" });
  // The GM's browser knows whether this was an Opportunity Attack: the Reaction mark says so.
  if (avenger) sendToGM({ type: "extraOffer", tokenUuid: t.uuid, id: "relentless-avenger" });
}

/** GM side: an offer from any browser. */
export async function onExtraMessage(msg) {
  if (String(msg.id).startsWith("chosen:")) return onChosen(msg);
  const t = await fromUuid(msg.tokenUuid);
  const spec = extraById(msg.id);
  if (!spec || !allowed(t, msg.from) || !featureMovesOn()) return;
  const targets = [];
  for (const uuid of msg.targets ?? []) { const d = await fromUuid(uuid); if (d) targets.push(d); }
  if (spec.id === "relentless-avenger") {
    // Off its own turn, an attack by this creature is an Opportunity Attack or another Reaction.
    if (activeCombat(t.parent)?.combatant?.tokenId === t.id) return;
    return offerExtra(t, spec.id, { force: true });
  }
  if (spec.who === "targets" && targets.length) {
    for (const other of targets) if (other.id !== t.id) await offerExtra(other, spec.id);
    return;
  }
  if (spec.who === "targets" || spec.who === "choose") return allyCard(t, spec.id, targets[0]?.uuid ?? null);
  return offerExtra(t, spec.id, { toward: targets[0]?.id ?? null });
}

/** Pick which creature gets the move. */
async function allyCard(source, id, from) {
  const spec = extraById(id);
  return postCard({
    kind: "extraally", whisper: whisperFor(source), title: spec.label,
    lines: [`${label(source)}: choose who may move.`],
    flags: { tokenUuid: source.uuid, extra: { id, from } },
    buttons: [{ action: "fp-x-ally", label: "Choose a creature", icon: "fa-solid fa-user-plus", owner: source.uuid }]
  });
}

async function chooseToken(title, tokens) {
  if (!tokens.length) return ui.notifications.warn("Flight Plan: no creature to choose.");
  const options = tokens.map(t => `<option value="${esc(t.uuid)}">${esc(label(t))}</option>`).join("");
  return foundry.applications.api.DialogV2.prompt({
    window: { title }, content: `<div class="fp-form"><label>Creature <select name="who">${options}</select></label></div>`,
    ok: { label: "Choose", callback: (event, button) => button.form.elements.who.value }, rejectClose: false
  });
}

/** Card button: choose the ally, then ask the GM to offer it the move. */
export async function allyButton(message) {
  const f = message.flags[MODULE_ID];
  const source = await fromUuid(f.tokenUuid);
  if (!source) return;
  const id = f.extra?.id && f.extra.id !== "inspiring-movement" ? f.extra.id : "inspiring-ally";
  const near = Array.from(source.parent.tokens).filter(t => t.id !== source.id && t.actor && !t.hidden && t.disposition === source.disposition
    && (id !== "inspiring-ally" || tokenDistance(source, t) <= 30));
  const uuid = await chooseToken(extraById(id).label, near);
  if (!uuid) return;
  if (sendToGM({ type: "extraOffer", tokenUuid: uuid, id: `chosen:${id}`, attacked: f.extra?.from, source: source.uuid }) !== "sent") ui.notifications.warn("Flight Plan: no GM is online.");
}

/** GM side: an ally chosen on a card. The sender must own the creature that gave the move. */
async function onChosen(msg) {
  const source = await fromUuid(msg.source);
  const t = await fromUuid(msg.tokenUuid);
  if (!t || !allowed(source, msg.from) || !featureMovesOn()) return;
  return offerExtra(t, msg.id.slice("chosen:".length), { from: msg.attacked ?? null });
}

export async function allowExtraButton(message) {
  const f = message.flags[MODULE_ID];
  const t = await fromUuid(f.tokenUuid);
  if (!t) return;
  await offerExtra(t, f.extra.id, { ...f.extra, force: true });
  await markAllowed(message, ["fp-x-allow"], "GM: allowed");
}

export async function planExtra(message) {
  const t = await fromUuid(message.getFlag(MODULE_ID, "tokenUuid"));
  if (!t || !extraMoveOf(t)) return ui.notifications.warn("Flight Plan: that extra move is over.");
  const [{ startPlanning }, { renderPanel }] = await Promise.all([import("./planner.mjs"), import("./panel.mjs")]);
  t.object?.control?.({ releaseOthers: true });
  startPlanning(t, () => renderPanel());
  renderPanel();
}

export function skipExtra(tokenDoc) {
  if (sendToGM({ type: "extraSkip", tokenUuid: tokenDoc.uuid }) !== "sent") ui.notifications.warn("Flight Plan: no GM is online.");
}

export async function skipButton(message) {
  const t = await fromUuid(message.getFlag(MODULE_ID, "tokenUuid"));
  if (t) skipExtra(t);
}

export async function onSkipMessage(msg) {
  const t = await fromUuid(msg.tokenUuid);
  if (allowed(t, msg.from)) await finishExtra(t);
}

/** GM bar: give any extra move to the selected token. */
export async function openExtraMenu(tokenDoc) {
  const options = EXTRA_MOVES.map(e => `<option value="${e.id}">${esc(e.label)} (${e.amount === "half" ? "half Speed" : "full Speed"})</option>`).join("");
  const targets = targetUuids();
  const id = await foundry.applications.api.DialogV2.prompt({
    window: { title: `Extra move: ${label(tokenDoc)}` },
    content: `<div class="fp-form"><label>Move <select name="move">${options}</select></label>
      <p class="hint">Target a token first for Forceful Blow or Maneuvering Attack.</p></div>`,
    ok: { label: "Give", callback: (event, button) => button.form.elements.move.value }, rejectClose: false
  });
  if (!id) return;
  const target = targets.length ? await fromUuid(targets[0]) : null;
  await offerExtra(tokenDoc, id, { toward: target?.id ?? null, from: target?.uuid ?? null, force: true });
}

/* -------------------------------------------- */
/*  Ready (move)                                */
/* -------------------------------------------- */

/** Bar button: hold the next leg for a trigger. */
export async function readyMove(tokenDoc) {
  const plan = getPlan(tokenDoc);
  if (!plan) return ui.notifications.warn("Flight Plan: plan the path first.");
  const trigger = await foundry.applications.api.DialogV2.prompt({
    window: { title: "Ready move" },
    content: `<div class="fp-form"><label>Trigger <input type="text" name="trigger" maxlength="120" placeholder="e.g. the ogre steps next to me"></label>
      <p class="hint">Uses your action now and your Reaction when you move.</p></div>`,
    ok: { label: "Ready", callback: (event, button) => String(button.form.elements.trigger.value || "").trim() }, rejectClose: false
  });
  if (trigger === null || trigger === undefined) return;
  if (!trigger) return ui.notifications.warn("Flight Plan: name the trigger.");
  if (sendToGM({ type: "ready", tokenUuid: tokenDoc.uuid, trigger, waypoints: plan.legs[0].waypoints }) !== "sent") ui.notifications.warn("Flight Plan: no GM is online.");
}

export async function onReadyMessage(msg) {
  const t = await fromUuid(msg.tokenUuid);
  if (!allowed(t, msg.from) || !featureMovesOn() || !msg.waypoints?.length) return;
  await t.unsetFlag(MODULE_ID, "ready");
  await t.setFlag(MODULE_ID, "ready", { waypoints: msg.waypoints.map(keep), trigger: msg.trigger });
  await savePlan(t, (getPlan(t)?.legs ?? []).slice(1), { armed: false });
  record("ready.set", { token: t.uuid, trigger: msg.trigger });
  await postCard({
    kind: "ready", whisper: whisperFor(t), title: "Readied move",
    lines: [`${label(t)} readies a move. Trigger: ${msg.trigger}.`, "It uses the Reaction and ends at the start of their next turn."],
    flags: { tokenUuid: t.uuid },
    buttons: [{ action: "fp-readied", label: "Readied move now", icon: "fa-solid fa-bolt", owner: t.uuid }]
  });
}

export function requestReadied(tokenDoc) {
  if (sendToGM({ type: "readied", tokenUuid: tokenDoc.uuid }) !== "sent") ui.notifications.warn("Flight Plan: no GM is online.");
}

/** GM side: the trigger happened. Run the readied path as a Reaction, up to Speed. */
export async function onReadiedMessage(msg) {
  const t = await fromUuid(msg.tokenUuid);
  if (!allowed(t, msg.from)) return;
  const ready = readyOf(t);
  if (!ready) return ui.notifications.warn(`Flight Plan: ${label(t)} has no readied move.`);
  const spent = reactionUsed(t)?.what ?? cantReact(t);
  if (spent) return ui.notifications.warn(`Flight Plan: ${label(t)} can't use a Reaction (${spent}).`);
  await t.unsetFlag(MODULE_ID, "ready");
  await setExtra(t, { id: "ready", label: "Readied move", feet: speedFor(t.actor, actionsOf(ready.waypoints)), provokes: "normal", reaction: true });
  const { executePlan } = await import("./execute.mjs");
  await executePlan({ type: "submit", tokenUuid: t.uuid, waypoints: ready.waypoints, planId: foundry.utils.randomID(), from: msg.from ?? game.user.id });
  // Nothing moved: give the plan back and keep the Reaction.
  if (extraMoveOf(t)?.id === "ready") await finishExtra(t);
}

/** At the start of its own turn a readied move is gone. */
export async function onTurnStartReady(tokenDoc) {
  if (tokenDoc.getFlag(MODULE_ID, "ready")) await tokenDoc.unsetFlag(MODULE_ID, "ready");
}
