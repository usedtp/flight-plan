/**
 * Spells, items and features that change movement beyond a Speed number (2024 PHB and DMG, 0.16.0):
 * Feather Fall, Water Walk, Levitate, Gust of Wind, Dash choices (Expeditious Retreat, Speedy, Charger),
 * Charge Attack, Step of the Wind extras, Psi-Powered Leap, Acrobatic Movement.
 * Speeds themselves come from dnd5e.
 */
import { activeEffects } from "./fear.mjs";
import { dashRefusal } from "./book-moves-core.mjs";
import { baseName } from "./teleport-core.mjs";
import { seesFor } from "./familiar-sight.mjs";
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { postCard, markAllowed } from "./cards.mjs";
import { activeCombat, label, ledger, origin, spaceCenters, speeds, tokenDistance, turnKey, updateLedger, isTurnOf } from "./tokens.mjs";
import { markReaction, reactionUsed } from "./reaction.mjs";
import { cantReact, hitResult, timing } from "./blocks.mjs";
import { canSee } from "./sight.mjs";
import { floorAt } from "./surface.mjs";
import { DESTRUCTIVE_STRIDE, FEATHER_FALL, GUST, LEVITATE, PSI_LEAP, STEP_CARRY, WATER_WALK } from "./movement-traits.mjs";
import { chargeNeed, gustCosts, straightEnd } from "./spell-core.mjs";

const norm = s => String(s ?? "").trim().toLowerCase();
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const gmIds = () => ChatMessage.getWhisperRecipients("GM").map(u => u.id);
const allowed = (t, from) => { const u = game.users.get(from); return !!t && (!u || u.isGM || t.testUserPermission(u, "OWNER")); };

export function featureMovesOn() {
  try { return game.settings.get(MODULE_ID, "featureMoves") !== false; } catch { return false; }
}

const effects = actor => Array.from(actor?.appliedEffects ?? actor?.effects ?? []).filter(e => !e.disabled && !e.isSuppressed);
export const hasEffect = (actor, name) => effects(actor).some(e => norm(e.name) === norm(name));
const items = actor => Array.from(actor?.items ?? []);
const itemNamed = (actor, name) => items(actor).find(i => norm(i.name) === norm(name)) ?? null;

/** Is the actor concentrating on this spell? dnd5e names the effect "Concentrating: <spell>". */
export const concentratingOn = (actor, spell) => effects(actor).some(e => Array.from(e.statuses ?? []).includes("concentrating")
  && (baseName(e.flags?.dnd5e?.item?.data?.name) === baseName(spell) || baseName(e.name).endsWith(baseName(spell))));

export const retreating = actor => concentratingOn(actor, "Expeditious Retreat");
export const hasted = actor => hasEffect(actor, "Hasted");
export const levitating = tokenDoc => featureMovesOn() && hasEffect(tokenDoc?.actor, LEVITATE.effect);

/** The combatant token of an actor, preferring the one whose turn it is. */
export function tokenOfActor(actor) {
  const c = activeCombat();
  if (!c || !actor) return null;
  const mine = Array.from(c.combatants).filter(cb => cb.token && (cb.token.actor === actor || cb.token.actor?.uuid === actor.uuid));
  return (mine.find(cb => cb.id === c.combatant?.id) ?? mine[0])?.token ?? null;
}

/* -------------------------------------------- */
/*  Gust of Wind                                */
/* -------------------------------------------- */

export function gustExtra(tokenDoc, steps, costs, distances) {
  if (!featureMovesOn()) return costs;
  const regions = Array.from(tokenDoc.parent?.regions ?? []).filter(r => norm(r.name).includes(GUST.region));
  if (!regions.length) return costs;
  const caster = Array.from(tokenDoc.parent.tokens ?? []).find(t => t.id !== tokenDoc.id && concentratingOn(t.actor, GUST.spell));
  if (!caster) return costs;
  const inside = steps.map(s => { const p = spaceCenters(tokenDoc, s)[0]; return regions.some(r => !!r.polygonTree?.testPoint(p)); });
  return gustCosts(costs, distances, inside, steps.map(s => tokenDistance(caster, tokenDoc, { posB: s })));
}

