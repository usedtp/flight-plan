/**
 * The goal tree (05b section 18.0 and 18.1, 0.27.0). Pure: no Foundry calls, so Node tests can check every rule.
 *
 * Three levels, left to right. Level 1 = the goal, grouped by intent (goalTree). Level 2 = the narrowing choice
 * (level2). Level 3 = the spells, items or steps (level3, stepsFor). A goal, choice, spell or item the creature lacks,
 * or that the moment does not allow, is not in the result: nothing is ever returned greyed or disabled (Mick reads
 * grey as "cannot do").
 *
 * The creature is described by a plain summary (summarise builds one from an actor):
 *   { name, kind, conditions: ["prone", "grappled"], concentratingOn: "Bless"|null,
 *     spells: [{ name, level, tags, scopes, action, concentration, effect, cures? }],
 *     items: [{ name, kind: "weapon"|"magic"|"gear", tags?, scopes?, action?, quantity?, charges? }],
 *     features: [names], bonusAttacks: [names], gear: boolean, objectNear: boolean,
 *     mount: { near, mounted }, hazard: boolean, allyConditions: ["poisoned"] }
 * Tags: damage, healing, control, debuff, buff, illusion, summon. Scopes: single, multiple, aoe.
 * Damage, healing, summon and illusion are tagged from the item's data. dnd5e has no field for Control, Debuff or
 * Buff: those come from the name lists below (knowledge/rules-2024.md, "Combat spells by goal", B60).
 * Also on the summary: downAlly (an ally at 0 Hit Points), choiceAllies (the setting). Companions and mounts (18.7):
 * helper: "familiar" | "primal" | "controlledMount" | "beast" | null, touch: the owner's touch spells (familiar),
 * "bestial" (Summon Beast); chain, investment (Pact of the Chain, 18.7a), form: a Chain familiar's own actions;
 * ownerIncapacitated, steed: { goal, name } for a Find Steed mount's Bonus Action.
 */

import { standUpCost } from "./geometry.mjs";
import { featureAbilities, mastered, masteryAbilities, rageOn } from "./abilities-core.mjs";
import { holds } from "./roll-options.mjs";
import { ROLL_TRAITS } from "./roll-traits.mjs";
import { baseName } from "./teleport-core.mjs";
import { castSpell } from "./cast-spells.mjs";
import { abilitiesOf, legendariesOf, limitOf, multiattackOf } from "./statblock-core.mjs";

/** Groups in drawing order (18.1). */
export const GROUPS = [
  { id: "used", label: "Most used" }, // 18.11: filled by withMostUsed, never by goalTree
  { id: "more", label: "Get more this turn" }, // 05f 30.2: filled by coach-core stillTree
  { id: "hurt", label: "Hurt enemies" },
  { id: "hinder", label: "Hinder enemies" },
  { id: "help", label: "Help allies" },
  { id: "away", label: "Get away" },
  { id: "safe", label: "Stay safe" },
  { id: "somewhere", label: "Get somewhere" },
  { id: "explore", label: "Exploration" },
  { id: "social", label: "Social interaction" }
];

/** Every goal, in 18.1 order within its group. `when(summary)` says when it is shown. */
// 0.77.0: a monster's stat block abilities have buttons of their own (tree.abilities), so they do not make a goal button show.
const has = (s, tag) => [...(s.spells ?? []), ...(s.items ?? [])].some(x => !x.ability && (x.tags ?? []).includes(tag) && (x.level ?? 0) <= MAX_SPELL_LEVEL);
const MAX_SPELL_LEVEL = 9; // every spell level, for characters of level 1 to 20 (0.48.2; was 2)
const conditionOf = (s, c) => (s.conditions ?? []).includes(c);
const GOAL_LIST = [
  { id: "attack", label: "Attack", group: "hurt", when: () => true },
  { id: "baAttack", label: "Bonus Action attack", group: "hurt", when: s => (s.bonusAttacks ?? []).length > 0 },
  { id: "spellDamage", label: "Spell damage", group: "hurt", when: s => has(s, "damage") },
  // 0.77.0: no button of its own; it carries a stat block ability that fits no other goal (tree.abilities).
  { id: "special", label: "Special action", group: "hurt", when: () => false },
  // PHB 2024 Breaking Objects: an object the GM marked on the map (objects.mjs), with a weapon in hand.
  { id: "object", label: "Attack an object", group: "hurt", when: s => (s.objects ?? []).length > 0 && objectWeapons(s).length > 0 },
  { id: "grapple", label: "Grapple", group: "hinder", when: () => true },
  { id: "shove", label: "Shove", group: "hinder", when: () => true },
  { id: "control", label: "Control", group: "hinder", when: s => has(s, "control") },
  { id: "debuff", label: "Debuff", group: "hinder", when: s => has(s, "debuff") },
  { id: "illusion", label: "Illusion", group: "hinder", when: s => illusionRows(s).length > 0 },
  { id: "healing", label: "Healing", group: "help", when: s => has(s, "healing") || !!s.downAlly },
  { id: "buff", label: "Buff", group: "help", when: s => has(s, "buff") },
  { id: "endCondition", label: "End a condition", group: "help", when: s => endable(s).length > 0 },
  { id: "help", label: "Help", group: "help", when: () => true },
  { id: "protect", label: "Protect an ally", group: "help", when: () => true },
  { id: "summon", label: "Summon", group: "help", when: s => summonKinds(s).length > 0 },
  { id: "retreat", label: "Retreat", group: "away", when: () => true },
  { id: "sneakAway", label: "Sneak away", group: "away", when: () => true },
  { id: "hazard", label: "Leave a hazard", group: "away", when: s => !!s.hazard },
  { id: "escape", label: "Escape (Grappled)", group: "away", when: s => conditionOf(s, "grappled") },
  { id: "dodge", label: "Dodge", group: "safe", when: () => true },
  { id: "disengage", label: "Disengage", group: "safe", when: () => true }, // 0.74.0: everyone (was only companions and mounts, 18.7)
  { id: "cover", label: "Take cover", group: "safe", when: () => true },
  { id: "hide", label: "Hide", group: "safe", when: () => true },
  { id: "prone", label: "Drop prone", group: "safe", when: s => !conditionOf(s, "prone") },
  { id: "movement", label: "Movement", group: "somewhere", when: () => true },
  { id: "dash", label: "Dash", group: "somewhere", when: () => false },
  { id: "teleport", label: "Teleport", group: "somewhere", when: () => false },
  { id: "standUp", label: "Stand up", group: "somewhere", when: s => conditionOf(s, "prone") },
  { id: "mount", label: "Mount", group: "somewhere", when: s => !!s.mount?.near && !s.mount?.mounted },
  { id: "dismount", label: "Dismount", group: "somewhere", when: s => !!s.mount?.mounted },
  { id: "seeThrough", label: "See through its eyes", group: "explore", when: () => false },
  { id: "search", label: "Search", group: "explore", when: () => true },
  { id: "study", label: "Study", group: "explore", when: () => true },
  { id: "utilize", label: "Utilize", group: "explore", when: s => (s.utility ? utilizeRows(s).length > 0 : !!(s.gear || s.objectNear)) },
  { id: "influence", label: "Influence", group: "social", when: () => true }
];
export const goalById = id => GOAL_LIST.find(g => g.id === id) ?? null;
export const goalLabel = id => goalById(id)?.label ?? null;

/** 18.4 End a condition: the conditions it can ask about, in order. "spellbound": Unconscious or Incapacitated by a spell. */
const CONDITIONS = [["poisoned", "Poisoned"], ["blinded", "Blinded"], ["deafened", "Deafened"], ["paralyzed", "Paralyzed"], ["grappled", "Grappled"],
  ["spellbound", "Unconscious or Incapacitated"], ["charmed", "Charmed"],
  ["frightened", "Frightened"], ["stunned", "Stunned"], ["petrified", "Petrified"], ["exhaustion", "Exhaustion (one level)"]];
const own = (name, line2, when = "Action") => ({ name, line2, when, item: false, concentration: false, warning: null });

/** Level 3 of End a condition for one condition: what this creature has for it, and what anyone can do. */
function waysFor(condition, s) {
  // A controlled mount can only Dash, Disengage or Dodge (PHB mounted combat).
  if (s.helper === "controlledMount") return [];
  const has = x => (x.cures ?? []).includes(condition);
  const rows = [...(s.spells ?? []).filter(x => has(x) && (x.level ?? 0) <= MAX_SPELL_LEVEL).map(x => spellRow(x, s)), ...(s.items ?? []).filter(has).map(itemRow)];
  if (condition === "grappled") rows.push(own("Shove the grappler away", "Unarmed Strike, Push 5 ft: out of its reach ends the grapple"), own("Drag the grappler away", "Grapple it, then drag it out of its reach"));
  if (condition === "spellbound") rows.push(own("Shake them awake", "Action, within 5 ft"));
  return rows;
}

/* ---- 18.7 Companions and mounts ---- */

