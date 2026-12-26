# Flight Plan

Foundry VTT v14 module for dnd5e (6.0+). During combat, players draw their movement (any movement type and height) and submit it on their turn with one click. The token walks the path, movement is priced by dnd5e, and the GM steps in only for Opportunity Attacks or when movement runs out.

## The bar (0.23.0)

The bar is laid out by what each user does most.
- **Top: the creature picker.** GM: two rows, NPCs and PCs, in initiative order; the creature whose turn it is is marked "(turn)". Player: "You run", every creature in the combat you own (shown when there is more than one). Picking one makes the bar about it, selects it and centres on it. Picking while you plan saves the path first. Same names are numbered; defeated NPCs are left out. Only creatures in the combat are listed.
- **Header:** name (click it to open the sheet and centre on the token), feet left, state, the GM's **Reaction** chip, **Error**, **Unclear** and **X**.
- **Now:** buttons that apply only at this moment (Next leg, Readied move now, Escape, Mount, What is beyond, accept a GM suggestion).
- **GM:** **Move** (Plan path, Undo leg, suggestions), **Action** (Dash, Disengage, Hide, Drop prone), then **Goals** and **Fix** at the right. **Fix** opens Speed (+5 ft, -5 ft, Give a move, Jump multiplier, Override), Position (Forced move, Teleport, Swap, Carry, Compel) and Setup (Effects, Companion of..., Rider...). An open menu stays open.
- **Most used** (player characters): the 4 goals applied most often move to a row on top; it changes at the start of the turn, or when the bar opens outside combat. A goal counts on Apply or Enter, once a turn.
- **Player:** goal rows by intent (05b 18.1), only goals this creature has now. Hurt enemies: Attack, Bonus Action attack, Spell damage. Hinder enemies: Grapple, Shove, Control, Debuff, Illusion. Help allies: Healing, Buff, End a condition, Help, Protect an ally, Summon. Get away: Retreat, Sneak away, Leave a hazard, Escape (Grappled). Stay safe: Dodge, Take cover, Hide, Drop prone. Get somewhere: Movement, Stand up, Mount, Dismount. Exploration: Search, Study, Utilize. Social interaction: Influence. A goal opens the planner with its cards (level 2, level 3) and steps on the bar. Attack, Bonus Action attack (Martial Arts or a second Light weapon), Retreat, Hide, Protect an ally and Movement light squares as in 0.26; Healing lights the squares you can heal the ally from (5 ft for a touch spell, its range otherwise). Spell damage, Control, Debuff, Buff and Healing list the spells and items; for an AoE spell the bar asks Must hit, You and Allies, suggests the best spots and draws the area, and you click the square. The other goals show their cards and steps now and are built in later releases. **More** opens every other button (Plan path, Undo leg, Delete path, Disengage, Hide, More movement, Ask GM to allow).
- **Planning:** the How row (only what this creature has: Walk, Climb, Swim, Fly, Burrow, jumps, each teleport, Something else... for a note to the GM), lower, raise; the Avoid row (Disengage and only the features this creature has, each with its cost; spend the use on the sheet); then Set waypoint, Undo, New leg, Start over, Drop prone here or Stand up here, Bring, Mount here, Dismount here, and **Apply** last. Press Apply before you select another token.

## What it does

**Players** (all from the Flight Plan bar at the bottom of the screen, once combat has started)
- **Plan path:** click a square to set the end square (a dashed outline of your space). Click another square to move it. **Set waypoint**, or a click on the end square again, locks it, and the next click goes on from it. Each point shows the running cost in feet. Green is within your movement this turn, red is beyond it. "Wall" marks where a wall stops the path.
  - Works with a mouse or a trackpad, on Mac and PC.
  - **Undo** (right-click, two-finger tap, Ctrl+click on a Mac, Backspace, Delete or Ctrl+Z) removes the end square, then the last waypoint. **Start over** clears it.
  - **New leg:** start the next move, for move, act, move again. Legs after the first are shown fainter.
  - **Apply**, Enter or Esc locks the end square and saves the path. Only you and the GM see it.
  - **Plan-ready mark:** a route icon beside your creature on the combat tracker while it has a saved path (green when set to run on its turn). The GM sees every creature's mark, so it is clear who still has to plan before their turn.
