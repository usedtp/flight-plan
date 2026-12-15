/**
 * B43 release 2 (05e 28.2): book features that teleport, swap, take a creature away and back, or give an extra move.
 * Triggers run in the browser that acts and are done by the GM. The rules are in book-moves-core.mjs.
 */
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { postCard, markAllowed, handlers } from "./cards.mjs";
import { activeCombat, label, origin, spaceCenters, speedFor, tokenDistance } from "./tokens.mjs";
import { blink, pickSpace, teleportProblem } from "./teleport.mjs";
import { baseName, rings } from "./teleport-core.mjs";
import { markReaction, reactionUsed } from "./reaction.mjs";
import { cantReact, hitResult, timing } from "./blocks.mjs";
import { isHostile } from "./geometry.mjs";
import { canSee } from "./sight.mjs";
import { occupantAt } from "./spaces.mjs";
import { activeEffects } from "./fear.mjs";
import { offerExtra } from "./extra.mjs";
import { mountOf } from "./mounts.mjs";
import { swapPlaces, displace, footprint } from "./forced.mjs";
import { returnForEffect, sendAway } from "./class-features.mjs";
import { postFallCard } from "./falls.mjs";
import { brightAt } from "./surface.mjs";
import { sourceItemName } from "./sources.mjs";
import { featureMovesOn, tokenOfActor } from "./spells.mjs";
import { blinkGoes, bloodthirstOffer, guardianFits, safeHavenFits, warCasterFits } from "./book-moves-core.mjs";

const gmIds = () => ChatMessage.getWhisperRecipients("GM").map(u => u.id);
const owners = t => [...new Set([...gmIds(), ...(game.users?.filter?.(u => t.testUserPermission?.(u, "OWNER")).map(u => u.id) ?? [])])];
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const itemNames = actor => Array.from(actor?.items ?? [], i => i.name);
const hasItem = (actor, name) => itemNames(actor).some(n => baseName(n) === baseName(name));
const itemNamed = (actor, name) => Array.from(actor?.items ?? []).find(i => baseName(i.name) === baseName(name)) ?? null;
const hasEffect = (actor, name) => activeEffects(actor).some(e => baseName(e.name) === baseName(name));
const noReaction = t => !!(reactionUsed(t) || cantReact(t));
const usesLeft = item => (item?.system?.uses?.max ? Number(item.system.uses.value ?? item.system.uses.max - (item.system.uses.spent ?? 0)) : 1);
const tokensOf = t => Array.from(t.parent?.tokens ?? []).filter(o => o.actor && !o.hidden && o.id !== t.id);
const button = (action, text, icon, owner, data = null) => ({ action, label: text, icon: `fa-solid ${icon}`, owner: owner.uuid, ...(data === null ? {} : { data }) });

function toGM(msg) {
  if (sendToGM(msg) !== "sent") ui.notifications.warn("Flight Plan: no GM is online.");
}

/* -------------------------------------------- */
/*  Cards                                        */
/* -------------------------------------------- */

/** "You may teleport": the mover's owner picks the space. beside: land within 5 ft of this creature. */
export function offerTeleport(mover, { title, text, range = 30, reaction = false, beside = null, uses = null } = {}) {
  return postCard({
    kind: "boonteleport", whisper: owners(mover), title,
    lines: [`${label(mover)}: ${text}`],
    flags: { tokenUuid: mover.uuid, tp: { title, range, reaction, beside: beside?.uuid ?? null, uses } },
    buttons: [button("fp-bm-tp", "Pick the space", "fa-location-crosshairs", mover), button("fp-bm-skip", "Skip", "fa-ban", mover)]
  });
}

const offerSwap = (holder, title, lines, pairs, { reaction = false } = {}) => postCard({
  kind: "bookswap", whisper: owners(holder), title, lines,
  flags: { tokenUuid: holder.uuid, swap: { title, reaction } },
  buttons: [...pairs.map(o => button("fp-bm-swap", `Swap places with ${label(o)}`, "fa-right-left", holder, o.uuid)),
    button("fp-bm-skip", "Skip", "fa-ban", holder)]
});

