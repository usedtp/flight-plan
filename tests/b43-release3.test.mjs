// B43 release 3 (05e 28.3): spell areas, spell walls, token size. Run: node --test tests/b43-release3.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

// Pure rules only: nothing from Foundry is needed.
const A = await import("../scripts/area-core.mjs");
const S = await import("../scripts/size-core.mjs");
const RO = await import("../scripts/roll-options.mjs");

// A straight walk of 5 ft squares: cumulative costs and distances, step 0 is the start.
const walk = n => Array.from({ length: n + 1 }, (_, i) => i * 5);
const inside = (n, from, to) => Array.from({ length: n + 1 }, (_, i) => i >= from && i <= to);

await test("N1 area rules are found by spell name, with book names and level or user tags", () => {
  assert.equal(A.areaRuleFor("Plant Growth").perFoot, 4);
  assert.equal(A.areaRuleFor("Wall of Thorns [Gamemaster Alt]").perFoot, 4);
  assert.equal(A.areaRuleFor("Evard's Black Tentacles").save, "str");
  assert.equal(A.areaRuleFor("Fireball"), null);
  assert.equal(A.barrierFor("Leomund's Tiny Hut").from, "outside");
  assert.equal(A.barrierFor("Otiluke's Resilient Sphere").teleport, "blocked");
  assert.equal(A.barrierFor("Grease"), null);
});

await test("N1 Plant Growth costs 4 ft per foot inside, not on top of Difficult Terrain", () => {
  assert.deepEqual(A.areaExtra(walk(3), walk(3), inside(3, 1, 2), 4), [0, 20, 40, 45]);
  // The first square is already Difficult (10 ft for 5): 20 in all, not 25.
  assert.deepEqual(A.areaExtra([0, 10, 15], [0, 5, 10], [false, true, true], 4), [0, 20, 40]);
});

await test("N1 Spike Growth counts 5 ft squares moved inside; Grave Ground is Difficult for enemies only", () => {
  assert.equal(A.damageCount(walk(4), inside(4, 1, 3)), 3);
  assert.equal(A.damageCount(walk(2), [false, false, false]), 0);
  const grave = A.areaRuleFor("Grave Ground");
  assert.equal(A.countsFor(grave, { enemy: true }), true);
  assert.equal(A.countsFor(grave, { enemy: false }), false);
  const distorted = A.areaRuleFor("Distorted Distance");
  assert.equal(A.countsFor(distorted, { enemy: true, ticked: false }), false);
  assert.equal(A.countsFor(distorted, { enemy: false, ticked: true }), true);
  assert.deepEqual(A.areaExtra(walk(2), walk(2), [false, true, true], 2), [0, 10, 20]);
});

await test("N2 a route stops at the first square inside, once per area per turn", () => {
  const moonbeam = { id: "r1", rule: A.areaRuleFor("Moonbeam"), inside: [false, false, true, true, false, true] };
  assert.deepEqual([...A.entryStops([moonbeam], new Set())], [[2, ["r1"]]]);
  assert.deepEqual([...A.entryStops([moonbeam], new Set(["r1"]))], []);
  // Already inside at the start: no entry until it leaves and returns.
  assert.deepEqual([...A.entryStops([{ ...moonbeam, inside: [true, true] }], new Set())], []);
  // Stinking Cloud saves only at a turn start (the book), so entering it does not stop the move.
  assert.deepEqual([...A.entryStops([{ id: "r2", rule: A.areaRuleFor("Stinking Cloud"), inside: [false, true] }], new Set())], []);
  assert.equal(A.entryText("Moonbeam", "con"), "Enters Moonbeam: Con save");
});

await test("N2 an area spell with Lightning damage gives Disadvantage on its save against Furious Storm; Fire does not", () => {
  const roller = { items: [], effects: [], numeric: [], spent: [], near: [], roundUsed: [], flags: {} };
  const card = damage => ({ roll: { type: "save", key: "dex" }, ability: "dex", purpose: "areaSave", source: { items: ["Boon of Furious Storm"], effects: [], type: "", damageTypes: A.damageTypesOf([{ damage: { parts: [{ types: new Set([damage]) }] } }]) } });
  assert.equal(RO.autoDisadvantage(card("lightning"), roller), true);
  assert.equal(RO.autoDisadvantage(card("fire"), roller), false);
});

await test("N3 an area that moves away goes 10 ft straight away from the caster", () => {
  assert.deepEqual(A.awayShift({ x: 0, y: 0 }, { x: 20, y: 0 }, 10), { x: 10, y: 0 });
  assert.deepEqual(A.awayShift({ x: 0, y: 0 }, { x: 0, y: -5 }, 10), { x: 0, y: -10 });
  const moved = A.shiftShapes([{ type: "circle", x: 20, y: 0, radius: 5 }, { type: "polygon", points: [0, 0, 5, 5] }], 10, 0);
  assert.deepEqual([moved[0].x, moved[0].y, moved[1].points], [30, 0, [10, 0, 15, 5]]);
});

