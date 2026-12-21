/**
 * Class features (05 section 27, B127): cards, turn starts and ends, teleports and being gone.
 * The rules are in class-features-core.mjs. Wired by features.mjs.
 */
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { log } from "./diag.mjs";
import { postCard, markAllowed, handlers } from "./cards.mjs";
import { activeCombat, label, origin, tokenDistance, updateLedger, usedThisTurn } from "./tokens.mjs";
import { addSpeedEffect, cantReact } from "./blocks.mjs";
import { activeEffects } from "./fear.mjs";
import { markReaction, reactionUsed } from "./reaction.mjs";
import { canSee } from "./sight.mjs";
import { mayStopIn, occupantAt, occupantsAt } from "./spaces.mjs";
import { dash, featureMovesOn, tokenOfActor } from "./spells.mjs";
import { blink, freeSpot, pickSpace, teleportFeet } from "./teleport.mjs";
import { displace, footprint } from "./forced.mjs";
import { returnSpot } from "./teleport-core.mjs";
import { goneDue, hustlePasses, inEmanation, incorporeal, passesAll } from "./book-moves-core.mjs";
import { ambushBonus, branchesFit, cloakReturn, fleetStepFits, isLunging, steadyAim, transpositionFits } from "./class-features-core.mjs";

const norm = s => String(s ?? "").replace(/’/g, "'").trim().toLowerCase();
const gmIds = () => ChatMessage.getWhisperRecipients("GM").map(u => u.id);
const owners = t => [...new Set([...gmIds(), ...(game.users?.filter?.(u => t.testUserPermission?.(u, "OWNER")).map(u => u.id) ?? [])])];
const itemNames = actor => Array.from(actor?.items ?? [], i => i.name);
const hasItem = (actor, name) => itemNames(actor).some(n => norm(n) === norm(name));
const effectNamed = (actor, name) => activeEffects(actor).find(e => norm(e.name) === norm(name)) ?? null;
const targetUuids = () => Array.from(game.user.targets ?? [], t => (t.document ?? t).uuid);

function toGM(msg) {
  if (sendToGM(msg) !== "sent") ui.notifications.warn("Flight Plan: no GM is online.");
}
const ask = (t, what, extra = {}) => toGM({ type: "classFeature", what, tokenUuid: t.uuid, ...extra });

/* -------------------------------------------- */
/*  Cloak of Shadows                            */
/* -------------------------------------------- */

const cloaked = actor => passesAll({ effects: activeEffects(actor).map(e => e.name), items: itemNames(actor) });

/** Cloak of Shadows and the like, or Incorporeal Movement (Monster Manual): through every creature's space. */
const ghostly = actor => cloaked(actor) || incorporeal(itemNames(actor));

/** dnd5e.determineOccupiedGridSpaceBlocking: nobody blocks a cloaked or incorporeal mover. */
export function cloakBlocking(gridSpace, token, options, found) {
  const actor = token?.document?.actor;
  if (ghostly(actor)) found.clear();
  else for (const o of Array.from(found ?? [])) {
    // Hustle: through the space of a larger creature. Swarm, Air, Water and Fire Form: into a creature's space.
    if (hustlePasses(itemNames(actor), actor?.system?.traits?.size, o.document?.actor?.system?.traits?.size)
      || (o.document && mayStopIn(token.document, o.document))) found.delete(o);
  }
}

/**
 * dnd5e.determineOccupiedGridSpaceDifficult: every creature's space, friend or foe, costs extra to a cloaked or
 * incorporeal mover. Aberrant Ground (Monster Manual): the ground within 10 ft of the creature is Difficult Terrain.
 */
export function cloakDifficult(gridSpace, token, options, found) {
  const mover = token?.document;
  if (!mover) return;
  for (const t of aberrantGround(mover, gridSpace)) found.add(t.object ?? { document: t });
  if (!ghostly(mover.actor)) return;
  const pos = { x: gridSpace.j * canvas.grid.size, y: gridSpace.i * canvas.grid.size, elevation: (gridSpace.k ?? 0) * canvas.grid.distance };
  for (const t of occupantsAt(mover, pos)) found.add(t.object ?? { document: t });
}

/** The creatures with Aberrant Ground whose 10-ft Emanation covers this grid space. */
function aberrantGround(mover, gridSpace) {
  const squares = 10 / canvas.grid.distance;
  return Array.from(mover.parent?.tokens ?? []).filter(t => {
    if (t.id === mover.id || !t.actor || t.actor.statuses?.has("dead") || !itemNames(t.actor).some(n => norm(n) === "aberrant ground")) return false;
    const at = origin(t);
    const box = { i: Math.round(at.y / canvas.grid.size), j: Math.round(at.x / canvas.grid.size), w: t._source?.width ?? 1, h: t._source?.height ?? 1 };
    return inEmanation(gridSpace, box, squares);
  });
}

