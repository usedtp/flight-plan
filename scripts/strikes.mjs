/**
 * Sentinel and Polearm Master (2024 PHB). All decisions are made in the GM's browser.
 *   Guardian: a creature within 5 ft Disengages, or hits someone else, and the GM may grant the Opportunity Attack.
 *   Halt: a Sentinel's Opportunity Attack that hits sets Speed 0 for the rest of the turn (status "fphalted").
 *   Reactive Strike: a creature that enters a Polearm Master's reach. Not an Opportunity Attack.
 */
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { postCard, markAllowed, notifyOwners } from "./cards.mjs";
import { activeCombat, canReact, label, reachTester, strip, tokenDistance, turnKey } from "./tokens.mjs";
import { isHostile } from "./geometry.mjs";
import { markReaction, reactionUsed } from "./reaction.mjs";
import { cantOpportunityAttack, cantReact, hitResult, timing } from "./blocks.mjs";
import { displace, footprint, NOT_ITS_MOVE } from "./forced.mjs";
import { cantAttack } from "./companion-core.mjs";
import { readyEntries, readyOf } from "./extra.mjs";
import { findEntries, hasFeat, HALTED, judgeHit, pamAllows, polearmReach, POLEARM, SENTINEL, stepKind } from "./strike-core.mjs";

const gmIds = () => ChatMessage.getWhisperRecipients("GM").map(u => u.id);
const setting = key => { try { return game.settings.get(MODULE_ID, key); } catch { return undefined; } };
export const sentinelOn = () => setting("sentinel") !== false;
export const polearmOn = () => setting("polearmMaster") !== false;
/** The house rule, only when house rules are allowed. */
export const pamMode = () => (setting("homebrew") ? setting("pamTrigger") ?? "raw" : "raw");

/** dnd5e makes Speed 0 for the Halted status, for drags too. */
export function ensureHaltStatus() {
  CONFIG.DND5E?.conditionEffects?.noMovement?.add(HALTED);
}

export const isHalted = tokenDoc => !!tokenDoc?.actor?.statuses?.has(HALTED);

const tokens = scene => Array.from(scene?.tokens ?? []);

/** The scene token of an actor, preferring the combatant whose turn it is. */
function tokenOfActorUuid(uuid) {
  const c = activeCombat();
  const mine = Array.from(c?.combatants ?? []).filter(cb => cb.token?.actor?.uuid === uuid);
  return (mine.find(cb => cb.id === c.combatant?.id) ?? mine[0])?.token ?? tokens(canvas?.scene).find(t => t.actor?.uuid === uuid) ?? null;
}

/* -------------------------------------------- */
/*  Opportunity Attacks waiting for their roll  */
/* -------------------------------------------- */

/** Attacks Flight Plan offered: attacker token id to {kind, target, messageId, back, turn}. GM browser memory. */
export const pending = new Map();

/**
 * The next attack roll by this creature against the target is the offered attack.
 * @param {"oa"|"rs"} kind
 * @param {object} [o]  {messageId, back: where an Opportunity Attack target left reach, if it has moved on}
 */
export function openStrike(attacker, target, { kind = "oa", messageId = null, back = null } = {}) {
  if (!attacker || !target) return;
  pending.set(attacker.id, { kind, target: target.uuid, messageId, back, turn: turnKey() });
}

export function closeStrikes(attackers) {
  for (const a of attackers ?? []) pending.delete(a.id);
}

/** dnd5e.rollAttackV2, in the roller's browser. */
export function onStrikeRoll(rolls, data) {
  const actor = data?.subject?.actor;
  if (!actor || !activeCombat() || (!sentinelOn() && !polearmOn())) return;
  const targets = Array.from(game.user.targets ?? [], t => (t.document ?? t).uuid);
  const msg = { type: "strike", actorUuid: actor.uuid, targets, hit: hitResult(rolls?.[0]) };
  if (game.user.isActiveGM) return onStrikeMessage(msg);
  sendToGM(msg);
}

export async function onStrikeMessage(msg) {
  const attacker = tokenOfActorUuid(msg.actorUuid);
  const user = game.users.get(msg.from);
  if (!attacker || (user && !user.isGM && !attacker.testUserPermission(user, "OWNER"))) return;
  const targets = msg.targets ?? [];
  const offered = pending.get(attacker.id);
  if (offered && offered.turn === turnKey() && (!targets.length || targets.includes(offered.target))) {
    pending.delete(attacker.id);
    await markReaction(attacker, offered.kind === "rs" ? "Reactive Strike" : "Opportunity Attack");
    if (offered.kind === "oa") await onOpportunityRoll(attacker, offered, judgeHit(msg.hit, targets.length));
  }
  await guardianOnAttack(attacker, targets, msg.hit);
}

