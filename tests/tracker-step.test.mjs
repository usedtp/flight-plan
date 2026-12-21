// The live self-test step for the combat tracker's bar button (0.73.0), run with the live kit's t as far as it uses it.
// Run: node --test --test-reporter=spec tests/tracker-step.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { flightWorld } from "./support/world.mjs";

const env = flightWorld();
const B = await import("../scripts/tracker-button.mjs");
const { registerDismissSetting } = await import("../scripts/dismiss.mjs");
const { trackerButtonStep } = await import("../scripts/selftest-bar.mjs");

game.settings.register("flight-plan", "enabled", { scope: "world", config: true, type: Boolean, default: true });
game.settings.register("flight-plan", "panelPos", { scope: "client", config: false, type: Object, default: null });
registerDismissSetting();
B.registerBarButton(); // as main.mjs does at init

class NotRun extends Error {}
/** The live kit's t: check runs each action, then each expectation; until polls in short event-loop waits. */
function liveT() {
  const t = { results: [], notRun: reason => { throw new NotRun(reason); } };
  t.until = async (fn, message) => {
    for (let i = 0; i < 20; i++) {
      const v = fn();
      if (v) return v;
      await new Promise(r => setTimeout(r, 5));
    }
    throw new Error(`timed out: ${message}`);
  };
  t.check = async (name, { do: actions, expect }) => {
    t.name = name;
    const results = [];
    try {
      for (const act of actions) results.push(await act(results));
    } catch (err) {
      if (err instanceof NotRun) { t.notRunReason = err.message; return; }
      throw err;
    }
    // Like the live kit, each expectation is waited for, never read once.
    for (const [fn, message] of expect) {
      const ok = await t.until(() => fn(results), "").then(() => true, () => false);
      t.results.push([ok, typeof message === "function" ? message(results) : message]);
    }
  };
  return t;
}

function fight() {
  env.setUser("gm");
  env.setSetting("enabled", true);
  const scene = env.gridScene();
  const wolf = env.token(scene, env.actor2024("Wolf", { name: "Test Wolf", owners: ["p1"] }), { _id: "wolf", name: "Test Wolf" });
  const combat = env.combatOn(scene);
  combat.join(wolf); combat.turnOf(wolf);
  ui.combat.viewed = combat;
  const root = env.trackerHeader();
  B.addBarButton({ viewed: combat }, root);
  env.livePage(root);
  return { combat, root };
}

test("the live step presses the tracker button twice: the bar goes, then comes back, and every check passes", async () => {
  const { combat } = fight();
  env.setSetting("barHidden", { combatId: "an earlier fight", seen: [] });
  const t = liveT();
  await trackerButtonStep(t, { view() {} });
  assert.equal(t.notRunReason, undefined, "the step ran");
  assert.deepEqual(t.results.filter(([ok]) => !ok), [], "no failed check");
  assert.equal(t.results.length, 5);
  assert.deepEqual(game.settings.get("flight-plan", "barHidden"), { combatId: "an earlier fight", seen: [] }, "the bar setting is put back as it was");
  assert.ok(combat.started);
  assert.equal(ui.sidebar.tabGroups.primary, "chat", "the sidebar goes back to the tab it was on");
});

test("0.75.1: with the sidebar collapsed on another tab, the step shows the combat tab before it measures the icon", async () => {
  fight();
  env.setSetting("barHidden", null);
  ui.sidebar.changeTab("chat", "primary");
  ui.sidebar.collapse();
  const t = liveT();
  await trackerButtonStep(t, { view() {} });
  assert.deepEqual(t.results.filter(([ok]) => !ok), [], "no failed check");
  assert.equal(ui.sidebar.tabGroups.primary, "chat", "back on Chat");
  assert.equal(ui.sidebar.expanded, false, "collapsed again");
});

test("with Flight Plan switched off the step is recorded as not run, never as passed", async () => {
  fight();
  env.setSetting("enabled", false);
  const t = liveT();
  await trackerButtonStep(t, { view() {} });
  assert.match(t.notRunReason ?? "", /switched off/);
  assert.equal(t.results.length, 0);
});
