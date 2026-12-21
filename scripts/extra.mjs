/**
 * Extra moves from features, and the Ready action (2024 PHB). One flow: a move with its own feet that uses no
 * movement, may provoke nothing, may use the Reaction, and may happen on another creature's turn.
 * Token flags: extraMove = {id, label, feet, provokes, from, toward, reaction, turn, saved: legs}
 *              ready = the readied action or move (05 section 23, ready-core.mjs)
 * An extra move lasts until the turn changes. The saved plan is set aside and comes back afterwards.
 */
import { targetOnly } from "./fp-targets.mjs";
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { log } from "./diag.mjs";
import { postCard, markAllowed } from "./cards.mjs";
import { actionsOf, activeCombat, canReact, extraMoveOf, isTurnOf, keep, label, reachTester, speedFor, strip, tokenDistance, turnKey } from "./tokens.mjs";
import { isHostile } from "./geometry.mjs";
import { reactionSees } from "./hide.mjs";
import { goalLabel } from "./goal-tree.mjs";
import { normalizeReady, readyStops, triggerWords } from "./ready-core.mjs";
import { getPlan, savePlan } from "./plan-store.mjs";
import { markReaction, reactionUsed } from "./reaction.mjs";
import { cantReact, hitResult } from "./blocks.mjs";
import { EXTRA_MOVES, npcMoveAmount } from "./movement-traits.mjs";
import { resolveText } from "./leap-core.mjs";
import { extraById, extraFeet, extrasFor } from "./spell-core.mjs";
import { featureMovesOn, tokenOfActor } from "./spells.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const norm = s => String(s ?? "").trim().toLowerCase();
const gmIds = () => ChatMessage.getWhisperRecipients("GM").map(u => u.id);
const whisperFor = t => [...new Set([...gmIds(), ...(game.users?.filter?.(u => t.testUserPermission?.(u, "OWNER")).map(u => u.id) ?? [])])];
const hasItem = (actor, name) => Array.from(actor?.items ?? []).some(i => norm(i.name) === norm(name));
const targetUuids = () => Array.from(game.user.targets ?? [], t => (t.document ?? t).uuid);
const allowed = (t, from) => { const u = game.users.get(from); return !!t && (!u || u.isGM || t.testUserPermission(u, "OWNER")); };

export const readyOf = tokenDoc => (featureMovesOn() ? normalizeReady(tokenDoc?.getFlag?.(MODULE_ID, "ready")) : null);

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
  const read = spec.amount === "text" ? npcMoveOf(tokenDoc.actor, spec) : null;
  const feet = read ? extraFeet(read.amount, speedFor(tokenDoc.actor, read.kinds))
    : extraFeet(spec.amount === "text" ? "half" : spec.amount, speedFor(tokenDoc.actor, [spec.speedKind ?? "walk"]));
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

/** A Monster Manual move's amount from the creature's own stat block item (dnd5e lookups resolved), or null. */
export function npcMoveOf(actor, spec) {
  const bare = s => String(s ?? "").replace(/\s*\([^)]*\)\s*$/, "").trim().toLowerCase();
  const item = Array.from(actor?.items ?? []).find(i => spec.names.some(n => bare(n) === bare(i.name)));
  if (!item) return null;
  const acts = item.system?.activities;
  const lookup = (path, id) => {
    const from = id ? (acts?.get?.(id) ?? acts?.[id] ?? null) : item.system;
    return path === "name" ? actor.name : String(path).split(".").reduce((o, k) => o?.[k], from);
  };
  return npcMoveAmount(resolveText(item.system?.description?.value ?? "", lookup));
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
  // A stat block action read from its text must say how far it moves: Shambling Mound's Engulf shares a name with the
  // Gelatinous Cube's move but moves nothing.
  const specs = extrasFor([activity.name, activity.item?.name], Array.from(activity.actor.items ?? [], i => i.name), { npc: activity.actor.type === "npc" })
    .filter(spec => spec.amount !== "text" || !!npcMoveOf(activity.actor, spec));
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
    if (isTurnOf(t)) return;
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
    && (!["inspiring-ally", "rallying-surge", "spur-beast"].includes(id) || tokenDistance(source, t) <= 30)
    && (!extraById(id)?.beast || t.actor.system?.details?.type?.value === "beast"));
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
  const options = EXTRA_MOVES.map(e => `<option value="${e.id}">${esc(e.label)} (${typeof e.amount === "number" ? `${e.amount} ft` : e.amount === "half" ? "half Speed" : e.amount === "text" ? "as its stat block says" : "full Speed"})</option>`).join("");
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
/*  Ready (05 section 23)                       */
/* -------------------------------------------- */

const QUERY = `${MODULE_ID}.useReadied`;
const firstActivity = item => Array.from(item?.system?.activities?.values?.() ?? [])[0] ?? null;

/**
 * Apply with Ready, in the browser that applied. A readied spell is cast now (the slot is spent) and held with
 * Concentration; then the GM saves what was readied.
 */
