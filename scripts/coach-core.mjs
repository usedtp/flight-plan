/**
 * "You can still" and the coaching hints (05f 30.1 to 30.5, B67 30A). Pure: names and numbers in, lists out.
 * The documents are coach.mjs. Nothing is ever greyed or disabled: what cannot be paid for is not in the result.
 */
import { goalTree, level2, level3 } from "./goal-tree.mjs";
import { attacksPerAction } from "./abilities-core.mjs";
import { standUpCost } from "./geometry.mjs";

const norm = s => String(s ?? "").trim().toLowerCase();

/** What gives a resource back (05f 30.2), matched by item name. The GM can add more later. */
export const GRANTS = [
  { match: "action surge", label: "Action Surge: one more Action", gives: { action: 1 } },
  { match: "dash", gives: { dash: 1 } }
];
export const grantOf = name => GRANTS.find(g => g.match === norm(name)) ?? null;

/**
 * What is left this turn.
 * @param {object} o  steps: the turn flag's steps; uses: names used (grants); grants: { action, dash };
 *   speed: the whole Speed now; base: the walking Speed a Dash adds; attacks: attacks left of the Attack action
 */
export function leftOf({ steps = [], uses = [], grants = {}, speed = 0, base = speed, moved = 0, planned = 0, reaction = false, attacks = null, hasted = false } = {}) {
  const given = { action: grants.action ?? 0, dash: grants.dash ?? 0 };
  for (const n of uses) for (const [k, v] of Object.entries(grantOf(n)?.gives ?? {})) given[k] += v;
  const has = cost => steps.some(s => s.cost === cost);
  const used = steps.filter(s => s.cost === "action").length;
  const action = used < 1 + given.action;
  return {
    used: steps.length > 0 || moved > 0,
    action,
    bonus: !has("bonus"),
    reaction: !reaction && !has("reaction"),
    feet: Math.max(0, speed + given.dash * base - moved - planned),
    attacks: attacks ?? steps.filter(s => s.kind === "attack" && !s.done && !s.cleave).length,
    haste: !!hasted && !action && used < 2 + given.action
  };
}

/** A row's "when" can it be paid for. */
// 0.79.0: a Legendary Action is paid from the uses it has left between its turns (left.legendary; none on its own turn).
const pays = (when, left) => (when === "Legendary" ? (Number(left.legendary) || 0) > 0
  : when === "Bonus Action" ? left.bonus : when === "Reaction" ? left.reaction : left.action);

const featureSet = s => new Set((s?.features ?? []).map(norm));
/** Dash, Disengage and Hide with the Action or Haste, or as a Bonus Action with these features. */
const dashOk = (left, s) => left.action || left.haste || (left.bonus && featureSet(s).has("cunning action"));
const disengageOk = (left, s) => dashOk(left, s) || (left.bonus && featureSet(s).has("nimble escape"));
const quickHide = s => featureSet(s).has("cunning action") || featureSet(s).has("nimble escape");

/** Level 2 rows of a how, a hide or a cover: which of them can still be done. */
function howPays(goal, id, left, s) {
  if (goal === "movement" || goal === "hazard" || goal === "retreat") {
    if (id === "dash") return dashOk(left, s);
    if (id === "disengageMove") return disengageOk(left, s);
    if (id === "teleport") return left.bonus || left.action;
    return left.feet > 0;
  }
  if (goal === "sneakAway") {
    if (id === "both") return left.bonus && disengageOk(left, s);
    if (id === "moveHide") return left.action || left.haste || (left.bonus && quickHide(s));
    return disengageOk(left, s);
  }
  if (goal === "hide") return id === "bonus" ? left.bonus : left.action || left.haste;
  if (goal === "cover") return id === "prone" || left.feet > 0;
  return null;
}

const SPELL_GOALS = ["spellDamage", "healing", "buff", "control", "debuff", "illusion", "endCondition", "summon"];
const HOW_GOALS = ["movement", "hazard", "retreat", "sneakAway", "hide", "cover"];

/** The level 2 choices that can still be paid for. */
export function stillLevel2(goal, summary, left) {
  const choices = level2(goal, summary);
  if (!left?.used) return choices;
  if (goal === "special") return choices.filter(c => pays(c.when, left));
  if (SPELL_GOALS.includes(goal)) return choices.filter(c => level3(goal, c.id, summary).some(r => pays(r.when, left)));
  if (HOW_GOALS.includes(goal)) return choices.filter(c => howPays(goal, c.id, left, summary) !== false);
  return choices;
}

