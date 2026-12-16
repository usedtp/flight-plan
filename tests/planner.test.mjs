// Smoke test for the click planner with mocked DOM and PIXI. Run: node --test tests/planner.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { escapeHTML } from "./support/foundry.mjs";
const L = {};
globalThis.window = { addEventListener: (t, f) => (L[t] ??= []).push(f), removeEventListener: (t, f) => { L[t] = (L[t] ?? []).filter(x => x !== f); } };
globalThis.document = { addEventListener: (t, f) => (L[t] ??= []).push(f), removeEventListener: (t, f) => { L[t] = (L[t] ?? []).filter(x => x !== f); } };
class G { destroy() {} drawRect() {} clear() {} lineStyle() {} moveTo() {} lineTo() {} beginFill() {} endFill() {} drawCircle() {} }
class C { children = []; addChild(c) { this.children.push(c); } removeChildren() { const c = this.children; this.children = []; return c; } }
class TS { constructor(o) { Object.assign(this, o); } clone() { return new TS(this); } }
class Tx { constructor(t) { this.text = t; this.anchor = { set() {} }; this.position = { set() {} }; } destroy() {} }
globalThis.PIXI = { Graphics: G, Container: C, TextStyle: TS, Text: Tx };
const view = { style: {} };
const flags = {};
globalThis.foundry = { utils: { deepClone: o => structuredClone(o), randomID: () => "x", escapeHTML } };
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
// 18.10 (B78): a click sets the end square, Set waypoint locks it, Apply saves.
const pts = (i = 0) => P.session.legs[i].waypoints.map(w => [w.x, w.y, w.open ? "open" : "locked"]);
const key = (k, extra = {}) => { const ev = { key: k, ...extra, stopPropagation() {}, preventDefault() {} }; (L.keydown ?? []).forEach(f => f(ev)); };
const sq = (col, row) => click(col * 100 + 50, row * 100 + 50);
const begin = () => { delete flags.plan; P.startPlanning(t, () => changes++); };
let changes = 0;
await test("clicks set, move and lock the end square", async () => {
  t._source.x = 200; t._source.y = 500; // fighter at (2,5)
  begin();
  // click sets
  const ev = sq(5, 5);
  assert.ok(ev.stopped, "left click is kept from Foundry");
  assert.deepEqual(pts(), [[500, 500, "open"]], "click sets the end square");
  // click moves: one point, no point at (5,5)
  sq(6, 7);
  assert.deepEqual(pts(), [[600, 700, "open"]], "a click elsewhere moves the end square");
  // click again locks, then a new end square goes on from it
  sq(6, 7);
  assert.deepEqual(pts(), [[600, 700, "locked"]], "clicking the end square locks it");
  assert.equal("open" in P.session.legs[0].waypoints[0], false, "no open field");
  sq(8, 7);
  assert.deepEqual(pts(), [[600, 700, "locked"], [800, 700, "open"]], "a new end square after the lock");
  // Set waypoint button; again with nothing open changes nothing
  P.setPoint();
  assert.equal("open" in P.session.legs[0].waypoints[1], false, "setPoint locks");
  const before = changes;
  P.setPoint();
  assert.deepEqual(pts(), [[600, 700, "locked"], [800, 700, "locked"]], "nothing open: no change");
  assert.equal(changes, before, "nothing open: bar not redrawn");
  // the last locked point and the leg start do nothing
  sq(8, 7);
  assert.equal(P.session.legs[0].waypoints.length, 2, "a click on the last locked point does nothing");
  await P.stopPlanning(false);

});
await test("moves keep what was set on the end square", async () => {
  // moves keep what was set on the end square
  begin();
  sq(6, 5);
  Object.assign(P.session.legs[0].waypoints[0], { fpTeleport: { id: "clouds-jaunt", range: 30, passengers: [{ id: "a", x: 700, y: 500, elevation: 0 }] }, fpBefore: "drop", action: "blink" });
  sq(7, 8);
  {
    const [w, ...rest] = P.session.legs[0].waypoints;
    assert.equal(rest.length, 0, "old square gone");
    assert.deepEqual([w.x, w.y, w.open, w.fpBefore, w.fpTeleport?.id, w.action], [700, 800, true, "drop", "clouds-jaunt", "blink"], JSON.stringify(w));
    assert.deepEqual(w.fpTeleport.passengers, [{ id: "a", x: 800, y: 800, elevation: 0 }], "a passenger's landing moves with the destination");
  }
  Object.assign(P.session.legs[0].waypoints[0], { fpAfter: "drop", fpMount: { id: "h", control: "controlled" }, fpDismount: true });
  sq(5, 5);
  {
    const w = P.session.legs[0].waypoints[0];
    assert.deepEqual([w.fpAfter, w.fpMount?.id, w.fpDismount, w.fpBefore], ["drop", "h", true, "drop"], JSON.stringify(w));
  }
  await P.stopPlanning(false);

});
await test("a corner round a creature comes and goes with the end square", async () => {
  // via: a lit square reached round a creature puts a corner in, and moving the end square takes it away
  begin();
  sq(3, 5); P.setPoint();
  P.session.lit = [{ x: 600, y: 600, via: { x: 500, y: 500 } }];
  sq(6, 6);
  assert.deepEqual(pts(), [[300, 500, "locked"], [500, 500, "locked"], [600, 600, "open"]], "corner point goes in first");
  sq(7, 7);
  assert.deepEqual(pts(), [[300, 500, "locked"], [700, 700, "open"]], "the corner goes with the old end square");
  P.session.lit = [{ x: 600, y: 600, via: { x: 500, y: 500 } }];
  sq(6, 6); P.undoPoint();
  assert.deepEqual(pts(), [[300, 500, "locked"]], "Undo takes the corner too");
  P.session.lit = [{ x: 600, y: 600, via: { x: 500, y: 500 } }];
  sq(6, 6); P.setPoint(); sq(8, 8);
  assert.deepEqual(pts(), [[300, 500, "locked"], [500, 500, "locked"], [600, 600, "locked"], [800, 800, "open"]], "a locked corner stays");
  await P.stopPlanning(false);

});
await test("Undo order, right-click, Ctrl+click and New leg", async () => {
  // Undo order, right-click and Ctrl+click
  begin();
  sq(4, 5); P.setPoint(); sq(6, 5);
  P.undoPoint(); assert.deepEqual(pts(), [[400, 500, "locked"]], "undo 1: the end square");
  P.undoPoint(); assert.deepEqual(pts(), [], "undo 2: the locked waypoint");
  sq(4, 5); P.newLeg(); P.undoPoint();
  assert.equal(P.session.legs.length, 1, "undo 3: an empty second leg goes");
  click(10, 10, 2); assert.deepEqual(pts(), [], "right-click undoes");
  sq(6, 5); click(10, 10, 0, { ctrlKey: true });
  assert.deepEqual(pts(), [], "Ctrl+click on Mac undoes");
  // trackpad tap with a small wobble still counts as a click
  { const ev = { target: view, clientX: 350, clientY: 350, button: 0, pointerType: "mouse", stopPropagation() {}, preventDefault() {} };
    L.pointerdown.forEach(f => f(ev)); L.pointerup.forEach(f => f({ ...ev, clientX: 357, clientY: 354 })); }
  assert.deepEqual(pts(), [[300, 300, "open"]], "tap with wobble sets the end square");
  await P.stopPlanning(false);

  // New leg locks
  begin();
  sq(6, 5); P.newLeg();
  assert.equal("open" in P.session.legs[0].waypoints[0], false, "New leg locks the end square");
  assert.equal(P.session.legs.length, 2);
  assert.equal(P.session.current, 1);
  sq(7, 5);
  assert.equal(P.summary().preview[0].cost, 5);
  await P.stopPlanning(true);
  // Apply saves locked
  assert.deepEqual(flags.plan.legs.map(l => l.waypoints.map(w => [w.x, w.y, "open" in w, "corner" in w])), [[[600, 500, false, false]], [[700, 500, false, false]]], JSON.stringify(flags.plan));
  assert.equal(L.pointerdown.length, 0, "listeners removed");
  assert.equal(L.keydown.length, 0, "key listener removed");

});
await test("keys: Enter and Escape save, Backspace removes the end square; height", async () => {
  // keys: Enter and Escape save, Backspace removes the end square
  for (const k of ["Enter", "Escape"]) {
    begin(); sq(6, 5);
    let saved = 0; P.session.onChange = () => saved++;
    key(k); await new Promise(r => setTimeout(r, 0));
    assert.equal(P.session, null, `${k} ends planning`);
    assert.equal(saved, 1, `${k}: saved once`);
    assert.deepEqual(flags.plan.legs[0].waypoints.map(w => [w.x, w.y, "open" in w]), [[600, 500, false]], `${k}: ${JSON.stringify(flags.plan)}`);
  }
  begin(); sq(4, 5); P.setPoint(); sq(6, 5); key("Backspace");
  assert.deepEqual(pts(), [[400, 500, "locked"]], "Backspace removes the end square");
  // height: the end square when there is one
  canvas.grid.distance = 5;
  sq(6, 5); P.changeElevation(5);
  assert.deepEqual(P.session.legs[0].waypoints.map(w => w.elevation), [0, 5], "the end square goes up");
  assert.equal(P.session.legs[0].waypoints.length, 2, "no point added");
  assert.equal(P.nextElevation(), 5);
  sq(7, 5);
  assert.deepEqual(P.session.legs[0].waypoints.map(w => [w.x, w.elevation]), [[400, 0], [700, 5]], "a moved end square keeps its height");
  sq(7, 5);
  assert.deepEqual(pts(), [[400, 500, "locked"], [700, 500, "locked"]], "same square and height: locked");
  P.changeElevation(5);
  assert.deepEqual(P.session.legs[0].waypoints.map(w => w.elevation), [0, 5], "nothing open: locked points keep their height");
  assert.equal(P.nextElevation(), 10, "and the next point is higher");
  await P.stopPlanning(false);
  delete canvas.grid.distance;
  t._source.x = 0; t._source.y = 0;
  delete flags.plan;
});
await test("picking a teleport draws its range circle at once", async () => {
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
});
await test("How row, Opportunity Attack warning, Avoid row", async () => {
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

    // 18.10: lit squares and limits come from the last locked point, not the end square.
    {
      canvas.dimensions = { width: 2000, height: 1000 };
      await P.stopPlanning(false);
      delete flags.plan;
      const litNow = () => JSON.stringify(P.goalState().lit.map(q => [q.x, q.y, q.shade]).sort());
      P.startPlanning(t, () => {});
      P.setGoal("retreat");
      click(450, 550); P.setPoint();
      const locked = litNow();
      assert.ok(P.goalState().lit.length, "retreat lights squares");
      click(650, 550);
      assert.equal(litNow(), locked, "an end square does not change the lit squares");
      P.setPoint();
      assert.notEqual(litNow(), locked, "locking it does");
      await P.stopPlanning(false);
      P.startPlanning(t, () => {});
      click(50, 350);
    }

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

    // B52 (17j): the player picks the reach the character thinks an enemy has; the menu and the rings.
    {
      const RM = await import("../scripts/reach.mjs");
      const astore = {};
      Object.assign(t.actor, { getFlag: (m, k) => astore[k], setFlag: async (m, k, v) => { astore[k] = { ...(astore[k] ?? {}), ...structuredClone(v) }; } });
      gob.actorId = "ga";
      const tick = () => new Promise(r => setTimeout(r, 0));
      const spots = () => JSON.stringify(P.session.legs[0].waypoints.map(w => [w.x, w.y]));
      gob._source.x = 200; gob.object.isVisible = true;
      P.refreshPlanner();
      assert.deepEqual(names(), [], "no pick: the goblin 10 ft away gives no warning");
      // The warning follows the pick, for the player only.
      astore.knownReach = { ga: 10 };
      P.refreshPlanner();
      assert.deepEqual(names(), ["Test Goblin"], "player pick 10 ft: the warning");
      assert.deepEqual(AVM.pathOAs(t, [{ x: 0, y: 0, elevation: 0 }, { x: 0, y: 300, elevation: 0, action: "walk" }], 1, { gm: false }).list[0].names, ["Test Goblin"], "pathOAs player with the pick");
      astore.knownReach = { ga: 5 };
      game.user.isGM = true; P.refreshPlanner();
      assert.deepEqual(names(), ["Test Goblin"], "GM: real 10 ft, the pick ignored");
      // GM: no menu, the click plans as today.
      click(250, 50);
      assert.equal(P.reachMenu(), null, "the GM gets no menu");
      assert.equal(spots(), "[[200,0]]", "GM click on the goblin's square moves the end square there, as today");
      click(50, 350);
      game.user.isGM = false; delete astore.knownReach; P.refreshPlanner();
      assert.deepEqual(names(), [], "back to no pick");
      // Rings: the player's at the picked reach, the GM's at the real reach; 10 ft is 5 by 5 squares without the goblin's own.
      gob._source.y = 300; // on the map, so no ring square is off the canvas
      const ring = (o) => RM.reachRings(t, o).find(r => r.id === "g");
      assert.equal(ring({ gm: false }).feet, 5, "player ring with no pick");
      assert.equal(ring({ gm: false }).squares.length, 8, "5 ft: the eight squares around");
      astore.knownReach = { ga: 10 };
      assert.equal(ring({ gm: false }).feet, 10, "player ring with the pick");
      assert.equal(ring({ gm: false }).squares.length, 24, "10 ft: 5 by 5 squares minus the goblin's own");
      assert.equal(ring({ gm: true }).feet, 10, "GM ring is the real reach");
      delete astore.knownReach;
      gob._source.y = 0;
      // The menu: a click on the goblin's square adds no point; picking saves at once and updates the warning.
      const before = spots();
      assert.equal(before, "[[0,300]]", "the planned path before the menu");
      click(250, 50);
      const menu = P.reachMenu();
      assert.equal(menu?.name, "Test Goblin", `menu opened: ${JSON.stringify(menu)}`);
      assert.equal(menu.now, 5, "no pick: 5 ft is marked");
      assert.equal(spots(), before, "that click did not move the end square");
      const box = menu.items.find(i => i.feet === 10);
      click(box.x + box.w / 2, box.y + box.h / 2);
      await tick();
      assert.equal(astore.knownReach?.ga, 10, `pick saved on the actor: ${JSON.stringify(astore)}`);
      assert.equal(P.reachMenu(), null, "the menu closes after the pick");
      assert.deepEqual(names(), ["Test Goblin"], "the warning follows the pick");
      assert.equal(spots(), before, "picking did not move the end square");
      click(250, 50);
      assert.equal(P.reachMenu()?.now, 10, "the current pick is marked");
      key("Escape");
      assert.equal(P.reachMenu(), null, "Escape closes the menu");
      assert.ok(P.session, "Escape closes only the menu, planning goes on");
      assert.equal(astore.knownReach?.ga, 10, "Escape leaves the pick as it was");
      click(250, 50);
      click(900, 900); // elsewhere
      assert.equal(P.reachMenu(), null, "a click elsewhere closes it");
      assert.equal(astore.knownReach?.ga, 10, "and leaves the pick as it was");
      assert.equal(spots(), before, "and plans nothing");
      // An enemy the player cannot see: no ring, no menu, the click plans as today.
      gob.object.isVisible = false; P.refreshPlanner();
      assert.equal(ring({ gm: false }), undefined, "no ring for an unseen enemy");
      click(250, 50);
      assert.equal(P.reachMenu(), null, "no menu for an unseen enemy");
      assert.equal(spots(), "[[200,0]]", "the click moves the end square there as today");
      gob.object.isVisible = true; delete astore.knownReach; gob._source.x = 100;
      click(50, 350); P.refreshPlanner();
    }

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

    // B59: the GM planning for a player's token ("GM can propose paths") keeps the pick and the note in the suggestion.
    {
      game.user.isGM = true; game.settings.get = (m, k) => k === "gmProposals"; t.hasPlayerOwner = true;
      delete flags.proposal; delete flags.plan;
      P.startPlanning(t, () => {});
      assert.equal(P.session.asProposal, true, "the GM's plan is a suggestion");
      click(50, 350);
      P.setAvoid("disengage");
      P.setNote(" over the table ");
      await P.stopPlanning(true);
      assert.equal(flags.proposal.avoid?.id, "disengage", `the pick saved with the suggestion: ${JSON.stringify(flags.proposal)}`);
      assert.equal(flags.proposal.note, "over the table", `the note saved with the suggestion: ${JSON.stringify(flags.proposal)}`);
      assert.equal(flags.plan, undefined, "a suggestion is not the player's plan");
      P.startPlanning(t, () => {});
      assert.equal(P.session.avoid?.id, "disengage", "the GM sees the pick again");
      assert.equal(P.session.note, "over the table", "the GM sees the note again");
      await P.stopPlanning(false);
      game.user.isGM = false; game.settings.get = () => false; t.hasPlayerOwner = false; delete flags.proposal;
    }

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
});
await test("the Dash and Disengage goals set how the path is travelled", async () => {
  // 05b 18.7 (B77): the Dash and Disengage goals set how the path is travelled.
  {
    delete flags.plan;
    P.startPlanning(t, () => {});
    P.setGoal("dash");
    assert.equal(P.session.pick.dash, true, "Dash goal: lit squares and limits include a Dash");
    P.setGoal("disengage");
    assert.equal(P.session.pick.dash, false);
    assert.equal(P.session.avoid?.id, "disengage", `Disengage goal: ${JSON.stringify(P.session.avoid)}`);
    await P.stopPlanning(false);
  }
});
await test("30.12 a creature you can't see: the square being attacked and an unseen area are drawn", async () => {
  const { redraw } = await import("../scripts/planner-draw.mjs");
  const was = { items: t.actor.items, dimensions: canvas.dimensions, distance: canvas.grid.distance, x: t._source.x, y: t._source.y };
  const sword = { id: "sword", name: "Longsword", type: "weapon", system: { range: { reach: 5, units: "ft" } } };
  const ball = { id: "ball", name: "Fireball", type: "spell", system: { range: { value: 150, units: "ft" }, target: { template: { type: "sphere", size: 20 } }, activities: [] } };
  t.actor.items = [sword, ball];
  t.actor.items.get = id => t.actor.items.find(i => i.id === id);
  Object.assign(t._source, { x: 200, y: 500 });
  canvas.dimensions = { width: 2000, height: 1000 };
  canvas.grid.distance = 5;
  const drawn = name => canvas.interface.children.flatMap(c => c.children ?? []).filter(c => c.name === name);
  try {
    delete flags.plan;
    P.startPlanning(t, () => {});
    redraw();
    assert.equal(drawn("flight-plan-guess").length, 0, "nothing unseen: no square outline");
    Object.assign(P.session, { goal: "attack", unseen: { target: "g", guess: "3,5" } });
    P.session.pick.use = "sword";
    redraw();
    assert.equal(drawn("flight-plan-guess").length, 1, "the square being attacked is outlined");
    assert.ok(P.session.lit.some(q => q.x === 300 && q.y === 500), `the squares in reach are lit: ${JSON.stringify(P.session.lit)}`);
    Object.assign(P.session, { goal: "spellDamage", choice: "aoe" });
    Object.assign(P.session.pick, { use: null, card: "Fireball" });
    redraw();
    assert.equal(drawn("flight-plan-area").length, 1, "the area is drawn where the player put it");
    assert.equal(drawn("flight-plan-guess").length, 0, "an area has no single square");
    await P.stopPlanning(false);
  } finally {
    Object.assign(t._source, { x: was.x, y: was.y });
    t.actor.items = was.items;
    canvas.dimensions = was.dimensions;
    canvas.grid.distance = was.distance;
  }
});
