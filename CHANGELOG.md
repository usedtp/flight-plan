# Changelog

## 0.82.0
- A creature that is already raging is no longer offered Rage: not under Buff on its bar, and not in the reminders of what it has left. Before, Flight Plan listed Rage for the whole fight, so a raging Barbarian was told to Rage again. It reads dnd5e's own Rage effect on a creature with the Rage feature; when that effect goes off, Rage is back on the list.
- The new module usedtp Rage Tracker can tell Flight Plan that the Barbarian spent its Bonus Action to extend its Rage, so the bar's budget line says "Bonus Action used" and Bonus Actions drop off the bar, as they do after any other Bonus Action. Taking the tick back in Rage Tracker gives it back. Nothing changes without Rage Tracker. For module authors: `api.markUsed(token, { name, cost, undo })`, GM only, on that creature's own turn.
- Self-test: a new step on dnd5e's own 2024 Rage checks both, and takes its Rage off the test fighter after. It runs in a Node test on the real module code first.
- Tests only: eight older lines the nightly break check had listed (the bar redrawing on selection, Disengage from the sheet, the route buttons, familiar and Utilize lists) are now each covered by a test.

## 0.81.1
- Fix: in the live run of 0.81.0, 11 self-test steps after the new Legendary Actions and Light Sensitivity steps failed, all with the test fighter acting Prone (no Drop prone button, Stand up shown, a 10 ft move costing 20 ft, too few squares lit for the goals). The Legendary Actions step made its Huge test dragon on the corner squares, over the fighter's square; moving the turn on ended the fighter's turn inside the dragon's space, and Flight Plan made it Prone, as the rules say. Flight Plan itself was not at fault, and nothing changes at the table. Both steps now make their creatures on squares nobody stands on, and each checks the fighter is not left Prone. A Node test runs both steps with the live run's squares, token sizes and turn ends, and saw the fighter Prone before the fix. (why: hand-built test data)

## 0.81.0
- Two more 2024 Monster Manual movement traits in the move pricing, through the GM's answer about what is beyond a wall (Crossing walls), which now offers two more kinds of ground. "Ice or snow": Difficult Terrain, but Ice Walk (the White Dragons) crosses it at no extra cost. "Narrow gap": a wall that stops every creature except one with Amorphous (the Black Pudding, Gray Ooze, Ochre Jelly and Shadow), which squeezes through at no extra cost. Earth Glide and Tunneler already burrowed through a wall the GM called earth or stone (0.68.0). Players see the same prices on their own moves; nothing else changes for them.

## 0.80.0
- The GM's target suggestion now acts on a monster's light and water traits (2024 Monster Manual). Light Sensitivity (the Cloaker): it goes for an enemy out of Bright Light, read from the map's lights, so it does not attack with Disadvantage. Sunlight Sensitivity, Sunlight Weakness and Vampire Weakness (Kobolds, Shadows, Vampires): the same for sunlight, which Foundry knows only as the scene's global light (daylight), so on a daylit scene every enemy is in it and the pick is as before; a Daylight spell is not told apart from a torch. Its other picks (Pack Tactics, Bloodied, lowest AC and the rest) still choose among the enemies out of the light, and the reason says both ("Light Sensitivity: out of the Bright Light, alone"). Standing in that light itself, the line says so: "Sunlight Sensitivity: in sunlight now (Disadvantage), keeps out of it". Amphibious, Water Breathing, Hold Breath and Limited Amphibiousness, on a monster with a Swim Speed (the Sahuagin, the Crocodile): it goes for an enemy in water with no Swim Speed of its own ("Limited Amphibiousness: Test Wizard is in the water"). Water is where the GM has answered a wall as "Water: swim" (Crossing walls); nothing else on the map says water. Players see nothing new.
- Self-test: a new step on the 2024 Cloaker turns the scene's daylight off, puts a real light on one enemy, and checks that the Cloaker's suggested target is the other one, out of the Bright Light; it checks the daylight read as sunlight first, and puts the daylight back after. It runs in a Node test on the real module code and real 2024 data first, also with the table's own combat on the tracker.

## 0.79.0
- Legendary Actions on the GM's bar (2024 Monster Manual). Between a legendary monster's turns, its bar offers only what it can still do then: each of its Legendary Actions, as its own orange button under the goal it serves, and its Reaction. A Legendary Action that casts a spell is named with the spell and filed by it ("Fiery Rays: Scorching Ray" under Hurt enemies); one that moves and attacks (Pounce) is under Hurt enemies too. The line under each says its uses left ("Legendary, 2 of 3 left"); with none left it is dimmed and says it comes back at the start of its turn. On its own turn none of them is offered, and its Action, Bonus Action and movement are as before. The GM's suggestion never picks a Legendary Action: when to spend one is the GM's call. All 82 Legendary Actions on the 30 legendary 2024 monsters are read. Players see nothing new.
- Self-test: a new step on the 2024 Adult Red Dragon checks that between its turns its bar offers Fiery Rays under Hurt enemies with 2 of 3 uses left after one is spent, and none on its own turn, and takes its dragon off the map after. It runs in a Node test on the real module code and real 2024 data first.

## 0.78.0
- The GM's suggestion on a monster's bar now also gives its fighting style, from the pattern of its Strength, Dexterity and Constitution (14 or more counts as high; with all three high, the two highest count): Brute (Strength or Constitution) closes in and trades blows; Shock attacker (Strength and Dexterity) strikes hard and fast, often from hiding; Skirmisher (Dexterity and Constitution) wears foes down with steady hits; Sniper (Dexterity alone) keeps its distance; Cautious (none high) avoids a fight unless it has an edge. It also says what the creature wants and whether it may talk, from the owner's monster tactics notes ("The Monsters Know What They're Doing"), in our own words. What it wants comes from its creature type: a beast or monstrosity wants food and its territory, a dragon also treasure and to rule, a humanoid what its people want, a giant standing among giants, an undead what raised it or its master's orders, a construct its last orders, an ooze only food, and so on; a custom type says nothing. Wisdom 12 or 13: "may talk if outmatched". Wisdom 14 or more: "fights only when sure to win, or forced; may bargain, bully or bluff". A creature with no voice (no language and no telepathy, or "understands ... but can't speak", like the Hell Hound) "backs off if outmatched" instead, and never bargains. Each of its own traits that changes how it fights is named too, with what it does (46 traits on the 2024 monsters; docs/monster-traits.md lists all 110), and the suggestion acts on them whatever style the GM set: Pack Tactics picks the enemy an ally is next to; Blood Frenzy picks an enemy already hurt; Magic Resistance, Greater Magic Resistance and Legendary Resistance pick a spellcaster; Fire Aura, Stench, Fear Aura, Death Burst and Death Throes stay close and pick the nearest enemy; Regeneration, Undead Fortitude, Misty Escape, every Restoration trait, Bloodied Fury and Bloodied Frenzy keep it fighting while only Bloodied (it is suggested to flee only at Near death). Light (Sunlight Sensitivity and its kin), water (Amphibious and its kin) and special movement (Spider Climb, Flyby, Earth Glide and others) are named only: the bar does not read bright light or water from the map yet, and the movement ones the move pricing already handles. Players see nothing new.
- Self-test: the Hell Hound step also checks the GM's suggestion words on its turn: Brute (Strength 17, Constitution 14), its Pack Tactics, a fiend's motive, and Wisdom 13 with no voice backs off. It runs in a Node test on the real module code and the real 2024 Hell Hound first, also with the table's own combat on the tracker.

## 0.77.1
- Fix: in the live run of 0.77.0, two self-test steps failed after the new Hell Hound step: "Goals: a spell needs a clear shot; Hide lights the squares out of the goblin's sight" (behind the wall: expected "lit", got "none") and "Reach ring bar: planning draws a ring labelled with the reach the player picked for the goblin (17j)" (got "Test Goblin 10 ft / Hell Hound 5 ft"). The Hell Hound step left its creature on the map, so the steps after it saw a second enemy: it could see the square behind the wall, and it got its own reach ring. The step now takes its combatant, token and actor away and checks they are gone. Flight Plan itself was not at fault. A Node test runs the step on real 2024 data, then the Hide and reach ring code the two steps use, and sees only the goblin. (why: no test checked it)
- Self-test: the step "Reach ring bar: planning draws a ring labelled with the reach the player picked for the goblin (17j)" now reads every reach ring drawing on the canvas and looks for the goblin's ring, not only the first drawing it finds. Run alone with the two steps above in a dry run it still fails: the bar is about the goblin when it presses Attack, so the ring drawn is the goblin's. The cause in that partial run is not known yet; in the full run the step plans for the fighter. Flight Plan's own reach rings are not at fault.

## 0.77.0
- A monster's own stat block abilities are on the GM's bar, each filed under the goal it serves, the way spells are. Each ability is its own orange button, first on its goal's row on page 1: an ability that deals damage under Hurt enemies, one that puts Charmed, Frightened, Grappled, Incapacitated, Paralyzed, Petrified, Prone, Restrained, Stunned or Unconscious on its targets under Hinder enemies (Control), one with another condition under Hinder enemies (Debuff), healing, help for itself or an ally, and a Reaction under Help allies, and one that fits none of these under Exploration. The line under its name says its cost and limit, as the 2024 Monster Manual writes them: "Action, Recharge 5-6", "Bonus Action, 2 of 3 left today". Pressing it opens its goal with the ability picked; an area ability gets the area spots a spell gets. Once used up it stays on its row, last and dimmed, and says when it comes back ("Recharging: back on 5-6"); it is gone once the turn is under way, and an ability whose Action or Bonus Action is spent drops off. Only for creatures no player owns: players see nothing new. The old Special action goal is gone; its abilities have their own buttons.
- Multiattack (MM 2024) now counts the attacks of the Attack action: a Hell Hound makes two Bite attacks, a young red dragon three Rend attacks, not one. Attack's button says so ("Multiattack: two Bite attacks; one can be Roar"). Wording the bar cannot count shows as it is written, and counts one attack.
- Spellcasting (MM 2024): a monster's spells are on the spell goals with their uses per day ("Fireball, 2 of 2 left today"); used up, they go. Before, dnd5e's copies of these spells were skipped and a Mage's Fireball was not on the bar. A spell cast only as a Legendary Action is not offered on the monster's own turn.
- The GM's suggestion uses the owner's monster tactics notes (from "The Monsters Know What They're Doing"; numbers from the 2024 DMG): a limited area ability such as a breath weapon is suggested once it catches as many enemies as the 2024 DMG Targets in Area of Effect table gives for its size (a 15 ft Cone: 2; a 30 ft Cone: 5), or every enemy present when there are fewer; otherwise an ability with a saving throw that is not already part of its Multiattack is suggested over a plain Attack. The gold "suggested" tag sits on that ability's button and says how many it catches. A Cunning or Leader monster aims a save at the enemy with the lowest bonus for it. Abilities with uses per day or per rest are never suggested: when to spend them is the GM's call. Fleeing still follows the 2024 DMG Fight or Flight rule.
- Self-test: a new step, on the 2024 Hell Hound, checks that Fire Breath is its own button under Hurt enemies, that pressing it plans Fire Breath, that Multiattack counts two attacks, and that once used it is kept, dimmed, with when it recharges. It reads the bar's own state, not what is drawn, and runs in a Node test on the real module code and real 2024 data before release.

