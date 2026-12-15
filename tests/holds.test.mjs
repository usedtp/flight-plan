// Forced movement, grapples, restraints and dragging (0.11.0). Run: node --test tests/holds.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { escapeHTML } from "./support/foundry.mjs";
import "./support/logger.mjs";

const errors = [];
const logger = { error: (m, e) => errors.push([m, e?.message]), warn() {}, info() {}, debug() {},
  guard: async (label, fn) => { try { return await fn(); } catch (err) { errors.push([label, err.message]); } } };
globalThis.game = { modules: { get: id => id === "usedtp-logger" ? { api: { register: () => logger } } : null }, settings: { get: () => true } };

const H = await import("../scripts/hold-core.mjs");
const at = (x, y, w = 1) => ({ x, y, w, h: w });

await test("escape DC: written numbers only, and the Unarmed Strike rule", () => {
  assert.equal(H.parseEscapeDC("<p>it is grappled (escape DC 14).</p>"), 14);
  assert.equal(H.parseEscapeDC("escape DC [[lookup @skills.ath.passive]]"), null);
  assert.equal(H.unarmedDC({ str: 3, dex: 4, prof: 2 }), 13);
  assert.equal(H.unarmedDC({ str: 0, dex: 4, prof: 2, monk: true }), 14);
});

await test("restraints by name", () => {
  assert.deepEqual([H.restraintFor(["Net"]).dc, H.restraintFor(["Net"]).helper], [10, true]);
  assert.equal(H.restraintFor(["Restrained", "Web"]).dc, "spell");
  assert.equal(H.restraintFor(["Tentacle Rod"]).range, 15);
  assert.equal(H.restraintFor(["Hold Person"]), null);
});

await test("drag costs 1 extra unless Tiny, two sizes smaller, or the Grappler feat", () => {
  assert.equal(H.dragExtra("med", "med"), 1);
  assert.equal(H.dragExtra("med", "sm"), 1);
  assert.equal(H.dragExtra("med", "tiny"), 0);
  assert.equal(H.dragExtra("lg", "sm"), 0);
  assert.equal(H.dragExtra("med", "med", { grapplerFeat: true }), 0);
  assert.equal(H.dragExtra("med", "lg", { grapplerFeat: true }), 1);
  assert.deepEqual(H.dragCosts([0, 5, 15], [0, 5, 10], 1), [0, 10, 25]);
  assert.deepEqual(H.dragCosts([0, 5, 5], [0, 5, 35], 1, i => i === 2), [0, 10, 10]);
});

await test("a follower stays adjacent and takes the leader's old square", () => {
  const spots = H.followPath([at(3, 5), at(4, 5), at(5, 5)], at(2, 5));
  assert.deepEqual(spots.map(s => [s.x, s.y]), [[2, 5], [3, 5], [4, 5]]);
  // Backing into it: they trade places.
  const back = H.followPath([at(3, 5), at(2, 5)], at(2, 5));
  assert.deepEqual([back[1].x, back[1].y], [3, 5]);
  // Still adjacent: it doesn't move.
  assert.deepEqual(H.followPath([at(3, 5), at(3, 4)], at(2, 5))[1], at(2, 5));
});

await test("a Large follower is never left on top of its leader", () => {
  const leader = [at(4, 5), at(5, 5), at(6, 5), at(7, 5)];
  const spots = H.followPath(leader, at(2, 5, 2));
  spots.forEach((s, i) => assert.ok(!H.overlaps(s, leader[i]), `step ${i}`));
  assert.ok(H.adjacent(spots.at(-1), leader.at(-1)));
});

await test("push goes straight away, pull stops next to the source", () => {
  const push = H.forcedPath(at(3, 5), { mode: "away", source: at(2, 5), squares: 2 });
  assert.deepEqual(push.at(-1), at(5, 5));
  const diagonal = H.forcedPath(at(3, 3), { mode: "away", source: at(2, 2), squares: 2 });
  assert.deepEqual(diagonal.at(-1), at(5, 5));
  const pull = H.forcedPath(at(6, 5), { mode: "toward", source: at(2, 5), squares: 6 });
  assert.deepEqual(pull.at(-1), at(3, 5));
  assert.deepEqual(H.forcedPath(at(3, 3), { mode: "n", squares: 1 }).at(-1), at(3, 2));
});

await test("forced movement stops before a wall or a creature", () => {
  const path = H.forcedPath(at(3, 5), { mode: "e", squares: 4 });
  const cut = H.clipPath(path, (a, b) => b.x === 6 ? "wall" : null);
  assert.deepEqual([cut.path.at(-1).x, cut.stoppedBy], [5, "wall"]);
});

await test("a failing hold handler reaches the logger", async () => {
  const G = await import("../scripts/grapple.mjs");
  globalThis.canvas = { get scene() { throw new Error("boom"); } };
  const { log } = await import("../scripts/diag.mjs");
  await log().guard("hold", () => G.checkHolds());
  assert.deepEqual(errors.at(-1), ["hold", "boom"]);
});