/** Choose who is teleported (or stands up); each pick gets its own card. */
const offerPick = (source, title, lines, list, what, max) => postCard({
  kind: "bookpick", whisper: owners(source), title, lines,
  flags: { tokenUuid: source.uuid, pick: { title, what, max, done: [] } },
  buttons: [...list.map(o => button("fp-bm-pick", label(o), "fa-user", source, o.uuid)), button("fp-bm-skip", "Done", "fa-check", source)]
});

/* -------------------------------------------- */
/*  Using a feature                              */
/* -------------------------------------------- */

/** dnd5e.postUseActivity, in the user's browser. */
export function onBookUse(activity) {
  if (!featureMovesOn() || !activity?.actor) return;
  const t = tokenOfActor(activity.actor);
  if (!t) return;
  toGM({
    type: "bookMove", what: "use", tokenUuid: t.uuid, names: [activity.name, activity.item?.name].filter(Boolean),
    activation: activity.activation?.type ?? null, targets: Array.from(game.user.targets ?? [], x => (x.document ?? x).uuid)
  });
}

async function onUse(t, msg) {
  const names = msg.names.map(baseName);
  const used = n => names.includes(baseName(n));
  const has = n => hasItem(t.actor, n);
  const inRange = feet => tokensOf(t).filter(o => tokenDistance(t, o) <= feet);
  const allies = feet => inRange(feet).filter(o => !isHostile(t.disposition, o.disposition));

  // Merge with Shadows ends at the next Action, Bonus Action or Reaction.
  if (!used("Merge with the Shadows") && ["action", "bonus", "reaction"].includes(msg.activation)) await endMerge(t);
  if (used("Merge with the Shadows") && brightAt(spaceCenters(t, origin(t))[0])) {
    await postCard({ kind: "merge", whisper: owners(t), title: "Merge with Shadows", lines: [`${label(t)}: Merge with Shadows needs Dim Light or Darkness.`], flags: { tokenUuid: t.uuid } });
  }
  if (used("Flash of Genius") && has("Ingenious Movement")) {
    await offerPick(t, "Ingenious Movement", ["Pick who teleports up to 30 ft: you or a willing creature within 30 ft."], [t, ...inRange(30)], "ingenious", 1);
  }
  if (used("Misty Step") && has("Greater Mark of Passage")) {
    await offerPick(t, "Greater Mark of Passage", ["Up to two willing creatures within 30 ft may teleport 30 ft (their Reaction)."], allies(30).filter(o => !noReaction(o)), "passage", 2);
  }
  if (used("Shadow of the New Moon")) {
    for (const uuid of msg.targets ?? []) {
      const o = await fromUuid(uuid);
      if (o && !noReaction(o)) await offerTeleport(o, { title: "Shadow of the New Moon", text: "teleport up to 30 ft (Reaction).", reaction: true });
    }
  }
  if (used("Benign Transposition")) {
    const feet = (Number(t.actor.classes?.wizard?.system?.levels) || 0) >= 6 ? 60 : 30;
    const small = allies(feet).filter(o => ["tiny", "sm", "med"].includes(o.actor.system?.traits?.size ?? "med"));
    if (small.length) await offerSwap(t, "Benign Transposition", [`${label(t)}: swap places with a willing creature instead?`], small);
  }
  if (used("Fiendish Swap")) {
    const vestige = o => /vestige/i.test(o.actor.name ?? o.name ?? "");
    const near = inRange(60).filter(o => !isHostile(t.disposition, o.disposition) && (vestige(t) || vestige(o)));
    if (near.length) await offerSwap(t, "Fiendish Swap", [`${label(t)}: swap places within 60 ft.`], near);
  }
  if (used("Standard Bearer") || used("Lordly Resolve")) {
    const prone = [t, ...allies(60)].filter(o => o.actor.statuses?.has("prone") && speedFor(o.actor, ["walk"]) > 0 && !noReaction(o));
    for (const o of prone.slice(0, 3)) {
      await postCard({ kind: "bookstand", whisper: owners(o), title: "Lordly Resolve", lines: [`${label(o)}: stand up now with your Reaction?`],
        flags: { tokenUuid: o.uuid }, buttons: [button("fp-bm-stand", "Stand up now (Reaction)", "fa-person", o), button("fp-bm-skip", "Skip", "fa-ban", o)] });
    }
  }
  if (used("Perfected Armor: Infiltrator") || used("Infiltrator: Fly")) await flyEffect(t, 2 * speedFor(t.actor, ["walk"]), "Infiltrator (Fly)", "infiltrator", "turnEnd");
  if (names.includes("gust of wind") && has("Greater Mark of Storm") && !(Number(t.actor.system?.attributes?.movement?.speeds?.fly) >= 60)) {
    await flyEffect(t, 60, "Greater Mark of Storm (Fly)", "storm", "removed");
  }
}

