/**
 * Check cards: a Flight Plan card that asks for a check or save, with roll options (rerolls, added dice,
 * set results) and the GM's rule-of-cool buttons.
 * Stages: asked, rolled (options open), resolved. The outcome applies only when resolved.
 * State: flags.flight-plan.check = { tokenUuid, roll: {type, key}, dc, purpose, title, reason, mode, noMode,
 *   portent, result, resolved, used: [], notes: [] }
 * A later feature asks with postCheckCard() and hears the outcome through checkHandlers[purpose].
 */
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { cardContent, postCard } from "./cards.mjs";
import { activeCombat, label, tokenDistance, turnKey } from "./tokens.mjs";
import { traitById } from "./roll-traits.mjs";
import { addAmount, applyOption, autoAdvantage, autoBonusesFor, autoDisadvantage, floorFor, optionsFor, penaltiesFor, poolItem, raiseTotal, replacedKept } from "./roll-options.mjs";
import { markReaction, reactionUsed } from "./reaction.mjs";
import { cantReact } from "./blocks.mjs";
import { fearInSight } from "./fear.mjs";

export const checkHandlers = {};

export function rollOptionsOn() {
  try { return game.settings.get(MODULE_ID, "rollOptions") !== false; } catch { return false; }
}

const rollLabel = ({ type, key }) => {
  const dnd = CONFIG.DND5E ?? {};
  if (type === "skill") return `${dnd.skills?.[key]?.label ?? key} check`;
  return `${dnd.abilities?.[key]?.label ?? key} ${type === "save" ? "saving throw" : "check"}`;
};

const whisperFor = tokenDoc => game.users.filter(u => u.isGM || tokenDoc.testUserPermission(u, "OWNER")).map(u => u.id);

/** The parts of a creature the roll options read. */
export function holderOf(actor, tokenDoc = actor?.token ?? null) {
  const items = Array.from(actor?.items ?? [], i => {
    const max = Number(i.system?.uses?.max) || 0;
    return { id: i.id, name: i.name, worn: isWorn(i), uses: { max, value: max ? Number(i.system.uses.value ?? max - (i.system.uses.spent ?? 0)) : 0 } };
  });
  const active = Array.from(actor?.appliedEffects ?? actor?.effects ?? []).filter(e => !e.disabled);
  const effects = active.map(e => e.name);
  const changeKeys = active.flatMap(e => Array.from(e.system?.changes ?? e.changes ?? [], c => c.key));
  const numeric = active.filter(e => (e.system?.changes ?? e.changes ?? []).length).map(e => e.name);
  const spent = active.filter(e => e.flags?.[MODULE_ID]?.saveUsed).map(e => e.name);
  const combat = activeCombat(tokenDoc?.parent);
  const used = actor?.getFlag?.(MODULE_ID, "roundUsed");
  const roundUsed = combat && used?.round === `${combat.id}:${combat.round}` ? used.ids : [];
  const near = Array.from(tokenDoc?.parent?.tokens ?? [])
    .filter(t => t.id !== tokenDoc.id && t.actor && !t.hidden)
    .map(t => ({
      friendly: t.disposition === tokenDoc.disposition, distance: tokenDistance(tokenDoc, t),
      items: Array.from(t.actor.items, i => i.name), effects: Array.from(t.actor.appliedEffects ?? t.actor.effects ?? [], e => e.name),
      worn: Array.from(t.actor.items).filter(isWorn).map(i => i.name), levels: classLevels(t.actor)
    }));
  // Familiar Friend: a friendly creature within 5 ft named or typed as a familiar.
  const familiarNear = near.some(n => n.friendly && n.distance <= 5)
    && Array.from(tokenDoc?.parent?.tokens ?? []).some(t => t.id !== tokenDoc.id && t.disposition === tokenDoc.disposition
      && /familiar/i.test(`${t.name} ${t.actor?.name ?? ""}`) && tokenDistance(tokenDoc, t) <= 5);
  return {
    items, effects, numeric, spent, near, roundUsed, familiarNear, str: Number(actor?.system?.abilities?.str?.value) || 0,
    changeKeys, statuses: Array.from(actor?.statuses ?? []), dawnUsed: actor?.getFlag?.(MODULE_ID, "dawnUsed") ?? [],
    intMod: Number(actor?.system?.abilities?.int?.mod) || 0, prof: Number(actor?.system?.attributes?.prof) || 0,
    flags: actor?.flags?.dnd5e ?? {}, inspiration: hasInspiration(actor)
  };
}

