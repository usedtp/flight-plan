/**
 * Movement effects (2024 PHB): blocked Reactions and Opportunity Attacks, Speed effects, areas that move
 * with a token, and Freedom of Movement. dnd5e owns the numbers; Flight Plan adds what is not a number.
 * Token flags: blocked = [{kind: "reactions"|"oa", why, time}], aura = {id, excluded: [tokenIds]}
 * Speed effects are Active Effects with flags.flight-plan.speed = {time}. time: see effects.mjs isExpired().
 */
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { postCard, markAllowed } from "./cards.mjs";
import { activeCombat, label, origin, speedAdjusters, speedFor, tokenDistance, without } from "./tokens.mjs";
import { isExpired, speedChanges, SPEED_KINDS, UNTIL } from "./effects.mjs";
import { sourceItemName } from "./sources.mjs";
import { baseName } from "./teleport-core.mjs";
import { AURAS, FREEDOM, freedomFromItems, NO_OA, NO_REACTIONS, OA_DISADVANTAGE, ON_HIT, ROLL_PRESETS, SPEED_PRESETS, BLOCK_PRESETS } from "./block-traits.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const gmIds = () => ChatMessage.getWhisperRecipients("GM").map(u => u.id);
const norm = s => String(s ?? "").trim().toLowerCase();

export function effectsOn() {
  try { return game.settings.get(MODULE_ID, "movementEffects") !== false; } catch { return false; }
}

/** The house rule, only when house rules are allowed. */
export function areaSlowMode() {
  try { return game.settings.get(MODULE_ID, "homebrew") ? game.settings.get(MODULE_ID, "areaSlow") : "halve"; }
  catch { return "halve"; }
}

const activeEffects = actor => Array.from(actor?.appliedEffects ?? actor?.effects ?? []).filter(e => !e.disabled && !e.isSuppressed);
const changesOf = e => e.system?.changes ?? e.changes ?? [];
const hasItem = (actor, name) => Array.from(actor?.items ?? []).some(i => norm(i.name) === norm(name));

function matching(actor, list) {
  const effects = activeEffects(actor);
  return list.find(entry => entry.item
    ? hasItem(actor, entry.item)
    : effects.some(e => baseName(e.name) === baseName(entry.effect) && (!entry.change || changesOf(e).some(c => c.key === entry.change))
      && (!entry.from || norm(sourceItemName(e)) === norm(entry.from))));
}

const flagBlocks = tokenDoc => tokenDoc?.getFlag?.(MODULE_ID, "blocked") ?? [];

/** Why this creature can't take any Reaction, or null. */
export function cantReact(tokenDoc) {
  if (!effectsOn() || !tokenDoc) return null;
  return flagBlocks(tokenDoc).find(b => b.kind === "reactions")?.why ?? matching(tokenDoc.actor, NO_REACTIONS)?.why ?? null;
}

/** Why this creature can't make an Opportunity Attack (as a card line), or null. */
export function cantOpportunityAttack(tokenDoc) {
  const reactions = cantReact(tokenDoc);
  if (reactions) return `Can't take Reactions (${reactions})`;
  if (!effectsOn() || !tokenDoc) return null;
  const why = flagBlocks(tokenDoc).find(b => b.kind === "oa")?.why ?? matching(tokenDoc.actor, NO_OA)?.why;
  return why ? `Can't make Opportunity Attacks (${why})` : null;
}

/** Why Opportunity Attacks against this creature have Disadvantage, or null. */
export const oaDisadvantage = tokenDoc => (effectsOn() ? matching(tokenDoc?.actor, OA_DISADVANTAGE)?.why ?? null : null);

/** When something set now runs out. */
export function timing(tokenDoc, until, { source = null, rounds = 1 } = {}) {
  const c = activeCombat(tokenDoc.parent);
  return { until, target: tokenDoc.id, source: source?.id ?? null, round: c?.round ?? 0, turn: c?.turn ?? 0, rounds };
}

/** GM side. */
export async function addBlock(tokenDoc, kind, why, time) {
  const rest = flagBlocks(tokenDoc).filter(b => !(b.kind === kind && b.why === why));
  await tokenDoc.setFlag(MODULE_ID, "blocked", [...rest, { kind, why, time }]);
  record("block", { token: tokenDoc.uuid, kind, why, until: time.until });
}

