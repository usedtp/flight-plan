/**
 * Hide (2024 PHB): the player asks, the GM confirms cover, a DC 15 Stealth check card; on a success the creature
 * is Invisible while hidden and its total is the DC to find it. Hiding ends on an attack roll, a Verbal spell,
 * a noise, or being found. A hidden creature that moves into an enemy's line of sight is put to the GM.
 * The GM can overrule every step.
 */
import { castSource } from "./teleport-core.mjs";
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { markAllowed, notifyOwners, postCard } from "./cards.mjs";
import { checkHandlers, postCheckCard } from "./checks.mjs";
import { activeCombat, inCombat, label, origin, strip } from "./tokens.mjs";
import { isHostile } from "./geometry.mjs";
import { log } from "./diag.mjs";
import { canSee, sightModes } from "./sight.mjs";
import { conditionSight, firstSpotted, hideCost } from "./hide-core.mjs";
import { hitResult } from "./blocks.mjs";

export function hideOn() {
  try { return game.settings.get(MODULE_ID, "hide") !== false; } catch { return false; }
}

/** Conditions and senses that decide sight without Foundry's vision: statuses, Blindsight, Truesight, See Invisibility. */
const sightOf = tokenDoc => {
  const modes = tokenDoc?.actor ? sightModes(tokenDoc) : new Map();
  return { statuses: Array.from(tokenDoc?.actor?.statuses ?? []),
    senses: { blindsight: modes.get("blindsight") ?? 0, truesight: modes.get("seeAll") ?? 0, seeInvisibility: modes.get("seeInvisibility") ?? 0 } };
};

/**
 * Can this creature see the mover at `to`, for an Opportunity Attack or a readied "enters my reach" (2024 PHB)?
 * Blinded and Invisible always count (FP-10). With Hide on, Foundry's sight test (walls, light, Darkvision) counts too;
 * when that test can't run here (scene not on this canvas), the conditions alone decide and a warning is logged.
 */
export function reactionSees(observer, mover, to) {
  if (!conditionSight(sightOf(observer), sightOf(mover))) return false;
  if (!hideOn()) return true;
  const seen = canSee(observer, mover, { to });
  if (seen === null) log().warn("reaction sight: the sight test could not run here, so only Blinded and Invisible were checked", { observer: observer?.uuid, mover: mover?.uuid });
  return seen !== false;
}

const gmIds = () => ChatMessage.getWhisperRecipients("GM").map(u => u.id);
const norm = s => String(s ?? "").trim().toLowerCase();
const has = (set, v) => !!set && (set.has ? set.has(v) : Array.from(set).includes(v));
const itemNames = actor => Array.from(actor?.items ?? [], i => i.name);
const hidingEffects = actor => Array.from(actor?.effects ?? []).filter(e => has(e.statuses, "hiding"));
const dcText = dc => (Number.isFinite(dc) ? `DC ${dc}` : "DC unknown");

export const isHidden = tokenDoc => !!tokenDoc?.actor?.statuses?.has?.("hiding");

/** { dc, seen[] } of a creature hidden by Flight Plan, or null. A Hiding effect from elsewhere has no DC. */
export function hiddenState(tokenDoc) {
  const effect = hidingEffects(tokenDoc?.actor).find(e => e.getFlag?.(MODULE_ID, "hidden"));
  return effect?.getFlag(MODULE_ID, "hidden") ?? null;
}

export const costOfHide = actor => hideCost(itemNames(actor), Array.from(actor?.appliedEffects ?? actor?.effects ?? []).filter(e => !e.disabled).map(e => e.name));

/** Hostile, visible, conscious combatants. An Incapacitated creature can still see. */
export function enemiesOf(tokenDoc) {
  return Array.from(tokenDoc.parent?.tokens ?? []).filter(t => t.id !== tokenDoc.id && t.actor && !t.hidden && inCombat(t)
    && isHostile(tokenDoc.disposition, t.disposition)
    && !["unconscious", "dead"].some(s => t.actor.statuses?.has(s))
    && !(Number(t.actor.system?.attributes?.hp?.value) <= 0));
}

/** The token of an actor: the one in the active combat, else one on this scene. */
function tokenOfActor(actor) {
  if (!actor) return null;
  const c = activeCombat();
  const mine = Array.from(c?.combatants ?? []).filter(cb => cb.token && (cb.token.actor === actor || cb.token.actor?.uuid === actor.uuid));
  const found = (mine.find(cb => cb.id === c.combatant?.id) ?? mine[0])?.token;
  return found ?? actor.token ?? actor.getActiveTokens?.(false, true)?.[0] ?? null;
}