/** An item counts as worn or held: equipped when it can be, and attuned when it needs it. */
export const isWorn = i => i?.system?.equipped !== false && (i?.system?.attunement !== "required" || !!i.system.attuned);

/** Class levels by class identifier: { paladin: 17 }. */
const classLevels = actor => Object.fromEntries(Object.entries(actor?.classes ?? {}).map(([k, c]) => [k, Number(c.system?.levels) || 0]));

/** The creature a card is about, as the roll options read it (type, items, effects, damage types). */
export const sourceOf = (tokenDoc, damageTypes = []) => ({
  type: tokenDoc?.actor?.system?.details?.type?.value ?? "",
  items: Array.from(tokenDoc?.actor?.items ?? [], i => i.name),
  effects: Array.from(tokenDoc?.actor?.appliedEffects ?? tokenDoc?.actor?.effects ?? [], e => e.name),
  damageTypes
});

function checkContext(check, actor) {
  const ability = check.roll.type === "skill"
    ? actor?.system?.skills?.[check.roll.key]?.ability ?? CONFIG.DND5E?.skills?.[check.roll.key]?.ability
    : check.roll.key;
  const proficient = check.roll.type === "skill" && (actor?.system?.skills?.[check.roll.key]?.value ?? 0) >= 1;
  return { ...check, ability, proficient };
}

/** Every option open on a card: [{trait, by: TokenDocument, self}]. */
export function openOptions(check, tokenDoc) {
  if (!tokenDoc?.actor || !rollOptionsOn()) return [];
  const ctx = checkContext(check, tokenDoc.actor);
  const out = [];
  const others = Array.from(tokenDoc.parent?.tokens ?? []).filter(t => t.id !== tokenDoc.id && t.actor && !t.hidden);
  for (const by of [tokenDoc, ...others]) {
    const self = by === tokenDoc;
    const rel = {
      self,
      distance: self ? 0 : tokenDistance(by, tokenDoc),
      reactionFree: !reactionUsed(by) && !cantReact(by)
    };
    for (const trait of optionsFor(ctx, holderOf(by.actor, by), rel)) {
      // Portent: once per turn.
      if (trait.kind === "portent" && activeCombat(tokenDoc.parent) && by.getFlag?.(MODULE_ID, "portent") === turnKey(activeCombat(tokenDoc.parent))) continue;
      out.push({ trait, by, self });
    }
  }
  return out;
}

/** The card parts for a check in its current state. */
export function checkCard(check, name, options = []) {
  const lines = [`${name}: DC ${check.dc} ${rollLabel(check.roll)}.`];
  if (check.reason) lines.push(check.reason);
  if (check.mode) lines.push(`GM: ${check.mode === "advantage" ? "Advantage" : "Disadvantage"}.`);
  const r = check.result;
  if (r) {
    const outcome = r.success ? "Success" : "Failure";
    lines.push(r.by === "gm" ? `GM: ${outcome}.` : `Total ${r.total}: ${outcome}.`);
  }
  lines.push(...(check.notes ?? []));
  const buttons = [];
  if (!r) {
    buttons.push({ action: "fp-check-roll", label: "Roll", icon: "fa-solid fa-dice-d20" });
    buttons.push({ action: "fp-check-adv", label: "Advantage", icon: "fa-solid fa-angles-up", gm: true });
    buttons.push({ action: "fp-check-dis", label: "Disadvantage", icon: "fa-solid fa-angles-down", gm: true });
  }
  for (const { trait, by, self } of options) {
    buttons.push({
      action: "fp-check-option", icon: "fa-solid fa-star",
      label: self ? trait.label : `${trait.label} (${label(by)})`,
      data: `${trait.id}|${by.uuid}`, owner: by.uuid
    });
  }
  if (r && !check.resolved) {
    buttons.push({ action: "fp-check-accept", label: "Accept", icon: "fa-solid fa-check-double", owner: check.tokenUuid });
    buttons.push({ action: "fp-check-resolve", label: "Resolve", icon: "fa-solid fa-gavel", gm: true });
  }
  if (!check.resolved) {
    buttons.push({ action: "fp-check-success", label: "Success", icon: "fa-solid fa-check", gm: true });
    buttons.push({ action: "fp-check-failure", label: "Failure", icon: "fa-solid fa-xmark", gm: true });
  }
  return { kind: "check", title: check.title, lines, buttons };
}

