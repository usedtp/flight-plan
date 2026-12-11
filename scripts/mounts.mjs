/**
 * Mounts (2024 PHB, Mounted Combat). All changes are made by the active GM's browser.
 *   Actor flag mount = { accepts, trained }          "Accepts a rider", set by the GM
 *   Actor flag willing / urged = { riderKey: ... }   Influence results
 *   Rider token flag mountedOn = mount token ID
 *   Mount token flag rider = { ids, control, owner } control: controlled | independent; owner: rider's actor
 * A controlled mount is treated as a companion that moves on its rider's turn (companion-core.mjs).
 */
import { log } from "./diag.mjs";
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { handlers, markAllowed, notifyOwners, postCard } from "./cards.mjs";
import { activeCombat, label, origin, remainingFor, speedFor, speeds, tokenDistance, updateLedger, ledger } from "./tokens.mjs";
import { checkHandlers, postCheckCard, setMode } from "./checks.mjs";
import { occupantAt } from "./spaces.mjs";
import { footprint, wallBetween } from "./forced.mjs";
import { pickSpace } from "./teleport.mjs";
import { rings } from "./teleport-core.mjs";
import { companionInfo, incapacitated, mountsOn, riderFlag } from "./companion-core.mjs";
import { placeCompanions } from "./companions.mjs";
import { clearPlan } from "./plan.mjs";
import { fallSettled, isFalling } from "./compat.mjs";
import {
  attitudeMode, bigEnough, costBlock, INFLUENCE_SKILLS, INFLUENCE_WAIT, influenceDc, influenceSkill, isBroom, isCarpet,
  mountCost, needsSaddle, RIDDEN_OBJECTS, SADDLE_NAME, seatBlock, waitLeft, waitText
} from "./mounts-core.mjs";

export { mountsOn };

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const gmIds = () => ChatMessage.getWhisperRecipients("GM").map(u => u.id);
const ownerIds = t => Array.from(game.users ?? []).filter(u => !u.isGM && t.testUserPermission?.(u, "OWNER")).map(u => u.id);
/** Moves made to keep a rider on its mount, or to put it down: never an Opportunity Attack, never a push. */
export const FOLLOW = { [MODULE_ID]: { skipNpcCheck: true, displaced: true, mountFollow: true } };

const HOUSE = { proneMount: "standFirst", multiRider: false, mountAfterDismount: "ownTurns" };
export function houseRule(key) {
  try { return game.settings.get(MODULE_ID, "homebrew") ? game.settings.get(MODULE_ID, key) ?? HOUSE[key] : HOUSE[key]; }
  catch { return HOUSE[key]; }
}

const itemNames = actor => Array.from(actor?.items ?? [], i => i.name);
const sceneTokens = doc => Array.from(doc?.parent?.tokens ?? []);
const byId = (doc, id) => sceneTokens(doc).find(t => t.id === id) ?? null;
const isObject = mount => RIDDEN_OBJECTS.test(mount?.actor?.name ?? "") || RIDDEN_OBJECTS.test(mount?.name ?? "");
const riderKey = t => t.actor?.uuid?.replaceAll(".", "-");

/** The token a creature is riding, or null. */
export function mountOf(tokenDoc) {
  const id = tokenDoc?.getFlag?.(MODULE_ID, "mountedOn");
  return id ? byId(tokenDoc, id) : null;
}
/** The tokens riding this creature. */
export const ridersOf = tokenDoc => (riderFlag(tokenDoc)?.ids ?? []).map(id => byId(tokenDoc, id)).filter(Boolean);
export const controlOf = mount => riderFlag(mount)?.control ?? null;

/** { trained } when the creature accepts a rider (from anyone, or from this rider), else null. */
export function accepts(mount, rider = null) {
  const steed = companionInfo(mount)?.type === "steed" || /steed/i.test(mount?.actor?.name ?? "");
  const f = mount?.actor?.getFlag?.(MODULE_ID, "mount");
  if (f?.accepts) return { trained: !!f.trained || steed };
  if (companionInfo(mount)?.type === "steed") return { trained: true };
  if (rider && isObject(mount)) return { trained: true };
  const w = rider ? mount?.actor?.getFlag?.(MODULE_ID, "willing")?.[riderKey(rider)] : null;
  return w ? { trained: !!w.trained } : null;
}

/** Creatures within 5 ft that are big enough to ride, whether or not they accept. */
export function rideable(rider, position = null) {
  if (!mountsOn() || !rider?.actor || mountOf(rider)) return [];
  const size = rider.actor.system?.traits?.size;
  return sceneTokens(rider).filter(m => m.id !== rider.id && m.actor && !m.hidden && !m.actor.statuses?.has("dead") && !mountOf(m)
    && bigEnough(size, m.actor.system?.traits?.size, isObject(m))
    && tokenDistance(rider, m, { posA: position ?? origin(rider) }) <= 5);
}

