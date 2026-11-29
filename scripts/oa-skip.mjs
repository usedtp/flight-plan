/**
 * An Opportunity Attack that does not happen (no sight, Flyby, Agile): tell only the GM, who may allow it anyway.
 */
import { MODULE_ID, record } from "./movement-log.mjs";
import { postCard } from "./cards.mjs";
import { label } from "./tokens.mjs";
import { markReaction, reactionUsed } from "./reaction.mjs";
import { openStrike } from "./strikes.mjs";

export const skipLine = (hostile, why) => `${label(hostile)}: no Opportunity Attack (${why}).`;

/** @param {{hostile: TokenDocument, why: string}[]} skipped */
export function postSkipCard(tokenDoc, skipped, planId = null) {
  return postCard({
    kind: "oaskip",
    whisper: ChatMessage.getWhisperRecipients("GM").map(u => u.id),
    title: "No Opportunity Attack",
    lines: [`${label(tokenDoc)} leaves reach.`, ...skipped.map(s => skipLine(s.hostile, s.why))],
    flags: { tokenUuid: tokenDoc.uuid, planId, hostiles: skipped.map(s => s.hostile.uuid) },
    buttons: skipped.map(s => ({ action: "fp-oa-anyway", label: `Allow the attack anyway (${label(s.hostile)})`, icon: "fa-solid fa-unlock-keyhole", data: s.hostile.uuid, gm: true }))
  });
}

/** GM: the attack happens after all. */
export async function allowSkipped(uuid, message = null) {
  const h = await fromUuid(uuid);
  if (!h) return;
  if (reactionUsed(h)) return ui.notifications.warn(`Flight Plan: ${label(h)} has already used their Reaction.`);
  await markReaction(h, "Opportunity Attack");
  const moverUuid = message?.getFlag(MODULE_ID, "tokenUuid");
  openStrike(h, moverUuid ? await fromUuid(moverUuid) : null, { messageId: message?.id });
  h.actor?.sheet?.render(true);
  record("override", { token: uuid, who: game.user.name, what: "Opportunity Attack allowed", flag: MODULE_ID });
  ui.notifications.info(`Flight Plan: ${label(h)} may make the Opportunity Attack.`);
}