/** GM side: ask for a check or save. roll = { type: "ability"|"skill"|"save", key } */
export async function postCheckCard(tokenDoc, { roll, dc, title, reason = "", purpose = "test", data = null, mode = null, source = null }) {
  const check = { tokenUuid: tokenDoc.uuid, roll, dc, title, reason, purpose, data, mode, source, result: null, resolved: false, used: [], notes: [] };
  const options = openOptions(check, tokenDoc);
  return postCard({
    ...checkCard(check, label(tokenDoc), options),
    // Owners of a creature with an option see the card too.
    whisper: [...new Set([tokenDoc, ...options.map(o => o.by)].flatMap(whisperFor))],
    flags: { tokenUuid: tokenDoc.uuid, check }
  });
}

const stateOf = message => foundry.utils.deepClone(message.getFlag(MODULE_ID, "check"));

/** GM side: store a new state and redraw the card. Owners of creatures with an option are added to the card. */
async function save(message, check) {
  const tokenDoc = await fromUuid(check.tokenUuid);
  const options = openOptions(check, tokenDoc);
  const change = {
    content: cardContent(checkCard(check, label(tokenDoc), options)),
    [`flags.${MODULE_ID}.check`]: check
  };
  if (message.whisper?.length) {
    const add = options.flatMap(o => whisperFor(o.by));
    change.whisper = [...new Set([...message.whisper.map(u => u.id ?? u), ...add])];
  }
  await message.update(change);
}