/** Why this rider can't get on this mount right now, or null. cost false: outside combat. */
export function mountBlock(rider, mount, { position = null } = {}) {
  if (mountOf(rider)) return "Already mounted";
  if (!rider.actor || !mount?.actor || rider.id === mount.id) return "No mount";
  if (!bigEnough(rider.actor.system?.traits?.size, mount.actor.system?.traits?.size, isObject(mount))) return "Not a size larger than the rider";
  if (tokenDistance(rider, mount, { posA: position ?? origin(rider) }) > 5) return "More than 5 ft away";
  const seat = seatBlock({ riders: ridersOf(mount), multiRider: houseRule("multiRider"), carpet: isCarpet(mount.actor.name) });
  if (seat) return seat;
  if (!activeCombat(rider.parent)) return null;
  return costBlock({
    speed: speedFor(rider.actor, ["walk"]), left: remainingFor(rider, ["walk"]),
    prone: rider.actor.statuses?.has("prone"), proneMount: houseRule("proneMount")
  });
}

/** Why this rider can't dismount right now, or null. */
export function dismountBlock(rider) {
  if (!mountOf(rider)) return "Not mounted";
  if (!activeCombat(rider.parent)) return null;
  return costBlock({ speed: speedFor(rider.actor, ["walk"]), left: remainingFor(rider, ["walk"]), dismount: true });
}

/** Top-left position that centers a token on its mount. */
function centered(rider, mount, at = origin(mount)) {
  const size = canvas.grid.size;
  const m = mount._source, r = rider._source;
  return {
    x: at.x + ((at.width ?? m.width ?? 1) - (r.width ?? 1)) * size / 2,
    y: at.y + ((at.height ?? m.height ?? 1) - (r.height ?? 1)) * size / 2,
    elevation: at.elevation ?? m.elevation ?? 0
  };
}

async function put(tokenDoc, at, extra = {}) {
  return tokenDoc.move([{ ...origin(tokenDoc), x: at.x, y: at.y, elevation: at.elevation, action: "displace" }],
    { autoRotate: false, constrainOptions: { ignoreWalls: true, ignoreCost: true, ignoreTokens: true }, ...FOLLOW, ...extra });
}

const combatantFor = (combat, token) => Array.from(combat?.combatants ?? []).find(c => c.tokenId === token.id) ?? null;

/** A controlled mount: Initiative right after its rider; it can move this turn even if it already did. */
async function takeTurn(mount) {
  const combat = activeCombat(mount.parent);
  if (!combat) return;
  let cb = combatantFor(combat, mount);
  if (!cb) [cb] = await combat.createEmbeddedDocuments("Combatant", [{ tokenId: mount.id, sceneId: mount.parent.id, actorId: mount.actorId }]);
  if (cb?.getFlag?.(MODULE_ID, "waitRound")) await cb.unsetFlag(MODULE_ID, "waitRound");
  await placeCompanions(combat);
  await mount.clearMovementHistory?.();
}

/**
 * GM side: put a rider on a mount.
 * @param {object} o  control: "controlled" | "independent"; override: the GM allows it anyway; free: no cost
 * @returns {Promise<boolean>}
 */
export async function doMount(rider, mount, { control = "independent", override = false, free = false } = {}) {
  if (!mountsOn() || !rider?.actor || !mount?.actor) return false;
  const why = mountBlock(rider, mount);
  if (why && (!override || mountOf(rider))) {
    ui.notifications.warn(`Flight Plan: ${label(rider)} can't mount ${label(mount)}: ${why}.`);
    notifyOwners(rider, `Can't mount ${label(mount)}: ${why}.`);
    record("mount.refused", { token: rider.uuid, mount: mount.uuid, why });
    return false;
  }
  if (why) record("override", { token: rider.uuid, who: game.user.name, what: `Mount allowed: ${why}` });
  const trained = !!(accepts(mount, rider)?.trained);
  const old = riderFlag(mount);
  // A second rider does not take the reins.
  const kind = old?.ids?.length ? old.control : (control === "controlled" && (trained || override) ? "controlled" : "independent");
  const owner = old?.ids?.length ? old.owner : rider.actor.uuid;
  const cost = !free && activeCombat(rider.parent) ? mountCost(speedFor(rider.actor, ["walk"])) : 0;
  if (cost) await updateLedger(rider, { extra: cost, note: `Mount ${label(mount)} (${cost} ft)` });
  await clearPlan(rider);
  await rider.setFlag(MODULE_ID, "mountedOn", mount.id);
  await mount.setFlag(MODULE_ID, "rider", { ids: [...(old?.ids ?? []).filter(id => id !== rider.id), rider.id], control: kind, owner });
  await put(rider, centered(rider, mount));
  await rider.update({ sort: (mount.sort ?? 0) + 1 });
  if (kind === "controlled") {
    await takeTurn(mount);
    const missing = Array.from(game.users ?? []).filter(u => !u.isGM && rider.testUserPermission?.(u, "OWNER") && !mount.testUserPermission?.(u, "OWNER"));
    if (missing.length) ui.notifications.warn(`Flight Plan: give ${missing.map(u => u.name).join(", ")} Owner permission on ${label(mount)} so they can move it.`);
  }
  record("mount.on", { token: rider.uuid, mount: mount.uuid, control: kind, cost });
  const notes = [
    ...(needsSaddle(speeds(mount.actor), [...itemNames(mount.actor), ...itemNames(rider.actor)], isObject(mount))
      ? ["A saddle is needed to ride it through the air or water (PHB)."] : []),
    ...(why ? ["GM: allowed"] : [])
  ];
  if (notes.length) await postCard({ kind: "mounted", whisper: gmIds(), title: "Mounted", lines: [`${label(rider)} is on ${label(mount)}.`, ...notes], flags: { tokenUuid: rider.uuid } });
  return true;
}

