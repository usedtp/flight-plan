/**
 * 0.77.0: a monster's own stat block abilities on the goals (2024 Monster Manual, "Actions", "Bonus Actions", "Reactions",
 * "Limited Usage": mm-2024.txt lines 875 to 923). Pure: dnd5e item data in, plain rows out. goal-tree.mjs files each row
 * under the goal it serves, the way it files spells; npc-core.mjs and npc.mjs use them for the GM's suggestion.
 */

const ACTION = { action: "Action", bonus: "Bonus Action", reaction: "Reaction" };
const arr = c => (Array.isArray(c) ? c : Array.from(c?.values?.() ?? Object.values(c ?? {})));
const norm = s => String(s ?? "").trim().toLowerCase().replace(/\u2019/g, "'");

/** Conditions that stop or steer what a creature can do: Control. Any other condition on an enemy is a Debuff. */
export const CONTROL = ["charmed", "frightened", "grappled", "incapacitated", "paralyzed", "petrified", "prone", "restrained", "stunned", "unconscious"];
const CONDITIONS = [...CONTROL, "blinded", "deafened", "poisoned", "exhaustion"];

/** Already on the bar another way: Hide as a Bonus Action (Stay safe), Spellcasting (its spells), passive traits. */
const ELSEWHERE = ["nimble escape", "cunning action", "spellcasting", "legendary resistance"];

/** Where each goal's buttons sit (goal-tree.mjs GROUPS). */
export const GOAL_GROUP = { spellDamage: "hurt", control: "hinder", debuff: "hinder", healing: "help", buff: "help" };

/**
 * How often it can be used (MM "Limited Usage"). ready: it can be used now. text: what the button's line says while ready.
 * back: what it says once used up. null: no limit.
 */
export function limitOf(uses) {
  const max = Number(uses?.max) || 0;
  const recovery = arr(uses?.recovery);
  if (!max || !recovery.length) return null;
  const left = Math.max(0, max - (Number(uses.spent) || 0));
  const period = recovery[0].period;
  if (period === "recharge") {
    const from = Number(recovery[0].formula) || 6;
    const range = from >= 6 ? "6" : `${from}-6`;
    return { kind: "recharge", ready: left > 0, text: `Recharge ${range}`, back: `Recharging: back on ${range}` };
  }
  const rest = { lr: "a Long Rest", sr: "a Short or Long Rest" }[period];
  return {
    kind: "uses", ready: left > 0,
    text: rest ? `${left} of ${max} left until ${rest}` : `${left} of ${max} left today`,
    back: rest ? `Used up: back after ${rest}` : "Used up today"
  };
}

