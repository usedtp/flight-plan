/**
 * Grappled and Restrained (2024 PHB): who holds whom and at what DC, Escape, Let go, automatic end,
 * and dragging or carrying. The condition itself and Speed 0 are dnd5e's.
 * Effect flag hold = {source: tokenId|null, dc, skills: [], range, helper, kind: "grappled"|"restrained"}
 * Token flag drag = {ids: [grappled tokens dragged], carry: [tokens carried], over: boolean}
 */
import { activeEffects } from "./fear.mjs";
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { postCard, markAllowed, notifyOwners } from "./cards.mjs";
import { setDisengaged } from "./disengage.mjs";
import { adjacent, dragExtra, followPath, GRAB_LIMITS, grabSizeOk, parseEscapeDC, restraintFor, unarmedDC } from "./hold-core.mjs";
import { creatureAt, displace, footprint, wallBetween } from "./forced.mjs";
import { activeCombat, label, ledger, speedAdjusters, speedFor, tokenDistance, updateLedger, usedThisTurn } from "./tokens.mjs";
import { checkHandlers, postCheckCard } from "./checks.mjs";
import { NO_REACTION_STATUSES } from "./geometry.mjs";
import { sourceActor, sourceItem } from "./sources.mjs";
import { hasFreedom } from "./blocks.mjs";
import { wearsStriding } from "./jump.mjs";
import { grappleOn } from "./hold-core.mjs";

export { grappleOn };

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const norm = s => String(s ?? "").trim().toLowerCase();
const gmIds = () => ChatMessage.getWhisperRecipients("GM").map(u => u.id);
const KINDS = ["grappled", "restrained"];
const SKILLS = { ath: "Athletics", acr: "Acrobatics", slt: "Sleight of Hand" };


const effectsOf = actor => Array.from(actor?.effects ?? []).concat(
  Array.from(actor?.appliedEffects ?? []).filter(e => e.parent?.documentName !== "Actor"));
const hasItem = (actor, name) => Array.from(actor?.items ?? []).some(i => norm(i.name) === norm(name));
const kindOf = effect => KINDS.find(k => Array.from(effect.statuses ?? []).includes(k)) ?? null;
const tokenById = (scene, id) => Array.from(scene?.tokens ?? []).find(t => t.id === id) ?? null;

/** The scene token of a source actor, preferring the closest. */
function tokenOfActor(tokenDoc, actor) {
  if (!actor) return null;
  return Array.from(tokenDoc.parent?.tokens ?? [])
    .filter(t => t.id !== tokenDoc.id && t.actor?.uuid === actor.uuid)
    .sort((a, b) => tokenDistance(a, tokenDoc) - tokenDistance(b, tokenDoc))[0] ?? null;
}

const activityOf = effect => {
  const uuid = effect.system?.origin?.activity;
  if (!uuid) return null;
  try { return fromUuidSync(uuid, { strict: false }) ?? null; } catch { return null; }
};

/**
 * What Flight Plan can tell about a grapple or restraint without asking.
 * dnd5e 6 stores no escape DC: it comes from the Unarmed Strike rule, a restraint list,
 * "escape DC N" in the text, or the source activity's save DC.
 */