## 0.76.1
- Fix: the self-test step "Explore (18.6): Caltrops and Rope from the pack read into Utilize; a grappled goblin adds Bind a creature; a Wand of Web stays out" failed in the live run of 0.76.0 with "utilize Caltrops,Rope; control". The step still expected the old behaviour 0.76.0 removed on purpose: a Wand of Web listed as a single-target Control item. Flight Plan itself was right: the wand now gives "Web (Wand of Web)" under AoE, once attuned. The step now checks that, in the list form: the wand stays out of Utilize, an unattuned wand offers nothing, and an attuned one gives Web under Control AoE and no single-target row. It also runs in a Node test on real 2024 data (Caltrops, Rope, Wand of Web, Goblin Warrior) before any release. (why: no test checked it)

## 0.76.0
- Magic items that cast an area spell now get the area spots a spell gets. A Wand of Web listed its Web as a single-target item with no area, so the bar could not place it; and only wands, rods and consumables were read, so the 2024 staffs (stored as weapons), rings and necklaces were missed. Each area spell an item casts is now its own entry under AoE, named like "Web (Wand of Web)", with the item's charges left, its own save DC and Concentration where the spell needs it, and the usual spots, best first. Only items the creature can use now: identified, and attuned when the item needs it. A spell dnd5e has not yet copied onto the actor is read from its 2024 compendium, and the bar draws again once it has loaded.
- When the best area spot is the square you are on, the bar says "Stay where you are and use ..." instead of asking you to click the lit square, which added no path point.
- Attack an object (PHB 2024 Breaking Objects; DMG 2024 Doors). The GM marks a tile as an object with the new tile HUD button: a glass, metal, stone or wooden door from the DMG table, or an object by what it is made of (AC from the PHB table), its size and whether it is fragile (Hit Points from the PHB table), with an optional damage threshold. A door tile over a door wall is linked to it. On the bar, the new goal Attack an object (under Hurt) offers each weapon in hand, then each object you can see, then spots in the weapon's reach, or in its normal range with a clear line. Attack from your sheet with no creature targeted: the GM's browser says Hit or Miss against the object's AC (a natural 1 misses, a natural 20 hits), and the Hit card's Roll damage applies the damage with Poison and Psychic immunity and the damage threshold. Players see the AC and the book's Hit Points; only the GM sees the Hit Points left. At 0 everyone is told the object is destroyed, and a linked door opens.

## 0.75.4
- Fix: run alone in a one-step dry run, the self-test step "Familiar sight bar: picking the goblin and Apply writes the flag on the wizard and the Bonus Action step in the plan" failed with "timed out waiting for Test Fighter's turn". The self-test's turn helper put the combat tracker back on its own combat only when it moved the turn on. Already on the fighter's turn, it waited on whatever combat the tracker showed, which in a real world can be the table's own combat. It now puts the tracker back on the test combat every time. (why: no test checked it)

## 0.75.3
- Fix: the self-test step "Familiar sight bar: picking the goblin and Apply writes the flag on the wizard and the Bonus Action step in the plan" failed in the live run of 0.75.2 with "expected the flag to name the owl; seen null". When 0.75.2 rewrote the step to wait on states, it dropped the step's old setting for "GM can propose paths". That setting is on in a new world, and the GM was planning for the player's wizard, so Apply saved a suggestion for the player instead of the plan, and wrote no flag. The step now turns the setting off for itself and puts it back, as before. Flight Plan itself was not at fault. The step now also runs in a Node test on the real planner and real 2024 data (Mage, Owl, Goblin Warrior, Mind Spike) before any release. (why: no test checked it)

## 0.75.2
- Fix: 0.75.0 made every bar redraw slower. Reading a creature's roll options checked each option once per goal, six times over, on every redraw (about 2 ms a creature in Node, 40 times the rest of the read), and a creature with no option paid it all the same. A long self-test step full of redraws, "Familiar sight bar: picking the goblin and Apply writes the flag on the wizard and the Bonus Action step in the plan", ran past its 30-second limit in the live run of 0.75.1. Each option is now checked once, and a creature with none of their items, effects or Heroic Inspiration is passed over at once (0.15 ms; 0.47 ms with one). (why: no test checked it)
- Self-test: the familiar sight Apply step and the tracker button step now wait only on what the code writes (the Targets list, the flag on the wizard, the saved plan; this user's bar setting and the button's state), never on something drawn or a size, and say what they expected and what they saw when they fail. The tracker button step no longer switches the sidebar's tab.

