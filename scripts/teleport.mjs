/**
 * Teleporting (2024 PHB): range, sight and landing checks, no movement used, passengers.
 * dnd5e's Teleport activity does the move from its chat card; Flight Plan checks it. Teleports can also be
 * planned on the map. Uses of a feature (slots, charges) stay with dnd5e.
 */
import { spaceVerdict } from "./familiar-sight.mjs";
import { log } from "./diag.mjs";
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { postCard, markAllowed } from "./cards.mjs";
import { activeCombat, label, ledger, origin, remainingFor, spaceCenters, speedFor, tokenDistance, turnKey, updateLedger } from "./tokens.mjs";
import { costRefusal, listTeleports, matchTeleport, norm, placeRefusal, regionBlock, rings, teleportCostFeet } from "./teleport-core.mjs";
import { isHostile } from "./geometry.mjs";
import { canSee } from "./sight.mjs";
import { occupantAt } from "./spaces.mjs";
import { getOverride, countAs, setOverride } from "./override.mjs";
import { checkPath } from "./constraints.mjs";
import { activeEffects } from "./fear.mjs";
import { heldBy } from "./grapple.mjs";
import { brightAt } from "./surface.mjs";
import { castSource } from "./teleport-core.mjs";

export { castSource };

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const gmIds = () => ChatMessage.getWhisperRecipients("GM").map(u => u.id);
const ownerIds = t => game.users.filter(u => u.isGM || t.testUserPermission(u, "OWNER")).map(u => u.id);

export const SHACKLES = "Dimensional Shackles";

/** Passed with a creature Flight Plan teleports for someone else: not its movement, but still a teleport. */
export const TELEPORTED = { [MODULE_ID]: { skipNpcCheck: true, displaced: true, teleported: true } };

export function teleportOn() {
  try { return game.settings.get(MODULE_ID, "teleport") !== false; } catch { return false; }
}

const describe = i => ({
  name: i.name, type: i.type, description: i.system?.description?.value,
  range: Number(Array.from(i.system?.activities?.values?.() ?? []).find(a => Number(a.range?.value) > 0)?.range?.value) || null
});

export function teleportsOf(tokenDoc) {
  const actor = tokenDoc?.actor;
  if (!actor) return [];
  return listTeleports({ name: actor.name ?? tokenDoc.name, items: Array.from(actor.items ?? [], describe), effects: activeEffects(actor).map(e => e.name) });
}

const center = (tokenDoc, pos) => {
  const size = canvas.grid.size;
  return {
    x: pos.x + ((pos.width ?? tokenDoc._source.width ?? 1) * size) / 2,
    y: pos.y + ((pos.height ?? tokenDoc._source.height ?? 1) * size) / 2,
    elevation: pos.elevation ?? tokenDoc._source.elevation ?? 0
  };
};

/** Straight-line feet between two positions of a token, counting height. */
export function teleportFeet(tokenDoc, from, to) {
  const a = center(tokenDoc, from), b = center(tokenDoc, to);
  return Math.max(canvas.grid.measurePath([a, b]).distance, Math.abs(a.elevation - b.elevation));
}

function regionsAt(tokenDoc, from, to) {
  const inside = (r, pos) => { const p = spaceCenters(tokenDoc, pos)[0]; return !!r.polygonTree?.testPoint(p); };
  return Array.from(tokenDoc.parent?.regions ?? []).map(r => ({ name: r.name, from: inside(r, from), to: inside(r, to),
    antimagic: Array.from(r.behaviors ?? []).some(b => b.type === "dnd5e.antimagic" && !b.disabled) }));
}

/** The square this position covers was in this turn's movement. */
const visited = (tokenDoc, to) => [...(tokenDoc.movementHistory ?? []), tokenDoc._source]
  .some(s => Math.abs(s.x - to.x) < 1 && Math.abs(s.y - to.y) < 1);

