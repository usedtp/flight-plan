/** The targets Flight Plan set (05f 30.9): released after Apply or the creature's next card or attack roll. A leaf. */
const mine = new Set();
let focus = null;

/** The creature picked from the list: a goal that targets it starts with it (05f 30.9). */
export const setFocus = id => { focus = id ?? null; };
export const focusedCreature = () => focus;

/** Target this creature; add (shift-click) keeps the others. */
export function targetOnly(tokenDoc, { add = false } = {}) {
  const o = tokenDoc?.object;
  if (!o) return false;
  if (!add) mine.clear();
  o.setTarget(true, { releaseOthers: !add });
  mine.add(tokenDoc.id);
  return true;
}

export function untargetOne(tokenDoc) {
  tokenDoc?.object?.setTarget(false, { releaseOthers: false });
  mine.delete(tokenDoc?.id);
}

export function releaseTargets() {
  for (const id of mine) globalThis.canvas?.tokens?.get?.(id)?.setTarget(false, { releaseOthers: false });
  mine.clear();
}

export const targetedByPlan = () => mine.size;
