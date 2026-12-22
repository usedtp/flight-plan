/**
 * Crossing walls (05 section 15). A wall on the map may be a wall, a cliff or a water's edge.
 * The GM says what is beyond; the answer is remembered on every wall of the chain, for each side.
 *   Wall flag:  flags.flight-plan.ground = { left: {type, feet}, right: {type, feet} }
 *   Token flag: flags.flight-plan.wallOnce = { "<wallId>_<side>": {type, feet} }  (this crossing only)
 */
import { log } from "./diag.mjs";
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { notifyOwners } from "./gm-messages.mjs";
import { postCard, markAllowed } from "./cards.mjs";
import { label, speeds } from "./tokens.mjs";
import { WATER_WALK } from "./movement-traits.mjs";
import { burrowsThrough, incorporeal, squeezesThrough } from "./book-moves-core.mjs";
import {
  answerOf, blockingWalls, chainOf, crossingsOf, GROUND, NEEDS_FEET, otherSide, sideName, walkWalls
} from "./walls-core.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const gm = () => ChatMessage.getWhisperRecipients("GM").map(u => u.id);

export function wallCrossingOn() {
  try { return game.settings.get(MODULE_ID, "wallCrossing") !== false; } catch { return false; }
}

const wallData = w => ({
  id: w.id, c: Array.from(w.c), move: w.move, door: w.door, ds: w.ds, dir: w.dir,
  levels: Array.from(w.levels ?? []), ground: w.getFlag?.(MODULE_ID, "ground") ?? null
});
export const sceneWalls = scene => Array.from(scene?.walls ?? [], wallData);

const centerOf = (tokenDoc, s) => {
  const size = canvas.grid.size;
  return {
    x: s.x + ((s.width ?? tokenDoc._source.width ?? 1) * size) / 2,
    y: s.y + ((s.height ?? tokenDoc._source.height ?? 1) * size) / 2
  };
};

const actionConfig = a => CONFIG.Token?.movement?.actions?.[a];
const teleports = a => a === "blink" || a === "displace" || a === "fall" || !!actionConfig(a)?.teleport;

/** A one-way wall: does Foundry stop this step? */
function stops(a, b) {
  try { return !!CONFIG.Canvas.polygonBackends.move.testCollision(a, b, { type: "move", mode: "any" }); } catch { return true; }
}

/** Passes every wall with the wall-crossing setting off too: Blade of Disaster, Incorporeal Movement. */
export const passesEveryWall = tokenDoc => /blade of disaster/i.test(tokenDoc?.name ?? "") || incorporeal(Array.from(tokenDoc?.actor?.items ?? [], i => i.name));

export function waterWalker(actor) {
  try { if (game.settings.get(MODULE_ID, "featureMoves") === false) return false; } catch { /* on */ }
  return Array.from(actor?.appliedEffects ?? actor?.effects ?? [])
    .some(e => !e.disabled && String(e.name).toLowerCase() === WATER_WALK.effect.toLowerCase());
}

/**
 * What a path crosses, and how far it may go.
 * Returns null when walls are left to Foundry: setting off, Free move, or nothing crossed.
 * @param {object[]} steps  every step of the path, steps[0] is the start
 * @param {object} [p]
 * @param {object|null} p.override  the GM override
 * @param {string|null} p.start     ground the path starts in (a move that stopped in water)
 */