/** Creatures within `within` ft of the start holding the teleporter's map (Portal Jump). */
function holderNear(tokenDoc, from, to, rule) {
  return Array.from(tokenDoc.parent?.tokens ?? []).some(h => h.id !== tokenDoc.id && h.actor
    && (rule.effects.some(n => activeEffects(h.actor).some(e => norm(e.name) === norm(n)))
      || Array.from(h.actor.items ?? []).some(i => norm(i.name) === norm(rule.item)))
    && tokenDistance(tokenDoc, h, { posA: from }) <= rule.within
    && tokenDistance(h, tokenDoc, { posB: to }) <= rule.land);
}

/** A Bloodied enemy within `within` ft of the start with the landing square within 5 ft of it (Bloodthirst). */
function besideNear(tokenDoc, from, to, rule) {
  return Array.from(tokenDoc.parent?.tokens ?? []).some(e => {
    const hp = e.actor?.system?.attributes?.hp;
    return e.id !== tokenDoc.id && hp && isHostile(tokenDoc.disposition, e.disposition) && hp.value > 0 && hp.value <= (hp.effectiveMax ?? hp.max) / 2
      && tokenDistance(tokenDoc, e, { posA: from }) <= rule.within && tokenDistance(e, tokenDoc, { posB: to }) <= rule.land;
  });
}

/** Movement cost and once-a-turn rules, and where the landing space may be (05e 28.2a). */
function featureProblem(tokenDoc, from, to, trait) {
  if (!trait) return null;
  if (trait.cost || trait.oncePerTurn) {
    const usedTurn = tokenDoc.getFlag?.(MODULE_ID, "teleportUsed")?.[trait.id] === turnKey();
    const why = activeCombat(tokenDoc.parent) ? costRefusal(trait, {
      speed: speedFor(tokenDoc.actor, ["walk"]), left: remainingFor(tokenDoc, ["walk"]), usedTurn }) : null;
    if (why) return { kind: "cost", why };
  }
  const why = placeRefusal(trait, {
    feet: teleportFeet(tokenDoc, from, to), visited: !!trait.toVisited && visited(tokenDoc, to),
    holderNear: !!trait.toHolder && holderNear(tokenDoc, from, to, trait.toHolder),
    besideNear: !!trait.beside && besideNear(tokenDoc, from, to, trait.beside)
  });
  return why ? { kind: "place", why } : null;
}

export const shackled = actor => activeEffects(actor).some(e => norm(e.name) === norm(SHACKLES));

/**
 * Why this teleport is not allowed, or null.
 * @param {object|null} trait  from teleportsOf; null: only the checks that apply to every teleport
 * @returns {{why:string, kind:string}|null}
 */
export function teleportProblem(tokenDoc, from, to, trait = null, { range = null } = {}) {
  if (!teleportOn()) return null;
  const actor = tokenDoc.actor;
  const name = trait?.name ?? "Teleport";
  if (shackled(actor)) return { kind: "shackles", why: `${SHACKLES}: can't teleport` };
  const max = range ?? trait?.range ?? null;
  const feet = teleportFeet(tokenDoc, from, to);
  const mapped = trait?.toHolder && holderNear(tokenDoc, from, to, trait.toHolder);
  if (max && feet > max + 1e-6 && !mapped) return { kind: "range", why: `${name} ${Math.round(feet)} ft: range ${max} ft` };
  const feature = featureProblem(tokenDoc, from, to, trait);
  if (feature) return feature;
  const region = regionBlock(regionsAt(tokenDoc, from, to));
  if (region) return { kind: "region", why: `${name}: blocked by ${region}` };
  if (trait?.sight && canSee(tokenDoc, tokenDoc, { from, to, unhidden: true }) === false
    && !(trait.id === "misty-step" && spaceVerdict(tokenDoc, to, { from, spell: trait.name }).ok)) {
    return { kind: "sight", why: `${name}: you must see the destination` };
  }
  if (trait?.dim && !Array.from(actor?.items ?? []).some(i => norm(i.name) === norm(trait.dim))
    && [from, to].some(p => brightAt(spaceCenters(tokenDoc, p)[0]))) {
    return { kind: "dim", why: `${name}: start and end in Dim Light or Darkness` };
  }
  const other = occupantAt(tokenDoc, to);
  // A player is not told about a creature their own creature can't see.
  if (other && (game.user.isGM || canSee(tokenDoc, other) !== false)) {
    return trait?.occupied === "fail"
      ? { kind: "fail", why: `${name} into an occupied space fails: 4d6 Force damage to each creature teleporting` }
      : { kind: "occupied", why: "That space is occupied: pick another" };
  }
  return null;
}

