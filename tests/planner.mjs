// Smoke test for the click planner with mocked DOM and PIXI. Run: node tests/planner.mjs
import assert from "node:assert/strict";
const L = {};
globalThis.window = { addEventListener: (t, f) => (L[t] ??= []).push(f), removeEventListener: (t, f) => { L[t] = (L[t] ?? []).filter(x => x !== f); } };
globalThis.document = { addEventListener() {}, removeEventListener() {} };
class G { clear() {} lineStyle() {} moveTo() {} lineTo() {} beginFill() {} endFill() {} drawCircle() {} }
class C { children = []; addChild(c) { this.children.push(c); } removeChildren() { const c = this.children; this.children = []; return c; } }
class TS { constructor(o) { Object.assign(this, o); } clone() { return new TS(this); } }
class Tx { constructor(t) { this.text = t; this.anchor = { set() {} }; this.position = { set() {} }; } destroy() {} }
globalThis.PIXI = { Graphics: G, Container: C, TextStyle: TS, Text: Tx };
const view = { style: {} };
const flags = {};
globalThis.foundry = { utils: { deepClone: o => structuredClone(o), randomID: () => "x", escapeHTML: s => s } };
globalThis.CONFIG = { DND5E: { movementTypes: { walk: {} } }, Token: { movement: { actions: {} } } };
globalThis.ui = { notifications: { info() {}, warn() {}, error() {} } };
globalThis.game = { user: { id: "p", isGM: false }, combat: null, settings: { get: () => false }, users: { activeGM: null } };
const t = {
  id: "t", uuid: "T", width: 1, height: 1, elevation: 0, movementAction: "walk", _source: { x: 0, y: 0, elevation: 0, width: 1, height: 1, shape: 0 },
  movementHistory: [], actor: { system: { attributes: { movement: { speeds: { walk: 30 } } } } },
  getFlag: (m, k) => flags[k], setFlag: async (m, k, v) => { flags[k] = v; }, unsetFlag: async (m, k) => { delete flags[k]; },
  getCompleteMovementPath: p => p.map((w, i) => ({ ...w, intermediate: false })),
  object: {
    getSnappedPosition: p => ({ x: Math.round(p.x / 100) * 100, y: Math.round(p.y / 100) * 100 }),
    constrainMovementPath: s => [s, false],
    measureMovementPath: s => ({ waypoints: s.map((w, i) => ({ cost: i * 5 })) })
  }
};
Object.defineProperty(globalThis, "navigator", { value: { platform: "MacIntel", userAgent: "Mac" }, configurable: true });
globalThis.canvas = { ready: true, app: { view }, grid: { size: 100 }, interface: new C(), canvasCoordinatesFromClient: p => p };
const P = await import("../scripts/planner.mjs");
const click = (x, y, button = 0, extra = {}) => {
  const ev = { target: view, clientX: x, clientY: y, button, pointerType: "mouse", ...extra, stopPropagation() { this.stopped = true; }, preventDefault() {} };
  L.pointerdown.forEach(f => f(ev)); L.pointerup.forEach(f => f(ev)); return ev;
};
let changes = 0;
P.startPlanning(t, () => changes++);
const ev = click(350, 50);
assert.ok(ev.stopped, "left click is kept from Foundry");
click(350, 350);
assert.deepEqual(P.session.legs[0].waypoints.map(w => [w.x, w.y]), [[300, 0], [300, 300]]);
click(10, 10, 2); // right-click removes last
assert.equal(P.session.legs[0].waypoints.length, 1);
click(350, 350); click(10, 10, 0, { ctrlKey: true }); // Mac Ctrl+click removes
assert.equal(P.session.legs[0].waypoints.length, 1, "Ctrl+click on Mac removes the last point");
// trackpad tap with a small wobble still counts as a click
{ const ev = { target: view, clientX: 350, clientY: 350, button: 0, pointerType: "mouse", stopPropagation() {}, preventDefault() {} };
  L.pointerdown.forEach(f => f(ev)); L.pointerup.forEach(f => f({ ...ev, clientX: 357, clientY: 354 })); }
assert.equal(P.session.legs[0].waypoints.length, 2, "tap with wobble adds a point");
P.undoPoint();
P.newLeg(); click(650, 50);
assert.equal(P.session.legs.length, 2);
assert.equal(P.summary().preview[0].cost, 5);
await P.stopPlanning(true);
assert.deepEqual(flags.plan.legs.map(l => l.waypoints.map(w => [w.x, w.y])), [[[300, 0]], [[600, 0]]]);
assert.equal(L.pointerdown.length, 0, "listeners removed");
// Picking a teleport draws its range circle at once, before any click.
{
  let circles = 0;
  G.prototype.drawCircle = () => circles++;
  canvas.grid.distance = 5;
  game.settings.get = (m, k) => (k === "teleport" ? true : false);
  t.name = "Test Fighter";
  t.parent = { tokens: [] };
  t.actor.items = [{ name: "Cloud's Jaunt", type: "feat" }];
  delete flags.plan; // a saved plan would draw its own point markers
  P.startPlanning(t, () => {});
  const [choice] = P.teleportChoices(t);
  assert.ok(choice, "the creature has a teleport to pick");
  circles = 0;
  P.setAction(choice[0]);
  assert.equal(circles, 1, "range circle drawn when the teleport is picked");
  circles = 0;
  P.setAction("walk");
  assert.equal(circles, 0, "no circle for walking");
  await P.stopPlanning(false);
}
console.log("planner smoke test passed");