/** Break the link between a rider and its mount. */
export async function unlink(rider, why = "") {
  const id = rider?.getFlag?.(MODULE_ID, "mountedOn");
  if (!id) return;
  const mount = byId(rider, id);
  await rider.unsetFlag(MODULE_ID, "mountedOn");
  const f = riderFlag(mount);
  if (f) {
    const ids = f.ids.filter(x => x !== rider.id);
    await mount.unsetFlag(MODULE_ID, "rider");
    if (ids.length) {
      const next = byId(mount, ids[0]);
      await mount.setFlag(MODULE_ID, "rider", { ids, control: f.control, owner: next?.actor?.uuid ?? f.owner });
    } else if (f.control === "controlled" && houseRule("mountAfterDismount") === "nextRound") {
      const combat = activeCombat(mount.parent);
      const cb = combatantFor(combat, mount);
      if (cb) await cb.setFlag(MODULE_ID, "waitRound", combat.round);
    }
  }
  record("mount.off", { token: rider.uuid, mount: mount?.uuid, why });
  if (mount && isBroom(mount.actor?.name) && !ridersOf(mount).length) {
    await postCard({ kind: "broom", whisper: gmIds(), title: "Broom of Flying", lines: [`${label(mount)} stops hovering: no rider (DMG).`], flags: { tokenUuid: mount.uuid } });
  }
}

/** Left in the air without a mount: dnd5e's Falling status, so the fall card comes up. */
async function fallIfAloft(tokenDoc) {
  await fallSettled(tokenDoc.actor);
  if (isFalling(tokenDoc) && !tokenDoc.actor.statuses.has("falling")) await tokenDoc.actor.toggleStatusEffect("falling", { active: true });
}

/** May the rider stand at this spot after getting off? */
export function landingFree(rider, mount, spot) {
  const pos = { ...origin(rider), x: spot.x, y: spot.y, elevation: spot.elevation ?? mount._source.elevation ?? 0 };
  const away = tokenDistance(mount, rider, { posB: pos });
  if (!(away > 0 && away <= 5) || occupantAt(rider, pos, [mount.id])) return false;
  return !wallBetween(footprint(mount), footprint(rider, pos));
}

export function nearestSpot(rider, mount) {
  const size = canvas.grid.size;
  const at = origin(mount);
  const reach = Math.max(mount._source.width ?? 1, mount._source.height ?? 1) + 1;
  for (const { dx, dy } of rings(reach)) {
    const spot = { x: at.x + dx * size, y: at.y + dy * size, elevation: at.elevation };
    if (landingFree(rider, mount, spot)) return spot;
  }
  return null;
}

/** GM side: get off. spot: where to; null or taken: the nearest free space. */
export async function doDismount(rider, spot = null, { free = false, override = false, prone = false, why = "dismount" } = {}) {
  const mount = mountOf(rider);
  if (!mount) return false;
  const cost = !free && activeCombat(rider.parent) ? mountCost(speedFor(rider.actor, ["walk"])) : 0;
  const block = cost ? dismountBlock(rider) : null;
  if (block && !override) {
    ui.notifications.warn(`Flight Plan: ${label(rider)} can't dismount: ${block}.`);
    notifyOwners(rider, `Can't dismount: ${block}.`);
    return false;
  }
  if (block) record("override", { token: rider.uuid, who: game.user.name, what: `Dismount allowed: ${block}` });
  let at = spot ? { ...spot, elevation: spot.elevation ?? mount._source.elevation ?? 0 } : null;
  if (at && !landingFree(rider, mount, at)) {
    ui.notifications.warn("Flight Plan: that space is taken or not within 5 ft. Using the nearest free space.");
    at = null;
  }
  at ??= nearestSpot(rider, mount);
  if (!at) {
    ui.notifications.warn(`Flight Plan: no free space within 5 ft of ${label(mount)}.`);
    return false;
  }
  if (cost) await updateLedger(rider, { extra: cost, note: `Dismount (${cost} ft)` });
  await clearPlan(rider);
  await unlink(rider, why);
  await put(rider, at);
  if (prone && !rider.actor.statuses.has("prone")) await rider.actor.toggleStatusEffect("prone", { active: true });
  await fallIfAloft(rider);
  return true;
}