/* -------------------------------------------- */
/*  Water Walk, Levitate                        */
/* -------------------------------------------- */

/** GM side: keep a companion effect that lets a water walker ignore liquid, mud and snow terrain. */
export async function onWaterWalk(effect) {
  const actor = effect.parent?.documentName === "Actor" ? effect.parent : null;
  if (!actor || norm(effect.name) !== norm(WATER_WALK.effect)) return;
  const mine = Array.from(actor.effects ?? []).filter(e => e.getFlag?.(MODULE_ID, "waterWalk"));
  const on = featureMovesOn() && hasEffect(actor, WATER_WALK.effect);
  if (on && !mine.length) {
    await actor.createEmbeddedDocuments("ActiveEffect", [{
      name: "Water Walk: liquid as ground", img: "icons/svg/waterfall.svg",
      system: { changes: WATER_WALK.ignores.map(value => ({ key: "system.attributes.movement.ignoredDifficultTerrain", type: "add", value })) },
      flags: { [MODULE_ID]: { waterWalk: true } }
    }]);
  } else if (!on && mine.length) await actor.deleteEmbeddedDocuments("ActiveEffect", mine.map(e => e.id));
}

/** GM side: when Levitate ends, the creature floats gently to the ground. */
export async function onLevitateEnd(effect) {
  const actor = effect.parent?.documentName === "Actor" ? effect.parent : null;
  if (!featureMovesOn() || !actor || norm(effect.name) !== norm(LEVITATE.effect) || hasEffect(actor, LEVITATE.effect)) return;
  const t = tokenOfActor(actor);
  if (!t) return;
  const floor = floorAt(t, t._source);
  if (t._source.elevation <= floor) return;
  await t.move([{ ...origin(t), elevation: floor, action: "displace" }], { autoRotate: false });
  record("levitate.end", { token: t.uuid, to: floor });
}

/** The Haste spell: the compendium item, or a copy of it on a sheet (found by its name). */
function fromHasteSpell(origin) {
  if (/phbsplHaste00000/i.test(String(origin ?? ""))) return true;
  try { const src = origin ? fromUuidSync(origin) : null; return src?.type === "spell" && norm(src.name) === "haste"; } catch { return false; }
}

/** House rule hasteLethargy = auto, GM side: when Haste ends, Lethargy follows (a Potion of Speed makes none). */
export async function onHasteEnd(effect) {
  const actor = effect.parent?.documentName === "Actor" ? effect.parent : null;
  if (!actor || norm(effect.name) !== "hasted" || !fromHasteSpell(effect.origin)) return;
  if (!game.settings.get(MODULE_ID, "homebrew") || game.settings.get(MODULE_ID, "hasteLethargy") !== "auto") return;
  if (actor.collection?.has?.(actor.id) === false || hasEffect(actor, "Hasted") || hasEffect(actor, "Lethargy")) return;
  const own = itemNamed(actor, "Haste")?.effects?.find?.(e => norm(e.name) === "lethargy")?.toObject?.();
  const data = own ?? {
    name: "Lethargy", img: "icons/tools/nautical/anchor-blue.webp", origin: effect.origin, transfer: false, statuses: ["incapacitated"],
    duration: { value: null, units: "seconds", expiry: "targetEnd" },
    system: { magical: true, changes: [{ key: "system.attributes.movement.multiplier", type: "override", value: 0 }] }
  };
  delete data._id;
  await actor.createEmbeddedDocuments("ActiveEffect", [{ ...data, origin: effect.origin }]);
  record("haste.lethargy", { actor: actor.uuid });
}