const FREE = ["dodge", "disengage", "cover", "movement", "dash"];
const HELPER_GOALS = {
  familiar: ["spellDamage", "healing", "buff", "endCondition", "help", "dodge", "disengage", "hide", "cover", "escape", "movement", "dash", "seeThrough", "utilize", "search", "study", "influence"],
  primal: ["attack", "grapple", "shove", "healing", "help", "dodge", "disengage", "hide", "cover", "escape", "movement", "dash", "utilize", "search", "study", "influence"],
  controlledMount: [...FREE, "healing", "debuff", "teleport"],
  bestial: ["attack", "shove", "help", "dodge", "disengage", "hide", "cover", "escape", "movement", "dash", "utilize", "search", "study", "influence"]
};
/** Goals a familiar can do through its owner's touch spell. */
const TOUCH_GOALS = ["spellDamage", "healing", "buff", "endCondition"];
const COMMAND = "Command it: your Bonus Action";
/** A Primal Companion waits for this order, except for Dodge, Take cover and Movement (and Attack asks which way). */
const commanded = (goal, s) => s?.helper === "primal" && !s.ownerIncapacitated && !["dodge", "cover", "movement", "attack"].includes(goal);
const said = (rows, who) => rows.map(r => ({ ...r, line2: [r.line2, who].filter(Boolean).join(", ") }));
const stabilizeRows = s => [...(s.items ?? []).filter(x => (x.tags ?? []).includes("stabilize")), { name: "First aid", line2: "Action, DC 10 Medicine", action: "Action", magic: false }].map(itemRow);

function touchRow(spell, s) {
  const row = spellRow(spell, { concentratingOn: s.ownerConcentratingOn });
  const targets = (spell.scopes ?? []).includes("multiple") ? "several targets" : "1 target";
  return { ...row, line2: ["your touch spell, its Reaction", targets, spell.concentration ? "Concentration" : null].filter(Boolean).join(", ") };
}
const touchSpells = (goal, s) => (s.touch ?? []).filter(x => (x.level ?? 0) <= MAX_SPELL_LEVEL
  && (goal === "endCondition" ? (x.cures ?? []).some(c => (s.allyConditions ?? []).includes(c)) : (x.tags ?? []).includes(TAG_OF[goal])));
/** What the familiar itself can do about one condition: it cannot attack, so no Shove or drag. */
const ownWays = (condition, s) => [...(s.items ?? []).filter(x => (x.cures ?? []).includes(condition)).map(itemRow),
  ...(condition === "spellbound" ? [own("Shake them awake", "Action, within 5 ft")] : [])];
/** One condition, either giver, with who on the grey line. */
const familiarWays = (condition, s) => [
  ...(s.touch ?? []).filter(x => (x.level ?? 0) <= MAX_SPELL_LEVEL && (x.cures ?? []).includes(condition)).map(x => touchRow(x, s)),
  ...said(ownWays(condition, s), "its own action")];
/* ---- 18.7a Pact of the Chain ---- */

/** A Chain familiar form's own action that fills a goal. A Sting counts only when it asks a saving throw. */
const FORM = [["debuff", "scare"], ["debuff", "sting", "save"], ["buff", "invisibility"], ["buff", "burst of ingenuity"]];
function formOf(items) {
  return FORM.flatMap(([goal, name, kind]) => {
    const item = items.find(i => i.type !== "spell" && norm(i.name) === name && (!kind || arr(i.system?.activities).some(a => a.type === kind)));
    return item ? [{ goal, name: item.name, when: actionOf(item) }] : [];
  });
}
const formRows = (goal, s) => (s.chain ? (s.form ?? []).filter(x => x.goal === goal).map(x => own(x.name, x.when, x.when)) : []);
const hasFeat = (actor, name) => arr(actor?.items).some(i => i.type === "feat"
  && (i.system?.identifier === name.replaceAll(" ", "-") || norm(i.name).endsWith(name)));
/** What the owner's warlock invocations give its familiar. */
export const chainFacts = owner => ({ chain: hasFeat(owner, "pact of the chain"), investment: hasFeat(owner, "investment of the chain master") });
export const hasSummonBeast = owner => arr(owner?.items).some(i => i.type === "spell" && norm(i.name) === "summon beast");

/** Each giver's rows for a goal now. */
function givers(goal, s) {
  const conditions = s.allyConditions ?? [];
  const mine = goal === "healing" && s.downAlly ? stabilizeRows(s)
    : goal === "buff" ? formRows(goal, s)
    : goal === "endCondition" ? conditions.flatMap(c => ownWays(c, s)).filter((r, i, all) => all.findIndex(x => x.name === r.name) === i) : [];
  return { touch: touchSpells(goal, s).map(x => touchRow(x, s)), own: mine };
}
const canNow = (goal, s) => { const g = givers(goal, s); return g.touch.length + g.own.length > 0; };

/** Does a familiar, Primal Companion or controlled mount have this goal now? */
function helperHas(goal, s) {
  if (s.helper === "familiar" && s.chain) {
    if (goal.id === "attack") return !s.ownerIncapacitated;
    if (goal.id === "debuff") return formRows("debuff", s).length > 0;
  }
  if (!HELPER_GOALS[s.helper].includes(goal.id)) return false;
  if (goal.id === "escape" || goal.id === "utilize") return goal.when(s);
  if (s.helper === "familiar") return !TOUCH_GOALS.includes(goal.id) || canNow(goal.id, s);
  if (s.helper === "primal") return goal.id === "grapple" ? /beast of the sea/i.test(s.name ?? "") : goal.id !== "healing" || !!s.downAlly;
  if (s.helper === "bestial") return true;
  return FREE.includes(goal.id) || s.steed?.goal === goal.id;
}
function shows(goal, s) {
  if (HELPER_GOALS[s.helper]) return helperHas(goal, s);
  // A beast or independent mount heals only with what its stat block has: no first aid (18.7).
  if (s.helper === "beast" && goal.id === "healing") return has(s, "healing");
  return goal.when(s);
}

/** Level 2 for a familiar's goal it can do by touch or itself. */
function familiarChoices(goal, s) {
  const g = givers(goal, s);
  if (g.touch.length && g.own.length) return [{ id: "touch", label: "Your touch spell", line2: "its Reaction, within 100 ft" }, { id: "own", label: "It does it", line2: "its own turn" }];
  if (goal === "endCondition") return CONDITIONS.filter(([id]) => (s.allyConditions ?? []).includes(id) && familiarWays(id, s).length).map(([id, label]) => ({ id, label }));
  if (g.touch.length) return SCOPES.filter(c => touchSpells(goal, s).some(x => (x.scopes ?? []).includes(c.id)));
  if (goal === "buff") return g.own.length ? [SCOPES[0]] : [];
  return g.own.length ? [{ id: "stabilize", label: "Stabilize", line2: "its own action" }] : [];
}
function familiarCards(goal, choice, s) {
  if (choice === "touch") return givers(goal, s).touch;
  if (goal === "endCondition") return choice === "own" ? givers(goal, s).own : familiarWays(choice, s);
  if (choice === "own" || choice === "stabilize" || (goal === "buff" && !touchSpells(goal, s).length)) return said(givers(goal, s).own, "its own action");
  return touchSpells(goal, s).filter(x => (x.scopes ?? []).includes(choice)).map(x => touchRow(x, s));
}

/** The Find Steed stat block's Bonus Action, by the steed's type (PHB; names: dnd5e actors24 otherworldly-steeds). */
const STEED = [["healing", "healing touch", "celestial"], ["debuff", "fell glare", "fiend"], ["teleport", "fey step", "fey"]];
function steedOf(items, type) {
  const found = STEED.flatMap(([goal, name, kind]) => {
    const item = items.find(i => i.type === "feat" && norm(i.name).replace(/\s*\(.*only\)$/, "") === name);
    return item ? [{ goal, name: item.name, kind, uses: item.system?.uses }] : [];
  });
  // The generic block carries all three: its creature type picks one.
  const one = found.length > 1 ? found.find(f => f.kind === type) : found[0];
  if (!one || (Number(one.uses?.max) > 0 && Number(one.uses.spent ?? 0) >= Number(one.uses.max))) return null;
  return { goal: one.goal, name: one.name };
}

const endable = s => CONDITIONS.filter(([id]) => (s.allyConditions ?? []).includes(id) && waysFor(id, s).length);
const allies = s => s.allies ?? [];

/**
 * Level 1: the goals this creature has now, grouped by intent. Groups with no goal are left out.
 * @returns {{concentration: string|null, groups: {id, label, goals: {id, label, group}[]}[]}}
 */
export function goalTree(summary = {}) {
  const groups = GROUPS.map(g => ({
    ...g,
    goals: GOAL_LIST.filter(x => x.group === g.id && shows(x, summary)).map(({ id, label, group }) => ({ id, label, group,
      ...(id === "attack" && summary.multiattack ? { line2: summary.multiattack.line } : {}) }))
  })).filter(g => g.goals.length);
  return { concentration: summary.concentratingOn ? `Concentrating on ${summary.concentratingOn}` : null, groups, abilities: summary.abilities ?? [] };
}

/** 18.11: the character's 4 most used goals among those shown now, most used first; ties in 18.1 order. */
export function mostUsedIds(uses = {}, shownIds = []) {
  return GOAL_LIST.map(g => g.id).filter(id => shownIds.includes(id) && uses[id] > 0)
    .sort((a, b) => uses[b] - uses[a]).slice(0, 4);
}

/** 18.11: move those goals to a "Most used" group on top; never shown twice, emptied groups left out. */
export function withMostUsed(tree, ids = []) {
  const all = tree.groups.flatMap(g => g.goals);
  const top = ids.map(id => all.find(x => x.id === id)).filter(Boolean);
  if (!top.length) return tree;
  const rest = tree.groups.map(g => ({ ...g, goals: g.goals.filter(x => !top.includes(x)) })).filter(g => g.goals.length);
  return { ...tree, groups: [{ ...GROUPS[0], goals: top }, ...rest] };
}

