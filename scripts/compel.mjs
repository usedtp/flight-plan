/**
 * Compelled movement (2024 PHB): what happens when a turn starts or ends, the Command, Dissonant Whispers
 * and Suggestion cards, and the GM's Compel menu. What a constraint forbids is in constraints.mjs.
 */
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { postCard, markAllowed } from "./cards.mjs";
import { activeCombat, gridFeet, label, ledger, origin, speeds, speedFor, strip, tokenDistance, turnKey, updateLedger } from "./tokens.mjs";
import { getPlan, savePlan } from "./plan.mjs";
import { compelledOf, listedEffect } from "./constraints.mjs";
import { effectsEnabled, inSight } from "./fear.mjs";
import { COMMANDS } from "./movement-traits.mjs";
import { confusionBehavior, confusionDirection, DIRECTIONS, terrorWatchers, vectorOf } from "./movement-core.mjs";
import { timing } from "./blocks.mjs";
import { isExpired } from "./effects.mjs";
import { lineWithin } from "./hold-core.mjs";
import { checkHandlers, postCheckCard } from "./checks.mjs";
import { markReaction, reactionUsed } from "./reaction.mjs";
import { cantReact } from "./blocks.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const gmIds = () => ChatMessage.getWhisperRecipients("GM").map(u => u.id);
const norm = s => String(s ?? "").trim().toLowerCase();
const owners = tokenDoc => game.users.filter(u => u.isGM || tokenDoc?.testUserPermission(u, "OWNER")).map(u => u.id);

export async function setCompelled(tokenDoc, data) {
  await tokenDoc.unsetFlag(MODULE_ID, "compelled");
  if (data) await tokenDoc.setFlag(MODULE_ID, "compelled", data);
  record("compel", { token: tokenDoc.uuid, ...(data ?? { kind: "removed" }) });
}

/** The fastest of the creature's Speeds, as a movement action. */
export function fastestAction(actor) {
  const s = speeds(actor);
  return ["walk", "fly", "climb", "swim", "burrow"].reduce((best, a) => (Number(s[a]) || 0) > (Number(s[best]) || 0) ? a : best, "walk");
}

/** A straight path in the required direction, as far as `feet` allows, stopped at walls. */
export function suggestPath(tokenDoc, c, feet, action = "walk") {
  const size = canvas.grid.size;
  const at = origin(tokenDoc);
  const center = { x: at.x + (at.width ?? 1) * size / 2, y: at.y + (at.height ?? 1) * size / 2 };
  const source = c.source ? Array.from(tokenDoc.parent.tokens).find(t => t.id === c.source) : null;
  const goal = source ? { x: origin(source).x + source.width * size / 2, y: origin(source).y + source.height * size / 2 } : c.point;
  let v = null;
  let reach = feet;
  if (c.kind === "direction") v = vectorOf(c.dir);
  else if (goal && (c.kind === "away" || c.kind === "toward")) {
    const dx = goal.x - center.x, dy = goal.y - center.y;
    const length = Math.hypot(dx, dy) || 1;
    const sign = c.kind === "toward" ? 1 : -1;
    v = { x: sign * dx / length, y: sign * dy / length };
    // Toward: stop next to the source, not inside it.
    if (c.kind === "toward") reach = Math.min(feet, Math.max(0, canvas.grid.measurePath([center, goal]).distance - 5));
  }
  if (!v) return [];
  // Aim with the longer axis covering the distance, then come back to where the grid's diagonal rule allows.
  const scale = (reach / canvas.grid.distance) * size / Math.max(Math.abs(v.x), Math.abs(v.y));
  const aim = { x: Math.round((at.x + v.x * scale) / size) * size, y: Math.round((at.y + v.y * scale) / size) * size };
  const [dx, dy] = lineWithin((aim.x - at.x) / size, (aim.y - at.y) / size, reach, gridFeet);
  const to = { x: at.x + dx * size, y: at.y + dy * size };
  if (to.x === at.x && to.y === at.y) return [];
  let end = { ...to, elevation: at.elevation, action, explicit: true };
  try {
    const steps = tokenDoc.getCompleteMovementPath([strip(at), end]);
    const [kept, cut] = tokenDoc.object?.constrainMovementPath(steps, { preview: false }) ?? [steps, false];
    if (cut) {
      if (kept.length < 2) return [];
      end = { ...end, x: kept.at(-1).x, y: kept.at(-1).y };
    }
  } catch { /* keep the straight line */ }
  return [end];
}

