// The winged d20 button in the combat tracker's header (0.73.0). Run: node --test --test-reporter=spec tests/tracker-button.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { flightWorld } from "./support/world.mjs";

const env = flightWorld();
const B = await import("../scripts/tracker-button.mjs");
const { registerDismissSetting } = await import("../scripts/dismiss.mjs");
const { savePlan } = await import("../scripts/plan-store.mjs");

game.settings.register("flight-plan", "enabled", { scope: "world", config: true, type: Boolean, default: true });
registerDismissSetting();
B.registerBarButton();

/** A fight on the viewed scene: a player's 2024 Wolf and a GM's 2024 Goblin Warrior, the Goblin's turn. */
function fight({ started = true } = {}) {
  env.setUser("gm");
  env.setSetting("enabled", true);
  env.setSetting("barHidden", null);
  const scene = env.gridScene();
  const wolf = env.token(scene, env.actor2024("Wolf", { name: "Test Wolf", owners: ["p1"] }), { _id: "wolf", name: "Test Wolf" });
  const goblin = env.token(scene, env.actor2024("Goblin Warrior", { name: "Test Goblin" }), { _id: "goblin", name: "Test Goblin", x: 300 });
  const combat = env.combatOn(scene);
  combat.started = started;
  combat.join(wolf); combat.join(goblin);
  combat.turnOf(goblin);
  ui.combat.viewed = combat;
  return { scene, wolf, goblin, combat };
}

/** Foundry draws the tracker: every renderCombatTracker handler gets the app and its element. */
const render = combat => { const root = env.trackerHeader(); Hooks.callAll("renderCombatTracker", { viewed: combat }, root); return root; };

test("in a started combat the GM gets the winged d20 button in the tracker's header, pressed while the bar is open", () => {
  const { combat } = fight();
  const root = render(combat);
  const [button] = root.buttons();
  assert.ok(button, "a button in the header's right-hand controls");
  assert.match(button.html, /fp-winged-d20/, "it shows the winged d20");
  assert.equal(button.getAttribute("aria-pressed"), "true", "pressed: the bar is open");
  assert.equal(button.getAttribute("data-tooltip"), B.OPEN);
  assert.equal(button.disabled, false);
});

test("a second render of the tracker leaves one button, not two", () => {
  const { combat } = fight();
  const root = env.trackerHeader();
  Hooks.callAll("renderCombatTracker", { viewed: combat }, root);
  Hooks.callAll("renderCombatTracker", { viewed: combat }, root);
  assert.equal(root.buttons().length, 1);
});

test("pressing the button hides the bar, and pressing it again shows it", async () => {
  const { combat } = fight();
  const root = render(combat);
  await root.buttons()[0].click();
  assert.equal(game.settings.get("flight-plan", "barHidden")?.combatId, combat.id, "the bar is hidden in this combat");
  const again = render(combat);
  const [button] = again.buttons();
  assert.equal(button.getAttribute("aria-pressed"), "false", "not pressed while hidden");
  assert.equal(button.getAttribute("data-tooltip"), B.SHOW);
  await button.click();
  assert.equal(game.settings.get("flight-plan", "barHidden"), null, "the bar is shown again");
});

test("before combat starts the button is there but greyed, and says the bar opens when combat starts", async () => {
  const { combat } = fight({ started: false });
  const [button] = render(combat).buttons();
  assert.ok(button, "the button is visible");
  assert.equal(button.disabled, true);
  assert.equal(button.getAttribute("data-tooltip"), B.NOT_STARTED);
  assert.equal(await B.pressBarButton(), "none", "nothing to open yet");
});

test("no button for a combat on another scene, or with Flight Plan switched off", () => {
  const { combat } = fight();
  const other = env.scene({ name: "Elsewhere" });
  combat.scene = other;
  assert.equal(render(combat).buttons().length, 0, "combat on another scene");
  const second = fight();
  env.setSetting("enabled", false);
  assert.equal(render(second.combat).buttons().length, 0, "Flight Plan off");
});

test("a player with no creature in the fight gets a greyed button that says why", () => {
  const { combat, wolf } = fight();
  wolf.actor.ownership = {};
  env.setUser("player");
  const [button] = render(combat).buttons();
  env.setUser("gm");
  assert.equal(button.disabled, true);
  assert.equal(button.getAttribute("data-tooltip"), B.NO_ONE_PLAYER);
});

