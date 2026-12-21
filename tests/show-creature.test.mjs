// B94: the bar's name opens the creature's sheet and shows its token (0.49.0).
// Run: node --test --test-reporter=spec tests/show-creature.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { flightWorld } from "./support/world.mjs";

const env = flightWorld();
const { showCreature } = await import("../scripts/panel-wire.mjs");

test("clicking the name opens the sheet, centres on the token and pings it (the GM's ping on the GM's screen only, 0.71.0)", async () => {
  const scene = env.gridScene();
  const local = [];
  canvas.controls = { drawPing: p => { local.push(p); } }; // KIT-GAP: canvas.controls.drawPing, this screen's own ping
  const t = env.mover(scene, { id: "fighter", x: 200, y: 300 });
  let opened = 0;
  t.actor.sheet = { render: force => { opened += force ? 1 : 0; } };
  await showCreature("fighter");
  assert.equal(opened, 1, "sheet rendered");
  assert.deepEqual(canvas.pans, [{ x: t.object.center.x, y: t.object.center.y }]);
  assert.deepEqual(canvas.pings, [], "no ping sent to players");
  assert.deepEqual(local, [t.object.center]);
});

test("a token with no placeable on the canvas still opens its sheet, with no pan", async () => {
  const scene = env.gridScene();
  const t = env.mover(scene, { id: "scout" });
  let opened = 0;
  t.actor.sheet = { render: () => { opened++; } };
  Object.defineProperty(t, "object", { get: () => null, configurable: true });
  await showCreature("scout");
  assert.equal(opened, 1);
  assert.deepEqual(canvas.pans, []);
});

test("an id that is not on the scene does nothing", async () => {
  env.gridScene();
  await showCreature("nobody");
  assert.deepEqual(canvas.pans, []);
  assert.deepEqual(canvas.pings, []);
});

test("the bar name click on a hidden token pings this screen only (05 26.3)", async () => {
  const scene = env.gridScene();
  const t = env.mover(scene, { id: "ghost", x: 100, y: 100, hidden: true, owner: false });
  t.actor.sheet = { render() {} };
  const local = [];
  canvas.controls = { drawPing: p => { local.push(p); } };
  await showCreature("ghost");
  assert.deepEqual(canvas.pings, []);
  assert.deepEqual(local, [t.object.center]);
});