export function analyzeWalls(tokenDoc, steps, { override = null, start = null } = {}) {
  if (!wallCrossingOn() || override?.free) return null;
  const all = sceneWalls(tokenDoc.parent);
  if (!all.length && !start) return null;
  const once = tokenDoc.getFlag?.(MODULE_ID, "wallOnce") ?? {};
  const level = tokenDoc._source?.level ?? null;
  const isJump = i => steps[i].action === "jump";
  const cache = new Map();
  const walls = i => {
    const action = steps[i].action ?? "walk";
    // A jump stops at any movement wall unless the GM says it can be passed.
    const restriction = action === "jump" ? "move" : actionConfig(action)?.walls === undefined ? "move" : actionConfig(action).walls;
    if (!cache.has(restriction)) cache.set(restriction, blockingWalls(all, { restriction, level }));
    return cache.get(restriction);
  };
  const names = Array.from(tokenDoc.actor?.items ?? [], i => i.name);
  const ghost = incorporeal(names), burrower = burrowsThrough(names), squeezer = squeezesThrough(names);
  // Incorporeal Movement: every wall, as Difficult Terrain. Earth Glide, Tunneler: earth or stone, while burrowing.
  // 0.81.0 Amorphous: a narrow gap, at no extra cost.
  const through = (i, x) => ghost ? { difficult: true }
    : burrower && steps[i].action === "burrow" && x.answer?.type === "stone" ? burrower
      : squeezer && x.answer?.type === "gap" ? squeezer : null;
  const crossings = crossingsOf(steps.map(s => centerOf(tokenDoc, s)), {
    walls,
    answer: (w, side) => answerOf(once[`${w.id}_${side}`]) ?? answerOf(w.ground?.[side]),
    skip: i => teleports(steps[i].action),
    oneWay: (w, a, b) => stops(a, b)
  });
  if (!crossings.size && !start) return null;
  return walkWalls(steps.length, crossings, { isJump, flies: i => steps[i].action === "fly", start, through });
}

/* -------------------------------------------- */
/*  Answers                                     */
/* -------------------------------------------- */

/** GM: store an answer for one side of a wall chain, or for this crossing only. */
export async function setAnswer(scene, wallId, side, answer, { remember = true, tokenDoc = null } = {}) {
  if (!game.user.isGM) return;
  const value = { type: answer.type, feet: NEEDS_FEET.has(answer.type) ? Number(answer.feet) || 0 : 0 };
  if (!remember && tokenDoc) {
    const once = tokenDoc.getFlag(MODULE_ID, "wallOnce") ?? {};
    await tokenDoc.setFlag(MODULE_ID, "wallOnce", { ...once, [`${wallId}_${side}`]: value });
  } else {
    const chain = chainOf(sceneWalls(scene), wallId);
    const pieces = chain.length ? chain : [{ id: wallId, flipped: false }];
    await scene.updateEmbeddedDocuments("Wall", pieces.map(p => ({
      _id: p.id, [`flags.${MODULE_ID}.ground.${p.flipped ? otherSide(side) : side}`]: value
    })));
  }
  record("wall.answer", { scene: scene.id, wall: wallId, side, ...value, remember });
}

/** GM: forget one side of a chain. */
export async function forgetAnswer(scene, wallId, side) {
  const chain = chainOf(sceneWalls(scene), wallId);
  const pieces = chain.length ? chain : [{ id: wallId, flipped: false }];
  await scene.updateEmbeddedDocuments("Wall", pieces.map(p => ({
    _id: p.id, [`flags.${MODULE_ID}.ground.${p.flipped ? otherSide(side) : side}`]: { type: null, feet: 0 }
  })));
  record("wall.forget", { scene: scene.id, wall: wallId, side });
}

export async function forgetAll(scene) {
  const marked = Array.from(scene.walls ?? []).filter(w => w.getFlag(MODULE_ID, "ground"));
  if (marked.length) {
    await scene.updateEmbeddedDocuments("Wall", marked.map(w => ({
      _id: w.id, [`flags.${MODULE_ID}.ground`]: { left: { type: null, feet: 0 }, right: { type: null, feet: 0 } }
    })));
  }
  record("wall.forgetAll", { scene: scene.id, walls: marked.length });
}

/** After a move: spend the "this crossing only" answers that were used. */
export async function consumeOnce(tokenDoc, passes) {
  const once = tokenDoc.getFlag(MODULE_ID, "wallOnce");
  if (!once) return;
  const used = new Set(passes.map(p => `${p.wallId}_${p.side}`));
  const rest = Object.fromEntries(Object.entries(once).filter(([k]) => !used.has(k)));
  if (Object.keys(rest).length === Object.keys(once).length) return;
  await tokenDoc.unsetFlag(MODULE_ID, "wallOnce");
  if (Object.keys(rest).length) await tokenDoc.setFlag(MODULE_ID, "wallOnce", rest);
}