- **Next** (your turn): moves along the next leg only. Click Next again for the following leg, after your action.
- **Send to GM** (route approval on, the default): replaces Next. The GM approves, changes or refuses the leg; the bar says Waiting for the GM, with **Take it back**. A drag on your turn is sent the same way.
- **Dash:** adds your Speed at once. Using Dash on your sheet too does not add it twice. The bar shows Dashed, with **Remove Dash**.
- **Undo leg** (your turn): undoes your last leg this turn and puts it back in your plan. If that leg involved the GM (an Opportunity Attack, or movement ran out), the GM approves the undo first.
- **More movement:** ask the GM for more movement. Enter feet, a reason (Dash, Longstrider, Step of the Wind) and how long (this turn, rounds, minutes, or until removed). The GM approves or denies. Approved for this turn adds to your movement left; longer adds a movement bonus effect to your character with that duration.
- **Run on my turn** (not your turn yet): tick it and the first leg runs as soon as your turn starts. With route approval on it is **Send on my turn**: the leg goes to the GM then.
- **GM: Waiting for you** (top of the bar): one line per open request from any token, with the same buttons as its chat card. Answering either place closes both.
- **Edit plan** reopens the planner. **Delete path** deletes the plan.
- Dragging still works: on your turn it moves now, before your turn it becomes a one-leg plan.
- **Disengage** (your turn): your movement this turn provokes no Opportunity Attacks. Also set automatically when you use Cunning Action: Disengage, the Disengage action, Patient Defense, Evasive Footwork or Step of the Wind with a Focus Point. Escape Artist (Boon of Speed) counts too.
- **Hide** (your turn): asks the GM. If allowed, a DC 15 Stealth check card. The button says what it costs (Action, or Bonus Action with Cunning Action or Nimble Escape).
- **Ask GM to allow:** shown when your next leg is longer than your movement left.
- **Reaction used** shows on the bar and the combat tracker until your next turn.
- **Drop prone** (free) and **Stand up** (half your Speed) on your turn. While Prone you crawl.
- If nothing needs the GM, the move just happens. If it does (Opportunity Attack), the token pauses and the GM is notified.

**Movement types and height** (while planning)
- Pick walk, fly, climb, swim, burrow, crawl or jump on the bar. Auto is walk, or fly when the point is in the air.
- Shift+wheel or [ and ] set the height of the end square, or of the next point when there is none, 5 ft a step. Raise your own square and click it to go straight up or down.
- Each point shows the running cost and what that part costs. Each Speed has its total minus the feet moved this turn.
- "Falls N ft" warns that you would fall.
- **Drop prone here** and **Stand up here** (half Speed). Crawling is drawn dashed. Knocked Prone mid-move: the move stops and you choose Stand up or Crawl.
- A move can't end in another creature's space.

**Jumping** (2024 PHB)
- Pick **Long Jump** or **High Jump** on the bar, then click the landing. The bar shows your running and standing limit.
- Each foot jumped costs a foot of movement. The ground you jump over costs nothing.
- Running start: 10 ft right before the jump, in the same plan (High Jump: walking). Athlete: 5 ft.
- Long Jump: your Strength score in feet. High Jump: 3 + Strength modifier. Standing: half. Jumper uses Dexterity.
- High Jump: [ and ] change the height 1 ft at a time. A ledge within reach (jump height plus 1.5 times your height) is caught: put a climb or walk point after it. With no ledge you come back down; it is not a fall.
- The height comes from the sheet's Height field, otherwise the creature's size.
- A Long Jump that lands in Difficult Terrain posts a DC 10 Acrobatics card. On a failure: Prone.
- Step of the Wind (Focus Point) doubles the distance; Peerless Athlete adds 10 ft. The Jump spell and Boots of Striding and Springing give one 30 ft jump a turn for 10 ft. Boots also ignore the 5 ft Over capacity cap.
- GM bar (Fix): **Jump multiplier** multiplies the distance until the turn ends. **Obstacle check** asks DC 10 Athletics.
- Monster leaps (0.50.0, 2024 Monster Manual), read from the trait's text: **Leap** (Bonus Action: one jump up to, say, 30 ft for 10 ft, used only when a normal jump can't reach), **Standing Leap** (fixed Long and High Jump, running or not), **Running Leap** (Long Jump 25 ft after 10 ft), and **Deadly Leap** (a How choice: 5 ft to land on Large or smaller creatures up to 15 ft away; the GM card pushes each one that saves 5 ft).
- A red jump: **Ask GM to allow**, or the GM's **Override > Allow this plan**.
- Not covered: monster Leap and Standing Leap traits (use **Jump multiplier** or Allow). A path saved mid-way loses its running start.