await test("N4 spell walls stop the creatures they block, from the side they block", () => {
  // Each entry: the samples along one step, true when that point is inside the area.
  const across = [[false], [false, false], [false, true], [false, false]];
  const entering = [[false], [false, false], [true, true]];
  const leaving = [[true], [true, true], [false, false]];
  const medium = { type: "humanoid", size: "med", flying: true };
  const force = A.barrierFor("Wall of Force");
  assert.equal(A.barrierStop(across, force, medium), 2);
  assert.equal(A.barrierStop(leaving, force, medium), 2);
  const wind = A.barrierFor("Wind Wall");
  assert.equal(A.barrierStop(across, wind, medium), null);
  assert.equal(A.barrierStop(across, wind, { ...medium, size: "sm" }), 2);
  assert.equal(A.barrierStop(across, wind, { ...medium, size: "sm", flying: false }), null);
  const circle = A.barrierFor("Magic Circle");
  assert.equal(A.barrierStop(entering, circle, { ...medium, type: "fiend" }, { types: ["fiend"] }), 2);
  assert.equal(A.barrierStop(entering, circle, medium, { types: ["fiend"] }), null);
  assert.equal(A.barrierStop(leaving, circle, { ...medium, type: "fiend" }, { types: ["fiend"] }), null);
  const hut = A.barrierFor("Tiny Hut");
  assert.equal(A.barrierStop(entering, hut, medium), 2);
  assert.equal(A.barrierStop(entering, hut, medium, { insider: true }), null);
  const shell = A.barrierFor("Antilife Shell");
  assert.equal(A.barrierStop(entering, shell, { ...medium, type: "undead" }), null);
  assert.equal(A.barrierStop(entering, shell, medium), 2);
});

await test("N5 a growing token takes a footprint that holds its old square, or none", () => {
  const old = { x: 5, y: 5, w: 1, h: 1 };
  assert.deepEqual(S.findFootprint(old, 2, () => false), { x: 5, y: 5, w: 2, h: 2 });
  // Blocked to the right: the next corner that holds the old square.
  assert.deepEqual(S.findFootprint(old, 2, spot => spot.x === 5), { x: 4, y: 5, w: 2, h: 2 });
  assert.equal(S.findFootprint(old, 2, () => true), null);
  assert.equal(S.noRoomText("Large Form"), "No room for Large Form here");
});

await test("N5 the size hooks register while the module loads, before there is a canvas", async () => {
  assert.equal(typeof globalThis.canvas, "undefined", "this test needs no canvas global");
  const { registerSizeHooks } = await import("../scripts/size.mjs");
  const names = [];
  registerSizeHooks(name => names.push(name));
  assert.ok(names.includes("canvasReady"), `hooks: ${names}`);
});

await test("N1 a move an area made dearer is written to the movement history; a Spike Growth move is not", () => {
  const paid = (name, pays = true) => ({ rule: A.areaRuleFor(name), pays, inside: [false, true] });
  assert.equal(A.repriced([paid("Plant Growth")]), true);
  assert.equal(A.repriced([paid("Grave Ground")]), true);
  assert.equal(A.repriced([paid("Grave Ground", false)]), false);
  assert.equal(A.repriced([paid("Spike Growth")]), false);
  assert.equal(A.repriced([]), false);
});

await test("N5 room is judged from the old square even when dnd5e has already grown the token", () => {
  // The token stands at 5,5 and was 1 wide; the wall is to the right, so the fit is one square left.
  assert.deepEqual(S.sizeSpot({ x: 5, y: 5 }, 1, 2, spot => spot.x === 5), { x: 4, y: 5, w: 2, h: 2 });
  assert.equal(S.sizeSpot({ x: 5, y: 5 }, 1, 2, () => true), null);
  const lines = S.noRoomLines("Large Form", "Test Fighter");
  assert.equal(lines[0], "No room for Large Form here");
  assert.match(lines[1], /Test Fighter.*grew anyway.*undo/i);
});

await test("N5 a token Foundry left 1 px off the grid when it grew is put back on whole squares", () => {
  // Foundry left the grown token at 99,499 on a 100 px grid.
  assert.deepEqual(S.sizeSpot({ x: 0.99, y: 4.99 }, 1, 2, spot => spot.x > 0.5), { x: 0, y: 5, w: 2, h: 2 });
  assert.deepEqual(S.sizeSpot({ x: 0.99, y: 4.99 }, 1, 2, () => false), { x: 1, y: 5, w: 2, h: 2 });
  // A Tiny creature may stand on a half square.
  assert.deepEqual(S.sizeSpot({ x: 2.5, y: 3 }, 0.5, 1, () => false), { x: 2.5, y: 3, w: 1, h: 1 });
});
