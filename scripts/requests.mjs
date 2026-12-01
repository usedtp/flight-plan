/**
 * Player requests that need the GM:
 * - Extra movement: amount, reason and duration. GM approves or denies.
 * - Back: undo the last leg moved this turn. Immediate, unless that leg involved the GM
 *   (Opportunity Attack or movement ran out), then the GM approves.
 */
import { log } from "./diag.mjs";
import { MODULE_ID, CHANNEL, record, sendToGM } from "./movement-log.mjs";
import { label, turnKey, updateLedger } from "./tokens.mjs";
import { gmOnly, handlers, postCard } from "./cards.mjs";
import { getPlan, savePlan } from "./plan.mjs";

const gm = () => ChatMessage.getWhisperRecipients("GM").map(u => u.id);
const notify = (tokenDoc, text) => game.socket.emit(CHANNEL, { type: "notify", tokenUuid: tokenDoc.uuid, text });

export const DURATIONS = {
  turn: "This turn",
  rounds: "Rounds",
  minutes: "Minutes",
  permanent: "Until removed"
};

export function describeDuration(d) {
  if (d.units === "turn") return "this turn";
  if (d.units === "permanent") return "until removed";
  return `${d.value} ${d.units === "rounds" ? (d.value === 1 ? "round" : "rounds") : (d.value === 1 ? "minute" : "minutes")}`;
}

/* -------------------------------------------- */
/*  Extra movement                              */
/* -------------------------------------------- */

/** Player: open the request form and send it to the GM. */
export async function requestExtraMovement(tokenDoc) {
  const content = `
    <div class="fp-form">
      <label>Extra movement (ft) <input type="number" name="amount" value="10" min="5" step="5"></label>
      <label>Reason <input type="text" name="reason" maxlength="120" placeholder="e.g. Longstrider, Dash, Step of the Wind"></label>
      <label>How long
        <select name="units">${Object.entries(DURATIONS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
      </label>
      <label>Number of rounds or minutes <input type="number" name="value" value="1" min="1"></label>
    </div>`;
  const result = await foundry.applications.api.DialogV2.prompt({
    window: { title: "Request extra movement" },
    content,
    ok: {
      label: "Send to GM",
      callback: (event, button) => {
        const f = button.form.elements;
        return { amount: Number(f.amount.value) || 0, reason: String(f.reason.value || "").trim(), units: f.units.value, value: Math.max(1, Number(f.value.value) || 1) };
      }
    },
    rejectClose: false
  });
  if (!result) return;
  if (result.amount <= 0) return ui.notifications.warn("Flight Plan: enter how many feet.");
  if (!result.reason) return ui.notifications.warn("Flight Plan: enter a reason for the GM.");
  const outcome = sendToGM({ type: "extraRequest", tokenUuid: tokenDoc.uuid, amount: result.amount, reason: result.reason, duration: { units: result.units, value: result.value } });
  record("extra.request", { token: tokenDoc.uuid, ...result });
  if (outcome === "sent") ui.notifications.info("Request sent to the GM.");
  else ui.notifications.warn("No GM is online. Ask again when the GM is back.");
}

/** GM: post the approval card. */
export async function onExtraRequest(msg) {
  const tokenDoc = await fromUuid(msg.tokenUuid);
  if (!tokenDoc) return;
  const user = game.users.get(msg.from);
  return postCard({
    kind: "extra",
    whisper: gm(),
    title: "Extra movement request",
    lines: [
      `${label(tokenDoc)} asks for +${msg.amount} ft for ${describeDuration(msg.duration)}.`,
      `Reason: ${msg.reason}`,
      user ? `Sent by ${user.name}.` : ""
    ].filter(Boolean),
    flags: { tokenUuid: tokenDoc.uuid, amount: msg.amount, reason: msg.reason, duration: msg.duration, turn: turnKey() },
    buttons: [
      { action: "fp-extra-yes", label: "Approve", icon: "fa-solid fa-check" },
      { action: "fp-extra-no", label: "Deny", icon: "fa-solid fa-xmark" }
    ]
  });
}

/** GM: apply an approved request. This turn only goes on the turn's movement; longer uses an effect. */
export async function approveExtra(message) {
  const f = message.flags[MODULE_ID];
  const tokenDoc = await fromUuid(f.tokenUuid);
  if (!tokenDoc) return;
  if (f.duration.units === "turn") {
    await updateLedger(tokenDoc, { bonus: f.amount, note: `${f.reason} (+${f.amount} ft)` });
  } else {
    const c = game.combat;
    const data = {
      name: `${f.reason} (+${f.amount} ft)`,
      img: "icons/svg/wingfoot.svg",
      origin: tokenDoc.actor.uuid,
      system: { changes: [{ key: "system.attributes.movement.bonus", type: "add", value: ` + ${f.amount}` }] },
      flags: { [MODULE_ID]: { extra: true } }
    };
    if (f.duration.units !== "permanent") {
      data.duration = { value: f.duration.value, units: f.duration.units };
      if (c) data.start = { combat: c.id, round: c.round, turn: c.turn };
    }
    await tokenDoc.actor.createEmbeddedDocuments("ActiveEffect", [data]);
  }
  await markDone(message, "Approved");
  notify(tokenDoc, `GM approved +${f.amount} ft (${f.reason}) for ${describeDuration(f.duration)}.`);
  record("extra.approved", f);
}

