/**
 * Forced movement (2024 PHB): push, pull, move in a direction, swap places. It uses no movement and never
 * provokes an Opportunity Attack (the token moves with the "displace" action). dnd5e handles falling.
 * Public: game.modules.get("flight-plan").api.forcedMove(token, { from, feet, direction })
 */
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { postCard, markAllowed } from "./cards.mjs";
import { clipPath, forcedPath, overlaps, PRESETS, presetRefusal, reducePath, standAsOne } from "./hold-core.mjs";
import { activeCombat, gridFeet, label, origin, remainingFor, tokenDistance, updateLedger } from "./tokens.mjs";
import { markReaction, reactionUsed } from "./reaction.mjs";
import { cantReact } from "./blocks.mjs";
import { DIRECTIONS } from "./movement-core.mjs";
import { barrierCut } from "./spell-areas.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const norm = s => String(s ?? "").trim().toLowerCase();
const owners = tokenDoc => game.users.filter(u => u.isGM || tokenDoc.testUserPermission(u, "OWNER")).map(u => u.id);

/** Passed with a move Flight Plan makes for a creature that isn't using its own movement. */
export const NOT_ITS_MOVE = { [MODULE_ID]: { skipNpcCheck: true, displaced: true } };

/** A token's footprint in grid squares at a position (default: where it is). */
export function footprint(tokenDoc, pos = null) {
  const at = pos ?? origin(tokenDoc);
  const size = canvas.grid.size;
  return { x: at.x / size, y: at.y / size, w: tokenDoc._source.width ?? 1, h: tokenDoc._source.height ?? 1 };
}

/** The creature standing where this footprint would be, or null. */
export function creatureAt(tokenDoc, spot, ignore = []) {
  const elevation = tokenDoc._source.elevation ?? 0;
  return Array.from(tokenDoc.parent.tokens).find(t => t.id !== tokenDoc.id && !ignore.includes(t.id) && t.actor && !t.hidden
    && !t.actor.statuses?.has("dead")
    && Math.abs((t._source.elevation ?? 0) - elevation) < canvas.grid.distance
    && overlaps(footprint(t), spot)) ?? null;
}

/** Does a wall stand between the centres of two footprints? */
export function wallBetween(from, to) {
  const size = canvas.grid.size;
  const center = f => ({ x: (f.x + f.w / 2) * size, y: (f.y + f.h / 2) * size });
  try {
    return !!CONFIG.Canvas.polygonBackends.move.testCollision(center(from), center(to), { type: "move", mode: "any" });
  } catch { return false; }
}

const toPoint = (tokenDoc, spot) => {
  const size = canvas.grid.size;
  return { ...origin(tokenDoc), x: spot.x * size, y: spot.y * size };
};

/** The name of the spell wall between two footprints, or null (05e 28.3b). */
const spellWall = (tokenDoc, a, b) => barrierCut(tokenDoc, [toPoint(tokenDoc, a), toPoint(tokenDoc, b)])?.name ?? null;

/** Move a token without using its movement, one square at a time so reach and areas see the path. */
export async function displace(tokenDoc, spots, extra = {}, options = NOT_ITS_MOVE) {
  if (!spots.length) return false;
  const points = spots.map(s => ({ ...toPoint(tokenDoc, s), ...extra, action: "displace" }));
  return tokenDoc.move(points, { autoRotate: false, constrainOptions: { ignoreWalls: true, ignoreCost: true }, ...options });
}

function sourceFootprint(tokenDoc, from) {
  if (!from) return null;
  const doc = from.document ?? from;
  if (doc.documentName === "Token" || doc._source) return footprint(doc);
  const size = canvas.grid.size;
  return { x: doc.x / size, y: doc.y / size, w: 0, h: 0 };
}

const plateOf = actor => Array.from(actor?.items ?? []).some(i => norm(i.name) === "dwarven plate" && i.system?.equipped !== false);

/**
 * Push, pull or move a creature without using its movement.
 * @param {TokenDocument|Token} token
 * @param {object} o
 * @param {TokenDocument|{x:number,y:number}} [o.from]  the source (a token or a map point in pixels)
 * @param {number} o.feet
 * @param {string} [o.direction]  "away" (default), "toward", or a compass key such as "n" or "se"
 * @param {boolean} [o.prone]     also knock it Prone
 * @param {boolean} [o.ignore]    GM rule of cool: pass walls and creatures
 * @param {boolean} [o.noAsk]     don't offer Dwarven Plate
 * @returns {Promise<{moved:number, stoppedBy:string|null, pending?:boolean}|null>}
 */