/** The answered chains on a scene, one entry per chain and side. */
export function answeredChains(scene) {
  const walls = sceneWalls(scene);
  const seen = new Set();
  const out = [];
  for (const w of walls) {
    for (const side of ["left", "right"]) {
      const answer = answerOf(w.ground?.[side]);
      if (!answer || seen.has(`${w.id}_${side}`)) continue;
      const chain = chainOf(walls, w.id);
      for (const p of chain.length ? chain : [{ id: w.id, flipped: false }]) seen.add(`${p.id}_${p.flipped ? otherSide(side) : side}`);
      out.push({ wallId: w.id, side, answer, pieces: chain.length || 1, from: sideName(w.c, side) });
    }
  }
  return out;
}

export const answerText = a => (NEEDS_FEET.has(a.type) ? GROUND[a.type].replace("N", a.feet) : GROUND[a.type]);

/* -------------------------------------------- */
/*  The GM's windows                            */
/* -------------------------------------------- */

const open = new Set();
let marker = null;

/** Draw over the wall being asked about. */
function highlight(wall) {
  clearHighlight();
  if (!canvas?.ready || !wall) return;
  marker = new PIXI.Graphics();
  const [x0, y0, x1, y1] = wall.c;
  marker.lineStyle({ width: 10, color: 0xf0ad4e, alpha: 0.9 });
  marker.moveTo(x0, y0); marker.lineTo(x1, y1);
  (canvas.interface ?? canvas.stage).addChild(marker);
}

function clearHighlight() {
  if (marker && !marker.destroyed) marker.destroy();
  marker = null;
}

/** GM: what is beyond this wall? */
export async function openWallWindow(tokenDoc, wallId, side, { scene = tokenDoc?.parent } = {}) {
  if (!game.user.isGM) return;
  const wall = scene.walls.get(wallId);
  if (!wall) return ui.notifications.warn("Flight Plan: that wall is gone.");
  const k = `${wallId}_${side}`;
  if (open.has(k)) return;
  open.add(k);
  const current = answerOf(wall.getFlag(MODULE_ID, "ground")?.[side]);
  const options = Object.entries(GROUND)
    .map(([v, text]) => `<option value="${v}"${current?.type === v ? " selected" : ""}>${esc(text)}</option>`).join("");
  const content = `<div class="fp-form">
    <p>${tokenDoc ? `<b>${esc(label(tokenDoc))}</b> reaches a wall` : "A wall"} from the <b>${sideName(Array.from(wall.c), side)}</b> side (highlighted on the map). What is beyond?</p>
    <label>Beyond <select name="type">${options}</select></label>
    <label>N ft (Climb or Drop only) <input type="number" name="feet" min="5" step="5" value="${current?.feet || 10}"></label>
    ${tokenDoc ? `<label class="fp-report-row"><input type="checkbox" name="remember" checked> Remember for this wall chain</label>` : ""}</div>`;
  try {
    highlight(wall);
    const result = await foundry.applications.api.DialogV2.prompt({
      window: { title: "What is beyond the wall?" },
      content,
      ok: {
        label: "Answer",
        callback: (event, button) => {
          const f = button.form.elements;
          return { type: f.type.value, feet: Number(f.feet.value) || 0, remember: f.remember?.checked ?? true };
        }
      },
      rejectClose: false
    });
    if (!result) return;
    if (NEEDS_FEET.has(result.type) && result.feet <= 0) return ui.notifications.warn("Flight Plan: enter how many feet.");
    await setAnswer(scene, wallId, side, result, { remember: result.remember, tokenDoc });
  } finally {
    clearHighlight();
    open.delete(k);
  }
}