/** Acrobatic Movement: no armor or Shield worn. */
export function fallsFreely(actor) {
  if (!featureMovesOn() || !itemNamed(actor, "Acrobatic Movement")) return false;
  return !items(actor).some(i => i.type === "equipment" && i.system?.equipped
    && ["light", "medium", "heavy", "shield"].includes(i.system?.type?.value));
}

/* -------------------------------------------- */
/*  Feather Fall                                */
/* -------------------------------------------- */

/** A caster sees the faller: with its own eyes, or through its familiar's (house rule, 05d 20.3; its Reaction case). */
const featherSees = (caster, faller) => canSee(caster, faller) !== false || seesFor(caster, faller, { spell: FEATHER_FALL.spell, range: FEATHER_FALL.range }).ok;

/** Combatants that can cast Feather Fall for this faller: within 60 ft, seeing it, Reaction free. */
export function featherCasters(faller) {
  if (!featureMovesOn()) return [];
  return Array.from(activeCombat(faller.parent)?.combatants ?? [], cb => cb.token).filter(t => t?.actor
    && itemNamed(t.actor, FEATHER_FALL.spell)
    && !reactionUsed(t) && !cantReact(t)
    && !["incapacitated", "unconscious", "dead"].some(s => t.actor.statuses?.has(s))
    && (t.id === faller.id || (tokenDistance(t, faller) <= FEATHER_FALL.range && featherSees(t, faller))));
}

/** Card button, in the caster's browser: cast through dnd5e, then tell the GM. */
export async function featherButton(message, button) {
  const caster = await fromUuid(button.dataset.value);
  const faller = message.getFlag(MODULE_ID, "tokenUuid");
  if (!caster?.actor?.isOwner) return;
  const activity = Array.from(itemNamed(caster.actor, FEATHER_FALL.spell)?.system?.activities ?? [])[0];
  if (activity && !(await activity.use())) return;
  if (sendToGM({ type: "feather", tokenUuid: faller, caster: caster.uuid, messageId: message.id }) !== "sent") ui.notifications.warn("Flight Plan: no GM is online.");
}

export async function onFeatherMessage(msg) {
  const faller = await fromUuid(msg.tokenUuid);
  const caster = await fromUuid(msg.caster);
  if (!faller || !allowed(caster, msg.from)) return;
  await markReaction(caster, FEATHER_FALL.spell);
  const message = game.messages.get?.(msg.messageId);
  // A drop beyond a wall has no height to descend: the faller just lands unhurt.
  const drop = message?.getFlag?.(MODULE_ID, "drop");
  if (!drop) await faller.setFlag(MODULE_ID, "slowFall", FEATHER_FALL.feet);
  record("featherFall", { token: faller.uuid, caster: caster.uuid });
  if (message) await markAllowed(message, ["fp-drop", "fp-water", "fp-feather"],
    drop ? `${label(caster)} cast Feather Fall: no damage, not Prone.` : `${label(caster)} cast Feather Fall: ${FEATHER_FALL.feet} ft per round, no damage.`);
  if (drop) return;
  await postCard({
    kind: "feather", whisper: gmIds(), title: "Feather Fall",
    lines: [`${label(faller)} descends ${FEATHER_FALL.feet} ft at the start of each of its turns.`],
    flags: { tokenUuid: faller.uuid },
    buttons: [{ action: "fp-descend", label: `Descend ${FEATHER_FALL.feet} ft`, icon: "fa-solid fa-feather", gm: true }]
  });
}

/* -------------------------------------------- */
/*  Dash                                        */
/* -------------------------------------------- */

const SPEED_NAMES = { walk: "Speed", fly: "Fly Speed", swim: "Swim Speed", climb: "Climb Speed", burrow: "Burrow Speed" };