/** GM side: save the suggested path as the creature's plan. The controller edits it. */
async function suggest(tokenDoc, c) {
  const action = c.fastest ? fastestAction(tokenDoc.actor) : "walk";
  const left = Math.max(0, speedFor(tokenDoc.actor, [action]) + ledger(tokenDoc).bonus);
  const waypoints = suggestPath(tokenDoc, c, left, action);
  if (waypoints.length) await savePlan(tokenDoc, [{ waypoints }], { armed: false });
}

/** GM side, as a creature's turn starts. */
export async function onTurnStartCompel(tokenDoc) {
  if (!effectsEnabled() || !tokenDoc?.actor) return;
  await offerTerror(tokenDoc);
  const listed = listedEffect(tokenDoc.actor);
  const flag = tokenDoc.getFlag(MODULE_ID, "compelled");
  if (listed?.entry.kind === "confusion" && flag?.kind !== "off") await rollConfusion(tokenDoc);
  else if (listed?.entry.kind === "direction" && flag?.kind !== "off") await askDirection(tokenDoc, listed);
  const c = compelledOf(tokenDoc);
  if (!c) return;
  if (c.endTurn) {
    if (c.prone) await tokenDoc.actor.toggleStatusEffect("prone", { active: true });
    await updateLedger(tokenDoc, { ended: true, note: c.text });
    return;
  }
  if (c.dash) {
    const action = c.fastest ? fastestAction(tokenDoc.actor) : "walk";
    await updateLedger(tokenDoc, { bonus: speedFor(tokenDoc.actor, [action]), note: `Dash (${c.text})` });
  }
  if (c.kind === "away" || c.kind === "toward" || c.kind === "direction") await suggest(tokenDoc, c);
}

/** Boon of Terror: a hostile creature with the boon, within 60 ft and a free Reaction, may make a Frightened creature flee. */
async function offerTerror(t) {
  if (!t.actor.statuses?.has("frightened") || !activeCombat(t.parent)) return;
  const near = Array.from(t.parent.tokens).filter(w => w.id !== t.id && w.actor).map(w => ({
    token: w, name: w.id, items: Array.from(w.actor.items, i => i.name), reactionUsed: reactionUsed(w) || !!cantReact(w) || !!w.actor.statuses?.has("incapacitated"),
    distance: tokenDistance(w, t), friendly: w.disposition === t.disposition
  }));
  for (const o of terrorWatchers(near)) {
    await postCard({
      kind: "terror", whisper: owners(o.token), title: `Boon of Terror: ${label(t)}`,
      lines: [`${label(o.token)}: use your Reaction? ${label(t)} is Frightened and starts its turn within 60 ft.`],
      flags: { tokenUuid: t.uuid, caster: o.token.id },
      buttons: [
        { action: "fp-terror", label: "Use", icon: "fa-solid fa-ghost", data: `use|${o.token.uuid}`, owner: o.token.uuid },
        { action: "fp-terror", label: "Skip", icon: "fa-solid fa-ban", data: `skip|${o.token.uuid}`, owner: o.token.uuid }
      ]
    });
  }
}

export function answerTerror(message, button) {
  const [answer, byUuid] = String(button.dataset.value).split("|");
  return toGM({ type: "terror", messageId: message.id, tokenUuid: byUuid, answer }, onTerrorMessage);
}