/** GM side: a Speed effect for what dnd5e lacks. Magical ones don't apply under Freedom of Movement. */
export async function addSpeedEffect(tokenDoc, { kind, feet = 0, until, rounds = 1, source = null, magical = false, name = null, id = null, replace = false }) {
  const actor = tokenDoc.actor;
  if (!actor) return null;
  if (magical && kind !== "plus" && hasFreedom(actor)) {
    ui.notifications.info(`Flight Plan: ${label(tokenDoc)} has Freedom of Movement. Magic can't reduce their Speed.`);
    return null;
  }
  const title = name ?? SPEED_KINDS[kind].replace("N", feet);
  if (replace && id) {
    const old = Array.from(actor.effects).filter(e => e.getFlag?.(MODULE_ID, "speed")?.id === id).map(e => e.id);
    if (old.length) await actor.deleteEmbeddedDocuments("ActiveEffect", old);
  }
  const [effect] = await actor.createEmbeddedDocuments("ActiveEffect", [{
    name: title,
    img: "icons/svg/wingfoot.svg",
    system: { changes: speedChanges(kind, feet), magical },
    flags: { [MODULE_ID]: { speed: { id, time: timing(tokenDoc, until, { source, rounds }) } } }
  }]);
  record("speedEffect", { token: tokenDoc.uuid, name: title, kind, feet, until, magical });
  return effect;
}

/** GM side, at a turn change: remove what has run out. */
export async function expireEffects(combat, prior, current) {
  const at = p => ({ round: p.round, turn: p.turn, tokenId: combat.combatants.get?.(p.combatantId)?.tokenId
    ?? Array.from(combat.combatants).find(c => c.id === p.combatantId)?.tokenId });
  const [before, now] = [at(prior), at(current)];
  for (const cb of combat.combatants) {
    const t = cb.token;
    if (!t) continue;
    const blocks = flagBlocks(t);
    const keep = blocks.filter(b => !isExpired(b.time, before, now));
    if (keep.length !== blocks.length) await t.setFlag(MODULE_ID, "blocked", keep);
    const gone = Array.from(t.actor?.effects ?? [])
      .filter(e => { const s = e.getFlag?.(MODULE_ID, "speed") ?? e.getFlag?.(MODULE_ID, "halted"); return s && s.time.target === t.id && isExpired(s.time, before, now); })
      .map(e => e.id);
    if (gone.length) await t.actor.deleteEmbeddedDocuments("ActiveEffect", gone);
  }
}

export async function clearEffects(tokenDoc) {
  if (flagBlocks(tokenDoc).length) await tokenDoc.unsetFlag(MODULE_ID, "blocked");
  if (tokenDoc.getFlag(MODULE_ID, "aura")) await tokenDoc.unsetFlag(MODULE_ID, "aura");
  const ids = Array.from(tokenDoc.actor?.effects ?? []).filter(e => e.getFlag?.(MODULE_ID, "speed") || e.getFlag?.(MODULE_ID, "halted")).map(e => e.id);
  if (ids.length) await tokenDoc.actor.deleteEmbeddedDocuments("ActiveEffect", ids);
}

/* -------------------------------------------- */
/*  Hits                                        */
/* -------------------------------------------- */

/** Did the roll hit? true, false, or null when the target's AC is unknown. */
export function hitResult(roll) {
  if (roll?.isCritical) return true;
  if (roll?.isFumble) return false;
  const target = roll?.options?.target;
  return Number.isFinite(target) ? roll.total >= target : null;
}

/** dnd5e.rollAttackV2, in the roller's browser. */
export function onHitRoll(rolls, data) {
  if (!effectsOn()) return;
  const activity = data?.subject;
  const names = [activity?.name, activity?.item?.name].map(norm);
  const entry = ON_HIT.find(e => e.names.some(n => names.includes(norm(n))));
  if (!entry) return;
  const hit = hitResult(rolls?.[0]);
  if (hit === false) return;
  const targets = Array.from(game.user.targets ?? [], t => (t.document ?? t).uuid);
  if (!targets.length) return;
  const msg = { type: "hit", targets, source: activity.actor?.uuid, name: entry.names[0], known: hit === true };
  if (game.user.isActiveGM) return onHitMessage(msg);
  sendToGM(msg);
}