export function stillLevel3(goal, choice, summary, left) {
  const rows = level3(goal, choice, summary);
  return left?.used ? rows.filter(r => pays(r.when, left)) : rows;
}

/** Can this goal still be done? */
function canStill(id, left, s) {
  if (id === "attack") return left.action || left.attacks > 0 || left.haste;
  if (id === "grapple" || id === "shove") return left.action || left.attacks > 0;
  if (id === "baAttack") return left.bonus;
  if (id === "prone") return true;
  if (["standUp", "mount", "dismount"].includes(id)) return left.feet >= (standUpCost(s.speeds?.walk ?? 30, false) ?? Infinity);
  if (id === "protect") return left.feet > 0;
  if (id === "movement" || id === "hazard") return left.feet > 0 || dashOk(left, s);
  if (id === "retreat") return left.feet > 0 || disengageOk(left, s) || dashOk(left, s);
  if (id === "cover") return stillLevel2(id, s, left).length > 0;
  if (id === "sneakAway" || id === "hide") return stillLevel2(id, s, left).length > 0;
  if (id === "study") return left.action || (left.bonus && featureSet(s).has("keen mind"));
  if (id === "utilize") return left.action || left.haste;
  if (id === "dash") return dashOk(left, s);
  if (id === "disengage") return disengageOk(left, s);
  if (id === "teleport") return left.bonus || left.action;
  if (id === "seeThrough") return left.bonus;
  if (id === "special" || SPELL_GOALS.includes(id)) {
    const choices = level2(id, s);
    return choices.length ? stillLevel2(id, s, left).length > 0 : left.action;
  }
  return left.action;
}

/** The second line under a goal: which attack is next, or that only Haste pays for it. */
function line2Of(id, left, s) {
  if (id !== "attack") return null;
  if (!left.action && left.attacks > 0) {
    const n = Math.max(attacksPerAction(s), left.attacks + 1);
    return `Attack ${n - left.attacks + 1} of ${n}`;
  }
  return !left.action && left.haste ? "one weapon attack" : null;
}

/** The rows that give a resource back, while it is spent and there is a use left. */
function moreRows(left, s) {
  return (s.grants ?? []).filter(g => g.uses !== 0 && g.gives?.action && !left.action)
    .map(g => ({ id: `grant:${g.name}`, label: g.label, grant: g.name, group: "more", line2: g.uses === null || g.uses === undefined ? null : `${g.uses} use${g.uses === 1 ? "" : "s"} left` }));
}

export const HEADING = { fresh: "What do you want to do?", still: "You can still:" };

/** goalTree's groups with only what can still be paid for. Before anything is used the list is today's. */
export function stillTree(tree, left, summary) {
  // 0.79.0: a Legendary Action shows only between its turns, with uses left (it is never on a fresh turn).
  if (!left?.used) return { ...tree, heading: HEADING.fresh, abilities: (tree.abilities ?? []).filter(a => a.when !== "Legendary") };
  const groups = tree.groups.map(g => ({ ...g, goals: g.goals.filter(x => canStill(x.id, left, summary)).map(x => {
    const line2 = line2Of(x.id, left, summary);
    return line2 ? { ...x, line2 } : x;
  }) })).filter(g => g.goals.length);
  const more = moreRows(left, summary);
  // 0.77.0: the monster's own abilities that it can still pay for; one used up is no longer worth showing this turn.
  const abilities = (tree.abilities ?? []).filter(a => !a.spent && pays(a.when, left));
  return { ...tree, heading: HEADING.still, abilities, groups: more.length ? [{ id: "more", label: "Get more this turn", goals: more }, ...groups] : groups };
}

/* ---- 30.3, 30.4 hints ---- */

const learnedOf = (state, key) => state.learned?.[key] ?? { n: 0, combats: [] };

/** Whether the hint for this key is on screen now. */
export function hintShown(key, state = {}) {
  const { fade = "uses", fadeCount = 3, when = "waiting", ownTurn = false, timer = 30, turnStart = 0, now = Date.now(), userMode = "Auto" } = state;
  if (fade === "off") return false;
  if (when === "waiting" && ownTurn) return false;
  if (when === "timer" && ownTurn && now - turnStart >= timer * 1000) return false;
  const seen = learnedOf(state, key);
  if (fade === "never") return true;
  if (fade === "combats") return (seen.combats ?? []).filter(c => c !== state.combat).length < fadeCount;
  if (fade === "perPlayer") return userMode !== "Off";
  if (fade === "usesOverride" && userMode !== "Auto") return userMode === "Full";
  return (seen.n ?? 0) < fadeCount;
}

