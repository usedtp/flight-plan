// The live object step run as a usedtp Logger dry run runs it: only the branch copy's dryRunSetup wiring, not main.mjs.
// Mick's one-check dry run of 6f128a1 failed here with "timed out waiting for the Hit or Miss card" (2026-12-22).
// Run: node --test --test-reporter=spec tests/items-dryrun.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { dnd5e2024 } from "usedtp-logger/test-kit";
import { flightWorld, GRID } from "./support/world.mjs";

const env = flightWorld();
env.dnd5eRolls({ bonus: 5, damage: 7 });
const { dryRunSetup } = await import("../scripts/selftest.mjs");
const { objectStep } = await import("../scripts/selftest-items.mjs");

/** A t as the logger's: each expect waited for; until fails with the logger's words. */
function liveT() {
  const t = {
    results: [],
    async find2024(documentName, name) { return new globalThis.Item(dnd5e2024(documentName === "Item" ? "equipment" : "monsters", name)); },
    async until(fn, message) {
      for (let i = 0; i < 50 && !fn(); i++) await new Promise(r => setImmediate(r));
      if (!fn()) throw new Error(`timed out waiting for ${typeof message === "function" ? message() : message}`);
    },
    async check(name, { do: actions, expect }) {
      try {
        for (const a of actions) await a();
        for (const [ok, what] of expect) {
          for (let i = 0; i < 50 && !ok(); i++) await new Promise(r => setImmediate(r));
          t.results.push([name, !!ok(), typeof what === "function" ? what() : what]);
        }
      } catch (err) { t.results.push([name, false, err.message]); }
    }
  };
  return t;
}

test("in a dry run, the branch copy judges the attack at the object: the Hit card comes and the damage comes off", async () => {
  globalThis.game.user = globalThis.game.users.get("gm");
  const { cleanup } = await dryRunSetup();
  try {
    const scene = env.gridScene();
    const combat = env.combatOn(scene);
    const ft = env.mover(scene, { id: "ft", x: 2 * GRID, y: 2 * GRID, name: "Test Fighter", actor: { _id: "a-ft", name: "Test Fighter" } });
    combat.join(ft);
    combat.turnOf(ft);
    const t = liveT();
    await objectStep(t, { fighter: ft.actor, ft, SQ: GRID });
    for (const [name, ok, what] of t.results) assert.ok(ok, `${name}: ${what}`);
    assert.equal(t.results.length, 3);
  } finally { cleanup(); delete globalThis.flightPlanDryRunHooks; }
});
