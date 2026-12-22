// B67 30F: NPC style and suggestion for the GM (05f 30.15, 30.16). Run: node --test --test-reporter=spec tests/npc.test.mjs
// Shapes the build fills from the game, all plain data:
//   npc = { kind, name, type, int, wis, items: [names], helpsAllies: bool (an activity targets allies), sameName: allies of the same name in the combat }
//   enemy = { tokenId, name, distance (ft), reach: bool (reachable this turn), bloodied, alone, concentrating: spell or null, ac,
//             npcAlliesNear: [{ name, incapacitated }] (the NPC's own side within 5 ft of it) }
// Scores from the MM 2024 stat blocks (rulebooks/mm-2024.txt): Wolf 3719, Zombie 24973, Bandit Captain 6351, Ogre 18174, Goblin Warrior 12998.
import assert from "node:assert/strict";
import { test } from "node:test";

const N = await import("../scripts/npc-core.mjs");

const wolf = { kind: "Compendium.dnd5e.monsters24.Actor.wolf", name: "Wolf", type: "beast", int: 3, wis: 12, items: ["Bite", "Pack Tactics"], helpsAllies: false, sameName: 1 };
const zombie = { kind: "zombie", name: "Zombie", type: "undead", int: 3, wis: 6, items: ["Slam", "Undead Fortitude"], helpsAllies: false, sameName: 0 };
const captain = { kind: "captain", name: "Bandit Captain", type: "humanoid", int: 14, wis: 11, items: ["Multiattack", "Scimitar", "Parry"], helpsAllies: false, sameName: 0 };
const ogre = { kind: "ogre", name: "Ogre", type: "giant", int: 5, wis: 7, items: ["Greatclub"], helpsAllies: false, sameName: 0 };
const goblin = { kind: "goblin", name: "Goblin Warrior", type: "fey", int: 10, wis: 8, items: ["Scimitar", "Shortbow", "Nimble Escape"], helpsAllies: false, sameName: 0 };
const enemy = (name, extra = {}) => ({ tokenId: name.toLowerCase(), name, distance: 5, reach: true, bloodied: false, alone: false, concentrating: null, ac: 15, npcAlliesNear: [], ...extra });

test("30.15 style from the stat block: Mindless, Pack, Cunning, Instinct, Leader", () => {
  assert.equal(N.styleOf(zombie), "mindless", "Undead, Int 3");
  assert.equal(N.styleOf(wolf), "pack", "Pack Tactics");
  assert.equal(N.styleOf(captain), "cunning", "Int 14");
  assert.equal(N.styleOf(ogre), "instinct", "Int 5");
  assert.equal(N.styleOf(goblin), "instinct", "Int 10, no pack");
  assert.equal(N.styleOf({ ...goblin, sameName: 3 }), "pack", "three or more of the same name in the fight");
  assert.equal(N.styleOf({ ...captain, helpsAllies: true }), "leader", "an activity that targets allies");
  assert.equal(N.styleOf({ ...zombie, type: "beast" }), "instinct", "Int 3 beast is not mindless");
  assert.equal(N.styleOf({ ...zombie, helpsAllies: true }), "mindless", "Mindless comes before Leader");
  assert.equal(N.styleOf({ ...wolf, helpsAllies: true }), "leader", "Leader comes before Pack");
});

test("30.15 the GM's style for a kind wins over the guess, and only for that kind", () => {
  const over = { [wolf.kind]: "cunning" };
  assert.equal(N.styleOf(wolf, over), "cunning");
  assert.equal(N.styleOf(ogre, over), "instinct");
  assert.equal(N.styleOf(wolf, { [wolf.kind]: "auto" }), "pack", "Auto goes back to the guess");
});