/** GM side, as its turn ends: back to the last free space of this turn's path. */
export async function cloakTurnEnd(t) {
  if (!cloaked(t?.actor)) return;
  const history = [...(t.movementHistory ?? []), origin(t)];
  const back = cloakReturn(history, p => !!occupantAt(t, { x: p.x, y: p.y, elevation: p.elevation }));
  if (!back) return;
  await displace(t, [{ ...footprint(t), x: back.x / canvas.grid.size, y: back.y / canvas.grid.size }], { elevation: back.elevation });
  record("cloak.back", { token: t.uuid, x: back.x, y: back.y });
  if (effectNamed(t.actor, "Frozen Haunt") || activeEffects(t.actor).some(e => e.name.startsWith("Frozen Haunt"))) {
    await postCard({ kind: "frozenhaunt", whisper: gmIds(), title: "Frozen Haunt", lines: [`${label(t)} ended its turn inside a creature: 1d10 Force damage.`], flags: { tokenUuid: t.uuid } });
  }
}

/* -------------------------------------------- */
/*  Using a feature                             */
/* -------------------------------------------- */

/** dnd5e.postUseActivity, in the user's browser. */
export async function onFeatureUse(activity) {
  if (!featureMovesOn() || !activity?.actor) return;
  const names = [activity.item?.name, activity.name].filter(Boolean);
  const t = tokenOfActor(activity.actor);
  if (!t) return;
  const items = itemNames(activity.actor);
  if (names.some(n => norm(n) === "steady aim")) ask(t, "steadyaim");
  if (isLunging(names)) ask(t, "lunge");
  if (fleetStepFits(items, { type: activity.activation?.type, names })) {
    await postCard({
      kind: "fleetstep", whisper: owners(t), title: "Fleet Step", lines: [`${label(t)}: use Step of the Wind now.`],
      flags: { tokenUuid: t.uuid }, buttons: [{ action: "fp-fleet", label: "Use Step of the Wind", icon: "fa-solid fa-wind", owner: t.uuid }]
    });
  }
  if (transpositionFits(items, names)) {
    await postCard({
      kind: "swapillusion", whisper: owners(t), title: "Trickster's Transposition", lines: [`${label(t)}: swap places with the illusion (within 30 ft).`],
      flags: { tokenUuid: t.uuid }, buttons: [{ action: "fp-swap", label: "Swap places", icon: "fa-solid fa-right-left", owner: t.uuid }]
    });
  }
  if (names.some(n => norm(n) === "hurl through hell")) {
    for (const uuid of targetUuids()) {
      const target = await fromUuid(uuid);
      if (!target) continue;
      await postCard({
        kind: "hurl", whisper: owners(t), title: "Hurl Through Hell", lines: [`Did ${label(target)} fail the save?`],
        flags: { tokenUuid: t.uuid, targetUuid: target.uuid },
        buttons: [
          { action: "fp-hurl-failed", label: "Failed: it is gone", icon: "fa-solid fa-fire", owner: t.uuid },
          { action: "fp-hurl-saved", label: "Saved", icon: "fa-solid fa-shield", owner: t.uuid }
        ]
      });
    }
  }
}

async function onSteadyAim(t) {
  const { warn, slow } = steadyAim({ moved: activeCombat(t.parent) ? usedThisTurn(t) : 0, roving: hasItem(t.actor, "Roving Aim") });
  if (warn) {
    await postCard({
      kind: "steadyaim", whisper: owners(t), title: "Steady Aim",
      lines: [`${label(t)} already moved this turn (PHB: only if you haven't moved).`], flags: { tokenUuid: t.uuid }
    });
  }
  if (slow) await addSpeedEffect(t, { kind: "zero", until: "turnEnd", id: "steady-aim", name: "Steady Aim (Speed 0)", replace: true });
}

/** Fleet Step's button: the Step of the Wind activity, so the existing handling runs. */
async function useStepOfTheWind(t) {
  for (const item of t.actor?.items ?? []) {
    const activity = Array.from(item.system?.activities?.values?.() ?? []).find(a => norm(a.name) === "step of the wind");
    if (activity) return activity.use();
    if (norm(item.name) === "step of the wind") return item.use();
  }
  ui.notifications.warn(`Flight Plan: ${label(t)} has no Step of the Wind.`);
}

