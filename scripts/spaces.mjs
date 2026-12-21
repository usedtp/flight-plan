/**
 * Moving around other creatures (2024 PHB, Combat). dnd5e's movement automation blocks and prices creature
 * spaces; Flight Plan adds what it lacks: a move can't willingly end in another creature's space, and a
 * creature that ends its turn there anyway is Prone unless it is Tiny or larger than the other creature.
 */
import { MODULE_ID, record } from "./movement-log.mjs";
import { postCard, markAllowed } from "./cards.mjs";
import { label, origin, spaceCenters } from "./tokens.mjs";
import { enemyOnlyForm, mayShare } from "./book-moves-core.mjs";

const SIZES = ["tiny", "sm", "med", "lg", "huge", "grg"];
const sizeOf = t => { const i = SIZES.indexOf(t.actor?.system?.traits?.size); return i < 0 ? 2 : i; };

export function creatureSpacesOn() {
  try { return game.settings.get(MODULE_ID, "creatureSpaces") !== false; } catch { return false; }
}

/** A rider and its mount share a space. */
export const linked = (a, b) => a?.getFlag?.(MODULE_ID, "mountedOn") === b?.id || b?.getFlag?.(MODULE_ID, "mountedOn") === a?.id;

/** The creature whose space this position overlaps, or null. */
export function occupantAt(mover, pos, ignore = []) {
  return occupantsAt(mover, pos, ignore)[0] ?? null;
}

/** Every creature whose space overlaps the mover's space at pos (Deadly Leap lands on all of them). */
export function occupantsAt(mover, pos, ignore = []) {
  const size = canvas.grid.size;
  const mine = spaceCenters(mover, pos);
  const elevation = pos.elevation ?? mover._source?.elevation ?? 0;
  return Array.from(mover.parent?.tokens ?? []).filter(t => {
    if (t.id === mover.id || ignore.includes(t.id) || linked(mover, t) || !t.actor || t.hidden || t.actor.statuses?.has("dead")) return false;
    const at = origin(t);
    if (Math.abs((at.elevation ?? 0) - elevation) >= canvas.grid.distance) return false;
    return spaceCenters(t, at).some(c => mine.some(m => Math.abs(m.x - c.x) < size / 2 && Math.abs(m.y - c.y) < size / 2));
  });
}

const FORMS = ["air form", "water form", "fire form"];

/** What a creature's stat block says about sharing spaces: its item names, swarm size, and an enemy-only form. */
export function spaceProfile(tokenDoc) {
  const items = Array.from(tokenDoc?.actor?.items ?? []);
  const form = items.find(i => FORMS.includes(String(i.name).toLowerCase()));
  return { items: items.map(i => i.name), swarm: tokenDoc?.actor?.system?.details?.type?.swarm || false, enemyOnly: enemyOnlyForm(form?.system?.description?.value) };
}

/** May this creature stop in the other's space (Swarm, Air Form, Water Form, Fire Form)? */
export const mayStopIn = (mover, other) => mayShare(spaceProfile(mover), spaceProfile(other), { enemy: mover.disposition !== other.disposition });

/** The creatures whose space this one may stop in. */
export const sharers = mover => Array.from(mover?.parent?.tokens ?? []).filter(t => t.id !== mover.id && t.actor && mayStopIn(mover, t)).map(t => t.id);

/** GM side, as a creature's turn ends. */
export async function onTurnEndSpaces(tokenDoc) {
  if (!creatureSpacesOn() || !tokenDoc?.actor || sizeOf(tokenDoc) === 0) return;
  const other = occupantAt(tokenDoc, origin(tokenDoc), sharers(tokenDoc));
  if (!other || sizeOf(tokenDoc) > sizeOf(other) || tokenDoc.actor.statuses.has("prone")) return;
  await tokenDoc.actor.toggleStatusEffect("prone", { active: true });
  record("spaces.prone", { token: tokenDoc.uuid, other: other.uuid });
  await postCard({
    kind: "spaces", whisper: ChatMessage.getWhisperRecipients("GM").map(u => u.id), title: "Ended turn in a creature's space",
    lines: [`${label(tokenDoc)} ended its turn in ${label(other)}'s space and is Prone.`],
    flags: { tokenUuid: tokenDoc.uuid },
    buttons: [{ action: "fp-unprone", label: "Undo Prone", icon: "fa-solid fa-rotate-left", gm: true }]
  });
}

export async function undoProne(message) {
  const t = await fromUuid(message.getFlag(MODULE_ID, "tokenUuid"));
  await t?.actor?.toggleStatusEffect("prone", { active: false });
  await markAllowed(message, ["fp-unprone"], "GM: Prone removed");
}

/** dnd5e's blocking and Difficult Terrain tests: a rider and its mount don't count to each other. */
export function dropLinked(gridSpace, token, options, found) {
  for (const t of Array.from(found ?? [])) if (linked(token?.document, t?.document)) found.delete(t);
}