test("30.16 flee by the DMG 2024 Fight or Flight rule, Wisdom 7 or less waits for Near death, Mindless never", () => {
  const base = { style: "instinct", wis: 10, hurt: "Bloodied", frightened: false, alliesDown: 3, alliesTotal: 4, enemiesDown: 0 };
  assert.equal(N.fleeCheck(base), true, "Bloodied, 3 of 4 allies down, no enemy down");
  assert.equal(N.fleeCheck({ ...base, enemiesDown: 1 }), false, "an enemy is down too");
  assert.equal(N.fleeCheck({ ...base, alliesDown: 2 }), false, "half is not more than half");
  assert.equal(N.fleeCheck({ ...base, alliesDown: 0, frightened: true }), true, "Bloodied and Frightened");
  assert.equal(N.fleeCheck({ ...base, hurt: "Hurt", frightened: true }), false, "not Bloodied");
  assert.equal(N.fleeCheck({ ...base, hurt: "Near death" }), true, "Near death counts as Bloodied");
  assert.equal(N.fleeCheck({ ...base, wis: 6 }), false, "Wis 6: not yet");
  assert.equal(N.fleeCheck({ ...base, wis: 7 }), false, "Wis 7 is still 7 or less");
  assert.equal(N.fleeCheck({ ...base, wis: 8 }), true, "Wis 8 knows when to flee");
  assert.equal(N.fleeCheck({ ...base, wis: 6, hurt: "Near death" }), true, "Wis 6: at Near death");
  assert.equal(N.fleeCheck({ ...base, style: "mindless", hurt: "Near death", frightened: true }), false, "Mindless never");
});

test("30.16 goal: Retreat when fleeing, a ready save feature on 2 or more, a Leader's ally feature, else Attack", () => {
  const breath = { name: "Fire Breath", goal: "spellDamage" };
  assert.equal(N.suggestGoal({ style: "instinct", flee: true, ability: breath }), "retreat");
  assert.equal(N.suggestGoal({ style: "instinct", flee: false, ability: breath }), "ability");
  assert.equal(N.suggestGoal({ style: "instinct", flee: false, ability: null }), "attack", "no ability worth using");
  assert.equal(N.suggestGoal({ style: "leader", flee: false, allyRow: "row:Leadership" }), "row:Leadership");
  assert.equal(N.suggestGoal({ style: "leader", flee: true, allyRow: "row:Leadership" }), "retreat", "fleeing comes first, also for a Leader");
  assert.equal(N.suggestGoal({ style: "cunning", flee: false, allyRow: "row:Leadership" }), "attack", "only a Leader puts allies first");
});

test("30.16 target: Pack goes for the enemy with a packmate next to it, with the Pack Tactics reason", () => {
  const rogue = enemy("Rogue", { distance: 10, npcAlliesNear: [{ name: "Wolf 2", incapacitated: false }] });
  const fighter = enemy("Fighter", { distance: 5 });
  assert.deepEqual(N.suggestTarget({ style: "pack", wis: 12, items: wolf.items }, [fighter, rogue]),
    { tokenId: "rogue", reason: "Pack Tactics: Wolf 2 is next to it (Advantage)" });
  assert.deepEqual(N.suggestTarget({ style: "pack", wis: 12, items: ["Bite"] }, [fighter, rogue]),
    { tokenId: "rogue", reason: "Wolf 2 is next to it" }, "pack by numbers, no Pack Tactics");
  const downMate = enemy("Rogue", { distance: 10, npcAlliesNear: [{ name: "Wolf 2", incapacitated: true }] });
  assert.deepEqual(N.suggestTarget({ style: "pack", wis: 12, items: wolf.items }, [fighter, downMate]),
    { tokenId: "fighter", reason: "nearest" }, "an Incapacitated packmate gives no Advantage");
});

test("30.16 target: Cunning scores concentrating 3, Bloodied 2, alone 1, lowest AC 1", () => {
  const wizard = enemy("Wizard", { distance: 20, concentrating: "Web", ac: 12 });
  const fighter = enemy("Fighter", { distance: 5, bloodied: true, ac: 18 });
  assert.deepEqual(N.suggestTarget({ style: "cunning", wis: 11 }, [fighter, wizard]), { tokenId: "wizard", reason: "Concentrating on Web" });
  const cleric = enemy("Cleric", { distance: 15, alone: true, ac: 19 }); // fighter 2 + lowest AC 1 = 3 against cleric alone 1
  assert.deepEqual(N.suggestTarget({ style: "cunning", wis: 11 }, [fighter, cleric]), { tokenId: "fighter", reason: "Bloodied" });
});