/** Active GM, as combat starts: every controlled mount joins, right after its rider. */
export async function onMountCombatStart(combat) {
  if (!game.user.isActiveGM || !mountsOn()) return;
  for (const c of Array.from(combat.combatants ?? [])) {
    const mount = c.token ? mountOf(c.token) : null;
    if (mount && controlOf(mount) === "controlled" && !combatantFor(combat, mount)) {
      await combat.createEmbeddedDocuments("Combatant", [{ tokenId: mount.id, sceneId: mount.parent.id, actorId: mount.actorId }]);
    }
  }
  // The combat is only "started" once this hook is over.
  setTimeout(() => log().guard("mount initiative", () => placeCompanions(combat)), 500);
}

/* -------------------------------------------- */
/*  The rider follows                            */
/* -------------------------------------------- */

const queue = new Map();
const inLine = (key, fn) => {
  const next = (queue.get(key) ?? Promise.resolve()).then(fn).catch(err => log().error("mount follow", err, { token: key }));
  queue.set(key, next);
  return next;
};

/** Does a mount's teleport take its rider? A steed with Fey Step does (PHB, Find Steed). */
const bringsRider = mount => itemNames(mount.actor).some(n => n.toLowerCase() === "fey step");

/** GM side, moveToken: riders follow their mount; a rider that leaves by itself is no longer mounted. */
export function onMountMove(tokenDoc, movement, operation) {
  if (!game.user.isActiveGM || operation?.[MODULE_ID]?.mountFollow) return;
  const passed = movement?.passed?.waypoints ?? [];
  if (!passed.length) return;
  const actions = passed.map(w => w.action);
  const riders = ridersOf(tokenDoc);
  const mount = mountOf(tokenDoc);
  if (!riders.length && !mount) return;
  const to = movement.destination ?? passed.at(-1);
  return inLine(riders.length ? tokenDoc.id : mount.id, async () => {
    if (riders.length) {
      // A mount that falls, or teleports without its rider, leaves the rider behind.
      const fell = actions.includes("fall");
      if (fell || (actions.includes("blink") && !bringsRider(tokenDoc))) {
        for (const r of riders) {
          await unlink(r, fell ? "mount fell" : "mount teleported");
          await fallIfAloft(r);
        }
        return;
      }
      for (const r of riders) await put(r, centered(r, tokenDoc, { ...origin(tokenDoc), x: to.x, y: to.y, elevation: to.elevation }));
      return;
    }
    // The rider moved on its own (teleport, push, GM drag): off the mount, unless it is still on it.
    const apart = actions.includes("blink") || tokenDistance(mount, tokenDoc, { posB: { ...origin(tokenDoc), x: to.x, y: to.y, elevation: to.elevation } }) > 0;
    if (apart) {
      await unlink(tokenDoc, "rider left");
      await fallIfAloft(tokenDoc);
    }
  });
}

/** Before an effect is made: a creature carried by its mount is not falling. Must answer at once. */
export function keepAloft(effect) {
  try {
    const actor = effect.parent;
    if (actor?.documentName !== "Actor" || !Array.from(effect.statuses ?? []).includes("falling") || !mountsOn()) return;
    const scenes = game.scenes ? Array.from(game.scenes) : [canvas.scene];
    if (scenes.some(s => Array.from(s?.tokens ?? []).some(t => t.actor?.uuid === actor.uuid && mountOf(t)))) return false;
  } catch (err) { log().error("mount falling check", err); }
}

export async function onTokenGone(tokenDoc) {
  if (!game.user.isActiveGM) return;
  if (mountOf(tokenDoc)) await unlink(tokenDoc, "rider removed");
  for (const t of sceneTokens(tokenDoc)) if (t.getFlag?.(MODULE_ID, "mountedOn") === tokenDoc.id) await t.unsetFlag(MODULE_ID, "mountedOn");
}

/* -------------------------------------------- */
/*  Falling off                                  */
/* -------------------------------------------- */

const asked = new Set();
const tokensOf = actor => Array.from((game.scenes ? Array.from(game.scenes) : [canvas.scene]).flatMap(s => Array.from(s?.tokens ?? [])))
  .filter(t => t.actor?.uuid === actor.uuid);

/** The rider can't be dismounted against its will (DMG, Saddle of the Cavalier). */
const heldBySaddle = rider => !incapacitated(rider.actor)
  && [...itemNames(mountOf(rider)?.actor), ...itemNames(rider.actor)].includes(SADDLE_NAME);