export async function castReadied(tokenDoc, ready) {
  let conc = null;
  const item = ready.kind === "action" && ready.use ? await fromUuid(ready.use) : null;
  if (item?.type === "spell") {
    const actor = item.actor;
    const activity = firstActivity(item);
    if (!activity) return ui.notifications.warn(`Flight Plan: ${item.name} cannot be used from here.`);
    const held = () => Array.from(actor.concentration?.effects ?? []);
    if (!activity.requiresConcentration && held().length) await actor.endConcentration();
    const before = new Set(held().map(e => e.id));
    const used = await activity.use({ create: false, subsequentActions: false }, { configure: false }, { create: false });
    if (!used) return;
    conc = held().find(e => !before.has(e.id))?.id ?? (await actor.beginConcentrating(activity))?.id ?? null;
  }
  if (sendToGM({ type: "ready", tokenUuid: tokenDoc.uuid, ready, conc }) !== "sent") ui.notifications.warn("Flight Plan: no GM is online.");
}

/** GM side: save what was readied and say so. */
export async function onReadyMessage(msg) {
  const t = await fromUuid(msg.tokenUuid);
  // A message without `ready` is a readied move as 0.16.0 sent it.
  const ready = msg.ready ?? normalizeReady({ waypoints: msg.waypoints, trigger: msg.trigger });
  if (!allowed(t, msg.from) || !featureMovesOn() || (ready.kind === "move" && !ready.waypoints?.length)) return;
  await t.unsetFlag(MODULE_ID, "ready");
  await t.setFlag(MODULE_ID, "ready", { ...ready, ...(ready.kind === "move" ? { waypoints: ready.waypoints.map(keep) } : {}), conc: msg.conc ?? null, round: activeCombat(t.parent)?.round ?? null });
  if (ready.kind === "move") await savePlan(t, (getPlan(t)?.legs ?? []).slice(1), { armed: false });
  record("ready.set", { token: t.uuid, kind: ready.kind, label: ready.label, trigger: ready.trigger });
  await postCard({
    kind: "ready", whisper: whisperFor(t), title: `Readied ${ready.label}`,
    lines: [`${label(t)} readies ${ready.kind === "move" ? "a move" : ready.label}. Trigger: ${triggerWords(ready.trigger)}.`, "It uses the Reaction and ends at the start of their next turn."],
    flags: { tokenUuid: t.uuid },
    buttons: [{ action: "fp-readied", label: `Readied ${ready.label} now`, icon: "fa-solid fa-bolt", owner: t.uuid }]
  });
}

/** planId: a movement waiting on this press, which goes on afterwards. targetUuid: the creature that set it off. */
export function requestReadied(tokenDoc, planId = null, targetUuid = undefined) {
  if (sendToGM({ type: "readied", tokenUuid: tokenDoc.uuid, planId, targetUuid }) !== "sent") ui.notifications.warn("Flight Plan: no GM is online.");
}

/** Let go (05 25.4): the GM drops what was readied, without the Reaction. */
export function requestLetGo(tokenDoc) {
  if (sendToGM({ type: "letGoReadied", tokenUuid: tokenDoc.uuid }) !== "sent") ui.notifications.warn("Flight Plan: no GM is online.");
}

export async function onLetGoReadied(msg) {
  const t = await fromUuid(msg.tokenUuid);
  if (!game.users.get(msg.from)?.isGM || !t) return;
  const ready = readyOf(t);
  if (!ready) return ui.notifications.warn(`Flight Plan: ${label(t)} has nothing readied.`);
  await dropReady(t, ready);
  const lines = [`${label(t)} lets the readied ${ready.label} go.`, ...(ready.conc ? ["The spell slot stays spent."] : [])];
  await postCard({ kind: "ready", whisper: whisperFor(t), title: `Readied ${ready.label}`, lines, flags: { tokenUuid: t.uuid } });
  record("ready.letGo", { token: t.uuid, label: ready.label });
}

/** Clear the flag first: ending the Concentration on a held spell must not also call it lost. */
async function dropReady(t, ready) {
  await t.unsetFlag(MODULE_ID, "ready");
  const effect = ready.conc ? t.actor?.effects.get(ready.conc) : null;
  if (effect) await t.actor.endConcentration(effect);
}

/** For everyone (05 25.4): the outcome is played out from the usage card. */
const usedCard = (t, ready, more = []) => postCard({ kind: "ready", title: `Readied ${ready.label}`,
  lines: [`${label(t)} uses the readied ${ready.label}.`, ...more], flags: { tokenUuid: t.uuid } });