**Falling, fear and compulsion**
- Falling: the GM gets **Drop now** and **Into water** (DC 15 check, halves the damage).
- Frightened: no step may move closer to the source of fear.
- Command, Dissonant Whispers and Suggestion post a card when the caster has targets selected. Fear, Eyebite, Antipathy, Sympathy, Turn Undead, Mace of Terror, Compulsion, Confusion and Irresistible Dance work from their effect.
- A red path breaks a rule; **Override > Allow this plan** runs it anyway. Amber is a warning only.
- GM bar: **Compel** (set or switch off a constraint), **Athletics check** for a climb or swim.
- Items with no code of their own: for ice, snow and web, use dnd5e Difficult Terrain regions of that type. Put "slippery" in a region's name to stop Slippers of Spider Climbing there. Earth Elemental Command passing through rock: GM Free move. Berserker Axe: GM Compel.

**Check cards**
- Roll, then use any option that applies (Heroic Inspiration, Indomitable, Bardic Inspiration, Cutting Words and others), then **Accept**. If another creature can still change the roll, the GM presses **Resolve**.
- Halfling Luck, Reliable Talent, Exhaustion and effect bonuses are applied by dnd5e when the sheet has them.
- Mind Sliver and Synaptic Static dice come off the roll by themselves when an effect of that name is on the roller. Cosmic Omen is used before the roll.

**Class features** (2024 PHB)
- Flight Plan acts when the feature is used on the sheet: Steady Aim, Lunging Attack, Fleet Step, Trickster's Transposition, Hurl Through Hell.
- At a turn start: Dread Ambusher adds 10 ft once, and Branches of the Tree asks the barbarian's owner.
- GM: **Override** has **Wild Magic Surge** for a creature with that feature.

**Forced movement** (GM bar)
- **Forced move:** push, pull or move the selected creature. Pick a preset, or feet and a direction. "Farther than" pushes it out of an area (Bead of Force, Instant Fortress). Uses no movement, never provokes, stops at walls and creatures. dnd5e handles falling.
- **Swap:** swap places with a creature within 5 ft. Bait and Switch costs 5 ft.
- Dwarven Plate: the wearer is asked to reduce the move by 5 or 10 ft with its Reaction.
- Other modules: `game.modules.get("flight-plan").api.forcedMove(token, { from, feet, direction })`.
- Other modules: `api.markUsed(token, { name: "Extend Rage", cost: "bonus" })` shows a Bonus Action (or `"action"`) as used on that creature's own turn; `undo: true` takes it back. GM only.

**Sentinel and Polearm Master** (by feat name)
- **Guardian:** a hostile within 5 ft of a Sentinel that Disengages, or hits someone else, posts a GM card: **Grant** or **Take**, or **Skip**. With no certain hit (no target, or several) the button says **It hit**.
- **Halt:** a Sentinel's Opportunity Attack that hits sets Speed 0 for the rest of the turn. Roll with the target selected, or press **Hit: Halt**. **Allow anyway** lifts it. An NPC that already moved on can be moved back.
- **Reactive Strike:** while the holder has a Quarterstaff, Spear, or Heavy Reach weapon, a planned move that enters its reach pauses on the first square inside. Drags and pushes post **Reactive Strike available**. Disengage and sight don't matter: it is not an Opportunity Attack.
- Not covered: Pole Strike (not movement). An unsent offer is forgotten if the GM reloads; Halt can then be set with Effects (Speed 0).