/** GM side: apply what a hit does, or ask whether it hit. */
export async function onHitMessage(msg) {
  const entry = ON_HIT.find(e => e.names[0] === msg.name);
  if (!entry) return;
  for (const uuid of msg.targets) {
    const target = await fromUuid(uuid);
    if (!target || !activeCombat(target.parent)) continue;
    const source = Array.from(target.parent.tokens).find(t => t.actor?.uuid === msg.source) ?? null;
    if (msg.known && msg.targets.length === 1) {
      await addBlock(target, entry.block, msg.name, timing(target, entry.until, { source }));
      continue;
    }
    await postCard({
      kind: "hit", whisper: gmIds(), title: msg.name,
      lines: [`${msg.name} on ${label(target)}: did it hit?`],
      flags: { tokenUuid: target.uuid, name: msg.name, source: source?.uuid ?? null },
      buttons: [{ action: "fp-hit", label: "It hit", icon: "fa-solid fa-check" }]
    });
  }
}

export async function confirmHit(message) {
  const f = message.flags[MODULE_ID];
  const entry = ON_HIT.find(e => e.names[0] === f.name);
  const target = await fromUuid(f.tokenUuid);
  if (!entry || !target) return;
  const source = f.source ? await fromUuid(f.source) : null;
  await addBlock(target, entry.block, f.name, timing(target, entry.until, { source }));
  await markAllowed(message, ["fp-hit"], "It hit.");
}

/* -------------------------------------------- */
/*  Freedom of Movement                         */
/* -------------------------------------------- */

export const hasFreedom = actor => activeEffects(actor).some(e => FREEDOM.some(n => norm(n) === norm(e.name)))
  || freedomFromItems(Array.from(actor?.items ?? []).map(i => ({ name: i.name, equipped: !!i.system?.equipped, attuned: !!i.system?.attuned })));

/* -------------------------------------------- */
/*  Areas                                       */
/* -------------------------------------------- */

const incapacitated = t => ["incapacitated", "unconscious", "dead"].some(s => t.actor?.statuses?.has(s));

/** Tokens whose halving area affects this mover. */
export function slowingAreas(mover) {
  if (!effectsOn() || hasFreedom(mover.actor)) return [];
  return Array.from(mover.parent?.tokens ?? []).flatMap(t => {
    const aura = t.id === mover.id ? null : t.getFlag?.(MODULE_ID, "aura");
    const def = aura ? AURAS[aura.id] : null;
    return def?.halves && !aura.excluded?.includes(mover.id) ? [{ token: t, radius: def.radius, id: aura.id }] : [];
  });
}

/** The names of the halving areas a path goes through. */
export const areaNames = (mover, steps, areas) =>
  [...new Set(areas.filter(a => insideAreas(mover, steps, [a]).some(Boolean)).map(a => AURAS[a.id]?.label ?? a.id))];

/** For each step of a path, is it inside a halving area? */
export function insideAreas(mover, steps, areas) {
  return steps.map(s => areas.some(a => tokenDistance(a.token, mover, { posB: s }) <= a.radius));
}

/** The actor without dnd5e's own area halving, so Flight Plan applies it once. */
export const unhalved = actor => without(actor, (e, c) => e.name === "Speed Halved" && c.key === "system.attributes.movement.multiplier");

// Standing inside a halving area, movement left is worked from half Speed.
speedAdjusters.push((tokenDoc, actions, speed) => {
  if (areaSlowMode() !== "halve" || !tokenDoc.parent?.tokens) return speed;
  const areas = slowingAreas(tokenDoc);
  if (!areas.length || !insideAreas(tokenDoc, [origin(tokenDoc)], areas)[0]) return speed;
  return Math.floor(speedFor(unhalved(tokenDoc.actor), actions) / 2);
});

/** GM side: turn an area on (with the creatures it does not affect) or off. */
export async function setAura(tokenDoc, id, excluded = []) {
  if (!id) return tokenDoc.unsetFlag(MODULE_ID, "aura");
  await tokenDoc.setFlag(MODULE_ID, "aura", { id, excluded });
  record("aura", { token: tokenDoc.uuid, id, excluded });
}

