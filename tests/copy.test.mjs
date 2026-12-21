// 0.69.3: in a usedtp Logger dry run two copies of Flight Plan are loaded; only the acting copy's writing hooks run,
// while hooks that only redraw run in both. Mick's dry run of 0.69.2 had each effect deleted or created twice and a
// stray "Reactive Strike available" card from the installed copy, which could not see the branch copy's move.
// Run: node --test --test-reporter=spec tests/copy.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { dnd5e2024 } from "usedtp-logger/test-kit";
import { flightWorld, MODULE } from "./support/world.mjs";

const env = flightWorld();
const C = await import("../scripts/copy.mjs");
const { registerFeatureHooks, registerFeatureSettings } = await import("../scripts/features.mjs");
const WATCHED = ["renderCombatTracker", "renderTokenHUD", "updateToken", "updateWall", "createActiveEffect", "deleteActiveEffect",
  "createItem", "updateItem", "deleteItem", "updateCombatant", "dnd5e.teleport", "preCreateActiveEffect", "preUpdateActor"];
const before = Object.fromEntries(WATCHED.map(n => [n, env.hookCount(n)]));
let redraws = 0;
registerFeatureHooks(() => { redraws++; });
const added = Object.fromEntries(WATCHED.map(n => [n, env.hookCount(n) - before[n]]));

const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
const guardActor = () => env.mover(env.gridScene(), { id: `g${Math.random().toString(36).slice(2, 8)}`, owner: false, actor: dnd5e2024("monsters", "Guard") }).actor;

test("with no dry run this copy acts; while another copy's dry run runs it doesn't; after it, it acts again", () => {
  assert.equal(C.acting(), true);
  globalThis.flightPlanActingCopy = Symbol("another copy");
  try { assert.equal(C.acting(), false); } finally { delete globalThis.flightPlanActingCopy; }
  assert.equal(C.acting(), true);
});

test("a writing hook runs only in the acting copy; a redraw hook runs in both", async () => {
  const actor = guardActor();
  await actor.setFlag(MODULE, "dawnUsed", ["luck-blade"]);
  globalThis.flightPlanActingCopy = Symbol("another copy");
  try {
    const before = redraws;
    Hooks.callAll("dnd5e.restCompleted", actor, { newDay: true }, {});
    Hooks.callAll("updateCombatant", {}, {}, {}, "gm");
    await settle();
    assert.deepEqual(actor.getFlag(MODULE, "dawnUsed"), ["luck-blade"], "the other copy clears it, not this one");
    assert.equal(redraws, before + 1, "the bar still redraws");
  } finally { delete globalThis.flightPlanActingCopy; }
  Hooks.callAll("dnd5e.restCompleted", actor, { newDay: true }, {});
  await settle();
  assert.equal(actor.getFlag(MODULE, "dawnUsed"), undefined, "control: acting, it clears");
});

test("every hook the bar redraws on, and each that must answer at once, is still registered", () => {
  // Counts per hook: the bar's redraws (REDRAW) and the at-once hooks (only), with the writing hooks on the same names.
  assert.deepEqual(added, {
    renderCombatTracker: 3, renderTokenHUD: 1, updateToken: 2, updateWall: 1, createActiveEffect: 7, deleteActiveEffect: 5,
    createItem: 2, updateItem: 1, deleteItem: 1, updateCombatant: 1, "dnd5e.teleport": 1, preCreateActiveEffect: 1, preUpdateActor: 1
  });
});

test("Self-test: run every part next time is in the GM's settings window, off until ticked", () => {
  registerFeatureSettings();
  const def = env.settingDefs.get(`${MODULE}.selfTestEveryPart`) ?? env.settingDefs.get("selfTestEveryPart");
  assert.equal(def.config, true);
  assert.equal(def.default, false);
  assert.equal(def.scope, "world");
});

// Last: a copy that ran a dry run never acts again in this process.
test("the dry run copy acts while it runs; its stop hands back", () => {
  const stop = C.startDryRun();
  assert.equal(C.acting(), true);
  stop();
  assert.equal(globalThis.flightPlanActingCopy, undefined);
  assert.equal(C.acting(), false, "a copy loaded for a dry run never acts once it is over");
});
