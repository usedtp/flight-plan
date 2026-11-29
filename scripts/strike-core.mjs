/**
 * Sentinel and Polearm Master rules (2024 PHB). No Foundry globals, so it can be tested in Node.
 */

export const SENTINEL = "Sentinel";
export const POLEARM = "Polearm Master";
export const HALTED = "fphalted";

const norm = s => String(s ?? "").trim().toLowerCase();
export const hasFeat = (actor, name) => Array.from(actor?.items ?? []).some(i => i.type !== "weapon" && norm(i.name) === norm(name));

/** Quarterstaff, Spear, or a weapon with the Heavy and Reach properties. */
export function isPolearm(item) {
  if (item?.type !== "weapon") return false;
  const sys = item.system ?? {};
  const base = norm(sys.type?.baseItem) || norm(item.name);
  if (base === "quarterstaff" || base === "spear") return true;
  const props = new Set(sys.properties ?? []);
  return props.has("hvy") && props.has("rch");
}

/** Longest reach among the polearms the creature holds (characters: equipped), or null. */
export function polearmReach(actor) {
  let best = null;
  for (const item of actor?.items ?? []) {
    if (!isPolearm(item) || (actor.type === "character" && !item.system.equipped)) continue;
    best = Math.max(best ?? 0, Number(item.system.range?.reach) || 5);
  }
  return best;
}

/** How a step moves the creature: its own movement, a teleport, or being moved. */
export function stepKind(action, teleports = false) {
  if (action === "displace" || action === "fall") return "forced";
  return teleports ? "teleport" : "own";
}

/** Does this kind of entry into reach trigger Reactive Strike under the pamTrigger rule? */
export function pamAllows(mode, kind) {
  if (mode === "ownMove") return kind === "own";
  if (mode === "noTeleport") return kind !== "teleport";
  return true;
}

/**
 * Where a path goes from outside a holder's reach to inside it. One per holder.
 * @returns {Map<number, any[]>} index of the first step inside, to the holders entered there
 */
export function findEntries(steps, holders, inReach, lastIndex = steps.length - 1, allows = () => true) {
  const out = new Map();
  const used = new Set();
  for (let i = 1; i <= Math.min(lastIndex, steps.length - 1); i++) {
    for (const h of holders) {
      if (used.has(h) || inReach(steps[i - 1], h) || !inReach(steps[i], h) || !allows(steps[i])) continue;
      used.add(h);
      out.set(i, [...(out.get(i) ?? []), h]);
    }
  }
  return out;
}

/** Is an attack's hit certain? false: it missed. true: it hit its one target. null: the GM has to say. */
export function judgeHit(hit, targets) {
  if (hit === false) return false;
  return hit === true && targets <= 1 ? true : null;
}