/** The GM picks who the caster designated. */
export async function chooseDesignated(tokenDoc) {
  const others = Array.from(tokenDoc.parent.tokens).filter(t => t.id !== tokenDoc.id && t.actor && !t.hidden);
  const boxes = others.map(t => `<label class="fp-report-row"><input type="checkbox" name="${t.id}"${t.disposition === tokenDoc.disposition ? " checked" : ""}> ${esc(t.name)}</label>`).join("");
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: `Spirit Guardians: ${label(tokenDoc)}` },
    content: `<div class="fp-form"><p>Tick the creatures the spirits do not affect.</p>${boxes}</div>`,
    ok: { label: "Apply", callback: (event, button) => others.filter(t => button.form.elements[t.id]?.checked).map(t => t.id) },
    rejectClose: false
  });
  if (picked) await setAura(tokenDoc, "spirit-guardians", picked);
}

/** dnd5e.postUseActivity: casting Spirit Guardians asks the GM to set the area up. */
export function onAuraActivity(activity) {
  if (!effectsOn() || norm(activity?.item?.name) !== "spirit guardians" || activity.type === "save") return;
  const c = activeCombat();
  const token = Array.from(c?.combatants ?? []).find(cb => cb.token?.actor?.uuid === activity.actor?.uuid)?.token;
  if (token) sendToGM({ type: "aura", tokenUuid: token.uuid });
}

export async function onAuraMessage(msg) {
  const t = await fromUuid(msg.tokenUuid);
  if (!t) return;
  await postCard({
    kind: "aura", whisper: gmIds(), title: "Spirit Guardians",
    lines: [`${label(t)} cast Spirit Guardians. Choose who it affects.`],
    flags: { tokenUuid: t.uuid },
    buttons: [{ action: "fp-aura", label: "Choose", icon: "fa-solid fa-users" }]
  });
}

/** Aura of Alacrity: an ally in the Paladin's Aura of Protection gets +10 ft until the end of its next turn. */
export async function applyAlacrity(tokenDoc, positions = [null]) {
  if (!effectsOn() || !tokenDoc.actor) return;
  for (const p of Array.from(tokenDoc.parent.tokens)) {
    if (p.id === tokenDoc.id || p.disposition !== tokenDoc.disposition || incapacitated(p)) continue;
    if (!AURAS.alacrity.feature.some(n => hasItem(p.actor, n))) continue;
    const radius = (Number(p.actor.classes?.paladin?.system?.levels) || 0) >= 18 ? 30 : 10;
    if (!positions.some(pos => tokenDistance(p, tokenDoc, pos ? { posB: pos } : {}) <= radius)) continue;
    // Entering again later renews it, so it still ends after the ally's next turn.
    return addSpeedEffect(tokenDoc, { kind: "plus", feet: AURAS.alacrity.plus, until: "targetEnd", source: p, magical: false, name: "Aura of Alacrity (+10 ft)", id: "alacrity", replace: true });
  }
}

/* -------------------------------------------- */
/*  GM bar: Effects                             */
/* -------------------------------------------- */

/** A named effect that check cards read (Deck of Many Things cards, the Theater die). One of each at a time. */
export async function addRollEffect(tokenDoc, preset) {
  const actor = tokenDoc?.actor;
  if (!actor) return null;
  const old = Array.from(actor.effects ?? []).filter(e => e.name === preset.effect).map(e => e.id);
  if (old.length) await actor.deleteEmbeddedDocuments("ActiveEffect", old);
  const [made] = await actor.createEmbeddedDocuments("ActiveEffect", [{
    name: preset.effect, img: "icons/svg/dice-target.svg", description: preset.label,
    ...(preset.seconds ? { duration: { seconds: preset.seconds, startTime: game.time.worldTime } } : {}),
    flags: { [MODULE_ID]: { rollPreset: preset.id } }
  }]);
  return made ?? null;
}