/** The first teleport step in a priced path that is not allowed: {index, why} or null. */
export function teleportViolation(tokenDoc, steps, plans) {
  for (let i = 1; i < steps.length; i++) {
    const plan = plans[i];
    if (!plan) continue;
    const trait = teleportsOf(tokenDoc).find(t => t.id === plan.id) ?? null;
    const problem = teleportProblem(tokenDoc, steps[i - 1], steps[i], trait, { range: plan?.range ?? null });
    if (problem) return { index: i, why: problem.why };
  }
  return null;
}

/* -------------------------------------------- */
/*  Passengers                                   */
/* -------------------------------------------- */

/** Creatures this teleport could bring, measured from where the teleporter starts. */
export function eligible(tokenDoc, trait, from) {
  const p = trait?.passengers;
  if (!p) return [];
  const held = p.grappled ? new Set(heldBy(tokenDoc).filter(h => h.hold.kind === "grappled").map(h => h.token.id)) : null;
  return Array.from(tokenDoc.parent.tokens).filter(t => t.id !== tokenDoc.id && t.actor && !t.hidden
    && (held ? held.has(t.id) : tokenDistance(tokenDoc, t, { posA: from }) <= p.within));
}

const posOf = (tokenDoc, spot) => ({ ...origin(tokenDoc), x: spot.x, y: spot.y, elevation: spot.elevation });

/** May this passenger land here? Unoccupied and within reach of the destination. */
export function landingOk(tokenDoc, passenger, spot, to, land) {
  const pos = posOf(passenger, spot);
  return !occupantAt(passenger, pos) && tokenDistance(tokenDoc, passenger, { posA: { ...origin(tokenDoc), ...to }, posB: pos }) <= land
    && !teleportProblem(passenger, origin(passenger), pos, null);
}

/** The nearest unoccupied landing space, or null. */
export function freeSpot(tokenDoc, passenger, to, land) {
  const size = canvas.grid.size;
  const reach = Math.ceil(land / canvas.grid.distance) + Math.max(tokenDoc._source.width ?? 1, passenger._source.width ?? 1);
  const elevation = to.elevation ?? tokenDoc._source.elevation ?? 0;
  for (const { dx, dy } of rings(reach)) {
    const spot = { x: to.x + dx * size, y: to.y + dy * size, elevation };
    if (landingOk(tokenDoc, passenger, spot, to, land)) return spot;
  }
  return null;
}

/** Move a creature by teleport: no movement used, no Opportunity Attack. GM side. */
export async function blink(tokenDoc, spot, options = TELEPORTED) {
  const point = { ...origin(tokenDoc), x: spot.x, y: spot.y, elevation: spot.elevation ?? tokenDoc._source.elevation, action: "blink" };
  const done = await tokenDoc.move([point], { autoRotate: false, constrainOptions: { ignoreWalls: true, ignoreCost: true }, ...options });
  const id = tokenDoc.movement?.id;
  if (done && activeCombat(tokenDoc.parent)) await countAs(tokenDoc, id, 0);
  record("teleport.move", { token: tokenDoc.uuid, to: { x: point.x, y: point.y, elevation: point.elevation }, done: !!done });
  return done;
}

/** Bring one passenger to a chosen space, or the nearest free one. GM side. */
export async function bring(tokenDoc, trait, passenger, to, spot = null) {
  const land = trait.passengers.land;
  let at = spot ? { ...spot, elevation: spot.elevation ?? to.elevation ?? 0 } : null;
  if (at && !landingOk(tokenDoc, passenger, at, to, land)) {
    ui.notifications.warn(`Flight Plan: that space is taken or farther than ${land} ft. Using the nearest free space.`);
    at = null;
  }
  at ??= freeSpot(tokenDoc, passenger, to, land);
  if (!at) {
    ui.notifications.warn(`Flight Plan: no free space within ${land} ft for ${label(passenger)}.`);
    return false;
  }
  return blink(passenger, at);
}

