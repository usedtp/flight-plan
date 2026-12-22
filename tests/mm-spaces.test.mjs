// 0.68.0: 2024 Monster Manual traits about other creatures' spaces, walls and webs: Incorporeal Movement, Swarm,
// Air, Water and Fire Form, Earth Glide, Tunneler, Web Walker (and a worn Cloak of Arachnida), Aberrant Ground.
// Real dnd5e 2024 monsters and items. Run: node --test --test-reporter=spec tests/mm-spaces.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { dnd5e2024 } from "usedtp-logger/test-kit";
import { flightWorld, GRID, MODULE } from "./support/world.mjs";

const env = flightWorld();
for (const key of ["featureMoves", "wallCrossing", "creatureSpaces"]) {
  game.settings.register(MODULE, key, { scope: "world", config: false, type: Boolean, default: true });
}
const P = await import("../scripts/pricing.mjs");
const S = await import("../scripts/spaces.mjs");
const CL = await import("../scripts/class-features.mjs");
const W = await import("../scripts/walls.mjs");
const WC = await import("../scripts/walls-core.mjs");
const BM = await import("../scripts/book-moves-core.mjs");
const SA = await import("../scripts/spell-areas.mjs");
const AC = await import("../scripts/area-core.mjs");
const T = await import("../scripts/tokens.mjs");

let n = 0;
/** A 2024 monster on scene at square x (y in squares too). */
function monster(scene, name, { x = 0, y = 0, disposition = -1 } = {}) {
  return env.mover(scene, { id: `m${++n}`, x: x * GRID, y: y * GRID, disposition, owner: false, actor: dnd5e2024("monsters", name) });
}
const at = (x, action = "walk") => ({ x: x * GRID, y: 0, elevation: 0, action });
// A wall across the row between squares x-1 and x, and its west side.
const across = x => [x * GRID, -GRID, x * GRID, 2 * GRID];
const west = WC.sideOf(across(2), { x: 0, y: 50 });
const wall = (scene, x, type = null) => env.placeable(scene, "Wall", { c: across(x), flags: type ? { [MODULE]: { ground: { [west]: { type, feet: 0 } } } } : {} });
const space = x => ({ i: 0, j: x, k: 0 });
const tokenSet = (...ts) => new Set(ts.map(t => t.object ?? { document: t }));

test("MM Incorporeal Movement: a Ghost flies through a wall nobody answered, paying it as Difficult Terrain", () => {
  const scene = env.gridScene();
  wall(scene, 2);
  const ghost = monster(scene, "Ghost");
  const p = P.pricePlan(ghost, [at(4, "fly")]);
  assert.equal(p.end, 4, "the whole way");
  assert.equal(p.cost, 25, "20 ft, plus 5 for the square through the wall");
  assert.equal(p.wallAsk, null);
  assert.equal(W.passesEveryWall(ghost), true);
  const guard = monster(scene, "Guard", { y: 1 });
  const stopped = P.pricePlan(guard, [{ ...at(4), y: GRID }]);
  assert.equal(W.passesEveryWall(guard), false);
  assert.ok(stopped.end < 4 && stopped.wallAsk, "a Guard stops at the wall and the GM is asked");
});

test("MM Incorporeal Movement: a creature's space doesn't block a Ghost and is Difficult Terrain, friend or foe", async () => {
  const scene = env.gridScene();
  const ghost = monster(scene, "Ghost");
  const foe = monster(scene, "Guard", { x: 1, disposition: 1 });
  const friend = monster(scene, "Guard", { x: 2 });
  const block = tokenSet(foe);
  CL.cloakBlocking(space(1), { document: ghost }, {}, block);
  assert.equal(block.size, 0);
  const rough = new Set();
  CL.cloakDifficult(space(2), { document: ghost }, {}, rough);
  assert.deepEqual([...rough].map(t => t.document.id), [friend.id]);
  // Unlike Cloak of Shadows it is not moved back at its turn end.
  ghost.movementHistory = [{ x: 0, y: 0 }];
  ghost.x = 2 * GRID;
  await CL.cloakTurnEnd(ghost);
  assert.equal(ghost.x, 2 * GRID);
});