/** Bar items for the layout (one button per goal, placed in its group's row). */
export const goalItems = tree => {
  // Its goal is abilityGoal: statblock.mjs wires these buttons, panel-wire.mjs the goal buttons. A used up one has none.
  const abilities = (tree.abilities ?? []).map((a, i) => ({ fp: `ability-${i}`, ...(a.spent ? { spent: true } : { abilityGoal: a.goal, choice: a.choice }),
    ability: a.name, label: a.name, line2: a.line2, group: a.group }));
  // 0.77.0: in each goal row, the monster's own abilities that are ready come first and those used up come last.
  const own = (g, spent) => abilities.filter(a => a.group === g.id && !!a.spent === spent).map(({ group, ...a }) => ({ ...a, place: `g-${g.id}` }));
  return tree.groups.flatMap(g => [...own(g, false), ...g.goals.map(x => ({
    fp: x.grant ? "grant" : `goal-${x.id}`, ...(x.grant ? { grant: x.grant } : { goal: x.id }), label: x.label, place: `g-${g.id}`,
    ...(x.line2 ? { line2: x.line2 } : {})
  })), ...own(g, true)]);
};

/**
 * 0.77.0: how a monster's own ability button looks: orange; used up, dimmed and not pressable, saying when it comes back.
 * null for any other goal button.
 */
export function abilityLook(item) {
  if (!item?.ability) return null;
  if (item.spent) return { cls: " fp-ability fp-spent", disabled: true, title: `${item.label}: ${item.line2}.` };
  return { cls: " fp-ability", disabled: false, title: `Plan with ${item.label}, from its stat block.` };
}

/* ---- level 2 and 3 ---- */

const SCOPES = [{ id: "single", label: "Single target" }, { id: "multiple", label: "Multiple target" }, { id: "aoe", label: "AoE" }];
const TAG_OF = { spellDamage: "damage", healing: "healing", buff: "buff", control: "control", debuff: "debuff", illusion: "illusion" };
const WHEN_ORDER = { Action: 0, "Bonus Action": 1, Reaction: 2 };
const sources = (goal, scope, s) => {
  const tag = TAG_OF[goal];
  const ok = x => (x.tags ?? []).includes(tag) && (!scope || (x.scopes ?? []).includes(scope));
  return {
    spells: (s.spells ?? []).filter(x => ok(x) && (x.level ?? 0) <= MAX_SPELL_LEVEL),
    items: (s.items ?? []).filter(ok)
  };
};

/** 18.3 Illusion: what the illusion is for, and what each spell makes for it (PHB lines in knowledge/rules-2024.md). */
const ILLUSIONS = [
  { id: "block", label: "Block their sight", spells: { "minor illusion": "an object, 5-foot Cube", "silent image": "an image up to a 15-foot Cube", "major image": "an image up to a 20-foot Cube" } },
  { id: "lure", label: "Lure or distract", spells: { "minor illusion": "a sound or an object", "silent image": "an image you can move", "major image": "an image with sound and smell you can move" } },
  { id: "deceive", label: "Deceive", spells: { "disguise self": "change how you look", seeming: "change how chosen creatures look", mislead: "you turn Invisible and a double of you appears", "project image": "a copy of you up to 500 miles away" } },
  { id: "frighten", label: "Frighten or entrance", spells: { "minor illusion": "a sound, such as a roar, the DM decides", "silent image": "an image of a creature, the DM decides", "phantasmal force": "an illusion only the target perceives, the DM decides", "major image": "an image of a creature with sound, the DM decides",
    fear: "a 30-ft Cone: Frightened, drop what they hold, Dash away", "hypnotic pattern": "a 30-ft Cube: Charmed, Incapacitated, Speed 0",
    "phantasmal killer": "one creature: 4d10 Psychic, Disadvantage on checks and attacks", weird: "creatures you choose in a 30-ft Sphere: 10d10 Psychic, Frightened" } },
  { id: "intimidate", label: "Intimidate", spells: { "minor illusion": "a sound, such as a roar, then Influence, the DM decides", "silent image": "an image of a creature, then Influence, the DM decides" } }
];
const illusionSpells = (row, s) => (s.spells ?? []).filter(x => (x.level ?? 0) <= MAX_SPELL_LEVEL && row.spells[String(x.name).toLowerCase()])
  .map(x => ({ ...x, effect: row.spells[String(x.name).toLowerCase()] }));
const illusionRows = s => ILLUSIONS.filter(row => illusionSpells(row, s).length);

/** 18.4 Summon: the rows come from spell names (the summon activity type is also on Mage Hand and Spiritual Weapon). */
const SUMMONS = [["beside", "Fight beside you", "summon beast"], ["steed", "A steed", "find steed"], ["helper", "A helper", "unseen servant"],
  // Levels 3 to 9 in dnd5e 6.1.2's spells24 pack (0.48.2). The pack drops the wizards' names the PHB keeps, so both are listed.
  ...["giant insect", "conjure elemental", "animate objects", "summon dragon", "conjure fey"].map(n => ["beside", "Fight beside you", n]),
  ["helper", "A helper", "faithful hound"], ["helper", "A helper", "mordenkainen's faithful hound"],
  ["guard", "Guard a spot", "guardian of faith"]];
const summonSpells = (id, s) => (s.spells ?? []).filter(x => (x.level ?? 0) <= MAX_SPELL_LEVEL && SUMMONS.some(k => k[0] === id && k[2] === String(x.name).toLowerCase()));
function summonKinds(s) { return SUMMONS.filter(([id], i) => SUMMONS.findIndex(k => k[0] === id) === i && summonSpells(id, s).length).map(([id, label]) => ({ id, label })); }

/* ---- 18.5 Get away, Stay safe, Get somewhere: level 2 is the how ---- */

const SKILL_ROWS = { ath: "Strength (Athletics)", acr: "Dexterity (Acrobatics)", slt: "Dexterity (Sleight of Hand)" };
/** A Bonus Action for Hide (PHB: Cunning Action; MM: Nimble Escape). */
const quickHide = s => (s.features ?? []).some(n => ["cunning action", "nimble escape"].includes(String(n).toLowerCase()));
/** Every how, with when the creature has it (18.5: shows only when it applies). */
const HOW = {
  walk: ["Walk"], climb: ["Climb", s => (s.speeds?.climb ?? 0) > 0 || !!s.climbable], swim: ["Swim", s => (s.speeds?.swim ?? 0) > 0 || !!s.water],
  crawl: ["Crawl"], longjump: ["Long Jump"], highjump: ["High Jump"], fly: ["Fly", s => (s.speeds?.fly ?? 0) > 0],
  burrow: ["Burrow", s => (s.speeds?.burrow ?? 0) > 0], dash: ["Dash"], teleport: ["Teleport", s => (s.teleports ?? []).length > 0],
  disengageMove: ["Disengage"]
};
const HOWS = {
  movement: ["walk", "climb", "swim", "crawl", "longjump", "highjump", "fly", "burrow", "dash", "teleport"],
  hazard: ["walk", "longjump", "highjump", "climb", "swim", "dash", "teleport"],
  retreat: ["disengageMove", "dash", "teleport", "climb", "swim", "fly"]
};
const howRows = (goal, s) => HOWS[goal].filter(id => !HOW[id][1] || HOW[id][1](s))
  .map(id => ({ id, label: HOW[id][0], ...(id === "teleport" ? { line2: s.teleports.join(", ") } : {}),
    ...(goal === "retreat" && RETREAT_LINE[id] ? { line2: RETREAT_LINE[id] } : {}) }));
/** 05 22.4: Retreat has one Disengage and one Dash, both toggles. */
const RETREAT_LINE = { disengageMove: "Action: no Opportunity Attacks", dash: "Action: move your Speed again" };
export const RETREAT_TOGGLES = Object.keys(RETREAT_LINE);
/** The saved choice id for the two Retreat toggles (away.mjs reads these). */
export const retreatChoice = ({ disengage = false, dash = false } = {}) => (disengage && dash ? "disengageDash" : dash ? "dash" : disengage ? "disengageMove" : null);

function awayRows(goal, s) {
  if (HOWS[goal]) return howRows(goal, s);
  if (goal === "sneakAway") return [
    ...(quickHide(s) ? [{ id: "both", label: "Disengage, move, Hide", line2: "Hide as a Bonus Action" }] : []),
    { id: "moveHide", label: "Move, Hide", line2: "Opportunity Attack risk" },
    { id: "disengage", label: "Disengage, move", line2: "Hide next turn" }];
  if (goal === "hide") return [{ id: "action", label: "Hide action" }, ...(quickHide(s) ? [{ id: "bonus", label: "Hide as a Bonus Action" }] : [])];
  if (goal === "cover") return [{ id: "behind", label: "Move behind it" },
    { id: "prone", label: "Drop prone behind it", line2: "Prone: ranged attacks against you have Disadvantage; more cover from a low wall is the DM's call" }];
  if (goal === "escape") return (s.holds ?? []).map(h => ({ id: h.skill, label: SKILL_ROWS[h.skill] ?? h.skill, line2: h.dc ? `escape DC ${h.dc}` : "escape DC set by the GM" }));
  return null;
}

/* ---- 18.6 Exploration and Social interaction ---- */