/** GM side: ask for the DC 10 Dexterity save to stay on. */
export async function askToStayOn(rider, reason, { anyway = false, auto = false } = {}) {
  const mount = mountOf(rider);
  if (!mountsOn() || !mount || (asked.has(rider.uuid) && !anyway)) return null;
  if (!anyway && heldBySaddle(rider)) {
    return postCard({
      kind: "saddle", whisper: gmIds(), title: SADDLE_NAME,
      lines: [`${reason} ${label(rider)} can't be dismounted against its will: no save.`],
      flags: { tokenUuid: rider.uuid, reason },
      buttons: [{ action: "fp-saddle-anyway", label: "Make the save anyway", icon: "fa-solid fa-dice-d20", gm: true }]
    });
  }
  asked.add(rider.uuid);
  return postCheckCard(rider, {
    roll: { type: "save", key: "dex" }, dc: 10, title: "Stay mounted",
    reason: `${reason} On a failure: off the mount and Prone.`, purpose: "fallOff", data: { mountId: mount.id, auto }
  });
}

checkHandlers.fallOff = async (message, check) => {
  asked.delete(check.tokenUuid);
  const rider = await fromUuid(check.tokenUuid);
  const mount = rider ? mountOf(rider) : null;
  if (!mount || check.result?.success) return;
  const spot = check.data?.auto ? null : await pickSpace(rider, `click where ${esc(label(rider))} lands, within 5 ft (Esc: nearest free space).`);
  await doDismount(rider, spot, { free: true, prone: true, why: "fell off" });
};

/** GM side, createActiveEffect: rider or mount knocked Prone. */
export async function onMountEffect(effect) {
  if (!game.user.isActiveGM || !mountsOn()) return;
  const actor = effect.parent?.documentName === "Actor" ? effect.parent : null;
  if (!actor || !Array.from(effect.statuses ?? []).includes("prone")) return;
  for (const t of tokensOf(actor)) {
    if (mountOf(t)) await askToStayOn(t, `${label(t)} was knocked Prone.`);
    for (const r of ridersOf(t)) await askToStayOn(r, `${label(t)} was knocked Prone.`);
  }
}

/** GM side: a push or other forced move of the mount (not the rider following it). */
export async function onMountForced(tokenDoc) {
  for (const r of ridersOf(tokenDoc)) await askToStayOn(r, `${label(tokenDoc)} was moved against its will.`);
}

/* -------------------------------------------- */
/*  Asking the GM; Influence                     */
/* -------------------------------------------- */

async function mine(msg) {
  const t = await fromUuid(msg.tokenUuid);
  const user = game.users.get(msg.from);
  return !t?.actor || (user && !user.isGM && !t.testUserPermission(user, "OWNER")) ? null : t;
}

/** GM side: a player (or the GM) asks to mount. */
export async function onMountMessage(msg) {
  const rider = await mine(msg);
  const mount = rider ? byId(rider, msg.mountId) : null;
  if (!mount || !mountsOn()) return;
  const user = game.users.get(msg.from);
  const gm = !user || user.isGM;
  if (!gm && !accepts(mount, rider)) return notifyOwners(rider, `${label(mount)} is not willing. Use Influence.`);
  if (gm || mount.testUserPermission(user, "OWNER")) return doMount(rider, mount, { control: msg.control, override: gm && !!msg.override });
  const why = mountBlock(rider, mount);
  if (why) return notifyOwners(rider, `Can't mount ${label(mount)}: ${why}.`);
  return postCard({
    kind: "mountask", whisper: gmIds(), title: "Mount request",
    lines: [`${label(rider)} wants to mount ${label(mount)} (${msg.control === "controlled" ? "controlled" : "independent"}).`],
    flags: { tokenUuid: rider.uuid, mountId: mount.id, control: msg.control },
    buttons: [
      { action: "fp-mount-yes", label: "Allow", icon: "fa-solid fa-check", gm: true },
      { action: "fp-mount-no", label: "Refuse", icon: "fa-solid fa-xmark", gm: true }
    ]
  });
}

export async function onDismountMessage(msg) {
  const rider = await mine(msg);
  if (!rider) return;
  const user = game.users.get(msg.from);
  return doDismount(rider, msg.spot ?? null, { override: !!user?.isGM && !!msg.override });
}

/** The controlled mount takes the Dash action (the rider commands it). */
export async function onMountDashMessage(msg) {
  const t = await mine(msg);
  if (!t || controlOf(t) !== "controlled" || ledger(t).mountDash) return;
  const feet = speedFor(t.actor, [msg.action ?? "walk"]);
  await updateLedger(t, { bonus: feet, set: { mountDash: true }, note: `Mount Dash (+${feet} ft)` });
  record("mount.dash", { token: t.uuid, feet });
}

