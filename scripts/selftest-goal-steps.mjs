/*
 * Flight Plan self-test: what the goal steps share (split from selftest-bar.mjs, FP-6). goalSteps runs the four goal parts in
 * order with one context, built from `h` (selftest.mjs) and the helpers below.
 */
import { ledger, remainingFor } from "./tokens.mjs";
import { litSquares, plannerConstrain, usesFor } from "./goals.mjs";
import { goalTree } from "./goal-tree.mjs";
import { summaryFor } from "./goal-scene.mjs";
import { goalPickSteps } from "./selftest-goals.mjs";
import { hinderSteps } from "./selftest-goals-hinder.mjs";
import { allySteps } from "./selftest-goals-allies.mjs";
import { viewSteps } from "./selftest-goals-views.mjs";

/** The helpers every goal part uses. */
export function goalContext(t, h) {
  const { BAR, SQ, cardButton, cardWith, cleanStep, clickMap, feat, fighter, ft, goblin, gt, lastWith, place, press, shown, state, until, wallAt } = h;
  const pressKey = h.key;
  const key = s => `${s.x / SQ},${s.y / SQ}`;
  // The planner's own wall and creature constraint, so these steps run the path the bar runs (reviewer, M14).
  const lit = (goal, o = {}) => litSquares(ft, { goal, budget: remainingFor(ft, ["walk"]) + (o.dash ? 30 : 0), gm: false, constrain: plannerConstrain(ft), timeBudget: 60000, ...o });
  const keys = l => l.map(key).sort().join(" ");
  const shadeAt = (l, col, row) => l.find(s => key(s) === `${col},${row}`)?.shade ?? "none";
  const around = (c, r) => [-1, 0, 1].flatMap(dx => [-1, 0, 1].map(dy => [c + dx, r + dy])).filter(([x, y]) => x !== c || y !== r).map(([x, y]) => `${x},${y}`).sort().join(" ");
  const equip = async (actor, names, equipped = true) => {
    const made = await t.items(actor, "dnd5e.equipment24", names);
    for (const i of made) await i.update({ "system.equipped": equipped });
    return made;
  };
  const useId = name => usesFor(ft, "attack").find(u => u.name === name);
  const carried = () => fighter.items.map(i => i.name).join(", ");
  const treeNow = () => goalTree(summaryFor(ft));
  const idsIn = (group, tree = treeNow()) => tree.groups.find(g => g.id === group)?.goals.map(g => g.id) ?? [];
  const rowText = fp => [...document.querySelectorAll(`${BAR} [data-fp="${fp}"]`)].map(b => `${b.textContent.trim().split(" ")[0]}${b.offsetParent ? "" : " (hidden)"}`).join(",");
  const status = () => document.querySelector(`${BAR} .fp-status`)?.textContent ?? "";
  const get = fp => document.querySelector(`${BAR} [data-fp="${fp}"]`);
  /** Putting the fighter on a square during their own turn counts as movement: drag and shove spots need a full move. */
  const fullMove = async () => {
    await ft.clearMovementHistory?.();
    await until(() => remainingFor(ft, ["walk"]) >= 20, () => `at least 20 ft left: ${remainingFor(ft, ["walk"])} ft, ledger ${JSON.stringify(ledger(ft))}`);
  };
  const hq = sel => document.querySelector(`${BAR} ${sel}`);
  const square = text => String(text ?? "").split(",").map(Number);
  return { BAR, SQ, cardButton, cardWith, cleanStep, clickMap, feat, fighter, ft, goblin, gt, lastWith, place, press, shown, state, until, wallAt, pressKey, key, lit, keys, shadeAt, around, equip, useId, carried, treeNow, idsIn, rowText, status, get, fullMove, hq, square };
}

/** The 0.26.0 goals with lit squares (17i), the goal tree and every goal bar, in the order they always ran. */
export async function goalSteps(t, h) {
  const g = goalContext(t, h);
  await goalPickSteps(t, h, g);
  await hinderSteps(t, h, g);
  await allySteps(t, h, g);
  await viewSteps(t, h, g);
}