/** A Fly Speed of `feet` until the given time. */
async function flyEffect(t, feet, name, id, until) {
  const old = Array.from(t.actor.effects).filter(e => e.getFlag?.(MODULE_ID, "speed")?.id === id).map(e => e.id);
  if (old.length) await t.actor.deleteEmbeddedDocuments("ActiveEffect", old);
  await t.actor.createEmbeddedDocuments("ActiveEffect", [{
    name, img: "icons/svg/wing.svg",
    system: { changes: [{ key: "system.attributes.movement.fly", type: "upgrade", value: feet }] },
    flags: { [MODULE_ID]: { speed: { id, time: timing(t, until) } } }
  }]);
  record("bookMove.fly", { token: t.uuid, feet, id });
}

async function endMerge(t) {
  const ids = Array.from(t.actor.effects ?? []).filter(e => baseName(e.name) === "merged with shadows").map(e => e.id);
  if (ids.length) await t.actor.deleteEmbeddedDocuments("ActiveEffect", ids);
}

/* -------------------------------------------- */
/*  Attacks                                      */
/* -------------------------------------------- */

/** dnd5e.rollAttackV2, in the roller's browser: only with one target. */
export function onBookAttack(rolls, data) {
  const actor = data?.subject?.actor;
  const targets = Array.from(game.user.targets ?? [], x => (x.document ?? x).uuid);
  if (!featureMovesOn() || !actor || targets.length !== 1) return;
  const t = tokenOfActor(actor);
  if (t) toGM({ type: "bookMove", what: "attack", tokenUuid: t.uuid, targets, hit: hitResult(rolls?.[0]) });
}

async function onAttack(attacker, msg) {
  const target = await fromUuid(msg.targets?.[0]);
  if (!target?.actor || !activeCombat(target.parent)) return;
  if (msg.hit === false) {
    if (hasItem(target.actor, "Masterful Shots") && !noReaction(target)) await offerExtra(target, "masterful-shots", { from: attacker.uuid });
    return;
  }
  const mount = mountOf(attacker);
  if (mount && hasItem(attacker.actor, "Greater Mark of Handling") && tokenDistance(mount, target) <= 5 && !noReaction(mount)) {
    await offerExtra(mount, "improved-handling");
  }
  for (const g of tokensOf(target)) {
    const fits = guardianFits({
      items: itemNames(g.actor), reactionUsed: noReaction(g), feet: tokenDistance(g, target),
      friendly: !isHostile(g.disposition, target.disposition), self: false, attacker: g.id === attacker.id
    });
    if (!fits || canSee(g, target) === false) continue;
    await offerSwap(g, "Vigilant Guardian", [
      `${label(target)} is ${msg.hit ? "hit" : "attacked (did it hit?)"}. ${label(g)}: swap and take the hit?`,
      `The GM applies the damage to ${label(g)}.`
    ], [target], { reaction: true });
  }
}

/* -------------------------------------------- */
/*  Hit Points                                   */
/* -------------------------------------------- */

/** preUpdateActor (the updating browser): keep the old Hit Points for the update hook. */
export function onBookPreHp(actor, change, options) {
  if (change?.system?.attributes?.hp?.value !== undefined) options.fpHpBefore = actor.system?.attributes?.hp?.value;
}