/** GM side: Use marks the Reaction and asks how the save went; Skip closes the card. */
export async function onTerrorMessage(msg) {
  const message = game.messages.get(msg.messageId);
  const f = message?.flags[MODULE_ID];
  if (!f || f.done || !message.content.includes('data-action="fp-terror"')) return;
  const t = await fromUuid(f.tokenUuid);
  const by = await fromUuid(msg.tokenUuid);
  if (!t || !by || by.id !== f.caster) return;
  await message.update({ [`flags.${MODULE_ID}.done`]: true });
  if (msg.answer !== "use") return markAllowed(message, ["fp-terror"], "Skipped.");
  await markReaction(by, "Boon of Terror");
  await markAllowed(message, ["fp-terror"], "Used: Wisdom save.");
  await postCard({
    kind: "command", whisper: [...new Set([...gmIds(), ...owners(by)])], title: "Boon of Terror",
    lines: [`${label(t)}: press the result of its save.`],
    flags: { tokenUuid: t.uuid, caster: by.id, text: "Boon of Terror: spends the turn moving away by the fastest means" },
    buttons: [
      { action: "fp-command", label: "Failed: Flee", icon: "fa-solid fa-person-running", data: "flee" },
      { action: "fp-command", label: "Saved", icon: "fa-solid fa-shield", data: "saved" }
    ]
  });
}

/** Confusion: d10 for what it does this turn, 1d4 for the direction on a 1. */
async function rollConfusion(tokenDoc) {
  const d10 = (await new Roll("1d10").evaluate()).total;
  const behavior = confusionBehavior(d10);
  let data = { kind: "off", turn: turnKey() };
  let text = "no movement limit";
  if (behavior === "stay") {
    data = { kind: "stay", turn: turnKey(), text: `Confusion (${d10}): doesn't move` };
    text = "doesn't move";
  } else if (behavior === "direction") {
    const dir = confusionDirection((await new Roll("1d4").evaluate()).total);
    data = { kind: "direction", dir, useAll: true, turn: turnKey(), text: `Confusion (1): all movement ${DIRECTIONS[dir]}` };
    text = `all movement ${DIRECTIONS[dir]}`;
  }
  // "off" would also hide the next roll, so a free turn keeps no flag.
  await setCompelled(tokenDoc, data.kind === "off" ? null : data);
  await postCard({ kind: "confusion", whisper: owners(tokenDoc), title: "Confusion", lines: [`${label(tokenDoc)} rolled ${d10}: ${text}.`], flags: { tokenUuid: tokenDoc.uuid } });
}

async function askDirection(tokenDoc, listed) {
  const caster = Array.from(tokenDoc.parent.tokens).find(t => t.actor?.uuid === listed.effect.getSourceActor?.()?.uuid);
  await postCard({
    kind: "direction", whisper: owners(caster ?? tokenDoc), title: "Compulsion: direction",
    lines: [`Caster: choose where ${label(tokenDoc)} moves this turn.`],
    flags: { tokenUuid: tokenDoc.uuid, turn: turnKey() },
    buttons: Object.entries(DIRECTIONS).map(([k, v]) => ({ action: "fp-direction", label: v, icon: "fa-solid fa-compass", data: k }))
  });
}

export function pickDirection(message, button) {
  const f = message.flags[MODULE_ID];
  return toGM({ type: "direction", tokenUuid: f.tokenUuid, messageId: message.id, dir: button.dataset.value, turn: f.turn }, onDirectionMessage);
}

export async function onDirectionMessage(msg) {
  const t = await fromUuid(msg.tokenUuid);
  if (!t || msg.turn !== turnKey() || !DIRECTIONS[msg.dir]) return;
  const data = { kind: "direction", dir: msg.dir, useAll: true, turn: msg.turn, text: `Compulsion: as far ${DIRECTIONS[msg.dir]} as possible` };
  await setCompelled(t, data);
  await suggest(t, data);
  const message = game.messages.get(msg.messageId);
  if (message) await markAllowed(message, ["fp-direction"], `Direction: ${DIRECTIONS[msg.dir]}.`);
}

function toGM(msg, local) {
  if (game.user.isGM) return local(msg);
  if (sendToGM(msg) !== "sent") ui.notifications.warn("Flight Plan: no GM is online.");
}