/* -------------------------------------------- */
/*  Halt                                        */
/* -------------------------------------------- */

async function onOpportunityRoll(attacker, offered, hit) {
  if (!sentinelOn() || hit === false || !hasFeat(attacker.actor, SENTINEL)) return;
  const target = await fromUuid(offered.target);
  if (!target) return;
  const message = offered.messageId ? game.messages.get(offered.messageId) : null;
  if (hit === true) return halt(target, attacker, { message, back: offered.back });
  const button = { action: "fp-halt", icon: "fa-solid fa-hand", label: `Hit: Halt ${label(target)}`, data: JSON.stringify({ target: target.uuid, by: attacker.uuid, back: offered.back }) };
  if (message) return addButtons(message, [button], `${label(attacker)}: did the attack hit?`);
  await postCard({ kind: "halt", whisper: gmIds(), title: "Sentinel: Halt", lines: [`${label(attacker)}: did the attack on ${label(target)} hit?`], flags: { tokenUuid: target.uuid }, buttons: [button] });
}

/** Add buttons (and a line) to a card that is already posted. */
async function addButtons(message, buttons, line) {
  const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
  const html = buttons.map(b => `<button type="button" data-action="${b.action}" data-value="${esc(b.data ?? "")}" data-fp-gm="1"><i class="${b.icon}"></i> ${esc(b.label)}</button>`).join("");
  await message.update({ content: message.content.replace('<div class="fp-buttons">', () => `<p class="fp-line">${esc(line)}</p><div class="fp-buttons">${html}`) });
}

/** GM side: Speed 0 for the rest of the current turn. */
export async function halt(target, by, { message = null, back = null } = {}) {
  if (!target?.actor || isHalted(target)) return;
  ensureHaltStatus();
  await target.actor.createEmbeddedDocuments("ActiveEffect", [{
    name: "Halted (Sentinel)",
    img: "icons/svg/net.svg",
    statuses: [HALTED],
    flags: { [MODULE_ID]: { halted: { time: timing(target, "turnEnd") } } }
  }]);
  record("halt", { token: target.uuid, by: by?.uuid });
  const data = JSON.stringify({ target: target.uuid, back });
  const buttons = [
    ...(back ? [{ action: "fp-halt-back", icon: "fa-solid fa-rotate-left", label: "Move it back to where it left reach", data }] : []),
    { action: "fp-unhalt", icon: "fa-solid fa-unlock-keyhole", label: "Allow anyway: lift Halt", data }
  ];
  const line = `Halt: ${label(target)}'s Speed is 0 for the rest of this turn.`;
  if (message) {
    // While Halted, a waiting move can't simply continue: lift the Halt instead, or stop.
    await message.update({ content: message.content.replace(/<button type="button" data-action="fp-continue"[\s\S]*?<\/button>/, "") });
    await addButtons(message, buttons, line);
  } else await postCard({ kind: "halt", whisper: gmIds(), title: "Sentinel: Halt", lines: [line], flags: { tokenUuid: target.uuid }, buttons: buttons.map(b => ({ ...b, gm: true })) });
  if (target.hasPlayerOwner) notifyOwners(target, "Sentinel: your Speed is 0 for the rest of this turn.");
}

export async function liftHalt(target) {
  const ids = Array.from(target?.actor?.effects ?? []).filter(e => Array.from(e.statuses ?? []).includes(HALTED)).map(e => e.id);
  if (ids.length) await target.actor.deleteEmbeddedDocuments("ActiveEffect", ids);
  record("override", { token: target?.uuid, who: game.user.name, what: "Halt lifted" });
}

const parse = button => JSON.parse(button.dataset.value);

export async function haltButton(message, button) {
  const d = parse(button);
  const [target, by] = [await fromUuid(d.target), await fromUuid(d.by)];
  await markAllowed(message, ["fp-halt"], "It hit.");
  await halt(target, by, { message, back: d.back });
}

/** Put a Halted creature back where it left reach: the attack happens right before it leaves. */
export async function haltBackButton(message, button) {
  const d = parse(button);
  const target = await fromUuid(d.target);
  if (!target || !d.back) return;
  const at = footprint(target, { ...target._source, ...d.back });
  await displace(target, [at], { elevation: d.back.elevation ?? target._source.elevation },
    { [MODULE_ID]: { ...NOT_ITS_MOVE[MODULE_ID], correction: true } });
  await markAllowed(message, ["fp-halt-back"], "Moved back.");
}

/* -------------------------------------------- */
/*  Guardian                                    */
/* -------------------------------------------- */