export function readHold(tokenDoc, effect, { measure = false } = {}) {
  const kind = kindOf(effect);
  const item = sourceItem(effect);
  const activity = activityOf(effect);
  const actor = sourceActor(effect);
  const source = actor && actor.uuid !== tokenDoc.actor?.uuid ? tokenOfActor(tokenDoc, actor) : null;
  const listed = kind === "restrained" || item ? restraintFor([effect.name, item?.name]) : null;
  const text = [effect.description, item?.system?.description?.value].join(" ");
  let dc = null;
  if (item && norm(item.name) === "unarmed strike" && source) {
    const a = source.actor;
    dc = unarmedDC({
      str: a.system?.abilities?.str?.mod, dex: a.system?.abilities?.dex?.mod, prof: a.system?.attributes?.prof,
      monk: !!a.classes?.monk || hasItem(a, "Martial Arts")
    });
  } else if (listed) {
    dc = listed.dc === "spell" ? Number(actor?.system?.attributes?.spell?.dc ?? actor?.system?.attributes?.spelldc) || null : listed.dc;
  }
  // Many monsters write the DC as their passive Athletics, a few as their passive Acrobatics.
  const skill = text.match(/escape\s+DC\s*\[\[lookup @skills\.(ath|acr)\.passive/i)?.[1];
  if (!dc && skill) dc = Number(actor?.system?.skills?.[skill.toLowerCase()]?.passive) || null;
  dc ??= parseEscapeDC(text) ?? (activity?.save?.dc?.value || null);
  const reach = Number(item?.system?.range?.reach) || 5;
  // A grapple made from farther off (a vine, a tongue) holds to that distance.
  const range = kind === "grappled" && source ? Math.max(reach, measure ? tokenDistance(source, tokenDoc) : 0) : listed?.range ?? null;
  return {
    kind, source: source?.id ?? null, dc, range, helper: !!listed?.helper,
    skills: listed?.skills ?? (kind === "grappled" ? ["ath", "acr"] : null)
  };
}

/** Every grapple and restraint on a token. */
export function holdsOn(tokenDoc) {
  if (!grappleOn()) return [];
  return effectsOf(tokenDoc?.actor).filter(e => !e.disabled && kindOf(e)).map(effect => {
    const stored = effect.getFlag?.(MODULE_ID, "hold") ?? null;
    return { effect, ...(stored ?? readHold(tokenDoc, effect)), kind: kindOf(effect) };
  });
}

/** The creatures this token is grappling: [{token, hold}]. */
export function heldBy(tokenDoc) {
  return Array.from(tokenDoc?.parent?.tokens ?? []).filter(t => t.id !== tokenDoc.id && t.actor)
    .flatMap(token => holdsOn(token).filter(h => h.source === tokenDoc.id).map(hold => ({ token, hold })));
}

/** "Grappled by Goblin (escape DC 12)" */
export function holdText(tokenDoc) {
  return holdsOn(tokenDoc).map(h => {
    const by = tokenById(tokenDoc.parent, h.source);
    const name = h.kind === "grappled" ? "Grappled" : "Restrained";
    return `${name}${by ? ` by ${by.name}` : ""} (${h.effect.name !== name ? `${h.effect.name}, ` : ""}escape DC ${h.dc ?? "not set"})`;
  }).join(". ");
}

/* -------------------------------------------- */
/*  Setting up a hold                            */
/* -------------------------------------------- */

/** GM side: a Grappled or Restrained effect appeared. Store what is known; ask for the rest of a grapple. */
export async function onHoldEffect(effect) {
  if (!grappleOn()) return;
  const actor = effect.parent?.documentName === "Actor" ? effect.parent : null;
  if (!actor || !kindOf(effect) || effect.getFlag?.(MODULE_ID, "hold")) return;
  const tokenDoc = Array.from(canvas?.scene?.tokens ?? []).find(t => t.actor?.uuid === actor.uuid);
  if (!tokenDoc) return;
  // Some grabs can't hold a big creature (the Claw of a Groundling: Medium or smaller).
  const limit = GRAB_LIMITS.find(g => norm(g.item) === norm(sourceItem(effect)?.name) && norm(sourceActor(effect)?.name).startsWith(norm(g.from)));
  if (limit && !grabSizeOk(limit, actor.system?.traits?.size)) {
    ui.notifications.warn(`Flight Plan: ${label(tokenDoc)} is too big for the ${sourceActor(effect)?.name} ${limit.item}.`);
    return void await effect.delete();
  }
  const hold = readHold(tokenDoc, effect, { measure: true });
  await effect.setFlag(MODULE_ID, "hold", hold);
  record("hold", { token: tokenDoc.uuid, ...hold });
  // Restraints are asked about only when someone tries to escape.
  if (hold.kind === "grappled" && (!hold.source || !hold.dc)) await askHold(tokenDoc, effect);
}

async function askHold(tokenDoc, effect) {
  return postCard({
    kind: "hold", whisper: gmIds(), title: "Set the grapple or restraint",
    lines: [`${label(tokenDoc)}: ${effect.name}. Choose who holds it and the escape DC.`],
    flags: { tokenUuid: tokenDoc.uuid, effect: effect.uuid },
    buttons: [{ action: "fp-hold", label: "Set", icon: "fa-solid fa-hand", gm: true }]
  });
}

/** GM side: store the holder, DC and check on an effect. */
export async function setHold(effect, change) {
  const tokenDoc = Array.from(canvas.scene.tokens).find(t => t.actor?.uuid === effect.parent?.uuid);
  if (!tokenDoc) return;
  const hold = { ...(effect.getFlag(MODULE_ID, "hold") ?? readHold(tokenDoc, effect)), ...change };
  const source = tokenById(tokenDoc.parent, hold.source);
  if (hold.kind === "grappled" && source && !change.range) hold.range = Math.max(hold.range ?? 5, tokenDistance(source, tokenDoc));
  await effect.unsetFlag(MODULE_ID, "hold");
  await effect.setFlag(MODULE_ID, "hold", hold);
  record("hold", { token: tokenDoc.uuid, ...hold });
}

export async function openHoldMenu(effectUuid) {
  const effect = await fromUuid(effectUuid);
  if (!effect) return ui.notifications.warn("Flight Plan: that effect is gone.");
  const tokenDoc = Array.from(canvas.scene.tokens).find(t => t.actor?.uuid === effect.parent?.uuid);
  if (!tokenDoc) return;
  const now = effect.getFlag(MODULE_ID, "hold") ?? readHold(tokenDoc, effect);
  const holders = Array.from(tokenDoc.parent.tokens).filter(t => t.id !== tokenDoc.id && t.actor)
    .map(t => `<option value="${t.id}"${t.id === now.source ? " selected" : ""}>${esc(t.name)}</option>`).join("");
  const boxes = Object.entries(SKILLS).map(([k, v]) =>
    `<label class="fp-report-row"><input type="checkbox" name="${k}"${(now.skills ?? ["ath"]).includes(k) ? " checked" : ""}> ${v}</label>`).join("");
  const content = `<div class="fp-form">
    <label>Held by <select name="source"><option value="">No creature</option>${holders}</select></label>
    <label>Escape DC <input type="number" name="dc" value="${now.dc ?? ""}" min="1" max="40"></label>
    ${boxes}
    <label>Ends farther than this (ft, blank for none) <input type="number" name="range" value="${now.range ?? ""}" min="0" step="5"></label></div>`;
  const r = await foundry.applications.api.DialogV2.prompt({
    window: { title: `${effect.name}: ${label(tokenDoc)}` }, content,
    ok: {
      label: "Save",
      callback: (event, button) => {
        const f = button.form.elements;
        return {
          source: f.source.value || null, dc: Number(f.dc.value) || null, range: Number(f.range.value) || null,
          skills: Object.keys(SKILLS).filter(k => f[k].checked)
        };
      }
    },
    rejectClose: false
  });
  if (r) await setHold(effect, r);
}

/* -------------------------------------------- */
/*  Escape, Let go, Slip free                    */
/* -------------------------------------------- */

const find = (tokenDoc, effectId) => holdsOn(tokenDoc).find(h => h.effect.id === effectId) ?? null;

async function removeHold(tokenDoc, hold, why) {
  await hold.effect.delete();
  record("hold.end", { token: tokenDoc.uuid, why, source: hold.source });
}

/**
 * GM side: an Escape check. roller is the held creature, or one helping it.
 * msg = {tokenUuid, effectId, skill, helper?: uuid}
 */
export async function onEscapeMessage(msg) {
  const tokenDoc = await fromUuid(msg.tokenUuid);
  const roller = msg.helper ? await fromUuid(msg.helper) : tokenDoc;
  const user = game.users.get(msg.from);
  if (!tokenDoc || !roller || (user && !user.isGM && !roller.testUserPermission(user, "OWNER"))) return;
  const hold = find(tokenDoc, msg.effectId);
  if (!hold) return;
  if (!hold.dc) {
    notifyOwners(roller, "The GM is setting the escape DC. Press Escape again when it is set.");
    return askHold(tokenDoc, hold.effect);
  }
  const skill = msg.skill ?? hold.skills?.[0] ?? "ath";
  return postCheckCard(roller, {
    roll: { type: "skill", key: skill }, dc: hold.dc,
    title: roller === tokenDoc ? `Escape: ${hold.effect.name}` : `Free ${label(tokenDoc)}`,
    reason: "Uses the action.", purpose: "escape",
    data: { target: tokenDoc.uuid, effect: hold.effect.id, grappled: hold.kind === "grappled" }
  });
}

checkHandlers.escape = async (message, check) => {
  if (!check.result?.success) return;
  const tokenDoc = await fromUuid(check.data.target);
  const hold = tokenDoc ? find(tokenDoc, check.data.effect) : null;
  if (hold) await removeHold(tokenDoc, hold, "escaped");
};

export function requestEscape(tokenDoc, effectId, skill, helper = null) {
  const msg = { type: "escape", tokenUuid: tokenDoc.uuid, effectId, skill, helper: helper?.uuid };
  if (sendToGM(msg) !== "sent") ui.notifications.warn("Flight Plan: no GM is online to ask for the check.");
}

/** What lets this creature spend 5 ft to slip a hold: Freedom of Movement or Wormlike Movement. */
export function slipSource(tokenDoc) {
  if (hasFreedom(tokenDoc.actor)) return "Freedom of Movement";
  // Revelation in Flesh gives it as an effect (PHB, Aberrant Sorcery).
  const effect = activeEffects(tokenDoc.actor).some(e => /^(revelation in flesh \()?wormlike movement\)?$/i.test(e.name ?? ""));
  return effect || hasItem(tokenDoc.actor, "Wormlike Movement") ? "Wormlike Movement" : null;
}

/** GM side: spend 5 ft to escape a nonmagical restraint or grapple. */
export async function onSlipMessage(msg) {
  const tokenDoc = await fromUuid(msg.tokenUuid);
  const user = game.users.get(msg.from);
  if (!tokenDoc || (user && !user.isGM && !tokenDoc.testUserPermission(user, "OWNER"))) return;
  const hold = find(tokenDoc, msg.effectId);
  const why = slipSource(tokenDoc);
  if (!hold || !why) return;
  if (hold.effect.system?.magical) return ui.notifications.warn(`Flight Plan: ${hold.effect.name} is magical. ${why} does not free it.`);
  if (activeCombat(tokenDoc.parent)) {
    // The hold makes Speed 0, so the 5 ft is checked against the Speed without it.
    const clone = tokenDoc.actor.clone
      ? tokenDoc.actor.clone({ effects: Array.from(tokenDoc.actor.effects).filter(e => !kindOf(e)).map(e => e.toObject()) }, { keepId: true })
      : tokenDoc.actor;
    const l = ledger(tokenDoc);
    if (speedFor(clone, ["walk"]) + l.bonus - l.extra - usedThisTurn(tokenDoc) < 5) {
      return ui.notifications.warn(`Flight Plan: ${label(tokenDoc)} needs 5 ft of movement left.`);
    }
    await updateLedger(tokenDoc, { extra: 5, note: `${why}: slipped free (5 ft)` });
  }
  await removeHold(tokenDoc, hold, why);
}

/** GM side: the grappler lets go (no action). */
export async function onLetGoMessage(msg) {
  const grappler = await fromUuid(msg.tokenUuid);
  const user = game.users.get(msg.from);
  if (!grappler || (user && !user.isGM && !grappler.testUserPermission(user, "OWNER"))) return;
  const target = tokenById(grappler.parent, msg.targetId);
  for (const h of target ? holdsOn(target).filter(h => h.source === grappler.id) : []) await removeHold(target, h, "let go");
}

/** Boon of Speed, Escape Artist: the Bonus Action Disengage also ends Grappled (not Restrained). */
export async function onEscapeArtist(msg) {
  const tokenDoc = await fromUuid(msg.tokenUuid);
  const user = game.users.get(msg.from);
  if (!tokenDoc || (user && !user.isGM && !tokenDoc.testUserPermission(user, "OWNER"))) return;
  await setDisengaged(tokenDoc, true, "Escape Artist");
  for (const h of holdsOn(tokenDoc).filter(h => h.kind === "grappled")) await removeHold(tokenDoc, h, "Escape Artist");
}

/** dnd5e.postUseActivity, in the user's browser. */
export function onHoldActivity(activity) {
  if (!grappleOn()) return;
  const names = [activity?.name, activity?.item?.name].map(norm);
  if (!names.includes("escape artist") && !names.includes("boon of speed")) return;
  const token = Array.from(canvas?.scene?.tokens ?? []).find(t => t.actor?.uuid === activity.actor?.uuid);
  if (token) sendToGM({ type: "escapeArtist", tokenUuid: token.uuid });
}

/* -------------------------------------------- */
/*  Automatic end                                */
/* -------------------------------------------- */

const cantHold = t => NO_REACTION_STATUSES.some(s => t.actor?.statuses?.has(s)) || (t.actor?.system?.attributes?.hp?.value ?? 1) <= 0;

/**
 * GM side: end grapples whose grappler is Incapacitated or too far away (and a Tentacle Rod's restraint).
 * The card lets the GM keep the hold anyway.
 */
export async function checkHolds(scene = canvas?.scene) {
  if (!grappleOn() || !scene) return;
  for (const target of Array.from(scene.tokens)) {
    if (!target.actor) continue;
    for (const hold of holdsOn(target)) {
      const by = tokenById(scene, hold.source);
      if (!by || hold.kept || (hold.kind !== "grappled" && !hold.range)) continue;
      const why = cantHold(by) ? `${by.name} is Incapacitated`
        : hold.range && tokenDistance(by, target) > hold.range ? `farther than ${hold.range} ft from ${by.name}` : null;
      if (!why || ending.has(hold.effect.uuid)) continue;
      ending.add(hold.effect.uuid);
      try {
        const data = hold.effect.toObject();
        await removeHold(target, hold, why);
        await postCard({
          kind: "holdend", whisper: gmIds(), title: `${hold.effect.name} ended`,
          lines: [`${label(target)} is free: ${why}.`],
          flags: { tokenUuid: target.uuid, effectData: data, holder: by.id },
          buttons: [{ action: "fp-hold-keep", label: "Keep the hold", icon: "fa-solid fa-rotate-left", gm: true }]
        });
      } finally { ending.delete(hold.effect.uuid); }
    }
  }
}
const ending = new Set();

/** GM rule of cool: put an automatically ended hold back. */
export async function keepHold(message) {
  const f = message.flags[MODULE_ID];
  const target = await fromUuid(f.tokenUuid);
  if (!target?.actor) return;
  const data = foundry.utils.deepClone(f.effectData);
  const hold = data.flags?.[MODULE_ID]?.hold;
  // Kept holds are no longer ended automatically: the GM or an escape ends them.
  if (hold) hold.kept = true;
  await target.actor.createEmbeddedDocuments("ActiveEffect", [data], { keepId: true });
  await markAllowed(message, ["fp-hold-keep"], "GM: kept");
  record("override", { token: target.uuid, who: game.user.name, what: "Hold kept", card: message.id });
}

/* -------------------------------------------- */
/*  Dragging and carrying                        */
/* -------------------------------------------- */

/** Who moves with this token: [{token, mode: "grapple"|"carry"}]. */
export function draggedBy(tokenDoc) {
  if (!grappleOn()) return [];
  const flag = tokenDoc?.getFlag?.(MODULE_ID, "drag");
  if (!flag) return [];
  const held = new Set(heldBy(tokenDoc).filter(h => h.hold.kind === "grappled").map(h => h.token.id));
  return [
    ...(flag.ids ?? []).filter(id => held.has(id)).map(id => ({ token: tokenById(tokenDoc.parent, id), mode: "grapple" })),
    ...(flag.carry ?? []).map(id => ({ token: tokenById(tokenDoc.parent, id), mode: "carry" }))
  ].filter(d => d.token);
}

/** Extra feet per foot for what this token drags: 0 or 1. */
export function dragSurcharge(tokenDoc) {
  const size = t => t.actor?.system?.traits?.size;
  return Math.max(0, ...draggedBy(tokenDoc).filter(d => d.mode === "grapple")
    .map(d => (hasItem(tokenDoc.actor, "Abduct") ? 0 // Abduct (MM bugbears, grell): no extra movement to move a grappled creature.
      : dragExtra(size(tokenDoc), size(d.token), { grapplerFeat: hasItem(tokenDoc.actor, "Grappler") }))));
}

export const overCapacity = tokenDoc => !!tokenDoc?.getFlag?.(MODULE_ID, "drag")?.over && draggedBy(tokenDoc).length > 0;

// Dragging more than you can carry: Speed no more than 5 ft (PHB, Carrying Capacity).
// Boots of Striding and Springing: carried weight doesn't reduce Speed (DMG).
speedAdjusters.push((tokenDoc, actions, speed) => (overCapacity(tokenDoc) && !wearsStriding(tokenDoc.actor) ? Math.min(speed, 5) : speed));

const emptyDrag = () => ({ ids: [], carry: [], over: false });

/** GM side: change what a token drags. msg = {tokenUuid, targetId?, on?, carry?, over?, side?: {dx, dy}} */
export async function onDragMessage(msg) {
  const t = await fromUuid(msg.tokenUuid);
  const user = game.users.get(msg.from);
  if (!t || (user && !user.isGM && !t.testUserPermission(user, "OWNER"))) return;
  const next = { ...emptyDrag(), ...(t.getFlag(MODULE_ID, "drag") ?? {}) };
  if (msg.targetId) {
    // A player may drag only what they grapple; carrying a willing creature is the GM's call.
    const key = msg.carry && (!user || user.isGM) ? "carry" : "ids";
    next.ids = next.ids.filter(id => id !== msg.targetId);
    next.carry = next.carry.filter(id => id !== msg.targetId);
    if (msg.on) next[key] = [...next[key], msg.targetId];
    const sides = { ...(next.side ?? {}) };
    delete sides[msg.targetId];
    const step = n => [-1, 0, 1].includes(n);
    if (msg.on && msg.side && step(msg.side.dx) && step(msg.side.dy)) sides[msg.targetId] = { dx: msg.side.dx, dy: msg.side.dy };
    if (Object.keys(sides).length) next.side = sides; else delete next.side;
  }
  if (msg.over !== undefined && (!user || user.isGM)) next.over = !!msg.over;
  await t.unsetFlag(MODULE_ID, "drag");
  if (next.ids.length || next.carry.length) await t.setFlag(MODULE_ID, "drag", next);
  record("drag", { token: t.uuid, ...next });
}

export function requestDrag(tokenDoc, change) {
  if (sendToGM({ type: "drag", tokenUuid: tokenDoc.uuid, ...change }) !== "sent") ui.notifications.warn("Flight Plan: no GM is online.");
}

/** GM bar: carry an ally (or drag an unconscious creature). */
export async function openCarryMenu(tokenDoc) {
  const near = Array.from(tokenDoc.parent.tokens).filter(t => t.id !== tokenDoc.id && t.actor && tokenDistance(tokenDoc, t) <= 5);
  if (!near.length) return ui.notifications.warn("Flight Plan: no creature within 5 ft.");
  const content = `<div class="fp-form"><label>Carry <select name="target">${near.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join("")}</select></label></div>`;
  const target = await foundry.applications.api.DialogV2.prompt({
    window: { title: `Carry: ${label(tokenDoc)}` }, content,
    ok: { label: "Carry", callback: (event, button) => button.form.elements.target.value }, rejectClose: false
  });
  if (target) requestDrag(tokenDoc, { targetId: target, on: true, carry: true });
}

/** The follower's squares beside the leader's path, avoiding walls and other creatures where it can. */
function followSpots(leader, follower, points) {
  const track = points.map(p => footprint(leader, p));
  // A side picked with a drag spot keeps the creature beside the leader (05b 18.3).
  const side = leader.getFlag?.(MODULE_ID, "drag")?.side?.[follower.id] ?? null;
  const path = followPath(track, footprint(follower), { side });
  return path.map((spot, i) => {
    if (!i || (!creatureAt(follower, spot, [leader.id]) && !wallBetween(path[i - 1], spot))) return spot;
    const around = [-1, 0, 1].flatMap(dx => [-1, 0, 1].map(dy => ({ ...spot, x: track[i].x + dx * spot.w, y: track[i].y + dy * spot.h })));
    return around.find(s => adjacent(s, track[i]) && !creatureAt(follower, s, [leader.id]) && !wallBetween(track[i], s)) ?? spot;
  });
}

let queue = Promise.resolve();

/**
 * GM side, after any move: bring dragged creatures along, then end what no longer holds.
 * One at a time, so a follower's own move is checked only after every follower has arrived.
 */
export function onHoldMove(tokenDoc, movement, operation) {
  const run = queue.then(() => holdMove(tokenDoc, movement, operation));
  queue = run.catch(() => {});
  return run;
}

async function holdMove(tokenDoc, movement, operation) {
  if (!grappleOn()) return;
  const followers = draggedBy(tokenDoc);
  const passed = movement.passed?.waypoints ?? [];
  if (followers.length && passed.length && !operation?.[MODULE_ID]?.displaced) {
    if (movement.method === "undo") {
      // Undoing the leader's move puts followers back beside it.
      const at = tokenDoc._source;
      for (const { token } of followers) {
        const spots = followSpots(tokenDoc, token, [movement.origin ?? at, { ...at }]);
        await displace(token, spots.slice(1), { elevation: at.elevation });
      }
    } else if (!CONFIG.Token?.movement?.actions?.[passed.at(-1).action]?.teleport) {
      // A teleport leaves the creature behind (the grapple then ends by distance).
      const start = movement.origin ?? passed[0];
      const steps = tokenDoc.getCompleteMovementPath([start, ...passed].map(p => ({
        x: p.x, y: p.y, elevation: p.elevation, width: p.width, height: p.height, shape: p.shape, action: p.action
      })));
      for (const { token } of followers) {
        const spots = followSpots(tokenDoc, token, steps);
        const moves = spots.slice(1).filter((s, i) => s.x !== spots[i].x || s.y !== spots[i].y);
        const lift = (steps.at(-1).elevation ?? 0) - (start.elevation ?? 0);
        if (moves.length || lift) await displace(token, moves.length ? moves : [spots.at(-1)], { elevation: token._source.elevation + lift });
      }
    }
  }
  await checkHolds(tokenDoc.parent);
}

export function registerHoldButtons(handlers, gmOnly) {
  handlers["fp-hold"] = gmOnly(m => openHoldMenu(m.getFlag(MODULE_ID, "effect")));
  handlers["fp-hold-keep"] = gmOnly(m => keepHold(m));
}