/** PHB Search table: what you try to detect, and the skill. */
export const SEARCH_SKILLS = {
  hidden: { label: "A hidden creature or object", name: "Perception", key: "prc" }, mind: { label: "A creature's state of mind", name: "Insight", key: "ins" },
  ailment: { label: "An ailment or cause of death", name: "Medicine", key: "med" }, tracks: { label: "Tracks or food", name: "Survival", key: "sur" }
};
const SKILLS = { arc: "Arcana", his: "History", inv: "Investigation", nat: "Nature", rel: "Religion" };
/** PHB Areas of Knowledge: the skill for recalling a creature, by its type. */
const BY_TYPE = {
  aberration: "arc", construct: "arc", elemental: "arc", fey: "arc", monstrosity: "arc", giant: "his", humanoid: "his",
  beast: "nat", dragon: "nat", ooze: "nat", plant: "nat", celestial: "rel", fiend: "rel", undead: "rel"
};
export function studySkill(type) {
  const key = BY_TYPE[String(type ?? "").toLowerCase()] ?? "arc";
  return { key, label: SKILLS[key] };
}
export const LORE_SKILLS = {
  "A trap": { key: "inv", name: "Investigation" }, "Magic": { key: "arc", name: "Arcana" }, "History": { key: "his", name: "History" },
  "Nature": { key: "nat", name: "Nature" }, "Religion": { key: "rel", name: "Religion" }
};
/** Ordinary gear used with the Utilize action (PHB equipment; knowledge/rules-2024.md "Utilize gear in combat"). */
const GEAR = {
  slow: { "caltrops": "5 ft square within 5 ft, DC 15 Dexterity save", "ball bearings": "10 ft square within 10 ft, DC 10 Dexterity save",
    "oil": "pour on a 5 ft square within 5 ft", "hunting trap": "set a trap, fixed to something solid" },
  bind: { "manacles": "DC 13 Dexterity (Sleight of Hand), Small or Medium, within 5 ft", "chain": "DC 13 Strength (Athletics), within 5 ft",
    "rope": "DC 10 Dexterity (Sleight of Hand), tie a knot" },
  anchor: { "grappling hook": "catch within 50 ft, DC 13 Dexterity (Acrobatics)", "climber's kit": "anchor yourself: no fall over 25 ft" },
  way: { "iron spikes": "jam a door, or tie off a rope", "spikes, iron": "jam a door, or tie off a rope" },
  signal: { "bell": "heard 60 ft", "signal whistle": "heard 600 ft" }
};
const DOOR_ROW = "A stuck door, lever, crank or drawbridge";
export const GEAR_CHECKS = {
  "manacles": { key: "slt", name: "Sleight of Hand", dc: 13 }, "chain": { key: "ath", name: "Athletics", dc: 13 },
  "rope": { key: "slt", name: "Sleight of Hand", dc: 10 }, "grappling hook": { key: "acr", name: "Acrobatics", dc: 13 }
};
const UTILIZE = [["slow", "Slow enemies down"], ["bind", "Bind a creature"], ["anchor", "Climb or anchor"], ["way", "Block or open the way"], ["signal", "Signal"]];
const carried = (choice, s) => (s.utility ?? []).filter(n => GEAR[choice]?.[String(n).toLowerCase()]);
/** Creatures that can be bound: Grappled, Incapacitated or Restrained (PHB Manacles, Chain, Rope). */
export const bindTargets = (summary = {}) => (summary.creatures ?? []).filter(c => (c.conditions ?? []).some(x => ["grappled", "incapacitated", "restrained"].includes(x)));
function utilizeRows(s) {
  return UTILIZE.map(([id, label]) => {
    const gear = carried(id, s);
    const door = id === "way" && !!s.doorNear;
    if ((!gear.length && !door) || (id === "bind" && !bindTargets(s).length)) return null;
    return { id, label, line2: [...gear, ...(door ? ["a door nearby"] : [])].join(", ") };
  }).filter(Boolean);
}
const URGES = [["persuade", "Persuade", "Charisma (Persuasion), it must understand you", "per"], ["deceive", "Deceive", "Charisma (Deception), it must understand you", "dec"],
  ["intimidate", "Intimidate", "Charisma (Intimidation)", "itm"], ["amuse", "Amuse", "Charisma (Performance)", "prf"],
  ["calm", "Calm a Beast or Monstrosity", "Wisdom (Animal Handling)", "ani"]];
export const URGE_SKILLS = Object.fromEntries(URGES.map(u => [u[0], u[3]]));

/** The weapons that can attack an object: the equipped ones (summarise's items of kind weapon). */
const objectWeapons = s => (s.items ?? []).filter(i => i.kind === "weapon");
function exploreRows(goal, s) {
  const creatures = s.creatures ?? [];
  if (goal === "object") return objectWeapons(s).map(w => ({ id: w.name, label: w.name }));
  if (goal === "search") return Object.entries(SEARCH_SKILLS).filter(([id]) => creatures.length || (id !== "mind" && id !== "ailment"))
    .map(([id, k]) => ({ id, label: k.label, line2: `Wisdom (${k.name})` }));
  if (goal === "study") return [
    ...(creatures.length ? [{ id: "recall", label: "Recall a creature", line2: "the DM says what you know" }] : []),
    ...((s.illusions ?? []).length ? [{ id: "illusion", label: "Is it an illusion?", line2: "Intelligence (Investigation) vs spell save DC" }] : []),
    ...(s.inMaze ? [{ id: "maze", label: "Escape Maze", line2: "Intelligence (Investigation) DC 20" }] : []),
    { id: "lore", label: "A trap, magic or other lore" }];
  if (goal === "utilize") return utilizeRows(s);
  if (goal === "influence") return URGES.filter(([id]) => id !== "calm" || creatures.some(c => ["beast", "monstrosity"].includes(c.type)))
    .map(([id, label, line2]) => ({ id, label, line2 }));
  return null;
}

/** Level 3 of Utilize (the gear for that use) and of Study (which lore or illusion). */
function exploreCards(goal, choice, s) {
  const row = (name, line2) => ({ name, line2, when: "Action", item: false, concentration: false, warning: null });
  if (goal === "utilize") return [
    ...carried(choice, s).map(n => row(n, `Utilize action, ${GEAR[choice][String(n).toLowerCase()]}`)),
    ...(choice === "way" && s.doorNear ? [row(DOOR_ROW, "Utilize action")] : [])];
  if (goal === "study" && choice === "lore") return Object.entries(LORE_SKILLS).map(([name, k]) => row(name, `Intelligence (${k.name})`));
  if (goal === "study" && choice === "illusion") return (s.illusions ?? []).map(n => row(n, "Intelligence (Investigation) vs spell save DC"));
  return [];
}
const quickStudy = s => (s?.features ?? []).includes("Keen Mind");
const studyCheck = s => step("check", `The check: ${quickStudy(s) ? "Action or Bonus Action (Quick Study)" : "Action"}`);

/** Level 2: the narrowing choice, only those that have something to pick at level 3. */
export function level2(goal, summary = {}) {
  if (summary.helper === "familiar" && summary.chain && goal === "attack") return summary.ownerIncapacitated ? [] : [
    ...(summary.investment ? [{ id: "command", label: "Command it", line2: "your Bonus Action" }] : []),
    { id: "instead", label: "Instead of one of your attacks", line2: "its Reaction" }];
  if (summary.helper === "familiar" && goal === "debuff") return formRows(goal, summary).length ? [SCOPES[0]] : [];
  if (summary.helper === "familiar" && TOUCH_GOALS.includes(goal)) return familiarChoices(goal, summary);
  if (summary.helper === "controlledMount" && summary.steed?.goal === goal) return [SCOPES[0]];
  if (summary.helper === "primal" && goal === "attack") return summary.ownerIncapacitated ? []
    : [{ id: "command", label: "Command it", line2: "your Bonus Action" }, { id: "instead", label: "Instead of one of your attacks" }];
  const choices = usualLevel2(goal, summary);
  return commanded(goal, summary) ? said(choices, COMMAND) : choices;
}
function usualLevel2(goal, summary) {
  const away = awayRows(goal, summary) ?? exploreRows(goal, summary);
  if (away) return away;
  // 05 29.1: with a mastered Nick weapon the Light extra attack takes no Bonus Action; the choice stays the same.
  if (goal === "baAttack") return (summary.bonusAttacks ?? []).map(n => ({ id: n,
    label: n === "Second Light weapon" && summary.nick ? "Light attack (Nick), no Bonus Action" : n }));
  if (goal === "grapple") return [{ id: "unarmed", label: "Unarmed Strike", line2: "One of your attacks, a free hand" },
    ...(summary.grappleAttacks ?? []).map(n => ({ id: n, label: n, line2: "Its grapple attack" }))];
  if (goal === "shove") return [{ id: "push", label: "Push 5 ft" }, { id: "prone", label: "Knock Prone" }];
  if (goal === "illusion") return illusionRows(summary).map(({ id, label }) => ({ id, label }));
  if (goal === "endCondition") return endable(summary).map(([id, label]) => ({ id, label }));
  if (goal === "protect") return allies(summary).map(a => ({ id: a.id, label: a.name }));
  if (goal === "help") return [{ id: "attack", label: "Help action", line2: "assist an attack roll: an enemy within 5 ft of you" },
    ...((summary.features ?? []).includes("Distracting Strike") ? [{ id: "distract", label: "Distracting Strike" }] : []),
    { id: "check", label: "Assist an ability check" },
    ...((summary.features ?? []).includes("Improved Duplicity") ? [{ id: "sharedDistraction", label: "Shared Distraction",
      line2: "while your Invoke Duplicity illusion is up: you and allies have Advantage on attacks against a creature within 5 ft of it; Bonus Action to move it up to 30 ft" }] : [])];
  if (goal === "summon") return summonKinds(summary);
  if (goal === "special") return (summary.special ?? []).map(x => ({ id: x.name, label: x.name, line2: x.line2 ?? x.when, when: x.when }));
  if (!TAG_OF[goal]) return [];
  const out = SCOPES.filter(c => { const r = sources(goal, c.id, summary); return r.spells.length + r.items.length > 0; });
  if (goal === "healing" && summary.downAlly) out.push({ id: "stabilize", label: "Stabilize" });
  return out;
}