**Sight and Hide**
- Sight is Foundry's own test from that creature: walls, light, Darkvision, Blindsight, Truesight, Blinded and Invisible. Tremorsense is not sight. On a scene without token vision, light is ignored.
- **Opportunity Attacks need sight** of the creature leaving reach. Skipped ones go to a GM card with **Allow the attack anyway**.
- **Flyby** (flying out of reach) and **Agile** (any movement) provoke none, by item name. Speedy's Agile Movement gives Disadvantage instead.
- **Hide:** the GM card lists who can see the creature. The GM judges cover (Heavily Obscured, Three-Quarters or Total Cover), then a DC 15 Stealth card. Success: Hiding and Invisible, and the total is the DC to find it. A GM Success without a roll uses DC 15.
- Hiding ends on an attack roll, a spell with a Verbal component, **Made noise** or **Found** (GM bar). The GM can **Keep hidden** (Supreme Sneak, Subtle Spell).
- An enemy's Perception check asks the GM: **Found** or **Not found**.
- **Moving while hidden:** the planner says "in sight of" at points an enemy could see (players: only enemies they can see). A move into a new enemy's line of sight pauses: **Stays hidden** (not asked again for that enemy) or **Found**. A GM drag asks after the move.
- Not checked: cover and obscurement, Naturally Stealthy. The GM judges them.

**Teleporting**
- In the How row choose the teleport by name, then click the destination. The circle shows the range. A dotted line marks it. No movement is used.
- Red: out of range, can't see the space (where the effect says "you can see"), occupied space, a region named **No teleport** (no way in or out) or **No teleport in** (no way in), or **Dimensional Shackles**. The GM override allows it.
- Dimension Door into an occupied space fails: 4d6 Force to each creature teleporting. The GM applies it.
- **Bring:** choose willing creatures, then click where each lands. A taken or too distant space uses the nearest free one.
- Spend the use on the sheet. Don't also press the card's Teleport button.
- Pressing dnd5e's **Teleport** button instead: Flight Plan checks it in combat. If refused, the GM gets **Allow anyway**; press Teleport again. A card then offers passengers.
- GM: **Teleport** on the bar moves any creature (Arrow of Transport, wild magic). **Effects > No teleport** marks a shackled creature.
- Not checked: walls or objects filling the destination, Antimagic Field and wards without a named region, creature type limits (Hallow).

**Grappled, Restrained and dragging**
- The bar shows who holds the creature and the escape DC. **Escape** posts a check card. The GM sets the DC if Flight Plan can't read it.
- **Slip free (5 ft)** for Freedom of Movement or Wormlike Movement (nonmagical holds). **Escape Artist** for Boon of Speed.
- **Let go** (no action). A grapple ends when the grappler is Incapacitated or out of range. The GM can **Keep the hold**.
- **Drag:** the grappled creature follows. Each foot costs 1 extra, unless it is Tiny, two sizes smaller, or you have Grappler and it is your size or smaller.
- GM: **Carry** takes an adjacent creature along at no extra cost. **Over capacity** limits Speed to 5 ft.
- Net, Ensnaring Strike, Iron Bands: an adjacent creature gets a **Free** button.
- Not enforced: one grapple per hand.

**Movement effects**
- Shocking Grasp (on a hit), Addle, Staggering Blow, Slow, Confusion and Arms of Hadar block Opportunity Attacks or Reactions, by hit or by the effect on the creature.
- **Effects** button (GM): block, Speed effect, Spirit Guardians area, or remove what Flight Plan set.
- Spirit Guardians halves movement from where the path enters the area. Freedom of Movement stops magical slowing.
- The planning preview does not show area slowing yet; the move itself does.

**Automatic (by dnd5e and Foundry rules)**
- Difficult terrain, creatures' spaces, crawling, and climbing or swimming without that speed cost extra movement.
- Exhaustion and conditions that change Speed are applied.
- If the path is longer than the movement left, the token stops where movement runs out and the rest stays as the next plan.

**GM**
- **Opportunity Attacks:** the token stops on the last square inside a hostile's reach. The attacker's sheet opens and a card appears with:
  - a reaction picker to use a reaction from the mover's sheet (Shield, Uncanny Dodge, a feat)
  - **Continue movement** or **Stop here**