export async function forcedMove(token, { from = null, feet, direction = "away", prone = false, ignore = false, noAsk = false, maxSize = null, smallerThanSource = false, label: name = "That" } = {}) {
  const tokenDoc = token?.document ?? token;
  if (!tokenDoc || !Number.isFinite(feet) || feet < 0 || (feet === 0 && !prone)) return null;
  const refusal = presetRefusal({ maxSize, smallerThanSource, label: name },
    { targetSize: tokenDoc.actor?.system?.traits?.size, userSize: (from?.document ?? from)?.actor?.system?.traits?.size });
  if (refusal) {
    ui.notifications.warn(`Flight Plan: ${refusal}.`);
    return null;
  }
  if (!game.user.isGM) {
    const doc = from?.document ?? from;
    sendToGM({ type: "forced", tokenUuid: tokenDoc.uuid, source: doc?.uuid ?? null, point: doc?.uuid ? null : doc, feet, direction, prone });
    return { moved: 0, stoppedBy: null, pending: true };
  }
  // Prone only: nothing moves.
  if (feet === 0) return runForced(tokenDoc, [footprint(tokenDoc)], { prone, ignore, feet });
  const source = sourceFootprint(tokenDoc, from);
  const squares = Math.floor(feet / canvas.grid.distance);
  const straight = forcedPath(footprint(tokenDoc), { mode: direction, source, squares, feet: gridFeet, budget: squares * canvas.grid.distance });

  // Stand as One (Tyro of the Gauntlet): a friend within 5 ft with a free Reaction may stop the move.
  const watchers = noAsk ? [] : standAsOneAllies(tokenDoc);
  if (watchers.length && activeCombat(tokenDoc.parent)) {
    await postCard({
      kind: "standone", whisper: [...new Set([...ChatMessage.getWhisperRecipients("GM").map(u => u.id), ...watchers.flatMap(t => owners(t))])],
      title: "Stand as One", lines: [`${label(tokenDoc)} is about to be moved ${feet} ft. Use your Reaction to stop it?`],
      flags: { tokenUuid: tokenDoc.uuid, forced: { path: straight, prone, ignore, feet } },
      buttons: watchers.flatMap(t => [
        { action: "fp-standone", label: `${label(t)}: Stop`, icon: "fa-solid fa-hand", data: `stop|${t.uuid}`, owner: t.uuid },
        { action: "fp-standone", label: `${label(t)}: Let it happen`, icon: "fa-solid fa-forward", data: `go|${t.uuid}`, owner: t.uuid }
      ])
    });
    return { moved: 0, stoppedBy: null, pending: true };
  }
  // Dwarven Plate (DMG): a Reaction reduces a move along the ground by up to 10 ft.
  if (!noAsk && plateOf(tokenDoc.actor) && !reactionUsed(tokenDoc) && !cantReact(tokenDoc) && activeCombat(tokenDoc.parent)) {
    await postCard({
      kind: "plate", whisper: owners(tokenDoc), title: "Dwarven Plate",
      lines: [`${label(tokenDoc)} is about to be moved ${feet} ft. Use your Reaction to reduce it?`],
      flags: { tokenUuid: tokenDoc.uuid, forced: { path: straight, prone, ignore, feet } },
      buttons: [10, 5, 0].map(n => ({ action: "fp-plate", label: n ? `Reduce ${n} ft` : "No", icon: "fa-solid fa-shield", data: String(n), owner: tokenDoc.uuid }))
    });
    return { moved: 0, stoppedBy: null, pending: true };
  }
  return runForced(tokenDoc, straight, { prone, ignore, feet });
}

/** Friends within 5 ft of the creature about to be moved who have Stand as One and a free Reaction. */
function standAsOneAllies(tokenDoc) {
  const near = Array.from(tokenDoc.parent?.tokens ?? []).filter(t => t.id !== tokenDoc.id && t.actor
    && Array.from(t.actor.items).some(i => i.name === "Stand as One")).map(t => ({
    token: t, name: t.name, items: ["Stand as One"], reactionUsed: reactionUsed(t) || !!cantReact(t),
    distance: tokenDistance(t, tokenDoc), friendly: t.disposition === tokenDoc.disposition
  }));
  const ok = new Set(standAsOne(near).map(o => o.name));
  return near.filter(o => ok.has(o.name)).map(o => o.token);
}

