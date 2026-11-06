# Flight Plan

Foundry VTT v14 module for dnd5e (6.0+). During combat, players draw their movement and submit it on their turn with one click. The token walks the path, movement is priced by dnd5e, and the GM steps in only for Opportunity Attacks or when movement runs out.

## What it does

**Players**
- Drag your token during combat to draw a path. Walls block it as usual.
- Not your turn yet: the path is saved and drawn on the map (only you and the GM see it). Press **Go** on your turn.
- Your turn: dragging moves you right away along the path.
- Arrow keys add a step to your saved plan.
- The Flight Plan bar shows how many feet you have left this turn.
- Prone: **Stand up** costs half your Speed and removes Prone. Otherwise you crawl.
- Split your movement freely: move, act, move again.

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
- **Flight Plan bar (GM):** for the current combatant: **Dash** (adds their Speed), **+5 ft**, **-5 ft**, **Run their plan**.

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
