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

## Bugs found
- scripts/selftest.mjs scenario step: `throw` inside `finally` (eslint no-unsafe-finally). Fixed in 0.43.1: the cleanup error is thrown after the finally block. Source: usedtp-logger build lint baseline. (2026-12-11)
- scripts/selftest-movement.mjs and selftest-bar.mjs wrote table-rules `allowHouseRules` with `game.settings.set`, which skips every module's allow key, and passed `{ whisper: true }`. Fixed in 0.43.1 with `setMaster` (table-rules `api.setAllowed`) and `notice: "gm"`. Source: table-rules build, LEARNINGS. (2026-12-11)
- FP-1 (high): about 45 GM-side message handlers took the sender from the message's own `from` field and passed when it was missing; about 17 checked nothing (back, hit, aura, influence, command, direction, log and others). Any player could act on any token from the console. Fixed in 0.44.0 (gm-messages.mjs). Source: Foundry modules review. (2026-12-11)
- tests: 3 no-regex-spaces in test regexes (features.mjs, run.mjs), fixed by eslint --fix. (2026-12-11)
