// Mounts (0.18.0). Run: node tests/mounts.mjs
import assert from "node:assert/strict";
import { escapeHTML } from "./support/foundry.mjs";
import "./support/logger.mjs";
let pass = 0, failN = 0;
const test = async (name, fn) => { try { await fn(); pass++; console.log("ok  ", name); } catch (e) { failN++; console.log("FAIL", name, "\n   ", e.stack); } };

const GRID = 100;
const errors = [], notes = [], settings = new Map(), cards = [];
const logger = { error: (m, e) => errors.push([m, e?.message]), warn() {}, info() {}, debug() {},
  guard: async (label, fn) => { try { return await fn(); } catch (err) { errors.push([label, err.message]); } } };
globalThis.foundry = { utils: { escapeHTML, randomID: () => "x", deepClone: o => structuredClone(o) } };
globalThis.ui = { notifications: { warn: m => notes.push(m), info: m => notes.push(m) } };
globalThis.Hooks = { on() {}, once() {} };
globalThis.CONST = { GRID_TYPES: { GRIDLESS: 0 } };
globalThis.CONFIG = { DND5E: { movementTypes: { walk: {} } }, Token: { movement: { actions: {} } }, Canvas: {} };
globalThis.canvas = { scene: null, grid: { size: GRID, distance: 5, type: 1, getCenterPoint: o => ({ x: o.j * GRID + 50, y: o.i * GRID + 50 }),
  measurePath: ([a, b]) => ({ distance: Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) / GRID * 5 }) } };
globalThis.ChatMessage = { getWhisperRecipients: () => [{ id: "gm" }], create: async d => { cards.push(d); return d; } };
const users = [{ id: "gm", isGM: true }];
users.get = id => users.find(u => u.id === id);
globalThis.game = {
  user: { id: "gm", name: "GM", isGM: true, isActiveGM: true }, users, messages: new Map(), time: { worldTime: 1000 },
  modules: { get: id => (id === "usedtp-logger" ? { api: { register: () => logger } } : null) },
  settings: { get: (m, k) => settings.get(k) }
};

const core = await import("../scripts/mounts-core.mjs");
const { companionInfo, movesWith } = await import("../scripts/companion-core.mjs");
const M = await import("../scripts/mounts.mjs");
const { occupantAt } = await import("../scripts/spaces.mjs");
const { keep } = await import("../scripts/tokens.mjs");

const scene = { id: "s1", tokens: [] };
scene.tokens.find = Array.prototype.find;
canvas.scene = scene;
const withFlags = obj => {
  const flags = {};
  return Object.assign(obj, { getFlag: (m, k) => flags[k], setFlag: async (m, k, v) => { flags[k] = structuredClone(v); }, unsetFlag: async (m, k) => { delete flags[k]; } });
};
function creature(id, { x, y = 0, size = "med", speed = 30, w = 1, type = "humanoid", items = [] } = {}) {
  const actor = withFlags({ uuid: `Actor.${id}`, name: id, statuses: new Set(), items: items.map(name => ({ name })),
    system: { traits: { size }, details: { type: { value: type } }, abilities: { int: { value: 2 } }, attributes: { hp: { value: 10 }, movement: { speeds: { walk: speed } } } } });
  const t = withFlags({ id, uuid: `Token.${id}`, name: id, actor, parent: scene, hidden: false, disposition: 1, movementHistory: [],
    _source: { x: x * GRID, y: y * GRID, elevation: 0, width: w, height: w },
    getOccupiedGridSpaceOffsets: d => {
      const out = [];
      for (let i = 0; i < d.width; i++) for (let j = 0; j < d.height; j++) out.push({ i: Math.round(d.y / GRID) + j, j: Math.round(d.x / GRID) + i });
      return out;
    },
    update: async c => Object.assign(t, c),
    move: async ([p]) => { Object.assign(t._source, { x: p.x, y: p.y, elevation: p.elevation }); return true; } });
  scene.tokens.push(t);
  return t;
}
const reset = () => { scene.tokens.length = 0; settings.clear(); cards.length = 0; notes.length = 0; };