/** Trickster's Transposition: pick the illusion, or a point within 30 ft. */
async function swapIllusion(message) {
  const t = await fromUuid(message.getFlag(MODULE_ID, "tokenUuid"));
  if (!t?.isOwner) return;
  const spot = await pickSpace(t, "Click the illusion (or where it is).");
  if (!spot) return;
  const at = { ...origin(t), x: spot.x, y: spot.y };
  if (teleportFeet(t, origin(t), at) > 30) return ui.notifications.warn("Flight Plan: the illusion must be within 30 ft.");
  const illusion = occupantAt(t, at);
  ask(t, "swap", { spot, illusionId: illusion?.id ?? null, messageId: message.id });
}

/* -------------------------------------------- */
/*  Turn start and end                          */
/* -------------------------------------------- */

/** GM side, as creature `t` (combatant `cb`) starts its turn. */
export async function onTurnStartFeatures(t, cb, combat) {
  if (!featureMovesOn() || !t?.actor) return;
  const bonus = ambushBonus(itemNames(t.actor), !!cb?.getFlag?.(MODULE_ID, "ambushed"));
  if (bonus) {
    await cb.setFlag(MODULE_ID, "ambushed", true);
    await updateLedger(t, { bonus: bonus.feet, note: bonus.note });
  }
  await offerBranches(t, combat);
}

async function offerBranches(t, combat) {
  for (const c of combat?.combatants ?? []) {
    const b = c.token;
    if (!b?.actor || b.id === t.id || b.parent?.id !== t.parent?.id || !hasItem(b.actor, "Branches of the Tree")) continue;
    const rage = effectNamed(b.actor, "Rage");
    const fits = branchesFit({
      has: true, raging: !!rage, incapacitated: !!b.actor.statuses?.has("incapacitated"), reactionUsed: !!(reactionUsed(b) || cantReact(b)),
      feet: tokenDistance(b, t), visible: !t.hidden && canSee(b, t) !== false, refused: !!rage && b.getFlag(MODULE_ID, "noBranches") === rage.id
    });
    if (!fits) continue;
    await postCard({
      kind: "branches", whisper: owners(b), title: `Branches of the Tree: ${label(t)}`,
      lines: [`${label(b)}: use your Reaction on ${label(t)}? It makes a Strength save.`],
      flags: { tokenUuid: b.uuid, targetUuid: t.uuid, rage: rage.id },
      buttons: [
        { action: "fp-branches", label: "Use", icon: "fa-solid fa-tree", owner: b.uuid },
        { action: "fp-branches-skip", label: "Not this Rage", icon: "fa-solid fa-ban", owner: b.uuid }
      ]
    });
  }
}

const branchesDC = actor => 8 + (Number(actor.system?.abilities?.str?.mod) || 0) + (Number(actor.system?.attributes?.prof) || 0);

/** GM side, a turn changed: whoever was gone until then comes back. */
export async function returnGone(combat, prior, { all = false, current = null } = {}) {
  for (const c of Array.from(combat.combatants)) {
    const t = c.token;
    const gone = t?.getFlag(MODULE_ID, "gone");
    if (!gone) continue;
    if (!all && !goneDue(gone, { prior, current })) continue;
    await bringBack(t, gone);
  }
}

/** GM side: an effect that held a creature away has ended (Banishment's Concentration). */
export async function returnForEffect(uuid) {
  for (const c of Array.from(activeCombat()?.combatants ?? [])) {
    const t = c.token;
    const gone = t?.getFlag(MODULE_ID, "gone");
    if (gone && goneDue(gone, { effect: uuid })) await bringBack(t, gone);
  }
}

async function bringBack(t, gone) {
  const to = returnSpot(gone.from, spot => !occupantAt(t, spot), canvas.grid.size);
  await blink(t, to);
  await t.update({ hidden: false });
  if (gone.incapacitated) await t.actor?.toggleStatusEffect("incapacitated", { active: false });
  await t.unsetFlag(MODULE_ID, "gone");
  record("gone.back", { token: t.uuid, why: gone.why });
  if (gone.land) {
    await postCard({ kind: "goneland", whisper: owners(t), title: gone.why, lines: [`${label(t)} is back. It may appear anywhere within ${gone.land} ft of where it left.`],
      flags: { tokenUuid: t.uuid, from: gone.from, within: gone.land },
      buttons: [{ action: "fp-bm-land", label: "Pick another spot", icon: "fa-solid fa-location-crosshairs", owner: t.uuid },
        { action: "fp-bm-skip", label: "Stay here", icon: "fa-solid fa-check", owner: t.uuid }] });
  }
}

/**
 * GM side: take a creature away until the end of `until`'s next turn.
 * at "turnStart": until that creature's next turn starts; at "effectEnds": until `effect` (a uuid) is deleted.
 * land: the owner may pick a spot within this many feet on return.
 */
