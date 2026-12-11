# Learnings for agents working on flight-plan

One line each: what happens, what to do, date, how checked. Shared usedtp facts (CI, test kit, logger API, v14 sockets) are in usedtp-logger docs/LEARNINGS.md; read that first.

## CI and tests (0.43.1)
- CI is the shared usedtp workflow, pinned by SHA in .github/workflows/check.yml (`uses` SHA and `ci-ref` must match the `usedtp-logger` devDependency SHA). Required status check name: "check / check". `npm install` once before `npm test`. (2026-12-11)
- Test files are plain scripts that print `ok`/`FAIL` lines, not `node --test`. `npm test` runs tests/all.mjs: every file in parallel, failures only, one total, exit 1 if any failed. Full output of one file: `node tests/<file>.mjs`. (2026-12-11, 16 files, about 6 s)
- Shared mock pieces are in tests/support/foundry.mjs (real escapeHTML from usedtp-logger/test-kit, `ownedBy`, `usersOf`). Do not write `escapeHTML: s => s` or `testUserPermission: () => true` in a new test. (2026-12-11)
- jump, walls, scenarios and teleport tests build their mock by slicing tests/movement.mjs's source and running it with AsyncFunction; anything that block needs from an import must be passed in as a parameter (escapeHTML is). (2026-12-11, 4 files failed until fixed)

## Bugs found
- scripts/selftest.mjs scenario step: `throw` inside `finally` (eslint no-unsafe-finally). Fixed in 0.43.1: the cleanup error is thrown after the finally block. Source: usedtp-logger build lint baseline. (2026-12-11)
- scripts/selftest-movement.mjs and selftest-bar.mjs wrote table-rules `allowHouseRules` with `game.settings.set`, which skips every module's allow key, and passed `{ whisper: true }`. Fixed in 0.43.1 with `setMaster` (table-rules `api.setAllowed`) and `notice: "gm"`. Source: table-rules build, LEARNINGS. (2026-12-11)
- tests: 3 no-regex-spaces in test regexes (features.mjs, run.mjs), fixed by eslint --fix. (2026-12-11)