/** What a spell does, where its name does not say (05 26.1). */
const ROW_NOTES = {
  "guardian of faith": "a Large guardian in a space within 30 ft for 8 hours; an enemy that comes within 10 ft or starts its turn there: Dexterity save, 20 Radiant, half on a success; ends after 60 damage",
  "spirit guardians": "a 15-ft Emanation that moves with you, you choose who it spares"
};

/** One spell as a card row. warning: what ends when this is cast (PHB line 523: casting a Concentration spell ends the last). */
export function spellRow(spell, summary = {}) {
  const when = spell.action === "Magic action" ? "Action" : spell.action ?? "Action"; // a magic item's spell (castAreas)
  const warn = spell.concentration && summary.concentratingOn ? `${summary.concentratingOn} will end` : null;
  const effect = spell.effect || ROW_NOTES[String(spell.name).toLowerCase()];
  const choose = spell.chooses && !/you choose who/i.test(effect ?? "") ? "You choose who is affected" : null;
  const line2 = [spell.action ?? when, effect, spell.concentration ? "Concentration" : null, choose].filter(Boolean).join(", ");
  return { name: spell.name, line2, when, item: !!spell.item, concentration: !!spell.concentration, warning: warn };
}

/** One magic item as a card row: blue outline; line 2 names the action and what is left. */
export function itemRow(item) {
  const action = item.action ?? "Magic action";
  const left = item.charges != null ? `${item.charges} charges` : item.quantity != null ? `${item.quantity} left` : null;
  return { name: item.name, line2: item.line2 ?? [action, left].filter(Boolean).join(", "), when: action === "Magic action" || action === "Utilize action" ? "Action" : action, item: item.magic !== false, concentration: false, warning: null };
}

/** Level 3: the spells and items for a goal and choice, under Action, Bonus Action, Reaction (18.0). */
export function level3(goal, choice, summary = {}) {
  const sorted = rows => rows.map((r, i) => ({ r, i })).sort((a, b) => (WHEN_ORDER[a.r.when] ?? 9) - (WHEN_ORDER[b.r.when] ?? 9) || a.i - b.i).map(x => x.r);
  if (summary.helper === "familiar" && TOUCH_GOALS.includes(goal)) return sorted(familiarCards(goal, choice, summary));
  if (summary.helper === "familiar" && goal === "debuff") return sorted(said(formRows(goal, summary), "its own action"));
  if (summary.helper === "controlledMount" && summary.steed?.goal === goal) return [own(summary.steed.name, "Bonus Action, 1 use per Long Rest", "Bonus Action")];
  const rows = usualLevel3(goal, choice, summary, sorted);
  return commanded(goal, summary) ? said(rows, COMMAND) : rows;
}
function usualLevel3(goal, choice, summary, sorted) {
  if (goal === "endCondition") return sorted(waysFor(choice, summary));
  if (goal === "summon") return sorted(summonSpells(choice, summary).map(x => spellRow(x, summary)));
  if (goal === "utilize" || goal === "study") return exploreCards(goal, choice, summary);
  if (!TAG_OF[goal]) return [];
  if (goal === "illusion") {
    const row = ILLUSIONS.find(r => r.id === choice);
    return row ? illusionSpells(row, summary).map(x => spellRow(x, summary)) : [];
  }
  // Stabilize (18.4): the Healer's Kit, and first aid, which anyone can try (PHB: DC 10 Wisdom (Medicine)).
  const { spells, items } = goal === "healing" && choice === "stabilize"
    ? { spells: [], items: [...(summary.items ?? []).filter(x => (x.tags ?? []).includes("stabilize")), { name: "First aid", line2: "Action, DC 10 Medicine", action: "Action", magic: false }] }
    : sources(goal, choice, summary);
  const rows = [...spells.map(x => spellRow(x, summary)), ...items.map(itemRow)];
  return sorted(rows);
}

/* ---- steps ---- */

const step = (id, label) => ({ id, label });
const PATH = [step("path", "The path"), step("rest", "Rest of turn")];
/** 18.2: the steps after a spell. AoE: five; a spell that lets you choose who is affected skips Allies unless the setting is on. */
function spellSteps(choice, spell, summary) {
  if (choice !== "aoe") return [step("targets", "Targets"), step("range", "Range"), step("movement", "Movement"), step("rest", "Rest of turn")];
  const allies = spell?.chooses && !summary?.choiceAllies ? [] : [step("allies", "Allies")];
  return [step("mustHit", "Which enemy must be hit"), step("you", "You"), ...allies, step("spots", "Spots, best first"), ...PATH];
}
/** 18.2 step 3. Careful Spell (Sorcerer Metamagic) only when the creature has it and the spell asks for a saving throw. */
export function allyChoices(summary = {}, spell = null) {
  const out = [{ id: "avoid", label: "Avoid all allies" }, { id: "pick", label: "Pick allies to avoid" }, { id: "max", label: "Max damage", line2: "allies may be hit, fewest first" }];
  if (spell?.save && (summary.features ?? []).includes("Careful Spell")) out.push({ id: "careful", label: "Careful Spell", line2: "up to your Charisma modifier creatures, 1 Sorcery Point" });
  return out;
}
const STEPS = {
  // 0.70.0: the order and words of the bar's rows: With (the weapon or spell), then Target (the creature).
  attack: (c, sp, s) => [step("with", "With"), step("who", "Target"), step("where", s?.flank ? "Where · Flank: Flanking (house rule)" : "Where"), step("how", "How"), step("after", "And after")],
  baAttack: () => [step("with", "With"), step("who", "Target"), step("where", "Where"), step("rest", "Rest of turn")],
  spellDamage: spellSteps, control: spellSteps, debuff: spellSteps, buff: spellSteps, healing: spellSteps,
  retreat: () => [step("way", "Way out"), step("go", "Squares far from enemies or out of sight"), ...PATH],
  sneakAway: () => [step("spot", "Hiding spot, best first"), step("path", "The path"), step("roll", "DC 15 Dexterity (Stealth)")],
  hazard: () => [step("how", "How"), step("go", "Squares outside the hazard, nearest first"), ...PATH],
  cover: () => [step("spot", "Spot behind cover"), ...PATH],
  escape: () => [step("check", "The check against the escape DC")],
  prone: () => [step("done", "Drop prone: free")],
  standUp: (c, sp, s) => [halfSpeed("Stand up", s)],
  mount: (c, sp, s) => [halfSpeed("Mount", s)],
  dismount: (c, sp, s) => [halfSpeed("Dismount", s)],
  hide: () => [step("spot", "Spot out of every enemy's sight"), step("cover", "The GM confirms cover"), ...PATH, step("roll", "DC 15 Dexterity (Stealth)")],
  grapple: () => [step("who", "Who"), step("path", "The path"), step("after", "And after")],
  shove: choice => [step("who", "Who"), ...(choice === "push" ? [step("spots", "Spots, best first")] : []), step("path", "The path"), step("after", "And after")],
  illusion: () => [step("where", "Where it goes"), step("rest", "Rest of turn")],
  protect: () => [step("stand", "Spot within 5 ft or in the way"), step("path", "The path"), step("who", "Who"), step("with", "With what"), step("after", "And after")],
  // Shared Distraction is advice only (05 26.1): nothing to pick.
  help: choice => (choice === "sharedDistraction" ? [step("rest", "Rest of turn")] : [step("ally", "Which ally"), ...(choice === "check" ? [] : [step("enemy", "Which enemy")]),
    ...(choice === "distract" ? [step("rest", "Rest of turn")] : [step("spot", "Spot within 5 ft"), ...PATH])]),
  endCondition: () => [...PATH],
  summon: () => [step("spell", "The spell"), step("where", "Where it appears"), step("rest", "Rest of turn")],
  movement: () => [step("how", "How"), ...PATH],
  search: choice => [...(choice === "mind" || choice === "ailment" ? [step("who", "Who")] : []), step("spot", "Spot with a clear line, out of enemy reach"), ...PATH, step("check", "The check")],
  study: (choice, spell, s) => [...(choice === "maze" ? [] : [step("which", "Which one")]), studyCheck(s)],
  utilize: choice => (choice === "signal" || choice === "anchor" ? [step("item", "Which item"), step("rest", "Rest of turn")]
    : [step("item", "Which item"), ...(choice === "bind" ? [step("who", "Who")] : []), step("spot", "Spot, best first"), ...PATH]),
  influence: () => [step("who", "Which creature"), step("ask", "What you ask"), step("check", "The check, if the DM says hesitant")],
  object: () => [step("who", "Which object"), step("spot", "Spot in reach, best first"), ...PATH, step("check", "The attack")],
  dodge: () => [step("rest", "Rest of turn")],
  disengage: () => [...PATH],
  dash: () => [...PATH],
  teleport: () => [step("done", "Fey Step: its Bonus Action"), ...PATH],
  seeThrough: () => [step("done", "See through its eyes: your Bonus Action")]
};
/** Stand up, Mount and Dismount cost half your Speed (Stand up: 5 ft with Athlete). */
function halfSpeed(what, summary) {
  const cost = standUpCost(summary?.speeds?.walk ?? 30, what === "Stand up" && !!summary?.athlete) ?? 0;
  return { id: "cost", label: `${what}: costs ${cost} ft`, cost };
}
/** The steps a goal asks, in order. A goal with no steps of its own returns only its end: Rest of turn. */
export function stepsFor(goal, choice = null, spell = null, summary = null) {
  if (!goalById(goal)) return [];
  let steps = (STEPS[goal] ?? (() => [step("rest", "Rest of turn")]))(choice, spell, summary);
  if (summary?.canReady && readyAllowed(goal, spell) && choice !== "sharedDistraction") steps = withWhen(goal, steps);
  steps = commanded(goal, summary) ? [step("order", COMMAND), ...steps] : steps;
  return withNotes(goal, steps, summary);
}

