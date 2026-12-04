// Forced movement, grapples, restraints and dragging (0.11.0). Run: node tests/holds.mjs
import assert from "node:assert/strict";
let pass = 0, failN = 0;
const test = async (name, fn) => { try { await fn(); pass++; console.log("ok  ", name); } catch (e) { failN++; console.log("FAIL", name, "\n   ", e.stack); } };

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

console.log(`\n${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