/** GM side, as turns change: expired constraints go; Fear and Panicked get their end checks. */
export async function onTurnChangeCompel(combat, prior, current) {
  const at = p => ({ round: p.round, turn: p.turn, tokenId: Array.from(combat.combatants).find(c => c.id === p.combatantId)?.tokenId });
  const [before, now] = [at(prior), at(current)];
  for (const cb of combat.combatants) {
    const t = cb.token;
    const f = t?.getFlag(MODULE_ID, "compelled");
    if (f?.time && isExpired(f.time, before, now)) await setCompelled(t, null);
  }
  const ended = Array.from(combat.combatants).find(c => c.id === prior.combatantId)?.token;
  if (ended) await onTurnEndCompel(ended);
}

async function onTurnEndCompel(tokenDoc) {
  if (!effectsEnabled()) return;
  const listed = listedEffect(tokenDoc.actor);
  if (!listed) return;
  const { entry, effect } = listed;
  const casterActor = effect.getSourceActor?.();
  const caster = Array.from(tokenDoc.parent.tokens).find(t => casterActor && t.actor?.uuid === casterActor.uuid);
  if (!caster) return;
  if (entry.saveAtTurnEnd && !inSight(tokenDoc, caster)) {
    await postCheckCard(tokenDoc, {
      roll: { type: "save", key: entry.saveAtTurnEnd }, dc: casterActor.system?.attributes?.spell?.dc ?? 10,
      title: "Fear: end of turn", reason: "No line of sight to the caster. A success ends the spell on this creature.", purpose: "fearSave"
    });
  }
  if (entry.id === "eyebite" && tokenDistance(caster, tokenDoc) >= 60 && !inSight(tokenDoc, caster)) {
    await postCard({
      kind: "panicked", whisper: gmIds(), title: "End Panicked?",
      lines: [`${label(tokenDoc)} is 60 ft or more away and out of sight of ${label(caster)}.`],
      flags: { tokenUuid: tokenDoc.uuid, effect: effect.uuid },
      buttons: [{ action: "fp-end-effect", label: "End Panicked", icon: "fa-solid fa-check", gm: true }]
    });
  }
}

checkHandlers.fearSave = async (message, check) => {
  if (!check.result?.success) return;
  const t = await fromUuid(check.tokenUuid);
  const listed = listedEffect(t?.actor);
  if (listed?.entry.saveAtTurnEnd) await listed.effect.delete();
};

export async function endEffect(message) {
  const effect = await fromUuid(message.getFlag(MODULE_ID, "effect"));
  await effect?.delete();
  await markAllowed(message, ["fp-end-effect"], "GM: ended.");
}

/* -------------------------------------------- */
/*  Command, Dissonant Whispers, Suggestion      */
/* -------------------------------------------- */

const SPELLS = { "command": "command", "dissonant whispers": "whispers", "suggestion": "suggestion", "mass suggestion": "suggestion" };

/** dnd5e.postUseActivity, in the caster's browser. */
export function onCompelActivity(activity) {
  if (!effectsEnabled()) return;
  const what = SPELLS[norm(activity?.item?.name)];
  if (!what) return;
  const targets = Array.from(game.user.targets ?? [], t => (t.document ?? t).uuid);
  if (!targets.length) return ui.notifications.warn(`Flight Plan: target the creatures first to get the ${activity.item.name} card (or use Compel on the GM bar).`);
  return toGM({ type: "compelSpell", what, targets, source: activity.actor?.uuid, spell: activity.item.name, dc: activity.save?.dc?.value ?? null }, onCompelSpell);
}

