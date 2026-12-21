/**
 * Roll options for check cards (2024 PHB and DMG), matched by name. Data only; roll-options.mjs reads it.
 *
 * kind     advantage | portent | noMode | preAdd | preSubtract (before the roll)
 *          reroll | add | subtract | set (after it); floor | penalty | autoAdvantage (applied automatically)
 * items    item names that grant it.  effects: effect names on the actor that grant it.
 * types    check types it works on: "ability", "skill", "save"
 * on       "fail" | "success" | "any"
 * other    true: offered to other creatures within `range` ft too (self: true also offers it to the roller)
 * kind also: disadvantage (chosen, before the roll); autoBonus (flat bonus: bonus "prof" or a number); autoDisadvantage.
 * die      also "intMod" (the owner's Intelligence modifier, at least 1) or a flat number such as 2.
 * aura     {items | effects, range}: applies while a friendly creature with that item or effect is within range (or the roller has it).
 * casterItems, casterEffects, fromTypes: the card's source creature must have the item or effect, or be of the type.
 * worn     items count only equipped, and attuned when they need it (also on an aura). notPurposes: not on these cards.
 * notStatuses: not while the holder has one.  perDawn: once until the next dawn (a new day's rest clears it).
 * needsChange: an active effect on the holder changes this key.
 * needsEffects: the holder must also have one of these effects.  effectStarts: effects whose name starts with this.  oncePerRound: once a round.
 * pool     item names whose uses pay for it. No counter on the sheet: the owner confirms.
 * flag     dnd5e actor flag: when set, dnd5e already applies this, so Flight Plan does not.
 *
 * Not listed because dnd5e applies them itself: Exhaustion, Jack of All Trades, and effect bonuses
 * (Guidance, Bless, Bane, Aura of Protection, Stone of Good Luck, Robe of Stars, gloves).
 * Not listed because Flight Plan posts no attack cards: Seeking Spell.
 */
const ALL = ["ability", "skill", "save"];
const CHECKS = ["ability", "skill"];
const SAVES = ["save"];
/** Card purposes whose save is against Charmed or Frightened; later cards that end either add theirs here. */
const CHARM_FEAR_PURPOSES = ["fearSave"];
/** Card purposes whose save is against a spell (B43 28.0); the 28.3 entry save adds areaSave. */
const SPELL_SAVE_PURPOSES = ["fearSave", "areaSave"];
const SOURCE_TYPES = ["aberration", "celestial", "elemental", "fey", "fiend", "undead"];
/** 2024 PHB: these conditions include Incapacitated. */
const INCAPACITATED = ["incapacitated", "paralyzed", "petrified", "stunned", "unconscious"];

