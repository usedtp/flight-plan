/**
 * Disengage (2024 PHB, Actions): the creature's movement doesn't provoke Opportunity Attacks for the rest of the turn.
 * Marked per turn on the token's ledger. Set by:
 *   - an activity or item named Disengage (Cunning Action: Disengage, the Disengage action), Patient Defense,
 *     Evasive Footwork, or Step of the Wind
 *     with a Focus Point spent (the free Step of the Wind, Dash only, does not Disengage);
 *   - Nimble Escape (Disengage or Hide): the GM picks on a card;
 *   - the Disengage button on the Flight Plan bar.
 * While a token is disengaged, its moves never pause for, or post, an Opportunity Attack.
 */
import { grappleOn } from "./hold-core.mjs";
import { log } from "./diag.mjs";
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { activeCombat, label, ledger, updateLedger } from "./tokens.mjs";
import { notifyOwners, postCard } from "./cards.mjs";
import { guardianOnDisengage } from "./strikes.mjs";
import { disengageRefusal, easyGround } from "./book-moves-core.mjs";
import { activeEffects } from "./fear.mjs";
import { timing } from "./blocks.mjs";

/**
 * Features that take the Disengage action without the word in their name (M16), checked against the 2024 PHB:
 * Patient Defense, both versions (p136; dnd5e 6.1.2 activities on "Monk's Focus"), Evasive Footwork (p128).
 */
export const GRANTS_DISENGAGE = ["Patient Defense", "Evasive Footwork"];
const grants = new RegExp(`\\b(${GRANTS_DISENGAGE.join("|")})\\b`, "i");

/** Name of an activity or item, and what it means for Disengage: "yes", "ask" or null. */
export function disengageKind(names) {
  const text = names.filter(Boolean).join(" | ");
  if (/\bnimble escape\b/i.test(text)) return "ask";
  if (/\bdisengage\b/i.test(text) || /\bstep of the wind\b/i.test(text) || grants.test(text)) return "yes";
  return null;
}

/** Free Step of the Wind (Monk, Dash only, no Focus Point spent): not Disengage. The Focus Point versions are (2024 PHB). */
export function isFreeStepOfTheWind(activity) {
  const name = activity?.name ?? "";
  return /\bstep of the wind\b/i.test(name) && !/\bdisengage\b/i.test(name) && !activity?.consumption?.targets?.length;
}

export const isDisengaged = tokenDoc => !!ledger(tokenDoc).disengaged;

/** The combatant token of an actor in the active combat, preferring the one whose turn it is. */
function combatTokenOf(actor) {
  const c = activeCombat();
  if (!c || !actor) return null;
  const mine = c.combatants.filter(cb => cb.token && (cb.actor === actor || cb.actorId === actor.id || cb.token.actor === actor));
  return (mine.find(cb => cb.id === c.combatant?.id) ?? mine[0])?.token ?? null;
}

/** Escape Artist (Boon of Speed) takes the Disengage action. With grappling on, grapple.mjs handles it. */
const takesEscape = names => names.some(n => /\b(escape artist|boon of speed)\b/i.test(n ?? ""));

/** dnd5e.postUseActivity, in the browser of whoever used it. */
export function onActivityUsed(activity) {
  const names = [activity?.name, activity?.item?.name];
  const kind = disengageKind(names) ?? (!grappleOn() && takesEscape(names) ? "yes" : null);
  if (!kind || isFreeStepOfTheWind(activity)) return;
  const tokenDoc = combatTokenOf(activity.actor);
  if (!tokenDoc) return;
  const source = activity.item?.name ?? activity.name;
  sendToGM({ type: "disengage", tokenUuid: tokenDoc.uuid, kind, source });
}

/** Bar button: mark (or clear, GM only) Disengage for this turn. */
export function requestDisengage(tokenDoc) {
  if (game.user.isGM) return setDisengaged(tokenDoc, !isDisengaged(tokenDoc), "GM");
  if (sendToGM({ type: "disengage", tokenUuid: tokenDoc.uuid, kind: "yes", source: "Disengage action" }) !== "sent") {
    ui.notifications.warn("Flight Plan: no GM is online to record Disengage.");
  }
}

/** GM side: a Disengage message from any browser. */
export async function onDisengage(msg) {
  const tokenDoc = await fromUuid(msg.tokenUuid);
  if (!tokenDoc) return;
  if (msg.kind === "ask") {
    await postCard({
      kind: "nimble",
      whisper: ChatMessage.getWhisperRecipients("GM").map(u => u.id),
      title: "Nimble Escape",
      lines: [`${label(tokenDoc)} used ${msg.source}: Disengage or Hide?`, "Disengage: its movement this turn provokes no Opportunity Attacks."],
      flags: { tokenUuid: tokenDoc.uuid },
      buttons: [
        { action: "fp-disengage", label: "Disengage", icon: "fa-solid fa-person-walking-arrow-right" },
        { action: "fp-hide", label: "Hide", icon: "fa-solid fa-eye-slash" }
      ]
    });
    return;
  }
  return setDisengaged(tokenDoc, true, msg.source);
}

export async function setDisengaged(tokenDoc, on, source) {
  if (!activeCombat(tokenDoc.parent)) return;
  const refused = on ? disengageRefusal(activeEffects(tokenDoc.actor).map(e => e.name)) : null;
  if (refused) {
    ui.notifications.warn(`Flight Plan: ${label(tokenDoc)}. ${refused}.`);
    notifyOwners(tokenDoc, refused);
    return;
  }
  const was = isDisengaged(tokenDoc);
  await updateLedger(tokenDoc, { disengaged: on, note: on ? `Disengage (${source})` : "Disengage removed" });
  record("disengage", { token: tokenDoc.uuid, on, source });
  if (on && tokenDoc.hasPlayerOwner) notifyOwners(tokenDoc, "Disengage: your movement this turn provokes no Opportunity Attacks.");
  log().info("disengage", { token: tokenDoc.uuid, on, source });
  // Faerie Trod Trotter: Difficult Terrain costs no extra for the rest of this turn.
  if (on && !was && easyGround(Array.from(tokenDoc.actor?.items ?? [], i => i.name))) {
    await tokenDoc.actor.createEmbeddedDocuments("ActiveEffect", [{
      name: "Faerie Trod Trotter", img: "icons/svg/wingfoot.svg",
      system: { changes: [{ key: "system.attributes.movement.ignoredDifficultTerrain", type: "add", value: "all" }] },
      flags: { [MODULE_ID]: { speed: { id: "trod", time: timing(tokenDoc, "turnEnd") } } }
    }]);
  }
  // Sentinel: Guardian answers the Disengage action.
  if (on && !was) await guardianOnDisengage(tokenDoc);
}