/** The conditions it puts on its targets: from the effects its activities apply, else the condition links in its text. */
function conditionsOf(item, acts) {
  const ids = new Set(acts.flatMap(a => arr(a.effects).map(e => e?._id ?? e?.id ?? e)));
  const effects = arr(item.effects).filter(e => ids.has(e._id ?? e.id));
  const found = new Set(effects.flatMap(e => arr(e.statuses)).map(norm).filter(s => CONDITIONS.includes(s)));
  if (!found.size) {
    const text = String(item.system?.description?.value ?? "");
    for (const m of text.matchAll(/&Reference\[([a-z]+)/gi)) if (CONDITIONS.includes(norm(m[1]))) found.add(norm(m[1]));
  }
  return [...found];
}

/**
 * One stat block ability as the bar files it, or null when it is not one (an attack, Multiattack, a spell list, a trait,
 * a Legendary Action, or something the bar already offers). goal: the goal its button opens; for an ability that fits no
 * goal, "special" with group "explore" (a summon: group "help").
 */
export function abilityOf(item, { skip = [], legendary = false } = {}) {
  if (item?.type !== "feat") return null;
  const name = norm(item.name);
  if (/^multiattack/.test(name) || ELSEWHERE.includes(name) || skip.map(norm).includes(name)) return null;
  const acts = arr(item.system?.activities);
  const own = acts.find(a => (legendary ? a?.activation?.type === "legendary" : ACTION[a?.activation?.type]));
  if (!own) return null;
  // An attack is the Attack goal's; a Legendary Action's spell attack (Scorching Ray) is its own button.
  if (acts.every(a => a.type === "cast") || (!legendary && acts.some(a => a.type === "attack"))) return null;
  const when = legendary ? "Legendary" : ACTION[own.activation.type];
  const tpl = acts.map(a => a.target?.template).find(x => x?.type && Number(x.size)) ?? null;
  const affects = acts.map(a => a.target?.affects).find(x => x?.type) ?? {};
  const onSelf = ["self", "ally"].includes(affects.type) || own.range?.units === "self" && !tpl;
  const conditions = onSelf ? [] : conditionsOf(item, acts);
  const tags = [];
  if (acts.some(a => arr(a.damage?.parts).length) || (legendary && acts.some(a => a.type === "attack"))) tags.push("damage");
  if (acts.some(a => a.type === "heal")) tags.push("healing");
  if (conditions.some(c => CONTROL.includes(c))) tags.push("control");
  if (conditions.some(c => !CONTROL.includes(c))) tags.push("debuff");
  if (!tags.length && (onSelf || when === "Reaction")) tags.push("buff");
  const goal = { damage: "spellDamage", control: "control", debuff: "debuff", healing: "healing", buff: "buff" }[tags[0]] ?? "special";
  const save = acts.find(a => a.type === "save");
  const count = Number(affects.count) || 0;
  const scope = tpl ? "aoe" : count > 1 ? "multiple" : "single";
  const range = Number(own.range?.value ?? acts.map(a => a.range?.value).find(Boolean)) || 0;
  return {
    name: item.name, when, tags, goal, scope, conditions,
    group: GOAL_GROUP[goal] ?? (acts.some(a => a.type === "summon") ? "help" : "explore"),
    range, ...(tpl ? { area: { type: tpl.type, size: Number(tpl.size), width: Number(tpl.width) || null, self: own.range?.units === "self" || !range, range } } : {}),
    ...(save ? { save: arr(save.save?.ability)[0] ?? null } : {}),
    limit: limitOf(item.system?.uses) ?? limitOf(own.uses)
  };
}

/**
 * Release 3 (0.79.0): its Legendary Actions (MM 2024 "Legendary Actions": used after another creature's turn, each use from its
 * Legendary Action Uses, all back at the start of its turn), filed like its other abilities. A cast is read by the spell
 * dnd5e copied for it (flags.dnd5e.cachedFor names the item) and named "Fiery Rays: Scorching Ray". legact: dnd5e's
 * resources.legact { max, spent }.
 */
export function legendariesOf(items, legact = {}) {
  const max = Number(legact.max) || 0;
  const left = Math.max(0, max - (Number(legact.spent) || 0));
  return arr(items).flatMap(item => {
    const acts = arr(item?.system?.activities);
    const own = acts.find(a => a?.activation?.type === "legendary");
    if (item?.type !== "feat" || !own) return [];
    const cost = Number(own.activation.value) || 1;
    const id = item._id ?? item.id;
    const casts = acts.every(a => a.type === "cast");
    const spell = casts ? arr(items).find(x => x?.type === "spell" && String(x.flags?.dnd5e?.cachedFor ?? "").includes(`.Item.${id}.`)) : null;
    if (casts && !spell) return [];
    // A spell's activity takes its range and target from the spell unless it sets its own (dnd5e "override").
    const read = spell ? {
      type: "feat", name: `${item.name}: ${spell.name}`, effects: spell.effects, system: { description: spell.system?.description,
        activities: arr(spell.system?.activities).map(a => ({ ...a, activation: { ...a.activation, type: "legendary", value: cost },
          range: a.range?.override ? a.range : spell.system?.range, target: a.target?.override ? a.target : spell.system?.target })) }
    } : item;
    let a = abilityOf(read, { legendary: true });
    if (!a) return [];
    // A move with an attack in it (Pounce: "moves ... and makes one Rend attack") hurts enemies.
    if (!["spellDamage", "control", "debuff", "healing"].includes(a.goal) && /\battack\b/i.test(String(read.system?.description?.value ?? "")))
      a = { ...a, goal: "spellDamage", group: GOAL_GROUP.spellDamage, tags: ["damage", ...a.tags.filter(t => t !== "buff")] };
    return [{ ...a, cost, limit: { kind: "legendary", ready: left >= cost, text: `${left} of ${max} left`, back: "Used up: back at the start of its turn" } }];
  });
}

/** Every stat block ability of a monster, in stat block order. */
export const abilitiesOf = (items, opts) => arr(items).map(i => abilityOf(i, opts)).filter(Boolean);

/* ---- Multiattack (MM "Multiattack": the attacks of one Attack action) ---- */

const NUMBER = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6 };