/** updateActor, on the active GM. */
export async function onBookHp(actor, change, options) {
  const after = change?.system?.attributes?.hp?.value;
  if (!game.user.isActiveGM || !featureMovesOn() || after === undefined || options?.fpHpBefore === undefined) return;
  const combat = activeCombat();
  const t = Array.from(combat?.combatants ?? []).find(c => c.token?.actor?.uuid === actor.uuid)?.token;
  if (!t) return;
  const before = options.fpHpBefore;
  const max = actor.system?.attributes?.hp?.effectiveMax ?? actor.system?.attributes?.hp?.max ?? 0;
  if (after <= 0 && before > 0) return zeroHp(t, after);
  for (const c of combat.combatants) {
    const b = c.token;
    if (!b?.actor || b.id === t.id || b.parent?.id !== t.parent?.id) continue;
    const item = itemNamed(b.actor, "Bloodthirst");
    if (!item || !bloodthirstOffer({
      before, after, max, feet: tokenDistance(b, t), sees: !t.hidden && canSee(b, t) !== false,
      hostile: isHostile(b.disposition, t.disposition), reactionUsed: noReaction(b), uses: usesLeft(item)
    })) continue;
    await offerTeleport(b, { title: "Bloodthirst", text: `teleport next to ${label(t)}? Then make one melee attack.`, reaction: true, beside: t, uses: item.uuid });
  }
}

const regionsAround = (t, pos) => Array.from(t.parent?.regions ?? []).filter(r => r.polygonTree?.testPoint(spaceCenters(t, pos)[0]));

async function zeroHp(t, hp) {
  const ground = regionsAround(t, origin(t)).find(r => baseName(r.name).includes("dueling ground"));
  if (ground) {
    const size = canvas.grid.size;
    for (const { dx, dy } of rings(20)) {
      const spot = { x: t._source.x + dx * size, y: t._source.y + dy * size, elevation: t._source.elevation ?? 0 };
      if (ground.polygonTree.testPoint(spaceCenters(t, { ...origin(t), ...spot })[0]) || occupantAt(t, { ...origin(t), ...spot })) continue;
      await blink(t, spot);
      record("bookMove.dueling", { token: t.uuid });
      break;
    }
  }
  const holds = hasEffect(t.actor, "Carrying Magical Map") || hasEffect(t.actor, "Carrying Superior Map") || hasItem(t.actor, "Adventurer's Atlas");
  const maker = tokensOf(t).find(o => hasItem(o.actor, "Superior Atlas") || hasItem(o.actor, "Safe Haven"));
  if (safeHavenFits({ hp, holds, cartographer: !!maker })) {
    await postCard({
      kind: "safehaven", whisper: owners(maker), title: "Safe Haven",
      lines: [`Safe Haven: bring ${label(t)} to you? Its Hit Points become twice your Artificer level (set them on the sheet).`],
      flags: { tokenUuid: t.uuid, toUuid: maker.uuid },
      buttons: [button("fp-bm-haven", "Use", "fa-house-medical", maker), button("fp-bm-skip", "Skip", "fa-ban", maker)]
    });
  }
}

/* -------------------------------------------- */
/*  Effects                                      */
/* -------------------------------------------- */

/** createActiveEffect on the active GM: Banishment, Banishing Shot and Blast, Mage's Manacle. */
export async function onBookEffect(effect) {
  if (!game.user.isActiveGM || !featureMovesOn()) return;
  const actor = effect.parent?.documentName === "Actor" ? effect.parent : null;
  const t = actor ? Array.from(activeCombat()?.combatants ?? []).find(c => c.token?.actor?.uuid === actor.uuid)?.token : null;
  if (!t) return;
  const name = baseName(effect.name);
  const source = baseName(sourceItemName(effect));
  const caster = effect.origin ? await fromUuid(String(effect.origin).split(".Item.")[0]) : null;
  const casterToken = caster ? tokensOf(t).find(o => o.actor?.uuid === caster.uuid) ?? null : null;
  if (name === "banishing shot") return sendAway(t, t, "Banishing Shot");
  if (name === "banished") {
    if (source === "banishing blast" && casterToken) return sendAway(t, casterToken, "Banishing Blast", { at: "turnStart" });
    await sendAway(t, t, "Banishment", { at: "effectEnds", effect: effect.uuid });
    return void await postCard({ kind: "banished", whisper: gmIds(), title: "Banishment",
      lines: [`${label(t)} is gone while the effect lasts. A creature from another plane stays gone if the spell lasts its full time: delete it then.`], flags: { tokenUuid: t.uuid } });
  }
  if (source === "mage's manacle" && casterToken) await t.setFlag(MODULE_ID, "manacledTo", casterToken.id);
}