/** GM side: the trigger happened. Use what was readied, as a Reaction. */
export async function onReadiedMessage(msg) {
  const t = await fromUuid(msg.tokenUuid);
  if (!allowed(t, msg.from)) return;
  const ready = readyOf(t);
  if (!ready) return ui.notifications.warn(`Flight Plan: ${label(t)} has nothing readied.`);
  const spent = reactionUsed(t)?.what ?? cantReact(t);
  if (spent) return ui.notifications.warn(`Flight Plan: ${label(t)} can't use a Reaction (${spent}).`);
  await t.unsetFlag(MODULE_ID, "ready");
  if (ready.kind === "move") {
    await setExtra(t, { id: "ready", label: "Readied move", feet: speedFor(t.actor, actionsOf(ready.waypoints)), provokes: "normal", reaction: true });
    const { executePlan } = await import("./execute.mjs");
    await executePlan({ type: "submit", tokenUuid: t.uuid, waypoints: ready.waypoints, planId: foundry.utils.randomID(), from: msg.from ?? game.user.id });
    // Nothing moved: give the plan back and keep the Reaction.
    if (extraMoveOf(t)?.id === "ready") await finishExtra(t);
    else await usedCard(t, ready);
  } else {
    await markReaction(t, `Readied ${ready.label}`);
    await usedCard(t, ready, ready.use ? [] : [`Take the ${goalLabel(ready.goal) ?? ready.label} action now.`]);
    if (ready.use) {
      const data = { use: ready.use, conc: ready.conc ?? null, targetUuid: msg.targetUuid };
      // The owner's browser uses it; the GM's when no owner is online.
      const owner = game.users.find(u => u.active && !u.isGM && t.actor.testUserPermission(u, "OWNER"));
      if (owner) await owner.query(QUERY, data);
      else await useReadied(data);
    }
  }
  record("ready.used", { token: t.uuid, label: ready.label });
  if (msg.planId) {
    const [{ awaiting }, { resolvePause }] = await Promise.all([import("./reaction.mjs"), import("./execute.mjs")]);
    if (awaiting.has(msg.planId)) resolvePause(msg.planId, "continue");
  }
}

/** Use the readied weapon, spell or item. A readied spell was paid for and its Concentration started at Apply. */
export async function useReadied({ use, conc = null, targetUuid = null }) {
  const item = await fromUuid(use);
  const activity = firstActivity(item);
  if (!activity) return ui.notifications.warn("Flight Plan: the readied item is gone.");
  if (targetUuid) await aimAt(targetUuid);
  const spell = item.type === "spell";
  await activity.use(spell ? { consume: false, concentration: { begin: false } } : {}, { configure: false });
  // A spell that needs no Concentration of its own: the holding ends with the cast.
  const effect = spell && !activity.requiresConcentration && conc ? item.actor.effects.get(conc) : null;
  if (effect) await item.actor.endConcentration(effect);
  return true;
}

/** Make this creature the only target of the browser that rolls. Only a token on screen can be targeted. */
async function aimAt(uuid) {
  const doc = await fromUuid(uuid);
  if (!doc) return;
  if (doc.object && doc.parent?.id === canvas.scene?.id) targetOnly(doc);
  else ui.notifications.warn(`Flight Plan: target ${label(doc)} by hand.`);
}

export function registerReadyQuery() {
  if (CONFIG.queries) CONFIG.queries[QUERY] = data => log().guard("useReadied", () => useReadied(data));
}

/** GM side: Concentration on a readied spell ended before the trigger. */
export async function onReadyConcentrationEnd(effect) {
  if (!game.user.isActiveGM || !effect?.parent) return;
  const held = new Set([...Array.from(activeCombat()?.combatants ?? [], c => c.token), ...Array.from(globalThis.canvas?.scene?.tokens ?? [])]);
  for (const t of held) {
    if (!t || t.actor?.uuid !== effect.parent.uuid) continue;
    const ready = readyOf(t);
    if (ready?.conc !== effect.id) continue;
    await t.unsetFlag(MODULE_ID, "ready");
    await postCard({ kind: "ready", whisper: whisperFor(t), title: `Readied ${ready.label}`, lines: [`Readied ${ready.label} is lost (Concentration ended)`], flags: { tokenUuid: t.uuid } });
  }
}

/** At the start of its own turn what was readied is gone, and a held spell with it. */
export async function onTurnStartReady(tokenDoc) {
  const ready = normalizeReady(tokenDoc.getFlag(MODULE_ID, "ready"));
  if (ready) await dropReady(tokenDoc, ready);
}

/** Where a path enters the reach of a creature holding "An enemy enters my reach": Map step index to them. */
export function readyEntries(mover, steps, end) {
  if (!featureMovesOn() || !activeCombat(mover?.parent)) return new Map();
  const readiers = Array.from(mover.parent.tokens).filter(h => h.id !== mover.id && h.actor && !h.hidden
    && readyOf(h)?.trigger.type === "reach" && canReact(h) && !cantReact(h) && !reactionUsed(h));
  if (!readiers.length) return new Map();
  return readyStops(steps, readiers, {
    end, inReach: reachTester(mover),
    hostile: h => isHostile(mover.disposition, h.disposition),
    // The readier must see the mover, as for an Opportunity Attack.
    sees: (h, step) => reactionSees(h, mover, strip(step))
  });
}
