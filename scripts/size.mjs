/*
 * Token size follows the creature's size (05e 28.3c): Large Form, Enlarge/Reduce, Polymorph, Wild Shape and the rest.
 * The active GM's browser resizes the tokens on the viewed scene when a size changes while it is watching.
 */
import { MODULE_ID, record } from "./movement-log.mjs";
import { postCard } from "./cards.mjs";
import { findFootprint, noRoomText } from "./size-core.mjs";
import { footprint, creatureAt, displace, wallBetween } from "./forced.mjs";
import { label } from "./tokens.mjs";

const SIZES = { tiny: 0.5, sm: 1, med: 1, lg: 2, huge: 3, grg: 4 };
const known = new Map();
const widthOf = size => CONFIG.DND5E?.actorSizes?.[size]?.token ?? SIZES[size] ?? 1;
const sizeOf = actor => actor?.system?.traits?.size;

/** The size each creature on the scene has now, so only a later change resizes its token. */
export function watchSize(tokenDoc) {
  const actor = tokenDoc?.actor;
  if (actor && sizeOf(actor) && !known.has(actor.uuid)) known.set(actor.uuid, sizeOf(actor));
}
export const watchScene = () => { for (const t of Array.from(globalThis.canvas?.scene?.tokens ?? [])) watchSize(t); };

const effectName = actor => Array.from(actor.appliedEffects ?? actor.effects ?? [])
  .find(e => !e.disabled && (e.system?.changes ?? e.changes ?? []).some(c => c.key === "system.traits.size"))?.name ?? null;

/** A wall inside the footprint, or another creature in it. */
function blocked(tokenDoc, spot) {
  for (let x = 0; x < spot.w; x++) {
    for (let y = 0; y < spot.h; y++) {
      const here = { x: spot.x + x, y: spot.y + y, w: 1, h: 1 };
      if (x && wallBetween({ ...here, x: here.x - 1 }, here)) return true;
      if (y && wallBetween({ ...here, y: here.y - 1 }, here)) return true;
    }
  }
  return !!creatureAt(tokenDoc, spot);
}

async function resizeToken(tokenDoc, actor) {
  const want = widthOf(sizeOf(actor));
  const old = footprint(tokenDoc);
  if (old.w === want && old.h === want) return;
  const name = effectName(actor);
  if (want < old.w) {
    // Giant Stature makes a bigger wearer no smaller.
    if (name && /giant stature/i.test(name)) return;
    await tokenDoc.update({ width: want, height: want });
    await tokenDoc.unsetFlag(MODULE_ID, "sizeFrom");
    return record("size", { token: tokenDoc.uuid, width: want });
  }
  const spot = findFootprint(old, want, s => blocked(tokenDoc, s));
  if (!spot) {
    const fails = /large form|giant stature/i.test(name ?? "") ? "The feature fails: undo it on the sheet." : "Its token stays as it is.";
    return postCard({
      kind: "noroom", whisper: game.users.filter(u => u.isGM || tokenDoc.testUserPermission(u, "OWNER")).map(u => u.id),
      title: name ?? "Size", lines: [noRoomText(name ?? "the new size"), `${label(tokenDoc)}: ${fails}`], flags: { tokenUuid: tokenDoc.uuid }
    });
  }
  if (!tokenDoc.getFlag(MODULE_ID, "sizeFrom")) await tokenDoc.setFlag(MODULE_ID, "sizeFrom", { width: old.w, height: old.h });
  // Width first, then the place: both in one update kept the old place.
  await tokenDoc.update({ width: want, height: want });
  if (spot.x !== old.x || spot.y !== old.y) await displace(tokenDoc, [spot]);
  record("size", { token: tokenDoc.uuid, width: want, x: spot.x, y: spot.y });
}

/** Active GM: has this creature's size changed? Then its tokens follow. */
export async function onSizeMaybe(actor) {
  if (!actor || game.users.activeGM !== game.user) return;
  const size = sizeOf(actor);
  const before = known.get(actor.uuid);
  if (!size) return;
  known.set(actor.uuid, size);
  if (!before || before === size) return;
  for (const tokenDoc of Array.from(canvas?.scene?.tokens ?? [])) {
    if (tokenDoc.actor?.uuid === actor.uuid) await resizeToken(tokenDoc, actor);
  }
}

const actorOf = effect => (effect.parent?.documentName === "Actor" ? effect.parent : effect.parent?.parent);

export function registerSizeHooks(hook) {
  watchScene();
  hook("canvasReady", watchScene);
  hook("createToken", watchSize);
  hook("updateActor", actor => onSizeMaybe(actor));
  for (const name of ["createActiveEffect", "updateActiveEffect", "deleteActiveEffect"]) hook(name, effect => onSizeMaybe(actorOf(effect)));
}
