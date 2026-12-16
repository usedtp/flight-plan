/*
 * Token size (05e 28.3c): Large Form, Enlarge/Reduce, Polymorph, Wild Shape and the rest. dnd5e resizes the token
 * itself; Flight Plan checks the room, moves it to a spot that fits, or says there is none. With dnd5e's size sync off
 * it resizes too. The active GM's browser does it on the viewed scene, for changes seen while it is watching.
 */
import { MODULE_ID, record } from "./movement-log.mjs";
import { postCard } from "./cards.mjs";
import { noRoomLines, sizeSpot } from "./size-core.mjs";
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

/** dnd5e (tokenSizeSync) resizes the token itself, a moment after the effect. Wait for it before judging. */
async function settled(tokenDoc, width) {
  for (let i = 0; i < 15 && tokenDoc._source.width !== width; i++) await new Promise(r => setTimeout(r, 100));
  return tokenDoc._source.width === width;
}

async function resizeToken(tokenDoc, actor, before) {
  const want = widthOf(sizeOf(actor));
  const was = widthOf(before);
  if (was === want) return;
  const name = effectName(actor);
  const synced = await settled(tokenDoc, want);
  if (want < was) {
    // Giant Stature makes a bigger wearer no smaller.
    if (!synced && !(name && /giant stature/i.test(name))) await tokenDoc.update({ width: want, height: want });
    return record("size", { token: tokenDoc.uuid, width: want });
  }
  const at = footprint(tokenDoc);
  const spot = sizeSpot(at, was, want, s => blocked(tokenDoc, s));
  if (!spot) {
    return postCard({
      kind: "noroom", whisper: game.users.filter(u => u.isGM || tokenDoc.testUserPermission(u, "OWNER")).map(u => u.id),
      title: name ?? "Size", lines: noRoomLines(name ?? "the new size", label(tokenDoc)), flags: { tokenUuid: tokenDoc.uuid }
    });
  }
  // Width first, then the place: both in one update kept the old place.
  if (!synced) await tokenDoc.update({ width: want, height: want });
  if (spot.x !== at.x || spot.y !== at.y) await displace(tokenDoc, [spot]);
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
    if (tokenDoc.actor?.uuid === actor.uuid) await resizeToken(tokenDoc, actor, before);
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