await test("B75 beside you: a dragged creature keeps the side it was given, not the trail", () => {
  const leader = [{ x: 5, y: 5, w: 1, h: 1 }, { x: 6, y: 5, w: 1, h: 1 }, { x: 7, y: 5, w: 1, h: 1 }];
  const goblin = { x: 4, y: 5, w: 1, h: 1 };
  assert.deepEqual(H.followPath(leader, goblin, { side: { dx: 1, dy: -1 } }).map(p => [p.x, p.y]), [[4, 5], [7, 4], [8, 4]]);
  assert.deepEqual(H.followPath(leader, goblin).map(p => [p.x, p.y]), [[4, 5], [5, 5], [6, 5]], "without a side it still trails");
});

// ---------- B110: forced moves follow the grid's diagonal rule ----------
const ALT = (dx, dy) => { const a = Math.abs(dx), b = Math.abs(dy); return 5 * (Math.max(a, b) + Math.floor(Math.min(a, b) / 2)); }; // 5/10/5 (DMG 2024 p47)
const FLAT = (dx, dy) => Math.max(Math.abs(dx), Math.abs(dy)) * 5;
const xy = s => [s.x, s.y];

/** A square grid of 100 px, 5 ft, measured by `feet`; a token whose moves are kept. */
async function onGrid(feet, body) {
  const kept = { canvas: Object.getOwnPropertyDescriptor(globalThis, "canvas"), game: globalThis.game, foundry: globalThis.foundry, fromUuid: globalThis.fromUuid };
  const measurePath = ([a, b]) => ({ distance: feet((b.x - a.x) / 100, (b.y - a.y) / 100) });
  Object.defineProperty(globalThis, "canvas", { configurable: true, writable: true, value: { grid: { size: 100, distance: 5, measurePath }, scene: { id: "s" } } });
  const moves = [];
  const token = (id, x, y) => ({ id, uuid: id, name: id, documentName: "Token", parent: { tokens: [] }, actor: null,
    _source: { x: x * 100, y: y * 100, width: 1, height: 1, elevation: 0 }, move: async points => { moves.push(points.map(p => [p.x / 100, p.y / 100])); return true; } });
  globalThis.game = { ...kept.game, user: { isGM: true }, settings: { get: () => false } };
  globalThis.foundry = { utils: { escapeHTML } };
  try { return await body({ token, moves }); } finally {
    Object.defineProperty(globalThis, "canvas", kept.canvas ?? { configurable: true, writable: true, value: undefined });
    globalThis.game = kept.game; globalThis.foundry = kept.foundry; globalThis.fromUuid = kept.fromUuid;
  }
}

await test("B110 forced path: a diagonal push goes the first square that reaches its feet under 5/10/5; 5 ft diagonals are unchanged", () => {
  const push = (squares, o = {}) => H.forcedPath(at(3, 3), { mode: "away", source: at(2, 2), squares, ...o });
  for (const [squares, alt] of [[1, 1], [2, 2], [3, 2], [4, 3], [6, 4]]) {
    assert.equal(push(squares).length - 1, squares, `5 ft diagonals, ${squares * 5} ft`);
    assert.equal(push(squares, { feet: ALT }).length - 1, alt, `5/10/5, ${squares * 5} ft`);
  }
  assert.deepEqual(xy(push(6, { feet: ALT }).at(-1)), [7, 7]);
  const straight = H.forcedPath(at(3, 3), { mode: "e", squares: 6, feet: ALT });
  assert.deepEqual(xy(straight.at(-1)), [9, 3]);
  // Off axis: stops on the first square that reaches 15 ft, never a later one.
  const knight = H.forcedPath(at(3, 3), { mode: "away", source: at(1, 2), squares: 3, feet: ALT });
  const costs = knight.map(s => ALT(s.x - 3, s.y - 3));
  assert.ok(costs.at(-1) >= 15 && costs.at(-2) < 15, JSON.stringify(costs));
  const pull = H.forcedPath(at(6, 6), { mode: "toward", source: at(2, 2), squares: 6, feet: ALT });
  assert.deepEqual(xy(pull.at(-1)), [3, 3]);
  const budget = H.forcedPath(at(3, 3), { mode: "se", squares: 3, feet: ALT, budget: 12 });
  assert.equal(budget.length - 1, 2);
});

await test("B110 Dwarven Plate cut: the reduction takes at least the chosen feet off the move", () => {
  const diagonal = feet => H.forcedPath(at(3, 3), { mode: "se", squares: feet / 5, feet: ALT });
  const left = (feet, reduce, path = diagonal(feet), f = ALT) => H.reducePath(path, { asked: feet, reduce, feet: f }).length - 1;
  assert.equal(left(10, 0), 2);
  assert.equal(left(10, 5), 1);
  assert.equal(left(10, 10), 0);
  assert.equal(left(15, 10), 1);
  assert.equal(left(15, 5), 1);
  assert.equal(left(30, 10), 3);
  const flat = H.forcedPath(at(3, 3), { mode: "se", squares: 3 });
  assert.equal(left(15, 10, flat, FLAT), 1);
  // A pull that stopped next to its source: the reduction comes off what it would really move.
  const pull = H.forcedPath(at(4, 2), { mode: "toward", source: at(1, 2), squares: 6 });
  assert.equal(left(30, 10, pull, FLAT), 0);
});