/** The answer on a Stand as One card (from the ally's owner or the GM). */
export async function answerStandOne(message, button) {
  const [answer, allyUuid] = String(button.dataset.value).split("|");
  const msg = { type: "standone", messageId: message.id, tokenUuid: allyUuid, answer };
  if (game.user.isGM) return onStandOneMessage(msg);
  if (sendToGM(msg) !== "sent") ui.notifications.warn("Flight Plan: no GM is online.");
}

const standAnswered = new Set();

export async function onStandOneMessage(msg) {
  const message = game.messages.get(msg.messageId);
  if (!message || standAnswered.has(message.id) || !message.content.includes('data-action="fp-standone"')) return;
  const ally = await fromUuid(msg.tokenUuid);
  const f = message.flags[MODULE_ID];
  const tokenDoc = await fromUuid(f.tokenUuid);
  const user = game.users.get(msg.from);
  if (!ally || !tokenDoc || (user && !user.isGM && !ally.testUserPermission(user, "OWNER"))) return;
  standAnswered.add(message.id);
  if (msg.answer === "stop") {
    await markReaction(ally, "Stand as One");
    await markAllowed(message, ["fp-standone"], `${label(ally)} stops the move.`);
    return { moved: 0, stoppedBy: "Stand as One" };
  }
  await markAllowed(message, ["fp-standone"], `${label(ally)} lets it happen.`);
  const { path, prone, ignore, feet } = f.forced;
  return runForced(tokenDoc, path, { prone, ignore, feet });
}

/** Set by features.mjs (mounts), so this file need not import it. */
export const afterForced = { fn: null };

async function runForced(tokenDoc, straight, { prone, ignore, feet }) {
  const { path, stoppedBy } = ignore ? { path: straight, stoppedBy: null }
    : clipPath(straight, (a, b) => wallBetween(a, b) ? "wall" : spellWall(tokenDoc, a, b) ?? (creatureAt(tokenDoc, b) ? "creature" : null));
  if (path.length > 1) await displace(tokenDoc, path.slice(1));
  // A ridden mount moved against its will: its riders save to stay on.
  if (path.length > 1) await afterForced.fn?.(tokenDoc);
  const moved = path.length > 1 ? gridFeet(path.at(-1).x - path[0].x, path.at(-1).y - path[0].y) : 0;
  if (prone && tokenDoc.actor && !tokenDoc.actor.statuses.has("prone")) await tokenDoc.actor.toggleStatusEffect("prone", { active: true });
  record("forced", { token: tokenDoc.uuid, asked: feet, moved, stoppedBy, prone });
  if (stoppedBy) ui.notifications.info(`Flight Plan: ${label(tokenDoc)} moved ${moved} ft and stopped at a ${stoppedBy}.`);
  return { moved, stoppedBy };
}

export async function onForcedMessage(msg) {
  const tokenDoc = await fromUuid(msg.tokenUuid);
  const user = game.users.get(msg.from);
  // Only the GM may move creatures; a module calling the API in a player's browser asks here.
  if (!tokenDoc) return;
  const from = msg.source ? await fromUuid(msg.source) : msg.point;
  if (user && !user.isGM) {
    await postCard({
      kind: "forcedask", whisper: ChatMessage.getWhisperRecipients("GM").map(u => u.id), title: "Forced movement",
      lines: [`${user.name} asks to move ${label(tokenDoc)} ${msg.feet} ft (${msg.direction}).`],
      flags: { tokenUuid: tokenDoc.uuid, ask: { source: msg.source, point: msg.point, feet: msg.feet, direction: msg.direction, prone: msg.prone } },
      buttons: [{ action: "fp-forced-yes", label: "Move it", icon: "fa-solid fa-check", gm: true }]
    });
    return;
  }
  return forcedMove(tokenDoc, { from, feet: msg.feet, direction: msg.direction, prone: msg.prone });
}

export async function allowForced(message) {
  const f = message.flags[MODULE_ID];
  const tokenDoc = await fromUuid(f.tokenUuid);
  if (!tokenDoc) return;
  await markAllowed(message, ["fp-forced-yes"], "GM: moved");
  const from = f.ask.source ? await fromUuid(f.ask.source) : f.ask.point;
  return forcedMove(tokenDoc, { ...f.ask, from });
}