## 0.75.1
- Fix: the self-test step "Combat tracker: the winged d20 button hides the Flight Plan bar and shows it again" failed with "the winged d20 is drawn with a size" in a live run of 0.74.0. It measured the icon once, while the sidebar was on another tab (the run's whispers go to Chat), where Foundry lays nothing out and every size reads 0. The step now shows the combat tab first, waits for the icon to have a size, says what it measured if it never does, and puts the sidebar back as it was. The button itself was not at fault. (why: fixed elsewhere before)

## 0.75.0
- Goals now name the roll options a creature has for the goal's check. Hide, Sneak away, Search, Study, Influence and Escape add "On the roll:" to their first step, listing what this creature could spend on that check (Heroic Inspiration, Halfling Luck, Portent, Bardic Inspiration and the rest), up to three names and how many more. Only options it holds itself with uses left; ones that hang on the card's source or on a nearby ally are left to the card, which still does the using. Nothing is listed while the world setting "Check card roll options" is off.
- Class features that change a plan are noted on the goal's first step: Steady Aim on Attack (Speed 0 after, unless Roving Aim), Fleet Step on Retreat and Movement, Trickster's Transposition on Movement, Cloak of Shadows on Movement and Sneak away.

## 0.74.0
- Stay safe now offers Disengage to every creature, right after Dodge: characters and the GM's monsters as well as companions and mounts. It plans a move that provokes no Opportunity Attacks, the same as Disengage under Get away > Retreat, which stays, as does Disengage under More.

## 0.73.0
- Combat tracker: a new button in the tracker's header, a d20 with a wing each side, shows or hides your own Flight Plan bar, like the bar's X and Shift+F. It is lit while your bar is open. Before combat starts it is greyed and says the bar opens when combat starts; a player with no creature in the fight sees it greyed with the reason. It reads only your own bar, so a player's button shows nothing of the GM's plans.

## 0.72.0
- Fix: the attack's card did not name the creature picked on the bar, so hit or miss and damage had no target. dnd5e copies the map targets into the card before its pre-use and pre-roll hooks run, and 0.71.0 only set the map target there. The picked creature is now written into the card as well, in dnd5e's own shape; a target already on the card stays (live run of 0.71.0: "the usage card aims at the goblin" got none). (why: documentation not read)
- Self-test: the two Show steps now expect the GM's ping on the GM's screen only, as 0.71.0 made it (live run of 0.71.0: they still waited for a ping sent to everyone).

## 0.71.0
- Fix: picking a creature while planning showed a target mark to every player (0.70.0 set a Foundry target on the Target row press and kept it after Apply, and the GM's press on a creature's words in the Creatures list or card had always set one). Planning now shows players nothing: the pick stays on the bar, and the creature is targeted only when the attack is used or rolled (dnd5e's pre-use and pre-roll), unless a target was already picked by hand. A plan's aim lasts until that creature's turn comes round again. A player's press on a creature's words still targets it, as before. (why: written nowhere)
- The GM's Show (Creatures list, combat tracker) pings on the GM's screen only; a player's Show still pings for everyone.
- Fix: the turn row could miss a hit on a creature Flight Plan had targeted: Flight Plan releases its own targets on the attack roll, and the row read the targets later, after its write queue, so it found none (live run of 0.70.0: "attack 1 is a hit" timed out). The row now reads the targets as the roll arrives. (why: no test checked it)
- Self-test: the Most used step now keeps Movement in the row mid-turn, not Dodge: Retreat's Disengage uses the Action, and "You can still" rightly hides Dodge after it (live run of 0.70.0: the row read empty).

## 0.70.0
- Attack and Bonus Action attack: the creature in the Target row is now the one button to press. It lights the squares to attack it from and targets it in Foundry (only it), so the attack roll on the sheet goes at it; a second press unpicks it and drops the target. The separate crosshair beside it is gone (the Creatures window and the bar card keep theirs). Protect's ally pick sets no target. A character the GM's NPC can't see still gets no target mark.
- Apply keeps an attack's picked creature targeted until the attack roll, so the roll after the move has its target. Targets Flight Plan set any other way are still released at Apply.
- Fix: the goal card's "Next" line asked "Who" first while the bar and its status line ask for the weapon first (With), so it named the wrong step, and said "Who" again once the weapon was picked. It now follows the rows: With, then Target, then Where; a readied attack skips Target (the trigger picks it). (why: no test checked it)

## 0.69.3
- Self-test: a new world setting, "Self-test: run every part next time". Tick it and the next self-test run also takes the parts that the run after a release leaves out (checks, holds, mounts, movement, reactions, teleports, walls); it unticks itself when that run starts. This runs them on the installed copy, with no dry run.
- Fix: in a usedtp Logger dry run both the installed copy and the branch copy of Flight Plan acted on every hook, so each effect was created or deleted twice ("does not exist", "already exists" errors) and the installed copy posted a stray "Reactive Strike available" card for a move it could not see the branch run. Only the acting copy's writing hooks now run; hooks that only redraw the bar run in both. Nothing changes when only the installed copy is loaded. (why: no test checked it)

## 0.69.2
- Fix: the two new live self-test steps of 0.68.0 and 0.69.0 (a dnd5e Spider crossing a Web area; the Dire Worg's and Yochlol's teleports) sat inside the parts movement and teleports, which the run after a release leaves out, so they never ran and the whisper still read 0 not run. They are now their own part, mm, which runs after every release. (why: no test checked it)

## 0.69.1
- Fix: using the Shambling Mound's Engulf (a grab with a save) offered an extra move of half its Speed, because the Gelatinous Cube's move is also named Engulf. A stat block action is now offered as a move only when its own text says how far it moves; Frenzied Rush ("half the ally's Speed") is read too. Found by reading every Monster Manual move action's text before the final run. (why: no test checked it)

## 0.69.0
- Monster teleports: Arcane Prowl (sphinxes), the Balor's Teleport, Warp Step, Toxic Escape and the Dryad's Tree Stride (70 ft: from beside one tree to beside another) are now offered like other stat block teleports. Teleports that move another creature (Arcane Tentacles, Mercurial Whip) and Pursuit's trigger stay with the GM.
- Forced move presets: 25 Monster Manual pushes and pulls, with the stat block's distance, Prone and size limit: Repulsion Breath, Cold Gale, Whirlwind, Water Jet, Brutal Gore, Slam (Colossus), Hammer Throw, Telekinetic Thrust (Poltergeist), Watery Rebuke, Warhammer (Tough Boss), Hooves (Satyr), Flame Whip, Reel (Roper, Ettercap), Conjure Infernal Chain, Harpoon, Grasping Root (also Grappled), Tentacle (Giant Squid), Charged Tendril, Hook and Elemental Claw (toward or away).
- Charge riders: when a monster's attack says it applies after the creature "moved 20+ feet straight toward" the target (Gore, Ram, Hooves, Tusk, Claws on boars, elephants, elk, goats, Allosaurus and others), and its planned move ended in at least that far straight toward the target, the GM gets a card on the hit.
- Slowing Breath (copper dragons): a creature with its effect can't take Reactions (dnd5e's effect only halves Speed).

## 0.68.0
- Incorporeal Movement (ghosts, specters, wraiths, will-o'-wisps): creatures and walls no longer stop the move. Each square through a wall or a creature's space costs extra, as Difficult Terrain. Its move still can't end in a creature's space, and it is not sent back at its turn end the way Cloak of Shadows is. The 1d10 Force damage for ending a turn inside an object is left to the GM.
- Swarm: a swarm may move into and stop in another creature's space, and other creatures may stop in the swarm's space, with no Prone at the turn end.
- Air Form, Water Form, Fire Form (elementals, Invisible Stalker): the creature may move into and stop in another creature's space; a form written as "an enemy's space" only in an enemy's. Fire Form's plan names every creature whose space it enters, for its fire damage.
- Earth Glide (Xorn, Earth Elemental, Dao) and Tunneler (Purple Worm, Ankheg, Umber Hulk): the GM's "What is beyond the wall?" window has a new answer, Earth or stone. Such a wall stops other creatures, but an Earth Glide burrower passes it at no extra cost and a Tunneler pays it as Difficult Terrain.
- Web Walker (spiders, Drider, Ettercap): a Web spell area asks it for no save. A worn, attuned Cloak of Arachnida does the same (its wearer still pays the Difficult Terrain).
- Aberrant Ground (Gibbering Mouther): the ground within 10 ft of it is Difficult Terrain for everyone else, and moves with it.
- Fix: a Web spell area's Difficult Terrain had no terrain type, so a Web Walker, whose dnd5e data already ignores web terrain, still paid double inside it. Flight Plan now types a Web area's terrain as web, also on dnd5e's own. (why: documentation not read)

## 0.67.0
- Monster moves: 26 2024 Monster Manual actions that move a creature outside its own movement now give it Flight Plan's Extra move card when used from the sheet, so the move spends none of its own movement and stops only for the Opportunity Attacks the rule allows. Move and attack, with Opportunity Attacks as usual: Pounce (adult and ancient dragons), Rampage (gnolls, Giant Hyena), Lunge, Onslaught, World-Shaking Movement, Deathless Strike, Umbral Strike, Charge (straight toward the enemy). With no Opportunity Attacks: Feral Strike, Stomp, Charging Horn, Trampling Charge, Entangling Trail, Smelting Charge, Blazing Movement, Rumbling Movement, Grave-Dust Flight, Bubble Dash, Watery Rush, Prowl (then Hide), Tactical Charge, Swoop, Engulf. By Reaction: Ink Cloud. For allies: Frenzied Rush (allies within 30 ft move half their Speed) and Maneuver (one ally). How far each goes, and with which Speed, is read from the creature's own stat block; a text it can't read gives half its Speed.
- Monster moves are matched only on NPCs, so a player's Prowl keeps half Speed and a Weretiger's Prowl gets its full Speed.
- Avoid row: Deathless Agility (vampire familiars, vampire spawn) and Hasten (Clay Golem) offer Disengage as a Bonus Action.
- Hide: Shadow Stealth (shadow dragons, shadows, vampires) makes Hide a Bonus Action in Dim Light or Darkness.
- Grapples: an escape DC written as a monster's passive Acrobatics is read (it was only passive Athletics); the Mind Flayer's, written as a check's DC, is still set by the GM. Abduct (bugbears, grell): moving a grappled creature costs no extra movement.

## 0.66.0
- Check cards: 2024 Dungeon Master's Guide magic items that dnd5e's data does not apply now count on Flight Plan's checks and saves: Candle of Invocation (lit: Advantage on every roll), Mantle of Spell Resistance, Ring of Spell Turning, Staff of the Magi, Scarab of Protection, Robe of the Archmagi, Spellguard Shield and Blessing of Magic Resistance (Advantage on saves against spells), Holy Avenger (drawn: you and friendly creatures within 10 ft, 30 ft for a level 17 Paladin), Eyes of the Eagle, Robe of Eyes and Ioun Stone of Awareness (Advantage on Perception), Quarterstaff of the Acrobat (Advantage on Acrobatics) and Staff of Withering (Disadvantage on Strength and Constitution while Withered). Worn items count only equipped, and attuned when they need it.
- GM Effects menu: Deck of Many Things cards Jester (Advantage on D20 Tests, 72 hours), Fool (Disadvantage, 72 hours) and Euryale (-2 to saves), and the Bastion Theater die (added after a roll: d6, d8 at level 13, d10 at level 17).
- Fix: Luck Blade's reroll was offered on any roll, as often as wanted. It is now offered only after a failed roll, not while Incapacitated, and once until a rest that starts a new day. (why: 2024 rule misread)
- Fix: Gloves of Swimming and Climbing added their +5 to every Athletics check on Flight Plan's cards (dnd5e's effect adds it to all Athletics), so a grapple escape got it too. Flight Plan takes it back off every Athletics card but climbing and swimming, and the card says so. (why: no test checked it)

## 0.65.1
- Fix: deleting a creature while its path was being planned left the planner trying to save to a token that no longer exists ("does not exist in the EmbeddedCollection collection"), so the bar could not close the planner. The planner now closes and writes nothing to a deleted token. Found by the NPC suggestion self-test step in the live run of 0.65.0, whose clean-up removed its wolves while the wolf's planner was open. (why: no test checked it)

## 0.65.0
- NPC suggestions for the GM: on an NPC's turn (and after its Legendary row is pressed), the GM bar marks one goal as "suggested", with the NPC's style and its Intelligence and Wisdom under it. Players never see it.
- The goal: Retreat when the 2024 DMG Fight or Flight rule says it is likely to flee (Bloodied, and Frightened or with more than half its allies down while no enemy is; Wisdom 7 or less waits until Near death; Mindless never flees). Else its ready recharge feature when its best spot catches 2 or more enemies, a Leader's ally feature, or Attack.
- The target, on Attack's Targets step: one creature it can see and reach this turn, marked with one reason. Mindless and low-Wisdom creatures take the nearest; wiser ones take a Bloodied or lone enemy; Pack creatures go for an enemy with a packmate next to it ("Pack Tactics: ... (Advantage)"); Cunning and Leader creatures weigh Concentration, Bloodied, alone and lowest AC.
- Styles: Mindless, Instinct, Pack, Cunning or Leader, guessed from the stat block. Press the style words to pick another for every NPC of that kind; Auto goes back to the guess.
- New setting (GM): NPC suggestions on the GM bar, on by default.
- Needs usedtp Logger 1.20.0.

## 0.64.3
- Live self-test only: the step that checks an area spell outside combat keeps no round count moves the world clock 2 minutes. When the next 2 minutes would change your world for good (pass sunrise, sunset or midnight, which gives uses back, or end a short effect), the step now uses the last 2 minutes instead: the clock goes back 2 minutes, then forward to the present, so it never passes the present. Only when both would change something is the step not run. In the live 3-run of 2026-12-19 it skipped run 1 and passed runs 2 and 3, so it was marked flaky. Play is unchanged.

## 0.64.2
- Live self-test only: each step now closes the planner with the planner's own calls instead of pressing Escape. In the live 3-run of 2026-12-18, one Escape left the planner open (Escape first closes the reach menu) and every later step failed. If the planner still will not close, that step is the one failure and the steps after it are listed as blocked, not as 100 failures. Play is unchanged.
- Needs usedtp Logger 1.17.2.

## 0.64.1
- Live self-test only: all 41 fixed-time waits in the self-test and the Test Bench scenarios are gone, the main reason a step passed on one run and failed on the next. Each step now waits for what it is about to check (the bar about the token, the turn changed, the map labels drawn, the canvas finished animating). A check that something does not happen now watches the whole time and fails the moment it does. Play is unchanged.
- Needs usedtp Logger 1.17.0, whose test kit runs the self-test only once Foundry has loaded and its page is in view, keeps the screen on during the run, and can run each suite 3 times to find unsteady steps.

## 0.64.0
- Target reasons for players: an enemy's row in the Creatures window, the bar card and the Targets step says why it is worth targeting (your Hex or Hunter's Mark, Sneak Attack, a Concentration spell you saw cast, a weakness or resistance you learned, Divine Smite or Turn Undead). At most two.
- New setting (GM): Target reasons for players, always shown (default), fading after their own uses, or like the other hints.

## 0.63.0
- Can't see it now: press the words of a creature you remember but can't see. The bar shows what still reaches it: weapons and attack spells aimed at a square you choose (with Disadvantage), areas, and Vicious Mockery if you can hear it. No target mark is put on the creature.
- A wrong square shows the player Miss only; the GM gets a card that says why.
- New house rule: hearing a creature you can't see (works unless hidden, or the GM decides).

## 0.62.1
- No change at the table: one self-test step (Second Wind) now finds its test items by name.

## 0.62.0
- Creature list setting (GM): the list can be the Creatures window (default), a card on the bar, or lines in the combat tracker.
- The card shows six creatures (allies in danger, then nearest), then "+ more", which opens the window. It folds away while you plan a goal.
- In the combat tracker each row gets the hurt word, conditions, reach and a crosshair. Creatures you have not seen read "not seen".

## 0.61.0
- Creatures window: a list of the creatures in the fight (you see or have seen), with hurt words (Hurt, Bloodied, Near death, Down or Dying, Dead), conditions and what they mean, and reach. The GM sees real Hit Points. It opens when a combat starts, and from the Creatures button on the bar.
- Allies in danger are listed on top, with who is next to them and whether your healing reaches.
- Click a crosshair to target a creature (shift-click adds). Flight Plan releases its targets after Apply or your next roll.
- Damage immunities, resistances and vulnerabilities your character saw are remembered.
- A knock-out hint shows on a creature that is Near death when your attack is melee.

## 0.60.0
- You can still: once you use or plan something on your turn, the goal list only keeps what you can still do, under "You can still:". It comes back with the next turn, or when something gives a resource back (Action Surge, Haste, Dash). A thing used from the sheet counts too.
- Get more this turn: Action Surge shows as a row while your Action is spent.
- Special action: a monster's recharge actions, such as Fire Breath, now have their own goal under Hurt enemies, and leave the list until they recharge.
- Legendary Actions show as a row on the GM bar during other creatures' turns.
- Coaching: unused Bonus Action and Action things can be marked "not used yet" (only while you wait, by default), fading once you have used them a few times. An optional box asks before you end your turn with something left. New settings decide all of it, and "Coaching per player" sets one player at a time.

## 0.59.0
- The turn row: on your turn the top of the bar shows your Action, Bonus Action, Reaction and movement, and the steps of the turn. Drag steps into order, press one to change it, x removes it.
- If you hit: an attack step shows what a hit can do (weapon mastery or a feature). The hit or miss is read from the attack roll, or you press Hit or Missed.
- The row follows the fight: a move follows its target, a Prone target shows what that means, and a target out of reach says so. The Attack 2 of 2 button of 0.58.0 is now a step of the row.

## 0.58.0
- **Weapon mastery:** in Attack and Bonus Action attack, a weapon whose mastery the creature knows says what it does. With a mastered Nick weapon the second Light attack says it takes no Bonus Action.
- **Extra Attack:** the Attack goal shows "Attack 1 of 2" (3, 4). After Apply on the creature's turn, a button offers the next attack with the same weapon and target.