/** Which Speed to Dash with (PHB: chosen each time). Asks only when there is more than one. */
export async function pickDashSpeed(tokenDoc, actions = ["walk"]) {
  const s = speeds(tokenDoc.actor);
  const own = Object.keys(SPEED_NAMES).filter(k => k === "walk" || Number(s[k]) > 0);
  if (own.length < 2 || !featureMovesOn()) return own[0] ?? "walk";
  const preferred = actions.find(a => own.includes(a) && a !== "walk") ?? "walk";
  const options = own.map(k => `<option value="${k}"${k === preferred ? " selected" : ""}>${SPEED_NAMES[k]} (${Number(s[k]) || 0} ft)</option>`).join("");
  return foundry.applications.api.DialogV2.prompt({
    window: { title: `Dash: ${label(tokenDoc)}` },
    content: `<div class="fp-form"><label>Dash with <select name="speed">${options}</select></label></div>`,
    ok: { label: "Dash", callback: (event, button) => button.form.elements.speed.value }, rejectClose: false
  });
}

/** GM side: mark that the creature took the Dash action. Speedy: no Difficult Terrain cost for the rest of its turn. */
export async function markDashed(tokenDoc) {
  if (!featureMovesOn() || !tokenDoc?.actor) return;
  await updateLedger(tokenDoc, { set: { dashed: true } });
  if (!isTurnOf(tokenDoc) || !itemNamed(tokenDoc.actor, "Speedy")) return;
  if (Array.from(tokenDoc.actor.effects ?? []).some(e => e.getFlag?.(MODULE_ID, "speed")?.id === "speedy")) return;
  await tokenDoc.actor.createEmbeddedDocuments("ActiveEffect", [{
    name: "Speedy: Dash over Difficult Terrain", img: "icons/svg/wingfoot.svg",
    system: { changes: [{ key: "system.attributes.movement.ignoredDifficultTerrain", type: "add", value: "all" }] },
    flags: { [MODULE_ID]: { speed: { id: "speedy", time: timing(tokenDoc, "turnEnd") } } }
  }]);
}

/** GM side: add the Dash. Charger: 10 ft more. */
/** True, with a warning, when the creature may not take the Dash action (Uncertain Footing). */
function dashRefused(tokenDoc) {
  const why = dashRefusal(activeEffects(tokenDoc.actor).map(e => e.name));
  if (why) ui.notifications.warn(`Flight Plan: ${label(tokenDoc)}. ${why}.`);
  return !!why;
}

export async function dash(tokenDoc, speed = "walk", note = "Dash") {
  if (dashRefused(tokenDoc)) return;
  const base = Number(speeds(tokenDoc.actor)[speed]) || 0;
  const charger = featureMovesOn() && itemNamed(tokenDoc.actor, "Charger") ? 10 : 0;
  await updateLedger(tokenDoc, { bonus: base + charger, note: `${note}${charger ? " (Charger +10)" : ""}` });
  record("ledger.adjust", { token: tokenDoc.uuid, bonus: base + charger, note });
  await markDashed(tokenDoc);
}

/** GM bar button. */
export async function dashButton(tokenDoc, actions) {
  const speed = await pickDashSpeed(tokenDoc, actions);
  if (speed) await dash(tokenDoc, speed);
}

/** Player bar: Expeditious Retreat, Dash as a Bonus Action. */
export async function onRetreat(tokenDoc) {
  const speed = await pickDashSpeed(tokenDoc);
  if (speed && sendToGM({ type: "dash", tokenUuid: tokenDoc.uuid, speed, retreat: true }) !== "sent") ui.notifications.warn("Flight Plan: no GM is online.");
}

/**
 * One Dash must never be added twice (17b.3): the player may press Dash on the bar and also use Dash on the sheet.
 * Each Dash added this turn is an entry; a button Dash and a sheet Dash pair up once. A GM fix Dash never pairs.
 * Pure: returns whether to add the movement, and the new list.
 */
export function dashPair(dashes, source, feet) {
  const other = { button: "sheet", sheet: "button" }[source];
  const i = other ? dashes.findIndex(d => d[other] && !d[source] && !d.gm) : -1;
  if (i >= 0) return { add: false, dashes: dashes.map((d, k) => (k === i ? { ...d, [source]: true } : d)) };
  return { add: true, dashes: [...dashes, { feet, [source]: true }] };
}