async function senderMayAct(msg) {
  const t = await fromUuid(msg.tokenUuid);
  const user = game.users.get(msg.from);
  return !t?.actor || (user && !user.isGM && !t.testUserPermission(user, "OWNER")) ? null : t;
}

/* -------------------------------------------- */
/*  State (GM side)                             */
/* -------------------------------------------- */

export async function setHidden(tokenDoc, dc, seen = null) {
  const actor = tokenDoc.actor;
  const old = hidingEffects(actor).map(e => e.id);
  if (old.length) await actor.deleteEmbeddedDocuments("ActiveEffect", old);
  // Enemies that see it already were allowed by the GM: don't ask about them while it moves.
  const already = seen ?? enemiesOf(tokenDoc).filter(e => canSee(e, tokenDoc, { unhidden: true }) === true).map(e => e.id);
  await actor.createEmbeddedDocuments("ActiveEffect", [{
    name: "Hiding",
    img: CONFIG.DND5E?.statusEffects?.hiding?.img ?? "icons/svg/invisible.svg",
    statuses: ["hiding", "invisible"],
    flags: { [MODULE_ID]: { hidden: { dc, seen: already } } }
  }]);
  record("hide.hidden", { token: tokenDoc.uuid, dc });
  notifyOwners(tokenDoc, `Hidden (${dcText(dc)}).`);
}

export async function endHiding(tokenDoc, why) {
  const actor = tokenDoc?.actor;
  if (!actor || !isHidden(tokenDoc)) return false;
  const ids = hidingEffects(actor).map(e => e.id);
  if (ids.length) await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
  if (isHidden(tokenDoc)) await actor.toggleStatusEffect("hiding", { active: false });
  record("hide.end", { token: tokenDoc.uuid, why });
  notifyOwners(tokenDoc, `No longer hidden: ${why}.`);
  return true;
}

/* -------------------------------------------- */
/*  Asking to Hide                              */
/* -------------------------------------------- */

/** Bar button, any browser. */
export function requestHide(tokenDoc) {
  if (sendToGM({ type: "hide", tokenUuid: tokenDoc.uuid }) !== "sent") ui.notifications.warn("Flight Plan: no GM is online to record Hide.");
}

/** GM side: the card where the GM confirms cover. */
export async function onHideMessage(msg) {
  const t = await senderMayAct(msg);
  if (!t || !hideOn()) return null;
  if (isHidden(t)) { ui.notifications.info(`Flight Plan: ${label(t)} is already hidden.`); return null; }
  const looks = enemiesOf(t).map(e => ({ e, sees: canSee(e, t) }));
  const seen = looks.some(x => x.sees !== false);
  return postCard({
    kind: "hide", whisper: gmIds(), title: "Hide",
    lines: [
      `${label(t)} wants to Hide (${costOfHide(t.actor)}).`,
      "Needs Heavily Obscured, or Three-Quarters or Total Cover, and no enemy's line of sight.",
      ...looks.map(({ e, sees }) => sees === null ? `${label(e)}: sight not checked (scene not on your canvas).` : `${label(e)} ${sees ? "can see" : "can't see"} ${label(t)}.`),
      ...(looks.length ? [] : ["No enemies in the combat."]),
      // Naturally Stealthy (05e 28.2f).
      ...(Array.from(t.actor?.items ?? []).some(i => i.name === "Naturally Stealthy") ? ["You can also hide behind a creature at least one size larger."] : [])
    ],
    flags: { tokenUuid: t.uuid },
    buttons: [
      { action: "fp-hide-ok", label: seen ? "Allow anyway: roll Stealth" : "Cover is good: roll Stealth", icon: "fa-solid fa-eye-slash", gm: true },
      { action: "fp-hide-no", label: "Can't hide", icon: "fa-solid fa-xmark", gm: true }
    ]
  });
}

export async function allowHide(message) {
  const t = await fromUuid(message.getFlag(MODULE_ID, "tokenUuid"));
  if (!t) return null;
  await markAllowed(message, ["fp-hide-ok", "fp-hide-no"], "GM: roll Stealth.");
  return postCheckCard(t, {
    roll: { type: "skill", key: "ste" }, dc: 15, title: "Hide", purpose: "hide",
    reason: "Success: Invisible while hidden. Your total is the DC to find you."
  });
}

