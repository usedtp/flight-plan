/**
 * GM movement overrides (rule of cool). Any token, any time, in or out of its turn.
 * Stored on the token: flags.flight-plan.override = { combat, allow, free, noPause, terrain, turn }
 *   allow    run red segments as drawn (movement still counts)
 *   free     ignore cost and limits, use no movement, no pauses
 *   noPause  no Opportunity Attack pauses
 *   terrain  price as normal ground (distance only)
 * An override lasts one move, unless "until end of turn" (then `turn` holds that turn's key).
 * Every override is written to the movement log.
 */
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { notifyOwners } from "./gm-messages.mjs";
import { postCard, markAllowed } from "./cards.mjs";
import { actionsOf, label, ledger, remainingFor, tokenSpeed, turnKey, updateLedger, usedThisTurn, writeLedger } from "./tokens.mjs";
import { getPlan } from "./plan-store.mjs";
import { dragSurcharge } from "./grapple.mjs";
import { openWallAnswers, wallCrossingOn } from "./walls.mjs";

export const CHOICES = { allow: "Allow this plan", free: "Free move", noPause: "No pauses", terrain: "Ignore terrain" };
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const gm = () => ChatMessage.getWhisperRecipients("GM").map(u => u.id);

export function getOverride(tokenDoc) {
  const o = tokenDoc?.getFlag(MODULE_ID, "override");
  if (!o || o.combat !== game.combat?.id) return null;
  if (o.turn && o.turn !== turnKey()) return null;
  return Object.keys(CHOICES).some(k => o[k]) ? o : null;
}

export const describeOverride = o => Object.entries(CHOICES).filter(([k]) => o?.[k]).map(([, v]) => v).join(", ");

const logOverride = (tokenDoc, what, card = null) =>
  record("override", { token: tokenDoc.uuid, who: game.user.name, what, card });

/** GM: add choices to a token's override. */
export async function setOverride(tokenDoc, choices, { untilEnd = false, card = null } = {}) {
  if (!game.user.isGM) return;
  const prev = getOverride(tokenDoc);
  const next = { combat: game.combat?.id, turn: untilEnd ? turnKey() : prev?.turn ?? null };
  for (const k of Object.keys(CHOICES)) next[k] = !!(choices[k] || prev?.[k]);
  await tokenDoc.unsetFlag(MODULE_ID, "override");
  await tokenDoc.setFlag(MODULE_ID, "override", next);
  logOverride(tokenDoc, `${describeOverride(next)}${next.turn ? " until end of turn" : ""}`, card);
}

export async function clearOverride(tokenDoc) {
  if (tokenDoc.getFlag(MODULE_ID, "override")) await tokenDoc.unsetFlag(MODULE_ID, "override");
}

/** After a move: a one-move override is spent. */
export async function consumeOverride(tokenDoc) {
  const o = getOverride(tokenDoc);
  if (o && !o.turn) await clearOverride(tokenDoc);
}

/** Count a recorded movement as `feet` of movement used instead of its recorded cost. */
export async function countAs(tokenDoc, movementId, feet) {
  if (!movementId) return;
  const l = ledger(tokenDoc);
  await writeLedger(tokenDoc, { ...l, counted: { ...(l.counted ?? {}), [movementId]: feet } });
}

/** Set the movement left this turn to any value. */
export async function setMovementLeft(tokenDoc, value) {
  if (!game.user.isGM || !Number.isFinite(value) || value < 0) return;
  const actions = actionsOf(getPlan(tokenDoc)?.legs.flatMap(l => l.waypoints) ?? []);
  const l = ledger(tokenDoc);
  const now = tokenSpeed(tokenDoc, actions) + l.bonus - l.extra - usedThisTurn(tokenDoc);
  await updateLedger(tokenDoc, { bonus: value - now, ended: false, note: `GM set movement left to ${value} ft` });
  logOverride(tokenDoc, `Movement left set to ${value} ft`);
  return remainingFor(tokenDoc, actions);
}

/** A move Flight Plan did not run (a GM drag, for example). */
export async function onOtherMove(tokenDoc, movement) {
  if (movement?.method === "undo") return;
  const o = getOverride(tokenDoc);
  const drag = dragSurcharge(tokenDoc);
  const passed = movement.passed ?? {};
  if (drag && !o?.free && Number.isFinite(passed.distance)) {
    // A dragged move: add 1 ft per foot (to the distance alone when terrain is ignored).
    const distance = passed.distance + (movement.pending?.distance ?? 0);
    const cost = o?.terrain ? distance : (passed.cost ?? passed.distance) + (movement.pending?.cost ?? 0);
    await countAs(tokenDoc, movement.id, cost + distance * drag);
    if (o) await consumeOverride(tokenDoc);
    return;
  }
  if (!o) return;
  if (o.free) await countAs(tokenDoc, movement.id, 0);
  else if (o.terrain && Number.isFinite(movement.passed?.distance)) {
    // A drag with waypoints arrives in parts under one id: count the whole path now.
    await countAs(tokenDoc, movement.id, movement.passed.distance + (movement.pending?.distance ?? 0));
  }
  await consumeOverride(tokenDoc);
}