const waitFor = (rider, mount) => waitLeft(mount.actor?.getFlag?.(MODULE_ID, "urged")?.[riderKey(rider)], game.time?.worldTime ?? 0);
export const influenceWait = (rider, mount) => { const s = waitFor(rider, mount); return s ? waitText(s) : null; };

/** GM side: a player urges a creature that is not willing (Influence, uses the Action). */
export async function onInfluenceMessage(msg) {
  const rider = await mine(msg);
  const mount = rider ? byId(rider, msg.mountId) : null;
  if (!mount || !mountsOn() || accepts(mount, rider)) return;
  const wait = influenceWait(rider, mount);
  const type = mount.actor.system?.details?.type?.value;
  const select = `Checks: ${Object.values(INFLUENCE_SKILLS).join(", ")}.`;
  return postCard({
    kind: "influence", whisper: gmIds(), title: "Influence: let me ride",
    lines: [
      `${label(rider)} urges ${label(mount)} to accept it as a rider (Action).`,
      wait ? `A failed try: wait ${wait} more.` : `Hesitant: DC ${influenceDc(mount.actor.system?.abilities?.int?.value)}. Suggested check: ${INFLUENCE_SKILLS[influenceSkill(type)]}.`
    ],
    muted: wait ? [] : [select],
    flags: { tokenUuid: rider.uuid, mountId: mount.id },
    buttons: wait ? [{ action: "fp-inf-clear", label: "Allow anyway: clear the wait", icon: "fa-solid fa-unlock-keyhole", gm: true }] : [
      { action: "fp-inf-willing", label: "Willing", icon: "fa-solid fa-check", gm: true },
      { action: "fp-inf-no", label: "Unwilling", icon: "fa-solid fa-xmark", gm: true },
      { action: "fp-inf-check", label: "Hesitant: check", icon: "fa-solid fa-dice-d20", gm: true }
    ]
  });
}

const pair = async message => {
  const rider = await fromUuid(message.getFlag(MODULE_ID, "tokenUuid"));
  return { rider, mount: rider ? byId(rider, message.getFlag(MODULE_ID, "mountId")) : null };
};
const INF = ["fp-inf-willing", "fp-inf-no", "fp-inf-check"];

async function makeWilling(rider, mount, trained) {
  await mount.actor.setFlag(MODULE_ID, "willing", { [riderKey(rider)]: { trained } });
}

async function willing(rider, mount, trained) {
  await makeWilling(rider, mount, trained);
  await doMount(rider, mount, { control: trained ? "controlled" : "independent" });
}

/** GM: which check, which attitude, and whether the creature is Trained. */
async function askHesitant(mount) {
  const type = mount.actor.system?.details?.type?.value;
  const options = Object.entries(INFLUENCE_SKILLS).map(([k, v]) => `<option value="${k}"${k === influenceSkill(type) ? " selected" : ""}>${v}</option>`).join("");
  return foundry.applications.api.DialogV2.prompt({
    window: { title: "Influence check" },
    content: `<div class="fp-form"><label>Check <select name="skill">${options}</select></label>
      <label>Attitude <select name="attitude"><option value="indifferent">Indifferent</option><option value="friendly">Friendly (Advantage)</option><option value="hostile">Hostile (Disadvantage)</option></select></label>
      <label><input type="checkbox" name="trained"> Trained (can be controlled)</label></div>`,
    ok: { label: "Post the check", callback: (event, button) => ({
      skill: button.form.elements.skill.value, attitude: button.form.elements.attitude.value, trained: button.form.elements.trained.checked
    }) },
    rejectClose: false
  });
}

/** GM: post the Influence check card. */
export async function influenceCheck(rider, mount, { skill, attitude = "indifferent", trained = false } = {}) {
  const message = await postCheckCard(rider, {
    roll: { type: "skill", key: skill }, dc: influenceDc(mount.actor.system?.abilities?.int?.value), title: "Influence",
    reason: `Urging ${label(mount)} to accept a rider. On a failure: 24 hours before trying again.`,
    purpose: "influence", data: { mountId: mount.id, trained }
  });
  const mode = attitudeMode(attitude);
  if (mode) await setMode(message, mode);
  return message;
}

checkHandlers.influence = async (message, check) => {
  const rider = await fromUuid(check.tokenUuid);
  const mount = rider ? byId(rider, check.data?.mountId) : null;
  if (!mount) return;
  if (check.result?.success) return willing(rider, mount, !!check.data?.trained);
  const urged = { ...(mount.actor.getFlag(MODULE_ID, "urged") ?? {}), [riderKey(rider)]: (game.time?.worldTime ?? 0) + INFLUENCE_WAIT };
  await mount.actor.setFlag(MODULE_ID, "urged", urged);
  notifyOwners(rider, `${label(mount)} won't have it. Try again in 24 hours.`);
  await postCard({
    kind: "influencewait", whisper: gmIds(), title: "Influence failed",
    lines: [`${label(rider)} must wait 24 hours before urging ${label(mount)} again.`],
    flags: { tokenUuid: rider.uuid, mountId: mount.id },
    buttons: [{ action: "fp-inf-clear", label: "Allow anyway: clear the wait", icon: "fa-solid fa-unlock-keyhole", gm: true }]
  });
};