test("30.16 target: Mindless and low-Wisdom Instinct take the nearest; Wisdom 12 or more picks Bloodied, then alone", () => {
  const near = enemy("Fighter", { distance: 5 });
  const hurt = enemy("Rogue", { distance: 15, bloodied: true });
  const lone = enemy("Cleric", { distance: 10, alone: true });
  assert.deepEqual(N.suggestTarget({ style: "mindless", wis: 6 }, [hurt, near]), { tokenId: "fighter", reason: "nearest" });
  assert.deepEqual(N.suggestTarget({ style: "instinct", wis: 7 }, [hurt, near]), { tokenId: "fighter", reason: "nearest" });
  assert.deepEqual(N.suggestTarget({ style: "instinct", wis: 11 }, [hurt, near]), { tokenId: "fighter", reason: "nearest" }, "Wis 11 is still 11 or less");
  assert.deepEqual(N.suggestTarget({ style: "instinct", wis: 12 }, [near, lone, hurt]), { tokenId: "rogue", reason: "Bloodied" });
  assert.deepEqual(N.suggestTarget({ style: "instinct", wis: 12 }, [near, lone]), { tokenId: "cleric", reason: "alone" });
});

test("30.16 target: only enemies it can reach this turn; none: no mark", () => {
  const far = enemy("Wizard", { distance: 90, reach: false, concentrating: "Web" });
  assert.equal(N.suggestTarget({ style: "cunning", wis: 11 }, [far]), null);
  assert.equal(N.suggestTarget({ style: "cunning", wis: 11 }, []), null);
});

test("30.16 style line on the suggested goal row", () => {
  assert.equal(N.styleLine("pack", { int: 3, wis: 12 }), "Pack style: Int 3, Wis 12");
  assert.equal(N.styleLine("mindless", { int: 3, wis: 6 }), "Mindless style: Int 3, Wis 6");
});

// 30.15 settings (npcStyles, npcSuggest) are checked by running their registration: tests/npc-bar.test.mjs.

// 0.78.0: the owner's tactics notes, from real 2024 stat blocks (the test kit's dnd5e 2024 monsters).
const { dnd5e2024 } = await import("usedtp-logger/test-kit");
const statOf = name => { const m = dnd5e2024("monsters", name); return { type: m.system.details.type.value, wis: m.system.abilities.wis.value }; };

test("0.78.0 motive by creature type, read from the 2024 stat block: a custom or missing type has none", () => {
  const motive = name => N.motiveOf(statOf(name).type);
  assert.equal(motive("Wolf"), "wants food and its territory");
  assert.equal(motive("Adult Red Dragon"), "wants food, territory, treasure and to rule");
  assert.equal(motive("Mage"), "wants what its people want");
  assert.equal(motive("Hill Giant"), "wants standing among giants");
  assert.equal(motive("Zombie"), "driven by what raised it, or its master's orders");
  assert.equal(motive("Hell Hound"), "wants to spread corruption");
  assert.equal(motive("Animated Armor"), "follows its last orders");
  assert.equal(motive("Gelatinous Cube"), "wants only food");
  for (const type of ["aberration", "celestial", "elemental", "fey", "monstrosity", "plant"]) assert.ok(N.motiveOf(type), type);
  assert.equal(N.motiveOf("custom"), null);
  assert.equal(N.motiveOf(undefined), null);
  assert.equal(N.motiveOf(" Beast "), "wants food and its territory", "dnd5e's type read as written");
});

test("0.78.0 talking by Wisdom: 12 or more may talk if outmatched, 14 or more fights only when sure to win", () => {
  const talk = name => N.talkLine(statOf(name).wis);
  assert.equal(talk("Ogre"), null, "Wis 7");
  assert.equal(talk("Hill Giant"), null, "Wis 9");
  assert.equal(N.talkLine(11), null);
  assert.equal(talk("Wolf"), "may talk if outmatched", "Wis 12");
  assert.equal(talk("Adult Red Dragon"), "may talk if outmatched", "Wis 13");
  assert.equal(talk("Lich"), "fights only when sure to win, or forced; may bargain, bully or bluff", "Wis 14");
});

