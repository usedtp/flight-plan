// The live steps of 0.76.0 (selftest-items.mjs wandStep and objectStep), run here on the real module code and real dnd5e
// 2024 data before they go to a live run. Run: node --test --test-reporter=spec tests/items-steps.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { dnd5e2024 } from "usedtp-logger/test-kit";
import { flightWorld, GRID } from "./support/world.mjs";

const env = flightWorld();
const { itemsSteps } = await import("../scripts/selftest-items.mjs");
const OB = await import("../scripts/objects.mjs");
const { setLocalHandler } = await import("../scripts/gm-messages.mjs");
env.spellPack(["Web"], { loaded: false });
env.dnd5eRolls({ bonus: 5, damage: 7 });
globalThis.CONFIG.Dice ??= {};

/** A t that runs the step's do and expect lists as the logger does, waiting for each expect, and keeps what each said. */
function liveT() {
  const t = {
    results: [],
    async find2024(documentName, name) { const pack = documentName === "Item" ? "equipment" : "monsters"; return new globalThis.Item(dnd5e2024(pack, name)); },
    async until(fn, message) {
      for (let i = 0; i < 50 && !fn(); i++) await new Promise(r => setImmediate(r));
      if (!fn()) throw new Error(typeof message === "function" ? message() : message);
    },
    async check(name, { do: actions, expect }) {
      for (const a of actions) await a();
      for (const [ok, what] of expect) {
        for (let i = 0; i < 50 && !ok(); i++) await new Promise(r => setImmediate(r));
        t.results.push([name, !!ok(), typeof what === "function" ? what() : what]);
      }
    }
  };
  return t;
}

test("the live Wand of Web and object steps pass on real dnd5e 2024 data, the spell first read as an index entry", async () => {
  OB.registerObjectHooks();
  setLocalHandler(msg => (msg.type === "objectAttack" ? OB.onObjectAttack(msg) : msg.type === "objectDamage" ? OB.onObjectDamage(msg) : null));
  const scene = env.gridScene();
  const combat = env.combatOn(scene);
  const ft = env.mover(scene, { id: "ft", x: 2 * GRID, y: 2 * GRID, name: "Test Fighter", actor: { _id: "a-ft", name: "Test Fighter" } });
  combat.join(ft);
  combat.turnOf(ft);
  globalThis.game.user = globalThis.game.users.get("gm");
  const t = liveT();
  try {
    await itemsSteps(t, { fighter: ft.actor, ft, SQ: GRID });
  } finally { setLocalHandler(null); }
  for (const [name, ok, what] of t.results) assert.ok(ok, `${name}: ${what}`);
  assert.equal(t.results.length, 5);
  assert.equal(Array.from(scene.tiles).length, 0, "the door tile is removed");
  assert.equal(Array.from(ft.actor.items).length, 0, "the wand and the sword are removed");
});
