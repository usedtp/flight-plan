// explore.mjs and goal-scene.mjs lines the nightly break check found untested, checked on real dnd5e 2024 creatures.
// Run: node --test --test-reporter=spec tests/explore-scene-lines.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { flightWorld, GRID, MODULE } from "./support/world.mjs";

const env = flightWorld();
const { onUrgeMessage, registerExploreButtons } = await import("../scripts/explore.mjs");
const { gmOnly, handlers } = await import("../scripts/cards.mjs");
const { summaryFor } = await import("../scripts/goal-scene.mjs");
registerExploreButtons(gmOnly);

/** A 2024 Guard urging a 2024 Goblin Warrior, on a fresh scene, as the GM. */
function pairOf() {
  globalThis.game.user = globalThis.game.users.get("gm");
  const scene = env.gridScene();
  const roller = env.token(scene, env.actor2024("Guard", { name: "Test Guard", owners: ["p1"] }), { _id: "guard", name: "Test Guard", x: 2 * GRID, y: 2 * GRID });
  const target = env.token(scene, env.actor2024("Goblin Warrior", { name: "Test Goblin" }), { _id: "gob", name: "Test Goblin", x: 3 * GRID, y: 2 * GRID, disposition: -1 });
  return { roller, target };
}

test("Influence: the GM's Allow anyway clears only this roller's wait, marks the card and logs the override", async () => {
  const { roller, target } = pairOf();
  await target.actor.setFlag(MODULE, "urgedBy", { [roller.id]: 86400, other: 3600 });
  const card = await onUrgeMessage({ type: "urge", tokenUuid: roller.uuid, targetId: target.id, how: "persuade", from: "gm" });
  assert.match(card.content, /data-action="fp-urge-clear"\s+data-fp-gm="1"/, "a failed try: the GM, and only the GM, can clear the wait");
  await env.flushLog();
  await handlers["fp-urge-clear"](card);
  assert.deepEqual(target.actor.flags[MODULE].urgedBy, { other: 3600 }, "the other roller still waits");
  assert.match(globalThis.game.messages.get(card.id).content, /GM: allowed\. They may try again\./);
  const logged = await env.flushLog();
  assert.ok(logged.some(e => e.event === "override" && e.data?.what === "Influence wait cleared"), `log: ${JSON.stringify(logged.map(e => e.event))}`);
});

test("the Allies step for spells you choose who is affected: off with no setting, off without house rules, on with both", () => {
  const { roller } = pairOf();
  const undo = env.strictSettings();
  try { assert.equal(summaryFor(roller).choiceAllies, false, "settings not registered (Foundry throws): off"); } finally { undo(); }
  for (const key of ["choiceAllies", "homebrew"]) globalThis.game.settings.register(MODULE, key, { scope: "world", config: false, type: Boolean, default: false });
  env.setSetting("choiceAllies", true);
  assert.equal(summaryFor(roller).choiceAllies, false, "house rules off: off");
  env.setSetting("homebrew", true);
  assert.equal(summaryFor(roller).choiceAllies, true);
});