## 0.57.0
- **Spell areas:** Plant Growth and Wall of Thorns cost 4 ft a foot. Entering an area that asks for a save (Moonbeam, Web, Grease and others) stops the move on its first square, once a turn. Spike Growth counts the damage dice. Difficult Terrain is added when the spell's data lacks it. Clouds move away from the caster, auras move with them.
- **Spell walls:** Wall of Force, Stone and Ice, Prismatic and Wind Wall, Forcecage, Resilient Sphere, Antilife Shell, Tiny Hut, Magic Circle and Hallow stop the creatures they block, forced moves too.
- **Token size:** when a creature's size changes (Large Form, Enlarge/Reduce and the like) Flight Plan checks the room: it moves the grown token to a spot that fits, or says there is none.

## 0.56.0
- **Teleports:** Portal Jumper, Portal Jump, Boots of the Winding Path, Djinni's Escape, Inspired Eclipse, Shadow of the New Moon, Bloodthirst, Ingenious Movement, Greater Mark of Passage, Safe Haven and Dueling Ground. Some cost movement or work once a turn. Antimagic areas stop teleports.
- **Swaps:** Benign Transposition, Fiendish Swap, Vigilant Guardian and Tag Team.
- **Gone and back:** Blink, Banishment, Banishing Smite, Banishing Shot and Blast. Mage's Manacle moves the bound creature with the wearer.
- **Limits and speed:** Hampered refuses Dash, Hunter's Rime refuses Disengage, Enervation and Hypnotic Presence warn at their distance. New speed and block presets, Infiltrator and Greater Mark of Storm Fly Speeds, Reverse Gravity (GM: Override), Wind Walk slow fall, Lordly Resolve, Resurge, Hustle, Faerie Trod Trotter, Phase Walk, Frozen Haunt, Blade of Disaster.
- **Extra moves and cards:** Swiftstride, Masterful Shots, Prowl, Rallying Surge, Spur Beast, Aquatic Charge, Improved Handling, Quick Search, War Caster, Merge with Shadows, Naturally Stealthy.

## 0.55.0
- **Book data check:** a GM card lists effects whose data differs from the book (Flustered, Withering Wordplay, Hampered, Courier's Speed, Gaseous Form) with "Fix on this actor" and "Leave it". It never edits a compendium and never asks twice. Zone of Amicability, Arcane Eloquence and Arcane Undertaker get a note only.
- **Names and rules:** bracketed names match their base spell (Gust of Wind (Greater Mark)). No Reactions and Extinguished stop Reactions. An equipped, attuned Ring of Free Action counts as Freedom of Movement. Sticky Net, Earthquake and Freezing Sphere have escape rules. A stat block activity that says "teleports" counts as a teleport.
- **Roll options:** Brave, Fortifying Soul, Protection from Evil and Good, Aura of Purity, Magic Resistance, Aura of Authority, Words of Reason, Heat Metal, Focused Strike, Furious Storm, Contagion and more give Advantage or Disadvantage by themselves. Flash of Genius, Improve Fate, Moment of Prescience, Reweave Fate, Steel Bond and Tenacious Spell are offered on the check card.
- **Pushes, pulls and Prone:** new forced move presets (Telekinetic Shove, Shield Bash, Knock Prone, Charge, Force Demolisher, Tramontane and more) with size limits. Telekinesis leaves the target Restrained, Tramontane Grapples it (DC 15). Stand as One lets a friend stop a forced move. Groundling Claw refuses a creature above Medium.
- **Compelled moves:** Transfix, Luring Song, Primal Fear and Compelled Duel (stay within 30 ft of the caster). Boon of Terror offers a Reaction when a Frightened creature starts its turn. Hideous Laughter stops a creature from standing up.

## 0.54.0
- **Class features, rolls:** Indomitable Might raises a low Strength total by itself. Living Legend rerolls a failed save. Tides of Chaos gives Advantage. Psychic Defenses and Beguiling Twist give Advantage on Charmed or Frightened saves. Staggered gives Disadvantage on the next save.
- **Forced move presets:** Telekinetic Thrust, Elemental Attunement, Open Hand Topple, Wrath of the Sea, Eldritch Smite, Power of the Wilds (Ram), Beast's Strike, Telekinetic Movement. Some only knock Prone, and some refuse a creature that is too big.
- **Movement:** Steady Aim, Dread Ambusher, Daze (Compel menu), Fleet Step, Lunging Attack, Cloak of Shadows, Wormlike Movement, Second-Story Work, a Slow Fall reminder on the fall card.
- **Teleports and being gone:** Trickster's Transposition, Branches of the Tree, Hurl Through Hell, Wild Magic surge teleports and the Astral Plane (GM: Override, Wild Magic Surge).

## 0.53.0
- **Higher level spells in the goals:** Guardian of Faith is Summon, Guard a spot. Spirit Guardians says it moves with you. End a condition covers Frightened, Stunned, Petrified and Exhaustion. Shared Distraction is under Help for a Trickery Cleric. Fear, Hypnotic Pattern, Phantasmal Killer, Weird and Project Image are in Illusion.
- **Show a creature from the combat tracker:** a button on each row opens the sheet (with Observer), moves the map and pings the token. A setting, "Combat tracker: show a creature", makes a click on the name do it instead. The names in the GM's readied list do the same.
- **Same names get numbers:** two Goblins added to a combat become Goblin 1 and Goblin 2, on the map and in the tracker. A setting turns this off.
- **Fix:** clicking the name on the bar pinged a hidden creature for every player. A hidden token is now pinged on your screen only.

## 0.52.0
- **Readied actions on the GM's bar:** a Readied row lists what every creature on the scene has readied, players and NPCs, with its trigger. Show goes to the token, Now uses it with the Reaction, Let go drops it (a readied spell's slot stays spent). Waiting for you and Readied fold open and closed, and an open list shows four lines, then scrolls. A setting gives one box instead.
- **Your readied action:** it has its own line under your name, with Now. A setting shows a short mark on the name line instead.
- **Now** posts a card for everyone: "uses the readied ...". Attack and damage are rolled from the usage card as before.

## 0.51.0
- **See through a familiar's eyes on your screen:** with your character selected, the map now shows what your familiar sees while you pick a target on the Targets step, and after you look through it until the start of your next turn. With "Its eyes only" your own sight is dark during the look. Only your screen changes; nothing is written. Your familiar's token needs vision turned on.
- **Fix:** when the GM presses Change on a route, your Avoid pick and your note now stay with it.

## 0.50.5
- **Fix in the self-test:** the "Search, Not found keeps hiding, Found ends it" step could press an open Search card left by an earlier step. It now waits for the card posted by its own roll. Nothing changes at the table.
- The self-test needs the computer's screen on: the map does not scroll while it is off, so a step that waits for the scroll fails.

## 0.50.4
- **Fix (Ready):** a readied attack or spell taken from the "An enemy enters my reach" card now targets the creature that came in, so Hit or Miss and damage apply. Before, it had no target. With a typed trigger, or the bar button, you still pick the target yourself.
- **Fix in the self-test:** a turn change waits for the creature's movement to come back, the bar height is checked only in a window of 1440 x 900 or larger, and the steps share one weapon picker.

## 0.50.3
- **Fix in the self-test (2024 rules only):** the monster-leap step and the Stunning Strike goal step searched every dnd5e compendium, which includes dnd5e's 2014 content. The leap step could still fall back to the 2014 Bulette, and the Stunning Strike step could take the 2014 feature. Both now take dnd5e's 2024 entries only; with no 2024 entry the step is reported as not run instead of using a 2014 one. Nothing changes at the table.
- Needs usedtp Logger 1.16.0 (its self-test kit finds 2024 content only).

## 0.50.2
- **Fix (monster leaps):** dnd5e's own monsters keep their leap numbers in enrichers, not plain words. The 2024 Bulette's Leap reads "jumps up to [lookup of the activity's range] feet", and the 2014 Bulette's Standing Leap writes "long jump" as a rules reference. Leap numbers are now read through these, so a compendium creature gets its real numbers (the 2014 Bulette's Standing Leap is 30 and 15 ft, not the 20 and 10 fallback).
- **Fix in the self-test:** the "Bar name" step called its helper the wrong way and stopped with "Cannot read properties of undefined (reading 'id')" before pressing the name. The module was not at fault.
- **Fix in the self-test:** the Bulette step took the first Bulette found, which in a live world was the 2014 one. It now looks in dnd5e's 2024 monsters first and checks Leap reads 30 ft for 10.

## 0.50.1
- **Live self-test covers the goals bar by itself.** New step: dnd5e's own Stunning Strike and a "Maneuver: Trip Attack" feature show as Control goals. Before, this was a check done by hand.
- **Fix in the self-test:** the goal tree step still expected Fireball to be hidden, as it was before 0.48.2 listed spells of every level, so it would have failed on the next run. It now expects Fireball in the area spell list.

## 0.50.0
- **Monster leaps (2024 Monster Manual):** the planner prices them from the creature's own trait text, with the book's numbers when the text has none.
  - **Leap (Bonus Action):** one jump a turn of up to the trait's distance for its cost, such as 30 ft for 10 ft (Bulette, Hezrou, Bullywugs, Lamia and others; Barlgura 40 for 10, Thri-kreen Marauder 15 for 5). Used only when a normal jump can't reach; it spends the Bonus Action.
  - **Standing Leap:** the trait's Long and High Jump with or without a running start (Frog 10 and 5 ft; Giant Frog and Giant Toad 20 and 10 ft).
  - **Running Leap:** a Long Jump of up to 25 ft after a 10 ft running start (Lion, Saber-Toothed Tiger). A standing jump stays half the Strength score.
  - **Deadly Leap (Bulette):** a new How choice for a creature that has it. It costs 5 ft, reaches 15 ft and must land on a Large or smaller creature; it uses the Action, once a turn. The GM gets a card naming the creatures landed on, with a 5 ft push button for each one that makes its save. A creature that fails stays in the space, Prone.

## 0.49.0
- **Class, species and weapon mastery abilities in the goals:** the goals bar lists them beside spells and items, under the goal they serve.
  - Control: Stunning Strike, Trip Attack, Pushing Attack, Menacing Attack, Cunning Strike (Trip), Hill's Tumble, Turn Undead (a Cleric's Channel Divinity), and a mastered weapon's Topple or Push.
  - Debuff: Disarming Attack, Cunning Strike (Poison), Frost's Chill, and a mastered weapon's Sap or Slow.
  - Buff: Rage, Bardic Inspiration, Rally, Stone's Endurance, Adrenaline Rush. Healing: Healing Hands, Divine Spark. Spell damage (AoE): Breath Weapon.
  - A weapon mastery shows only for an equipped weapon whose mastery the character has. Vex, Graze, Cleave and Nick change only your own attack, so they are not goals. Features are found by name, with or without "Maneuver:" in front.
- **Click the name on the bar** to open that creature's sheet and centre the canvas on its token, with a ping.

