// The live step "Explore (18.6): Caltrops and Rope ... a Wand of Web stays out" (selftest-goals.mjs exploreUtilizeStep),
// run here on the real module code and real dnd5e 2024 data before it goes to a live run. It failed in the 0.76.0 run
// (2026-12-22) with "utilize Caltrops,Rope; control". Run: node --test --test-reporter=spec tests/explore-utilize-step.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { dnd5e2024 } from "usedtp-logger/test-kit";
import { flightWorld, GRID } from "./support/world.mjs";

const env = flightWorld();
env.dnd5eRolls();
env.spellPack(["Web"]);
const { exploreUtilizeStep } = await import("../scripts/selftest-goals.mjs");

/** A t as the logger's list form: place, then do, then each expect waited for; results kept. */
function liveT() {
  const t = {
    results: [],
    // A name dnd5e's equipment24 holds more than once (Caltrops, Rope): its PHB copy (an id starting "phb").
    async items(actor, pack, names) {
      const pick = n => { try { dnd5e2024("equipment", n); return {}; } catch (err) {
        const ids = [...String(err.message).matchAll(/consumable (\w+)/g)].map(m => m[1]);
        return { _id: ids.find(i => i.startsWith("phb")) ?? ids[0] };
      } };
      return names.map(n => env.item2024(actor, "equipment", n, { pick: pick(n) }));
    },
    async check(name, { place = [], do: actions = [], expect = [] }) {
      for (const [tok, col, row] of place) await tok.update({ x: col * GRID, y: row * GRID });
      for (const a of actions) await a();
      for (const [ok, what] of expect) {
        for (let i = 0; i < 50 && !ok(); i++) await new Promise(r => setImmediate(r));
        t.results.push([name, !!ok(), typeof what === "function" ? what() : what]);
      }
    }
  };
  return t;
}

test("the live Explore Utilize step passes on real dnd5e 2024 Caltrops, Rope, Wand of Web and a Goblin Warrior", async () => {
  globalThis.game.user = globalThis.game.users.get("gm");
  const scene = env.gridScene();
  const ft = env.mover(scene, { id: "ft", x: 2 * GRID, y: 2 * GRID, name: "Test Fighter", actor: { _id: "a-ft", name: "Test Fighter" } });
  const gt = env.mover(scene, { id: "gt", x: 12 * GRID, y: 8 * GRID, disposition: -1, owner: false, name: "Test Goblin", actor: { ...dnd5e2024("monsters", "Goblin Warrior"), _id: "a-gt" } });
  const t = liveT();
  await exploreUtilizeStep(t, { fighter: ft.actor, goblin: gt.actor, ft, gt });
  for (const [, ok, what] of t.results) assert.ok(ok, what);
  assert.equal(t.results.length, 6);
  assert.equal(Array.from(ft.actor.items).length, 0, "the gear is removed");
  assert.ok(!gt.actor.statuses.has("grappled"), "the goblin is let go");
});