const canGuard = (holder, creature) => holder.id !== creature.id && !holder.hidden && !cantAttack(holder) && hasFeat(holder.actor, SENTINEL)
  && isHostile(holder.disposition, creature.disposition) && canReact(holder) && !reactionUsed(holder)
  && !cantOpportunityAttack(holder) && tokenDistance(holder, creature) <= 5;

/** Sentinel holders that may answer this creature. */
export const guardiansOf = creature => (sentinelOn() && activeCombat(creature?.parent) ? tokens(creature.parent).filter(h => canGuard(h, creature)) : []);

const grantButton = (holder, action, prefix = "") => ({
  action, data: holder.uuid, gm: true, icon: "fa-solid fa-hand-fist",
  label: `${prefix}${holder.hasPlayerOwner ? "Grant to" : "Take for"} ${label(holder)}`
});

function openCard(kind, holder, creature) {
  return Array.from(game.messages?.contents ?? game.messages?.values?.() ?? []).some(m => m.getFlag?.(MODULE_ID, "kind") === kind
    && m.getFlag(MODULE_ID, "tokenUuid") === holder.uuid && m.getFlag(MODULE_ID, "trigger") === creature.uuid
    && m.getFlag(MODULE_ID, "turn") === turnKey() && m.content.includes('data-action="fp-guard-skip"'));
}

async function postGuardian(holder, creature, line, known) {
  if (openCard("sentinel", holder, creature)) return;
  return postCard({
    kind: "sentinel", whisper: gmIds(), title: "Sentinel",
    lines: [line, `${label(holder)} can make an Opportunity Attack (Reaction).`],
    flags: { tokenUuid: holder.uuid, trigger: creature.uuid, turn: turnKey() },
    buttons: [
      grantButton(holder, "fp-guard", known ? "" : "It hit: "),
      { action: "fp-guard-skip", label: "Skip", icon: "fa-solid fa-xmark", data: holder.uuid, gm: true }
    ]
  });
}

async function guardianOnAttack(attacker, targets, hit) {
  if (hit === false) return;
  for (const holder of guardiansOf(attacker)) {
    // Only a hit on someone other than the holder counts.
    if (targets.length === 1 && targets[0] === holder.uuid) continue;
    const known = hit === true && targets.length > 0 && !targets.includes(holder.uuid);
    const line = known ? `${label(attacker)} hit someone else within 5 ft of ${label(holder)}.`
      : `${label(attacker)} attacked within 5 ft of ${label(holder)}. Did it hit someone else?`;
    await postGuardian(holder, attacker, line, known);
  }
}

export async function guardianOnDisengage(creature) {
  for (const holder of guardiansOf(creature)) {
    await postGuardian(holder, creature, `${label(creature)} took the Disengage action within 5 ft of ${label(holder)}.`, true);
  }
}

/** Let a creature make an offered attack: mark its Reaction, then notify its player or open its sheet. */
async function offer(holder, creature, kind, messageId) {
  const blocked = kind === "oa" ? cantOpportunityAttack(holder) : cantReact(holder);
  if (reactionUsed(holder)) { ui.notifications.warn(`Flight Plan: ${label(holder)} has already used their Reaction.`); return false; }
  if (blocked) { ui.notifications.warn(`Flight Plan: ${label(holder)}: ${blocked}.`); return false; }
  const what = kind === "rs" ? "Reactive Strike" : "Opportunity Attack";
  await markReaction(holder, what);
  openStrike(holder, creature, { kind, messageId });
  if (holder.hasPlayerOwner) notifyOwners(holder, `${what}: make one melee attack against ${label(creature)} with your Reaction.`, true);
  else holder.actor?.sheet?.render(true);
  record("strike.offered", { token: holder.uuid, against: creature.uuid, kind });
  return true;
}

export async function guardButton(message) {
  const holder = await fromUuid(message.getFlag(MODULE_ID, "tokenUuid"));
  const creature = await fromUuid(message.getFlag(MODULE_ID, "trigger"));
  if (!holder || !creature || !(await offer(holder, creature, "oa", message.id))) return;
  await markAllowed(message, ["fp-guard", "fp-guard-skip"], "Opportunity Attack.");
}

export const guardSkipButton = message => markAllowed(message, ["fp-guard", "fp-guard-skip"], "Skipped.");

/* -------------------------------------------- */
/*  Reactive Strike                             */
/* -------------------------------------------- */

/** Creatures that could make a Reactive Strike against this one. Not an Opportunity Attack: sight and Disengage don't matter. */
export function polearmHolders(mover) {
  if (!polearmOn() || !activeCombat(mover?.parent)) return [];
  return tokens(mover.parent).filter(h => h.id !== mover.id && h.actor && !h.hidden && !cantAttack(h) && isHostile(mover.disposition, h.disposition)
    && canReact(h) && !cantReact(h) && !reactionUsed(h) && hasFeat(h.actor, POLEARM) && polearmReach(h.actor) !== null);
}

