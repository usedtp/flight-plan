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

/*
 * 0.71.0: the creature an applied Attack goal aims at, kept in this browser only. A Foundry target shows to every user, so
 * a pick on the bar sets none: the target is set when the creature's attack is used or rolled (aimAtUse), not before.
 * Keyed by the attacker's actor uuid (an unlinked token's actor has its own). `at` is round * 1000 + turn at Apply.
 */
const aims = new Map();
const ROUND = 1000;
export const turnMark = combat => (combat ? Number(combat.round ?? 0) * ROUND + Number(combat.turn ?? 0) : null);
export function setAim(actorUuid, targetId, at = null) {
  if (!actorUuid) return;
  if (targetId) aims.set(actorUuid, { targetId, at });
  else aims.delete(actorUuid);
}
/** The aim for this attacker: until the same turn comes round again (a plan made before its turn lasts into it). */
export function aimFor(actorUuid, now = null) {
  const aim = aims.get(actorUuid);
  if (!aim) return null;
  if (aim.at !== null && now !== null && now - aim.at >= ROUND) { aims.delete(actorUuid); return null; }
  return aim.targetId;
}