export function registerMountButtons(gmOnly) {
  handlers["fp-mount-yes"] = gmOnly(async m => {
    const { rider, mount } = await pair(m);
    if (mount && await doMount(rider, mount, { control: m.getFlag(MODULE_ID, "control") })) await markAllowed(m, ["fp-mount-yes", "fp-mount-no"], "GM: allowed");
  });
  handlers["fp-mount-no"] = gmOnly(async m => {
    const { rider, mount } = await pair(m);
    await markAllowed(m, ["fp-mount-yes", "fp-mount-no"], "Refused");
    if (rider) notifyOwners(rider, `The GM refused: you can't mount ${label(mount)}. You may use Influence.`);
  });
  handlers["fp-inf-willing"] = gmOnly(async m => {
    const { rider, mount } = await pair(m);
    if (!mount) return;
    const trained = await foundry.applications.api.DialogV2.confirm({ window: { title: "Willing" }, content: "<p>Is it Trained (the rider can control it)?</p>", rejectClose: false });
    await markAllowed(m, INF, "Willing");
    await willing(rider, mount, !!trained);
  });
  handlers["fp-inf-no"] = gmOnly(async m => {
    const { rider, mount } = await pair(m);
    await markAllowed(m, INF, "Unwilling");
    if (rider) notifyOwners(rider, `${label(mount)} refuses.`);
  });
  handlers["fp-inf-check"] = gmOnly(async m => {
    const { rider, mount } = await pair(m);
    if (!mount) return;
    const choice = await askHesitant(mount);
    if (!choice) return;
    await markAllowed(m, INF, "Hesitant");
    await influenceCheck(rider, mount, choice);
  });
  handlers["fp-inf-clear"] = gmOnly(async m => {
    const { rider, mount } = await pair(m);
    if (!mount) return;
    const urged = { ...(mount.actor.getFlag(MODULE_ID, "urged") ?? {}) };
    delete urged[riderKey(rider)];
    await mount.actor.unsetFlag(MODULE_ID, "urged");
    await mount.actor.setFlag(MODULE_ID, "urged", urged);
    record("override", { token: rider.uuid, who: game.user.name, what: "Influence wait cleared" });
    await markAllowed(m, ["fp-inf-clear"], "GM: allowed. They may try again.");
  });
  handlers["fp-saddle-anyway"] = gmOnly(async m => {
    const rider = await fromUuid(m.getFlag(MODULE_ID, "tokenUuid"));
    if (rider) await askToStayOn(rider, m.getFlag(MODULE_ID, "reason") ?? "", { anyway: true });
    await markAllowed(m, ["fp-saddle-anyway"], "GM: save asked");
  });
  handlers["fp-dismount-pick"] = async m => {
    const rider = await fromUuid(m.getFlag(MODULE_ID, "tokenUuid"));
    if (rider) await dismountNow(rider);
  };
}

/** After "Dismount here": the mount has arrived; the rider's player clicks a space. */
export async function postDismountCard(rider) {
  return postCard({
    kind: "dismount", whisper: [...gmIds(), ...ownerIds(rider)], title: "Dismount here",
    lines: [`${label(rider)}: choose a space within 5 ft.`],
    flags: { tokenUuid: rider.uuid },
    buttons: [{ action: "fp-dismount-pick", label: "Choose the space", icon: "fa-solid fa-arrow-down", owner: rider.uuid }]
  });
}

/* -------------------------------------------- */
/*  In the player's or GM's browser              */
/* -------------------------------------------- */

function send(msg) {
  if (sendToGM(msg) !== "sent") ui.notifications.warn("Flight Plan: no GM is online.");
}

async function choose(title, choices) {
  if (choices.length === 1) return choices[0][0];
  const options = choices.map(([v, text]) => `<option value="${esc(v)}">${esc(text)}</option>`).join("");
  return foundry.applications.api.DialogV2.prompt({
    window: { title }, content: `<div class="fp-form"><label><select name="v">${options}</select></label></div>`,
    ok: { label: title, callback: (event, button) => button.form.elements.v.value }, rejectClose: false
  });
}

/** Which mount, and Controlled or Independent. */
export async function askMount(rider, candidates) {
  const mountId = await choose("Mount", candidates.map(m => [m.id, label(m)]));
  if (!mountId) return null;
  const mount = byId(rider, mountId);
  const trained = accepts(mount, rider)?.trained || game.user.isGM && !accepts(mount, rider);
  const control = trained && !ridersOf(mount).length
    ? await choose("Mount", [["controlled", "Controlled (your turn, Dash, Disengage, Dodge)"], ["independent", "Independent (its own turn)"]])
    : "independent";
  return control ? { mount, control } : null;
}

