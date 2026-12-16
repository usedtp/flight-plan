/**
 * "Can't see it now" on the documents (05f 30.12, B67 30D): the creature the bar is about while it is out of sight, what
 * still reaches it, the square attacked, the roll and the GM's answer. The rules are unseen-core.mjs.
 */
import { log } from "./diag.mjs";
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { activeCombat, hostilesOf, tokenDistance } from "./tokens.mjs";
import { canSee } from "./sight.mjs";
import { postCard } from "./cards.mjs";
import { spellName } from "./spell-areas.mjs";
import { tokenOfActor } from "./spells.mjs";
import { turnFor } from "./turn-core.mjs";
import { releaseTargets, targetOnly } from "./fp-targets.mjs";
import { HEAR_SPELLS, hearOk, resolveUnseen, sightNeed, unseenChoices, unseenLine, unseenRollConfig } from "./unseen-core.mjs";

export const UNSEEN_LINE2 = "attack a square you choose, Disadvantage";
export const NPC_LINE2 = `can't see it: ${UNSEEN_LINE2}`;
const HIT_GOALS = ["attack", "baAttack"];
const SPELL_GOALS = ["spellDamage", "control", "debuff"];

const setting = (key, fallback) => { try { return game.settings.get(MODULE_ID, key) ?? fallback; } catch { return fallback; } };
const gmIds = () => ChatMessage.getWhisperRecipients("GM").map(u => u.id);
const ownerIds = t => [...new Set([...gmIds(), ...(game.users?.filter?.(u => t.testUserPermission?.(u, "OWNER")).map(u => u.id) ?? [])])];
const tokenIn = (t, id) => t?.parent?.tokens.get(id) ?? null;
const cellOf = at => `${Math.round(at.x / canvas.grid.size)},${Math.round(at.y / canvas.grid.size)}`;
const turnKey = () => { const c = activeCombat(); return c ? `${c.id}|${c.round}|${c.turn}` : ""; };

/* ---- the creature the bar is about ---- */

let focus = null; // {by: viewer token id, target: token id, turn}

export function setUnseen(by, target) { focus = { by, target, turn: turnKey() }; }
export function clearUnseen() { focus = null; }

/**
 * The focused creature this token can't see now, or null: {target, memory}. It ends with the turn, and when the
 * creature is seen again.
 */
export function focusedUnseen(t) {
  if (!focus || focus.by !== t?.id) return null;
  const target = tokenIn(t, focus.target);
  if (!target?.actor || focus.turn !== turnKey() || canSee(t, target) === true) { focus = null; return null; }
  const memory = t.actor?.getFlag(MODULE_ID, "seen")?.tokens?.[target.id] ?? null;
  return { target, memory };
}

/** The bar line under "You can still:". */
export function lineFor(seen) {
  const round = activeCombat()?.round ?? 0;
  return unseenLine({ name: seen.memory?.name ?? seen.target.name, round, lastRound: seen.memory?.round ?? round });
}

/** The first guess: the last seen square, else (an NPC) the creature's square. */
export function firstGuess(t, target) {
  const memory = t.actor?.getFlag(MODULE_ID, "seen")?.tokens?.[target.id];
  return cellOf(memory && Number.isFinite(memory.x) ? memory : target._source);
}

/* ---- what still reaches it ---- */

