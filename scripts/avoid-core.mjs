/**
 * How a path is travelled, and the ways to avoid an Opportunity Attack (05 section 17g). Pure: no Foundry globals.
 *
 * Rules (2024 PHB, PDF pages, read 2026-11-30): Disengage p36, p527. Teleporting never provokes p36, p539.
 * Moving out of reach by Speed, action, Bonus Action or Reaction provokes p533.
 * The module never spends a use: the player spends it on the sheet.
 */

/** A player's warning assumes this reach: a character does not necessarily know an enemy's reach (Mick 2026-11-30). */
export const PLAYER_REACH = 5;

/** The reaches a player can pick for what the character thinks an enemy has (05a 17j): 5, 10 or 15 ft. */
export const REACH_PICKS = [5, 10, 15];

/**
 * The reach a player's character thinks a kind of enemy has: the pick, else 5 ft (17j.4). Pure.
 * @param {Record<string, number>|undefined} known  the mover's knownReach flag, by kind
 * @param {string} kind                             the enemy's kind (reach.mjs kindOf)
 */
export function thoughtReachCore(known, kind) {
  const r = Number(known?.[kind]);
  return REACH_PICKS.includes(r) ? r : PLAYER_REACH;
}

/**
 * Ways to avoid an Opportunity Attack, in the order the Avoid row shows them. Checked names (M16, M24).
 * kind "disengage": no Opportunity Attacks for the rest of the turn. kind "fly": flying out of reach provokes nothing.
 * names: an item on the creature with one of these names. effects: an active effect with one of these names.
 */
export const AVOID = [
  { id: "disengage", label: "Disengage", cost: "Action", kind: "disengage", always: true, page: "PHB 36" },
  { id: "cunning", label: "Disengage (Cunning Action)", cost: "Bonus Action", kind: "disengage", names: ["Cunning Action"], page: "PHB 170" },
  { id: "patient", label: "Disengage (Patient Defense)", cost: "Bonus Action", kind: "disengage", names: ["Patient Defense"], page: "PHB 136" },
  { id: "wind", label: "Disengage and Dash (Step of the Wind)", cost: "Bonus Action, 1 Focus Point", kind: "disengage", names: ["Step of the Wind"], page: "PHB 136" },
  { id: "eagle", label: "Disengage and Dash (Eagle)", cost: "Bonus Action, while raging", kind: "disengage", names: ["Rage of the Wilds"], page: "PHB 76" },
  { id: "footwork", label: "Disengage (Evasive Footwork)", cost: "Bonus Action, 1 Superiority Die", kind: "disengage", names: ["Evasive Footwork"], page: "PHB 128" },
  { id: "escape", label: "Disengage (Escape Artist)", cost: "Bonus Action", kind: "disengage", names: ["Boon of Speed"], page: "PHB 269" },
  { id: "woodland", label: "Disengage (Conjure Woodland Beings)", cost: "Bonus Action, while the spell lasts", kind: "disengage", effects: ["Conjure Woodland Beings"], page: "PHB 330" },
  { id: "haste", label: "Disengage (Haste)", cost: "Haste's extra action", kind: "disengage", effects: ["Hasted", "Haste"], page: "PHB 368" }, // dnd5e's Haste applies "Hasted"
  { id: "nimble", label: "Disengage (Nimble Escape)", cost: "Bonus Action", kind: "disengage", names: ["Nimble Escape"], page: "MM goblin" },
  { id: "deathless", label: "Disengage (Deathless Agility)", cost: "Bonus Action", kind: "disengage", names: ["Deathless Agility"], page: "MM vampire" },
  { id: "hasten", label: "Disengage and Dash (Hasten)", cost: "Bonus Action", kind: "disengage", names: ["Hasten"], page: "MM clay golem" },
  { id: "flyby", label: "Fly out of reach (Flyby)", cost: "no cost", kind: "fly", names: ["Flyby"], page: "PHB 421" }
];

const norm = s => String(s ?? "").trim().toLowerCase();
/** "Flyby (Bat)" is Flyby; "Agile Movement" is not Agile. */
const base = s => norm(s).replace(/\s*\(.*\)$/, "");

/**
 * The Avoid row for one creature: only what it has, each with its cost.
 * @param {{names?: string[], effects?: string[], teleports?: {id: string, name: string, range: number, cost?: string}[]}} c
 * @returns {{id: string, label: string, cost: string, kind: string, how?: string}[]}
 */
export function avoidOptions({ names = [], effects = [], teleports = [] } = {}) {
  const items = new Set(names.map(base));
  const fx = new Set(effects.map(base));
  const out = AVOID.filter(a => a.always || a.names?.some(n => items.has(norm(n))) || a.effects?.some(n => fx.has(norm(n))))
    .map(({ id, label, cost, kind }) => ({ id, label, cost, kind }));
  for (const t of teleports) out.push({ id: `tp:${t.id}`, label: `Teleport: ${t.name} (${t.range} ft)`, cost: t.cost ?? "see the sheet", kind: "teleport", how: `tp:${t.id}` });
  return out;
}

/** The cost of a teleport from its item: activation and spell slot. */
export function activationCost(type, spellLevel = 0) {
  const what = { action: "Action", bonus: "Bonus Action", reaction: "Reaction", minute: "1 minute", special: "Special" }[type];
  if (!what) return null;
  return spellLevel > 0 ? `${what}, level ${spellLevel} spell slot` : what;
}

/** The warning line for the bar. */
export const warningText = names => (names.length ? `This path provokes an Opportunity Attack: ${names.join(", ")}.` : "");

const ACTION_NAMES = { walk: "Walk", fly: "Fly", climb: "Climb", swim: "Swim", burrow: "Burrow", crawl: "Crawl", jump: "Jump" };
const JUMP_NAMES = { long: "Long Jump", high: "High Jump", deadly: "Deadly Leap" };

/**
 * How a route is travelled, in words, each way once and in order: "Walk, Teleport: Misty Step".
 * @param {object[]} waypoints          saved plan points
 * @param {(id: string) => string} [teleportName]
 */
export function howText(waypoints, teleportName = id => id) {
  const out = [];
  for (const w of waypoints ?? []) {
    let text;
    if (w.fpTeleport) text = `Teleport: ${w.fpTeleport.name ?? teleportName(w.fpTeleport.id)}`;
    else if (w.action === "jump") text = JUMP_NAMES[w.fpJump] ?? "Jump";
    else text = ACTION_NAMES[w.action] ?? "Walk";
    if (!out.includes(text)) out.push(text);
  }
  return out.join(", ");
}

/**
 * The line the GM reads: how, what is used to avoid Opportunity Attacks, the player's note and the goal (17i, 0.26.0).
 * "Walk · Avoid: Disengage (Cunning Action), Bonus Action · Note: over the table"
 */
export function routeLine({ how = "", avoid = null, note = "", goal = "" } = {}) {
  return [how, avoid ? `Avoid: ${avoid.label}, ${avoid.cost}` : "", note ? `Note: ${note}` : "", goal].filter(Boolean).join(" · ");
}