export async function mountNow(rider) {
  const near = rideable(rider).filter(m => accepts(m, rider) || game.user.isGM);
  if (!near.length) return;
  const picked = await askMount(rider, near);
  if (!picked) return;
  let override = false;
  if (game.user.isGM) {
    const why = mountBlock(rider, picked.mount) ?? (accepts(picked.mount, rider) ? null : "Not marked as accepting a rider");
    if (why) {
      override = await foundry.applications.api.DialogV2.confirm({ window: { title: "Mount" }, content: `<p>${esc(why)}.</p><p>Allow anyway?</p>`, rejectClose: false });
      if (!override) return;
    }
  }
  send({ type: "mount", tokenUuid: rider.uuid, mountId: picked.mount.id, control: picked.control, override });
}

export async function influenceNow(rider) {
  const near = rideable(rider).filter(m => !accepts(m, rider));
  const mountId = near.length ? await choose("Influence", near.map(m => [m.id, label(m)])) : null;
  if (!mountId) return;
  send({ type: "influence", tokenUuid: rider.uuid, mountId });
  ui.notifications.info("Flight Plan: Influence uses your Action. The GM decides.");
}

export async function dismountNow(rider) {
  const mount = mountOf(rider);
  if (!mount) return;
  let override = false;
  const why = dismountBlock(rider);
  if (why) {
    if (!game.user.isGM) return ui.notifications.warn(`Flight Plan: can't dismount: ${why}.`);
    override = await foundry.applications.api.DialogV2.confirm({ window: { title: "Dismount" }, content: `<p>${esc(why)}.</p><p>Allow anyway?</p>`, rejectClose: false });
    if (!override) return;
  }
  const spot = await pickSpace(rider, `click where ${esc(label(rider))} gets off, within 5 ft (Esc: nearest free space).`);
  send({ type: "dismount", tokenUuid: rider.uuid, spot, override });
}

export const mountDashNow = (mount, action) => send({ type: "mountDash", tokenUuid: mount.uuid, action });

/** GM: mark "Accepts a rider". */
export async function openAcceptMenu(tokenDoc) {
  const f = tokenDoc.actor?.getFlag(MODULE_ID, "mount");
  const now = f?.accepts ? (f.trained ? "trained" : "untrained") : "no";
  const options = [["no", "Does not accept a rider"], ["trained", "Accepts a rider: Trained (can be controlled)"], ["untrained", "Accepts a rider: Untrained (independent only)"]]
    .map(([v, text]) => `<option value="${v}"${v === now ? " selected" : ""}>${text}</option>`).join("");
  const value = await foundry.applications.api.DialogV2.prompt({
    window: { title: `Rider: ${label(tokenDoc)}` }, content: `<div class="fp-form"><label><select name="v">${options}</select></label></div>`,
    ok: { label: "Save", callback: (event, button) => button.form.elements.v.value }, rejectClose: false
  });
  if (value) await setAccepts(tokenDoc, value);
}

export async function setAccepts(tokenDoc, value) {
  if (value === "no") await tokenDoc.actor.unsetFlag(MODULE_ID, "mount");
  else await tokenDoc.actor.setFlag(MODULE_ID, "mount", { accepts: true, trained: value === "trained" });
  record("mount.accepts", { token: tokenDoc.uuid, value });
}

/** Outside combat: Mount or Dismount on the token HUD, at no cost. */
export function onTokenHud(hud, html) {
  const t = hud.object?.document ?? hud.document;
  if (!mountsOn() || !t?.actor?.isOwner || activeCombat(t.parent)) return;
  const near = mountOf(t) ? [] : rideable(t).filter(m => accepts(m, t) || game.user.isGM);
  if (!mountOf(t) && !near.length) return;
  const root = html instanceof HTMLElement ? html : html[0];
  const column = root.querySelector(".col.left") ?? root;
  const b = document.createElement("button");
  b.type = "button";
  b.className = "control-icon";
  b.title = mountOf(t) ? "Dismount" : "Mount";
  b.innerHTML = `<i class="fa-solid ${mountOf(t) ? "fa-person-arrow-down-to-line" : "fa-horse"}"></i>`;
  b.addEventListener("click", ev => log().guard("hud.mount", async () => {
    ev.preventDefault();
    if (mountOf(t)) await dismountNow(t);
    else await mountNow(t);
  }));
  column.append(b);
}

/** What the bar says about a mounted creature. */
export function mountText(tokenDoc) {
  const mount = mountOf(tokenDoc);
  if (mount) return `Riding ${label(mount)}${controlOf(mount) === "independent" ? " (independent: it moves on its own turn)" : ""}`;
  const riders = ridersOf(tokenDoc);
  return riders.length ? `Ridden by ${riders.map(label).join(", ")}` : "";
}
