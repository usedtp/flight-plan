/**
 * Book data check: finds known wrong effects on actors in the world and offers the GM a fix on that actor.
 * The rules are in data-check-core.mjs. Nothing here edits a compendium.
 * Answers are kept in the actor flag flight-plan.dataCheck {<row id>: "fixed" | "left"}.
 */
import { log } from "./diag.mjs";
import { MODULE_ID } from "./movement-log.mjs";
import { postCard, markAllowed } from "./cards.mjs";
import { fixChanges, scan } from "./data-check-core.mjs";

const changesOf = e => (e.system?.changes ?? e.changes ?? []).map(c => (c.toObject?.() ?? { ...c }));
const gmIds = () => ChatMessage.getWhisperRecipients("GM").map(u => u.id);
const asked = new Set();

/** The plain shape the rules read. */
export const shape = actor => ({
  flags: { dataCheck: actor.getFlag?.(MODULE_ID, "dataCheck") ?? {} },
  effects: Array.from(actor.effects ?? []).map(e => ({ name: e.name, changes: changesOf(e) }))
});

/** Post one GM-only card for an actor if the scan finds something new. */
export async function checkActor(actor) {
  if (!game.user.isActiveGM || !actor) return null;
  const found = scan(shape(actor));
  const key = `${actor.uuid}:${found.map(f => f.id).join(",")}`;
  if (!found.length || asked.has(key)) return null;
  asked.add(key);
  return postCard({
    kind: "datacheck", whisper: gmIds(), title: `Book data: ${actor.name}`,
    lines: found.map(f => f.label),
    muted: ["Fix changes this actor's copy of the effect only. Nothing in a compendium changes."],
    buttons: [
      ...(found.some(f => f.fix) ? [{ action: "fp-data-fix", label: "Fix on this actor", icon: "fa-solid fa-wrench", gm: true }] : []),
      { action: "fp-data-leave", label: "Leave it", icon: "fa-solid fa-xmark", gm: true }
    ],
    flags: { dataCheck: { actorUuid: actor.uuid, ids: found.map(f => f.id) } }
  });
}

/** Every actor in the world, once, at the active GM's ready. */
export async function checkWorld() {
  if (!game.user.isActiveGM) return;
  for (const actor of game.actors ?? []) await checkActor(actor);
}

export const onItemAdded = item => item?.parent?.documentName === "Actor" ? checkActor(item.parent) : null;

async function answer(message, how) {
  const info = message.getFlag(MODULE_ID, "dataCheck");
  const actor = info ? await fromUuid(info.actorUuid) : null;
  if (!actor) return ui.notifications.warn("Flight Plan: that actor is gone.");
  const done = { ...(actor.getFlag(MODULE_ID, "dataCheck") ?? {}) };
  const found = scan(shape(actor)).filter(f => info.ids.includes(f.id));
  for (const f of found) {
    if (how === "fix" && f.fix) {
      const e = Array.from(actor.effects).find(x => x.name === f.effect);
      if (e) await e.update({ "system.changes": fixChanges(f.id, changesOf(e)) });
      done[f.id] = "fixed";
      log().info?.(`data check: fixed ${f.id} on ${actor.name}`);
    } else done[f.id] = "left";
  }
  await actor.setFlag(MODULE_ID, "dataCheck", done);
  await markAllowed(message, ["fp-data-fix", "fp-data-leave"], how === "fix" ? "GM: fixed on this actor" : "GM: left as it is");
}

export const dataFixButton = m => answer(m, "fix");
export const dataLeaveButton = m => answer(m, "leave");