test("a Guard is still blocked by a hostile Guard, and their space adds no Difficult Terrain from Flight Plan", () => {
  const scene = env.gridScene();
  const guard = monster(scene, "Guard");
  const foe = monster(scene, "Guard", { x: 1, disposition: 1 });
  const block = tokenSet(foe), rough = new Set();
  CL.cloakBlocking(space(1), { document: guard }, {}, block);
  CL.cloakDifficult(space(1), { document: guard }, {}, rough);
  assert.deepEqual([block.size, rough.size], [1, 0]);
});

test("MM Swarm: a Swarm of Rats may stop in a Guard's space and the other way round, with no Prone at turn end", async () => {
  const scene = env.gridScene();
  const rats = monster(scene, "Swarm of Rats");
  const guard = monster(scene, "Guard", { x: 1, disposition: 1 });
  const other = monster(scene, "Guard", { x: 3, disposition: 1 });
  assert.equal(S.mayStopIn(rats, guard), true);
  assert.equal(S.mayStopIn(guard, rats), true, "vice versa");
  assert.equal(S.mayStopIn(guard, other), false);
  assert.ok(S.sharers(rats).includes(guard.id));
  const block = tokenSet(guard);
  CL.cloakBlocking(space(1), { document: rats }, {}, block);
  assert.equal(block.size, 0, "the Medium swarm is not blocked by a Medium enemy");
  const p = P.pricePlan(rats, [at(1)]);
  assert.deepEqual([p.end, p.occupied], [1, null], "the move may end in the Guard's space");
  rats.x = GRID;
  await S.onTurnEndSpaces(rats);
  assert.equal(rats.actor.statuses.has("prone"), false);
  guard.x = 0; rats.x = 0;
  await S.onTurnEndSpaces(guard);
  assert.equal(guard.actor.statuses.has("prone"), false, "a creature in the swarm's space");
});

test("without a trait, a Guard that ends its turn in another Guard's space is Prone and its move can't end there", async () => {
  const scene = env.gridScene();
  const guard = monster(scene, "Guard");
  const other = monster(scene, "Guard", { x: 1, disposition: 1 });
  const p = P.pricePlan(guard, [at(1)]);
  assert.equal(p.end, 0);
  guard.x = other.x;
  await S.onTurnEndSpaces(guard);
  assert.equal(guard.actor.statuses.has("prone"), true);
});

test("MM Air Form and Water Form: an Air Elemental stops in any creature's space, a Water Elemental only in an enemy's", () => {
  const scene = env.gridScene();
  const air = monster(scene, "Air Elemental");
  const water = monster(scene, "Water Elemental");
  const ally = monster(scene, "Guard", { x: 1 });
  const enemy = monster(scene, "Guard", { x: 2, disposition: 1 });
  assert.equal(S.spaceProfile(air).enemyOnly, false);
  assert.equal(S.spaceProfile(water).enemyOnly, true);
  assert.deepEqual([S.mayStopIn(air, ally), S.mayStopIn(air, enemy)], [true, true]);
  assert.deepEqual([S.mayStopIn(water, ally), S.mayStopIn(water, enemy)], [false, true]);
  assert.equal(S.mayStopIn(ally, water), false, "a Guard may not stop in the elemental's space");
  assert.equal(BM.enemyOnlyForm("can enter an enemy’s space and stop there"), true, "a curly apostrophe");
  assert.equal(BM.mayShare({ items: [], swarm: "tiny" }, { items: [] }, { enemy: false }), true, "dnd5e's swarm size alone");
  assert.equal(BM.mayShare({ items: [] }, { items: [], swarm: "tiny" }, { enemy: false }), true, "into a swarm");
});

