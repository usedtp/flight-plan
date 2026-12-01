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
// 17g: How row, Opportunity Attack warning, Avoid row (0.25.0).
{
  const AVM = await import("../scripts/avoid.mjs");
  globalThis.CONST = { GRID_TYPES: { GRIDLESS: 0 } };
  Object.assign(canvas.grid, { type: 1, distance: 5,
    getCenterPoint: o => ({ x: o.j * 100 + 50, y: o.i * 100 + 50 }),
    measurePath: ([a, b]) => ({ distance: Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) / 100 * 5 }) });
  game.settings.get = () => false; // teleports off: the How row has no teleport
  t.disposition = 1;
  t.actor.items = [];
  const gob = {
    id: "g", name: "Test Goblin", disposition: -1, hidden: false, width: 1, height: 1, object: { isVisible: true },
    _source: { x: 100, y: 0, elevation: 0, width: 1, height: 1, shape: 0 }, getFlag: () => undefined,
    actor: { type: "npc", statuses: new Set(), system: { attributes: { hp: { value: 7 } } }, items: [{ type: "weapon", name: "Glaive", system: { range: { reach: 10 } } }] }
  };
  t.parent = { tokens: [t, gob] };
  gob.parent = t.parent;
  const names = () => P.oaWarning().names;
  delete flags.plan;

  // Player, enemy next to the start: leaving 5 ft provokes, marked at the start point.
  P.startPlanning(t, () => {});
  click(50, 350); // (0, 300): 15 ft from the goblin
  assert.deepEqual(names(), ["Test Goblin"], `player warning: ${JSON.stringify(P.summary().preview)}`);
  assert.equal(P.oaWarning().text, "This path provokes an Opportunity Attack: Test Goblin.");
  assert.deepEqual(P.summary().preview[0].oa, [{ index: 0, names: ["Test Goblin"] }], "the point is marked");
  // A path that stays within 5 ft: no warning (the same field, nothing happened).
  P.undoPoint(); click(50, 150); // (0, 100): diagonal to the goblin, 5 ft
  assert.deepEqual(names(), [], "staying in reach provokes nothing");
  P.undoPoint(); click(50, 350);

  // Avoid row: Disengage removes the warning; picking it again brings it back. Nothing is spent.
  assert.deepEqual(AVM.avoidFor(t).map(a => a.id), ["disengage"], "a plain fighter can only Disengage");
  // dnd5e 6.1.2 Monk: activities on "Monk's Focus"; Flurry of Blows must not match.
  t.actor.items = [{ name: "Monk's Focus", type: "feat", system: { activities: [{ name: "Flurry of Blows" }, { name: "Patient Defense (Focus Point)" }, { name: "Step of the Wind" }] } }];
  assert.deepEqual(AVM.avoidFor(t).map(a => a.id), ["disengage", "patient", "wind"], "Monk's Focus activities");
  t.actor.items = [];
  P.setAvoid("disengage");
  assert.deepEqual(names(), [], "Disengage picked: no warning");
  assert.equal(P.oaWarning().why, "Disengage");
  assert.equal(t.getFlag("flight-plan", "ledger"), undefined, "the module did not Disengage for them");
  P.setAvoid("disengage");
  assert.deepEqual(names(), ["Test Goblin"], "unpicked: warning back");
  P.setAvoid("cunning");
  assert.equal(P.session.avoid, null, "an option the creature does not have is ignored");

  // Player assumes 5 ft: the goblin 10 ft away with a Glaive gives no warning. The GM sees its real reach.
  gob._source.x = 200;
  P.refreshPlanner();
  assert.deepEqual(names(), [], "player: 10 ft away is out of an assumed 5 ft reach");
  game.user.isGM = true;
  P.refreshPlanner();
  assert.deepEqual(names(), ["Test Goblin"], "GM: real 10 ft reach");
  // Only enemies the player can see.
  gob._source.x = 100; gob.object.isVisible = false;
  P.refreshPlanner();
  assert.deepEqual(names(), ["Test Goblin"], "GM sees an enemy the player cannot");
  game.user.isGM = false;
  P.refreshPlanner();
  assert.deepEqual(names(), [], "player: an enemy they cannot see gives no warning");
  gob.object.isVisible = true;
  P.refreshPlanner();
  assert.deepEqual(names(), ["Test Goblin"]);

  // The pick and the note are saved with the plan and come back when planning again.
  P.setAvoid("disengage");
  P.setNote(" over the table ");
  await P.stopPlanning(true);
  assert.deepEqual(flags.plan.avoid, { id: "disengage", label: "Disengage", cost: "Action", kind: "disengage" }, JSON.stringify(flags.plan));
  assert.equal(flags.plan.note, "over the table");
  P.startPlanning(t, () => {});
  assert.equal(P.session.avoid?.id, "disengage", "pick restored");
  assert.equal(P.session.note, "over the table", "note restored");
  await P.stopPlanning(false);

  // Teleporting never provokes; Flyby: flying out of reach provokes nothing, walking out does (GM moving an NPC, 17g.5).
  const from = { x: 0, y: 0, elevation: 0 };
  assert.deepEqual(AVM.pathOAs(t, [from, { x: 0, y: 300, elevation: 0, action: "blink" }], 1, { gm: false }).list, [], "teleport");
  assert.deepEqual(AVM.pathOAs(t, [from, { x: 0, y: 300, elevation: 0, action: "walk" }], 1, { gm: false }).list.map(o => o.names), [["Test Goblin"]], "walk");
  gob.actor.items.push({ type: "feat", name: "Flyby" });
  const g0 = { x: 100, y: 0, elevation: 0 };
  assert.deepEqual(AVM.pathOAs(gob, [g0, { x: 100, y: 300, elevation: 0, action: "fly" }], 1, { gm: true }).list, [], "Flyby flying out");
  assert.deepEqual(AVM.pathOAs(gob, [g0, { x: 100, y: 300, elevation: 0, action: "walk" }], 1, { gm: true }).list.map(o => o.names), [["Test Fighter"]], "Flyby walking out");
  assert.deepEqual(AVM.avoidFor(gob).map(a => a.id), ["disengage", "flyby"], "the NPC's Avoid row");

  // How row: only what this creature has.
  const how = o => P.howChoices(t, o).map(c => c[0]);
  assert.deepEqual(how({ jumping: false }), ["", "climb", "swim", "jump", "other"], "walk-only fighter");
  t.actor.system.attributes.movement.speeds.fly = 30;
  assert.deepEqual(how({ jumping: true, noJump: "Prone" }), ["", "climb", "swim", "fly", "longjump", "highjump", "other"], "Fly Speed, jumps on");
  assert.equal(P.howChoices(t, { jumping: true, noJump: "Prone" }).find(c => c[0] === "highjump")[2], "Prone", "jump off while Prone");
  delete t.actor.system.attributes.movement.speeds.fly;
}
console.log("planner smoke test passed");
