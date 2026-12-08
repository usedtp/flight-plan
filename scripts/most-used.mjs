/**
 * The Most used row (05b 18.11). Counts live on the actor (goalUses); the row is a snapshot (mostUsed) taken at the
 * turn start, or when the bar opens outside combat. Player characters only.
 */
import { goalTree, mostUsedIds, withMostUsed } from "./goal-tree.mjs";
import { MODULE_ID } from "./movement-log.mjs";

/** The bar's goal tree for this actor. */
export function barTree(actor, summary) {
  const tree = goalTree(summary);
  return actor?.hasPlayerOwner ? withMostUsed(tree, actor.getFlag(MODULE_ID, "mostUsed") ?? []) : tree;
}

/** A plan with this goal was applied: count it, once per goal per turn. */
export async function countUse(actor, goalId, combat) {
  if (!actor?.hasPlayerOwner || !goalId) return;
  const turn = combat?.started ? `${combat.id}:${combat.round}:${combat.combatant?.id}` : null;
  const last = actor.getFlag(MODULE_ID, "goalUsedAt");
  const done = turn && last?.turn === turn ? last.ids : [];
  if (done.includes(goalId)) return;
  if (turn) await actor.setFlag(MODULE_ID, "goalUsedAt", { turn, ids: [...done, goalId] });
  await actor.setFlag(MODULE_ID, "goalUses", { [goalId]: (actor.getFlag(MODULE_ID, "goalUses")?.[goalId] ?? 0) + 1 });
}

/** Write the row from the counts and the goals shown now. */
export async function takeSnapshot(actor, summary) {
  if (!actor?.hasPlayerOwner) return;
  const shown = goalTree(summary).groups.flatMap(g => g.goals.map(x => x.id));
  const ids = mostUsedIds(actor.getFlag(MODULE_ID, "goalUses") ?? {}, shown);
  if (JSON.stringify(ids) !== JSON.stringify(actor.getFlag(MODULE_ID, "mostUsed") ?? [])) await actor.setFlag(MODULE_ID, "mostUsed", ids);
}

/** The bar now shows this token: outside its combat that is when the row is taken. */
export async function barOpened(token, summary, combat) {
  if (!token.isOwner) return;
  if (combat?.started && Array.from(combat.combatants).some(c => c.tokenId === token.id)) return;
  await takeSnapshot(token.actor, summary);
}