/** GM: Override menu, Wall answers. */
export async function openWallAnswers(scene) {
  if (!game.user.isGM) return;
  const list = answeredChains(scene);
  if (!list.length) return ui.notifications.info("Flight Plan: no wall answers on this scene.");
  const rows = list.map((e, i) =>
    `<option value="${i}">${i + 1}. ${esc(answerText(e.answer))}, from the ${e.from} side (${e.pieces} wall${e.pieces > 1 ? "s" : ""})</option>`).join("");
  const pick = action => (event, button) => ({ action, index: Number(button.form.elements.entry.value) });
  const result = await foundry.applications.api.DialogV2.wait({
    window: { title: "Wall answers" },
    content: `<div class="fp-form"><label>Answered wall chains <select name="entry">${rows}</select></label></div>`,
    buttons: [
      { action: "change", label: "Change", default: true, callback: pick("change") },
      { action: "forget", label: "Forget", callback: pick("forget") },
      { action: "all", label: "Forget all on this scene", callback: pick("all") }
    ],
    rejectClose: false
  });
  if (!result?.action) return;
  const entry = list[result.index];
  if (result.action === "all") return forgetAll(scene);
  if (result.action === "forget") return forgetAnswer(scene, entry.wallId, entry.side);
  return openWallWindow(null, entry.wallId, entry.side, { scene });
}

/* -------------------------------------------- */
/*  A player asks                               */
/* -------------------------------------------- */

/** Bar: "Ask GM what is beyond", or the GM's own window. */
export function askBeyond(tokenDoc, ask) {
  if (!ask) return;
  if (game.user.isGM) return openWallWindow(tokenDoc, ask.wallId, ask.side);
  const outcome = sendToGM({ type: "wallAsk", tokenUuid: tokenDoc.uuid, wallId: ask.wallId, side: ask.side });
  if (outcome === "sent") ui.notifications.info("Request sent to the GM.");
  else ui.notifications.warn("No GM is online. Ask again when the GM is back.");
  return outcome;
}

/** GM side: post the request card. */
export async function onWallAsk(msg) {
  const tokenDoc = await fromUuid(msg.tokenUuid);
  const user = game.users.get(msg.from);
  if (!tokenDoc || (user && !user.isGM && !tokenDoc.testUserPermission(user, "OWNER"))) return;
  const wall = tokenDoc.parent.walls.get(msg.wallId);
  if (!wall) return log().warn("wall ask: wall not found", { wall: msg.wallId });
  return postCard({
    kind: "wallask",
    whisper: gm(),
    title: "What is beyond the wall?",
    lines: [`${label(tokenDoc)} asks what is beyond a wall, from the ${sideName(Array.from(wall.c), msg.side)} side.`, user ? `Sent by ${user.name}.` : ""].filter(Boolean),
    flags: { tokenUuid: tokenDoc.uuid, wallId: msg.wallId, side: msg.side },
    buttons: [{ action: "fp-wall-answer", label: "Answer", icon: "fa-solid fa-dungeon", gm: true }]
  });
}

export async function answerCard(message) {
  const tokenDoc = await fromUuid(message.getFlag(MODULE_ID, "tokenUuid"));
  if (!tokenDoc) return;
  const wallId = message.getFlag(MODULE_ID, "wallId"), side = message.getFlag(MODULE_ID, "side");
  await openWallWindow(tokenDoc, wallId, side);
  const wall = tokenDoc.parent.walls.get(wallId);
  const answer = answerOf(tokenDoc.getFlag(MODULE_ID, "wallOnce")?.[`${wallId}_${side}`]) ?? answerOf(wall?.getFlag(MODULE_ID, "ground")?.[side]);
  if (!answer) return;
  await markAllowed(message, ["fp-wall-answer"], `GM: ${answerText(answer)}`);
  notifyOwners(tokenDoc, "The GM answered what is beyond the wall. Your path is updated.");
}

/** A Climb Speed, from the sheet or an effect such as Spider Climb. */
export const hasClimbSpeed = actor => (Number(speeds(actor).climb) || 0) > 0;
