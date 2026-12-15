/**
 * Roll options for check cards (2024 PHB and DMG), matched by name. Data only; roll-options.mjs reads it.
 *
 * kind     advantage | portent | noMode | preAdd | preSubtract (before the roll)
 *          reroll | add | subtract | set (after it); floor | penalty | autoAdvantage (applied automatically)
 * items    item names that grant it.  effects: effect names on the actor that grant it.
 * types    check types it works on: "ability", "skill", "save"
 * on       "fail" | "success" | "any"
 * other    true: offered to other creatures within `range` ft too (self: true also offers it to the roller)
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
  { id: "halfling-luck", label: "Halfling Luck: reroll the 1", kind: "reroll", items: ["Luck", "Halfling Lucky"], types: ALL, on: "any", d20: 1, flag: "halflingLucky" },
  { id: "indomitable", label: "Indomitable: reroll", kind: "reroll", items: ["Indomitable"], pool: ["Indomitable"], types: SAVES, on: "fail", bonus: "fighterLevel" },
  { id: "disciplined-survivor", label: "Disciplined Survivor: reroll (1 Focus Point)", kind: "reroll", items: ["Disciplined Survivor"], pool: ["Monk's Focus", "Focus Points"], types: SAVES, on: "fail" },
  { id: "fanatical-focus", label: "Fanatical Focus: reroll", kind: "reroll", items: ["Fanatical Focus"], types: SAVES, on: "fail", bonus: "rageDamage" },
  { id: "countercharm", label: "Countercharm: reroll with Advantage (Charmed or Frightened save)", kind: "reroll", items: ["Countercharm"], types: SAVES, on: "fail", other: true, self: true, range: 30, reaction: true, advantage: true },
  { id: "living-legend", label: "Living Legend: reroll", kind: "reroll", effects: ["Living Legend"], types: SAVES, on: "fail", reaction: true },
  { id: "luck-blade", label: "Luck Blade: reroll", kind: "reroll", items: ["Luck Blade"], types: ALL, on: "any" },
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
  { id: "scarab", label: "Scarab of Protection: succeed (Necromancy or Undead)", kind: "set", items: ["Scarab of Protection"], pool: ["Scarab of Protection"], types: SAVES, on: "fail", succeed: true, reaction: true }
];

export const traitById = id => ROLL_TRAITS.find(t => t.id === id) ?? null;