/* ---- 0.75.0: class features and roll options on the goals (B127, B43) ---- */

/** Class features that change how a goal is planned: [goal, feature, note]. The note follows the goal's first step. */
const FEATURE_NOTES = [
  ["attack", "steady aim", s => (hasFeature(s.features, "roving aim")
    ? "Steady Aim: Bonus Action for Advantage if you haven't moved this turn"
    : "Steady Aim: Bonus Action for Advantage if you haven't moved this turn; Speed 0 after")],
  ["retreat", "fleet step", () => "Fleet Step: Step of the Wind right after another Bonus Action"],
  ["movement", "fleet step", () => "Fleet Step: Step of the Wind right after another Bonus Action"],
  ["movement", "trickster's transposition", () => "Trickster's Transposition: move your illusion (Bonus Action) and swap places with it"],
  ["movement", "cloak of shadows", () => "Cloak of Shadows: while shrouded, through occupied spaces as Difficult Terrain"],
  ["sneakAway", "cloak of shadows", () => "Cloak of Shadows: while shrouded, Invisible and through occupied spaces"]
];
const hasFeature = (list, name) => (list ?? []).some(n => norm(n).replace(/’/g, "'").replace(/\s*\(.*\)$/, "") === name);

/** The goal's first step carries its class feature notes and the roll options this creature has for the goal's check. */
function withNotes(goal, steps, summary) {
  if (!summary || !steps.length) return steps;
  const notes = FEATURE_NOTES.filter(([g, name]) => g === goal && hasFeature(summary.features, name)).map(([, , text]) => text(summary));
  const help = summary.rollHelp?.[goal] ?? [];
  if (help.length) notes.push(`On the roll: ${help.length > 3 ? `${help.slice(0, 3).join(", ")} and ${help.length - 3} more` : help.join(", ")}`);
  return notes.length ? [{ ...steps[0], label: [steps[0].label, ...notes].join(" · ") }, ...steps.slice(1)] : steps;
}

/** The skills each goal's check can use (2024 PHB), with their abilities. */
const ROLL_GOALS = {
  hide: ["ste"], sneakAway: ["ste"], escape: ["ath", "acr"], search: ["ins", "med", "prc", "sur"],
  study: ["arc", "his", "inv", "nat", "rel"], influence: ["ani", "dec", "itm", "prf", "per"]
};
const SKILL_ABILITY = { ste: "dex", acr: "dex", ath: "str", ins: "wis", med: "wis", prc: "wis", sur: "wis", ani: "wis",
  arc: "int", his: "int", inv: "int", nat: "int", rel: "int", dec: "cha", itm: "cha", prf: "cha", per: "cha" };
const AUTOMATIC = ["floor", "penalty", "autoAdvantage", "autoDisadvantage", "totalFloor", "autoBonus"];

/**
 * The roll options (roll-traits.mjs) this creature could use on each goal's check, by their short names. Only options
 * it holds itself, with uses left; those that hang on the card's source or a place (auras, purposes) are left to the card.
 * holder: { items: [{name, uses: {max, value}}], effects: [names], inspiration }; proficient: skill keys.
 */
export function rollHelpFor(holder, proficient = [], traits = ROLL_TRAITS) {
  const pool = traits === ROLL_TRAITS ? CANDIDATES : traits.filter(candidate);
  // 0.75.2: each option is checked once, not once per goal (holds reads every item by name).
  const held = new Map();
  const isHeld = t => { if (!held.has(t)) held.set(t, holds(t, holder)); return held.get(t); };
  const out = {};
  for (const [goal, skills] of Object.entries(ROLL_GOALS)) {
    const abilities = skills.map(k => SKILL_ABILITY[k]);
    const names = pool.filter(t => (!t.keys || t.keys.some(k => skills.includes(k)))
      && (!t.abilities || t.abilities.some(a => abilities.includes(a)))
      && (!t.proficient || skills.some(k => proficient.includes(k)))
      && isHeld(t))
      .map(t => String(t.label).split(":")[0].trim());
    const unique = [...new Set(names)];
    if (unique.length) out[goal] = unique;
  }
  return out;
}
/** Options a goal line can name: the creature's own, used on skill checks, not hanging on a card's source or a place. */
const candidate = t => !AUTOMATIC.includes(t.kind) && !(t.other && !t.self) && t.types?.includes("skill")
  && !!(t.items || t.effects || t.inspiration)
  && !t.aura && !t.purposes && !t.familiarNear && !t.fromTypes && !t.casterItems && !t.casterEffects && !t.damageTypes;
const CANDIDATES = ROLL_TRAITS.filter(candidate);
/** The item and effect names that can give a creature one of them, as roll-options.mjs compares names. */
const SOURCES = new Set(CANDIDATES.flatMap(t => [...(t.items ?? []), ...(t.effects ?? [])]).map(baseName));

/** The world setting "Check card roll options": off, no roll options anywhere (checks.mjs reads it the same way). */
const rollOptionsOn = () => { try { return globalThis.game.settings.get("flight-plan", "rollOptions") !== false; } catch { return false; } };

/** rollHelpFor from an actor: its items with uses left, its active effects and Heroic Inspiration. */
function rollHelpOf(actor, all) {
  if (!rollOptionsOn()) return {};
  const inspiration = !!actor?.system?.attributes?.inspiration;
  const effects = arr(actor?.appliedEffects ?? actor?.effects).filter(e => !e.disabled).map(e => e.name);
  // 0.75.2: most creatures hold no option at all; say so without reading every option (this runs on every bar draw).
  if (!inspiration && ![...all.map(i => i.name), ...effects].some(n => SOURCES.has(baseName(n)))) return {};
  const items = all.map(i => {
    const max = Number(i.system?.uses?.max) || 0;
    return { name: i.name, uses: { max, value: max ? Number(i.system.uses.value ?? max - (i.system.uses.spent ?? 0)) : 0 } };
  });
  const proficient = Object.entries(actor?.system?.skills ?? {}).filter(([, v]) => (v?.value ?? 0) >= 1).map(([k]) => k);
  return rollHelpFor({ items, effects, inspiration }, proficient);
}

/* ---- Ready (05 section 23) ---- */

/** Goals that use the Action. */
const READY_GOALS = ["attack", "spellDamage", "grapple", "shove", "control", "debuff", "illusion", "healing", "buff", "endCondition",
  "help", "protect", "summon", "movement", "search", "study", "utilize", "influence"];
export const WHEN_DEFAULT = "now";
export const whenRows = () => [{ id: "now", label: "Now", line2: "your Action this turn" },
  { id: "ready", label: "Ready", line2: "your Reaction when the trigger happens" }];
/** In combat, on its own turn, with the Reaction free. */
export const canReadyNow = ({ combat, ownTurn, reactionUsed, cantReact }) => !!(combat && ownTurn && !reactionUsed && !cantReact);
/** The goal, and the spell or item picked (a row or a spell: its `when` or `action`), uses the Action. */
export function readyAllowed(goal, row = null) {
  const when = row?.when ?? row?.action ?? "Action";
  return READY_GOALS.includes(goal) && (when === "Action" || when === "Magic action");
}
/** When comes before The path or Rest of turn. Attack has neither: And after gives way to When, The path. */
function withWhen(goal, steps) {
  const when = step("when", "When");
  if (goal === "attack") return [...steps.filter(x => x.id !== "after"), when, step("path", "The path")];
  const at = steps.findIndex(x => x.id === "path" || x.id === "rest");
  return at < 0 ? [...steps, when] : [...steps.slice(0, at), when, ...steps.slice(at)];
}
/** The When card follows the last pick: on an AoE spell that is the spot. */
export const whenOpen = area => !area || (area.step === "spots" && area.picks.spot !== null);
/** A readied spell is held with Concentration (PHB), which ends what was held before. */
export const readyWarnings = (name, summary = {}) => [`Ready holds ${name} with Concentration until your next turn`,
  ...(summary.concentratingOn ? [`${summary.concentratingOn} will end`] : [])];

/* ---- plans saved by 0.26 ---- */

const OLD = { next: "attack", range: "attack", area: "spellDamage", away: "retreat", free: "escape", protect: "protect", there: "movement", retreat: "retreat", hide: "hide", hazard: "hazard" };
/** A 0.26 goal id as the new id; a new id stays; anything else null. */
export const goalFromOld = id => (goalById(id) ? id : OLD[id] ?? null);
/** A goal saved with a plan, with the new id and label. A 0.26 plan keeps its use and target; null stays null. */
export function goalFromOldPlan(goal) {
  if (!goal?.id) return goal ?? null;
  const id = goalFromOld(goal.id);
  return !id || id === goal.id ? goal : { ...goal, id, label: goalLabel(id) };
}

/* ---- from an actor ---- */

const arr = c => (Array.isArray(c) ? c : Array.from(c?.values?.() ?? c ?? []));
const ACTION = { action: "Action", bonus: "Bonus Action", reaction: "Reaction" };
const norm = s => String(s ?? "").trim().toLowerCase();

/** Tags from a spell or item's activities (damage, healing) and school (illusion). A "cast" activity counts as the spell it
 * casts, except an area spell, which is its own AoE entry (castAreas). */
function tagsOf(item, depth = 0) {
  const acts = arr(item.system?.activities);
  const tags = new Set();
  if (acts.some(a => arr(a.damage?.parts).length)) tags.add("damage");
  if (acts.some(a => a.type === "heal")) tags.add("healing");
  if (item.system?.school === "ill") tags.add("illusion");
  const name = norm(item.name).replace(/\u2019/g, "'");
  for (const [tag, list] of Object.entries(BY_NAME)) if (item.type === "spell" && list.has(name)) tags.add(tag);
  if (!depth) for (const a of acts.filter(x => x.type === "cast")) { const sp = castSpell(a); if (sp && !areaOfCast(a, sp)) tagsOf(sp, 1).forEach(t => tags.add(t)); }
  return [...tags];
}