test("0.78.0 fighting style from Strength, Dexterity and Constitution on real 2024 stat blocks (high is 14 or more)", () => {
  const scores = name => { const a = dnd5e2024("monsters", name).system.abilities; return { str: a.str.value, dex: a.dex.value, con: a.con.value }; };
  const style = name => N.fightingStyle(scores(name));
  assert.equal(style("Ogre"), "brute", "Str 19, Con 16");
  assert.equal(style("Zombie"), "brute", "Con 16 alone");
  assert.equal(style("Hell Hound"), "brute", "Str 17, Con 14");
  assert.equal(style("Wolf"), "shock", "Str 14, Dex 15");
  assert.equal(style("Goblin Warrior"), "sniper", "Dex 15 alone");
  assert.equal(style("Mage"), "sniper", "Dex 14 alone");
  assert.equal(style("Bandit Captain"), "shock", "all three high (15, 16, 14): the two highest, Str and Dex");
  assert.equal(N.fightingStyle({ str: 10, dex: 14, con: 14 }), "skirmisher");
  assert.equal(N.fightingStyle({ str: 13, dex: 13, con: 13 }), "cautious", "13 is not high");
  assert.equal(N.fightingStyle({ str: 16, dex: 16, con: 16 }), "shock", "a three-way tie keeps Strength, then Dexterity");
  assert.equal(N.fightingStyle({ str: 16, dex: 14, con: 15 }), "brute", "all three high: Dexterity is lowest and does not count");
  assert.equal(N.fightingStyle({ str: 14, dex: 10, con: 10 }), "brute", "Strength alone");
  assert.equal(N.fightingStyle(), "cautious", "no scores");
  for (const id of ["shock", "skirmisher", "sniper", "brute", "cautious"]) assert.match(N.FIGHTING[id], /^[A-Z][a-z ]+: /, id);
});

// Mick's review of 0.78.0 before release: a Wolf's line left out Pack Tactics, and a Wolf and a Hell Hound (which cannot speak)
// were said to "may talk". Read from the real 2024 stat blocks.
const factsOf = name => { const m = dnd5e2024("monsters", name); return { items: m.items.map(i => i.name), wis: m.system.abilities.wis.value, languages: m.system.traits.languages }; };

test("0.78.0 talking needs a voice: a Wolf (no languages) and a Hell Hound (understands Infernal but can't speak) back off instead; a Mage or Lich may talk", () => {
  const talk = name => { const f = factsOf(name); return N.talkLine(f.wis, N.speaks(f.languages)); };
  assert.equal(N.speaks(factsOf("Wolf").languages), false);
  assert.equal(N.speaks(factsOf("Hell Hound").languages), false, "Understands Infernal but can't speak");
  assert.equal(N.speaks(factsOf("Mage").languages), true);
  assert.equal(N.speaks({ value: [], custom: "", communication: { telepathy: { value: 60, units: "ft" } } }), true, "telepathy counts");
  assert.equal(talk("Wolf"), "backs off if outmatched", "Wis 12, no voice");
  assert.equal(talk("Hell Hound"), "backs off if outmatched", "Wis 13, no voice");
  assert.equal(talk("Mage"), "may talk if outmatched", "Wis 12, Common");
  assert.equal(talk("Lich"), "fights only when sure to win, or forced; may bargain, bully or bluff", "Wis 14, all languages");
  assert.equal(N.talkLine(14, false), "fights only when sure to win, or forced", "Wis 14 with no voice cannot bargain");
});

test("0.78.0 a trait that gives Advantage is named on the line: Pack Tactics on a Wolf, Bloodied Fury on a Boar", () => {
  assert.deepEqual(N.edgeLines(factsOf("Wolf").items), ["Pack Tactics: goes for an enemy an ally is next to (Advantage)"]);
  assert.deepEqual(N.edgeLines(factsOf("Boar").items), ["Bloodied Fury: fights harder once Bloodied (Advantage)"]);
  assert.deepEqual(N.edgeLines(factsOf("Ogre").items), []);
});

test("0.78.0 Pack Tactics picks the target an ally is next to whatever style the GM set", () => {
  const items = factsOf("Wolf").items;
  const far = enemy("Far", { distance: 5 });
  const mobbed = enemy("Mobbed", { distance: 10, npcAlliesNear: [{ name: "Wolf 2", incapacitated: false }] });
  const aim = N.suggestTarget({ style: "cunning", wis: 12, items }, [far, mobbed]);
  assert.deepEqual(aim, { tokenId: "mobbed", reason: "Pack Tactics: Wolf 2 is next to it (Advantage)" });
});

// Mick chose (Dec 22): name every trait that changes how a monster fights, and act on it in the pick. Real 2024 stat blocks.
const monsterItems = name => dnd5e2024("monsters", name).items.map(i => i.name);
const npcOf = (name, extra = {}) => ({ style: "instinct", wis: 10, items: monsterItems(name), ...extra });

