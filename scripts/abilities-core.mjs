/**
 * B68: class, species and weapon mastery abilities as goal rows (2024 PHB). Pure: names in, rows out.
 * A row has the shape goal-tree.mjs uses for gear: { name, kind: "gear", magic: false, tags, scopes, action, line2 }.
 * Abilities that only change an attack you already make (Vex, Graze, Cleave, Nick, Sneak Attack) are not goals and stay out;
 * their words show on the weapon's row (05 29.1). Extra Attack counts the attacks of one Attack action (05 29.2).
 */

import { multiattackOf } from "./statblock-core.mjs";

const norm = s => String(s ?? "").trim().toLowerCase().replace(/’/g, "'");
const row = (name, tag, action, line2, scopes = ["single"]) => ({ name, kind: "gear", magic: false, tags: [tag], scopes, action, line2 });

/** Features matched by name (a Battle Master maneuver may be named "Maneuver: Trip Attack"). Each gives one or more rows. */
const FEATURES = {
  // Classes
  "rage": [row("Rage", "buff", "Bonus Action", "Bonus Action, you: Resistance to Bludgeoning, Piercing and Slashing damage, Rage Damage on Strength attacks")],
  "bardic inspiration": [row("Bardic Inspiration", "buff", "Bonus Action", "Bonus Action, a creature within 60 ft gains a Bardic Inspiration die")],
  "stunning strike": [row("Stunning Strike", "control", "Action", "On a hit with a Monk weapon or Unarmed Strike, 1 Focus Point: Constitution save or Stunned")],
  "cunning strike": [
    row("Cunning Strike: Trip", "control", "Action", "With Sneak Attack, 1d6 of its dice: Large or smaller, Dexterity save or Prone"),
    row("Cunning Strike: Poison", "debuff", "Action", "With Sneak Attack, 1d6 of its dice and a Poisoner's Kit: Constitution save or Poisoned")
  ],
  "trip attack": [row("Trip Attack", "control", "Action", "On a hit, a Superiority Die: Large or smaller, Strength save or Prone")],
  "pushing attack": [row("Pushing Attack", "control", "Action", "On a hit, a Superiority Die: Large or smaller, Strength save or pushed up to 15 ft")],
  "menacing attack": [row("Menacing Attack", "control", "Action", "On a hit, a Superiority Die: Wisdom save or Frightened until the end of your next turn")],
  "disarming attack": [row("Disarming Attack", "debuff", "Action", "On a hit, a Superiority Die: Strength save or it drops an object you choose")],
  "rally": [row("Rally", "buff", "Bonus Action", "Bonus Action, a Superiority Die: an ally who can see or hear you gains Temporary Hit Points")],
  // Species
  "breath weapon": [row("Breath Weapon", "damage", "Action", "In place of one attack: 15 ft cone or 30 ft line, Dexterity save, damage grows with level", ["aoe"])],
  "hill's tumble": [row("Hill's Tumble", "control", "Action", "On a hit that deals damage: Large or smaller is knocked Prone")],
  "frost's chill": [row("Frost's Chill", "debuff", "Action", "On a hit that deals damage: 1d6 Cold damage and Speed -10 ft until your next turn")],
  "stone's endurance": [row("Stone's Endurance", "buff", "Reaction", "Reaction when you take damage: roll 1d12 plus your Constitution modifier and take that much less")],
  "adrenaline rush": [row("Adrenaline Rush", "buff", "Bonus Action", "Bonus Action: Dash, and Temporary Hit Points equal to your Proficiency Bonus")],
  "healing hands": [row("Healing Hands", "healing", "Action", "Magic action, touch: d4s equal to your Proficiency Bonus, once per Long Rest")]
};

/** Cleric Channel Divinity (2024 PHB): one feature named Channel Divinity, two uses of it. Only for a Cleric. */
const CLERIC_CHANNEL = [
  row("Turn Undead", "control", "Action", "Magic action, Channel Divinity: Undead within 30 ft, Wisdom save or Frightened and Incapacitated", ["aoe"]),
  row("Divine Spark", "healing", "Action", "Magic action, Channel Divinity: a creature within 30 ft regains 1d8 plus your Wisdom modifier")
];

/** What each mastery does, in plain words (2024 PHB p276). Shown on the weapon's row and on the goal rows. */
export const MASTERY_WORDS = {
  cleave: "hit, one more attack on a creature within 5 ft of it, once per turn",
  graze: "on a miss, damage equal to your ability modifier",
  nick: "the Light extra attack is part of the Attack action, once per turn",
  push: "hit, push it up to 10 ft away (Large or smaller)",
  sap: "hit, Disadvantage on its next attack roll",
  slow: "hit and deal damage, Speed -10 ft until your next turn",
  topple: "hit, Constitution save or Prone",
  vex: "hit and deal damage, Advantage on your next attack on it"
};

