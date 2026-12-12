/**
 * B68: class, species and weapon mastery abilities as goal rows (2024 PHB). Pure: names in, rows out.
 * A row has the shape goal-tree.mjs uses for gear: { name, kind: "gear", magic: false, tags, scopes, action, line2 }.
 * Abilities that only change an attack you already make (Vex, Graze, Cleave, Nick, Sneak Attack) are not goals and stay out.
 */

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

/** Weapon masteries that hinder the target (2024 PHB). Vex, Graze, Cleave and Nick only change your own attack. */
const MASTERY = {
  topple: ["control", "On a hit: Constitution save or Prone"],
  push: ["control", "On a hit: Large or smaller is pushed up to 10 ft away"],
  sap: ["debuff", "On a hit: Disadvantage on its next attack roll before your next turn"],
  slow: ["debuff", "On a hit that deals damage: Speed -10 ft until your next turn"]
};

/** The base name of a feature: "Maneuver: Trip Attack" and "Trip Attack (Battle Master)" are "trip attack". */
const base = name => norm(name).replace(/^maneuvers?:\s*/, "").replace(/\s*\(.*\)$/, "");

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
  const mastered = new Set([...known].map(norm));
  const seen = new Set();
  const out = [];
  for (const w of weapons) {
    const m = MASTERY[norm(w.mastery)];
    if (!m) continue;
    if (!mastered.has(norm(w.baseItem)) && !mastered.has(norm(w.name))) continue;
    const name = `${w.name} (${norm(w.mastery).replace(/^./, c => c.toUpperCase())})`;
    if (seen.has(name)) continue;
    seen.add(name);
    out.push(row(name, m[0], "Action", `Weapon mastery. ${m[1]}`));
  }
  return out;
}
