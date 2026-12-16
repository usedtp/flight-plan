/**
 * Extra Attack on the bar (05 29.2): which attack of the Attack action is next. Apply of the Attack goal on the creature's
 * own turn counts one; the count is for that turn only. Kept on the token: flag nextAttack.
 */
import { attacksPerAction } from "./abilities-core.mjs";
import { activeCombat } from "./tokens.mjs";

const MODULE_ID = "flight-plan";

const itemOf = (tokenDoc, id) => Array.from(tokenDoc?.actor?.items ?? []).find(i => i.id === id) ?? null;
const attacks = (tokenDoc, use) => attacksPerAction(
  { features: Array.from(tokenDoc?.actor?.items ?? []).filter(i => i.type === "feat").map(i => i.name) }, itemOf(tokenDoc, use));

/** This turn's record, or null: another combat, another round or another creature's turn. */
function current(tokenDoc, combat) {
  const f = tokenDoc?.getFlag?.(MODULE_ID, "nextAttack");
  return f && combat && f.combat === combat.id && f.round === combat.round && combat.combatant?.tokenId === tokenDoc.id ? f : null;
}

/** { k, n }: the attack the Attack goal is about now, of n, with this weapon picked. */
export function attackCount(tokenDoc, use = null, combat = activeCombat()) {
  const f = current(tokenDoc, combat);
  const n = attacks(tokenDoc, use ?? f?.use);
  return { k: f && f.next <= n ? f.next : 1, n };
}

/** Count one applied Attack goal. Nothing off the creature's turn, or with one attack. */
export async function recordAttack(tokenDoc, pick, combat = activeCombat()) {
  if (!combat || combat.combatant?.tokenId !== tokenDoc.id) return;
  const { k, n } = attackCount(tokenDoc, pick.use, combat);
  if (n < 2) return;
  await tokenDoc.setFlag(MODULE_ID, "nextAttack",
    { combat: combat.id, round: combat.round, next: k + 1, n, use: pick.use, target: pick.target });
}

/** The attack still to make this turn: { k, n, use, target, label }, or null. */
export function pendingAttack(tokenDoc, combat = activeCombat()) {
  const f = current(tokenDoc, combat);
  if (!f || f.next > f.n) return null;
  const name = tokenDoc.parent?.tokens?.get?.(f.target)?.name;
  return { k: f.next, n: f.n, use: f.use, target: f.target, label: `Attack ${f.next} of ${f.n}${name ? `: ${name}` : ""}` };
}