## 0.48.2
- **Characters of level 1 to 20:** the goals bar lists spells of every level. Before, it hid spells of level 3 and up, so a character from level 5 on saw no Fireball, Haste or Hold Monster. Control, Debuff and Buff now know the level 3 to 9 spells, End a condition knows Greater Restoration, Heal and Power Word Heal, Summon knows Giant Insect, Conjure Elemental, Animate Objects, Summon Dragon, Conjure Fey and Faithful Hound, and Illusion knows Major Image, Seeming and Mislead.
- A familiar's sight now helps the level 3 to 9 spells that target "a creature you can see"; Mass Healing Word counts as a Bonus Action spell.
- Spells from dnd5e's own spell pack, which drops the wizards' names (Hideous Laughter, Black Tentacles, Irresistible Dance, Resilient Sphere, Faithful Hound), count as the PHB names do.
- Checked: speeds, Proficiency Bonus, Martial Arts and Aura of Protection already read the character's real level from dnd5e.

## 0.48.1
- Flags that end with the combat are now removed with Foundry v14's deletion value instead of "-=" keys, which Foundry has deprecated and removes in v16. Nothing changes at the table today; Flight Plan keeps working on v16.
- The combat tracker's plan mark reads a dropped plan the way Foundry v14 reports it. The self-test lists Foundry's deletion value with the other calls it checks.
- Tests use usedtp Logger 1.12.1's test kit, which reports deletions as Foundry v14 does.

## 0.48.0
- **Bonus Action attack goal built:** the bar asks Martial Arts or Second Light weapon, then Who, With what and Where, and lights squares as Attack does. Martial Arts lists Unarmed Strike and Monk weapons (Simple Melee, and Martial Melee with the Light property); Second Light weapon lists only Light weapons (2024 PHB). Before, the goal went straight to Rest of turn.
- **Healing lights squares:** after you pick the ally and the spell or item, the bar lights the squares you can heal from: within 5 ft for a touch spell such as Cure Wounds, within range for one such as Healing Word. An area heal keeps its own spot picker.
- Fix: a spell with no attack roll (a heal or a save spell) aimed at a creature you can't see now says "a spell that needs sight can't target it" instead of "Disadvantage". A spell whose attack activity has no attack type set is now read as an attack roll.

## 0.47.0
- **Plan-ready mark on the combat tracker:** a route icon shows beside each creature that has a saved path, with its goal in the tooltip, and turns green when the path is set to run on its turn. The GM sees every mark, a player only their own, so the GM can see before a turn who still has to plan. The mark comes and goes as paths are saved, run or deleted.
- README: removed "Planned: mounts" (mounts ship since 0.18.0).

## 0.46.2
- Self-test: a scenario step that selects a creature now shows the scenario's combat again and selects once more when another started combat in the world takes the bar away (it timed out on "Familiar sight: what a player sees", owl-on, in the 0.46.1 live run). The step's check already did this (B111).