/** The masteries that are goals because they hinder the target. Vex, Graze, Cleave and Nick only change your own attack. */
const MASTERY = { topple: "control", push: "control", sap: "debuff", slow: "debuff" };

const cap = s => s.replace(/^./, c => c.toUpperCase());

/** Whether the creature knows this weapon's mastery: known lists base weapons (a weapon with no base item: its name). */
export function mastered(weapon, known = []) {
  const have = new Set([...known].map(norm));
  return have.has(norm(weapon?.baseItem)) || have.has(norm(weapon?.name));
}

/** "Push: hit, ..." for a mastered weapon { name, mastery, baseItem }; null when it has no mastery the creature knows. */
export function masteryLine(weapon, known = []) {
  const m = norm(weapon?.mastery);
  return MASTERY_WORDS[m] && mastered(weapon, known) ? `${cap(m)}: ${MASTERY_WORDS[m]}` : null;
}

/** The base name of a feature: "Maneuver: Trip Attack" and "Trip Attack (Battle Master)" are "trip attack". */
export const base = name => norm(name).replace(/^maneuvers?:\s*/, "").replace(/\s*\(.*\)$/, "");

/** "Rage", "Rage: Bear", "Rage (Eagle)"; not "Rage of the Gods", a feature of its own. */
const RAGE_NAME = /^rage(?!\s+of\b)\b/;

/** 0.82.0: is this creature's own Rage on? Its Rage feature, and an effect that is on and named for it or made by it. */
export function rageOn(actor) {
  const rage = Array.from(actor?.items ?? []).find(i => i.type === "feat" && base(i.name) === "rage");
  if (!rage) return false;
  // dnd5e 6 notes what applied an effect in system.origin; an effect dragged on by hand has Foundry's own origin.
  const from = e => [e.system?.origin?.item, e.system?.origin?.activity, e.origin].some(s => !!rage.uuid && `${s ?? ""}.`.startsWith(`${rage.uuid}.`));
  return Array.from(actor.appliedEffects ?? actor.effects ?? []).some(e => !e.disabled && !e.isSuppressed && !e.duration?.expired
    && (RAGE_NAME.test(norm(e.name)) || from(e)));
}

/** Rows for the features a creature has (names), and its classes (names). */
export function featureAbilities(features = [], classes = []) {
  const names = new Set(features.map(base));
  const out = Object.entries(FEATURES).filter(([k]) => names.has(k)).flatMap(([, rows]) => rows);
  if (names.has("channel divinity") && classes.some(c => norm(c) === "cleric")) out.push(...CLERIC_CHANNEL);
  return out.map(r => ({ ...r, tags: [...r.tags], scopes: [...r.scopes] }));
}

/**
 * Rows for the masteries a creature can use: weapons are { name, mastery, baseItem }; known is the list of base weapons it
 * has mastered (dnd5e: system.traits.weaponProf.mastery.value). A weapon with no base item counts only if its name matches.
 */
export function masteryAbilities(weapons = [], known = []) {
  const seen = new Set();
  const out = [];
  for (const w of weapons) {
    const m = norm(w.mastery);
    if (!MASTERY[m] || !mastered(w, known)) continue;
    const name = `${w.name} (${cap(m)})`;
    if (seen.has(name)) continue;
    seen.add(name);
    out.push(row(name, MASTERY[m], "Action", `Weapon mastery. ${cap(MASTERY_WORDS[m])}`));
  }
  return out;
}

/** Attacks one Attack action gives, by feature name (2024 PHB). The highest wins; they do not add up. */
const EXTRA_ATTACK = { "extra attack": 2, "two extra attacks": 3, "three extra attacks": 4 };
/** Warlock invocations: the pact weapon only. */
const PACT_EXTRA_ATTACK = { "thirsting blade": 2, "devouring blade": 3 };

/** The weapon bonded by Pact of the Blade: its enchantment, or the name that enchantment gives. */
export function isPactWeapon(item) {
  return /\(pact weapon\)/i.test(item?.name ?? "")
    || Array.from(item?.effects ?? []).some(e => e.type === "enchantment" && !e.disabled && norm(e.name) === "pact weapon");
}

/** Attacks per Attack action for a summary with feature names, attacking with this weapon item (null: none picked). */
export function attacksPerAction(summary, weapon = null) {
  const names = (summary?.features ?? []).map(base);
  const table = isPactWeapon(weapon) ? { ...EXTRA_ATTACK, ...PACT_EXTRA_ATTACK } : EXTRA_ATTACK;
  // 0.77.0: a monster's Multiattack (MM 2024: the attacks of one Attack action), from the summary or the weapon's own actor.
  const multi = summary?.multiattack ?? (weapon?.actor ? multiattackOf(weapon.actor.items) : null);
  return Math.max(1, Number(multi?.n) || 0, ...names.map(n => table[n] ?? 1));
}