await test("size, cost and reasons", () => {
  assert.equal(core.bigEnough("med", "lg"), true);
  assert.equal(core.bigEnough("med", "med"), false);
  assert.equal(core.bigEnough("med", "med", true), true);
  assert.equal(core.mountCost(35), 17);
  assert.equal(core.costBlock({ speed: 30, left: 15 }), null);
  assert.equal(core.costBlock({ speed: 30, left: 10 }), "Needs 15 ft, 10 ft left");
  assert.equal(core.costBlock({ speed: 0, left: 30 }), "Speed 0");
  assert.equal(core.costBlock({ speed: 30, left: 30, prone: true }), "Prone: stand up first");
  assert.equal(core.costBlock({ speed: 30, left: 30, prone: true, proneMount: "allowed" }), null);
  assert.equal(core.seatBlock({ riders: [1] }), "Already has a rider");
  assert.equal(core.seatBlock({ riders: [1], multiRider: true }), null);
  assert.equal(core.seatBlock({ riders: [1], carpet: true }), null);
});

await test("Influence: DC, check, attitude, wait, saddle", () => {
  assert.equal(core.influenceDc(2), 15);
  assert.equal(core.influenceDc(18), 18);
  assert.equal(core.influenceSkill("beast"), "ani");
  assert.equal(core.influenceSkill("dragon"), "per");
  assert.equal(core.attitudeMode("friendly"), "advantage");
  assert.equal(core.attitudeMode("hostile"), "disadvantage");
  assert.equal(core.attitudeMode("indifferent"), null);
  assert.equal(core.waitText(core.waitLeft(1000 + core.INFLUENCE_WAIT, 1000)), "24 hours");
  assert.equal(core.needsSaddle({ fly: 60 }, []), true);
  assert.equal(core.needsSaddle({ fly: 60 }, ["Exotic Saddle"]), false);
  assert.equal(core.needsSaddle({ walk: 60 }, []), false);
});

await test("mount: link, centered on the mount, shared space; controlled counts as the rider's companion", async () => {
  reset();
  const hero = creature("hero", { x: 0 }), horse = creature("horse", { x: 1, size: "lg", w: 2, type: "beast" });
  assert.deepEqual(M.rideable(hero).map(t => t.id), ["horse"]);
  assert.equal(M.accepts(horse, hero), null);
  await M.setAccepts(horse, "trained");
  assert.deepEqual(M.accepts(horse, hero), { trained: true });
  assert.equal(await M.doMount(hero, horse, { control: "controlled" }), true);
  assert.equal(hero.getFlag("flight-plan", "mountedOn"), "horse");
  assert.deepEqual([hero._source.x, hero._source.y], [150, 50]);
  assert.equal(M.controlOf(horse), "controlled");
  assert.equal(companionInfo(horse).type, "mount");
  assert.equal(occupantAt(horse, { x: 100, y: 0 }), null);
  assert.equal(M.mountBlock(hero, horse), "Already mounted");
});

await test("an untrained mount is independent; one rider unless the house rule", async () => {
  reset();
  const hero = creature("hero", { x: 0 }), pal = creature("pal", { x: 1, y: 2 }), elk = creature("elk", { x: 1, size: "lg", w: 2 });
  await M.setAccepts(elk, "untrained");
  await M.doMount(hero, elk, { control: "controlled" });
  assert.equal(M.controlOf(elk), "independent");
  assert.equal(companionInfo(elk), null);
  assert.equal(M.mountBlock(pal, elk), "Already has a rider");
  settings.set("homebrew", true); settings.set("multiRider", true);
  assert.equal(M.mountBlock(pal, elk), null);
});