export async function onBookEffectGone(effect) {
  if (!game.user.isActiveGM) return;
  await returnForEffect(effect.uuid);
  const actor = effect.parent?.documentName === "Actor" ? effect.parent : null;
  if (!actor) return;
  const t = Array.from(activeCombat()?.combatants ?? []).find(c => c.token?.actor?.uuid === actor.uuid)?.token;
  if (!t) return;
  if (baseName(sourceItemName(effect)) === "mage's manacle") await t.unsetFlag(MODULE_ID, "manacledTo");
  // Greater Mark of Storm ends with Gust of Wind's Concentration.
  if (effect.statuses?.has?.("concentrating")) {
    const ids = Array.from(actor.effects ?? []).filter(e => e.getFlag?.(MODULE_ID, "speed")?.id === "storm").map(e => e.id);
    if (ids.length) await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
  }
  // Wind Walk ending aloft: descend 60 ft a round, no damage.
  if (baseName(effect.name) === "cloud form" && (t._source.elevation ?? 0) > 0) {
    await t.setFlag(MODULE_ID, "slowFall", 60);
    await postCard({ kind: "windwalk", whisper: owners(t), title: "Wind Walk ends", lines: [`${label(t)} descends 60 ft at the start of each of its turns, no damage.`], flags: { tokenUuid: t.uuid } });
  }
}

/** Mage's Manacle: the bound creature moves with the wearer, at no cost and without Opportunity Attacks. */
export async function onBookMove(tokenDoc, movement) {
  if (!game.user.isActiveGM) return;
  const bound = tokensOf(tokenDoc).filter(o => o.getFlag(MODULE_ID, "manacledTo") === tokenDoc.id);
  if (!bound.length) return;
  const from = movement?.origin, to = movement?.destination;
  if (!from || !to) return;
  const size = canvas.grid.size;
  for (const o of bound) {
    const f = footprint(o);
    await displace(o, [{ ...f, x: f.x + (to.x - from.x) / size, y: f.y + (to.y - from.y) / size }]);
  }
}

/* -------------------------------------------- */
/*  Turn end                                     */
/* -------------------------------------------- */

/** GM side, as creature `t` ends its turn: Blink and Swiftstride. */
export async function onBookTurnEnd(t) {
  if (!featureMovesOn() || !t?.actor) return;
  const blinking = activeEffects(t.actor).some(e => baseName(e.name) === "blink"
    || (baseName(e.name) === "ethereal" && baseName(sourceItemName(e)) === "blink"));
  if (blinking) {
    const roll = await new Roll("1d6").evaluate();
    const goes = blinkGoes(roll.total);
    await postCard({ kind: "blink", whisper: owners(t), title: "Blink",
      lines: [`${label(t)} rolls ${roll.total}: ${goes ? "gone until the start of its next turn." : "stays."}`], flags: { tokenUuid: t.uuid } });
    if (goes) await sendAway(t, t, "Blink", { at: "turnStart", land: 10 });
  }
  for (const o of tokensOf(t)) {
    if (!hasItem(o.actor, "Swiftstride") || !hasEffect(o.actor, "Shifted: Swiftstride") || noReaction(o) || tokenDistance(o, t) > 5) continue;
    await offerExtra(o, "swiftstride");
  }
}

/* -------------------------------------------- */
/*  Reverse Gravity (GM Override menu)           */
/* -------------------------------------------- */

export async function openReverseGravity(t) {
  const list = Array.from(t.parent.tokens).filter(o => o.actor && !o.hidden);
  const boxes = list.map(o => `<label class="fp-report-row"><input type="checkbox" name="${o.id}"${o.id === t.id ? " checked" : ""}> ${esc(o.name)}</label>`).join("");
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: "Reverse Gravity" },
    content: `<div class="fp-form"><p>Tick the creatures in the area.</p>${boxes}<label>Up (ft) <input type="number" name="up" value="100" min="5" step="5"></label></div>`,
    ok: { label: "Apply", callback: (event, b) => ({ up: Number(b.form.elements.up.value) || 100, ids: list.filter(o => b.form.elements[o.id]?.checked).map(o => o.id) }) },
    rejectClose: false
  });
  if (!picked?.ids.length) return;
  for (const o of list.filter(x => picked.ids.includes(x.id))) {
    await postCard({
      kind: "gravity", whisper: owners(o), title: "Reverse Gravity", lines: [`${label(o)}: Dexterity save to grab hold?`],
      flags: { tokenUuid: o.uuid, up: picked.up },
      buttons: [button("fp-bm-grav", "Failed: falls up", "fa-arrow-up", o, "fail"), button("fp-bm-grav", "Saved", "fa-shield", o, "saved")]
    });
  }
  await postCard({
    kind: "gravityend", whisper: gmIds(), title: "Reverse Gravity", lines: ["When the spell ends, the raised creatures fall."],
    flags: { tokens: picked.ids, scene: t.parent.id },
    buttons: [{ action: "fp-bm-grav-end", label: "End Reverse Gravity: they fall", icon: "fa-solid fa-arrow-down" }]
  });
}