/** A use of the thing by the player: counts when its hint was not on screen, at most once per turn. */
export function learn(learned = {}, key, { shown = false, turn = null } = {}) {
  const seen = learned[key] ?? { n: 0, combats: [] };
  if (shown || (turn && seen.last === turn)) return learned;
  return { ...learned, [key]: { ...seen, n: (seen.n ?? 0) + 1, last: turn } };
}

/** The hint was on screen in this combat. */
export function learnCombat(learned = {}, key, combatId) {
  const seen = learned[key] ?? { n: 0, combats: [] };
  if (!combatId || (seen.combats ?? []).includes(combatId)) return learned;
  return { ...learned, [key]: { ...seen, combats: [...(seen.combats ?? []), combatId] } };
}

/* ---- 30.3 the end-turn box ---- */

/** Goals that are moving or placing yourself: never a reason to stop the turn ending. */
const NO_BOX = ["movement", "hazard", "retreat", "cover", "prone", "standUp", "mount", "dismount", "sneakAway", "protect"];

/** The first row of this goal that takes the Action or Bonus Action and is free, or null when it has no rows. */
export function itemRowFor(goal, summary, left) {
  // Only spells, items and a stat block's actions have a row to name; a lore or a how is not a thing to use.
  if (!SPELL_GOALS.includes(goal) && goal !== "special") return null;
  for (const c of level2(goal, summary)) {
    const row = (goal === "special" ? [c] : level3(goal, c.id, summary)).find(r => (r.when === "Action" || r.when === "Bonus Action") && pays(r.when, left));
    if (row) return row;
  }
  return null;
}

/** Up to three "Goal (row)" names still free; rows with a spell or item first. */
export function endRows(summary, left, tree) {
  const goals = (tree ?? stillTree(goalTree(summary), left, summary)).groups.flatMap(g => g.goals).filter(x => !x.grant && !NO_BOX.includes(x.id));
  const named = [];
  const plain = [];
  for (const g of goals) {
    const row = itemRowFor(g.id, summary, left);
    if (row) named.push(`${g.label} (${row.name ?? row.label})`);
    else if (canStill(g.id, left, summary) && (left.action || (g.id === "baAttack" && left.bonus))) plain.push(g.label);
  }
  return [...named, ...plain].slice(0, 3);
}

/** mode: off, planned, always. planned: a turn row step or a saved plan before the turn started. */
export function endBoxNeeded({ mode = "off", gm = false, planned = false, rows = [] } = {}) {
  return mode !== "off" && !gm && rows.length > 0 && (mode === "always" || planned);
}

export const endBoxText = rows => `You can still: ${rows.join(", ")}. End your turn?`;

/* ---- 30.5 Legendary Actions ---- */

const list = c => (Array.isArray(c) ? c : Array.from(c?.values?.() ?? []));
export const legendaryNames = items => list(items)
  .filter(i => list(i.system?.activities).some(a => a.activation?.type === "legendary")).map(i => i.name).slice(0, 3);

/** npcs: { name, tokenId, isNPC, legact: {max, value}, incapacitated, items }; current: the token whose turn it is. */
export function legendaryRows(npcs = [], current = null) {
  return npcs.filter(c => c.isNPC && c.tokenId !== current && !c.incapacitated && Number(c.legact?.value) > 0).map(c => ({
    tokenId: c.tokenId,
    text: `${c.name} can still: Legendary Action`,
    line2: `${c.legact.value} of ${c.legact.max} left: ${legendaryNames(c.items).join(", ")}`
  }));
}

/* ---- 30.7 conditions and what they mean (PHB 2024 Rules Glossary, short words) ---- */

export const CONDITION_LINES = {
  blinded: "your attacks have Advantage",
  charmed: "it can't attack the one who charmed it",
  deafened: "it can't hear",
  exhaustion: "minus 2 per level on its d20 Tests",
  frightened: "Disadvantage on its attacks while it sees the source",
  grappled: "Speed 0",
  incapacitated: "no actions, Bonus Actions or Reactions",
  invisible: "your attacks have Disadvantage",
  paralyzed: "your attacks have Advantage; a hit within 5 ft is a Critical Hit",
  petrified: "your attacks have Advantage; Resistance to all damage",
  poisoned: "Disadvantage on its attacks",
  prone: "Advantage within 5 ft, Disadvantage farther",
  restrained: "your attacks have Advantage",
  stunned: "your attacks have Advantage",
  unconscious: "your attacks have Advantage; a hit within 5 ft is a Critical Hit"
};

