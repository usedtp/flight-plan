# Flight Plan

Foundry VTT v14 module for dnd5e (6.0+). During combat, players draw their movement and submit it on their turn with one click. The token walks the path, movement is priced by dnd5e, and the GM steps in only for Opportunity Attacks or when movement runs out.

## What it does

**Players** (all from the Flight Plan bar at the bottom of the screen, once combat has started)
- **Plan path:** click the map to place each turn of your path. Each point shows the running cost in feet. Green is within your movement this turn, red is beyond it. "Wall" marks where a wall stops the path.
  - Right-click, **Undo** or Backspace removes the last point. **Start over** clears it.
  - **New leg:** start the next move, for move, act, move again. Legs after the first are shown fainter.
  - **Done** or Esc saves the plan. Only you and the GM see it.
- **Next** (your turn): moves along the next leg only. Click Next again for the following leg, after your action.
- **Back** (your turn): undoes your last leg this turn and puts it back in your plan. If that leg involved the GM (an Opportunity Attack, or movement ran out), the GM approves the undo first.
- **Extra movement:** ask the GM for more movement. Enter feet, a reason (Dash, Longstrider, Step of the Wind) and how long (this turn, rounds, minutes, or until removed). The GM approves or denies. Approved for this turn adds to your movement left; longer adds a movement bonus effect to your character with that duration.
- **Run on my turn** (not your turn yet): tick it and the first leg runs as soon as your turn starts.
- **Edit plan** reopens the planner. **Clear** deletes the plan.
- Dragging still works: on your turn it moves now, before your turn it becomes a one-leg plan.
- **Stand up** (your turn, Prone): costs half your Speed and removes Prone. Otherwise you crawl.
- If nothing needs the GM, the move just happens. If it does (Opportunity Attack), the token pauses and the GM is notified.

**Automatic (by dnd5e and Foundry rules)**
- Difficult terrain, creatures' spaces, crawling, and climbing or swimming without that speed cost extra movement.
- Exhaustion and conditions that change Speed are applied.
- If the path is longer than the movement left, the token stops where movement runs out and the rest stays as the next plan.

**GM**
- **Opportunity Attacks:** the token stops on the last square inside a hostile's reach. The attacker's sheet opens and a card appears with:
  - a reaction picker to use a reaction from the mover's sheet (Shield, Uncanny Dodge, a feat)
  - **Continue movement** or **Stop here**
- Reach is 5 ft, or the longest melee weapon's reach. Teleporting never provokes. Unconscious, incapacitated and allied creatures never attack.
- **Movement ran out:** a card with **Roll back this move**, which undoes the move and restores the full plan.
- **NPC leaves a character's reach:** a GM-only card with **Grant** buttons. Players see nothing unless you click; the player then gets a notice and their sheet opens.
- **Flight Plan bar (GM only):** for the current combatant: **Dash** (adds their Speed), **+5 ft**, **-5 ft**, **Run their plan**. Players never see these.

## Logging and reports

- **Movement log:** every plan, cost, pause, decision, rollback and error is written by the GM's browser to `Data/modules/flight-plan/storage/logs/YYYY-MM-DD/`. Delete old days by hand.
- **Debug logging** (client setting): also writes everything to the browser console (F12), prefixed `flight-plan |`.
- **Error capture:** any failure in the module is logged with its context and the GM gets a notice. A failed move stops where it is.
- **Error / Unclear buttons** on every Flight Plan card and on the bar. Reports reach the GM over Foundry's live connection; if no GM is online they wait in the player's browser.
- **Reports window:** Game Settings > Configure Settings > Flight Plan > **Flight Plan reports**.

## Settings

| Setting | Default | Effect |
|---|---|---|
| Enable Flight Plan | On | Turns plan capture on or off |
| Debug logging | Off | Writes details to the browser console |
| Flight Plan reports | | Opens the reports window (GM) |

## Install

Manifest URL:
```
https://github.com/usedtp/flight-plan/releases/latest/download/module.json
```

## Requirements and limits

- Foundry v14, dnd5e 6.0 or newer. A GM must be online to run plans.
- Opportunity Attacks are flagged for every hostile that can react. The module does not track whether a hostile already used its Reaction this round.
- Phase 2 (planned): height checks and falls, feats that change Opportunity Attacks (Sentinel, Polearm Master), jumping, mounts.
- Status: built against the Foundry v14 API and dnd5e 6.1 source and tested with mocks. Not yet run in a live world.

## License

MIT
