// The live self-test's turnOf (selftest.mjs turnStarter), run on real 2024 data. Run alone in a one-step dry run, the
// familiar sight step found it already the fighter's turn and waited on the world's own combat, which the tracker showed.
// Run: node --test --test-reporter=spec tests/turn-start-step.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { dnd5e2024 } from "usedtp-logger/test-kit";
import { flightWorld } from "./support/world.mjs";

const env = flightWorld();
const { turnStarter } = await import("../scripts/selftest.mjs");

/** The sandbox combat on the fighter's turn, and the world's own combat on another scene, which the tracker shows. */
function world() {
  const scene = env.gridScene();
  const ft = env.mover(scene, { id: "fighter", name: "Test Fighter", actor: { ...dnd5e2024("monsters", "Guard"), _id: "a-fighter" } });
  const gt = env.mover(scene, { id: "goblin", x: 300, owner: false, actor: { ...dnd5e2024("monsters", "Goblin Warrior"), _id: "a-goblin" } });
  const combat = env.combatOn(scene);
  combat.join(ft); combat.join(gt); combat.turnOf(ft);
  combat.turns = Array.from(combat.combatants);
  const theirs = new globalThis.Combat({ _id: "c-world", active: true, started: true, round: 3, turn: 0, scene: "elsewhere" });
  game.combats.set(theirs.id, theirs);
  env.trackerShows(theirs);
  const view = () => { if (game.combat?.id !== combat.id) ui.combat.initialize({ combat, render: false }); };
  // The logger's t.until, with no waiting: the state is either there or the step fails with its message.
  const t = { until: async (fn, message) => { if (!fn()) throw new Error(`timed out waiting for ${typeof message === "function" ? message() : message}`); } };
  return { ft, combat, view, t };
}

test("turnOf on the fighter's turn already, with the tracker on the world's own combat, waits on the sandbox combat", async () => {
  const { ft, combat, view, t } = world();
  assert.notEqual(game.combat.id, combat.id, "the tracker shows the world's combat at the start");
  await turnStarter({ t, combat, view })(ft);
  assert.equal(game.combat.id, combat.id, "the tracker is back on the sandbox combat");
  assert.equal(game.combat.combatant.tokenId, ft.id);
});