/** Where a path enters a Polearm Master's reach: Map step index to holders. */
export function strikeStops(mover, steps, end, { forced = false, ignore = new Set() } = {}) {
  const holders = polearmHolders(mover).filter(h => !ignore.has(h.id));
  if (!holders.length) return new Map();
  const mode = pamMode();
  const actions = CONFIG.Token?.movement?.actions ?? {};
  const allows = step => pamAllows(mode, forced ? "forced" : stepKind(step.action, !!actions[step.action]?.teleport));
  return findEntries(steps, holders, reachTester(mover, h => polearmReach(h.actor)), end, allows);
}

export const stillAble = holders => holders.filter(h => !reactionUsed(h) && !cantReact(h));

/** The card for a Reactive Strike. pause: the move waits for the GM. */
export async function postStrikeCard(mover, holders, { planId = null, pause = false, readiers = [] } = {}) {
  const names = holders.map(label).join(", ");
  const strike = holders.length > 0;
  const msg = await postCard({
    kind: "pam",
    // A readier's owner gets the card too, to press their button.
    whisper: [...new Set([...gmIds(), ...(game.users?.filter?.(u => readiers.some(h => h.testUserPermission?.(u, "OWNER"))).map(u => u.id) ?? [])])],
    title: strike ? (pause ? "Reactive Strike" : "Reactive Strike available") : "Readied action",
    lines: [
      ...(strike ? [`${label(mover)} entered the reach of ${names} (Polearm Master).`] : []),
      ...readiers.map(h => `${label(mover)} entered the reach of ${label(h)} (readied ${readyOf(h)?.label}).`),
      strike ? (pause ? "Roll any attack, apply damage, then continue." : "Take it now, or ignore this card.") : "Take it now, or continue."
    ],
    flags: { tokenUuid: mover.uuid, planId, solo: !strike && readiers.length === 1 },
    buttons: [
      ...holders.filter(h => !pause || h.hasPlayerOwner).map(h => grantButton(h, "fp-strike")),
      ...readiers.map(h => ({ action: "fp-readied", data: h.uuid, owner: h.uuid, icon: "fa-solid fa-bolt", label: `Readied ${readyOf(h)?.label} now` })),
      ...(pause ? [
        { action: "fp-continue", label: strike ? "Continue movement" : "Continue", icon: "fa-solid fa-play" },
        ...(strike ? [{ action: "fp-stop", label: "Stop here", icon: "fa-solid fa-stop" }] : [])
      ] : [])
    ]
  });
  // While the move waits, an attack roll by a holder is its Reaction.
  if (pause) for (const h of holders) openStrike(h, mover, { kind: "rs", messageId: msg?.id });
  record("reactiveStrike", { token: mover.uuid, holders: holders.map(h => h.uuid), pause, planId });
  return msg;
}

export async function strikeButton(message, button) {
  const mover = await fromUuid(message.getFlag(MODULE_ID, "tokenUuid"));
  const holder = await fromUuid(button.dataset.value);
  if (!mover || !holder || !(await offer(holder, mover, "rs", message.id))) return;
  const html = message.content.replace(/<button type="button" data-action="fp-strike" data-value="([^"]*)"[\s\S]*?<\/button>/g,
    (all, value) => (value === holder.uuid ? "" : all));
  await message.update({ content: html });
}

/** A move Flight Plan did not run (a GM drag, a push): no pause is possible, so say it is available. */
export async function onStrikeMove(tokenDoc, movement, operation, { override = null } = {}) {
  if (movement?.method === "undo" || operation?.[MODULE_ID]?.correction || override?.noPause || override?.free || !activeCombat(tokenDoc.parent)) return;
  const passed = movement?.passed?.waypoints ?? [];
  const start = movement?.origin;
  if (!start || !passed.length) return;
  // A push is not an arrival of its own; walking, flying and teleporting in are.
  const pushed = !!operation?.[MODULE_ID]?.displaced && !operation?.[MODULE_ID]?.teleported;
  const steps = tokenDoc.getCompleteMovementPath([strip(start), ...passed.map(strip)]).filter(s => !(s.intermediate && s.action === "blink"));
  const holders = [...strikeStops(tokenDoc, steps, steps.length - 1, { forced: pushed }).values()].flat();
  const readiers = pushed ? [] : [...readyEntries(tokenDoc, steps, steps.length - 1).values()].flat();
  if (holders.length || readiers.length) await postStrikeCard(tokenDoc, holders, { readiers });
}