test("MM Fire Form: the plan names each creature the Fire Elemental moves into, and the move may end in one", () => {
  const scene = env.gridScene();
  const fire = monster(scene, "Fire Elemental");
  const a = monster(scene, "Guard", { x: 1, disposition: 1 });
  const b = monster(scene, "Guard", { x: 3, disposition: 1 });
  const p = P.pricePlan(fire, [at(3)]);
  assert.equal(p.end, 3);
  const note = p.amber.find(x => x.startsWith("Fire Form"));
  assert.equal(note, `Fire Form: ${T.label(a)}, ${T.label(b)} take its fire damage (first time this turn)`);
  const later = P.pricePlan(fire, [at(3)], { current: false });
  assert.equal(later.amber.some(x => x.startsWith("Fire Form")), false, "only the leg being moved now");
  const guard = monster(scene, "Guard", { y: 2 });
  assert.equal(P.pricePlan(guard, [{ ...at(2), y: 2 * GRID }]).amber.some(x => x.startsWith("Fire Form")), false);
});

test("MM Earth Glide: a Xorn burrows through a wall the GM called earth or stone at no extra cost, but not while walking", () => {
  const scene = env.gridScene();
  wall(scene, 2, "stone");
  const xorn = monster(scene, "Xorn");
  const dug = P.pricePlan(xorn, [at(4, "burrow")]);
  assert.deepEqual([dug.end, dug.cost], [4, 20]);
  assert.equal(dug.walls.passes[0].type, "through");
  const walked = P.pricePlan(xorn, [at(4)]);
  assert.ok(walked.end < 4, "walking stops at the wall");
  assert.equal(walked.wallAsk, null, "the answer is known: nobody is asked again");
});

test("MM Tunneler: a Purple Worm burrows through stone at half speed; a real wall stops it", () => {
  const scene = env.gridScene();
  wall(scene, 2, "stone");
  const worm = monster(scene, "Purple Worm");
  worm.width = worm.height = 1; // one square, so the test reads one row
  assert.equal(P.pricePlan(worm, [at(4, "burrow")]).cost, 25, "the square through the rock costs double");
  const scene2 = env.gridScene();
  wall(scene2, 2, "real");
  const worm2 = monster(scene2, "Purple Worm");
  worm2.width = worm2.height = 1;
  assert.ok(P.pricePlan(worm2, [at(4, "burrow")]).end < 4);
  assert.deepEqual(BM.burrowsThrough(["Earth Glide", "Tunneler"]), { difficult: false }, "Earth Glide wins");
  assert.equal(BM.burrowsThrough(["Multiattack"]), null);
});

test("walkWalls: a crossing passed anyway goes on with the ground beyond, and a stone answer stops everyone else", () => {
  const crossings = new Map([[2, [{ wall: { id: "w" }, side: "left", answer: { type: "difficult", feet: 0 } }]]]);
  const passed = WC.walkWalls(4, crossings, { through: () => ({ difficult: true }) });
  assert.deepEqual(passed.passes, [{ step: 2, wallId: "w", side: "left", type: "through", feet: 0, jump: false, difficult: true }]);
  assert.deepEqual(passed.ground, [null, null, "difficult", "difficult"]);
  const stone = new Map([[2, [{ wall: { id: "s" }, side: "left", answer: { type: "stone", feet: 0 } }]]]);
  const stopped = WC.walkWalls(4, stone);
  assert.deepEqual([stopped.length, stopped.stop.ask], [2, false]);
  assert.equal(WC.walkWalls(4, stone, { through: () => ({ difficult: false }) }).length, 4);
  assert.equal(WC.GROUND.stone.startsWith("Earth or stone"), true);
});

/** A Web spell area over the first three squares. */
function web(scene, behaviors = []) {
  return env.area(scene, { name: "Web", inside: p => p.x < 3 * GRID, behaviors });
}