export async function sendAway(t, until, why, { at = null, effect = null, land = 0 } = {}) {
  const combat = activeCombat(t.parent);
  const c = combat && Array.from(combat.combatants).find(x => x.tokenId === until.id);
  if (!c || t.getFlag(MODULE_ID, "gone")) return;
  const index = combat.turns.findIndex(x => x.id === c.id);
  // Its own current turn doesn't count: the next one does.
  const round = combat.round + (index <= combat.turn ? 1 : 0);
  const incapacitated = !t.actor.statuses.has("incapacitated");
  const held = at === "effectEnds" ? { at, effect } : { ...(at ? { at } : {}), combatantId: c.id, round };
  await t.setFlag(MODULE_ID, "gone", { from: { x: t._source.x, y: t._source.y, elevation: t._source.elevation ?? 0 }, until: held, why, incapacitated, ...(land ? { land } : {}) });
  await t.update({ hidden: true });
  if (incapacitated) await t.actor.toggleStatusEffect("incapacitated", { active: true });
  record("gone", { token: t.uuid, why });
}

/* -------------------------------------------- */
/*  Wild Magic Surge                            */
/* -------------------------------------------- */

export const hasSurge = actor => hasItem(actor, "Wild Magic Surge") || hasItem(actor, "Tides of Chaos");

/** GM bar, from the Override menu. */
export async function openSurgeMenu(t) {
  const r = await foundry.applications.api.DialogV2.wait({
    window: { title: `Wild Magic Surge: ${label(t)}` },
    content: "<p>Which surge did you roll?</p>",
    buttons: [
      { action: "each", label: "Teleport up to 20 ft each turn for 1 minute" },
      { action: "now", label: "Teleport up to 60 ft now" },
      { action: "astral", label: "Astral Plane until the end of your next turn" }
    ],
    rejectClose: false
  });
  if (r === "each") {
    await t.actor.createEmbeddedDocuments("ActiveEffect", [{ name: "Wild Magic: Teleport", img: "icons/svg/aura.svg", duration: { rounds: 10 } }]);
  } else if (r === "now") {
    const spot = await pickSpace(t, "Click where to teleport (up to 60 ft).");
    if (!spot) return;
    if (teleportFeet(t, origin(t), { ...origin(t), ...spot }) > 60) return ui.notifications.warn("Flight Plan: up to 60 ft.");
    await blink(t, spot);
  } else if (r === "astral") await sendAway(t, t, "Astral Plane");
}

/* -------------------------------------------- */
/*  Messages and buttons                        */
/* -------------------------------------------- */

const done = async (messageId, actions, text) => {
  const message = messageId ? game.messages.get(messageId) : null;
  if (message) await markAllowed(message, actions, text);
};

/** GM side. The sender owns msg.tokenUuid (gm-messages.mjs). */
export async function onClassFeatureMessage(msg) {
  const t = await fromUuid(msg.tokenUuid);
  if (!t?.actor) return;
  const target = msg.targetUuid ? await fromUuid(msg.targetUuid) : null;
  switch (msg.what) {
    case "steadyaim": return onSteadyAim(t);
    case "lunge": return dash(t, "walk", "Dash (Lunging Attack)");
    case "swap": {
      const illusion = msg.illusionId ? t.parent.tokens.get(msg.illusionId) : null;
      const was = { x: t._source.x, y: t._source.y, elevation: t._source.elevation };
      await blink(t, msg.spot);
      if (illusion) await blink(illusion, was);
      return done(msg.messageId, ["fp-swap"], "Swapped.");
    }
    case "branchesUse": {
      if (!target) return;
      await markReaction(t, "Branches of the Tree");
      await done(msg.messageId, ["fp-branches", "fp-branches-skip"], "Used: Strength save.");
      return void await postCard({
        kind: "branchessave", whisper: owners(t), title: "Branches of the Tree: Strength save",
        lines: [`${label(target)}: DC ${branchesDC(t.actor)} Strength saving throw.`],
        flags: { tokenUuid: t.uuid, targetUuid: target.uuid, dc: branchesDC(t.actor) },
        buttons: [
          { action: "fp-branches-pick", label: "Failed: pick the space", icon: "fa-solid fa-location-crosshairs", owner: t.uuid },
          { action: "fp-branches-near", label: "Failed: nearest space", icon: "fa-solid fa-arrows-to-dot", owner: t.uuid },
          { action: "fp-branches-saved", label: "Saved", icon: "fa-solid fa-shield", owner: t.uuid }
        ]
      });
    }
    case "branchesFail": {
      if (!target) return;
      let spot = msg.spot && tokenDistance(t, target, { posB: { ...origin(target), ...msg.spot } }) <= 5
        && !occupantAt(target, { ...origin(target), ...msg.spot }) ? msg.spot : null;
      spot ??= freeSpot(t, target, origin(t), 5);
      if (!spot) return ui.notifications.warn(`Flight Plan: no free space within 5 ft of ${label(t)}.`);
      await blink(target, spot);
      await done(msg.messageId, ["fp-branches-pick", "fp-branches-near", "fp-branches-saved"], "Failed: teleported.");
      return void await postCard({
        kind: "branchesstop", whisper: owners(t), title: "Branches of the Tree", lines: [`${label(target)} is beside ${label(t)}.`],
        flags: { tokenUuid: t.uuid, targetUuid: target.uuid },
        buttons: [{ action: "fp-branches-stop", label: "Speed 0 until the end of this turn", icon: "fa-solid fa-hand", owner: t.uuid }]
      });
    }
    case "branchesStop": {
      if (target) await addSpeedEffect(target, { kind: "zero", until: "turnEnd", id: "branches", name: "Branches of the Tree (Speed 0)", replace: true });
      return done(msg.messageId, ["fp-branches-stop"], "Speed 0.");
    }
    case "hurlFailed": {
      if (target) await sendAway(target, t, "Hurl Through Hell");
      return done(msg.messageId, ["fp-hurl-failed", "fp-hurl-saved"], "Failed: gone until the end of your next turn.");
    }
  }
}

