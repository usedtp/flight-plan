/**
 * Check cards: a Flight Plan card that asks for a check or save, with the GM's rule-of-cool buttons
 * (Advantage, Disadvantage, Success, Failure) and the Heroic Inspiration reroll.
 * State: flags.flight-plan.check = { tokenUuid, roll: {type, key}, dc, purpose, title, reason, mode, result, notes }
 * A later feature asks with postCheckCard() and hears the outcome through checkHandlers[purpose].
 */
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { cardContent, postCard } from "./cards.mjs";
import { label } from "./tokens.mjs";

export const checkHandlers = {};

const rollLabel = ({ type, key }) => {
  const dnd = CONFIG.DND5E ?? {};
  if (type === "skill") return `${dnd.skills?.[key]?.label ?? key} check`;
  return `${dnd.abilities?.[key]?.label ?? key} ${type === "save" ? "saving throw" : "check"}`;
};

const whisperFor = tokenDoc => game.users.filter(u => u.isGM || tokenDoc.testUserPermission(u, "OWNER")).map(u => u.id);

/** The card parts for a check in its current state. */
export function checkCard(check, name) {
  const lines = [`${name}: DC ${check.dc} ${rollLabel(check.roll)}.`];
  if (check.reason) lines.push(check.reason);
  if (check.mode) lines.push(`GM: ${check.mode === "advantage" ? "Advantage" : "Disadvantage"}.`);
  const r = check.result;
  if (r) {
    const outcome = r.success ? "Success" : "Failure";
    lines.push(r.by === "gm" ? `GM: ${outcome}.` : `Rolled ${r.total}${r.by === "inspiration" ? " (Heroic Inspiration)" : ""}: ${outcome}.`);
  }
  lines.push(...(check.notes ?? []));
  const buttons = [];
  if (!r) {
    buttons.push({ action: "fp-check-roll", label: "Roll", icon: "fa-solid fa-dice-d20" });
    buttons.push({ action: "fp-check-adv", label: "Advantage", icon: "fa-solid fa-angles-up", gm: true });
    buttons.push({ action: "fp-check-dis", label: "Disadvantage", icon: "fa-solid fa-angles-down", gm: true });
  } else if (r.by === "roll") {
    buttons.push({ action: "fp-check-inspire", label: "Use Heroic Inspiration: reroll", icon: "fa-solid fa-star", inspiration: true });
  }
  buttons.push({ action: "fp-check-success", label: "Success", icon: "fa-solid fa-check", gm: true });
  buttons.push({ action: "fp-check-failure", label: "Failure", icon: "fa-solid fa-xmark", gm: true });
  return { kind: "check", title: check.title, lines, buttons };
}

/** GM side: ask for a check or save. roll = { type: "ability"|"skill"|"save", key } */
export async function postCheckCard(tokenDoc, { roll, dc, title, reason = "", purpose = "test" }) {
  const check = { tokenUuid: tokenDoc.uuid, roll, dc, title, reason, purpose, mode: null, result: null, notes: [] };
  return postCard({
    ...checkCard(check, label(tokenDoc)),
    whisper: whisperFor(tokenDoc),
    flags: { tokenUuid: tokenDoc.uuid, check }
  });
}

const stateOf = message => foundry.utils.deepClone(message.getFlag(MODULE_ID, "check"));

/** GM side: store a new state and redraw the card. */
async function save(message, check) {
  const tokenDoc = await fromUuid(check.tokenUuid);
  await message.update({
    content: cardContent(checkCard(check, label(tokenDoc))),
    [`flags.${MODULE_ID}.check`]: check
  });
}

async function settle(message, check, result) {
  check.result = result;
  await save(message, check);
  record("check.result", { token: check.tokenUuid, purpose: check.purpose, ...result, card: message.id });
  await checkHandlers[check.purpose]?.(message, check);
}

/** GM: Advantage or Disadvantage on top of the rules' own, before the roll. Click again to remove. */
export async function setMode(message, mode) {
  const check = stateOf(message);
  if (check.result) return;
  check.mode = check.mode === mode ? null : mode;
  await save(message, check);
  record("override", { token: check.tokenUuid, who: game.user.name, what: check.mode ?? "advantage removed", card: message.id });
}

/** GM: decide without a roll, or overrule one. */
export async function decide(message, success) {
  const check = stateOf(message);
  record("override", { token: check.tokenUuid, who: game.user.name, what: success ? "Success" : "Failure", card: message.id });
  await settle(message, check, { success, by: "gm", total: check.result?.total ?? null });
}

/** The d20s of a roll: every face rolled and the one kept. */
export function d20Of(roll) {
  const results = roll.dice?.[0]?.results ?? [];
  const faces = results.filter(r => !r.rerolled).map(r => r.result);
  const kept = results.find(r => r.active && !r.discarded)?.result ?? faces[0];
  return { faces, kept };
}

