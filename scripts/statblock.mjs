/**
 * 0.77.0: the buttons of a monster's own stat block abilities on the GM bar (goal-tree.mjs goalItems: fp "ability-<n>").
 * Pressing one plans with its goal, the ability picked: level 2 its scope (or the ability, for one that fits no goal),
 * level 3 the ability.
 */
import { log } from "./diag.mjs";
import { record } from "./movement-log.mjs";
import { renderPanel } from "./panel-state.mjs";
import { setGoal, setGoalCard, setGoalChoice, startPlanning } from "./planner.mjs";

/** Plan with this ability: its goal, then its choice, then (on a spell goal) the ability itself. */
export async function startAbility(tokenDoc, { abilityGoal, choice, ability }) {
  startPlanning(tokenDoc, () => renderPanel());
  setGoal(abilityGoal);
  setGoalChoice(choice);
  if (abilityGoal !== "special") setGoalCard(ability);
  record("goal", { token: tokenDoc.uuid, goal: abilityGoal, ability, who: game.user.name });
  return renderPanel();
}

/** Wire the drawn bar's ability buttons. A used up one has no goal and is not pressable. */
export function wireAbilities(el, t, layout) {
  for (const item of layout.rows.flatMap(r => r.items).filter(i => i.ability && i.abilityGoal)) {
    el.querySelector(`[data-fp=${item.fp}]`)?.addEventListener("click", () => log().guard(`panel.${item.fp}`, () => startAbility(t, item)));
  }
}