test("MM Web Walker: a Spider is not caught by a Web area; a Guard is, unless it wears an attuned Cloak of Arachnida", async () => {
  const scene = env.gridScene();
  const area = web(scene);
  const spider = monster(scene, "Spider");
  const guard = monster(scene, "Guard", { y: 1 });
  const rule = AC.areaRuleFor("Web");
  assert.equal(rule.terrain, "web");
  assert.equal(SA.freeOfArea(spider, rule), true);
  assert.equal(SA.freeOfArea(guard, rule), false);
  assert.equal(SA.freeOfArea(spider, AC.areaRuleFor("Grease")), false, "only webs");
  assert.deepEqual(SA.areasOn(spider, [at(0), at(1)]), []);
  assert.deepEqual(SA.areasOn(guard, [{ ...at(0), y: GRID }, { ...at(1), y: GRID }]).map(a => a.id), [area.id]);
  const cloak = env.item2024(guard.actor, "equipment", "Cloak of Arachnida");
  await cloak.update({ "system.equipped": true, "system.attuned": false });
  assert.equal(SA.freeOfArea(guard, rule), false, "not attuned");
  await cloak.update({ "system.attuned": true });
  assert.equal(SA.freeOfArea(guard, rule), true);
});

test("a Web area's Difficult Terrain is typed as web, so data that ignores web terrain walks through", async () => {
  const scene = env.gridScene();
  const fresh = web(scene);
  await SA.onAreaCreated(fresh);
  assert.deepEqual([...fresh.behaviors[0].system.types], ["web"]);
  const made = web(scene, [{ type: "dnd5e.difficultTerrain", name: "Difficult Terrain" }]);
  await SA.onAreaCreated(made);
  assert.deepEqual([made.behaviors.length, [...made.behaviors[0].system.types]], [1, ["web"]], "dnd5e's own, typed in place");
  const grease = env.area(scene, { name: "Grease" });
  await SA.onAreaCreated(grease);
  assert.deepEqual([...grease.behaviors[0].system.types], [], "other areas stay untyped");
});

test("MM Aberrant Ground: the ground within 10 ft of a Gibbering Mouther is Difficult Terrain for others", () => {
  const scene = env.gridScene();
  const mouther = monster(scene, "Gibbering Mouther", { x: 4 });
  const guard = monster(scene, "Guard", { y: 3 });
  const rough = x => { const found = new Set(); CL.cloakDifficult(space(x), { document: guard }, {}, found); return [...found].map(t => t.document.id); };
  assert.deepEqual(rough(2), [mouther.id], "10 ft away");
  assert.deepEqual(rough(1), [], "15 ft away");
  const own = new Set();
  CL.cloakDifficult(space(3), { document: mouther }, {}, own);
  assert.equal(own.size, 0, "not for itself");
  mouther.actor.statuses.add("dead");
  assert.deepEqual(rough(2), []);
  assert.equal(BM.inEmanation({ i: 0, j: 0 }, { i: 0, j: 0, w: 1, h: 1 }, 2), false, "its own square");
  assert.equal(BM.inEmanation({ i: 2, j: 4 }, { i: 0, j: 0, w: 2, h: 2 }, 2), false, "a Large creature: 15 ft across");
  assert.equal(BM.inEmanation({ i: 3, j: 3 }, { i: 0, j: 0, w: 2, h: 2 }, 2), true, "diagonal, 10 ft");
});

test("the live Web Walker step sets up a dnd5e Spider and a Web area, checks them and removes both", async () => {
  const { webWalkerStep } = await import("../scripts/selftest-mm.mjs");
  SA.registerSpellAreaHooks((name, fn) => Hooks.on(name, fn));
  const scene = env.gridScene();
  const tokensBefore = scene.tokens.size;
  const results = [];
  // The live kit's t, as far as this step uses it.
  const t = {
    find2024: async (type, name) => ({ toObject: () => dnd5e2024("monsters", name) }),
    actor: async data => data,
    token: async (data, { x, y }) => env.mover(scene, { id: "spider", x, y, owner: false, actor: data }),
    check: async (name, { do: actions, expect }) => {
      for (const a of actions) await a();
      for (const [ok, what] of expect) results.push([ok(), typeof what === "function" ? what() : what]);
    }
  };
  await webWalkerStep(t, { SQ: GRID });
  assert.deepEqual(results.map(r => r[0]), [true, true, true], JSON.stringify(results));
  assert.equal(scene.regions.size, 0, "the Web area is removed");
  assert.equal(scene.tokens.size, tokensBefore, "the Spider is removed");
});