/* -------------------------------------------- */
/*  War Caster                                   */
/* -------------------------------------------- */

export const warCasters = list => list.filter(t => warCasterFits(itemNames(t.actor)));

async function warCast(message, pcUuid) {
  const pc = await fromUuid(pcUuid);
  const npc = await fromUuid(message.getFlag(MODULE_ID, "npc"));
  if (!pc) return;
  if (noReaction(pc)) return ui.notifications.warn(`Flight Plan: ${label(pc)} has no Reaction.`);
  await markReaction(pc, "War Caster");
  await postCard({ kind: "warcast", whisper: owners(pc), title: "War Caster",
    lines: [`${label(pc)} casts a spell at ${label(npc)} instead. Cast it from the sheet.`], flags: { tokenUuid: pc.uuid } });
}

/* -------------------------------------------- */
/*  Buttons and messages                         */
/* -------------------------------------------- */

const doneButtons = ["fp-bm-tp", "fp-bm-swap", "fp-bm-pick", "fp-bm-stand", "fp-bm-haven", "fp-bm-grav", "fp-bm-skip"];
const flagOf = (m, k) => m.getFlag(MODULE_ID, k);
const send = (message, what, extra = {}) => toGM({ type: "bookMove", what, tokenUuid: flagOf(message, "tokenUuid"), messageId: message.id, ...extra });

export function registerBookButtons() {
  handlers["fp-bm-skip"] = m => send(m, "skip");
  handlers["fp-bm-tp"] = async m => {
    const t = await fromUuid(flagOf(m, "tokenUuid"));
    const spot = t ? await pickSpace(t, `click where ${label(t)} lands.`) : null;
    if (spot) send(m, "tp", { spot });
  };
  handlers["fp-bm-swap"] = (m, b) => send(m, "swap", { other: b.dataset.value });
  handlers["fp-bm-pick"] = (m, b) => send(m, "pick", { other: b.dataset.value });
  handlers["fp-bm-stand"] = m => send(m, "stand");
  handlers["fp-bm-haven"] = m => send(m, "haven");
  handlers["fp-bm-grav"] = (m, b) => send(m, "grav", { answer: b.dataset.value });
  handlers["fp-bm-grav-end"] = async m => {
    if (!game.user.isGM) return;
    const scene = game.scenes.get(flagOf(m, "scene"));
    for (const id of flagOf(m, "tokens") ?? []) {
      const t = scene?.tokens.get(id);
      if (t && (t._source.elevation ?? 0) > 0) await postFallCard(t);
    }
    await markAllowed(m, ["fp-bm-grav-end"], "Ended.");
  };
  handlers["fp-bm-warcast"] = async (m, b) => { if (game.user.isGM) await warCast(m, b.dataset.value); };
  handlers["fp-bm-land"] = async m => {
    const t = await fromUuid(flagOf(m, "tokenUuid"));
    const spot = t ? await pickSpace(t, `click where ${label(t)} returns, within ${flagOf(m, "within")} ft.`) : null;
    if (spot) send(m, "land", { spot });
  };
}