## 0.46.1
- The movement log's one-minute write timer no longer keeps a Node process open. Nothing changes in Foundry.
- Tests run on `node:test` (tests/*.test.mjs) with usedtp Logger's failures-only reporter, so one run shows every failure with its file and line.

## 0.46.0
- **Opportunity Attacks need sight even with Hide checks off** (2024 PHB): an Invisible mover, or an attacker that is Blinded, gets no Opportunity Attack, unless the attacker has Blindsight (or, against Invisible, Truesight or See Invisibility). The same goes for a readied "an enemy enters my reach". With Hide checks on, walls, light and Darkvision count too, as before. If that full sight test can't run (the scene is not on the GM's screen), Blinded and Invisible still count. The setting's description says so.
- The movement log keeps at most 2,000 entries while it can't write them; past that the oldest are dropped, and the next file says how many. After a refused write it waits a minute instead of trying again on every move. It writes what it holds when the GM's page is hidden or closed, so a reload loses less.
- Foundry's and dnd5e's private calls for sight and falling are in one file, with a check that they exist; the self-test names any that a core or system update removed.

## 0.45.3
- If the GM's usedtp Logger refuses a report, the report button now says it was not saved instead of "Report saved."
- An error in a hook that only redraws (token, actor, chat, effects, walls, the token HUD, the combat tracker) is logged without a notice each time.
- Self-test: every wait uses usedtp Logger's `t.until`, and a timed-out wait reports the value it last saw.

## 0.45.2
- No change in play. The planner (1,134 lines) and the bar (829 lines) are split into smaller files by job, so a change reads and touches less code. Every button, label and message on the bar and the map is the same.

## 0.45.1
- No change in play. Code reorganised so changes touch fewer files: the 13-file import loop around pricing and plans is gone (plan storage, floor and light checks, and two small helpers moved to files with no feature imports), and a test now fails on any new import loop.
- The big test file and the bar self-test are split by feature; CLAUDE.md describes the layers, messages to the GM, adding a feature and which tests to run.

## 0.45.0
- **Faster in combat**: the Flight Plan bar redraws once for a burst of changes instead of once per change, and counts the GM's waiting requests for every token in one pass instead of once per token.
- Ending a combat clears Flight Plan's per-token marks in one update per scene instead of one per mark.
- Lighting the squares for "Get away" or "Reach" stops after a quarter of a second on very large maps, nearest squares first, and says how many it skipped.
- The self-test and testbench scenario code loads only when it is used.
- An error while drawing the bar or a chat card is logged to usedtp Logger without a pop-up on every update.
- scripts/diag.mjs is now the shared usedtp Logger adapter, word for word (CI checks it). Without usedtp Logger, Report says to install it instead of "Report saved."
- Requires usedtp Logger 1.9.0 or later.

## 0.44.0
- **Security**: a player's browser can no longer make the GM move, undo or change a token the player does not own. Requests to the GM now go through usedtp Logger's GM requests, where Foundry says who sent them; the GM checks that sender owns the token (or the caster, or the card) before anything runs, and refuses unknown requests. Before, the sender was whatever the message said.
- Notices to players (Opportunity Attack granted, path allowed, GM's suggested path) are accepted only from a GM, and only for the player's own token.
- Movement-log entries from players are size-capped and carry the real sender's name.
- A player whose request is refused sees why. Flight Plan no longer uses a module socket.
- Requires usedtp Logger 1.8.0 or later.

## 0.43.1
- Self-test: the house rules master switch is set through table-rules' own API (table-rules 0.3.0 or later), so every module's allow key follows it; the GM-only notice option is now `notice: "gm"`.
- Self-test: a scenario that fails no longer has its own error replaced by a cleanup error.
- Every pull request now runs the shared usedtp checks (syntax, lint, all tests, module.json and CHANGELOG). Tests use one shared Foundry mock with the real HTML escape and owner-only permissions.

## 0.43.0
- **Ready any action**: on your turn, after you pick an attack, spell, Help, Search and the like, a **When** card offers Now or Ready. Ready asks for the trigger: "An enemy enters my reach" (Flight Plan stops the enemy there) or your own words.
- A readied spell spends its slot at Apply and is held with Concentration.
- The **Ready move** button is gone: pick Movement, then Ready.
- On an AoE spell the When card comes after you pick the spot.

## 0.42.0
- **Most used row**: a player character's 4 most used goals move to a row on top of the goals. It changes at the start of the turn (or when the bar opens outside combat). A goal counts when you press Apply, once a turn.

## 0.41.0
- **The GM bar is like the player bar**: the goals show first, under "What do you want to do?". Move and Action are under More. The Goals button is gone.
- **Attack** offers weapons, thrown flasks and spells that deal damage, and targets enemies only.
- **Spell targets**: Healing and Buff list You first, then allies. Spell damage, Debuff and Control list enemies only.
- **AoE** asks "Which enemy must be hit?", with "Any enemy" to skip.
- **Retreat** has one Disengage and one Dash, both can be on.
- **What you picked folds into one line** with "Next:" under it. Press the line to start that goal again.
- Older self-test steps follow the new bar.

## 0.40.0
- **Pact of the Chain familiar**: the bar now offers Attack (Instead of one of your attacks; with Investment of the Chain Master also Command it), Debuff (Scare, the Pseudodragon's Sting) and Buff (Invisibility, Burst of Ingenuity).
- **Bestial Spirit** (Summon Beast): its own goal list. Grapple is no longer offered to it. It is recognised by its name, or by the "summoned creature" mark when its owner has Summon Beast.
- Self-test: the Bestial Spirit step opens the goal list before reading it (checked in the full live run).

## 0.39.3
- **The bar has a title strip** like a Foundry window: "Flight Plan" at the left, a ⋮ options menu and a ✕ close button at the top right. Press and hold empty space in the strip and drag to move the bar; double-click it to put the bar back.
- Error and Unclear moved into the ⋮ menu (Report: Error, Report: Unclear), next to Reset bar position. The name row now holds only the name, feet left and Reaction.
- The grip dots and the ✕ in the middle of the name row are gone.

## 0.39.2
- **Fix**: a two-line row in the bar (spell name over its line 2) no longer draws its second line over the next row. The row grows to fit both lines.

## 0.39.1
- **Fix**: the Targets card no longer lists a creature a player cannot see (an Invisible one, or one in the dark). A creature only the familiar sees is listed for a player only when the familiar's token has vision on.
- The GM gets a warning when a familiar is marked, or on load, if its token has vision off (house rule: seeing through a familiar's eyes). Nothing is changed for you.

## 0.39.0
- **Seeing through a familiar's eyes** (house rule, in Table Rules; on by default with "Allow house rules"): Off, Your eyes and its eyes (2024 text), or Its eyes only while you look (2014 text). A creature your familiar sees counts as one you can see for spells such as Hold Person or Mind Spike. A clear path from you is still needed, and the familiar must be within 100 ft. On your own turn it uses your Bonus Action; Healing Word, Hex and Hunter's Mark never get it.
- **Targets card** for Single and Multiple target spells: lists the creatures you can target from here, nearest first. A creature seen only through the familiar says so, and Apply plans "See through its eyes" for your Bonus Action.
- Feather Fall, Summon spots and Misty Step read the same rule.
- **Fix**: the Attack goal no longer lights nothing when its target stands in darkness; the squares light amber (Disadvantage).

## 0.38.0
- **Reach you think**: while you plan, each enemy you can see gets a dashed red ring round the squares in the reach your character thinks it has, labelled with the name and the reach. Click an enemy to pick 5, 10 or 15 ft. The pick is kept for that kind of creature by that character, across fights, and feeds the Opportunity Attack warning, the area spots and the Get away squares. With no pick it is 5 ft, as before. A click on an enemy opens the menu instead of adding a point there; Escape or a click elsewhere closes it. The GM sees every ring at the real reach and gets no menu. When the move runs, the pause still uses the real reach.

## 0.37.1
- **GM suggestion keeps the Avoid pick and the note**: when "GM can propose paths" is on, the GM's suggestion for a player keeps the Avoid pick and the "Something else..." note, and they become the player's plan when the player accepts or edits it.

## 0.37.0
- **Frightened: teleport toward the source** (house rule in Table Rules): Block (default) or Allow. Allow lets a Frightened creature teleport closer to what it fears; walking closer stays blocked. Acts only with "Allow house rules" on.
- **Haste: apply Lethargy when Haste ends** (house rule in Table Rules): The GM applies it (default) or Automatically. Automatic: when a Haste spell ends, the target gets Lethargy (Incapacitated, Speed 0 until the end of its next turn). A Potion of Speed never causes it. Acts only with "Allow house rules" on.
- **Movement ran out inside a halving area** (Spirit Guardians): the card is titled "Movement ran out in Spirit Guardians" and says that the area halves Speed here.

## 0.36.1
- **Bar redraw**: the Flight Plan bar now redraws when an item is added to, changed on or removed from a creature (spells, weapons, gear), so goals are no longer stale until you select the token again.

## 0.36.0
- **Diagonal movement** (house rule in Table Rules): As set in Foundry (default, changes nothing), 5 ft each, or Alternate 5 and 10. It sets Foundry's grid diagonal rule and open maps follow at once, with no reload. With "Allow house rules" off, a 5 and 10 set by this rule goes back to 5 ft. A change made in Foundry's own settings moves the row to match.

## 0.35.2
- **Diagonals**: pushes, pulls and compelled paths now follow the world's grid diagonal setting. Under 5, 10, 5 ft a 30 ft diagonal push is 4 squares, not 6. A push that can't land exactly goes over (10 ft is 2 squares, 15 ft). A compelled path never goes past the creature's movement. The "moved" note and Dwarven Plate count the same way.

## 0.35.1
- **Diagonals**: Help, Hinder, area, Explore, Get away and Stay safe spots now follow the world's grid diagonal setting (for example 5, 10, 5 ft) for movement, reach, range and the distance they show. Aiming a push or drag still counts every diagonal as 5 ft.

## 0.35.0
- **Familiars**: their own goal list. They never attack. Touch spells go through them (your touch spell, its Reaction, within 100 ft); when both can do a goal, pick Your touch spell or It does it. New goals Disengage, Dash and See through its eyes.
- **Primal Companion**: its own goal list. Attack asks Command it or Instead of one of your attacks; other orders say Command it: your Bonus Action. Dodge, Take cover and Movement are free.
- **Controlled mounts**: Dodge, Disengage, Take cover, Movement, Dash. A Find Steed adds its Healing, Debuff or Teleport Bonus Action (once per Long Rest).
- **Beasts and independent mounts**: Healing only if the stat block has it.
- **Flanking** house rule (off by default, needs house rules allowed): flanking squares are marked on the Attack map, and listed first for Help and Protect an ally.
- Self-test: rarely changing parts run only when named; new steps use creatures of their own.

## 0.34.0
- **Search**: pick what to find (hidden creature or object, state of mind, ailment, tracks or food), who if it is a creature, a spot, then roll the skill.
- **Study**: recall a creature (its type picks the skill), see through an illusion, escape Maze, or a trap, magic or other lore. Keen Mind says Bonus Action too.
- **Utilize**: ordinary gear you carry, or a door nearby: slow enemies down, bind a held creature, climb or anchor, block or open the way, signal.
- **Influence**: pick how, which creature, and say what you ask. The GM answers willing, unwilling or hesitant; hesitant asks a check, and a failure means 24 hours.

## 0.33.0
- **Retreat** and **Sneak away**: pick how, then the best squares are listed. Retreat: out of enemy reach, out of sight first. Sneak away: squares no enemy can see, then Ask to Hide (DC 15 Stealth). "Disengage, move, Hide" shows only with Cunning Action or Nimble Escape.
- **Leave a hazard**: pick how (Walk, Long Jump, High Jump, Climb, Swim, Dash, Teleport); squares outside the area are listed nearest first.
- **Take cover** and **Hide**: spots behind cover from the most enemies, or out of every enemy's sight.
- **Movement** shows only the ways this creature has. **Escape (Grappled)** shows the check and its DC. **Drop prone**, **Stand up**, **Mount** and **Dismount** have their button and what it costs.
- Climb and Swim show with that Speed, or when a nearby wall's answer is Climb or Water.

## 0.32.1
- Self-tests only: one guard before a test moves the world clock. If anything in the world would end or be given back, that step is not run. Nothing changes at the table.

## 0.32.0
- **Spell areas on the map**: an area a cast spell puts on the map is removed when the spell ends. In combat its name shows the time left ("10 rounds (1 min) left", or "ends this turn" for an instant spell) and it goes when that runs out. When Concentration ends, for any reason, the area goes too, in and out of combat. Out of combat there is no count: delete the area yourself. Dispel Magic is the GM's to handle.

## 0.31.1
- Test Bench: the "Protect an ally" scenario follows the new Protect steps (pick the ally, then a guard spot).

## 0.31.0
- **End a condition**: pick the condition an ally has now (Poisoned, Blinded, Deafened, Paralyzed, Grappled, Unconscious or Incapacitated by a spell, Charmed), then your ways: Lesser Restoration, Lay on Hands, Protection from Poison, Calm Emotions, Shake them awake, shove or drag the grappler away, or a spell that Incapacitates it.
- **Help**: Help action, Distracting Strike or an ability check; pick the ally, the enemy, then a spot.
- **Protect an ally**: pick the ally; guard spots are listed best first, between them and the enemies.
- **Summon**: Summon Beast, Find Steed or Unseen Servant, then where it appears. Mage Hand and the like no longer show Summon.

## 0.30.0
- **Grapple**: pick Unarmed Strike or the creature's own grapple attack, then who (the save or escape DC is shown), then Drag it, Keep attacking or Let go. Drag spots are listed best first: through a harmful area while you walk beside it, off a ledge, away from your ally. Pick a spot, click the lit square, then Apply. A dragged creature now stays beside you on that side. Damage from an area on a dragged creature is the DM's call.
- **Shove**: Push 5 ft or Knock Prone, then who. Push spots are listed best first: off a ledge (falling damage and Prone), into a harmful area, away from your ally. Near a ledge a note says your Opportunity Attack can be a Shove.
- **Illusion**: Block their sight, Lure or distract, Deceive, Frighten or entrance, Intimidate, with the spells the creature has for each (Minor Illusion, Silent Image, Disguise Self, Phantasmal Force). The goal shows only for these spells.

## 0.29.1
- Self-test only: the AoE bar step turns "GM can propose paths" off, so Apply saves a plan it can read.

## 0.29.0
- **Spell damage, Control, Debuff, Buff and Healing**: pick Single target, Multiple target or AoE, then the spell or magic item.
- **AoE spells** ask one step after the other: Must hit, You, Allies (with Careful Spell if the creature has it), then the best spots. A spot is drawn on the map; you click the square to stand on, then Apply. A square counts when the area covers at least half of it, and walls give Total Cover.
- Spells where you choose who is affected (Sleep) skip the Allies step. New house rule setting, also in Table Rules: **Allies step for spells where you choose who is affected**, off by default.
- **Healing**: also the Healer feat (Battle Medic) and Second Wind; **Stabilize** (Healer's Kit, first aid) when an ally is at 0 Hit Points. Spells that take minutes are never a turn choice.
- **Attack**: Acid, Alchemist's Fire, Holy Water, Net and Oil are in With what.
- Fixed: **Leave a hazard** now sees a spell area cast on the map.

## 0.28.2
- Self-test only: a dry run now counts the bar steps it leaves out as not run, never as passed (`dryRun({ ..., layout: true })` runs them for a branch that changes no bar file). Every feature ends by putting the test scene back, and anything left behind (a creature's square, effects, items or plan, extra tokens or drawings) fails the run. Needs usedtp Logger 1.5.0. No change to how the module works.

## 0.28.1
- Self-test only: the Ask to allow card step waits until the card is saved before it checks it. It failed once on the server (0.28.0 installed run, 213/1). The end square step reads only the drawing of the build under test (it failed in a dry run beside installed 0.28.0). No change to how the module works.

## 0.28.0
- Planning a path: a click sets the end square, shown as a dashed outline of the creature's space. A click on another square moves it. **Set waypoint**, or a click on the end square again, locks it, and the next click goes on from it. New leg locks it and starts the next move.
- **Apply** takes the place of Done: it locks the end square and saves the path (also Enter or Esc).
- **Undo** (was Undo point) removes the end square, then the last locked waypoint.
- [ ], Shift+wheel change the height of the end square when there is one, else of the next point.
- Lit squares and the movement left are worked out from the last locked waypoint, so a goal's squares stay put while the end square moves.
- Test Bench scenarios: path steps set waypoints and press Apply.

## 0.27.6
- Self-test only: two steps that failed in the 0.27.5 installed run (209/2). The walls scenario now finds its two walls by where they are, not by the order they were made. The goal cards step selects the fighter again after giving it Fire Bolt, instead of relying on a spell left over from another area.

## 0.27.5
- Self-test only: each area (movement, reactions, bar, checks, spells, holds, jumps, teleports, walls, mounts, scenarios) can run alone after a change, because every area first puts the test creatures back as they were set up. Needs usedtp Logger 1.4.0.

## 0.27.4

- Test Bench walls scenario: the "answered" step now waits until the answer is saved on the wall before it checks it. It failed now and then on a slow server (0.27.3 installed run, 199/1). No change to how the module works.

## 0.27.3

- Test Bench scenarios only: the goals scenario now walks the new goal bar (Attack, Dash, ranged Attack, Retreat, Hide, Protect an ally), the avoid scenario starts from Retreat, and every step is worded in plain words. No change to how the module works.

## 0.27.2

- Self-test only: the Attack bar step no longer expects the weapons in the order they were added. No change to how the module works.

## 0.27.1

- Fix: the Dash button was missing on the planning bar for Attack (it still looked for the old Get next to and Get in range goals).

## 0.27.0

- The goal rows are now a goal tree (05b 18.0, 18.1): goals grouped by intent (Hurt enemies, Hinder enemies, Help allies, Get away, Stay safe, Get somewhere, Exploration, Social interaction). Only goals this creature has now are shown, never greyed: Stand up when Prone, Mount or Dismount, Escape (Grappled) when Grappled, Leave a hazard inside a damaging area, Spell damage and Healing from a spell or item, Bonus Action attack from Martial Arts or a second Light weapon.
- A picked goal folds into one line (for example Hurt enemies > Spell damage > AoE) with cards under it: level 2 (Single target, Multiple target, AoE), level 3 (spells and magic items under Action, Bonus Action, Reaction; the one picked has a yellow outline, magic items a blue one). A line on top says "Concentrating on X", and a spell that needs Concentration warns "X will end".
- Attack replaces Get next to and Get in range: pick a weapon or spell, a target, and the squares light within reach or at range as before. Retreat replaces Break away, Protect an ally replaces Protect, Movement replaces Go there. Old plans and the GM's route card read with the new names.
- Spell damage, Healing and the other new goals show their cards and steps; their squares and AoE spots arrive in 0.28.0 and later.

## 0.26.1

- Self-test only: the Goals bar step allows other melee items the test fighter already carries. No change to how the module works.

## 0.26.0

- Goals light the squares that serve them. Get next to and Get in range first ask which weapon or spell (With) and which creature (Target), then light the squares within your movement: within reach for melee and touch spells; green within normal range, amber at long range or with an enemy within 5 ft (Disadvantage) for ranged weapons and spells. A spell needs a clear line to the target. You click the square; Flight Plan never picks it.
- Sharpshooter, Crossbow Expert and Spell Sniper change the colours (no Disadvantage at long range or within 5 ft where the feat says so; Spell Sniper adds 60 ft to spell attacks). Cover is not worked out: the GM decides it.
- Break away lights squares out of every enemy's reach, Retreat squares out of reach (green also out of sight), Hide squares out of every enemy's sight, Protect squares within 5 ft of the ally you pick. Players assume every enemy has 5 ft reach and see only enemies they can see.
- A Dash button on the planning bar lights the squares you could reach with a Dash too. Take the Dash itself on its own button or the sheet.
- The goal goes with the route: the GM reads, for example, "Goal: Get in range of Goblin with Longbow" on the card and in Waiting for you. The GM's Goals button gives NPCs the same goals and squares.

## 0.25.0

- Planning: a How row replaces the travel drop-down. It shows only what this creature has: Walk, Climb, Swim, Fly and Burrow (with a Speed), the jumps, each teleport by name and range, and Something else... (a note for the GM, sent with the route).
- Planning warns when the path leaves an enemy's reach: "This path provokes an Opportunity Attack: (names)", and the point is marked on the map. Players see only enemies they can see, and every enemy is taken to have 5 ft reach (a character may not know it). The GM's warning uses real reach. The pause when the move runs still uses real reach.
- Planning: an Avoid row with only what this creature has, each with its cost: Disengage, Cunning Action, Patient Defense, Step of the Wind, Eagle (Rage of the Wilds), Evasive Footwork, Escape Artist, Conjure Woodland Beings, Haste, Nimble Escape, Flyby and each teleport. Picking one updates the warning. Flight Plan does not spend the use: spend it on the sheet.
- A route sent to the GM now says how it is travelled, what is used to avoid Opportunity Attacks, and the note. The GM sees it on the card and in Waiting for you.

## 0.24.0

- Route approval (new setting "Player routes need GM approval", on by default). A player's route waits for the GM: Send to GM on the bar (or a drag on their turn), then the bar says Waiting for the GM with Take it back. Run on my turn becomes Send on my turn. The GM gets a Route request card with Show, Approve, Change and Refuse. Approve runs the leg; Change turns it into a suggestion the GM edits and sends back.
- GM: a Waiting for you row at the top of the bar, one line per open request from any token (routes, More movement, Ask to allow, What is beyond, Undo leg). Answering on the bar or on the card closes both. The creature picker shows how many requests each creature has.
- Players have Dash. The bar button and Dash used on the sheet add the movement at once; the same Dash from both is added only once. The bar shows Dashed, with Remove Dash.
- The GM no longer needs to press Dash after a player uses Dash on the sheet.

## 0.23.0

- New bar layout, by what each user does most. A creature picker at the top replaces the Switch to buttons: the GM sees NPCs and PCs in initiative order, a player sees every creature they run. Picking one selects it and centres on it; picking while planning saves the path first.
- GM: Move and Action rows, with Goals and Fix at the right. Fix holds the speed, position and setup tools (+5 ft, -5 ft, Give a move, Jump multiplier, Override, Forced move, Teleport, Swap, Carry, Compel, Effects, Companion of..., Rider...). An open menu stays open across redraws. The Reaction chip is in the header.
- Player: goal rows (Act on, Survive, Help, go). A goal opens the planner with its steps on the bar. More opens every other button.
- Planning bar in a fixed order, Done last. The status starts with "Press Done before you select another token."
- Renamed: Back is Undo leg, Clear is Delete path, Undo is Undo point, Extra move is Give a move, Extra movement is More movement, Jump x is Jump multiplier.
- Fixed: Patient Defense and Evasive Footwork now set Disengaged.
- Fixed: a bar dragged to the bottom edge could push the Error and Unclear row off screen (the bar was placed before that row was added).

## 0.22.1

- Self-test reorganised by feature (movement, reactions, bar, checks, holds, jumps, teleports, spells, mounts, walls). Same steps in the same order, now using usedtp Logger's shared test helpers. No change in play.
- The self-test can be dry-run from a pushed commit with usedtp Logger's shared dry run (`dryRunSetup`).

## 0.22.0

- With usedtp Test Bench active, Flight Plan lists 11 scenarios for the things that need eyes: path colours and areas, walls, teleport, jumps, hidden, the tracker Reaction marker, the check card, the bar, Override and Effects, companions and mounts.
- Cards about a creature on a test scene now name that scene, so Test Bench lists and removes them. No change on other scenes.
- Fixed: the teleport range circle was not drawn when a teleport was picked, only after the first point was clicked.
- The self-test also builds every scenario.

## 0.21.1

- Self-test: the GM Teleport step waits for the teleport to be counted as no movement. No change in play.

## 0.21.0

Self-test coverage for the 0.14.0 to 0.19.0 features, and one fix.

- Fixed: per-turn entries from an earlier turn (Jump x, Step of the Wind doubling, the 10 ft jump used, Mount Dash and the like) could come back later in the combat.

- The live self-test now clicks the map in the planner, presses [ ] Backspace Enter Escape and Shift+wheel, and uses the bar buttons, cards and windows for jumping, teleporting, extra moves, companions, mounts and crossing walls.
- It also covers Sentinel's Hit: Halt, Move it back and Allow anyway, Guardian from another creature's attack, Skulker, a Verbal spell, Nimble Escape Hide, a GM drag of a hidden creature, the Reactive Strike house rule, and Escape Artist with Grappling both on and off.

## 0.20.0

Self-test coverage for the 0.8.0 to 0.13.0 features, and one Disengage fix.

- The live self-test now clicks the bar buttons, card buttons and windows, rolls with dnd5e's roll window (Bless, Bane, Guidance, Exhaustion, Jack of All Trades, Halfling Luck, Reliable Talent), checks Speed effects (Slow, Longstrider, Ray of Frost, Hypnotic Pattern, Boots of Speed) and sight in a dark scene (Darkvision, Blindsight, Truesight).
- **Escape Artist** (Boon of Speed) now sets Disengaged when the Grappling setting is off. With it on, it already did.
- Haste and Expeditious Retreat are unchanged: dnd5e gives no Disengage activity to detect for Haste (use the Disengage button), and Expeditious Retreat grants Dash only.

## 0.19.1

Fix: the free Step of the Wind no longer sets Disengaged.

- The free **Step of the Wind** (Monk, Dash only, no Focus Point spent) no longer marks the token Disengaged, so its moves can still provoke Opportunity Attacks.
- **Step of the Wind (Focus Point)** and its Heightened version still set Disengaged.
- Bug since 0.5.0.

## 0.19.0

Crossing walls. A wall on the map can now be a cliff or a water's edge. New setting: Crossing walls (on).

- A path that reaches a movement wall asks the GM what is beyond: **Real wall**, **Normal ground**, **Difficult Terrain**, **Water: swim**, **Climb N ft** or **Drop N ft**.
- The answer is remembered for each side of the whole wall chain. Untick **Remember** for one crossing only.
- Players press **Ask GM what is beyond**. The GM's window opens at once on the GM's own planning.
- Climb costs N x 2 at the wall (N with a Climb Speed). Water and Difficult Terrain cost extra to the next wall or the end of the leg.
- Drop posts the fall card for N ft and clears the rest of the plan.
- A jump stops at a Real wall and passes any other answer at no extra cost.
- Teleports, forced movement, mounts and dragged creatures are unchanged. Free move is still stopped by walls.
- GM bar **Override...**, **Wall answers**: change or forget answers on the scene.

## 0.18.0

Mounts (2024 PHB and DMG). New setting: Mounts (on). Three new house rules.

- GM bar **Rider...** marks a creature as accepting a rider: Trained (can be controlled) or Untrained. Steed companions are Trained.
- **Mount now** or **Mount here** (end of a planned path): half the rider's Speed. Refused while Prone, at Speed 0, or short of movement.
- **Controlled** mount: placed right after its rider, moves on the rider's turn, Dash, Disengage or Dodge only. **Independent** mount: keeps its own turn.
- The rider follows every mount move at no cost. **Dismount now** or **Dismount here**: half Speed, a space within 5 ft.
- Rider or mount knocked Prone, or the mount pushed: DC 10 Dexterity save or the rider lands Prone.
- Not willing: **Influence** card (Willing, Unwilling, Hesitant check). A failed check blocks another for 24 hours; the GM can clear it.
- Teleporting rider arrives unmounted. A teleporting mount leaves its rider, except with Fey Step. A falling mount drops its rider.
- Saddle of the Cavalier: no save to stay mounted. Flying or swimming mount without a saddle: GM reminder. Horseshoes of a Zephyr: no terrain surcharge on the ground. Carpet and Broom of Flying take riders whatever their size.
- Outside combat: Mount and Dismount on the token HUD.

## 0.17.0

Companions (2024 PHB). New setting: Companions (on).

- GM bar **Companion of...** marks a creature as a familiar, steed, beast companion, summoned or created creature, or other.
- **Familiar:** own Initiative. It is never offered an Opportunity Attack, Guardian or Reactive Strike. The GM can allow the attack anyway.
- **Steed, beast companion, Other (owner's turn):** moves on its owner's turn with its own movement and Reaction. Its tracker entry is passed over. The player bar has **Switch to**.
- While the owner is Incapacitated, the entry is not passed over and the GM runs it.
- **Summoned or created:** keeps its own turn, placed right after the owner.
- Placed companions show an Initiative just below the owner's (for example 14.99).

## 0.16.0

Spells, items and features (2024 PHB and DMG). New setting: Extra moves and movement traits from features (on).

- **Extra moves** (no movement used): Tactical Shift, Withdraw, Remarkable Athlete, Instinctive Pounce, Forceful Blow, Relentless Avenger, Inspiring Movement, Mantle of Inspiration, Maneuvering Attack. A card offers **Plan the move** or **Skip**. The GM bar has **Extra move** to give any of them by hand.
- **Ready move:** plan a path, name the trigger, then **Readied move now** runs it as a Reaction.
- **Feather Fall** on the fall card; **Ring of Feather Falling** slows a fall.
- **Dash:** pick which Speed. **Charger** adds 10 ft and posts a Charge Attack reminder. **Speedy** ignores Difficult Terrain after Dash on your turn. **Expeditious Retreat** puts Dash (Bonus Action) on the player bar.
- **Step of the Wind:** the Heightened version can take a creature along. **Destructive Stride** and **Psi-Powered Leap** add their Speed.
- **Water Walk**, **Levitate**, **Gust of Wind** (name a region "Gust of Wind"), **Acrobatic Movement**, **Spider Climb** (no climb check button).
- Haste: Speed is dnd5e's. When Haste ends, press **Apply Lethargy** on the spell.

## 0.15.0

- Teleporting (2024 rules). Plan one from the movement picker: **Teleport: (name)**. A circle shows the range. It uses no movement and provokes nothing.
- Checks: range, sight where the effect needs it, an occupied space, regions named "No teleport" or "No teleport in", and Dimensional Shackles.
- Dimension Door into an occupied space fails (4d6 Force each; the GM applies it).
- dnd5e's **Teleport** button is checked in combat. The GM can **Allow anyway**.
- Passengers (Dimension Door, Misty Wanderer, Shared Moonlight, Travel along the Tree, a grappling stat block teleport): **Bring** while planning, or from the card after.
- GM bar: **Teleport** moves any creature. Effects menu: **No teleport**.
- Spells cast from a magic item no longer end hiding: they need no components.
- New setting: Teleport range, sight and passengers (on).

## 0.14.0

Jumping (2024 PHB and DMG). Athlete and Peerless Athlete.

- **Long Jump** and **High Jump** on the movement picker. The bar shows the running and standing limit. Each foot jumped costs a foot of movement. A jump over the limit, while Prone or at Speed 0 is red; **Ask GM to allow** or **Allow this plan** runs it.
- **Running start:** 10 ft right before the jump in the same plan (High Jump: walking). Athlete: 5 ft.
- **High Jump:** the next point is set to your full height; [ and ] change it 1 ft at a time. A ledge within reach is caught. With no ledge you come back down, which is not a fall.
- **Long Jump into Difficult Terrain:** DC 10 Acrobatics card. On a failure: Prone, with **Undo Prone**.
- **Athlete:** Stand up costs 5 ft.
- **Step of the Wind (Focus Point)** doubles jump distance for the turn. **Jumper** uses Dexterity. **Peerless Athlete** adds 10 ft and gives Advantage on Athletics and Acrobatics.
- **Jump spell** and **Boots of Striding and Springing:** once a turn, up to 30 ft for 10 ft of movement. Boots also ignore the 5 ft Over capacity cap.
- GM bar: **Jump x** (multiply jump distance this turn) and **Obstacle check** (DC 10 Athletics).
- New settings: Jump limits and landing checks (on). House rules (Table Rules): coming down from a High Jump with no ledge; High Jump running start on foot.

## 0.13.0

Sentinel and Polearm Master (2024 PHB).

- **Sentinel, Guardian:** a creature within 5 ft that Disengages, or hits someone else, posts a GM card: **Grant** (player) or **Take** (NPC), or **Skip**. If the hit is not certain the button says **It hit**.
- **Sentinel, Halt:** a Sentinel's Opportunity Attack that hits sets the target's Speed to 0 for the rest of the turn. A waiting move keeps the rest of the path as the next plan. **Allow anyway** lifts it. If an NPC already moved on, **Move it back** returns it to where it left reach.
- **Polearm Master, Reactive Strike:** a planned move that enters reach pauses on the first square inside. Dragged and pushed creatures get a **Reactive Strike available** card.
- House rule (Table Rules): what triggers Reactive Strike. Default: any entry into reach.
- New settings: Sentinel (on), Polearm Master (on).

## 0.12.0

Sight and Hide (2024 PHB and Monster Manual).

- **Opportunity Attacks need sight.** An enemy that can't see the creature leaving its reach gets none. The GM is told and may allow it anyway.
- **Flyby** (when flying out of reach) and **Agile** provoke no Opportunity Attacks. The GM may allow one anyway.
- **Hide:** a bar button (and the Nimble Escape card). The GM sees who can see the creature and confirms cover, then a DC 15 Stealth check card. On a success the creature is Hiding and Invisible, and its total is the DC to find it. Skulker rolls with Advantage in combat.
- Hiding ends on an attack roll (a Skulker's miss does not), a spell with a Verbal component, or the GM's **Made noise** or **Found**. The GM can **Keep hidden**.
- A Perception check by an enemy asks the GM: Found or Not found.
- **Hidden movement:** the planner marks points an enemy could see. A move into a new enemy's line of sight pauses: Stays hidden or Found.
- New setting: Hide checks and hidden movement (on).

## 0.11.0

- Forced movement (GM bar, Forced move): push, pull or move a creature in a direction, with presets from the 2024 PHB. Uses no movement, never provokes, stops at walls and creatures. dnd5e handles falling.
- Swap places (GM bar, Swap). Bait and Switch costs 5 ft.
- Other modules can call game.modules.get("flight-plan").api.forcedMove(token, { from, feet, direction }).
- Dwarven Plate: the wearer is asked to reduce a forced move with its Reaction.
- Grappled and Restrained: the bar shows who holds the creature and the escape DC. Escape buttons post a check card. Let go. A grapple ends when the grappler is Incapacitated or out of range; the GM can keep it.
- Freedom of Movement and Wormlike Movement: Slip free for 5 ft. Boon of Speed: Escape Artist. Powerful Build: Advantage to escape. Net and similar: another creature can help.
- Drag a grappled creature: it follows and each foot costs 1 extra (not for Tiny, two sizes smaller, or the Grappler feat). GM: Carry, and Over capacity (Speed at most 5 ft).
- New setting "Grapple escape and dragging".

## 0.10.1

- Fix: the bar failed to update ("panel failed") when the token had a saved plan.

## 0.10.0

- Movement types per point (walk, fly, climb, swim, burrow, crawl, jump) and height (Shift+wheel or [ ]). Distance includes height.
- Speed switching: each Speed has its total minus the feet already moved. The bar shows each.
- Each point shows its cost, for example "10 ft climb (+10)".
- Falls: a warning while planning; a GM card with Drop now and Into water; Winged Boots descend slowly.
- Prone: Drop prone here and Stand up here in a plan, crawl drawn dashed, Stand up or Crawl when knocked Prone mid-move.
- A move can't end in another creature's space; ending a turn there makes the creature Prone. New setting "Moving around creatures".
- Frightened: no step may move closer to the source. Immunity and Aura of Courage lift it. Disadvantage on check cards while the source is in sight.
- Compelled movement: Command, Fear, Eyebite, Antipathy and Sympathy, Turn Undead, Mace of Terror, Compulsion, Confusion, Dissonant Whispers, Suggestion, Irresistible Dance, and a GM Compel button.
- Fix: the planner and the movement limit now count Difficult Terrain from scene regions.
- Climb and swim check button for the GM. Potion of Climbing gives it Advantage.

## 0.9.0

- Check cards: roll options (Lucky, Portent, Restore Balance, rerolls, added and subtracted dice, set results). A card closes on Accept, or on the GM's Resolve when another creature has an option.
- Reactions and Opportunity Attacks can be blocked (Slow, Confusion, Arms of Hadar, Shocking Grasp, Addle, Staggering Blow, or set by the GM). Cards say when an Opportunity Attack has Disadvantage.
- GM Effects button: blocks, Speed effects, Spirit Guardians area.
- Spirit Guardians halves movement partway along a path. House rule: each foot inside costs 1 extra.
- Aura of Alacrity. Freedom of Movement stops magical slowing.
- New settings: Check card roll options, Movement effects, Halved Speed inside an area (house rule).
- Verified on dnd5e 6.1.2. Roll options and effects checked against the 2024 PHB.

## 0.8.0

- Reactions are tracked (2024 PHB: one per round, back at the start of your turn). A creature that used its Reaction is not offered an Opportunity Attack; the card lists it greyed. Marked by using a Reaction on the sheet, by an attack roll while its Opportunity Attack card is open, by Grant, or by the GM's Reaction button. The combat tracker shows a marker. New setting "Track Reactions".
- GM Override button on the bar: Allow this plan, Free move, No pauses, Ignore terrain, Set movement left. One move, or until end of turn.
- Players: "Ask GM to allow" when a path is longer than the movement left.
- "Movement ran out" card: Allow anyway runs the rest of the path.
- GM can give Heroic Inspiration from any Flight Plan card about a player character.
- Groundwork for later releases: check cards (Advantage, Disadvantage, Success, Failure, Heroic Inspiration reroll) and a list of movement features by name. Nothing posts a check card yet.
- House rules switch "Allow house rules (homebrew)", listed in Table Rules when it is on. No rules yet.
- Every override is written to the movement log.

## 0.7.1

- Fix: the Opportunity Attack check measured a hostile from where it was drawn, not where it ends up. On Foundry v14 a token's position follows its move animation for a moment. If the GM ended an NPC's turn while it was still sliding and the next plan ran at once (Run on my turn), the pause could be missed or wrong. Hostiles are now measured from their saved position and elevation, as the mover already was.

## 0.7.0

- The Flight Plan bar can be hidden with the X button at its right end. It hides only for you.
  - Shift+F shows or hides it. Change the key in Configure Controls.
  - It comes back by itself when your turn starts (GM: when an NPC's turn starts), in a new combat, and when the GM sends you a suggested path.
  - A path you are drawing is saved when you hide the bar.

## 0.6.0

- The Flight Plan bar can be moved: drag it by the grip at its left edge. The position is saved per user and kept after a reload. Double-click the grip to put it back. The bar stays on screen when the window is resized.

## 0.5.0
- Disengage (2024 PHB): a token that took Disengage provokes no Opportunity Attacks for the rest of its turn. No pause for players, no "Possible Opportunity Attack" card for NPCs. From GM reports: a goblin that used Nimble Escape still got a card.
  - Set automatically when an activity or item named Disengage (Cunning Action: Disengage) or Step of the Wind is used.
  - Nimble Escape (Disengage or Hide): the GM gets a card with Disengage and Hide buttons.
  - Disengage button on the Flight Plan bar: players on their turn, the GM for any combatant (click again to remove). The bar shows "Disengaged".
- Live self-test, run by usedtp Logger once after each update in the GM's browser, in a hidden combat: a test fighter walks a path inside its speed, stops where movement runs out with the rest saved as its plan, is rolled back, and pauses before a test goblin's Opportunity Attack, then continues, and after Disengage is not paused. The movement log is written to a .json file.
- Requires usedtp Logger 1.1.2 or newer.

## 0.4.2
- Fix: the movement log still was not saved. Foundry does not create folders on upload, so each new day's log folder was missing and the server refused the file ("Target directory ... does not exist"), about a minute after the GM loaded the world. Flight Plan now creates the folder first.
- A refused movement-log write is now reported to usedtp Logger and the entries are kept for the next try. Before, Foundry's refusal was missed and the entries were dropped.

## 0.4.1
- Fix: the movement log was never saved. Foundry refused the `.jsonl` files and showed a red "disallowed extension" error about once a minute. Each batch is now saved as a `.json` file (one JSON object with the batch header and an `entries` list).
- `qa/review.js` reads the new `.json` files.

## 0.4.0
- Diagnostics and reports now go through usedtp Logger. Requires the usedtp Logger module (installed automatically with Flight Plan).
- Removed: the Debug logging setting, the Flight Plan reports window and its settings menu, and Flight Plan's own error capture. Use usedtp Logger's settings and log viewer instead.
- The Error and Unclear buttons on Flight Plan cards and the bar keep their form (tick the lines in question, add a comment) and send through usedtp Logger. Reports from a chat card carry the card's message, so the viewer can show it in chat.
- The movement log (every plan, cost, pause, decision and undo) is unchanged and still written to `Data/modules/flight-plan/storage/logs/`.
- GM: plan paths for NPCs from the Flight Plan bar (Plan path, Next, Back). NPC moves never pause; players' possible Opportunity Attacks go to the GM's hidden Grant card.
- GM: suggest a path to a player (setting "GM can propose paths", on by default). The player chooses Accept, Edit or Decline.
- Planner works with mouse and trackpad on Mac and PC: click or tap to add a point; right-click, two-finger tap, Ctrl+click (Mac), Backspace or Delete removes the last one; Enter, Esc or Done saves.
- Player requests to the GM (extra movement, undo, Stand up) now tell the player straight away if no GM is online, instead of waiting in the browser.
- Releases are now built by GitHub Actions when the version in module.json changes.

## 0.3.0
- Next and Back: run a multi-leg plan one leg at a time, and undo the last leg this turn. Undoing a leg that involved the GM needs the GM's approval.
- Extra movement request: amount, reason and duration, approved or denied by the GM.
- +5 ft / -5 ft and Dash are GM-only.

## 0.2.0
- Point-and-click planner on the Flight Plan bar, with running cost per point, wall markers, and legs.
- Run on my turn.

## 0.1.0
- First release: plan before your turn, movement priced by dnd5e, stop when movement runs out, Opportunity Attack pause with the attacker's sheet, NPC Opportunity Attack grant card, rollback, movement log.