- Reach is 5 ft, or the longest melee weapon's reach. Teleporting never provokes. Unconscious, incapacitated and allied creatures never attack, nor does one that can't see the mover.
- **Movement ran out:** a card with **Roll back this move**, which undoes the move and restores the full plan.
- **NPC leaves a character's reach:** a GM-only card with **Grant** buttons. Players see nothing unless you click; the player then gets a notice and their sheet opens.
- **Flight Plan bar (GM only):** shows the combatant token you have selected, or whoever's turn it is.
  - **Plan path**, **Next** and **Undo leg** work for NPCs the same way as for players, with no approvals. NPC moves never pause for Opportunity Attacks; if an NPC leaves a character's reach you get the hidden **Grant** card.
  - **Disengage** (toggle for this turn), **Dash** (adds their Speed), **+5 ft**, **-5 ft** (under Fix). Players never see Dash or +/-5.
- **Reactions:** one per round. A creature that used its Reaction is not offered an Opportunity Attack and is listed greyed on the card. **Reaction** on the bar marks or clears it.
- **Override** (bar): Allow this plan, Free move, No pauses, Ignore terrain, Set movement left. One move, or until end of turn. **Movement ran out** also has **Allow anyway**.
- **Heroic Inspiration:** cards about a player character have **Give Heroic Inspiration**.
- **Nimble Escape:** when a creature uses it, you get a card: Disengage or Hide.
- **Suggest a path to a player** (setting "GM can propose paths", on by default): select a player character and press **Suggest path**, plan it, then **Send to player**. The player sees it in white on the map and chooses **Accept** (it becomes their plan), **Edit** (opens it in their planner) or **Decline** (keeps their own plan). You get a notice with their answer. Nothing moves until they run it. With the setting off, your planning for a player character replaces their plan directly.

**Hiding the bar (everyone):** press the X at the bar's right end, or Shift+F (change it in Configure Controls). It hides only for you, and a path you are drawing is saved. Shift+F shows it again. It also comes back when your turn starts (GM: when an NPC's turn starts), in a new combat, and when the GM sends you a suggested path.

**Moving the bar (everyone):** drag the grip at the bar's left edge to put it anywhere on screen. Each user's position is saved. Double-click the grip to put it back at the bottom.

## Crossing walls

A wall on the map may be a wall, a cliff or a water's edge. When a path reaches a movement wall, the GM says what is beyond. Closed doors never ask: they block.

| Answer | Effect |
|---|---|
| Real wall | The plan stops there |
| Normal ground | Pass at no extra cost |
| Difficult Terrain | 1 extra foot per foot, to the next wall or the end of the leg |
| Water: swim | Swim cost, to the next wall or the end of the leg. Water Walk pays nothing extra |
| Climb N ft | N x 2 at the wall, or N with a Climb Speed. Elevation does not change |
| Drop N ft | Fall card for N ft. The rest of the plan is cleared |

- The answer is kept for each side of the whole wall chain. A chain ends where three or more walls meet. Untick **Remember** for one crossing only.
- Players press **Ask GM what is beyond** on the bar. The GM presses **Answer** on the card.
- Change or forget answers: GM bar **Override...**, then **Wall answers**.
- A climb costs its full price at the wall. If it is more than the movement left, use Dash or **Allow anyway**.
- Water and Difficult Terrain do not carry into a path drawn later.
- A flier pays nothing for water or terrain, pays N for a climb and does not fall at a drop.
- Jumps stop at a Real wall and pass any other answer. A teleport that needs sight still needs it. Teleports, forced movement and mounts are unchanged. Free move is stopped by walls.

## Spells, items and features