export async function refuseHide(message) {
  const t = await fromUuid(message.getFlag(MODULE_ID, "tokenUuid"));
  if (!t) return;
  // Name only enemies the hider can see.
  const names = enemiesOf(t).filter(e => canSee(e, t) === true && canSee(t, e) !== false).map(label);
  notifyOwners(t, `You can't hide here.${names.length ? ` ${names.join(", ")} can see you.` : ""}`);
  record("hide.refused", { token: t.uuid });
  await markAllowed(message, ["fp-hide-ok", "fp-hide-no"], "GM: can't hide.");
}

checkHandlers.hide = async (message, check) => {
  const t = await fromUuid(check.tokenUuid);
  if (!t) return;
  if (!check.result.success) return notifyOwners(t, "Hide failed.");
  // A GM Success without a roll uses DC 15.
  await setHidden(t, Number.isFinite(check.result.total) ? check.result.total : 15);
};

/* -------------------------------------------- */
/*  What ends hiding                            */
/* -------------------------------------------- */

/** dnd5e.rollAttackV2, in the roller's browser. */
export function onHideAttackRoll(rolls, data) {
  if (!hideOn()) return;
  const t = tokenOfActor(data?.subject?.actor);
  if (!t || !isHidden(t)) return;
  sendToGM({ type: "hideAttack", tokenUuid: t.uuid, hit: hitResult(rolls?.[0]) });
}

/** dnd5e.postUseActivity: a spell with a Verbal component. */
const PHYSICAL = new Set(["weapon", "equipment", "consumable", "tool", "loot", "container"]);

export function onHideCast(activity) {
  const item = activity?.item;
  if (!hideOn() || item?.type !== "spell" || !has(item.system?.properties, "vocal")) return;
  // A spell cast from an item needs no components (2024 DMG).
  if (PHYSICAL.has(castSource(activity)?.type)) return;
  const t = tokenOfActor(activity.actor);
  if (!t || !isHidden(t)) return;
  sendToGM({ type: "hideNoise", tokenUuid: t.uuid, why: `cast ${item.name} (Verbal)` });
}

async function endWithCard(t, why) {
  const dc = hiddenState(t)?.dc ?? null;
  if (!await endHiding(t, why)) return null;
  return postCard({
    kind: "hideend", whisper: gmIds(), title: "No longer hidden",
    lines: [`${label(t)} ${why}: no longer hidden.`],
    flags: { tokenUuid: t.uuid, dc },
    buttons: [{ action: "fp-hide-keep", label: "Keep hidden", icon: "fa-solid fa-eye-slash", gm: true }]
  });
}

export async function onHideAttack(msg) {
  const t = await senderMayAct(msg);
  if (!t || !isHidden(t)) return;
  // Skulker (Sniper): a miss does not give the position away.
  if (msg.hit === false && itemNames(t.actor).some(n => norm(n) === "skulker")) {
    record("hide.skulkerMiss", { token: t.uuid });
    return;
  }
  await endWithCard(t, "made an attack roll");
}

export async function onHideNoise(msg) {
  const t = await senderMayAct(msg);
  if (t) await endWithCard(t, msg.why ?? "made a noise");
}

export async function keepHidden(message) {
  const f = message.flags[MODULE_ID];
  const t = await fromUuid(f.tokenUuid);
  if (!t) return;
  await setHidden(t, f.dc);
  await markAllowed(message, ["fp-hide-keep"], "GM: still hidden.");
}

/* -------------------------------------------- */
/*  Finding                                     */
/* -------------------------------------------- */

/** dnd5e.rollSkillV2: a Perception check while an enemy is hidden. */
export function onHideSearch(rolls, data) {
  if (!hideOn() || data?.skill !== "prc") return;
  const t = tokenOfActor(data.subject);
  if (!t || !activeCombat(t.parent) || !enemiesOf(t).some(isHidden)) return;
  sendToGM({ type: "hideSearch", tokenUuid: t.uuid, total: rolls?.[0]?.total });
}