export async function denyExtra(message) {
  const f = message.flags[MODULE_ID];
  const tokenDoc = await fromUuid(f.tokenUuid);
  await markDone(message, "Denied");
  if (tokenDoc) notify(tokenDoc, `GM denied +${f.amount} ft (${f.reason}).`);
  record("extra.denied", f);
}

/* -------------------------------------------- */
/*  Next / Back                                 */
/* -------------------------------------------- */

/** Legs moved this turn, most recent last. */
export function movedLegs(tokenDoc) {
  const d = tokenDoc.getFlag(MODULE_ID, "done");
  return d?.key === turnKey() ? d.legs ?? [] : [];
}

/** GM: remember a leg that just moved, so Back can undo it. */
export async function recordLeg(tokenDoc, leg) {
  const legs = [...movedLegs(tokenDoc), leg];
  await tokenDoc.setFlag(MODULE_ID, "done", { key: turnKey(), legs });
}

/** Player: ask to undo the last leg. */
export function requestBack(tokenDoc) {
  if (!movedLegs(tokenDoc).length) return ui.notifications.info("Flight Plan: nothing to undo this turn.");
  if (sendToGM({ type: "back", tokenUuid: tokenDoc.uuid }) !== "sent") ui.notifications.warn("Flight Plan: no GM is online to undo your move.");
}

/** GM: undo now, or ask the GM first if that leg involved the GM. */
export async function onBack(msg) {
  const tokenDoc = await fromUuid(msg.tokenUuid);
  if (!tokenDoc) return;
  const last = movedLegs(tokenDoc).at(-1);
  if (!last) return;
  if (!last.gmEvent) return undoLastLeg(tokenDoc);
  await postCard({
    kind: "back",
    whisper: gm(),
    title: "Undo request",
    lines: [`${label(tokenDoc)} wants to undo their last move.`, `That move involved you: ${last.gmEvent}.`],
    flags: { tokenUuid: tokenDoc.uuid },
    buttons: [
      { action: "fp-back-yes", label: "Allow undo", icon: "fa-solid fa-rotate-left" },
      { action: "fp-back-no", label: "Refuse", icon: "fa-solid fa-xmark" }
    ]
  });
}

/** GM: revert the last leg's moves and put it back at the front of the plan. */
export async function undoLastLeg(tokenDoc) {
  const legs = movedLegs(tokenDoc);
  const last = legs.at(-1);
  if (!last) return;
  let undone = 0;
  for (const id of [...(last.movementIds ?? [])].reverse()) {
    try { if (await tokenDoc.revertRecordedMovement(id)) undone++; } catch (err) { log().error("back", err, { id }); }
  }
  const plan = getPlan(tokenDoc);
  let rest = plan?.legs ?? [];
  if (last.leftover && rest.length) rest = rest.slice(1); // the unreached part is replaced by the full leg
  await savePlan(tokenDoc, [{ waypoints: last.waypoints }, ...rest], { armed: false });
  await tokenDoc.setFlag(MODULE_ID, "done", { key: turnKey(), legs: legs.slice(0, -1) });
  notify(tokenDoc, "Last move undone. It's back in your plan.");
  record("back.undone", { token: tokenDoc.uuid, undone, leg: last });
}

export async function markDone(message, text) {
  const html = message.content.replace(/<div class="fp-buttons">[\s\S]*?<\/div>/, `<p class="fp-line"><b>${text}</b></p>`);
  await message.update({ content: html });
}

/** Card buttons for these requests. Registered by main.mjs and by the dry run (Waiting for you answers through them). */
export function registerRequestButtons() {
  handlers["fp-extra-yes"] = gmOnly(m => approveExtra(m));
  handlers["fp-extra-no"] = gmOnly(m => denyExtra(m));
  handlers["fp-back-yes"] = gmOnly(async m => {
    const t = await fromUuid(m.getFlag(MODULE_ID, "tokenUuid"));
    if (t) await undoLastLeg(t);
    await markDone(m, "Undo allowed");
  });
  handlers["fp-back-no"] = gmOnly(async m => {
    const t = await fromUuid(m.getFlag(MODULE_ID, "tokenUuid"));
    if (t) notify(t, "The GM kept your last move.");
    await markDone(m, "Undo refused");
  });
}