test("0.78.0 traits on the line: each trait that changes how it fights is named with what it does", () => {
  const lines = name => N.edgeLines(monsterItems(name));
  assert.ok(lines("Troll").some(l => l.startsWith("Regeneration: fights on when hurt")), lines("Troll").join(" | "));
  assert.ok(lines("Zombie").some(l => l.startsWith("Undead Fortitude: fights on when hurt")), lines("Zombie").join(" | "));
  assert.ok(lines("Fire Elemental").some(l => l.startsWith("Fire Aura: stays close")), lines("Fire Elemental").join(" | "));
  assert.ok(lines("Deva").some(l => l.startsWith("Magic Resistance: goes for a spellcaster")), lines("Deva").join(" | "));
  assert.ok(lines("Aboleth").some(l => l.startsWith("Legendary Resistance: goes for a spellcaster")), lines("Aboleth").join(" | "));
  assert.ok(lines("Kobold Warrior").some(l => l.startsWith("Sunlight Sensitivity: keeps out of bright light")), lines("Kobold Warrior").join(" | "));
  assert.ok(lines("Magma Mephit").some(l => l.startsWith("Death Burst: stays close")), lines("Magma Mephit").join(" | "));
  assert.ok(lines("Gelatinous Cube").some(l => l.startsWith("Transparent")), lines("Gelatinous Cube").join(" | "));
});

test("0.78.0 a trait that fights on (Regeneration, Undead Fortitude, the Restorations, Bloodied Fury) does not flee while only Bloodied", () => {
  const base = { style: "instinct", wis: 10, hurt: "Bloodied", frightened: true, alliesDown: 0, alliesTotal: 0, enemiesDown: 0 };
  assert.equal(N.fleeCheck(base), true, "a plain creature does");
  assert.equal(N.fleeCheck({ ...base, items: monsterItems("Troll") }), false, "Regeneration");
  assert.equal(N.fleeCheck({ ...base, items: monsterItems("Boar") }), false, "Bloodied Fury");
  assert.equal(N.fleeCheck({ ...base, items: monsterItems("Troll"), hurt: "Near death" }), true, "Near death still may");
  assert.equal(N.fleeCheck({ ...base, items: monsterItems("Deva") }), false, "Exalted Restoration");
  assert.ok(N.edgeLines(monsterItems("Deva")).includes("Exalted Restoration: fights on, it comes back after death"));
  assert.ok(!N.edgeLines(monsterItems("Couatl")).some(l => /Restoration/.test(l)), "the Couatl casts the spell Greater Restoration: not a trait");
  assert.equal(N.fleeCheck({ ...base, items: ["Restoration"] }), true, "a bare Restoration is no trait");
});

test("0.78.0 the pick acts on traits: Magic Resistance goes for a spellcaster, Blood Frenzy for the hurt, an aura stays close", () => {
  const near = enemy("Near", { distance: 5 });
  const mage = enemy("Mage", { distance: 20, caster: true });
  const cut = enemy("Cut", { distance: 15, hurt: true });
  assert.deepEqual(N.suggestTarget(npcOf("Deva"), [near, mage]), { tokenId: "mage", reason: "Magic Resistance: a spellcaster" });
  assert.deepEqual(N.suggestTarget(npcOf("Aboleth"), [near, mage]), { tokenId: "mage", reason: "Legendary Resistance: a spellcaster" });
  assert.deepEqual(N.suggestTarget(npcOf("Deva"), [near]), { tokenId: "near", reason: "nearest" }, "no caster: as before");
  assert.deepEqual(N.suggestTarget(npcOf("Sahuagin Warrior"), [near, cut]), { tokenId: "cut", reason: "Blood Frenzy: already hurt (Advantage)" });
  const far = enemy("Far", { distance: 25, bloodied: true, alone: true, ac: 10 });
  assert.deepEqual(N.suggestTarget(npcOf("Fire Elemental", { style: "cunning" }), [far, near]), { tokenId: "near", reason: "Fire Aura: stays close" });
});