- **Extra moves** use no movement. A card appears when the feature is used (or the GM presses **Give a move** under Fix on the bar). Press **Plan the move**, click the path, then **Next**. It lasts until the turn changes.
- Offered: Tactical Shift (on Second Wind), Withdraw, Remarkable Athlete (on a Critical Hit), Instinctive Pounce (on Rage), Forceful Blow, Relentless Avenger (on an attack off your turn), Inspiring Movement, Mantle of Inspiration (target the creatures first), Maneuvering Attack. Features are found by name.
- **Ready:** on your turn pick a goal that uses your Action (or Movement), then **Ready** on the When card and name the trigger. When it happens, press **Readied ... now**. With "An enemy enters my reach", the enemy is stopped there.
- **Feather Fall:** the fall card shows a button for each caster within 60 ft. Then the GM presses **Descend 60 ft** once; later turns descend on their own.
- **Dash:** the GM's Dash button asks which Speed when there is more than one. Charger and Speedy apply.
- **Gust of Wind:** draw a region over the Line with "Gust of Wind" in its name.
- **Haste:** dnd5e does not apply the end of Haste by itself. Press **Apply Lethargy** on the spell.
- **Abilities in the goals (0.49.0):** Control, Debuff, Buff, Healing and Spell damage also list class, species and weapon mastery abilities: Rage, Bardic Inspiration, Stunning Strike, Cunning Strike (Trip, Poison), Battle Master maneuvers (Trip, Pushing, Menacing, Disarming Attack, Rally), Turn Undead and Divine Spark (Cleric), Breath Weapon, Healing Hands, Adrenaline Rush, Hill's Tumble, Frost's Chill, Stone's Endurance, and Topple, Push, Sap and Slow on an equipped weapon the character has mastered. Found by name.
- **Picking what to attack (0.70.0, 0.71.0):** in Attack and Bonus Action attack, pick the weapon or spell in the **With** row, then press the creature in the **Target** row. That press lights the squares to attack it from. No target mark is set while you plan, because Foundry shows every target mark to every user: the creature becomes your target when you use the attack (from the sheet or the bar), unless you have already targeted something by hand. Press it again to unpick it. The goal card's "Next" line follows the same order: With, Target, Where. The GM's planning shows players nothing: the GM's press on a creature's words in the Creatures list or card sets no target, and the GM's Show pings on the GM's screen only.
- **Mastery words and Extra Attack (0.58.0):** in Attack and Bonus Action attack a mastered weapon says what its mastery does. With Extra Attack (or Thirsting or Devouring Blade on the pact weapon) the Attack goal shows "Attack 1 of N", and after Apply on your turn a button opens the next attack with the same weapon and target.
- **Magic items that cast an area spell (0.76.0):** a Wand of Web, Necklace of Fireballs, Staff of Fire and the like list each area spell they cast under AoE, named like "Web (Wand of Web)", with charges left and the item's save DC, and get the same spots, best first, as a spell. Only items you can use now (identified, attuned when needed).
- **Attack an object (0.76.0, PHB 2024 Breaking Objects, DMG 2024 Doors):** the GM selects a tile and presses the box button on the tile HUD to make it an object: a door from the DMG table, or what it is made of, its size and whether it is fragile (the PHB tables), and a damage threshold if any. A door tile over a door wall is linked to it. Players pick **Attack an object** under Hurt, the weapon, the object and a spot, then attack from the sheet with no creature targeted. The GM's browser says Hit or Miss against the object's AC; **Roll damage** on the Hit card takes the damage off (Poison and Psychic do nothing; the damage threshold applies). Players see AC and the book's Hit Points; the Hit Points left are the GM's. At 0 HP the object is destroyed and a linked door opens. The Hit Points are kept on the tile, which every client loads; only the GM's cards and bar show them.
- Limits: an extra move can't be undone with Undo last move. Features that dnd5e has no activity for are offered only if the item's activity or name matches.

## Companions

On the bar, a familiar, Primal Companion or controlled mount shows only what it can do (2024 PHB). A familiar never attacks and can deliver your touch spell within 100 ft. A controlled mount can Dodge, Disengage, Take cover, Move and Dash; a Find Steed adds its type's Bonus Action. A beast heals only with what its stat block has.

Select the creature, press **Companion of...** on the GM bar, pick the type and owner. The owner's player needs Owner permission on it. It must be in the combat.

| Type | Turn |
|---|---|
| Familiar | Its own. Can't attack |
| Steed, Beast companion, Other: owner's turn | Moves on the owner's turn; its entry is passed over. Owner Incapacitated: its own entry, run by the GM |
| Summoned or created creature | Its own, right after the owner |
| Other: own turn | Its own |

Riding a steed is not handled yet.