/** GM side: a player's Dash, from the bar button or the sheet. Adds the movement at once unless it pairs. */
async function playerDash(t, source, speed = "walk") {
  if (!isTurnOf(t) || dashRefused(t)) return;
  const base = Number(speeds(t.actor)[speed]) || 0;
  const charger = featureMovesOn() && itemNamed(t.actor, "Charger") ? 10 : 0;
  const l = ledger(t);
  const { add, dashes } = dashPair(l.dashes ?? [], source, base + charger);
  if (!add) {
    await updateLedger(t, { set: { dashes } });
    return record("dash.paired", { token: t.uuid, source });
  }
  await updateLedger(t, { bonus: base + charger, note: `Dash${charger ? " (Charger +10)" : ""}`, set: { dashes, dashed: true } });
  record("dash.player", { token: t.uuid, source, feet: base + charger });
  await markDashed(t);
}

/** GM side: Remove Dash takes back the last one added this turn. */
export async function onUndashMessage(msg) {
  const t = await fromUuid(msg.tokenUuid);
  if (!allowed(t, msg.from)) return;
  const l = ledger(t);
  const dashes = [...(l.dashes ?? [])];
  const last = dashes.pop();
  if (!last) return;
  await updateLedger(t, { bonus: -last.feet, note: "Dash removed", set: { dashes, dashed: dashes.length > 0 } });
  record("dash.removed", { token: t.uuid, feet: last.feet });
}

/** Player bar: Dash. Adds at once (17b.3). */
export async function playerDashButton(tokenDoc, actions) {
  const speed = await pickDashSpeed(tokenDoc, actions);
  if (speed && sendToGM({ type: "dash", tokenUuid: tokenDoc.uuid, speed, source: "button" }) !== "sent") ui.notifications.warn("Flight Plan: no GM is online.");
}

export async function onDashMessage(msg) {
  const t = await fromUuid(msg.tokenUuid);
  if (!allowed(t, msg.from)) return;
  if (msg.source === "button" || (msg.source === "sheet" && t.hasPlayerOwner)) return playerDash(t, msg.source, msg.speed);
  if (!featureMovesOn()) return;
  if (!msg.retreat) return markDashed(t);
  if (!isTurnOf(t) || !retreating(t.actor) || ledger(t).retreatDash) return;
  await updateLedger(t, { set: { retreatDash: true } });
  await dash(t, msg.speed, "Dash (Expeditious Retreat)");
}

/**
 * dnd5e.postUseActivity: something named Dash was used. For a player's creature this adds the movement (17b.3),
 * paired with a Dash button press so it is never added twice. For an NPC it only marks the Dash.
 */
export async function onDashActivity(activity) {
  if (!/\bdash\b|step of the wind/i.test(`${activity?.name ?? ""} | ${activity?.item?.name ?? ""}`)) return;
  const t = tokenOfActor(activity.actor);
  if (!t) return;
  if (!t.hasPlayerOwner) return featureMovesOn() ? sendToGM({ type: "dash", tokenUuid: t.uuid }) : undefined;
  const speed = await pickDashSpeed(t);
  if (speed) sendToGM({ type: "dash", tokenUuid: t.uuid, speed, source: "sheet" });
}

/* -------------------------------------------- */
/*  Charger: Charge Attack                      */
/* -------------------------------------------- */

/** Monster Manual attacks with a charge rider (Gore, Ram, Hooves, Tusk, Claws...). */
const chargesOn = actor => actor?.type === "npc" && Array.from(actor.items ?? []).some(i => chargeNeed(i.system?.description?.value));