await test("dismount: a free space within 5 ft, not in the mount's space", async () => {
  reset();
  const hero = creature("hero", { x: 0 }), horse = creature("horse", { x: 1, size: "lg", w: 2 });
  await M.setAccepts(horse, "trained");
  await M.doMount(hero, horse);
  assert.equal(M.landingFree(hero, horse, { x: 100, y: 0 }), false);
  assert.equal(M.landingFree(hero, horse, { x: 300, y: 0 }), true);
  assert.equal(M.landingFree(hero, horse, { x: 600, y: 0 }), false);
  assert.equal(await M.doDismount(hero, { x: 300, y: 0 }), true);
  assert.equal(hero.getFlag("flight-plan", "mountedOn"), undefined);
  assert.equal(horse.getFlag("flight-plan", "rider"), undefined);
  assert.equal(hero._source.x, 300);
});

await test("the rider follows; a mount that falls or teleports leaves it", async () => {
  reset();
  const hero = creature("hero", { x: 0 }), horse = creature("horse", { x: 1, size: "lg", w: 2 });
  await M.setAccepts(horse, "trained");
  await M.doMount(hero, horse);
  await M.onMountMove(horse, { passed: { waypoints: [{ x: 500, y: 0, elevation: 0, action: "walk" }] } }, {});
  assert.deepEqual([hero._source.x, hero._source.y], [550, 50]);
  Object.assign(horse._source, { x: 800 });
  await M.onMountMove(horse, { passed: { waypoints: [{ x: 800, y: 0, elevation: 0, action: "blink" }] } }, {});
  assert.equal(M.mountOf(hero), null);
  assert.equal(hero._source.x, 550);
});

await test("a rider that teleports arrives unmounted", async () => {
  reset();
  const hero = creature("hero", { x: 0 }), horse = creature("horse", { x: 1, size: "lg", w: 2 });
  await M.setAccepts(horse, "trained");
  await M.doMount(hero, horse);
  await M.onMountMove(hero, { passed: { waypoints: [{ x: 900, y: 0, elevation: 0, action: "blink" }] } }, {});
  assert.equal(M.mountOf(hero), null);
});

await test("Saddle of the Cavalier: no save unless the rider is Incapacitated", async () => {
  reset();
  const hero = creature("hero", { x: 0, items: [core.SADDLE_NAME] }), horse = creature("horse", { x: 1, size: "lg", w: 2 });
  await M.setAccepts(horse, "trained");
  await M.doMount(hero, horse);
  cards.length = 0;
  await M.askToStayOn(hero, "Pushed.");
  assert.match(cards.at(-1).content, /no save/);
});

await test("a controlled mount moves on its rider's turn; not while the rider is Incapacitated", async () => {
  reset();
  const hero = creature("hero", { x: 0 }), horse = creature("horse", { x: 1, size: "lg", w: 2 });
  await M.setAccepts(horse, "trained");
  await M.doMount(hero, horse, { control: "controlled" });
  const combat = { combatants: [{ id: "a", token: hero, tokenId: "hero" }, { id: "b", token: horse, tokenId: "horse" }] };
  assert.equal(movesWith(combat, horse).id, "a");
  hero.actor.statuses.add("incapacitated");
  assert.equal(movesWith(combat, horse), null);
  settings.set("mounts", false);
  assert.equal(companionInfo(horse), null);
});

await test("plan points keep Mount here and Dismount here", () => {
  const w = keep({ x: 1, y: 2, fpMount: { id: "m", control: "controlled" }, fpDismount: true });
  assert.deepEqual([w.fpMount.id, w.fpDismount], ["m", true]);
});

await test("an error in a mount follow reaches the logger", async () => {
  reset();
  const hero = creature("hero", { x: 0 }), horse = creature("horse", { x: 1, size: "lg", w: 2 });
  await M.setAccepts(horse, "trained");
  await M.doMount(hero, horse);
  assert.deepEqual(errors, []);
  hero.move = async () => { throw new Error("boom"); };
  await M.onMountMove(horse, { passed: { waypoints: [{ x: 500, y: 0, elevation: 0 }] } }, {});
  assert.deepEqual(errors, [["mount follow", "boom"]]);
});

console.log(`\n${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