## Mounts

- GM: select the mount, bar **Rider...**: Trained, Untrained or no rider. Steed companions are Trained.
- On the rider's turn, within 5 ft: **Mount now**, or plan a path and press **Mount here**. Costs half Speed.
- Controlled (Trained only): the bar moves to the mount for the rest of the rider's turn. The mount takes only Dash, Disengage or Dodge. Give the player Owner permission on the mount.
- Independent: the mount keeps its turn. The rider follows.
- **Dismount now**, or **Dismount here** on the mount's path. Costs half Speed.
- Prone rider or mount, or a pushed mount: DC 10 Dexterity save.
- Not willing: **Influence** (uses the Action). The GM decides on a card.
- Outside combat: the token HUD, no cost.
- Not covered: Mounted Combatant (attack and save benefits only), Phantom Steed's end on damage, directing a Carpet of Flying from 30 ft.

## Logging and reports

- **Requires [usedtp Logger](https://github.com/usedtp/usedtp-logger).** Foundry installs it with Flight Plan.
- **Errors, warnings and reports** go to usedtp Logger: `Data/usedtp-logs/flight-plan/`. Read them in its log viewer (Game Settings > usedtp Logger), filtered by Flight Plan. Console detail and debug logging are set in usedtp Logger's settings.
- **Error / Unclear buttons** on every Flight Plan card and on the bar: tick the lines in question, add a comment, send. Reports from a card link back to it ("Show in chat" in the viewer). With no GM online, usedtp Logger holds the report until a GM connects.
- **Movement log** (Flight Plan's own data): every plan, cost, pause, decision, undo and proposal, written by the GM's browser to `Data/modules/flight-plan/storage/logs/YYYY-MM-DD/`, one `.json` file per batch. Delete old days by hand. `qa/review.js` summarises it from the GM console.

## Self-test

On the first load of each new version, usedtp Logger runs a self-test in a hidden combat: move within speed, run out of movement, roll back, Opportunity Attack pause and continue, the planning warning and the Avoid and How rows, hiding the bar, the bar layout (Fix menu, creature picker, goals), a used Reaction, Free move, Allow, Disengage from Cunning Action, Patient Defense and Evasive Footwork, a check card with Heroic Inspiration, roll options, blocked Reactions, Speed effects, Spirit Guardians, movement types, speed switching, Prone, falls, creature spaces, Frightened, compelled movement, forced movement, swapping, grapple escape and automatic end, dragging, restraints, Hide, hidden movement, finding, what ends hiding, sight for Opportunity Attacks, Flyby and Agile, Sentinel, Polearm Master, jumping, teleporting, Haste, Withdraw, a readied move, Feather Fall, crossing walls, the Table Rules listing, the movement log file, and that every Test Bench scenario builds. The test's moves are recorded in the movement log like any other. The GM gets a whispered result. The steps live in one file per feature (scripts/selftest-*.mjs), called in a fixed order by scripts/selftest.mjs. Before a release, usedtp Logger's shared dry run runs the suite from a pushed commit through `dryRunSetup()`. A dry run lists the bar steps it leaves out as not run (`layout: true` runs them when the branch changes no bar file). Each feature ends by putting the test scene back, and anything left behind fails the run.

## Test Bench scenarios

With usedtp Test Bench active, the GM can walk 11 Flight Plan scenarios (about 20 steps) for the things only eyes can judge. Each makes its own test scene and removes it at the end. Press Apply or Esc before ending a scenario if the planner is still open. Fail and Note go to usedtp Logger.

## Settings

| Setting | Default | Effect |
|---|---|---|
| Enable Flight Plan | On | Turns plan capture on or off |
| Creature list (GM) | Creatures window | Where the list of creatures in the fight shows: the window, a card on the bar, or lines in the combat tracker |
| GM can propose paths | On | GM paths for player characters go to the player to accept |
| Player routes need GM approval | On | A player's route waits for the GM to approve, change or refuse it. Off: routes run at once |
| Track Reactions | On | One Reaction per round |
| Check card roll options | On | Rerolls, added dice and set results on check cards |
| Movement effects | On | Blocks, Speed effects, Spirit Guardians, Freedom of Movement |
| Halved Speed inside an area (house rule) | Halve | Or each foot inside costs 1 extra. Needs house rules allowed. Shown in Table Rules when it is on |
| Moving around creatures (end in a space, Prone at turn end) | On | A move can't end in a space; Prone if a turn ends there |
| Grapple escape and dragging | On | Escape checks, Let go, automatic end, dragging and carrying |
| Hide checks and hidden movement | On | Hide, finding, hidden movement, and Opportunity Attacks needing sight |
| Sentinel: Guardian and Halt | On | The Sentinel feat |
| Polearm Master: Reactive Strike | On | Reactive Strike pauses and cards |
| Polearm Master trigger (house rule) | Any entry into reach | Or own movement only, or never teleport. Needs house rules allowed. Shown in Table Rules when it is on |
| Jump limits and landing checks | On | Long and High Jump limits, running start, landing checks |
| High Jump with no ledge (house rule) | Not a fall | Or a fall. Needs house rules allowed. Shown in Table Rules when it is on |
| Teleport range, sight and passengers | On | Teleport checks and passengers. Teleporting uses no movement either way |
| High Jump running start on foot (house rule) | Walking only | Or walking or crawling. Needs house rules allowed. Shown in Table Rules when it is on |
| Extra moves and movement traits from features | On | Extra moves, Ready, Dash traits, Feather Fall, Water Walk, Levitate, Gust of Wind |
| Companions (familiars, steeds, beasts) | On | Companion turns, Initiative and the familiar attack limit |
| Mounts | On | Mounting, controlled and independent mounts, Influence, falling off |
| Crossing walls: ask the GM what is beyond (climb, swim, terrain, drop) | On | Off: walls just block |
| Mounting while Prone (house rule) | Stand up first | Or allowed. Needs house rules allowed. Shown in Table Rules when it is on |
| More than one rider per mount (house rule) | Off | Needs house rules allowed. Shown in Table Rules when it is on |
| A controlled mount after its rider dismounts (house rule) | Takes turns | Or no turn until the next round. Needs house rules allowed. Shown in Table Rules when it is on |
| Flanking (house rule) | Off | You and an ally on opposite sides of a foe: marks the flanking squares on the Attack map and lists them first for Help and Protect an ally. Needs house rules allowed. Shown in Table Rules when it is on |
| When hints show (coaching) | While waiting | When the "not used yet" marks show: while others take turns, also the first seconds of your own turn, or always |
| Hint seconds on their own turn | 30 | For the "first seconds" choice |
| Ask before a player ends their turn with something left | Never | Never, when they planned before their turn, or always |
| When hints fade | After their own uses | After uses, after combats, per player, per-player override, never, or no hints |
| Uses or combats before a hint fades | 3 | |
| Coaching per player (menu) | Auto | Auto, Full or Off for one player |
| NPC suggestions on the GM bar | On | On an NPC's turn, the GM bar marks a suggested goal and target with the reason. Press the style words on the goal to pick Mindless, Instinct, Pack, Cunning or Leader for every NPC of that kind (Auto goes back to the guess) |
| Allow house rules (homebrew) | Off | Off: every house rule acts at its default. Shown in Table Rules instead when it is on |

## Install

Manifest URL:
```
https://github.com/usedtp/flight-plan/releases/latest/download/module.json
```

## Requirements and limits

- Foundry v14 (verified 14.370), dnd5e 6.0 or newer (verified 6.1.2), usedtp Logger 1.1.2 or newer.
- A GM must be online to run plans and answer requests.
- A token that took Disengage provokes no Opportunity Attacks for the rest of its turn.
- A Reaction taken without the sheet (said aloud) is not seen: the GM marks it with the Reaction button.
- A reroll replaces one d20. Minimum-roll features (Reliable Talent) apply to the new die.
- The character sheet still shows magically reduced Speed under Freedom of Movement; Flight Plan's moves ignore the reduction.
- Recommends Table Rules.
- Cloak of the Bat bright light ignores walls.

## Releases

Bump `version` in module.json and add a CHANGELOG entry, then push to main. GitHub Actions runs the tests and publishes the release with `module.json` and `module.zip`.

## License

MIT
