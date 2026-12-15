/**
 * Falling (2024 PHB). dnd5e sets the Falling status and rolls the damage (plummet). Flight Plan asks the GM
 * when to drop, offers the dive into water, and keeps Winged Boots' slow descent.
 */
import { MODULE_ID, record } from "./movement-log.mjs";
import { postCard, markAllowed } from "./cards.mjs";
import { activeCombat, label, origin } from "./tokens.mjs";
import { clearPlan } from "./plan.mjs";
import { floorAt } from "./pricing.mjs";
import { checkHandlers, postCheckCard } from "./checks.mjs";
import { markReaction, reactionUsed } from "./reaction.mjs";
import { FEATHER_FALL, SLOW_FALL, WORN_SLOW_FALL } from "./movement-traits.mjs";
import { featherCasters, levitating } from "./spells.mjs";
import { midJump } from "./jump.mjs";
import { slowFallLine } from "./class-features-core.mjs";

const gmIds = () => ChatMessage.getWhisperRecipients("GM").map(u => u.id);
const norm = s => String(s ?? "").trim().toLowerCase();

const slowFallOf = actor => {
  const items = Array.from(actor?.items ?? []);
  return SLOW_FALL.find(s => items.some(i => norm(i.name) === norm(s.item)))
    ?? WORN_SLOW_FALL.find(s => items.some(i => norm(i.name) === norm(s.item) && i.system?.equipped !== false));
};

export const fallHeight = tokenDoc => Math.max(0, (tokenDoc._source.elevation ?? 0) - floorAt(tokenDoc, tokenDoc._source));

/** GM side: dnd5e set the Falling status on a combatant. */
export async function onFallingEffect(effect) {
  const actor = effect.parent?.documentName === "Actor" ? effect.parent : null;
  if (!actor || !Array.from(effect.statuses ?? []).includes("falling")) return;
  // In the air on purpose: Flight Plan checks again when the move ends.
  if (midJump.has(actor.uuid)) return;
  for (const cb of activeCombat()?.combatants ?? []) {
    const t = cb.token;
    if (t?.actor?.uuid === actor.uuid) await postFallCard(t);
  }
}

/** @param {number|null} p.feet  a drop beyond a wall: the token has no height on the map */
export async function postFallCard(tokenDoc, { feet: drop = null } = {}) {
  // A levitating creature stays aloft.
  if (levitating(tokenDoc)) return;
  const feet = drop ?? fallHeight(tokenDoc);
  await clearPlan(tokenDoc);
  const slow = slowFallOf(tokenDoc.actor);
  if (slow && !drop) await tokenDoc.setFlag(MODULE_ID, "slowFall", slow.feet);
  const casters = slow ? [] : featherCasters(tokenDoc);
  const actor = tokenDoc.actor;
  const monk = slowFallLine({ items: Array.from(actor?.items ?? [], i => i.name), monkLevel: Number(actor?.classes?.monk?.system?.levels) || 0, reactionUsed: !!reactionUsed(tokenDoc) });
  const owners = casters.flatMap(c => game.users?.filter?.(u => c.testUserPermission?.(u, "OWNER")).map(u => u.id) ?? []);
  await postCard({
    kind: "fall", whisper: [...new Set([...gmIds(), ...owners])], title: `Falls ${feet} ft`,
    lines: [
      `${label(tokenDoc)} is falling. The rest of its plan is cleared.`,
      ...(slow ? [drop ? `${slow.item}: lands with no damage. Drop now ignores it.` : `${slow.item}: descends ${slow.feet} ft at the start of each of its turns, no damage. Drop now ignores it.`] : []),
      ...(monk ? [monk] : [])
    ],
    flags: { tokenUuid: tokenDoc.uuid, ...(drop ? { drop } : {}) },
    buttons: [
      { action: "fp-drop", label: "Drop now", icon: "fa-solid fa-arrow-down", gm: true },
      { action: "fp-water", label: "Into water: Athletics", icon: "fa-solid fa-water", data: "ath", gm: true },
      { action: "fp-water", label: "Into water: Acrobatics", icon: "fa-solid fa-water", data: "acr", gm: true },
      ...(slow && !drop ? [{ action: "fp-descend", label: `Descend ${slow.feet} ft`, icon: "fa-solid fa-feather", gm: true }] : []),
      ...casters.map(c => ({ action: "fp-feather", label: `${FEATHER_FALL.spell}: ${label(c)}`, icon: "fa-solid fa-feather-pointed", data: c.uuid, owner: c.uuid }))
    ]
  });
}

const tokenFor = message => fromUuid(message.getFlag(MODULE_ID, "tokenUuid"));

/** The damage card for a fall. dnd5e's own drop needs a token above a surface. */
async function takeFall(tokenDoc, drop) {
  if (!drop) return tokenDoc.plummet?.();
  return dnd5e.rules.postFallDamage([tokenDoc], drop);
}

export async function dropNow(message) {
  const t = await tokenFor(message);
  if (!t) return;
  await t.unsetFlag(MODULE_ID, "slowFall");
  await takeFall(t, message.getFlag(MODULE_ID, "drop"));
  record("fall.drop", { token: t.uuid });
  await markAllowed(message, ["fp-drop", "fp-water", "fp-descend"], "GM: dropped.");
}

export async function intoWater(message, button) {
  const t = await tokenFor(message);
  if (!t) return;
  if (reactionUsed(t)) ui.notifications.warn(`Flight Plan: ${label(t)} has used its Reaction. Roll anyway only if you allow it.`);
  await postCheckCard(t, {
    roll: { type: "skill", key: button.dataset.value }, dc: 15, title: "Dive into water",
    reason: "Uses the Reaction. A success halves the fall damage.", purpose: "water",
    data: { drop: message.getFlag(MODULE_ID, "drop") ?? null }
  });
  await markAllowed(message, ["fp-drop", "fp-water"], "GM: dive check asked.");
}

checkHandlers.water = async (message, check) => {
  const t = await fromUuid(check.tokenUuid);
  if (!t) return;
  await markReaction(t, "Dive into water");
  // postFallDamage uses scene units; the card counts in them too.
  await takeFall(t, check.data?.drop);
  if (check.result?.success) {
    await postCard({ kind: "fallhalf", whisper: gmIds(), title: "Dive succeeded", lines: [`Halve ${label(t)}'s fall damage when you apply it.`], flags: { tokenUuid: t.uuid } });
  }
};

/** Slow descent: one turn's worth. */
export async function descend(tokenDoc) {
  const feet = tokenDoc.getFlag(MODULE_ID, "slowFall");
  if (!feet) return;
  const floor = floorAt(tokenDoc, tokenDoc._source);
  const to = Math.max(floor, tokenDoc._source.elevation - feet);
  await tokenDoc.move([{ ...origin(tokenDoc), elevation: to, action: "displace" }], { autoRotate: false });
  record("fall.descend", { token: tokenDoc.uuid, to });
  if (to <= floor) await tokenDoc.unsetFlag(MODULE_ID, "slowFall");
}

export async function descendButton(message) {
  const t = await tokenFor(message);
  if (t) await descend(t);
}