/** The Dwarven Plate answer, from whoever owns the wearer. */
export async function answerPlate(message, button) {
  const msg = { type: "plate", messageId: message.id, reduce: Number(button.dataset.value) };
  if (game.user.isGM) return onPlateMessage(msg);
  if (sendToGM(msg) !== "sent") ui.notifications.warn("Flight Plan: no GM is online.");
}

const answered = new Set();

export async function onPlateMessage(msg) {
  const message = game.messages.get(msg.messageId);
  if (!message || answered.has(message.id) || !message.content.includes('data-action="fp-plate"')) return;
  answered.add(message.id);
  const f = message.flags[MODULE_ID];
  const tokenDoc = await fromUuid(f.tokenUuid);
  const user = game.users.get(msg.from);
  if (!tokenDoc || (user && !user.isGM && !tokenDoc.testUserPermission(user, "OWNER"))) return answered.delete(message.id);
  const reduce = [0, 5, 10].includes(msg.reduce) ? msg.reduce : 0;
  if (reduce) await markReaction(tokenDoc, "Dwarven Plate");
  await markAllowed(message, ["fp-plate"], reduce ? `Reduced by ${reduce} ft.` : "Not reduced.");
  const { path, prone, ignore, feet } = f.forced;
  return runForced(tokenDoc, reducePath(path, { asked: feet, reduce, feet: gridFeet }), { prone, ignore, feet });
}

/** Set by features.mjs (teleport.mjs imports this file through others). */
export const swapBlink = { fn: null };

/** Swap places (Bait and Switch). cost: the mover spends 5 ft of its own movement. */
export async function swapPlaces(mover, other, { cost = true, teleport = false } = {}) {
  // A teleporting swap (28.2b): both blink, at any distance, with no Opportunity Attack and no movement.
  if (teleport) {
    const a = { x: mover._source.x, y: mover._source.y, elevation: mover._source.elevation };
    const b = { x: other._source.x, y: other._source.y, elevation: other._source.elevation };
    await swapBlink.fn(mover, b);
    await swapBlink.fn(other, a);
    record("swap", { token: mover.uuid, other: other.uuid, teleport: true });
    return true;
  }
  if (tokenDistance(mover, other) > 5) return ui.notifications.warn("Flight Plan: they must be within 5 ft.");
  if (cost) {
    if (other.actor?.statuses?.has("incapacitated")) return ui.notifications.warn(`Flight Plan: ${label(other)} is Incapacitated.`);
    if (activeCombat(mover.parent) && remainingFor(mover, ["walk"]) < 5) {
      return ui.notifications.warn(`Flight Plan: ${label(mover)} needs 5 ft of movement left.`);
    }
  }
  const a = footprint(mover), b = footprint(other);
  const elevations = [mover._source.elevation, other._source.elevation];
  await displace(mover, [{ ...a, x: b.x, y: b.y }], { elevation: elevations[1] });
  await displace(other, [{ ...b, x: a.x, y: a.y }], { elevation: elevations[0] });
  if (cost && activeCombat(mover.parent)) await updateLedger(mover, { extra: 5, note: "Swap places (5 ft)" });
  record("swap", { token: mover.uuid, other: other.uuid, cost });
  return true;
}

const others = tokenDoc => Array.from(tokenDoc.parent.tokens).filter(t => t.id !== tokenDoc.id && t.actor);
const tokenOptions = (list, selected) => list.map(t => `<option value="${t.id}"${t.id === selected ? " selected" : ""}>${esc(t.name)}</option>`).join("");