/** The area a cast activity's spell fills (the activity's own target when it overrides the spell's), or null. */
function areaOfCast(activity, spell) {
  const target = activity.target?.override ? activity.target : spell.system?.target;
  const range = activity.range?.override ? activity.range : spell.system?.range;
  const t = target?.template;
  if (!t?.type || !Number(t.size)) return null;
  return { type: t.type, size: Number(t.size) || null, width: Number(t.width) || null, self: range?.units === "self", range: Number(range?.value) || 0 };
}

/**
 * Magic items that cast an area spell (Wand of Web, Necklace of Fireballs, Staff of Fire): one AoE entry per spell, named
 * "Web (Wand of Web)", so the bar gives it the area spots it gives a spell. Only items the creature can use now: identified,
 * and attuned when the item needs it (DMG 2024, Attunement).
 */
function castAreas(all) {
  const usable = i => i.type !== "spell" && i.system?.identified !== false
    && (i.system?.magicAvailable ?? (i.system?.attunement !== "required" || !!i.system?.attuned)) !== false;
  const out = [];
  for (const item of all.filter(usable)) {
    const uses = item.system?.uses ?? {};
    const charges = Number(uses.max) ? Number(uses.max) - Number(uses.spent ?? 0) : null;
    for (const a of arr(item.system?.activities).filter(x => x.type === "cast")) {
      const sp = castSpell(a);
      const area = sp && areaOfCast(a, sp);
      if (!area) continue;
      const ignored = arr(a.spell?.properties);
      const concentration = a.duration?.override ? !!a.duration.concentration : arr(sp.system?.properties).includes("concentration") && !ignored.includes("concentration");
      const dc = a.spell?.challenge?.override ? Number(a.spell.challenge.save) || null : null;
      const affects = sp.system?.target?.affects ?? {};
      out.push({
        name: `${sp.name} (${item.name})`, item: item.name, level: Number(a.spell?.level ?? sp.system?.level) || 0, tags: tagsOf(sp, 1),
        range: area.range, scopes: ["aoe"], action: "Magic action", concentration, area,
        effect: [charges !== null ? `${charges} charges left` : null, dc ? `DC ${dc}` : null].filter(Boolean).join(", "),
        ...(affects.choice || /creatures? of your choice/i.test(sp.system?.description?.value ?? "") ? { chooses: true } : {}),
        ...(arr(sp.system?.activities).some(x => x.type === "save") ? { save: true } : {})
      });
    }
  }
  return out;
}
const MAGIC_EQUIPMENT = ["wand", "rod", "staff"];

/**
 * Combat spells by goal. Levels 0 to 2: knowledge/rules-2024.md, "Combat spells by goal" (PHB lines there).
 * Levels 3 to 9 (0.48.2): the spells in dnd5e 6.1.2's spells24 pack, sorted by what each does to its target; damage
 * and healing come from the activities, so only control, debuff and buff are named. Casting of a minute or more is
 * left out by isLong.
 */
const names = list => new Set(list.split(",").map(n => n.trim().toLowerCase()));
const BY_NAME = {
  control: names("Animal Friendship, Arms of Hadar, Calm Emotions, Charm Person, Command, Compelled Duel, Crown of Madness, Darkness, Dissonant Whispers, Ensnaring Strike, Entangle, Fog Cloud, Friends, Grease, Gust of Wind, Hold Person, Levitate, Silence, Sleep, Spike Growth, Suggestion, Tasha's Hideous Laughter, Hideous Laughter, Thunderous Smite, Web, Wrathful Smite, "
    + "Hypnotic Pattern, Sleet Storm, Stinking Cloud, Fear, Wind Wall, Banishment, Black Tentacles, Evard's Black Tentacles, Charm Monster, Compulsion, Confusion, Dominate Beast, "
    + "Polymorph, Resilient Sphere, Otiluke's Resilient Sphere, Hold Monster, Dominate Person, Telekinesis, Wall of Force, Wall of Stone, Eyebite, Flesh to Stone, "
    + "Irresistible Dance, Otto's Irresistible Dance, Mass Suggestion, Forcecage, Reverse Gravity, Divine Word, Dominate Monster, Maze, Power Word Stun, True Polymorph"),
  debuff: names("Bane, Blindness/Deafness, Color Spray, Compelled Duel, Enlarge/Reduce, Faerie Fire, Guiding Bolt, Heat Metal, Mind Sliver, Mind Spike, Ray of Enfeeblement, Ray of Sickness, Shining Smite, Starry Wisp, Vicious Mockery, Zone of Truth, "
    + "Bestow Curse, Dispel Magic, Slow, Phantasmal Killer, Contagion, Modify Memory, Befuddlement"),
  buff: names("Aid, Alter Self, Armor of Agathys, Barkskin, Blade Ward, Bless, Blur, Calm Emotions, Enlarge/Reduce, Expeditious Retreat, False Life, Heroism, Invisibility, Jump, Longstrider, Mage Armor, Magic Weapon, Mirror Image, Pass without Trace, Protection from Evil and Good, Protection from Poison, Resistance, Sanctuary, Shield, Shield of Faith, Shillelagh, Spider Climb, Warding Bond, "
    + "Beacon of Hope, Blink, Fly, Haste, Protection from Energy, Death Ward, Fire Shield, Freedom of Movement, Greater Invisibility, Polymorph, "
    + "Stoneskin, Antilife Shell, Dispel Evil and Good, Globe of Invulnerability, True Seeing, Holy Aura, Mind Blank, Foresight, Time Stop")
};
/** 18.4: what ends which condition (dnd5e has no field for it). PHB lines: knowledge/rules-2024.md "Ending conditions". */
const CURES = {
  "lesser restoration": ["poisoned", "blinded", "deafened", "paralyzed"], "protection from poison": ["poisoned"], "calm emotions": ["charmed"],
  // Incapacitating the grappler ends the grapple.
  "hold person": ["grappled"], sleep: ["grappled"], "tasha's hideous laughter": ["grappled"], "hideous laughter": ["grappled"],
  // Levels 3 to 9 (0.48.2, dnd5e 6.1.2 spells24 text). Freedom of Movement: spend 5 ft to escape a grapple.
  "greater restoration": ["charmed", "petrified", "exhaustion"], heal: ["blinded", "deafened", "poisoned"],
  "power word heal": ["charmed", "frightened", "paralyzed", "poisoned", "stunned"], "freedom of movement": ["grappled"],
  "hypnotic pattern": ["grappled"], banishment: ["grappled"], "hold monster": ["grappled"], eyebite: ["grappled"], "power word stun": ["grappled"]
};
const curesOf = name => CURES[norm(name).replace(/\u2019/g, "'")] ?? null;
const LONG = ["minute", "hour", "day", "week", "month", "year"];
/** Casting that takes minutes is never a turn choice (Prayer of Healing, Find Familiar). */
const isLong = item => LONG.includes(item.system?.activation?.type ?? arr(item.system?.activities).map(a => a.activation?.type).find(Boolean));
const actionOf = item => ACTION[arr(item.system?.activities).map(a => a.activation?.type).find(Boolean) ?? item.system?.activation?.type] ?? "Action";

/** 0.77.0: a monster the GM runs (no player owns it): its stat block abilities go on the bar. */
const monsterOwn = actor => actor?.type === "npc" && !actor?.hasPlayerOwner;

/**
 * A spell a monster casts through its Spellcasting (dnd5e keeps a copy of it, flags.dnd5e.cachedFor, prepared 0): the
 * limit of the cast activity that holds it ("2 of 2 left today"), and whether that is a Legendary Action. null otherwise.
 */
function spellcastingUse(spell, all) {
  const m = /^\.Item\.([^.]+)\.Activity\.([^.]+)$/.exec(String(spell.flags?.dnd5e?.cachedFor ?? ""));
  if (!m) return null;
  const owner = all.find(i => (i._id ?? i.id) === m[1]);
  if (owner?.type !== "feat") return null;
  const act = arr(owner.system?.activities).find(a => (a._id ?? a.id) === m[2]);
  if (!act) return null;
  const limit = limitOf(act.uses);
  return { ready: limit?.ready ?? true, text: limit?.text ?? "", legendary: !ACTION[act.activation?.type] };
}

/**
 * The monster's stat block abilities (statblock-core.mjs): spells: those filed under a spell goal, as spells (ready ones);
 * special: ready ones that fit no goal; abilities: every one with its button's goal, line and whether it is used up.
 */
function statblockOf(actor, all, ctx) {
  if (!monsterOwn(actor)) return { spells: [], special: [], abilities: [] };
  // 0.79.0: between its turns (ctx.between), its Legendary Actions too.
  const list = [...abilitiesOf(all, { skip: ctx.teleports ?? [] }), ...(ctx.between ? legendariesOf(all, actor.system?.resources?.legact) : [])];
  const ready = list.filter(a => a.limit?.ready ?? true);
  const lineOf = a => [a.when, a.limit?.text].filter(Boolean).join(", ");
  return {
    spells: ready.filter(a => a.goal !== "special").map(a => ({
      name: a.name, level: 0, tags: a.tags, range: a.range, scopes: [a.scope], action: a.when, concentration: false, effect: a.limit?.text ?? "",
      ability: true, ...(a.area ? { area: a.area } : {}), ...(a.save !== undefined ? { save: true } : {})
    })),
    special: ready.filter(a => a.goal === "special").map(a => ({ name: a.name, when: a.when, line2: lineOf(a) })),
    abilities: list.map(a => ({
      name: a.name, goal: a.goal, group: a.group, choice: a.goal === "special" ? a.name : a.scope, when: a.when,
      line2: a.limit && !a.limit.ready ? a.limit.back : lineOf(a), ...(a.limit && !a.limit.ready ? { spent: true } : {}),
      kind: a.limit?.kind ?? null, range: a.range, ...(a.area ? { area: a.area } : {}), ...(a.save !== undefined ? { save: a.save } : {})
    }))
  };
}