const E = await import("../scripts/execute.mjs");
/** Runs a plan and returns the options each Token#move call got. */
async function moveOptions(t, waypoints) {
  const calls = [], move = t.move;
  t.move = async (piece, options) => { calls.push(options ?? {}); return move(piece, options); };
  await E.executePlan({ tokenUuid: t.uuid, waypoints, from: "gm" });
  t.move = move;
  return calls;
}

test("a Ghost's move ignores walls even with wall crossing off; a Xorn's ignores them only for the burrow through stone", async () => {
  env.setSetting("wallCrossing", false);
  try {
    const scene = env.gridScene();
    wall(scene, 2);
    const ghost = monster(scene, "Ghost");
    assert.equal((await moveOptions(ghost, [at(4, "fly")]))[0]?.constrainOptions?.ignoreWalls, true);
    const guard = monster(scene, "Guard", { y: 1 });
    assert.equal((await moveOptions(guard, [{ ...at(1), y: GRID }]))[0]?.constrainOptions?.ignoreWalls, undefined);
  } finally { env.setSetting("wallCrossing", true); }
  const scene = env.gridScene();
  wall(scene, 2, "stone");
  const xorn = monster(scene, "Xorn");
  const opts = await moveOptions(xorn, [at(4, "burrow")]);
  assert.equal(opts.some(o => o.constrainOptions?.ignoreWalls), true);
  assert.equal(xorn.x, 4 * GRID);
});

test("a Spider whose turn starts in a Web area is asked for no save; a Guard is", async () => {
  const scene = env.gridScene();
  web(scene);
  const spider = monster(scene, "Spider");
  const guard = monster(scene, "Guard", { y: 1 });
  const combat = env.combatOn(scene);
  combat.join(spider); combat.join(guard);
  const saves = () => game.messages.contents.filter(m => m.flags?.[MODULE]?.purpose === "areaSave" || m.flags?.[MODULE]?.kind === "check").length;
  const before = saves();
  await SA.onAreaTurn(combat, { combatantId: "none", round: 1 }, { combatantId: `cb-${spider.id}`, round: 1 });
  assert.equal(saves(), before, "no save for the Spider");
  await SA.onAreaTurn(combat, { combatantId: `cb-${spider.id}`, round: 1 }, { combatantId: `cb-${guard.id}`, round: 1 });
  assert.equal(saves(), before + 1, "a Dexterity save card for the Guard");
});

test("0.81.0 MM Ice Walk: a White Dragon Wyrmling crosses ground the GM called ice or snow at no extra cost; a Guard pays it as Difficult Terrain", () => {
  const scene = env.gridScene();
  wall(scene, 2, "ice");
  const dragon = monster(scene, "White Dragon Wyrmling");
  dragon.width = dragon.height = 1;
  const iced = P.pricePlan(dragon, [at(4)]);
  assert.deepEqual([iced.end, iced.cost], [4, 20], "no extra cost");
  const guard = monster(scene, "Guard", { y: 1 });
  const walked = P.pricePlan(guard, [{ ...at(3), y: GRID }]);
  assert.deepEqual([walked.end, walked.cost], [3, 25], "the two squares of ice cost double");
  assert.equal(BM.iceWalker(["Ice Walk"]), true);
  assert.equal(BM.iceWalker(["Multiattack"]), false);
});