/** GM side, after a planned move: remember the straight line it ended with. */
export async function noteStraight(tokenDoc, steps) {
  if (!featureMovesOn() || !(itemNamed(tokenDoc.actor, "Charger") || chargesOn(tokenDoc.actor))) return;
  await tokenDoc.unsetFlag(MODULE_ID, "straight");
  const line = straightEnd(steps);
  if (!line) return;
  const feet = canvas.grid.measurePath([line.from, line.to]).distance;
  if (feet >= 10) await tokenDoc.setFlag(MODULE_ID, "straight", { turn: turnKey(), from: { x: line.from.x, y: line.from.y, elevation: line.from.elevation }, feet });
}

export function onChargeAttack(rolls, data) {
  const actor = data?.subject?.actor;
  if (!featureMovesOn() || !actor || data.subject.attack?.type?.value !== "melee") return;
  // A monster's own charge rider (Monster Manual), or the Charger feat.
  const need = actor.type === "npc" ? chargeNeed(data.subject.item?.system?.description?.value) : null;
  if (!need && !itemNamed(actor, "Charger")) return;
  if (hitResult(rolls?.[0]) === false) return;
  const t = tokenOfActor(actor);
  const target = Array.from(game.user.targets ?? [], x => (x.document ?? x).uuid)[0];
  if (t && target) sendToGM({ type: "charge", tokenUuid: t.uuid, target, ...(need ? { need, item: data.subject.item.name } : {}) });
}

export async function onChargeMessage(msg) {
  const t = await fromUuid(msg.tokenUuid);
  const target = await fromUuid(msg.target);
  if (!target || !allowed(t, msg.from)) return;
  const line = t.getFlag(MODULE_ID, "straight");
  if (!line || line.turn !== turnKey() || ledger(t).charged) return;
  // Toward the target: the move ended closer to it than it started.
  if (!(tokenDistance(target, t, { posB: { ...origin(t), ...line.from } }) > tokenDistance(target, t))) return;
  if (msg.need && !(line.feet >= msg.need)) return;
  await updateLedger(t, { set: { charged: true } });
  if (msg.need) {
    return postCard({
      kind: "charge", whisper: gmIds(), title: `Charge: ${msg.item}`,
      lines: [`${label(t)} moved ${Math.round(line.feet)} ft straight toward ${label(target)} just before the hit.`,
        `${msg.item}: its charge rider applies (extra damage or Prone, as the stat block says).`],
      flags: { tokenUuid: t.uuid }
    });
  }
  await postCard({
    kind: "charge", whisper: gmIds(), title: "Charge Attack",
    lines: [`${label(t)} moved ${Math.round(line.feet)} ft straight toward ${label(target)}.`,
      "On a hit as part of the Attack action: +1d8 damage, or push up to 10 ft (no more than one size larger). Once per turn."],
    flags: { tokenUuid: t.uuid }
  });
}

/* -------------------------------------------- */
/*  Step of the Wind extras, Psi-Powered Leap   */
/* -------------------------------------------- */

export function onStepActivity(activity) {
  if (!featureMovesOn() || !activity?.actor) return;
  const name = `${activity.item?.name ?? ""} ${activity.name ?? ""}`;
  const leap = PSI_LEAP.names.some(n => norm(activity.name) === norm(n) || norm(activity.item?.name) === norm(n));
  const stride = DESTRUCTIVE_STRIDE.activity.test(name) && !!itemNamed(activity.actor, DESTRUCTIVE_STRIDE.needs);
  const carry = STEP_CARRY.activity.test(name);
  const t = leap || stride || carry ? tokenOfActor(activity.actor) : null;
  if (t) sendToGM({ type: "stepWind", tokenUuid: t.uuid, leap, stride, carry });
}