/** GM side: a player or GM answered or used something. The sender owns msg.tokenUuid (gm-messages.mjs). */
export async function onBookMessage(msg) {
  const t = await fromUuid(msg.tokenUuid);
  if (!t?.actor) return;
  if (msg.what === "use") return onUse(t, msg);
  if (msg.what === "attack") return onAttack(t, msg);
  if (msg.what === "tagteam") {
    const other = t.parent.tokens.get(msg.other);
    return other && await swapPlaces(t, other, { cost: false });
  }
  const message = game.messages.get(msg.messageId);
  if (!message) return;
  const close = text => markAllowed(message, [...doneButtons, "fp-bm-land"], text);
  switch (msg.what) {
    case "skip": return close("Skipped.");
    case "tp": return teleportCard(t, message, msg.spot, close);
    case "swap": {
      const other = await fromUuid(msg.other);
      const info = flagOf(message, "swap");
      if (!other || (info.reaction && noReaction(t))) return ui.notifications.warn("Flight Plan: that swap is not possible now.");
      await swapPlaces(t, other, { cost: false, teleport: true });
      if (info.reaction) await markReaction(t, info.title);
      return close(`Swapped with ${label(other)}.`);
    }
    case "pick": {
      const other = await fromUuid(msg.other);
      const info = flagOf(message, "pick");
      if (!other || info.done.includes(other.id) || info.done.length >= info.max) return;
      await offerTeleport(other, info.what === "passage"
        ? { title: info.title, text: "teleport up to 30 ft (your Reaction).", reaction: true }
        : { title: info.title, text: "teleport up to 30 ft." });
      const done = [...info.done, other.id];
      await message.setFlag(MODULE_ID, "pick", { ...info, done });
      return done.length >= info.max ? close(`Picked ${done.length}.`) : null;
    }
    case "stand": {
      if (noReaction(t)) return ui.notifications.warn(`Flight Plan: ${label(t)} has no Reaction.`);
      await markReaction(t, "Lordly Resolve");
      await t.actor.toggleStatusEffect("prone", { active: false });
      return close("Stood up.");
    }
    case "haven": {
      const to = await fromUuid(flagOf(message, "toUuid"));
      const spot = to ? nearest(t, to) : null;
      if (!spot) return ui.notifications.warn("Flight Plan: no free space within 5 ft.");
      await blink(t, spot);
      return close("Brought.");
    }
    case "grav": {
      if (msg.answer === "fail") await t.update({ elevation: (t._source.elevation ?? 0) + (flagOf(message, "up") ?? 100) });
      return close(msg.answer === "fail" ? "Falls up." : "Holds on.");
    }
    case "land": {
      const from = flagOf(message, "from");
      const to = { ...origin(t), x: msg.spot.x, y: msg.spot.y };
      if (tokenDistance(t, t, { posA: { ...origin(t), ...from }, posB: to }) > flagOf(message, "within") || occupantAt(t, to)) {
        return ui.notifications.warn("Flight Plan: that space is taken or too far.");
      }
      await blink(t, to);
      return close("Moved.");
    }
  }
}

async function teleportCard(t, message, spot, close) {
  const info = flagOf(message, "tp");
  const from = origin(t);
  const to = { ...from, x: spot.x, y: spot.y };
  if (info.reaction && noReaction(t)) return ui.notifications.warn(`Flight Plan: ${label(t)} has no Reaction.`);
  const problem = teleportProblem(t, from, to, { name: info.title, sight: true, range: info.range });
  if (problem) return ui.notifications.warn(`Flight Plan: ${problem.why}.`);
  const beside = info.beside ? await fromUuid(info.beside) : null;
  if (beside && tokenDistance(beside, t, { posB: to }) > 5) return ui.notifications.warn(`Flight Plan: land within 5 ft of ${label(beside)}.`);
  await blink(t, to);
  if (info.reaction) await markReaction(t, info.title);
  const item = info.uses ? await fromUuid(info.uses) : null;
  if (item?.system?.uses?.max) await item.update({ "system.uses.spent": (item.system.uses.spent ?? 0) + 1 });
  return close("Teleported.");
}

/** The nearest free space within 5 ft of `to`. */
function nearest(t, to) {
  const size = canvas.grid.size;
  for (const { dx, dy } of rings(2)) {
    const spot = { x: to._source.x + dx * size, y: to._source.y + dy * size, elevation: to._source.elevation ?? 0 };
    const pos = { ...origin(t), ...spot };
    if (!occupantAt(t, pos) && tokenDistance(to, t, { posB: pos }) <= 5) return spot;
  }
  return null;
}