/** The stat block text with dnd5e's links read as plain names (an item link by id or by name, a UUID link's label). */
function plainText(item, items) {
  const byId = id => arr(items).find(i => (i._id ?? i.id) === id.split(".")[0] || i.name === id)?.name ?? id.split(".")[0];
  return String(item.system?.description?.value ?? "")
    .replace(/\[\[\/item\s+\.?([^\]]+?)\s*\]\](?:\{([^}]*)\})?/g, (_m, id, label) => label || byId(id))
    .replace(/@UUID\[[^\]]*\]\{([^}]*)\}/g, "$1")
    .replace(/\[\[lookup[^\]]*\]\](\{[^}]*\})?/g, "it")
    .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

/** { n, line } from the Multiattack entry: n attacks in one Attack action, line the words for the Attack button; or null. */
export function multiattackOf(items) {
  const item = arr(items).find(i => /^multiattack/.test(norm(i?.name)));
  if (!item) return null;
  const text = plainText(item, items);
  // "replace one attack with ..." is a swap, not one more attack.
  const parts = [...text.matchAll(/(?<!replace\s)\b(one|two|three|four|five|six|[1-6])\s+((?:(?:[A-Z][\w'-]*|or)\s+){0,6}?)attacks?\b/g)];
  const n = parts.reduce((sum, m) => sum + NUMBER[m[1]], 0);
  // Wording the bar cannot count (Hydra: "as many Bite attacks as it has heads"): one attack, and its words to read.
  if (!n) return { n: 1, line: `Multiattack: ${/\bmakes ([^.]*)/.exec(text)?.[1] ?? text}`, names: [] };
  const swap = /replace (?:one|two|any) (?:of the )?attacks? with (?:a use of |one use of )?([A-Z][\w' -]*?)(?=\s+to\b|[.,;]|$)/.exec(text)?.[1];
  const also = /\band uses ([A-Z][\w' -]*?)(?=[.,;]|$)/.exec(text)?.[1];
  const words = parts.map(m => m[0]).join(" and ");
  return { n, line: `Multiattack: ${words}${also ? ` and ${also}` : ""}${swap ? `; one can be ${swap}` : ""}`, names: [swap, also].filter(Boolean) };
}

/* ---- 2024 DMG "Targets in Area of Effect" (dmg-2024.txt lines 2818 to 2833): how many an area should catch ---- */

const TABLE = {
  cone: [[10, 1], [15, 2], [25, 3], [30, 5], [35, 6], [40, 8], [45, 9], [50, 10], [55, 12], [60, 16]],
  cube: [[5, 1], [15, 2], [20, 4], [25, 6], [30, 8], [35, 10], [40, 12], [45, 16], [50, 20]],
  circle: [[5, 1], [10, 3], [15, 6], [20, 10], [25, 16], [30, 20]],
  line5: [[30, 2], [60, 3], [90, 4], [120, 5]],
  line10: [[30, 3], [60, 5], [90, 8], [120, 10]]
};
const CIRCLES = ["sphere", "radius", "cylinder", "circle", "emanation"];

/** The number of targets the DMG table gives for an area's shape and size (1 below the table). */
export function areaTargets(area) {
  const size = Number(area?.size) || 0;
  const type = norm(area?.type);
  const rows = type === "cone" ? TABLE.cone : ["cube", "square"].includes(type) ? TABLE.cube : CIRCLES.includes(type) ? TABLE.circle
    : type === "line" ? ((Number(area?.width) || 5) >= 10 ? TABLE.line10 : TABLE.line5) : null;
  if (!rows) return 2;
  let n = 1;
  for (const [at, count] of rows) if (size >= at) n = count;
  return n;
}