export const ROLL_TRAITS = [
  // Before the roll.
  { id: "lucky", label: "Lucky: Advantage", kind: "advantage", items: ["Lucky"], pool: ["Lucky"], needsUses: true, types: ALL },
  { id: "portent", label: "Portent", kind: "portent", items: ["Portent"], types: ALL, other: true, self: true },
  { id: "restore-balance", label: "Restore Balance", kind: "noMode", items: ["Restore Balance"], pool: ["Restore Balance"], types: ALL, other: true, self: true, range: 60, reaction: true },
  { id: "climbing-potion", kind: "autoAdvantage", effects: ["Climber"], purposes: ["climb"], types: ALL },

  { id: "peerless-athlete", kind: "autoAdvantage", effects: ["Peerless Athlete"], keys: ["ath", "acr"], types: ["skill"] },
  // A Pole used to vault (PHB, Pole): the jump's Athletics check has Advantage.
  { id: "pole-vault", kind: "autoAdvantage", items: ["Pole"], purposes: ["obstacle"], types: ["skill"] },

  // Floors apply by themselves.
  { id: "reliable-talent", label: "Reliable Talent", kind: "floor", items: ["Reliable Talent"], types: ["skill"], min: 10, proficient: true, flag: "reliableTalent" },
  { id: "trance-of-order", label: "Trance of Order", kind: "floor", effects: ["Trance of Order"], types: ALL, min: 10 },
  { id: "starry-dragon", label: "Starry Form: Dragon", kind: "floor", effects: ["Starry Form: Dragon", "Starry Form (Dragon)"], types: CHECKS, abilities: ["int", "wis"], min: 10 },
  { id: "starry-dragon-concentration", label: "Starry Form: Dragon", kind: "floor", effects: ["Starry Form: Dragon", "Starry Form (Dragon)"], types: SAVES, abilities: ["con"], purposes: ["concentration"], min: 10 },

  { id: "psychic-defenses", kind: "autoAdvantage", items: ["Psychic Defenses"], purposes: CHARM_FEAR_PURPOSES, types: SAVES },
  { id: "beguiling-twist", kind: "autoAdvantage", items: ["Beguiling Twist"], purposes: CHARM_FEAR_PURPOSES, types: SAVES },
  // Staggering Blow: Disadvantage on the next save. dnd5e's effect has no changes (brutal-strike.yml).
  { id: "staggered", kind: "autoDisadvantage", effects: ["Staggered"], types: SAVES, once: true },
  // Tides of Chaos: no counter on the sheet, so the owner confirms.
  { id: "tides-of-chaos", label: "Tides of Chaos: Advantage", kind: "advantage", items: ["Tides of Chaos"], pool: ["Tides of Chaos"], types: ALL },
  // Indomitable Might: a Strength total below the Strength score becomes the score (applied by itself).
  { id: "indomitable-might", label: "Indomitable Might", kind: "totalFloor", items: ["Indomitable Might"], types: ALL, abilities: ["str"] },

  // Rerolls: use the new roll.
  { id: "inspiration", label: "Use Heroic Inspiration: reroll", kind: "reroll", inspiration: true, types: ALL, on: "any" },
  { id: "halfling-luck", label: "Halfling Luck: reroll the 1", kind: "reroll", items: ["Luck", "Halfling Lucky", "Lucky Foot"], types: ALL, on: "any", d20: 1, flag: "halflingLucky" },
  { id: "indomitable", label: "Indomitable: reroll", kind: "reroll", items: ["Indomitable"], pool: ["Indomitable"], types: SAVES, on: "fail", bonus: "fighterLevel" },
  { id: "disciplined-survivor", label: "Disciplined Survivor: reroll (1 Focus Point)", kind: "reroll", items: ["Disciplined Survivor"], pool: ["Monk's Focus", "Focus Points"], types: SAVES, on: "fail" },
  { id: "fanatical-focus", label: "Fanatical Focus: reroll", kind: "reroll", items: ["Fanatical Focus"], types: SAVES, on: "fail", bonus: "rageDamage" },
  { id: "countercharm", label: "Countercharm: reroll with Advantage (Charmed or Frightened save)", kind: "reroll", items: ["Countercharm"], types: SAVES, on: "fail", other: true, self: true, range: 30, reaction: true, advantage: true },
  { id: "living-legend", label: "Living Legend: reroll", kind: "reroll", effects: ["Living Legend"], types: SAVES, on: "fail", reaction: true },
  // DMG Luck Blade: reroll one failed D20 Test, must use the second roll, once until the next dawn, not while Incapacitated.
  { id: "luck-blade", label: "Luck Blade: reroll", kind: "reroll", items: ["Luck Blade"], types: ALL, on: "fail", perDawn: true, notStatuses: INCAPACITATED },
  { id: "wish", label: "Wish: reroll", kind: "reroll", items: ["Wish"], types: ALL, on: "any" },

  // Add a die.
  { id: "bardic-inspiration", label: "Bardic Inspiration: add the die", kind: "add", effects: ["Inspired", "Bardic Inspiration"], die: "bardic", types: ALL, on: "fail", consumeEffect: true },
  { id: "tactical-mind", label: "Tactical Mind: add 1d10", kind: "add", items: ["Tactical Mind"], pool: ["Second Wind"], die: "1d10", types: CHECKS, on: "fail", refund: true },
  { id: "peerless-skill", label: "Peerless Skill: add Bardic die", kind: "add", items: ["Peerless Skill"], pool: ["Bardic Inspiration"], die: "bardicOwn", types: CHECKS, on: "fail", refund: true },
  { id: "dark-ones-luck", label: "Dark One's Own Luck: add 1d10", kind: "add", items: ["Dark One's Own Luck"], pool: ["Dark One's Own Luck"], die: "1d10", types: ALL, on: "any" },
  { id: "psi-knack", label: "Psi-Bolstered Knack: add a Psionic Energy die", kind: "add", items: ["Psi-Bolstered Knack"], die: "ask", types: ["skill"], proficient: true, on: "fail" },
  { id: "bend-luck-add", group: "bend-luck", label: "Bend Luck: add 1d4 (1 Sorcery Point)", kind: "add", items: ["Bend Luck"], pool: ["Font of Magic"], die: "1d4", types: ALL, on: "any", other: true, reaction: true },

  // Subtract a die.
  { id: "cutting-words", label: "Cutting Words: subtract", kind: "subtract", items: ["Cutting Words"], pool: ["Bardic Inspiration"], die: "bardicOwn", types: CHECKS, on: "success", other: true, range: 60, reaction: true },
  { id: "bend-luck-sub", group: "bend-luck", label: "Bend Luck: subtract 1d4 (1 Sorcery Point)", kind: "subtract", items: ["Bend Luck"], pool: ["Font of Magic"], die: "1d4", types: ALL, on: "any", other: true, reaction: true },

  // Cosmic Omen is declared before the roll.
  { id: "cosmic-omen-add", group: "cosmic-omen", label: "Cosmic Omen (Weal): add 1d6", kind: "preAdd", items: ["Cosmic Omen"], pool: ["Cosmic Omen"], die: "1d6", types: ALL, other: true, self: true, range: 30, reaction: true },
  { id: "cosmic-omen-sub", group: "cosmic-omen", label: "Cosmic Omen (Woe): subtract 1d6", kind: "preSubtract", items: ["Cosmic Omen"], pool: ["Cosmic Omen"], die: "1d6", types: ALL, other: true, self: true, range: 30, reaction: true },

  // Penalties on the roller apply by themselves.
  { id: "mind-sliver", label: "Mind Sliver", kind: "penalty", effects: ["Mind Sliver"], die: "1d4", types: SAVES, consumeEffect: true },
  { id: "synaptic-static", label: "Synaptic Static", kind: "penalty", effects: ["Synaptic Static"], die: "1d6", types: CHECKS },
  { id: "synaptic-static-concentration", label: "Synaptic Static", kind: "penalty", effects: ["Synaptic Static"], die: "1d6", types: SAVES, abilities: ["con"], purposes: ["concentration"] },

  // Set the result.
  { id: "stroke-of-luck", label: "Stroke of Luck: make it a 20", kind: "set", items: ["Stroke of Luck"], pool: ["Stroke of Luck"], types: ALL, on: "fail", d20Value: 20 },
  { id: "glibness", label: "Glibness: make it a 15", kind: "set", effects: ["Glib", "Glibness"], types: CHECKS, abilities: ["cha"], on: "any", d20Value: 15 },
  { id: "guarded-mind", label: "Mage Slayer (Guarded Mind): succeed", kind: "set", items: ["Mage Slayer"], pool: ["Mage Slayer"], types: SAVES, abilities: ["int", "wis", "cha"], on: "fail", succeed: true },
  { id: "scarab", label: "Scarab of Protection: succeed (Necromancy or Undead)", kind: "set", items: ["Scarab of Protection"], pool: ["Scarab of Protection"], types: SAVES, on: "fail", succeed: true, reaction: true },

  // B43 28.1b: Advantage on saves by itself.
  { id: "brave", kind: "autoAdvantage", items: ["Brave"], types: SAVES, purposes: CHARM_FEAR_PURPOSES },
  { id: "fortifying-soul", kind: "autoAdvantage", items: ["Fortifying Soul"], types: SAVES, purposes: CHARM_FEAR_PURPOSES },
  { id: "prot-evil-good", kind: "autoAdvantage", effects: ["Protection from Evil and Good"], types: SAVES, purposes: CHARM_FEAR_PURPOSES, fromTypes: SOURCE_TYPES },
  { id: "aura-of-purity", kind: "autoAdvantage", aura: { effects: ["Aura of Purity"], range: 30 }, types: SAVES, purposes: CHARM_FEAR_PURPOSES },
  { id: "magic-resistance", kind: "autoAdvantage", items: ["Magic Resistance", "Superior Magic Resistance", "Elminster's Elusion"], effects: ["Elminster's Elusion"], types: SAVES, purposes: SPELL_SAVE_PURPOSES },
  { id: "aura-of-authority", kind: "autoAdvantage", aura: { items: ["Aura of Authority"], range: 10 }, types: SAVES },
  { id: "words-of-reason", kind: "autoAdvantage", aura: { items: ["Words of Reason"], range: 30 }, types: SAVES, purposes: CHARM_FEAR_PURPOSES },
  { id: "familiar-friend", kind: "autoAdvantage", items: ["Familiar Friend"], types: CHECKS, proficient: true, familiarNear: 5 },
  { id: "wildhunt", kind: "autoAdvantage", items: ["Wildhunt"], types: CHECKS, abilities: ["wis"], needsEffects: ["Shifting"] },
  // Disadvantage by itself.
  { id: "heat-metal", kind: "autoDisadvantage", effects: ["Heated Metal", "Heat Metal"], types: CHECKS },
  { id: "symbol-discord", kind: "autoDisadvantage", effects: ["Arguing", "Discord"], types: CHECKS },
  { id: "contagion", kind: "autoDisadvantage", effectStarts: "Infected", types: SAVES },
  { id: "focused-strike", kind: "autoDisadvantage", types: SAVES, purposes: SPELL_SAVE_PURPOSES, casterEffects: ["Focused Strike"] },
  { id: "furious-storm", kind: "autoDisadvantage", types: SAVES, purposes: ["areaSave"], casterItems: ["Boon of Furious Storm"], damageTypes: ["lightning", "thunder"] },
  { id: "cloak-of-elvenkind", kind: "autoDisadvantage", types: ["skill"], keys: ["prc"], purposes: ["search"], casterItems: ["Cloak of Elvenkind"] },
  // Chosen Advantage.
  { id: "rope-of-climbing", label: "Rope of Climbing: Advantage", kind: "advantage", items: ["Rope of Climbing"], types: ALL, purposes: ["climb"] },
  { id: "winter-camouflage", label: "Winter Camouflage: Advantage", kind: "advantage", items: ["Winter Camouflage"], types: ["skill"], keys: ["ste"] },
  // Penalty dice on the roller.
  { id: "tenacious-spell", label: "Tenacious Spell", kind: "penalty", effects: ["Tenacious Spell"], die: "1d6", types: SAVES, consumeEffect: true },
  { id: "cold-caster", label: "Cold Caster", kind: "penalty", effects: ["Cold Caster"], die: "1d4", types: SAVES, consumeEffect: true },
  // Flat bonus by itself.
  { id: "steel-bond", kind: "autoBonus", items: ["Steel Bond"], types: ALL, bonus: "prof" },
  // Other creatures' options.
  { id: "improve-fate-add", group: "improve-fate", label: "Improve Fate: add 2d4", kind: "add", items: ["Boon of Fate", "Improve Fate"], pool: ["Improve Fate"], die: "2d4", types: ALL, on: "any", other: true, self: true, range: 60 },
  { id: "improve-fate-subtract", group: "improve-fate", label: "Improve Fate: subtract 2d4", kind: "subtract", items: ["Boon of Fate", "Improve Fate"], pool: ["Improve Fate"], die: "2d4", types: ALL, on: "any", other: true, self: true, range: 60 },
  { id: "moment-of-prescience", label: "Moment of Prescience: make it a 20", kind: "set", effects: ["Moment of Prescience"], types: ALL, on: "fail", d20Value: 20, consumeEffect: true },
  { id: "reweave-fate", label: "Reweave Fate: reroll with Advantage", kind: "reroll", items: ["Reweave Fate"], types: ALL, on: "fail", other: true, self: true, range: 60, reaction: true, advantage: true },
  { id: "dream-weaver", label: "Dream Weaver", kind: "portent", items: ["Dream Weaver"], types: ALL, other: true, self: true },
  { id: "arcane-omens", label: "Arcane Omens: add 1d4", kind: "add", items: ["Arcane Omens"], die: "1d4", types: SAVES, on: "fail", other: true, self: true, range: 30, reaction: true },
  { id: "spell-resistant", label: "Spell Resistant: add 1d6", kind: "add", items: ["Spell Resistant"], die: "1d6", types: SAVES, purposes: SPELL_SAVE_PURPOSES, on: "fail" },
  { id: "divination-adept-advantage", group: "divination-adept", label: "Divination Adept: Advantage", kind: "advantage", items: ["Divination Adept"], types: ALL, other: true, self: true, range: 60, reaction: true },
  { id: "divination-adept-disadvantage", group: "divination-adept", label: "Divination Adept: Disadvantage", kind: "disadvantage", items: ["Divination Adept"], types: ALL, other: true, self: true, range: 60, reaction: true },
  { id: "flash-of-genius", label: "Flash of Genius: add the Intelligence modifier", kind: "add", items: ["Flash of Genius"], pool: ["Flash of Genius"], die: "intMod", types: ALL, on: "fail", other: true, self: true, range: 30, reaction: true },
  { id: "burst-of-ingenuity", label: "Burst of Ingenuity: add 2", kind: "add", items: ["Burst of Ingenuity"], die: 2, types: ALL, on: "any", other: true, self: true, range: 30, reaction: true },
  { id: "magic-bond", label: "Magic Bond: add the spell's level", kind: "add", items: ["Magic Bond"], die: "ask", types: ALL, on: "any" },
  { id: "shared-resilience", label: "Shared Resilience: reroll", kind: "reroll", items: ["Shared Resilience"], pool: ["Indomitable"], types: SAVES, on: "fail", other: true, range: 60, reaction: true, bonus: "fighterLevel" },
  { id: "minor-wish", label: "Minor Wish: succeed", kind: "set", items: ["Minor Wish"], types: ALL, on: "fail", succeed: true, other: true, self: true, range: 10, reaction: true },
  { id: "mooncloak", label: "Alustriel's Mooncloak: succeed", kind: "set", effects: ["Alustriel's Mooncloak"], types: SAVES, purposes: CHARM_FEAR_PURPOSES, on: "fail", succeed: true, reaction: true },
  { id: "fortunes-favor", label: "Boon of Fortune's Favor: reroll", kind: "reroll", items: ["Boon of Fortune's Favor"], types: SAVES, on: "fail", oncePerRound: true },

  // DMG magic items dnd5e does not apply (its effect is empty or missing).
  // Candle of Invocation: while lit, Advantage on D20 Tests in its light (the holder lights and carries it).
  { id: "candle-of-invocation", kind: "autoAdvantage", effects: ["Lit Candle of Invocation"], types: ALL },
  // Advantage on saves against spells (and other magical effects): worn or held.
  { id: "spell-resistance-items", kind: "autoAdvantage", worn: true,
    items: ["Mantle of Spell Resistance", "Ring of Spell Turning", "Staff of the Magi", "Scarab of Protection", "Robe of the Archmagi", "Spellguard Shield", "Blessing of Magic Resistance"],
    types: SAVES, purposes: SPELL_SAVE_PURPOSES },
  // Holy Avenger, drawn: you and friendly creatures in a 10-foot Emanation (30 ft for a level 17 Paladin).
  { id: "holy-avenger", kind: "autoAdvantage", aura: { items: ["Holy Avenger"], worn: true, range: 10, longer: { cls: "paladin", level: 17, range: 30 } }, types: SAVES, purposes: SPELL_SAVE_PURPOSES },
  // Advantage on Perception that relies on sight (Ioun Stone of Awareness: Perception; dnd5e sets only its Initiative part).
  { id: "keen-sight-items", kind: "autoAdvantage", worn: true, items: ["Eyes of the Eagle", "Robe of Eyes", "Ioun Stone of Awareness"], types: ["skill"], keys: ["prc"] },
  { id: "acrobat-staff", kind: "autoAdvantage", worn: true, items: ["Quarterstaff of the Acrobat"], types: ["skill"], keys: ["acr"] },
  // Staff of Withering: Disadvantage on Strength and Constitution checks and saves for 1 hour (dnd5e's Withered only tracks it).
  { id: "withered", kind: "autoDisadvantage", effects: ["Withered"], types: ALL, abilities: ["str", "con"] },
  // Deck of Many Things (GM presets under Effects): Jester, Fool, Euryale.
  { id: "deck-jester", kind: "autoAdvantage", effects: ["Jester"], types: ALL },
  { id: "deck-fool", kind: "autoDisadvantage", effects: ["Fool"], types: ALL },
  { id: "deck-euryale", label: "Euryale's curse", kind: "autoBonus", effects: ["Euryale's Curse"], types: SAVES, bonus: -2 },
  // Bastion Theater: add the Theater die to one D20 Test right after the roll; d6, d8 from level 13, d10 from level 17.
  { id: "theater-die", label: "Theater die: add it", kind: "add", effects: ["Theater Die"], die: "theater", types: ALL, on: "any", consumeEffect: true },
  // Gloves of Swimming and Climbing: dnd5e's Gloves On adds +5 to every Athletics check; the item gives it only to climb or swim.
  { id: "gloves-swim-climb", label: "Gloves of Swimming and Climbing: their +5 is only to climb or swim", kind: "autoBonus", bonus: -5,
    items: ["Gloves of Swimming and Climbing"], effects: ["Gloves On"], needsChange: "system.skills.ath.bonuses.check",
    types: ["skill"], keys: ["ath"], notPurposes: ["climb", "water"] }
];

export const traitById = id => ROLL_TRAITS.find(t => t.id === id) ?? null;
