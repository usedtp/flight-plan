# Learnings for agents working on flight-plan

One line each: what happens, what to do, date, how checked. Shared usedtp facts (CI, test kit, logger API, v14 sockets) are in usedtp-logger docs/LEARNINGS.md; read that first.

## CI and tests (0.43.1)
- CI is the shared usedtp workflow, pinned by SHA in .github/workflows/check.yml (`uses` SHA and `ci-ref` must match the `usedtp-logger` devDependency SHA). Required status check name: "check / check". `npm install` once before `npm test`. (2026-12-11)
- Test files are plain scripts that print `ok`/`FAIL` lines, not `node --test`. `npm test` runs tests/all.mjs: every file in parallel, failures only, one total, exit 1 if any failed. Full output of one file: `node tests/<file>.mjs`. (2026-12-11, 16 files, about 6 s)
- Shared mock pieces are in tests/support/foundry.mjs (real escapeHTML from usedtp-logger/test-kit, `ownedBy`, `usersOf`). Do not write `escapeHTML: s => s` or `testUserPermission: () => true` in a new test. (2026-12-11)
- jump, walls, scenarios and teleport tests build their mock by slicing tests/movement.mjs's source and running it with AsyncFunction; anything that block needs from an import must be passed in as a parameter (escapeHTML is). (2026-12-11, 4 files failed until fixed)

## Messages to the GM (0.44.0)
- All player-to-GM traffic is in scripts/gm-messages.mjs: `sendToGM` (GM request "message"), `sendLog` (GM request "log", 4 KB cap), `notifyOwners` (query "flight-plan.notify", GM only). No module socket; module.json has no `socket`. (2026-12-11)
- `mayAct(msg, sender)` runs before every handler and fails closed. Default subject is `msg.tokenUuid`; exceptions are in its `SUBJECT` table (check cards, Compel cards by caster, actor uuids for hit, compelSpell, strike). A new message type must be in main.mjs `GM_MESSAGES` or features.mjs `featureMessages`, or it is refused; give it a SUBJECT line if it acts on anything other than its own token. tests/gm-messages.mjs checks every listed type. (2026-12-11)
- `from` on a message is set by the GM from Foundry's sender; senders don't add it. Handlers' old inline checks still treat a missing `from` as the active GM, which is now only true for local calls on the GM's own browser. (2026-12-11)
- The test kit's `env.query` switches `game.user` while a handler runs, so two requests in flight at once get the wrong sender in a test. Send one, await, then the next. (2026-12-11, tests/gm-messages.mjs)
- Tests catch what a player sends with `catchGMRequests(sent)` from tests/support/foundry.mjs, not by replacing `game.socket`. (2026-12-11)