/** Set by features.mjs (class features), so this file need not import it. */
export const surge = { has: () => false, open: null };

/** Set by features.mjs (Reverse Gravity), so this file need not import it. */
export const gravity = { open: null };

/** GM bar: the Override menu. */
export async function openOverrideMenu(tokenDoc) {
  const o = getOverride(tokenDoc);
  const boxes = Object.entries(CHOICES)
    .map(([k, v]) => `<label class="fp-report-row"><input type="checkbox" name="${k}"${o?.[k] ? " checked" : ""}> ${esc(v)}</label>`).join("");
  const content = `<div class="fp-form">${boxes}
    <label class="fp-report-row"><input type="checkbox" name="untilEnd"${o?.turn ? " checked" : ""}> Until end of turn (otherwise one move)</label>
    <label>Set movement left (ft, blank to keep) <input type="number" name="left" min="0" step="5"></label>
    <p class="hint">Untick everything to remove the override.</p></div>`;
  const result = await foundry.applications.api.DialogV2.prompt({
    window: { title: `Override: ${label(tokenDoc)}` },
    content,
    buttons: [
      ...(wallCrossingOn() ? [{ action: "walls", label: "Wall answers" }] : []),
      ...(surge.has(tokenDoc.actor) ? [{ action: "surge", label: "Wild Magic Surge" }] : []),
      ...(gravity.open ? [{ action: "gravity", label: "Reverse Gravity" }] : [])
    ],
    ok: {
      label: "Apply",
      callback: (event, button) => {
        const f = button.form.elements;
        const out = { untilEnd: f.untilEnd.checked, left: f.left.value === "" ? null : Number(f.left.value) };
        for (const k of Object.keys(CHOICES)) out[k] = f[k].checked;
        return out;
      }
    },
    rejectClose: false
  });
  if (!result) return;
  if (result === "walls") return openWallAnswers(tokenDoc.parent);
  if (result === "surge") return surge.open(tokenDoc);
  if (result === "gravity") return gravity.open(tokenDoc);
  await clearOverride(tokenDoc);
  if (Object.keys(CHOICES).some(k => result[k])) await setOverride(tokenDoc, result, { untilEnd: result.untilEnd });
  if (result.left !== null) await setMovementLeft(tokenDoc, result.left);
}

/** Player: ask the GM to allow a path that is longer than the movement left. */
export function askAllow(tokenDoc) {
  const outcome = sendToGM({ type: "allowRequest", tokenUuid: tokenDoc.uuid });
  if (outcome === "sent") ui.notifications.info("Request sent to the GM.");
  else ui.notifications.warn("No GM is online. Ask again when the GM is back.");
  return outcome;
}

export async function onAllowRequest(msg) {
  const tokenDoc = await fromUuid(msg.tokenUuid);
  const user = game.users.get(msg.from);
  if (!tokenDoc || (user && !user.isGM && !tokenDoc.testUserPermission(user, "OWNER"))) return;
  return postCard({
    kind: "allow",
    whisper: gm(),
    title: "Ask to allow",
    lines: [`${label(tokenDoc)} asks to run a path past their movement or the rules.`, user ? `Sent by ${user.name}.` : ""].filter(Boolean),
    flags: { tokenUuid: tokenDoc.uuid },
    buttons: [
      { action: "fp-allow-yes", label: "Allow", icon: "fa-solid fa-check" },
      { action: "fp-allow-no", label: "Refuse", icon: "fa-solid fa-xmark" }
    ]
  });
}

export async function answerAllow(message, yes) {
  const tokenDoc = await fromUuid(message.getFlag(MODULE_ID, "tokenUuid"));
  if (!tokenDoc) return;
  if (yes) await setOverride(tokenDoc, { allow: true }, { card: message.id });
  else record("override.refused", { token: tokenDoc.uuid, card: message.id });
  await markAllowed(message, ["fp-allow-yes", "fp-allow-no"], yes ? "GM: allowed" : "GM: refused");
  notifyOwners(tokenDoc, yes ? "The GM allowed your path. Press Next." : "The GM did not allow your path.");
}