export async function onHideSearchMessage(msg) {
  const seeker = await senderMayAct(msg);
  if (!seeker || !Number.isFinite(msg.total)) return;
  for (const t of enemiesOf(seeker).filter(isHidden)) {
    const dc = hiddenState(t)?.dc ?? null;
    const found = { action: "fp-found", label: "Found", icon: "fa-solid fa-eye", gm: true };
    const not = { action: "fp-notfound", label: "Not found", icon: "fa-solid fa-eye-slash", gm: true };
    await postCard({
      kind: "find", whisper: gmIds(), title: "Search",
      lines: [`Does ${label(seeker)} find ${label(t)}? Total ${msg.total} vs ${dcText(dc)}.`],
      flags: { tokenUuid: t.uuid, seeker: seeker.uuid },
      buttons: Number.isFinite(dc) && msg.total >= dc ? [found, not] : [not, found]
    });
  }
}

export async function markFound(message) {
  const t = await fromUuid(message.getFlag(MODULE_ID, "tokenUuid"));
  if (t) await endHiding(t, "found");
  await markAllowed(message, ["fp-found", "fp-notfound"], "Found.");
}

export const markNotFound = message => markAllowed(message, ["fp-found", "fp-notfound"], "Not found.");

/* -------------------------------------------- */
/*  Moving while hidden                         */
/* -------------------------------------------- */

const spot = step => strip({ x: step.x, y: step.y, elevation: step.elevation, width: step.width, height: step.height, shape: step.shape });

/** Steps at which a new enemy gets a line of sight on a hidden mover: Map step index to enemy tokens. */
export function spotStops(tokenDoc, steps, end) {
  const out = new Map();
  if (!hideOn() || !isHidden(tokenDoc)) return out;
  const known = new Set(hiddenState(tokenDoc)?.seen ?? []);
  for (const e of enemiesOf(tokenDoc)) {
    if (known.has(e.id)) continue;
    const i = firstSpotted(end, k => canSee(e, tokenDoc, { to: spot(steps[k]), unhidden: true }) === true);
    if (i !== null) out.set(i, [...(out.get(i) ?? []), e]);
  }
  return out;
}

/** Enemies with a line of sight on a position, for the planner. A player is told only of enemies their creature can see. */
export function watchersAt(tokenDoc, step) {
  if (!hideOn() || !isHidden(tokenDoc)) return [];
  return enemiesOf(tokenDoc).filter(e => (game.user.isGM || canSee(tokenDoc, e) === true)
    && canSee(e, tokenDoc, { to: spot(step), unhidden: true }) === true);
}

export function postSpotCard(tokenDoc, enemies, planId = null) {
  return postCard({
    kind: "spot", whisper: gmIds(), title: "In sight",
    lines: [
      `${label(tokenDoc)} moves into the line of sight of ${enemies.map(label).join(", ")}.`,
      "Stays hidden: not asked again for them."
    ],
    flags: { tokenUuid: tokenDoc.uuid, enemies: enemies.map(e => e.id), planId },
    buttons: [
      { action: "fp-spot-stays", label: "Stays hidden", icon: "fa-solid fa-eye-slash", gm: true },
      { action: "fp-spot-found", label: "Found", icon: "fa-solid fa-eye", gm: true }
    ]
  });
}

export async function spotStays(message) {
  const f = message.flags[MODULE_ID];
  const t = await fromUuid(f.tokenUuid);
  const effect = hidingEffects(t?.actor).find(e => e.getFlag?.(MODULE_ID, "hidden"));
  if (effect) {
    const state = effect.getFlag(MODULE_ID, "hidden");
    await effect.setFlag(MODULE_ID, "hidden", { ...state, seen: [...new Set([...(state.seen ?? []), ...f.enemies])] });
  }
  await markAllowed(message, ["fp-spot-stays", "fp-spot-found"], "Stays hidden.");
}

export async function spotFound(message) {
  const t = await fromUuid(message.getFlag(MODULE_ID, "tokenUuid"));
  if (t) await endHiding(t, "found");
  await markAllowed(message, ["fp-spot-stays", "fp-spot-found"], "Found.");
}

/** A move Flight Plan did not run (GM drag): say who can see the hidden creature now. */
export async function onHiddenMove(tokenDoc, movement) {
  if (!hideOn() || !isHidden(tokenDoc) || !activeCombat(tokenDoc.parent)) return;
  const start = movement?.origin;
  if (!start) return;
  const known = new Set(hiddenState(tokenDoc)?.seen ?? []);
  const now = origin(tokenDoc);
  const spotters = enemiesOf(tokenDoc).filter(e => !known.has(e.id)
    && canSee(e, tokenDoc, { to: spot(start), unhidden: true }) === false
    && canSee(e, tokenDoc, { to: now, unhidden: true }) === true);
  if (spotters.length) await postSpotCard(tokenDoc, spotters);
}