await test("B110 compelled line: movement stays within its feet", () => {
  assert.deepEqual(H.lineWithin(6, 6, 30, FLAT), [6, 6]);
  assert.deepEqual(H.lineWithin(6, 6, 30, ALT), [4, 4]);
  assert.deepEqual(H.lineWithin(-2, 2, 10, ALT), [-1, 1]);
  assert.deepEqual(H.lineWithin(6, 0, 30, ALT), [6, 0]);
  assert.deepEqual(H.lineWithin(1, 1, 0, ALT), [0, 0]);
});

await test("B110 forced move: spots and the moved feet follow the grid's measure", async () => {
  const F = await import("../scripts/forced.mjs");
  for (const [feet, asked, end, moved] of [[ALT, 30, [7, 7], 30], [ALT, 10, [5, 5], 15], [FLAT, 30, [9, 9], 30], [FLAT, 10, [5, 5], 10]]) {
    await onGrid(feet, async ({ token, moves }) => {
      const r = await F.forcedMove(token("t", 3, 3), { from: token("g", 2, 2), feet: asked, noAsk: true });
      assert.deepEqual([r.moved, moves.at(-1).at(-1)], [moved, end], `${asked} ft, ${feet === ALT ? "5/10/5" : "5 ft"}`);
    });
  }
});

await test("B110 Dwarven Plate answer: the cut follows the grid's measure", async () => {
  const F = await import("../scripts/forced.mjs");
  await onGrid(ALT, async ({ token, moves }) => {
    const tokenDoc = token("t", 3, 3);
    const path = H.forcedPath({ x: 3, y: 3, w: 1, h: 1 }, { mode: "se", squares: 3, feet: ALT });
    const message = { id: "plate1", content: '<div class="fp-buttons"><button type="button" data-action="fp-plate">5</button></div>',
      flags: { "flight-plan": { tokenUuid: "t", forced: { path, prone: false, ignore: false, feet: 15 } } }, update: async () => {} };
    globalThis.game.messages = { get: () => message };
    globalThis.game.users = { get: () => null };
    globalThis.fromUuid = async () => tokenDoc;
    const r = await F.onPlateMessage({ messageId: "plate1", reduce: 5 });
    assert.deepEqual([r.moved, moves.at(-1)], [5, [[4, 4]]]);
  });
});

await test("B110 compelled path: the suggested end stays within the creature's feet", async () => {
  const C = await import("../scripts/compel.mjs");
  for (const [feet, end] of [[ALT, [7, 7]], [FLAT, [9, 9]]]) {
    await onGrid(feet, async ({ token }) => {
      const out = C.suggestPath(token("t", 3, 3), { kind: "direction", dir: "se" }, 30);
      assert.deepEqual(out.map(p => [p.x / 100, p.y / 100]), [end]);
    });
  }
});


await test("B127 N6 the new presets: mode and feet, Prone-only ones at 0 ft, size limits", () => {
  const got = Object.fromEntries(H.PRESETS.map(p => [p.id, [p.mode, p.feet, !!p.prone, p.maxSize ?? null]]));
  const want = {
    "telekinetic-thrust-move": ["n", 10, false, null], "telekinetic-thrust-prone": ["away", 0, true, null],
    "elemental-away": ["away", 10, false, null], "elemental-toward": ["toward", 10, false, null],
    "topple": ["away", 0, true, null], "wrath-sea": ["away", 15, false, null], "eldritch-smite": ["away", 0, true, "huge"],
    "wilds-ram": ["away", 0, true, "lg"], "beasts-strike": ["away", 0, true, "lg"], "telekinetic-movement": ["n", 30, false, null]
  };
  for (const [id, row] of Object.entries(want)) assert.deepEqual(got[id], row, id);
  assert.equal(H.sizeAllowed("huge", "grg"), false);
  assert.equal(H.sizeAllowed("huge", "huge"), true);
  assert.equal(H.sizeAllowed("lg", "huge"), false);
  assert.equal(H.sizeAllowed(undefined, "grg"), true);
});

await test("B127 Wormlike Movement slips a hold as an item or as an effect", async () => {
  const G = await import("../scripts/grapple.mjs");
  const who = (items = [], effects = []) => ({ actor: { items: items.map(name => ({ name })), appliedEffects: effects.map(name => ({ name })), effects: [] } });
  assert.equal(G.slipSource(who(["Wormlike Movement"])), "Wormlike Movement");
  assert.equal(G.slipSource(who([], ["Wormlike Movement"])), "Wormlike Movement");
  assert.equal(G.slipSource(who([], ["Revelation in Flesh (Wormlike Movement)"])), "Wormlike Movement");
  assert.equal(G.slipSource(who([], ["Blessed"])), null);
});