/** The PHB conditions this creature has and may be shown: a concealed effect's condition is left out. */
export function conditionKeys(statuses = [], { concealed = new Set() } = {}) {
  const has = new Set(statuses);
  return Object.keys(CONDITION_LINES).filter(k => has.has(k) && !concealed.has(k));
}

export function conditionWords(statuses, { concealed, exhaustion } = {}) {
  return conditionKeys(statuses, { concealed }).map(k => {
    const word = k[0].toUpperCase() + k.slice(1);
    return k === "exhaustion" && exhaustion ? `${word} ${exhaustion}` : word;
  });
}

export const conditionLines = (statuses, o) => conditionKeys(statuses, o).map(k => CONDITION_LINES[k]);

/* ---- 05f 30.14 (30E): target reasons for players ---- */

const ADVANTAGE = ["blinded", "paralyzed", "restrained", "stunned", "unconscious"];
const cap = s => String(s ?? "").replace(/^./, c => c.toUpperCase());
const MARKS = { "hunter's mark": "Hunter's Mark", hex: "Hex" };
/** Hex's effect on the target is named "Hexed <ability>"; Hunter's Mark keeps its name (curly apostrophe in some books). */
const markOf = name => { const n = norm(name).replace(/\u2019/g, "'"); return /^hexed\b/.test(n) ? "Hex" : MARKS[n] ?? null; };

/** Up to two reasons this viewer has to pick this target, in order mark, sneak, conc, weak, resists, type: [{ kind, text }]. */
export function reasonsFor(viewer, target, view = {}) {
  const out = [];
  const add = (kind, text) => out.push({ kind, text });
  const has = featureSet(viewer);
  const uses = viewer.uses ?? [];
  const seen = new Set((target.statuses ?? []).filter(s => !(target.concealed ?? []).includes(s)));

  const marks = new Set((target.effects ?? []).filter(e => e.origin === viewer.actorId).map(e => markOf(e.name)).filter(Boolean));
  for (const m of marks) add("mark", `Your ${m} is on it: +1d6`);

  const disadvantaged = ["poisoned", "blinded"].some(s => (viewer.statuses ?? []).includes(s));
  if (has.has("sneak attack") && !disadvantaged && uses.some(u => u.kind === "weapon" && (u.finesse || u.ranged))) {
    const ally = (target.alliesNear ?? []).find(a => !a.incapacitated);
    const condition = ADVANTAGE.find(s => seen.has(s));
    if (ally) add("sneak", `Sneak Attack works: ${ally.name} is next to it`);
    else if (condition) add("sneak", `Sneak Attack works: Advantage (${cap(condition)})`);
  }

  const cast = view.casts?.[target.tokenId];
  if (cast && target.concentrating && norm(cast) === norm(target.concentrating)) add("conc", `Concentrating on ${cast}: damage can end it`);

  const traits = target.traits ?? {};
  for (const [type, kind] of Object.entries(traits)) {
    const row = kind === "vulnerability" ? uses.find(u => (u.damage ?? []).includes(type)) : null;
    if (row) add("weak", `Weak to ${cap(type)}: your ${row.name}`);
  }
  const weapon = uses.find(u => u.kind === "weapon");
  for (const type of weapon?.damage ?? []) {
    if (["resistance", "immunity"].includes(traits[type])) add("resists", `Resists ${cap(type)}: your ${weapon.name}`);
  }

  const type = norm(target.type);
  if ((type === "undead" || type === "fiend") && has.has("divine smite")) add("type", `${cap(type)}: Divine Smite +1d8`);
  if (type === "undead" && has.has("turn undead")) add("type", "Undead: Turn Undead works");
  return out.slice(0, 2);
}

/** Whether a reason with this key shows, under world setting coachReasons (always, ownTurn, hints) and the per player menu. */
export function reasonShown(key, state = {}) {
  const { mode = "always", userMode = "Auto", fadeCount = 3 } = state;
  if (userMode === "Off") return false;
  if (mode === "hints") return hintShown(key, state);
  if (mode === "ownTurn") return (learnedOf(state, key).n ?? 0) < fadeCount;
  return true;
}

/** The seen flag's casts after a usage card: { [tokenId]: spell } for public Concentration cards whose speaker an eye sees now. */
export function castsNext(casts = {}, card = {}) {
  const { tokenId, spell, concentration, public: open, seen } = card;
  return tokenId && spell && concentration && open && seen ? { ...casts, [tokenId]: spell } : casts;
}