/** One click on the map. Resolves to the snapped top-left corner for the token, or null on Escape or right-click. */
export function pickSpace(tokenDoc, prompt) {
  ui.notifications.info(`Flight Plan: ${prompt} Esc cancels.`);
  const view = canvas.app.view;
  return new Promise(resolve => {
    const finish = spot => {
      window.removeEventListener("pointerdown", down, true);
      document.removeEventListener("keydown", key, true);
      resolve(spot);
    };
    const down = ev => {
      if (ev.target !== view) return;
      ev.preventDefault(); ev.stopPropagation();
      if (ev.button !== 0) return finish(null);
      try { finish(snapped(tokenDoc, ev)); } catch (err) { log().error("pick space", err); finish(null); }
    };
    const key = ev => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); finish(null); } };
    window.addEventListener("pointerdown", down, true);
    document.addEventListener("keydown", key, true);
  });
}

function snapped(tokenDoc, ev) {
  const p = canvas.canvasCoordinatesFromClient({ x: ev.clientX, y: ev.clientY });
  const size = canvas.grid.size;
  const topLeft = { x: p.x - (tokenDoc.width * size) / 2, y: p.y - (tokenDoc.height * size) / 2 };
  const s = tokenDoc.object?.getSnappedPosition?.(topLeft) ?? topLeft;
  return { x: Math.round(s.x), y: Math.round(s.y) };
}

/* -------------------------------------------- */
/*  After a teleport                             */
/* -------------------------------------------- */

/** GM side: notes and the passenger card after a teleport. msg = {tokenUuid, traitId, start, to, bring?} */
export async function onTeleported(msg) {
  const t = await fromUuid(msg.tokenUuid);
  const user = game.users.get(msg.from);
  if (!t || !teleportOn() || (user && !user.isGM && !t.testUserPermission(user, "OWNER"))) return;
  const trait = teleportsOf(t).find(x => x.id === msg.traitId);
  if (!trait) return;
  if ((trait.cost || trait.oncePerTurn) && activeCombat(t.parent)) {
    const feet = teleportCostFeet(trait, speedFor(t.actor, ["walk"]));
    if (feet) await updateLedger(t, { extra: feet, note: `${trait.name} (${feet} ft)` });
    if (trait.oncePerTurn) await t.setFlag(MODULE_ID, "teleportUsed", { [trait.id]: turnKey() });
  }
  if (trait.smoke) {
    await postCard({
      kind: "smoke", whisper: gmIds(), title: "Cape of the Mountebank",
      lines: [`Smoke where ${label(t)} left: that space is Lightly Obscured until the end of ${label(t)}'s next turn.`],
      flags: { tokenUuid: t.uuid }
    });
  }
  if (!trait.passengers) return;
  // Planned passengers move now; otherwise the owner is asked.
  if (msg.bring) {
    const allowed = new Set(eligible(t, trait, msg.start).map(x => x.id));
    for (const p of msg.bring.slice(0, trait.passengers.max)) {
      const passenger = Array.from(t.parent.tokens).find(x => x.id === p.id);
      if (passenger && allowed.has(p.id)) await bring(t, trait, passenger, msg.to, Number.isFinite(p.x) ? p : null);
    }
    return;
  }
  const near = eligible(t, trait, msg.start);
  if (!near.length) return;
  await postCard({
    kind: "passengers", whisper: ownerIds(t), title: `${trait.name}: bring someone?`,
    lines: [`Willing creatures only, up to ${trait.passengers.max}. Each lands within ${trait.passengers.land} ft of ${label(t)}.`],
    flags: { tokenUuid: t.uuid, traitId: trait.id, to: msg.to, brought: [] },
    buttons: [
      ...near.map(p => ({ action: "fp-bring", label: `Bring ${label(p)}`, icon: "fa-solid fa-people-arrows", data: p.id, owner: t.uuid })),
      { action: "fp-bring-done", label: "Done", icon: "fa-solid fa-check", owner: t.uuid }
    ]
  });
}