## Speed (0.45.0)
- `renderPanel()` is coalesced: calls within 16 ms share one draw and return the same promise. Await it if a test needs the drawn bar. (2026-12-11, tests/run-ready.mjs)
- Counting open GM cards: use `waitingByToken(messages)` (one pass, Map uuid → count), not `waitingCount` per token in a loop. (2026-12-11)
- Clearing several flags on many tokens: `dropFlags(tokens, keys)` (features.mjs) writes one `updateEmbeddedDocuments` per scene with `-=key` paths; never `unsetFlag` in a loop. (2026-12-11)
- `litSquares` has a time budget (`LIT_BUDGET_MS` 250, param `timeBudget`); it prices nearest squares first and sets `.stopped` to the number skipped. Pass `timeBudget: -1` in a test to see the cut. (2026-12-11)
- Self-test and scenarios are dynamic imports in main.mjs; don't add a static import of selftest*.mjs or scenarios.mjs (a source test checks). (2026-12-11)
- Render-time guards use `log().guard(name, fn, { notify: false })`: logged, no toast. The `notify` option needs logger 1.9.0 (CI's LOGGER_API check enforces the minimum). (2026-12-11)
- scripts/diag.mjs must equal usedtp-logger templates/diag.mjs except MODULE_ID and TITLE (CI checks from logger minimum 1.9.0). It gets the logger from `UsedtpLogger.forModule`. Tests that stub `game.modules.get("usedtp-logger").api.register` import tests/support/logger.mjs, which bridges forModule to that stub and keeps the first logger. (2026-12-11, 11 tests failed until bridged)

## Layout (0.45.1)
- No static import cycles in scripts/: tests/cycles.mjs (part of `npm test`, so CI) prints the loop if one appears. Shared state goes in a leaf (plan-store.mjs, surface.mjs, hold-core.mjs `grappleOn`, teleport-core.mjs `castSource`); old import paths still re-export them. (2026-12-11, cycle was 13 files)
- Five `await import()` calls stay on purpose (approval to execute, planner, panel; extra to execute; cards to checks): each would close a cycle as a static import. (2026-12-11)
- tests/run.mjs is now tests/run-*.mjs, one file per area, sharing tests/support/run-env.mjs (mocks plus helpers used by more than one file). A helper used by one file stays in that file. (2026-12-11)
- goalSteps lives in scripts/selftest-goal-steps.mjs: `goalContext(t, h)` builds the shared helpers once, then four parts run in the old order (selftest-goals, -hinder, -allies, -views). Tests that count bar steps read all five bar self-test files. `setMaster` is in selftest-master.mjs. (2026-12-11)
- planner.mjs and panel.mjs are split into parts (0.45.2); the old files re-export every public name, so callers and tests import from them as before. A part never imports planner.mjs or panel.mjs (that closes a cycle). (2026-12-11, export lists compared before and after)
- Shared `let` state lives in the lowest part with a setter: `session` and `setSession` in planner-state.mjs (only planner.mjs sets it), `showRider`/`setShowRider` in panel-state.mjs. An imported `let` is read-only to the importer but stays live. (2026-12-11)
- `renderPanel` lives in panel-state.mjs and calls the draw that panel.mjs registers with `setDrawer(drawPanel)` at load; the bar's lower parts redraw through it without importing panel.mjs. (2026-12-11)
- Source checks in tests/run-*.mjs read a split file whole: `src("panel.mjs")` and `src("planner.mjs")` in tests/support/run-env.mjs join all parts. Add a new part to its PARTS list. (2026-12-11)
- Line numbers in the self-test "asserts:" comments for panel.mjs and planner.mjs predate the split; search by function name. (2026-12-11)

## Bugs found
- scripts/selftest.mjs scenario step: `throw` inside `finally` (eslint no-unsafe-finally). Fixed in 0.43.1: the cleanup error is thrown after the finally block. Source: usedtp-logger build lint baseline. (2026-12-11)
- scripts/selftest-movement.mjs and selftest-bar.mjs wrote table-rules `allowHouseRules` with `game.settings.set`, which skips every module's allow key, and passed `{ whisper: true }`. Fixed in 0.43.1 with `setMaster` (table-rules `api.setAllowed`) and `notice: "gm"`. Source: table-rules build, LEARNINGS. (2026-12-11)
- FP-1 (high): about 45 GM-side message handlers took the sender from the message's own `from` field and passed when it was missing; about 17 checked nothing (back, hit, aura, influence, command, direction, log and others). Any player could act on any token from the console. Fixed in 0.44.0 (gm-messages.mjs). Source: Foundry modules review. (2026-12-11)
- tests: 3 no-regex-spaces in test regexes (features.mjs, run.mjs), fixed by eslint --fix. (2026-12-11)
- FP-2: the bar counted waiting GM cards by scanning every chat message once per token, and redrew on every hook in a burst (a combat round fired dozens). Fixed in 0.45.0 (waitingByToken, coalesced renderPanel). Source: Foundry modules review. (2026-12-11)
- FP-4: combat end cleared each flag on each token with its own `unsetFlag`, one server round trip each. Fixed in 0.45.0 (dropFlags). Source: Foundry modules review. (2026-12-11)
- FP-8: main.mjs imported the self-test (about 9 files) and scenarios on every client at load, though only a GM running a test uses them. Fixed in 0.45.0 (dynamic import). Source: Foundry modules review. (2026-12-11)
- FP-9: a bug in the bar or card render toasted an error on every world update. Fixed in 0.45.0 (`notify: false`). Source: Foundry modules review. (2026-12-11)
- FP-3: lighting "Get away"/"Reach" squares priced every square in range with no limit; on a big map it froze the client. Fixed in 0.45.0 (time budget, nearest first). Source: Foundry modules review. (2026-12-11)
- report.mjs said "Report saved." when usedtp Logger was missing and nothing was saved (the old adapter answered "queued" and toasted). Fixed in 0.45.0. Source: adopting the logger adapter template. (2026-12-11)