test("0.80.0 Sunlight Sensitivity: the 2024 Kobold Warrior goes for an enemy out of the sunlight; all in it, the nearest", () => {
  const near = enemy("Near", { distance: 5, sun: true, lit: true });
  const shade = enemy("Shade", { distance: 15 });
  assert.deepEqual(N.suggestTarget(npcOf("Kobold Warrior"), [near, shade]), { tokenId: "shade", reason: "Sunlight Sensitivity: out of the sunlight" });
  assert.deepEqual(N.suggestTarget(npcOf("Kobold Warrior"), [near, { ...shade, sun: true }]), { tokenId: "near", reason: "nearest" }, "all in sunlight");
  assert.deepEqual(N.suggestTarget(npcOf("Kobold Warrior"), [{ ...near, sun: false }, shade]), { tokenId: "near", reason: "nearest" }, "Bright Light that is not sunlight");
  assert.deepEqual(N.suggestTarget(npcOf("Shadow"), [near, shade]), { tokenId: "shade", reason: "Sunlight Weakness: out of the sunlight" });
});

test("0.80.0 Light Sensitivity: the 2024 Cloaker goes for an enemy out of Bright Light, sunlight or not", () => {
  const near = enemy("Near", { distance: 5, lit: true });
  const dark = enemy("Dark", { distance: 15 });
  assert.deepEqual(N.suggestTarget(npcOf("Cloaker"), [near, dark]), { tokenId: "dark", reason: "Light Sensitivity: out of the Bright Light" });
  assert.deepEqual(N.suggestTarget(npcOf("Cloaker"), [{ ...near, lit: false, sun: true }, dark]), { tokenId: "near", reason: "nearest" });
  assert.deepEqual(N.suggestTarget(npcOf("Cloaker"), [{ ...near, sun: true }, dark]), { tokenId: "dark", reason: "Light Sensitivity: out of the Bright Light" }, "daylight too: still its Bright Light");
});

test("0.80.0 out of the light, its other traits still choose: Pack Tactics among the enemies in the dark", () => {
  const lit = enemy("Lit", { distance: 5, sun: true, npcAlliesNear: [{ name: "Kobold 2" }] });
  const far = enemy("Far", { distance: 25 });
  const mate = enemy("Mate", { distance: 20, npcAlliesNear: [{ name: "Kobold 2" }] });
  assert.deepEqual(N.suggestTarget(npcOf("Kobold Warrior"), [lit, far, mate]), { tokenId: "mate", reason: "Sunlight Sensitivity: out of the sunlight, Pack Tactics: Kobold 2 is next to it (Advantage)" });
});

test("0.80.0 a swimmer that breathes water: the 2024 Sahuagin Warrior goes for an enemy in water with no Swim Speed", () => {
  const dry = enemy("Dry", { distance: 5 });
  const wet = enemy("Wet", { distance: 20, wet: true });
  assert.deepEqual(N.suggestTarget(npcOf("Sahuagin Warrior", { swims: true }), [dry, wet]), { tokenId: "wet", reason: "Limited Amphibiousness: Wet is in the water" });
  assert.deepEqual(N.suggestTarget(npcOf("Sahuagin Warrior", { swims: true }), [dry, { ...wet, swims: true }]), { tokenId: "dry", reason: "nearest" }, "it swims too");
  assert.deepEqual(N.suggestTarget(npcOf("Sahuagin Warrior"), [dry, wet]), { tokenId: "dry", reason: "nearest" }, "no Swim Speed of its own");
  assert.deepEqual(N.suggestTarget(npcOf("Crocodile", { swims: true }), [dry, wet]), { tokenId: "wet", reason: "Hold Breath: Wet is in the water" });
});

test("0.80.0 the line says when it stands in the light it hates", () => {
  const line = (name, here) => N.edgeLines(monsterItems(name), here).find(l => /Sensitivity/.test(l));
  assert.equal(line("Kobold Warrior", {}), "Sunlight Sensitivity: keeps out of bright light");
  assert.equal(line("Kobold Warrior", { sun: true, lit: true }), "Sunlight Sensitivity: in sunlight now (Disadvantage), keeps out of it");
  assert.equal(line("Kobold Warrior", { lit: true }), "Sunlight Sensitivity: keeps out of bright light", "Bright Light that is not sunlight");
  assert.equal(line("Cloaker", { lit: true }), "Light Sensitivity: in Bright Light now (Disadvantage), keeps out of it");
  assert.equal(line("Cloaker", { sun: true }), "Light Sensitivity: keeps out of bright light");
});