export async function onCompelSpell(msg) {
  for (const uuid of msg.targets) {
    const t = await fromUuid(uuid);
    if (!t || !activeCombat(t.parent)) continue;
    const caster = Array.from(t.parent.tokens).find(x => x.actor?.uuid === msg.source) ?? null;
    const flags = { tokenUuid: t.uuid, caster: caster?.id ?? null, dc: msg.dc, what: msg.what };
    const whisper = [...new Set([...gmIds(), ...(caster ? owners(caster) : [])])];
    if (msg.what === "command") {
      await postCard({
        kind: "command", whisper, title: "Command",
        lines: [`${label(t)}: press the word if the save failed.`], flags,
        buttons: [
          ...Object.entries(COMMANDS).map(([k, v]) => ({ action: "fp-command", label: `Failed: ${v.label}`, icon: "fa-solid fa-comment", data: k })),
          { action: "fp-command", label: "Saved", icon: "fa-solid fa-shield", data: "saved" }
        ]
      });
    } else if (msg.what === "whispers") {
      await postCard({
        kind: "whispers", whisper: gmIds(), title: "Dissonant Whispers",
        lines: [`${label(t)}: on a failed save it uses its Reaction to move away.`], flags,
        buttons: [
          { action: "fp-whispers", label: "Failed: move away", icon: "fa-solid fa-person-running", data: "failed", gm: true },
          { action: "fp-whispers", label: "Saved", icon: "fa-solid fa-shield", data: "saved", gm: true }
        ]
      });
    } else {
      await postCard({
        kind: "suggestion", whisper, title: msg.spell,
        lines: [`${label(t)}: if Charmed, set what it pursues.`], flags,
        buttons: [
          { action: "fp-suggest", label: "Set suggestion", icon: "fa-solid fa-pen", gm: true },
          { action: "fp-suggest-done", label: "Completed", icon: "fa-solid fa-flag-checkered", gm: true }
        ]
      });
    }
  }
}

export function answerCommand(message, button) {
  return toGM({ type: "command", messageId: message.id, word: button.dataset.value }, onCommandMessage);
}

export async function onCommandMessage(msg) {
  const message = game.messages.get(msg.messageId);
  const f = message?.flags[MODULE_ID];
  const t = f ? await fromUuid(f.tokenUuid) : null;
  if (!t || f.done) return;
  const word = COMMANDS[msg.word];
  if (word) await setCompelled(t, { ...word, ...(f.text ? { text: f.text } : {}), source: f.caster, time: timing(t, "targetEnd") });
  await message.update({ [`flags.${MODULE_ID}.done`]: true });
  await markAllowed(message, ["fp-command"], word ? `Failed: ${word.label}.` : "Saved.");
}

/** A reported saving throw closes a waiting Command card when it succeeds. */
export function onSaveRoll(rolls, data) {
  if (data?.ability !== "wis") return;
  const actor = data.subject;
  const message = Array.from(game.messages.contents ?? []).findLast(m => {
    const f = m.flags?.[MODULE_ID];
    return f?.kind === "command" && !f.done && f.dc && fromUuidSync(f.tokenUuid)?.actor?.uuid === actor?.uuid;
  });
  const total = rolls?.[0]?.total;
  if (message && total >= message.flags[MODULE_ID].dc) {
    return toGM({ type: "command", messageId: message.id, word: "saved" }, onCommandMessage);
  }
}

export async function answerWhispers(message, button) {
  const f = message.flags[MODULE_ID];
  const t = await fromUuid(f.tokenUuid);
  const mark = text => markAllowed(message, ["fp-whispers"], text);
  if (!t) return;
  if (button.dataset.value !== "failed") return mark("Saved.");
  if (reactionUsed(t)) return mark("Reaction already used: it doesn't move.");
  const action = fastestAction(t.actor);
  const waypoints = suggestPath(t, { kind: "away", source: f.caster }, speedFor(t.actor, [action]), action);
  await markReaction(t, "Dissonant Whispers");
  await mark("Failed: moves away.");
  if (!waypoints.length) return ui.notifications.info(`Flight Plan: ${label(t)} has nowhere to move.`);
  // A normal move: it can provoke Opportunity Attacks. It is off-turn, so no turn movement is spent.
  await t.move(waypoints, { autoRotate: true, showRuler: true });
}

/** A click on the map, for a Suggestion aimed at a place. */
function pickPoint() {
  ui.notifications.info("Flight Plan: click the map to set the point.");
  return new Promise(resolve => {
    const view = canvas.app.view;
    const handler = ev => {
      if (ev.target !== view || ev.button !== 0) return;
      ev.stopPropagation(); ev.preventDefault();
      window.removeEventListener("pointerdown", handler, true);
      resolve(canvas.canvasCoordinatesFromClient({ x: ev.clientX, y: ev.clientY }));
    };
    window.addEventListener("pointerdown", handler, true);
  });
}