async function resolveCheck(message, check) {
  check.resolved = true;
  await save(message, check);
  record("check.result", { token: check.tokenUuid, purpose: check.purpose, ...check.result, card: message.id });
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

/** GM: decide without a roll, or overrule one. Closes the card. */
export async function decide(message, success) {
  const check = stateOf(message);
  if (check.resolved) return;
  record("override", { token: check.tokenUuid, who: game.user.name, what: success ? "Success" : "Failure", card: message.id });
  check.result = { success, by: "gm", total: check.result?.total ?? null };
  await resolveCheck(message, check);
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
  // Only the extra Advantage or Disadvantage is passed, so the rules' own still apply. Both together cancel everything.
  const mode = check.noMode ? { advantage: true, disadvantage: true }
    : {
      ...(check.mode ? { [check.mode]: true } : {}),
      ...(rollOptionsOn() && autoAdvantage(checkContext(check, actor), holderOf(actor, tokenDoc)) ? { advantage: true } : {})
    };
  // Frightened: Disadvantage on ability checks while the source is in line of sight.
  if (!check.noMode && type !== "save" && fearInSight(tokenDoc)) mode.disadvantage = true;
  if (!check.noMode && rollOptionsOn() && autoDisadvantage(checkContext(check, actor), holderOf(actor, tokenDoc))) mode.disadvantage = true;
  const climber = Array.from(actor.appliedEffects ?? actor.effects ?? []).some(e => !e.disabled && e.name === "Climber");
  if (!check.noMode && check.purpose === "climb" && climber) mode.advantage = true;
  // Powerful Build (Goliath): Advantage on checks to end Grappled.
  if (!check.noMode && check.purpose === "escape" && check.data?.grappled
    && Array.from(actor.items ?? []).some(i => i.name === "Powerful Build")) mode.advantage = true;
  // Skulker (Fog of War): Advantage on the Stealth check to Hide in combat.
  if (!check.noMode && check.purpose === "hide" && activeCombat(tokenDoc.parent)
    && Array.from(actor.items ?? []).some(i => i.name === "Skulker")) mode.advantage = true;
  const config = { target: check.dc, ...(event ? { event } : {}), ...mode };
  let rolls;
  if (type === "skill") rolls = await actor.rollSkill({ ...config, skill: key }, dialog);
  else if (type === "save") rolls = await actor.rollSavingThrow({ ...config, ability: key }, dialog);
  else rolls = await actor.rollAbilityCheck({ ...config, ability: key }, dialog);
  const roll = Array.isArray(rolls) ? rolls[0] : rolls;
  if (!roll) return;
  const rolled = roll.hasAdvantage ? "advantage" : roll.hasDisadvantage ? "disadvantage" : null;
  const msg = { type: "checkResult", messageId: message.id, total: roll.total, d20: { ...d20Of(roll), mode: rolled } };
  return toGM(msg, applyResult, "record the roll");
}

function toGM(msg, local, what) {
  if (game.user.isGM) return local(msg);
  if (sendToGM(msg) !== "sent") ui.notifications.warn(`Flight Plan: no GM is online to ${what}.`);
}

/** Is the sender allowed to act for this token? Messages from this browser carry no sender. */
function mayAct(msg, tokenDoc) {
  const user = game.users.get(msg.from);
  return !user || user.isGM || !!tokenDoc?.testUserPermission(user, "OWNER");
}

/** GM side: the first roll on a check card. */
export async function applyResult(msg) {
  const message = game.messages.get(msg.messageId);
  if (!message) return;
  const check = stateOf(message);
  const tokenDoc = await fromUuid(check.tokenUuid);
  if (check.result || !mayAct(msg, tokenDoc)) return;
  let { total, d20 } = msg;
  const notes = [...(check.notes ?? [])];
  if (check.portent !== undefined && check.portent !== null) {
    total = total - d20.kept + check.portent;
    d20 = { faces: [check.portent], kept: check.portent, mode: null };
    notes.push(`Portent: the d20 is ${check.portent}.`);
  }
  if (check.pending) total += check.pending;
  const floor = rollOptionsOn() ? floorFor(checkContext(check, tokenDoc?.actor), holderOf(tokenDoc?.actor, tokenDoc)) : null;
  if (floor && d20.kept < floor.min) {
    total = total - d20.kept + floor.min;
    d20 = { ...d20, kept: floor.min };
    notes.push(`${floor.label}: the d20 counts as ${floor.min}.`);
  }
  const actor = tokenDoc?.actor;
  for (const b of rollOptionsOn() && actor ? autoBonusesFor(checkContext(check, actor), holderOf(actor, tokenDoc)) : []) {
    if (!b.value) continue;
    total += b.value;
    notes.push(`${b.label}: ${b.value > 0 ? "+" : ""}${b.value}.`);
  }
  for (const trait of rollOptionsOn() ? penaltiesFor(checkContext(check, actor), holderOf(actor, tokenDoc)) : []) {
    const value = await showRoll(trait.die, trait.label, actor);
    total -= value;
    notes.push(`${trait.label}: -${value}.`);
    if (trait.consumeEffect) {
      const effect = Array.from(actor.appliedEffects ?? actor.effects ?? []).find(e => trait.effects.includes(e.name));
      await effect?.delete?.();
    }
  }
  if (rollOptionsOn() && actor) {
    const raised = raiseTotal(checkContext(check, actor), holderOf(actor, tokenDoc), total);
    if (raised.line) { total = raised.total; notes.push(`${raised.line}.`); }
    await useStaggered(checkContext(check, actor), actor);
  }
  check.notes = notes;
  check.result = { total, success: total >= check.dc, by: "roll", d20 };
  record("check.roll", { token: check.tokenUuid, purpose: check.purpose, total, card: message.id });
  await save(message, check);
}

/** dnd5e.restCompleted: a rest that starts a new day brings back what lasts until the next dawn (Luck Blade). */
export async function onRestCompleted(actor, result, config) {
  if (!(result?.newDay ?? config?.newDay) || !actor?.getFlag?.(MODULE_ID, "dawnUsed")) return;
  await actor.unsetFlag(MODULE_ID, "dawnUsed");
}

/** Staggered: the next save is the only one it weighs on; the effect stays for its Opportunity Attack part. */
async function useStaggered(ctx, actor) {
  if (ctx.roll.type !== "save") return;
  const effect = Array.from(actor.appliedEffects ?? actor.effects ?? []).find(e => e.name === "Staggered" && !e.flags?.[MODULE_ID]?.saveUsed);
  await effect?.setFlag?.(MODULE_ID, "saveUsed", true);
}

export const hasInspiration = actor => actor?.type === "character" && !!actor.system?.attributes?.inspiration;

async function showRoll(formula, flavor, actor) {
  const die = await new Roll(formula).evaluate();
  await die.toMessage({ flavor, speaker: ChatMessage.getSpeaker({ actor }) });
  return die.total;
}

const askNumber = async (title, labelText, min, max) => foundry.applications.api.DialogV2.prompt({
  window: { title },
  content: `<div class="fp-form"><label>${labelText} <input type="number" name="n" min="${min}" max="${max}"></label></div>`,
  ok: { label: "Use", callback: (event, button) => Number(button.form.elements.n.value) || null },
  rejectClose: false
});

/** The die an "add" or "subtract" option rolls. */
async function dieFor(trait, actor) {
  if (trait.die === "ask") {
    const size = await askNumber(trait.label, "Die size (6, 8, 10 or 12)", 4, 12);
    return size ? `1d${size}` : null;
  }
  if (trait.die === "theater") return theaterDie(actor);
  if (trait.die !== "bardic" && trait.die !== "bardicOwn") return trait.die;
  let bard = actor;
  if (trait.die === "bardic") {
    const effect = Array.from(actor.appliedEffects ?? actor.effects ?? []).find(e => trait.effects.includes(e.name));
    bard = effect?.getSourceActor?.() ?? null;
  }
  const die = bard?.system?.scale?.bard?.inspiration?.die;
  return die ? `1${String(die).replace(/^\d+/, "")}` : "1d6";
}

/** DMG Bastion Theater: the Theater die is a d6, a d8 from level 13 and a d10 from level 17. */
export const theaterDie = actor => {
  const level = Number(actor?.system?.details?.level) || 0;
  return level >= 17 ? "1d10" : level >= 13 ? "1d8" : "1d6";
};

const bonusFor = (trait, actor) => {
  if (trait.bonus === "fighterLevel") return Number(actor.classes?.fighter?.system?.levels) || 0;
  if (trait.bonus === "rageDamage") return Number(actor.system?.scale?.barbarian?.["rage-damage"]?.value) || 0;
  return 0;
};

async function spend(actor, itemId, delta) {
  const item = actor.items.get?.(itemId) ?? Array.from(actor.items).find(i => i.id === itemId);
  if (item) await item.update({ "system.uses.spent": Math.max(0, (Number(item.system.uses.spent) || 0) + delta) });
}

/** The owner of the creature using it: roll what is needed, pay for it, then tell the GM. */
export async function useOption(message, traitId, byUuid) {
  const check = stateOf(message);
  const trait = traitById(traitId);
  const tokenDoc = await fromUuid(check.tokenUuid);
  const by = await fromUuid(byUuid ?? check.tokenUuid);
  if (!trait || !by?.actor?.isOwner) return;
  const open = openOptions(check, tokenDoc).some(o => o.trait.id === traitId && o.by.uuid === by.uuid);
  if (!open) return ui.notifications.warn("Flight Plan: that option is not available any more.");
  const actor = by.actor;
  const change = {};
  const roller = checkContext(check, tokenDoc.actor);
  const pool = poolItem(trait, holderOf(actor, by));
  if (!trait.inspiration && !pool && !trait.consumeEffect) {
    const yes = await foundry.applications.api.DialogV2.confirm({
      window: { title: trait.label }, content: `<p>Use ${trait.label}? Mark any cost on the sheet yourself.</p>`, rejectClose: false
    });
    if (!yes) return;
  }
  if (trait.kind === "portent") {
    change.value = await askNumber("Portent", "Foretelling roll", 1, 20);
    if (!change.value || change.value < 1 || change.value > 20) return;
  } else if (trait.kind === "reroll") {
    change.value = await showRoll(trait.advantage ? "2d20kh" : "1d20", trait.label, actor);
    change.bonus = bonusFor(trait, tokenDoc.actor);
    change.floor = floorFor(roller, holderOf(tokenDoc.actor, tokenDoc))?.min;
  } else if (["add", "subtract", "preAdd", "preSubtract"].includes(trait.kind)) {
    const flat = addAmount(trait, holderOf(actor, by));
    if (flat !== null) change.value = flat;
    else {
      const die = await dieFor(trait, actor);
      if (!die) return;
      change.value = await showRoll(die, trait.label, actor);
    }
  }
  // "Not spent if it still fails" (Tactical Mind, Peerless Skill).
  const wasted = trait.refund && check.result && check.result.total + change.value < check.dc;
  if (trait.inspiration) await actor.update({ "system.attributes.inspiration": false });
  const turn = activeCombat(by.parent);
  if (trait.oncePerRound && turn) {
    const prior = actor.getFlag(MODULE_ID, "roundUsed");
    const round = `${turn.id}:${turn.round}`;
    await actor.setFlag(MODULE_ID, "roundUsed", { round, ids: [...(prior?.round === round ? prior.ids : []), trait.id] });
  }
  if (pool && !wasted) await spend(actor, pool.id, 1);
  if (trait.perDawn) await actor.setFlag(MODULE_ID, "dawnUsed", [...(actor.getFlag(MODULE_ID, "dawnUsed") ?? []), trait.id]);
  if (trait.consumeEffect) {
    const effect = Array.from(actor.appliedEffects ?? actor.effects ?? []).find(e => trait.effects.includes(e.name));
    await effect?.delete?.();
  }
  const msg = { type: "checkOption", messageId: message.id, option: trait.id, by: by.uuid, change };
  return toGM(msg, applyCheckOption, "record it");
}

/** GM side: an option used on a check card. */
export async function applyCheckOption(msg) {
  const message = game.messages.get(msg.messageId);
  const trait = traitById(msg.option);
  if (!message || !trait) return;
  const check = stateOf(message);
  const by = await fromUuid(msg.by);
  const key = trait.group ?? trait.id;
  if (check.resolved || check.used?.includes(key) || !mayAct(msg, by)) return;
  const who = by.uuid === check.tokenUuid ? "" : ` (${label(by)})`;
  check.used = [...(check.used ?? []), key];
  if (trait.kind === "advantage") check.mode = "advantage";
  else if (trait.kind === "disadvantage") {
    // Advantage and Disadvantage together cancel each other.
    if (check.mode === "advantage") { check.noMode = true; check.mode = null; } else check.mode = "disadvantage";
  }
  else if (trait.kind === "noMode") { check.noMode = true; check.mode = null; }
  else if (trait.kind === "portent") {
    check.portent = msg.change.value;
    const c = activeCombat(by.parent);
    if (c) await by.setFlag(MODULE_ID, "portent", turnKey(c));
  } else if (trait.kind === "preAdd") check.pending = (check.pending ?? 0) + msg.change.value;
  else if (trait.kind === "preSubtract") check.pending = (check.pending ?? 0) - msg.change.value;
  else {
    if (!check.result || check.result.by === "gm") return;
    check.result = applyOption(check.result, trait, msg.change, check.dc);
  }
  const rolled = ["add", "subtract", "reroll", "preAdd", "preSubtract"].includes(trait.kind);
  check.notes = [...(check.notes ?? []), `${trait.label.split(":")[0]}${who}${rolled ? `: rolled ${msg.change.value}` : " used"}.`];
  if (trait.reaction) await markReaction(by, trait.label.split(":")[0]);
  record("rollOption", { token: check.tokenUuid, by: by.uuid, option: trait.id, change: msg.change, result: check.result, card: message.id });
  await save(message, check);
}

/** The roller accepts. The card closes unless another creature still has an option; then the GM resolves it. */
export async function accept(message) {
  const msg = { type: "checkAccept", messageId: message.id };
  return toGM(msg, applyAccept, "close the card");
}

export async function applyAccept(msg) {
  const message = game.messages.get(msg.messageId);
  if (!message) return;
  const check = stateOf(message);
  const tokenDoc = await fromUuid(check.tokenUuid);
  if (check.resolved || !check.result || !mayAct(msg, tokenDoc)) return;
  const waiting = openOptions(check, tokenDoc).filter(o => !o.self);
  if (!waiting.length) return resolveCheck(message, check);
  const note = "Accepted. Waiting for the GM to resolve.";
  if (!check.notes?.includes(note)) check.notes = [...(check.notes ?? []), note];
  await save(message, check);
}

/** GM: close the card with the result as it stands. */
export async function resolveNow(message) {
  const check = stateOf(message);
  if (check.resolved || !check.result) return;
  await resolveCheck(message, check);
}

/** Owner: spend Heroic Inspiration on the roll just made. */
export const useInspiration = message => useOption(message, "inspiration");

/** Kept for the Node tests: the total after Heroic Inspiration rerolls one die. */
export const inspiredTotal = (total, d20, fresh) => total - d20.kept + replacedKept(d20, fresh);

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