/** Owner or GM: roll in this browser, then tell the GM. */
export async function rollCheck(message, { event, dialog = {} } = {}) {
  const check = stateOf(message);
  if (check.result) return;
  const tokenDoc = await fromUuid(check.tokenUuid);
  const actor = tokenDoc?.actor;
  if (!actor?.isOwner) return ui.notifications.warn("Flight Plan: only the owner or the GM can roll this.");
  const { type, key } = check.roll;
  // Only the GM's extra Advantage or Disadvantage is passed, so the rules' own still apply.
  const config = { target: check.dc, ...(event ? { event } : {}), ...(check.mode ? { [check.mode]: true } : {}) };
  let rolls;
  if (type === "skill") rolls = await actor.rollSkill({ ...config, skill: key }, dialog);
  else if (type === "save") rolls = await actor.rollSavingThrow({ ...config, ability: key }, dialog);
  else rolls = await actor.rollAbilityCheck({ ...config, ability: key }, dialog);
  const roll = Array.isArray(rolls) ? rolls[0] : rolls;
  if (!roll) return;
  const mode = roll.hasAdvantage ? "advantage" : roll.hasDisadvantage ? "disadvantage" : null;
  const msg = { type: "checkResult", messageId: message.id, total: roll.total, d20: { ...d20Of(roll), mode }, by: "roll" };
  if (game.user.isGM) return applyResult(msg);
  if (sendToGM(msg) !== "sent") ui.notifications.warn("Flight Plan: no GM is online to record the roll.");
}

/** GM side: a roll made on a check card. */
export async function applyResult(msg) {
  const message = game.messages.get(msg.messageId);
  if (!message) return;
  const check = stateOf(message);
  const user = game.users.get(msg.from);
  if (user && !user.isGM) {
    const tokenDoc = await fromUuid(check.tokenUuid);
    if (!tokenDoc?.testUserPermission(user, "OWNER")) return;
  }
  // A first roll needs an open check; a reroll needs a rolled one.
  if (msg.by === "inspiration" ? check.result?.by !== "roll" : !!check.result) return;
  await settle(message, check, { total: msg.total, success: msg.total >= check.dc, by: msg.by, d20: msg.d20 });
}

/**
 * Heroic Inspiration rerolls one die (PHB). With Advantage or Disadvantage the lower die is the one rerolled.
 * Returns the new total.
 */
export function inspiredTotal(total, d20, fresh) {
  let kept = fresh;
  if (d20.mode && d20.faces.length > 1) {
    const high = Math.max(...d20.faces);
    kept = d20.mode === "advantage" ? Math.max(high, fresh) : Math.min(high, fresh);
  }
  return total - d20.kept + kept;
}

export const hasInspiration = actor => actor?.type === "character" && !!actor.system?.attributes?.inspiration;

/** Owner: spend Heroic Inspiration on the roll just made. */
export async function useInspiration(message) {
  const check = stateOf(message);
  const tokenDoc = await fromUuid(check.tokenUuid);
  const actor = tokenDoc?.actor;
  if (check.result?.by !== "roll" || !actor?.isOwner || !hasInspiration(actor)) return;
  await actor.update({ "system.attributes.inspiration": false });
  const die = await new Roll("1d20").evaluate();
  await die.toMessage({ flavor: "Heroic Inspiration reroll", speaker: ChatMessage.getSpeaker({ actor }) });
  const total = inspiredTotal(check.result.total, check.result.d20, die.total);
  const msg = { type: "checkResult", messageId: message.id, total, d20: { ...check.result.d20, kept: die.total }, by: "inspiration" };
  if (game.user.isGM) return applyResult(msg);
  if (sendToGM(msg) !== "sent") ui.notifications.warn("Flight Plan: no GM is online to record the reroll.");
}

/** GM: award Heroic Inspiration from any Flight Plan card. */
export async function giveInspiration(message, tokenUuid) {
  const tokenDoc = await fromUuid(tokenUuid);
  const actor = tokenDoc?.actor;
  if (actor?.type !== "character") return;
  if (hasInspiration(actor)) {
    ui.notifications.warn(`Flight Plan: ${label(tokenDoc)} already has Heroic Inspiration. It would be lost unless passed to another player character.`);
    return;
  }
  await actor.update({ "system.attributes.inspiration": true });
  record("override", { token: tokenUuid, who: game.user.name, what: "Heroic Inspiration given", card: message.id });
  const check = message.getFlag(MODULE_ID, "check");
  const note = "GM: Heroic Inspiration given.";
  if (check) return save(message, { ...stateOf(message), notes: [...(check.notes ?? []), note] });
  const line = `<p class="fp-line"><b>${note}</b></p>`;
  const at = message.content.lastIndexOf("</div>");
  await message.update({ content: `${message.content.slice(0, at)}${line}${message.content.slice(at)}` });
}