/** dnd5e.rollSavingThrow: a Strength save that meets the DC closes the Branches card. */
export function onBranchesSave(rolls, data) {
  if (data?.ability !== "str") return;
  const message = Array.from(game.messages.contents ?? []).findLast(m => {
    const f = m.flags?.[MODULE_ID];
    return f?.kind === "branchessave" && m.content.includes("fp-branches-saved") && fromUuidSync(f.targetUuid)?.actor?.uuid === data.subject?.uuid;
  });
  if (message && rolls?.[0]?.total >= message.flags[MODULE_ID].dc) return markAllowed(message, ["fp-branches-pick", "fp-branches-near", "fp-branches-saved"], "Saved.");
}

export function registerClassButtons() {
  const flag = (m, k) => m.getFlag(MODULE_ID, k);
  const send = async (m, what, extra = {}) => {
    const t = await fromUuid(flag(m, "tokenUuid"));
    if (t) ask(t, what, { targetUuid: flag(m, "targetUuid"), messageId: m.id, ...extra });
  };
  handlers["fp-fleet"] = async m => { const t = await fromUuid(flag(m, "tokenUuid")); if (t?.isOwner) await useStepOfTheWind(t); };
  handlers["fp-swap"] = m => swapIllusion(m);
  handlers["fp-branches"] = m => send(m, "branchesUse");
  handlers["fp-branches-skip"] = async m => {
    const t = await fromUuid(flag(m, "tokenUuid"));
    if (!t?.isOwner) return;
    await t.setFlag(MODULE_ID, "noBranches", flag(m, "rage"));
    if (game.user.isGM) await markAllowed(m, ["fp-branches", "fp-branches-skip"], "Not this Rage.");
  };
  handlers["fp-branches-pick"] = async m => {
    const target = await fromUuid(flag(m, "targetUuid"));
    const spot = target ? await pickSpace(target, "Click a free space within 5 ft of the barbarian.") : null;
    if (spot) await send(m, "branchesFail", { spot });
  };
  handlers["fp-branches-near"] = m => send(m, "branchesFail");
  handlers["fp-branches-saved"] = m => markAllowed(m, ["fp-branches-pick", "fp-branches-near", "fp-branches-saved"], "Saved.");
  handlers["fp-branches-stop"] = m => send(m, "branchesStop");
  handlers["fp-hurl-failed"] = m => send(m, "hurlFailed");
  handlers["fp-hurl-saved"] = m => markAllowed(m, ["fp-hurl-failed", "fp-hurl-saved"], "Saved.");
}

export function registerClassHooks(hook) {
  hook("dnd5e.postUseActivity", onFeatureUse);
  hook("dnd5e.rollSavingThrow", onBranchesSave);
  Hooks.on("dnd5e.determineOccupiedGridSpaceBlocking", (...a) => { try { cloakBlocking(...a); } catch (err) { log().error("cloak blocking", err); } });
  Hooks.on("dnd5e.determineOccupiedGridSpaceDifficult", (...a) => { try { cloakDifficult(...a); } catch (err) { log().error("cloak difficult", err); } });
}