const speedsOf = actor => {
  const movement = actor?.system?.attributes?.movement ?? {};
  const from = movement.speeds ?? movement;
  return Object.fromEntries(["walk", "fly", "swim", "climb", "burrow"].map(k => [k, Number(from[k]) || 0]));
};

/**
 * A summary from an actor's data.
 * @param {object} actor
 * @param {{mount?: object, hazard?: boolean, allyConditions?: string[], objectNear?: boolean, helper?: string|null,
 *   owner?: object|null, ownerIncapacitated?: boolean}} [ctx]  what the scene says; owner: the familiar's owner, when near
 */
export function summarise(actor, ctx = {}) {
  const all = arr(actor?.items);
  const own = monsterOwn(actor);
  const cast = i => (own ? spellcastingUse(i, all) : null);
  const seen = new Set();
  const spells = all.filter(i => i.type === "spell" && ((i.system?.level ?? 0) === 0 || (i.system?.prepared ?? 1) !== 0 || cast(i)) && !isLong(i)
    && (!cast(i) || cast(i).ready) && !cast(i)?.legendary && !seen.has(i.name) && seen.add(i.name)).map(i => {
    const sys = i.system ?? {};
    const template = sys.target?.template;
    const area = !!template?.type;
    const affects = sys.target?.affects ?? {};
    const many = Number(affects.count) > 1 || String(affects.count ?? "").includes("@");
    // "Creatures of your choice": a data flag, or only the text (Sleep, sleep.yml:5).
    const chooses = area && (!!affects.choice || /creatures? of your choice/i.test(sys.description?.value ?? ""));
    return {
      name: i.name, level: Number(sys.level) || 0, tags: tagsOf(i), ...(curesOf(i.name) ? { cures: curesOf(i.name) } : {}), range: Number(sys.range?.value) || 0,
      scopes: [area ? "aoe" : many ? "multiple" : "single"],
      action: actionOf(i), concentration: arr(sys.properties).includes("concentration"), effect: cast(i)?.text ?? "",
      ...(area ? { area: { type: template.type, size: Number(template.size) || null, width: Number(template.width) || null, self: sys.range?.units === "self", range: Number(sys.range?.value) || 0 } } : {}),
      ...(chooses ? { chooses } : {}),
      ...(sys.range?.units === "touch" ? { touch: true } : {}),
      // 05 22.2: no "other creature" value in dnd5e (knowledge/dnd5e-api.md): the ally type, or the text of Warding Bond.
      ...(affects.type === "ally" || /touch another creature|another creature that is willing/i.test(sys.description?.value ?? "") ? { otherOnly: true } : {}),
      ...(arr(sys.activities).some(a => a.type === "save") ? { save: true } : {})
    };
  });
  spells.push(...castAreas(all));
  const magic = i => i.type === "consumable" || (i.type === "equipment" && MAGIC_EQUIPMENT.includes(i.system?.type?.value));
  const items = all.filter(i => magic(i) || (i.type === "weapon" && i.system?.equipped)).map(i => {
    const sys = i.system ?? {};
    if (i.type === "weapon") return { name: i.name, kind: "weapon" };
    const wand = i.type === "equipment";
    return {
      name: i.name, kind: "magic", tags: tagsOf(i), scopes: ["single"],
      action: wand ? "Magic action" : sys.type?.value === "potion" ? "Bonus Action" : actionOf(i),
      ...(wand ? { charges: Number(sys.uses?.max) ? Number(sys.uses.max) - Number(sys.uses.spent ?? 0) : null } : { quantity: Number(sys.quantity) || 0 })
    };
  });
  const features = all.filter(i => i.type === "feat").map(i => i.name);
  // 0.77.0: a monster's stat block (MM 2024): each ability is filed under the goal it serves; one that fits none is "special".
  const statblock = statblockOf(actor, all, ctx);
  spells.unshift(...statblock.spells);
  const special = statblock.special;
  // 18.4 healing that is not a spell or magic item. The Healer feat's Battle Medic spends a use of a Healer's Kit (PHB).
  const kit = all.find(i => norm(i.name) === "healer's kit");
  if (kit) {
    const uses = Number(kit.system?.uses?.max) ? Number(kit.system.uses.max) - Number(kit.system.uses.spent ?? 0) : null;
    const left = uses === null ? "" : `, ${uses} uses`;
    const at = items.findIndex(x => x.name === kit.name);
    if (at >= 0) items.splice(at, 1);
    items.push({ name: kit.name, kind: "gear", magic: false, tags: ["stabilize"], action: "Utilize action", line2: `Utilize action${left}` });
    if (features.some(n => norm(n) === "healer")) items.push({ name: "Battle Medic", kind: "gear", magic: false, tags: ["healing"], scopes: ["single"], action: "Utilize action", line2: `Utilize action, Healer's Kit${left}` });
  }
  if (features.some(n => norm(n) === "second wind")) items.push({ name: "Second Wind", kind: "gear", magic: false, tags: ["healing"], scopes: ["single"], action: "Bonus Action", line2: "Bonus Action, self" });
  if (features.some(n => norm(n) === "lay on hands")) items.push({ name: "Lay on Hands", kind: "gear", magic: false, cures: ["poisoned"], action: "Bonus Action", line2: "Bonus Action, 5 points from the pool" });
  // B68: class, species and weapon mastery abilities (abilities-core.mjs), after the healing above.
  const classes = all.filter(i => i.type === "class").map(i => i.name);
  const weapons = all.filter(i => i.type === "weapon" && i.system?.equipped)
    .map(i => ({ name: i.name, mastery: i.system?.mastery ?? "", baseItem: i.system?.type?.baseItem ?? "" }));
  const known = actor?.system?.traits?.weaponProf?.mastery?.value ?? [];
  const raging = rageOn(actor); // 0.82.0: a Rage that is on is not offered again
  for (const r of [...featureAbilities(features, classes), ...masteryAbilities(weapons, known)])
    if (!(raging && r.name === "Rage") && !items.some(x => x.name === r.name)) items.push(r);
  // A stat block attack that grapples says so with an escape DC (18.3 Grapple, "its own grapple attack").
  const grappleAttacks = all.filter(i => ["weapon", "feat"].includes(i.type) && /escape\s+DC/i.test(i.system?.description?.value ?? "")
    && arr(i.system?.activities).some(a => a.type === "attack")).map(i => i.name);
  const light = all.filter(i => i.type === "weapon" && i.system?.equipped && arr(i.system?.properties).includes("lgt"));
  const bonusAttacks = [...(features.some(n => norm(n) === "martial arts") ? ["Martial Arts"] : []), ...(light.length >= 2 ? ["Second Light weapon"] : [])];
  const nick = light.some(i => norm(i.system?.mastery) === "nick" && mastered({ name: i.name, baseItem: i.system?.type?.baseItem }, known));
  const effect = arr(actor?.effects).find(e => arr(e.statuses).includes("concentrating") || /^concentrating:/i.test(e.name ?? ""));
  const owner = ctx.owner ? summarise(ctx.owner) : null;
  return {
    touch: (owner?.spells ?? []).filter(x => x.touch), ownerConcentratingOn: owner?.concentratingOn ?? null, ownerIncapacitated: !!ctx.ownerIncapacitated,
    chain: !!ctx.chain, investment: !!ctx.investment, form: ctx.chain ? formOf(all) : [],
    steed: ctx.helper === "controlledMount" ? steedOf(all, actor?.system?.details?.type?.value) : null,
    name: actor?.name ?? "", kind: actor?.type ?? "npc",
    conditions: arr(actor?.statuses).map(norm), concentratingOn: effect ? String(effect.name).replace(/^concentrating:\s*/i, "") || null : null,
    spells, items, features, bonusAttacks, grappleAttacks, nick, special, rollHelp: rollHelpOf(actor, all),
    abilities: statblock.abilities, multiattack: actor?.type === "npc" ? multiattackOf(all) : null,
    utility: all.filter(i => ["consumable", "loot", "tool", "equipment", "weapon"].includes(i.type) && !arr(i.system?.properties).includes("mgc")
      && Object.values(GEAR).some(use => use[norm(i.name)])).map(i => i.name),
    creatures: ctx.creatures ?? [], illusions: ctx.illusions ?? [], inMaze: !!ctx.inMaze, doorNear: !!ctx.doorNear,
    downAlly: !!ctx.downAlly, choiceAllies: !!ctx.choiceAllies, canReady: !!ctx.canReady,
    gear: all.some(i => ["consumable", "loot", "tool", "equipment"].includes(i.type)),
    objects: ctx.objects ?? [],
    objectNear: !!ctx.objectNear, mount: ctx.mount ?? { near: false, mounted: false }, hazard: !!ctx.hazard, allyConditions: ctx.allyConditions ?? [],
    allies: ctx.allies ?? [], helper: ctx.helper ?? null,
    speeds: speedsOf(actor), athlete: features.some(n => norm(n) === "athlete"),
    teleports: ctx.teleports ?? [], water: !!ctx.water, climbable: !!ctx.climbable, holds: ctx.holds ?? []
  };
}