test("0.81.0 MM Amorphous: a Gray Ooze squeezes through a wall the GM called a narrow gap at no extra cost; a Guard is stopped", () => {
  const scene = env.gridScene();
  wall(scene, 2, "gap");
  const ooze = monster(scene, "Gray Ooze");
  // Speed 10 ft: two squares, the second beyond the gap.
  const slid = P.pricePlan(ooze, [at(2)]);
  assert.deepEqual([slid.end, slid.cost], [2, 10]);
  assert.equal(slid.walls.passes[0].type, "through");
  const guard = monster(scene, "Guard", { y: 1 });
  const walked = P.pricePlan(guard, [{ ...at(2), y: GRID }]);
  assert.ok(walked.end < 2, `the gap stops it; ended at ${walked.end}`);
  assert.equal(walked.wallAsk, null, "the answer is known: nobody is asked");
  assert.deepEqual(BM.squeezesThrough(["Amorphous"]), { difficult: false });
  assert.equal(BM.squeezesThrough(["Multiattack"]), null);
});

test("0.81.0 walkWalls: ice or snow lasts until the next wall, like Difficult Terrain; the GM's list offers ice and a narrow gap", () => {
  const ice = new Map([[2, [{ wall: { id: "i" }, side: "left", answer: { type: "ice", feet: 0 } }]]]);
  assert.deepEqual(WC.walkWalls(4, ice).ground, [null, null, "ice", "ice"]);
  const gap = new Map([[2, [{ wall: { id: "g" }, side: "left", answer: { type: "gap", feet: 0 } }]]]);
  assert.equal(WC.walkWalls(4, gap).length, 2, "a gap stops a creature that is not Amorphous");
  assert.deepEqual(WC.walkWalls(4, gap, { through: () => ({ difficult: false }) }).ground, [null, null, null, null], "squeezed through: normal ground beyond");
  assert.deepEqual([WC.GROUND.ice, WC.GROUND.gap], ["Ice or snow (Difficult Terrain; Ice Walk crosses it freely)", "Narrow gap (only Amorphous squeezes through)"]);
});

test("Halted (Sentinel): a halted Guard's walk is priced to stop where it stands", async () => {
  const scene = env.gridScene();
  const guard = monster(scene, "Guard");
  guard.actor.statuses = new Set(["fphalted"]); // as the Halted effect gives it (strikes.mjs)
  const p = P.pricePlan(guard, [at(2)]);
  assert.equal(p.end, 0, JSON.stringify({ end: p.end, why: p.why }));
  // Inside Spirit Guardians the Speed is read from the area, not from what is left: Halted still stops it where it stands.
  game.settings.register(MODULE, "movementEffects", { scope: "world", config: false, type: Boolean, default: true });
  const cleric = monster(scene, "Priest", { x: 3, y: 2, disposition: 1 });
  await cleric.setFlag(MODULE, "aura", { id: "spirit-guardians", excluded: [] });
  const slowed = P.pricePlan(guard, [at(2)]);
  assert.deepEqual([slowed.end, slowed.why], [0, "Halted (Sentinel)"]);
});

test("the GM's wall window: closing it is no error and saves nothing; the window names the side it is reached from", async () => {
  const scene = env.gridScene();
  env.plannerCanvas();
  const w = wall(scene, 2);
  const guard = monster(scene, "Guard");
  game.user = game.users.get("gm");
  env.dialogAnswer = null;
  await W.openWallWindow(guard, w.id, west);
  const shown = env.dialogs.at(-1).options;
  assert.equal(shown.rejectClose, false, "closed with the X: no error");
  assert.equal(scene.walls.get(w.id).getFlag(MODULE, "ground"), undefined, "nothing saved");
  assert.ok(shown.content.includes(`from the <b>${WC.sideName(across(2), west)}</b> side`), shown.content);
  assert.equal(WC.sideName(across(2), west), "west");
  assert.equal(WC.sideName([0, 0, GRID, 0], WC.sideOf([0, 0, GRID, 0], { x: 50, y: -50 })), "north");
});
