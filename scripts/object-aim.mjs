/**
 * The object each creature means to attack (Attack an object on the bar), in this browser only: the planner sets it when
 * the object is picked, the attack roll reads it (objects.mjs). Leaf: imports nothing from the module.
 */
const aims = new Map(); // token uuid -> tile id

export function setObjectAim(tokenUuid, tileId) {
  if (!tokenUuid) return;
  if (tileId) aims.set(tokenUuid, String(tileId));
  else aims.delete(tokenUuid);
}
export const objectAimOf = tokenUuid => aims.get(tokenUuid) ?? null;
export function clearObjectAims() { aims.clear(); }