const plain = html => String(html ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
const hasAttack = item => Array.from(item?.system?.activities ?? []).some(a => a.type === "attack");

const insideSilence = (scene, t) => Array.from(scene?.regions ?? []).some(r => /^silence\b/i.test(spellName(r) ?? "") && t.testInsideRegion?.(r));

/** Can the caster hear the target, under the house rule. */
export function canHear(caster, target) {
  return hearOk({
    statuses: Array.from(target.actor?.statuses ?? []), rule: setting("unseenHearing", "notHidden"),
    inSilence: insideSilence(caster.parent, caster) || insideSilence(caster.parent, target)
  });
}

/** What a spell needs of an unseen target: see, hear or none. A spell with no attack roll needs sight unless it is heard. */
export function needOf(item) {
  if (HEAR_SPELLS.includes(item?.name)) return "hear";
  const need = sightNeed(plain(item?.system?.description?.value));
  return need === "none" && !hasAttack(item) ? "see" : need;
}

const itemNamed = (t, name) => Array.from(t.actor?.items ?? []).find(i => i.name === name);

/** The With row's weapons and spells that can be aimed at a square (no sight, not a heard spell). */
export const squareUses = (t, uses) => uses.filter(u => needOf(t.actor.items.get(u.id)) === "none");

/** The level 3 rows left for this scope ("single" or "aoe"): names filtered, lines said for the square attack. */
export function unseenRows(t, target, scope, rows) {
  const uses = rows.map(r => {
    const item = itemNamed(t, r.name);
    return { id: r.name, name: r.name, scope: scope === "aoe" ? "area" : "single", need: item?.type === "spell" ? needOf(item) : "see" };
  });
  const keep = unseenChoices(uses, { heard: canHear(t, target) })[scope === "aoe" ? "aoe" : "single"];
  return rows.filter(r => keep.includes(r.name)).map(r => {
    if (scope === "aoe") return r.name === "Faerie Fire" ? { ...r, line2: "outlined: it can't be Invisible" } : r;
    return needOf(itemNamed(t, r.name)) === "none" ? { ...r, line2: UNSEEN_LINE2 } : r;
  });
}

/** The level 2 choices with a row left: Single target and AoE only. rowsFor(choiceId) gives the usual level 3 rows. */
export function unseenLevel2(t, target, choices, rowsFor) {
  return choices.filter(c => (c.id === "single" || c.id === "aoe") && unseenRows(t, target, c.id, rowsFor(c.id)).length);
}

/** The goal list for an unseen creature: Hurt enemies and Hinder enemies, only the goals that still reach it. */
export function unseenTree(tree, t, target, level3For) {
  const keep = g => g.id === "attack" || g.id === "baAttack" || (SPELL_GOALS.includes(g.id)
    && ["single", "aoe"].some(scope => unseenRows(t, target, scope, level3For(g.id, scope)).length));
  const groups = tree.groups.filter(g => g.id === "hurt" || g.id === "hinder" || g.id === "used")
    .map(g => ({ ...g, goals: g.goals.filter(keep) })).filter(g => g.goals.length);
  return { ...tree, heading: "You can still:", groups };
}

/* ---- the square ---- */

/** How the picked goal attacks a square: {kind: "square"|"area"|"hear", item, range (feet)}, or null. */
export function aimOf(t, s) {
  if (!s?.unseen) return null;
  if (HIT_GOALS.includes(s.goal) && s.pick.use) {
    const item = t.actor.items.get(s.pick.use);
    return item ? { kind: "square", item, range: rangeOf(item) } : null;
  }
  if (!SPELL_GOALS.includes(s.goal) || !s.pick.card) return null;
  const item = itemNamed(t, s.pick.card);
  if (!item) return null;
  if (s.choice === "aoe") return { kind: "area", item, range: Number(item.system?.range?.value) || 0 };
  return { kind: needOf(item) === "hear" ? "hear" : "square", item, range: rangeOf(item) };
}

/** The farthest this item reaches in feet: its reach, or its long range. */
export function rangeOf(item) {
  const r = item?.system?.range ?? {};
  const long = Number(r.long) || Number(r.value) || 0;
  const reach = Number(r.reach) || 0;
  if (item?.type === "spell") return r.units === "touch" ? 5 : long || 5;
  return Math.max(reach, long) || 5;
}

/** Feet from the token's footprint, standing at `from`, to a square. */
function feetTo(t, from, col, row) {
  const size = canvas.grid.size;
  const x = Math.round(from.x / size), y = Math.round(from.y / size);
  const dx = Math.max(x - col, 0, col - (x + (t.width ?? 1) - 1));
  const dy = Math.max(y - row, 0, row - (y + (t.height ?? 1) - 1));
  return Math.max(dx, dy) * (canvas.grid.distance || 5);
}

/** The squares that can be picked, as lit squares; from: where the planned move ends. */
export function litForGuess(t, aim, from) {
  const size = canvas.grid.size;
  const out = [];
  const cols = Math.floor(canvas.dimensions.width / size), rows = Math.floor(canvas.dimensions.height / size);
  const n = Math.ceil(aim.range / (canvas.grid.distance || 5)) + Math.max(t.width ?? 1, t.height ?? 1);
  const cx = Math.round(from.x / size), cy = Math.round(from.y / size);
  for (let col = Math.max(0, cx - n); col <= Math.min(cols - 1, cx + n) && out.length < 2500; col++) {
    for (let row = Math.max(0, cy - n); row <= Math.min(rows - 1, cy + n) && out.length < 2500; row++) {
      const feet = feetTo(t, from, col, row);
      if (feet > 0 && feet <= aim.range) out.push({ x: col * size, y: row * size, shade: "lit", why: "attack here" });
    }
  }
  return out;
}

/** An area centred on a square, in the shape drawArea (aoe.mjs) draws. */
export function areaShown(item, t, guess) {
  const [col, row] = guess.split(",").map(Number);
  const template = item.system?.target?.template ?? {};
  const radius = (Number(template.size) || 5) / (canvas.grid.distance || 5);
  const centre = { x: col + 0.5, y: row + 0.5 };
  const squares = [];
  for (let x = Math.floor(centre.x - radius); x <= Math.ceil(centre.x + radius); x++) {
    for (let y = Math.floor(centre.y - radius); y <= Math.ceil(centre.y + radius); y++) {
      if (Math.hypot(x + 0.5 - centre.x, y + 0.5 - centre.y) <= radius) squares.push({ x, y });
    }
  }
  const self = item.system?.range?.units === "self";
  const size = canvas.grid.size;
  const from = { x: t._source.x / size + (t.width ?? 1) / 2, y: t._source.y / size + (t.height ?? 1) / 2 };
  const direction = (Math.atan2(centre.y - from.y, centre.x - from.x) * 180) / Math.PI;
  return {
    spell: { area: { type: template.type, size: Number(template.size) || 5, width: Number(template.width) || null } },
    shown: { squares, enemies: [], allies: [], stand: null, origin: self ? from : centre, direction }
  };
}

/** A click on the map while a square or an area centre is wanted. Returns true when it was taken. */
export function pickCell(s, p) {
  const aim = aimOf(s.tokenDoc, s);
  if (!aim || aim.kind === "hear") return false;
  const size = canvas.grid.size;
  const col = Math.floor(p.x / size), row = Math.floor(p.y / size);
  const from = s.legs.at(-1)?.waypoints.at(-1) ?? s.tokenDoc._source;
  const feet = feetTo(s.tokenDoc, from, col, row);
  if (feet > aim.range || (aim.kind === "square" && feet === 0)) return false;
  s.unseen.guess = `${col},${row}`;
  return true;
}

/* ---- the mark: set on Apply, used by the next attack roll ---- */

const marks = new Map(); // token id -> {turn, useId, name, guess}

/** Apply (the applier's browser): the next attack of this item with no target is at the square. Set before any await. */
export function markApply(s) {
  const aim = aimOf(s.tokenDoc, s);
  if (!aim || aim.kind !== "square") return null;
  const mark = { turn: turnKey(), useId: aim.item.id, name: aim.item.name, guess: s.unseen.guess };
  marks.set(s.tokenDoc.id, mark);
  return mark;
}

function markFor(t, item) {
  if (!t || !item) return null;
  const m = marks.get(t.id);
  if (m && m.turn === turnKey() && (m.useId === item.id || m.name === item.name)) return m;
  const step = turnFor(t, activeCombat()).steps.find(x => x.unseen && !x.rolled && (x.useId === item.id || x.card === item.name));
  return step ? { guess: step.unseen } : null;
}

const rolling = new Map(); // activity uuid -> mark, between the two roll hooks

export function onPreRollAttack(config) {
  const activity = config?.subject;
  const t = activity?.actor ? tokenOfActor(activity.actor) : null;
  const mark = !game.user.targets.size ? markFor(t, activity?.item) : null;
  if (!mark) { rolling.delete(activity?.uuid); return; }
  rolling.set(activity.uuid, { guess: mark.guess, token: t });
  Object.assign(config, unseenRollConfig(config));
}

export function onRollAttack(rolls, data) {
  const activity = data?.subject;
  const at = rolling.get(activity?.uuid);
  if (!at) return;
  rolling.delete(activity.uuid);
  const roll = rolls?.[0];
  const natural = roll?.dice?.[0]?.results?.find(r => r.active)?.result ?? null;
  const sent = sendToGM({ type: "unseenAttack", tokenUuid: at.token.uuid, square: at.guess, total: roll?.total, natural, activity: activity.uuid });
  if (sent !== "sent") ui.notifications.warn("Flight Plan: no GM is online to say Hit or Miss.");
}

/* ---- the GM's side ---- */

const hits = new Map(); // player card id -> {token: the token hit, attacker}: only in the GM's browser
const asks = new Map(); // GM card id -> {attacker, target, spell}

const spacesOf = t => Array.from(t.getOccupiedGridSpaceOffsets(t._source), o => `${o.j},${o.i}`);

/** A square was attacked: the player is told Hit or Miss, the GM why. */
export async function onUnseenAttack(msg) {
  const attacker = await fromUuid(msg.tokenUuid);
  const activity = await fromUuid(msg.activity);
  if (!attacker?.parent || !activity || activity.actor?.uuid !== attacker.actor?.uuid) return;
  const occupants = hostilesOf(attacker).filter(h => h.actor).map(h => ({ tokenId: h.id, name: h.name, ac: h.actor.system?.attributes?.ac?.value, spaces: spacesOf(h) }));
  const out = resolveUnseen({ guess: msg.square, occupants, total: Number(msg.total), natural: Number(msg.natural) });
  const name = activity.item?.name ?? "Attack";
  const card = await postCard({
    kind: "unseen-result", whisper: ownerIds(attacker), title: name, lines: [`${name} at the square: ${out.player}`],
    ...(out.hit ? { buttons: [{ action: "fp-unseen-damage", label: "Roll damage", icon: "fa-solid fa-burst", owner: attacker.uuid }] } : {}),
    flags: { tokenUuid: attacker.uuid, activity: msg.activity, critical: Number(msg.natural) === 20 }
  });
  if (out.hit && card) hits.set(card.id, { token: tokenIn(attacker, out.tokenId), attacker: attacker.uuid });
  await postCard({ kind: "unseen-truth", whisper: gmIds(), title: name, lines: [out.gm] });
  record("unseen.attack", { token: attacker.uuid, hit: out.hit });
}

/** The card's damage button (the attacker's owner): roll it, and the GM's browser applies it. */
export async function rollUnseenDamage(message) {
  const flags = message.flags?.[MODULE_ID] ?? {};
  const activity = await fromUuid(flags.activity);
  if (!activity?.actor?.isOwner) return ui.notifications.warn("Flight Plan: only the attacker can roll this damage.");
  const rolls = await activity.rollDamage({ isCritical: !!flags.critical }, { configure: false });
  if (!rolls?.length) return;
  const parts = rolls.map(r => ({ value: r.total, type: r.options?.type ?? "" }));
  if (sendToGM({ type: "unseenDamage", tokenUuid: flags.tokenUuid, messageId: message.id, parts }) !== "sent") ui.notifications.warn("Flight Plan: no GM is online to apply the damage.");
}

export async function onUnseenDamage(msg) {
  const hit = hits.get(msg.messageId);
  if (!hit || hit.attacker !== msg.tokenUuid || !hit.token?.actor) {
    return ui.notifications.warn("Flight Plan: the creature hit is not known here any more. Apply the damage by hand.");
  }
  hits.delete(msg.messageId);
  const parts = Array.from(msg.parts ?? [], p => ({ value: Math.max(0, Number(p.value) || 0), type: String(p.type ?? "") }));
  await hit.token.actor.applyDamage(parts);
}

const tell = (attacker, spell, line) => postCard({ kind: "unseen-result", whisper: ownerIds(attacker), title: spell, lines: [line] });

/** It can be heard: the GM's browser targets it, and the usage card's save and damage go through the normal apply. */
async function heard(attacker, target, spell) {
  if (tokenDistance(attacker, target) > rangeOf(itemNamed(attacker, spell))) return tell(attacker, spell, "Out of range");
  releaseTargets();
  targetOnly(target);
  return tell(attacker, spell, `You can hear it. Cast ${spell} from your sheet: the GM has the target.`);
}

/** Apply of a heard spell (Vicious Mockery) on a creature you can't see. */
export async function onUnseenHear(msg) {
  const attacker = await fromUuid(msg.tokenUuid);
  const target = tokenIn(attacker, msg.target);
  if (!attacker?.actor || !target?.actor || typeof msg.spell !== "string") return;
  if (setting("unseenHearing", "notHidden") !== "gm") {
    return canHear(attacker, target) ? heard(attacker, target, msg.spell) : tell(attacker, msg.spell, "You can't hear it");
  }
  const card = await postCard({
    kind: "unseen-hear", whisper: gmIds(), title: msg.spell, lines: [`Can ${attacker.name} hear ${target.name}?`],
    buttons: [{ action: "fp-hear-yes", label: "Yes", icon: "fa-solid fa-ear-listen", gm: true }, { action: "fp-hear-no", label: "No", icon: "fa-solid fa-ear-deaf", gm: true }]
  });
  if (card) asks.set(card.id, { attacker, target, spell: msg.spell });
}

export async function answerHear(message, yes) {
  const ask = asks.get(message.id);
  if (!ask) return ui.notifications.warn("Flight Plan: this question is too old. Ask the player to plan it again.");
  asks.delete(message.id);
  return yes ? heard(ask.attacker, ask.target, ask.spell) : tell(ask.attacker, ask.spell, "You can't hear it");
}

/** main.mjs registers these. */
export function registerUnseenHooks() {
  const hook = (name, fn) => Hooks.on(name, (...args) => log().guard(name, () => fn(...args), { notify: false }));
  hook("dnd5e.preRollAttackV2", onPreRollAttack);
  hook("dnd5e.rollAttackV2", onRollAttack);
  hook("deleteCombat", () => { focus = null; marks.clear(); rolling.clear(); });
}