/** The Bring button, in the clicker's browser: click the landing space, or Esc for the nearest free one. */
export async function bringButton(message, button) {
  const t = await fromUuid(message.getFlag(MODULE_ID, "tokenUuid"));
  const passenger = Array.from(t?.parent?.tokens ?? []).find(x => x.id === button.dataset.value);
  if (!t || !passenger) return;
  const spot = await pickSpace(passenger, `click where ${label(passenger)} lands (Esc: nearest free space).`);
  const msg = { type: "teleportBring", tokenUuid: t.uuid, messageId: message.id, passenger: passenger.id, spot };
  if (sendToGM(msg) !== "sent") ui.notifications.warn("Flight Plan: no GM is online to move them.");
}

export function bringDoneButton(message) {
  const msg = { type: "teleportBring", tokenUuid: message.getFlag(MODULE_ID, "tokenUuid"), messageId: message.id, done: true };
  if (sendToGM(msg) !== "sent") ui.notifications.warn("Flight Plan: no GM is online.");
}

export async function onBringMessage(msg) {
  const t = await fromUuid(msg.tokenUuid);
  const message = game.messages.get(msg.messageId);
  const user = game.users.get(msg.from);
  if (!t || !message || (user && !user.isGM && !t.testUserPermission(user, "OWNER"))) return;
  const actions = ["fp-bring", "fp-bring-done"];
  if (msg.done) return markAllowed(message, actions, "Done.");
  const trait = teleportsOf(t).find(x => x.id === message.getFlag(MODULE_ID, "traitId"));
  const passenger = Array.from(t.parent.tokens).find(x => x.id === msg.passenger);
  const brought = message.getFlag(MODULE_ID, "brought") ?? [];
  if (!trait?.passengers || !passenger || brought.includes(passenger.id) || brought.length >= trait.passengers.max) return;
  if (!await bring(t, trait, passenger, message.getFlag(MODULE_ID, "to"), msg.spot)) return;
  const now = [...brought, passenger.id];
  await message.setFlag(MODULE_ID, "brought", now);
  if (now.length >= trait.passengers.max) return markAllowed(message, actions, `Brought ${now.length}.`);
  const html = message.content.replace(new RegExp(`<button type="button" data-action="fp-bring" data-value="${passenger.id}"[\\s\\S]*?</button>`, "g"), "");
  await message.update({ content: html });
}

/* -------------------------------------------- */
/*  dnd5e's Teleport button                      */
/* -------------------------------------------- */

const last = plan => plan?.destination ?? plan?.waypoints?.at(-1) ?? null;

/** The teleporter's own plan among dnd5e's plans: the activity's actor. */
const ownPlan = (activity, plans) => plans?.find(p => p.token?.document?.actor?.uuid === activity?.actor?.uuid) ?? null;


const traitFor = (tokenDoc, activity) => matchTeleport(teleportsOf(tokenDoc),
  [castSource(activity)?.name, activity?.item?.name, activity?.name]);

/** Tokens dnd5e's Teleport button is moving right now, in this browser. */
const pending = new Set();
export const dnd5eTeleporting = tokenDoc => pending.has(tokenDoc.id);
function expect(plans) {
  try {
    for (const { token } of plans ?? []) {
      const id = token?.document?.id;
      if (!id) continue;
      pending.add(id);
      setTimeout(() => pending.delete(id), 10000).unref?.();
    }
  } catch (err) { log().error("teleport check", err); }
}

/** dnd5e.teleport: false stops the move. Must answer at once, so it does not use the async guard. */
export function onDnd5eTeleport(activity, plans) {
  const allow = checkDnd5eTeleport(activity, plans);
  if (allow) expect(plans);
  return allow;
}

