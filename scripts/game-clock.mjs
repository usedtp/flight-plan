/*
 * Game time count (B97, 05c section 19): when something timed ends and how its time left reads.
 * Pure functions with no Foundry calls, so B100 can move this file into its own module.
 * PHB 2024: 1 round = 6 seconds.
 */
const ROUND_SECONDS = 6;
// Rounds in one dnd5e time unit. A turn counts as one round.
const ROUNDS = { turn: 1, round: 1, minute: 10, hour: 600 };

/**
 * When something cast in `round` by `combatantId` ends, or null when there is nothing to count
 * (out of combat, a special or permanent duration, no number).
 * @returns {{at:"turnEnd", round:number}|{at:"turnStart", round:number, combatantId:string}|null}
 */
export function areaEnd({ units, value, round, combatantId } = {}) {
  if (!round) return null;
  if (units === "inst") return { at: "turnEnd", round };
  const rounds = Math.ceil(Number(value) * (ROUNDS[units] ?? 0));
  return rounds > 0 ? { at: "turnStart", round: round + rounds, combatantId } : null;
}

/** Is it over now that it is `current`'s turn? `order` is the combatant ids in turn order. */
export function areaDue(end, current, order) {
  if (end.at === "turnEnd") return true;
  if (current.round !== end.round) return current.round > end.round;
  return order.indexOf(current.combatantId) >= order.indexOf(end.combatantId);
}

/** Rounds still to count. Never 0 while the thing is still there: in its last round it reads 1. */
export const areaRoundsLeft = (end, round) => Math.max(1, end.round - round);

/** "10 rounds (1 min) left": seconds under a minute, else whole minutes rounded down. */
export function areaLabel(rounds) {
  const seconds = rounds * ROUND_SECONDS;
  const time = seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min`;
  return `${rounds} ${rounds === 1 ? "round" : "rounds"} (${time}) left`;
}