test("a player's button follows only their own bar: the GM hiding theirs or planning changes nothing for the player", async () => {
  const { combat, goblin } = fight();
  env.setUser("p1");
  const before = render(combat).buttons()[0].html;
  env.setUser("gm");
  await savePlan(goblin, [{ waypoints: [{ x: 400, y: 0 }] }], { goal: { id: "attack", label: "Attack" } });
  await B.pressBarButton();
  assert.equal(game.settings.get("flight-plan", "barHidden")?.combatId, combat.id, "the GM's own bar is hidden");
  // barHidden is a client setting: in the player's browser it is their own, still empty.
  env.setSetting("barHidden", null);
  env.setUser("p1");
  const after = render(combat).buttons()[0];
  env.setUser("gm");
  assert.equal(after.html, before, "the player's button is the same as before the GM planned and hid the bar");
  assert.doesNotMatch(after.html, /Attack|Goblin|Path planned|route/i, "nothing about the GM's creature or plan");
  assert.equal(after.getAttribute("aria-pressed"), "true", "the player's own bar is open");
});

test("after a bar draw, every tracker button on the page shows the bar as it is now", async () => {
  const { combat } = fight();
  const sidebar = render(combat), popout = render(combat);
  env.onPage(sidebar, popout);
  env.setSetting("barHidden", { combatId: combat.id, seen: [] });
  B.syncBarButtons();
  for (const b of [...sidebar.buttons(), ...popout.buttons()]) {
    assert.equal(b.getAttribute("aria-pressed"), "false");
    assert.equal(b.getAttribute("data-tooltip"), B.SHOW);
    assert.equal(b.getAttribute("aria-label"), B.SHOW, "a screen reader hears the new action too");
    assert.equal(b.classList.contains("fp-on"), false);
  }
  env.setSetting("enabled", false);
  B.syncBarButtons();
  assert.ok(sidebar.buttons()[0].hidden, "hidden while Flight Plan is off");
  env.setSetting("enabled", true);
  env.setSetting("barHidden", null);
  B.syncBarButtons();
  const [b] = sidebar.buttons();
  assert.equal(b.getAttribute("aria-label"), B.OPEN, "the label read out says what a press does now");
  assert.equal(b.hidden, false, "back when it is on again");
  assert.equal(b.getAttribute("aria-pressed"), "true");
  assert.equal(b.classList.contains("fp-on"), true);
});

test("the button goes last in Foundry's right-hand controls, or first in the tracker when the header has no controls", () => {
  const { combat } = fight();
  assert.equal(render(combat).buttons()[0].where, "beforeend", "after Foundry's own buttons");
  const bare = env.trackerHeader({ controls: false });
  Hooks.callAll("renderCombatTracker", { viewed: combat }, bare);
  assert.equal(bare.buttons()[0]?.where, "afterbegin", "at the top of the tracker");
});

test("a press is the button's alone: Foundry's tracker does not also act on the click", async () => {
  const { combat } = fight();
  const [button] = render(combat).buttons();
  await button.click();
  assert.equal(button.lastEvent.prevented, true, "default action stopped");
  assert.equal(button.lastEvent.stopped, true, "the tracker's own click handler does not see it");
});

test("the icon is hidden from screen readers, which read the button's label instead", () => {
  const { combat } = fight();
  const [button] = render(combat).buttons();
  assert.match(button.html, /<svg[^>]* aria-hidden="true"/);
  assert.equal(button.getAttribute("aria-label"), B.OPEN);
});

test("a press says what it did, and does nothing with Flight Plan switched off", async () => {
  fight();
  assert.equal(await B.pressBarButton(), "hidden");
  assert.equal(await B.pressBarButton(), "shown");
  env.setSetting("enabled", false);
  assert.equal(await B.pressBarButton(), "none");
  assert.equal(game.settings.get("flight-plan", "barHidden"), null, "the bar setting is left alone");
});

test("each bar draw brings the tracker's buttons up to date", async () => {
  const { combat } = fight();
  const { renderPanel } = await import("../scripts/panel-state.mjs");
  const root = render(combat);
  env.onPage(root);
  env.setSetting("enabled", false);
  await renderPanel();
  assert.equal(root.buttons()[0].hidden, true, "the draw with Flight Plan off hid the button");
});

test("the creature picker lists no one with no combat running", async () => {
  const { pickerEntries } = await import("../scripts/panel-state.mjs");
  fight({ started: false });
  assert.deepEqual(pickerEntries(), [], "a combat that has not started is no fight yet");
});

test("a fault in the button is logged without a notice on every tracker draw or bar draw", async () => {
  const { combat } = fight();
  const { renderPanel } = await import("../scripts/panel-state.mjs");
  const broken = { querySelector() { throw new Error("tracker element gone"); }, querySelectorAll() { throw new Error("tracker element gone"); } };
  env.onPage(broken);
  const notes = env.notes.length;
  Hooks.callAll("renderCombatTracker", { viewed: combat }, broken);
  await renderPanel();
  assert.deepEqual(env.errors().filter(([, m]) => m === "tracker element gone").map(([l]) => l), ["tracker bar button", "bar button"], "both faults logged");
  assert.deepEqual(env.notes.slice(notes).filter(n => n.type === "error"), [], "no error notice");
});
