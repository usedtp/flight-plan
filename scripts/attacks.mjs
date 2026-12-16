/**
 * Extra Attack on the With row (05 29.2): which attack of the Attack action the goal is about now. The count is the
 * turn row's (05 29.3): the step pressed, else the next attack still to make, else the first.
 */
import { attacksPerAction } from "./abilities-core.mjs";
import { turnFor } from "./turn-core.mjs";
import { session } from "./planner-state.mjs";
import { activeCombat } from "./tokens.mjs";

const itemOf = (tokenDoc, id) => Array.from(tokenDoc?.actor?.items ?? []).find(i => i.id === id) ?? null;

/** { k, n }: the attack the Attack goal is about now, of n, with this weapon picked. */
export function attackCount(tokenDoc, use = null, combat = activeCombat()) {
  const steps = turnFor(tokenDoc, combat).steps.filter(s => s.kind === "attack" && !s.cleave && !s.ready);
  const now = steps.find(s => s.id === session?.editing) ?? steps.find(s => !s.done) ?? steps.filter(s => !s.rolled).at(-1);
  const n = attacksPerAction({ features: Array.from(tokenDoc?.actor?.items ?? []).filter(i => i.type === "feat").map(i => i.name) },
    itemOf(tokenDoc, use ?? now?.useId));
  return { k: now && now.k <= n ? now.k : 1, n };
}