function checkDnd5eTeleport(activity, plans) {
  try {
    if (!teleportOn()) return true;
    const own = ownPlan(activity, plans);
    const t = own?.token?.document;
    const to = last(own?.plan);
    if (!t || !to || !activeCombat(t.parent)) return true;
    if (getOverride(t)?.allow || getOverride(t)?.free) return true;
    const from = own.plan.origin ?? origin(t);
    const trait = traitFor(t, activity);
    let problem = teleportProblem(t, from, to, trait, { range: Number(activity?.teleport?.value) || null });
    const check = problem ? null : checkPath(t, [{ ...from }, { ...to }], { teleport: true });
    if (check?.stopBefore !== null && check?.stopBefore !== undefined) problem = { why: check.why };
    if (!problem) return true;
    ui.notifications.warn(`Flight Plan: ${problem.why}.`);
    sendToGM({ type: "teleportRefused", tokenUuid: t.uuid, why: problem.why });
    return false;
  } catch (err) {
    log().error("teleport check", err, { activity: activity?.uuid });
    return true;
  }
}

/** dnd5e.postTeleport, in the user's browser. */
export function onDnd5ePostTeleport(activity, results) {
  // Teleporting expends no movement.
  for (const r of results ?? []) {
    const doc = r.token?.document;
    pending.delete(doc?.id);
    if (doc && r.moved !== false) sendToGM({ type: "teleportCost", tokenUuid: doc.uuid, movementId: doc.movement?.id });
  }
  if (!teleportOn()) return;
  const own = ownPlan(activity, results);
  const t = own?.token?.document;
  const to = last(own?.plan);
  if (!t || own.moved === false || !to) return;
  const trait = traitFor(t, activity);
  if (!trait) return;
  if (!own.plan.origin) log().warn("teleport: the plan has no origin; passengers are measured from the destination", { plan: Object.keys(own.plan) });
  sendToGM({ type: "teleported", tokenUuid: t.uuid, traitId: trait.id, start: own.plan.origin ?? to, to: { x: to.x, y: to.y, elevation: to.elevation } });
}

export async function onTeleportCost(msg) {
  const t = await fromUuid(msg.tokenUuid);
  const user = game.users.get(msg.from);
  if (!t || (user && !user.isGM && !t.testUserPermission(user, "OWNER")) || !activeCombat(t.parent)) return;
  await countAs(t, msg.movementId, 0);
}

export async function onRefused(msg) {
  const t = await fromUuid(msg.tokenUuid);
  if (!t) return;
  await postCard({
    kind: "tprefused", whisper: gmIds(), title: "Teleport refused",
    lines: [`${label(t)}: ${msg.why}.`, "Allow: then press Teleport again."],
    flags: { tokenUuid: t.uuid },
    buttons: [{ action: "fp-tp-allow", label: "Allow anyway", icon: "fa-solid fa-unlock-keyhole", gm: true }]
  });
}

export async function allowTeleport(message) {
  const t = await fromUuid(message.getFlag(MODULE_ID, "tokenUuid"));
  if (!t) return;
  await setOverride(t, { allow: true }, { card: message.id });
  await markAllowed(message, ["fp-tp-allow"], "GM: allowed. Press Teleport again.");
}

/** GM bar: teleport any creature (Arrow of Transport, Wild Magic and the like). Provokes nothing. */
export async function openTeleportMenu(tokenDoc) {
  const spot = await pickSpace(tokenDoc, `click where ${esc(label(tokenDoc))} appears.`);
  if (!spot) return;
  const to = { ...spot, elevation: tokenDoc._source.elevation };
  const problem = teleportProblem(tokenDoc, origin(tokenDoc), to, null);
  if (problem) {
    const yes = await foundry.applications.api.DialogV2.confirm({
      window: { title: "Teleport" }, content: `<p>${esc(problem.why)}.</p><p>Teleport anyway?</p>`, rejectClose: false
    });
    if (!yes) return;
    record("override", { token: tokenDoc.uuid, who: game.user.name, what: `Teleport allowed: ${problem.why}` });
  }
  await blink(tokenDoc, to);
}