export async function onStepMessage(msg) {
  const t = await fromUuid(msg.tokenUuid);
  if (!allowed(t, msg.from) || !featureMovesOn()) return;
  if (msg.take) return takeAlong(t, await fromUuid(msg.take));
  const effect = (name, id, changes) => t.actor.createEmbeddedDocuments("ActiveEffect", [{
    name, img: "icons/svg/wingfoot.svg", system: { changes },
    flags: { [MODULE_ID]: { speed: { id, time: timing(t, "turnEnd") } } }
  }]);
  if (msg.leap) {
    await effect("Psi-Powered Leap: Fly Speed", "psi-leap", [{ key: "system.attributes.movement.fly", type: "upgrade", value: 2 * (Number(speeds(t.actor).walk) || 0) }]);
  }
  if (msg.stride) await effect(`Destructive Stride (+${DESTRUCTIVE_STRIDE.feet} ft)`, "stride", [{ key: "system.attributes.movement.bonus", type: "add", value: DESTRUCTIVE_STRIDE.feet }]);
  if (msg.carry) {
    await postCard({
      kind: "carrystep", whisper: [...new Set([...gmIds(), ...(game.users.filter?.(u => t.testUserPermission(u, "OWNER")).map(u => u.id) ?? [])])],
      title: "Step of the Wind", lines: [`${label(t)} may take a willing creature within 5 ft (Large or smaller) along until the turn ends. It provokes nothing.`],
      flags: { tokenUuid: t.uuid },
      buttons: [{ action: "fp-carry", label: "Choose a creature", icon: "fa-solid fa-people-arrows", owner: t.uuid }]
    });
  }
  record("stepWind", { token: t.uuid, leap: msg.leap, stride: msg.stride, carry: msg.carry });
}

const canCarry = (t, other) => other.id !== t.id && other.actor && !other.hidden && tokenDistance(t, other) <= 5
  && STEP_CARRY.sizes.includes(other.actor.system?.traits?.size ?? "med");

export async function carryButton(message) {
  const t = await fromUuid(message.getFlag(MODULE_ID, "tokenUuid"));
  if (!t) return;
  const near = Array.from(t.parent.tokens).filter(o => canCarry(t, o));
  if (!near.length) return ui.notifications.warn("Flight Plan: no Large or smaller creature within 5 ft.");
  const options = near.map(o => `<option value="${esc(o.uuid)}">${esc(label(o))}</option>`).join("");
  const uuid = await foundry.applications.api.DialogV2.prompt({
    window: { title: "Step of the Wind" }, content: `<div class="fp-form"><label>Creature <select name="who">${options}</select></label></div>`,
    ok: { label: "Take along", callback: (event, button) => button.form.elements.who.value }, rejectClose: false
  });
  if (uuid && sendToGM({ type: "stepWind", tokenUuid: t.uuid, take: uuid }) !== "sent") ui.notifications.warn("Flight Plan: no GM is online.");
}

/** GM side: carry a creature until the turn ends, with no extra movement cost. */
export async function takeAlong(tokenDoc, other) {
  if (!other || !canCarry(tokenDoc, other)) return false;
  const drag = { ids: [], carry: [], over: false, ...(tokenDoc.getFlag(MODULE_ID, "drag") ?? {}) };
  await tokenDoc.unsetFlag(MODULE_ID, "drag");
  await tokenDoc.setFlag(MODULE_ID, "drag", { ...drag, carry: [...new Set([...drag.carry, other.id])] });
  await tokenDoc.setFlag(MODULE_ID, "stepCarry", { turn: turnKey(), id: other.id });
  record("stepWind.carry", { token: tokenDoc.uuid, other: other.uuid });
  return true;
}

/** GM side, at a turn change. */
export async function clearCarries(combat) {
  for (const cb of combat.combatants) {
    const t = cb.token;
    const c = t?.getFlag?.(MODULE_ID, "stepCarry");
    if (!c || c.turn === turnKey()) continue;
    await t.unsetFlag(MODULE_ID, "stepCarry");
    const drag = t.getFlag(MODULE_ID, "drag");
    if (!drag) continue;
    const next = { ...drag, carry: (drag.carry ?? []).filter(id => id !== c.id) };
    await t.unsetFlag(MODULE_ID, "drag");
    if (next.ids?.length || next.carry.length) await t.setFlag(MODULE_ID, "drag", next);
  }
}