export async function setSuggestion(message) {
  const t = await fromUuid(message.getFlag(MODULE_ID, "tokenUuid"));
  if (!t) return;
  const tokens = Array.from(t.parent.tokens).filter(x => x.id !== t.id).map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join("");
  const r = await foundry.applications.api.DialogV2.prompt({
    window: { title: `Suggestion: ${label(t)}` },
    content: `<div class="fp-form">
      <label>Course of activity (25 words) <input type="text" name="text" maxlength="200"></label>
      <label>Movement <select name="move"><option value="note">None (note only)</option><option value="toward">Toward</option><option value="away">Away from</option></select></label>
      <label>What <select name="source"><option value="point">A point on the map (click next)</option>${tokens}</select></label></div>`,
    ok: { label: "Apply", callback: (event, button) => ({ text: button.form.elements.text.value, move: button.form.elements.move.value, source: button.form.elements.source.value }) },
    rejectClose: false
  });
  if (!r) return;
  const point = r.move !== "note" && r.source === "point" ? await pickPoint() : null;
  await setCompelled(t, {
    kind: r.move, amber: true, text: `Suggestion: ${r.text}`, spell: true,
    source: r.source === "point" ? null : r.source, point: point ? { x: point.x, y: point.y } : null
  });
}

export async function completeSuggestion(message) {
  const t = await fromUuid(message.getFlag(MODULE_ID, "tokenUuid"));
  if (t) await setCompelled(t, null);
  await markAllowed(message, ["fp-suggest", "fp-suggest-done"], "GM: completed.");
}

/** A Suggestion ends with the Charmed condition. */
export async function onEffectGone(effect) {
  if (!Array.from(effect?.statuses ?? []).includes("charmed")) return;
  const actor = effect.parent?.documentName === "Actor" ? effect.parent : effect.parent?.actor;
  for (const cb of activeCombat()?.combatants ?? []) {
    if (cb.token?.actor?.uuid === actor?.uuid && cb.token.getFlag(MODULE_ID, "compelled")?.spell) await setCompelled(cb.token, null);
  }
}

/* -------------------------------------------- */
/*  GM bar: Compel                               */
/* -------------------------------------------- */

export async function openCompelMenu(tokenDoc) {
  const current = compelledOf(tokenDoc);
  const tokens = Array.from(tokenDoc.parent.tokens).filter(x => x.id !== tokenDoc.id).map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join("");
  const dirs = Object.entries(DIRECTIONS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("");
  const r = await foundry.applications.api.DialogV2.prompt({
    window: { title: `Compel: ${label(tokenDoc)}` },
    content: `<div class="fp-form">
      ${current ? `<p>Now: ${esc(current.text ?? current.kind)}</p>` : ""}
      <label>Kind <select name="kind">${COMPEL_KINDS.map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
      <label>Source <select name="source">${tokens}</select></label>
      <label>Direction <select name="dir">${dirs}</select></label>
      <label>Lasts <select name="until"><option value="targetEnd">Its next turn</option><option value="removed">Until removed</option></select></label></div>`,
    ok: { label: "Apply", callback: (event, button) => { const f = button.form.elements; return { kind: f.kind.value, source: f.source.value, dir: f.dir.value, until: f.until.value }; } },
    rejectClose: false
  });
  if (!r) return;
  if (r.kind === "auto") return setCompelled(tokenDoc, null);
  await setCompelled(tokenDoc, {
    ...compelData(r.kind, r),
    ...(r.until === "removed" || r.kind === "off" ? {} : { time: timing(tokenDoc, r.until) })
  });
}

/** The kinds the GM's Compel menu offers. */
export const COMPEL_KINDS = [["away", "Away from"], ["toward", "Toward"], ["direction", "In a direction"], ["stay", "Can't move"],
  ["daze", "Daze"], ["off", "Switch off (until removed)"], ["auto", "Back to automatic"]];

/** The constraint the menu sets. */
export function compelData(kind, { dir, source }) {
  if (kind === "daze") return { kind: "note", text: "GM: Daze: on this turn only one of move, action or Bonus Action" };
  const words = { away: "must move away", toward: "must move toward", direction: `must move ${DIRECTIONS[dir]}`, stay: "can't move", off: "" };
  return { kind, dir, source: source || null, text: `GM: ${words[kind]}` };
}