export async function openEffectsMenu(tokenDoc) {
  const c = activeCombat(tokenDoc.parent);
  const sources = Array.from(c?.combatants ?? []).filter(cb => cb.token).map(cb => `<option value="${cb.token.id}"${cb.id === c.combatant?.id ? " selected" : ""}>${esc(cb.token.name)}</option>`).join("");
  const opts = (obj, selected) => Object.entries(obj).map(([k, v]) => `<option value="${k}"${k === selected ? " selected" : ""}>${esc(v)}</option>`).join("");
  const presets = Object.fromEntries(SPEED_PRESETS.map(p => [p.id, p.label]));
  const now = [cantOpportunityAttack(tokenDoc), tokenDoc.getFlag(MODULE_ID, "aura") ? "Spirit Guardians area on" : null].filter(Boolean);
  const content = `<div class="fp-form">
    ${now.length ? `<p>${now.map(esc).join(". ")}.</p>` : ""}
    <label>Do <select name="what">
      <option value="oa">No Opportunity Attacks</option><option value="reactions">No Reactions</option>
      <option value="speed">Speed effect</option><option value="noteleport">No teleport (Dimensional Shackles)</option><option value="aura">Spirit Guardians area (this creature is the caster)</option>
      ${BLOCK_PRESETS.map(p => `<option value="${p.id}">${esc(p.label)}</option>`).join("")}
      ${ROLL_PRESETS.map(p => `<option value="${p.id}">${esc(p.label)}</option>`).join("")}
      <option value="clear">Remove everything Flight Plan set</option></select></label>
    <label>Speed preset <select name="preset"><option value="">Custom</option>${opts(presets)}</select></label>
    <label>Custom Speed <select name="kind">${opts(SPEED_KINDS)}</select></label>
    <label>N ft <input type="number" name="feet" value="10" min="0" step="5"></label>
    <label class="fp-report-row"><input type="checkbox" name="magical"> Magical</label>
    <label>Lasts <select name="until">${opts(UNTIL, "targetStart")}</select></label>
    <label>Rounds <input type="number" name="rounds" value="1" min="1"></label>
    <label>Source <select name="source">${sources}</select></label></div>`;
  const r = await foundry.applications.api.DialogV2.prompt({
    window: { title: `Effects: ${label(tokenDoc)}` },
    content,
    ok: {
      label: "Apply",
      callback: (event, button) => {
        const f = button.form.elements;
        return { what: f.what.value, preset: f.preset.value, kind: f.kind.value, feet: Number(f.feet.value) || 0, magical: f.magical.checked, until: f.until.value, rounds: Math.max(1, Number(f.rounds.value) || 1), source: f.source.value };
      }
    },
    rejectClose: false
  });
  if (!r) return;
  const source = tokenDoc.parent.tokens.get?.(r.source) ?? null;
  if (r.what === "noteleport") {
    return tokenDoc.actor.createEmbeddedDocuments("ActiveEffect", [{
      name: "Dimensional Shackles", img: "icons/svg/net.svg", flags: { [MODULE_ID]: { noTeleport: true } }
    }]);
  }
  if (r.what === "clear") {
    const ids = Array.from(tokenDoc.actor.effects ?? []).filter(e => e.getFlag?.(MODULE_ID, "noTeleport")).map(e => e.id);
    if (ids.length) await tokenDoc.actor.deleteEmbeddedDocuments("ActiveEffect", ids);
    return clearEffects(tokenDoc);
  }
  if (r.what === "aura") return chooseDesignated(tokenDoc);
  const roll = ROLL_PRESETS.find(p => p.id === r.what);
  if (roll) return addRollEffect(tokenDoc, roll);
  const ready = BLOCK_PRESETS.find(p => p.id === r.what);
  if (ready) return addBlock(tokenDoc, ready.block, ready.label, timing(tokenDoc, ready.until, { source }));
  if (r.what !== "speed") return addBlock(tokenDoc, r.what, "GM", timing(tokenDoc, r.until, { source, rounds: r.rounds }));
  const preset = SPEED_PRESETS.find(p => p.id === r.preset);
  if (preset) return addSpeedEffect(tokenDoc, { ...preset, name: preset.label, source });
  return addSpeedEffect(tokenDoc, { kind: r.kind, feet: r.feet, until: r.until, rounds: r.rounds, source, magical: r.magical });
}

