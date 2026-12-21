# Flight Plan: guide for agents

Foundry VTT v14 module for dnd5e 6.x: plans token moves on the grid, prices them by the 2024 rules, and handles the reactions and actions movement touches. Entry point: scripts/main.mjs (the only `esmodules` file). Read docs/LEARNINGS.md before changing anything; add a line there for every bug you find or rule you learn.

## Layers (imports only point down; tests/cycles.test.mjs fails on any static import cycle)
- **Leaves, no feature imports**: `*-core.mjs` (pure rules: no Foundry documents), `geometry.mjs`, `surface.mjs`, `plan-store.mjs` (getPlan/savePlan), `goal-tree.mjs`, `diag.mjs`, `compat.mjs` (every private Foundry and dnd5e call, with a version check; add new ones there).
- **Messages**: `gm-messages.mjs` (player to GM through usedtp Logger GM requests; GM to player notices), `movement-log.mjs` (MODULE_ID, log entries).
- **Feature modules**: one per rule area (grapple, hide, teleport, spells, mounts, walls...). They read and write token flags and post chat cards.
- **Pricing and running a move**: `pricing.mjs` (cost of a path), `execute.mjs` (runs a leg), `plan.mjs`, `approval.mjs`, `requests.mjs`, `proposals.mjs`.
- **UI**: `panel.mjs` (the bar), `layout.mjs`, `planner.mjs` (click-to-plan on the canvas), `cards.mjs`, `goals.mjs`.
- **planner parts** (planner.mjs starts and ends a session and re-exports the rest): `planner-state` (session, leg helpers; imports nothing) < `-measure` (leg prices) < `-view` (what the goal shows) < `-draw` (canvas) < `-goals`, `-edit`, `-reach` (changes, then redraw) < `-input` (clicks).
- **panel parts** (panel.mjs draws the bar and re-exports the rest): `panel-state` (who the bar is about, open menus, `renderPanel` scheduler; panel.mjs hands in the draw with `setDrawer`) < `panel-cards` (goal card HTML) < `panel-items` (buttons and status line) < `panel-wire` (what each button does, show/hide/pick).
- **Wiring**: `features.mjs` (hooks and the feature message table), `main.mjs`.
- A call into a higher layer at event time (execute, planner, panel, checks) uses `await import()`; never a static import that closes a cycle.

## Messages to the GM
- Player code calls `sendToGM({ type, ... })`. The type must be listed in main.mjs `GM_MESSAGES` or features.mjs `featureMessages`, or the GM refuses it.
- `mayAct` in gm-messages.mjs checks the sender owns the subject (default `msg.tokenUuid`; other subjects in its `SUBJECT` table). Never trust a `from` field a sender wrote.
- Notices to players: `notifyOwners(tokenDoc, text)`. No module socket.

## Adding a feature
1. Rules with no Foundry objects go in a `*-core.mjs` with Node tests.
2. The feature module wires them to documents; register hooks in features.mjs, messages in `featureMessages` (plus a `SUBJECT` line if it acts on something other than its own token).
3. Add the files and tests to tests/features.json under the feature id; add a live self-test step in the matching `selftest-*.mjs`.
4. CHANGELOG entry `## x.y.z` and module.json version in the same PR (CI checks both).

## Tests
- How to write and run tests: the usedtp testing guide, foundry-testing/TESTING-GUIDE.md in the project's shared folder (/mnt/project-files). Follow it.
- Before each commit: `npm run check` runs what CI runs (syntax, lint, tests, module.json and CHANGELOG, coverage floor from coverage-baseline.json; raise the floor with `node node_modules/usedtp-logger/ci/coverage.mjs --write` when coverage goes up).
- Setup: tests/support/world.mjs (`flightWorld`, on the kit v2 `installWorld` from `usedtp-logger/test-kit`) and tests/support/move-env.mjs (the movement world). Never mock `game`, `ui`, `Hooks`, `foundry` or `CONFIG` in a new test file; add what the kit lacks to world.mjs with a `KIT-GAP:` comment. Older files with their own mocks (run-env.mjs and the per-feature ones) move over when next touched.
- No real waits: `settle()` from tests/support/settle.mjs lets async work finish in event-loop turns; time that must pass uses `t.mock.timers`.
- `npm install` once, then `npm test`: `node --test` on every tests/*.test.mjs (one process each), failures only with file and line, one total.
- One file in full: `node --test --test-reporter=spec tests/<file>.test.mjs`; one test: add `--test-name-pattern "<part of name>"`. tests/features.json lists which files cover each feature.
- Older shared mocks: tests/support/foundry.mjs (real escapeHTML, owner-only permissions, `catchGMRequests`), tests/support/run-env.mjs (the mocked scene for tests/run-*.test.mjs), tests/support/logger.mjs.
- Live self-test in Foundry: selftest.mjs runs selftest-*.mjs in order; the goal steps are selftest-goal-steps.mjs and its four selftest-goals*.mjs parts.
- Live self-test steps: write new ones with `t.check` (the list form: place, do, expect, never; usedtp-logger README, "Live steps: the list form"), copied from the closest passing step (`node node_modules/usedtp-logger/ci/live-steps.mjs --like "<words>"`). CI step livesteps refuses fixed waits (setTimeout, pause, sleep) in live step files and any rise above live-steps-baseline.json. A new kind of live fault is fixed in the kit, not with a note here.

## Rules for changes
- CI also breaks your changed lines in scripts/ on purpose (9 in 10 must make a test fail, inside the check's usual time), and a CHANGELOG fix line needs a test that fails on the code before the fix and must end with `(why: <cause>)`, one of the causes in usedtp-logger ci/breakcheck.mjs `WHY`. Test fault counts in test-quality-baseline.json only go down (`node node_modules/usedtp-logger/ci/test-quality.mjs --write` after lowering one). The issue "Breaks no test caught (nightly)" lists breaks you must catch when you change those files.
- New code that reads a token's position, picks the active GM, checks what a player can see, saves a file, whispers the GMs or looks up 2024 content uses `UsedtpLogger.doors` (usedtp-logger README, "Doors"). CI counts the raw uses left in scripts/ (test-quality-baseline.json, raw* kinds); they only go down.
- Branch and PR; merge only after the "check / check" CI job passes. Every release keeps its tag, zip and manifest.
- No player character names anywhere (code, tests, docs, commits).
- Logging: `import { log } from "./diag.mjs"` and call `log()` at use time. scripts/diag.mjs must match usedtp-logger templates/diag.mjs except MODULE_ID and TITLE.
