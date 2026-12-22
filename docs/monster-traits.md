# Monster traits and the GM's suggestion (2024 stat blocks)

Every trait with no Action, Bonus Action, Reaction or Legendary cost on the 380 monsters in the test kit's dnd5e 2024 data: 110 distinct names, counted 2026-12-22. Flight Plan 0.78.0 names each trait that changes how a monster fights on the GM's suggestion line (scripts/npc-core.mjs TRAITS) and acts on it where the bar can read what it needs. 0.80.0 acts on light and water: Bright Light is read from the map's lights, sunlight is the scene's global light (daylight), and water is where the GM answered a wall as "Water: swim". The special movement is named on the line and handled by the move pricing where the GM has answered a wall: Earth Glide and Tunneler through earth or stone (0.68.0), Ice Walk on ice or snow and Amorphous through a narrow gap (0.81.0). In our own words.

| Trait | Monsters | Suggestion line | What the suggestion does |
|---|---|---|---|
| Magic Resistance | 34 | goes for a spellcaster, unafraid of magic | picks a spellcaster |
| Legendary Resistance | 32 | goes for a spellcaster, shrugs off a failed save | picks a spellcaster |
| Amphibious | 31 | may fight from water | picks an enemy in water with no Swim Speed, when it can swim |
| Pack Tactics | 18 | goes for an enemy an ally is next to (Advantage) | picks the enemy an ally is next to |
| Spider Climb | 14 | fights from walls and ceilings | named on the line only; the move pricing already acts on it |
| Water Breathing | 9 | may fight from water | picks an enemy in water with no Swim Speed, when it can swim |
| Diabolical Restoration | 7 | fights on, it comes back after death | flees only at Near death |
| Swarm | 7 | shares spaces with its foes | named on the line only; the move pricing already acts on it |
| Flyby | 6 | hits and flies off with no Opportunity Attack | named on the line only; the move pricing already acts on it |
| Hold Breath | 6 | may fight from water | picks an enemy in water with no Swim Speed, when it can swim |
| Death Burst | 5 | stays close, it hurts those near it when it dies | picks the nearest enemy |
| Demonic Restoration | 5 | fights on, it comes back after death | flees only at Near death |
| Illumination | 5 | - | nothing: no tactic change |
| Incorporeal Movement | 5 | moves through creatures and walls | named on the line only; the move pricing already acts on it |
| Sunlight Sensitivity | 5 | keeps out of bright light | picks an enemy out of sunlight; says when it stands in it |
| Amorphous | 4 | squeezes through narrow gaps | named on the line; move pricing passes a wall the GM called a narrow gap at no extra cost (0.81.0) |
| Fire Aura | 4 | stays close, it burns those next to it | picks the nearest enemy |
| Ice Walk | 4 | crosses ice and snow freely | named on the line; move pricing: ground the GM called ice or snow costs it no extra movement (0.81.0) |
| Immutable Form | 4 | - | nothing: no tactic change |
| Life Bond | 4 | - | nothing: no tactic change |
| Regeneration | 4 | fights on when hurt, it heals each turn | flees only at Near death |
| Siege Monster | 4 | - | nothing: no tactic change |
| Web Walker | 4 | uses webs freely | named on the line only; the move pricing already acts on it |
| Exalted Restoration | 3 | fights on, it comes back after death | flees only at Near death |
| Standing Leap | 3 | leaps far | named on the line only; the move pricing already acts on it |
| Abduct | 2 | - | nothing: no tactic change |
| Agile | 2 | - | nothing: no tactic change |
| Air Form | 2 | - | nothing: no tactic change |
| Berserk | 2 | - | nothing: no tactic change |
| Bloodied Fury | 2 | fights harder once Bloodied (Advantage) | flees only at Near death |
| Corrosive Form | 2 | - | nothing: no tactic change |
| Divine Awareness | 2 | - | nothing: no tactic change |
| Earth Glide | 2 | moves through earth and stone | named on the line; move pricing burrows through a wall the GM called earth or stone at no extra cost (0.68.0) |
| Elemental Restoration | 2 | fights on, it comes back after death | flees only at Near death |
| Ethereal Sight | 2 | - | nothing: no tactic change |
| Fiendish Restoration | 2 | fights on, it comes back after death | flees only at Near death |
| Inscrutable | 2 | - | nothing: no tactic change |
| Lightning Absorption | 2 | - | nothing: no tactic change |
| Running Leap | 2 | leaps far with a run | named on the line only; the move pricing already acts on it |
| Stench | 2 | stays close, its smell sickens those near it | picks the nearest enemy |
| Tunneler | 2 | burrows through rock | named on the line; move pricing burrows through earth or stone as Difficult Terrain (0.68.0) |
| Undead Fortitude | 2 | fights on when hurt, it may not drop at 0 | flees only at Near death |
| Vampire Weakness | 2 | keeps out of sunlight and running water | picks an enemy out of sunlight; says when it stands in it (running water not read) |
| Aberrant Ground | 1 | - | nothing: no tactic change |
| Acid Absorption | 1 | - | nothing: no tactic change |
| Air Element | 1 | - | nothing: no tactic change |
| Aura of Authority | 1 | - | Leader style |
| Aversion to Fire | 1 | - | nothing: no tactic change |
| Barbed Hide | 1 | - | nothing: no tactic change |
| Beast of Burden | 1 | - | nothing: no tactic change |
| Bite | 1 | - | nothing: no tactic change |
| Blood Frenzy | 1 | goes for an enemy already hurt (Advantage) | picks an enemy already hurt |
| Bloodied Frenzy | 1 | fights harder once Bloodied (Advantage) | flees only at Near death |
| Blurred Form | 1 | hard to hit | named on the line only |
| Bound | 1 | - | nothing: no tactic change |
| Celestial Restoration | 1 | fights on, it comes back after death | flees only at Near death |
| Claw Attack | 1 | - | nothing: no tactic change |
| Compression | 1 | - | nothing: no tactic change |
| Confer Fire Resistance | 1 | - | nothing: no tactic change |
| Death Throes | 1 | stays close, it hurts those near it when it dies | picks the nearest enemy |
| Draconic Origin | 1 | - | nothing: no tactic change |
| Earth Element | 1 | - | nothing: no tactic change |
| Ephemeral | 1 | - | nothing: no tactic change |
| Evasion | 1 | shrugs off area damage | named on the line only |
| Fear Aura | 1 | stays close, it frightens those near it | picks the nearest enemy |
| Fire Absorption | 1 | - | nothing: no tactic change |
| Fire Element | 1 | - | nothing: no tactic change |
| Fire Form | 1 | - | nothing: no tactic change |
| Flames | 1 | - | nothing: no tactic change |
| Freeze | 1 | - | nothing: no tactic change |
| Gibbering | 1 | - | nothing: no tactic change |
| Greater Magic Resistance | 1 | goes for a spellcaster, unafraid of magic | picks a spellcaster |
| Guarded Area | 1 | - | nothing: no tactic change |
| Hellish Restoration | 1 | fights on, it comes back after death | flees only at Near death |
| Invisibility | 1 | unseen, picks its moment | named on the line only |
| Iron Scent | 1 | - | nothing: no tactic change |
| Jumper | 1 | - | nothing: no tactic change |
| Light Sensitivity | 1 | keeps out of bright light | picks an enemy out of Bright Light; says when it stands in it |
| Limited Amphibiousness | 1 | may fight from water for a while | picks an enemy in water with no Swim Speed, when it can swim |
| Magic Rope | 1 | - | nothing: no tactic change |
| Misty Escape | 1 | fights on when hurt, it escapes as mist at 0 | flees only at Near death |
| Mucus Cloud | 1 | - | nothing: no tactic change |
| Multiple Heads | 1 | - | nothing: no tactic change |
| Ooze Cube | 1 | - | nothing: no tactic change |
| Pack Damage | 1 | - | nothing: no tactic change |
| Probing Telepathy | 1 | - | nothing: no tactic change |
| Reactive | 1 | - | nothing: no tactic change |
| Reactive Heads | 1 | - | nothing: no tactic change |
| Reflective Carapace | 1 | - | nothing: no tactic change |
| Sense Magic | 1 | - | nothing: no tactic change |
| Shared Resistances | 1 | - | nothing: no tactic change |
| Shark Telepathy | 1 | - | nothing: no tactic change |
| Shielded Mind | 1 | - | nothing: no tactic change |
| Soul Bag | 1 | - | nothing: no tactic change |
| Speak with Beasts and Plants | 1 | - | nothing: no tactic change |
| Spell Storing | 1 | - | nothing: no tactic change |
| Spirit Jar | 1 | - | nothing: no tactic change |
| Succubus Form | 1 | - | nothing: no tactic change |
| Sunlight Weakness | 1 | keeps out of sunlight | picks an enemy out of sunlight; says when it stands in it |
| Telepathic Bond | 1 | - | nothing: no tactic change |
| Training | 1 | - | nothing: no tactic change |
| Transparent | 1 | hard to see while still, waits to ambush | named on the line only |
| Treasure Sense | 1 | - | nothing: no tactic change |
| Troll Spawn | 1 | - | nothing: no tactic change |
| Undead Restoration | 1 | fights on, it comes back after death | flees only at Near death |
| Vampiric Connection | 1 | - | nothing: no tactic change |
| Vile Appearance | 1 | - | nothing: no tactic change |
| Water Element | 1 | - | nothing: no tactic change |
| Water Form | 1 | - | nothing: no tactic change |
| Water Susceptibility | 1 | - | nothing: no tactic change |