/** GM bar: Forced move the selected creature. */
export async function openForcedMenu(tokenDoc) {
  const c = activeCombat(tokenDoc.parent);
  const list = others(tokenDoc);
  const dirs = Object.entries({ away: "Away from the source", toward: "Toward the source", ...DIRECTIONS })
    .map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("");
  const content = `<div class="fp-form">
    <label>Preset <select name="preset"><option value="">Custom</option>${PRESETS.map(p => `<option value="${p.id}">${esc(p.label)}</option>`).join("")}</select></label>
    <label>Source <select name="source">${tokenOptions(list, c?.combatant?.tokenId)}</select></label>
    <label>Custom or picked direction <select name="direction">${dirs}</select></label>
    <label>Custom feet <input type="number" name="feet" value="10" min="5" step="5"></label>
    <label>Or push out until farther than this from the source (ft, blank for none) <input type="number" name="out" min="0" step="5"></label>
    <label class="fp-report-row"><input type="checkbox" name="prone"> Also Prone</label>
    <label class="fp-report-row"><input type="checkbox" name="ignore"> Pass walls and creatures (GM)</label></div>`;
  const r = await foundry.applications.api.DialogV2.prompt({
    window: { title: `Forced move: ${label(tokenDoc)}` },
    content,
    ok: {
      label: "Move",
      callback: (event, button) => {
        const f = button.form.elements;
        return {
          preset: f.preset.value, source: f.source.value, direction: f.direction.value, feet: Number(f.feet.value) || 0,
          out: f.out.value === "" ? null : Number(f.out.value), prone: f.prone.checked, ignore: f.ignore.checked
        };
      }
    },
    rejectClose: false
  });
  if (!r) return;
  const from = list.find(t => t.id === r.source) ?? null;
  const preset = PRESETS.find(p => p.id === r.preset);
  // A preset that needs a direction takes the picked one.
  const direction = preset ? (["away", "toward"].includes(preset.mode) ? preset.mode : r.direction) : r.direction;
  let feet = preset?.feet ?? r.feet;
  if (r.out !== null && from) feet = Math.max(0, r.out + canvas.grid.distance - tokenDistance(from, tokenDoc));
  return usePreset(tokenDoc, preset, { from, direction, feet, prone: r.prone, ignore: r.ignore });
}

/** Run a forced move with a preset's rules: size limits, Prone, Restrained until the source's turn ends, a grapple. */
export async function usePreset(tokenDoc, preset, { from = null, direction: asked = "away", feet = preset?.feet ?? 0, prone = false, ignore = false, noAsk = false } = {}) {
  const direction = ["away", "toward"].includes(preset?.mode) ? preset.mode : asked;
  const result = await forcedMove(tokenDoc, { from, feet, direction, prone: prone || !!preset?.prone, ignore, noAsk, maxSize: preset?.maxSize, smallerThanSource: !!preset?.smallerThanSource, label: preset?.label });
  // Telekinesis and the like: Restrained until the end of the source's next turn. The GM lifts it then.
  if (result && !result.pending && preset?.restrain === "sourceEnd" && tokenDoc.actor && !tokenDoc.actor.statuses.has("restrained")) {
    await tokenDoc.actor.toggleStatusEffect("restrained", { active: true });
    ui.notifications.info(`Flight Plan: ${label(tokenDoc)} is Restrained until the end of ${from ? label(from) : "the caster"}'s next turn.`);
  }
  if (result && !result.pending && preset?.grapple && from && tokenDoc.actor && !tokenDoc.actor.statuses.has("grappled")) {
    // The hold is written with the effect, so the "who holds it" card is not asked.
    const status = CONFIG.statusEffects.find(x => x.id === "grappled");
    await tokenDoc.actor.createEmbeddedDocuments("ActiveEffect", [{
      name: status?.name ? game.i18n.localize(status.name) : "Grappled", img: status?.img, statuses: ["grappled"],
      flags: { [MODULE_ID]: { hold: { kind: "grappled", source: from.id, dc: preset.grapple.dc, range: 5, helper: false, skills: ["ath", "acr"] } } }
    }]);
  }
  return result;
}

/** GM bar: Swap the selected creature with another. */
export async function openSwapMenu(tokenDoc) {
  const near = others(tokenDoc).filter(t => tokenDistance(tokenDoc, t) <= 5);
  if (!near.length) return ui.notifications.warn("Flight Plan: no creature within 5 ft.");
  const content = `<div class="fp-form"><label>Swap with <select name="other">${tokenOptions(near)}</select></label>
    <label class="fp-report-row"><input type="checkbox" name="cost" checked> Costs 5 ft of movement (Bait and Switch)</label></div>`;
  const r = await foundry.applications.api.DialogV2.prompt({
    window: { title: `Swap places: ${label(tokenDoc)}` }, content,
    ok: { label: "Swap", callback: (event, button) => ({ other: button.form.elements.other.value, cost: button.form.elements.cost.checked }) },
    rejectClose: false
  });
  if (r) return swapPlaces(tokenDoc, near.find(t => t.id === r.other), { cost: r.cost });
}

