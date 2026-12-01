// Test Bench scenarios (0.22.0, rebuilt B41): shape, driven steps, registration, test cards. Run: node tests/scenarios.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
let pass = 0, failN = 0;
const test = async (name, fn) => { try { await fn(); pass++; console.log("ok  ", name); } catch (e) { failN++; console.log("FAIL", name, "\n   ", e.stack); } };
// The same mocked Foundry as tests/movement.mjs.
const src = fs.readFileSync(new URL("./movement.mjs", import.meta.url), "utf8");
const mock = src.slice(src.indexOf("const GRID = 100;"), src.indexOf('await test("Speed for each movement type"'));
const body = mock.replaceAll('await import("../', `await import("${new URL("..", import.meta.url).href}`);
const AsyncFunction = (async () => {}).constructor;
const env = await new AsyncFunction(`${body}
return { game, errors };`)();
const { game, errors } = env;
const S = await import("../scripts/scenarios.mjs");

const registered = [];
let benchActive = false;
let registerFails = false;
const get = game.modules.get.bind(game.modules);
game.modules.get = id => (id === "usedtp-testbench"
  ? { active: benchActive, api: { register: (...a) => { if (registerFails) throw new Error("bad scenario"); registered.push(a); } } }
  : get(id));
const hooked = [];
const on = globalThis.Hooks.on;
globalThis.Hooks.on = (name, fn) => { if (name === "preCreateChatMessage") hooked.push(fn); return on(name, fn); };

await test("every scenario has what Test Bench requires, with unique ids", () => {
  const ids = S.scenarios.map(s => s.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const s of S.scenarios) {
    assert.ok(s.id && s.title && typeof s.setup === "function" && s.steps.length, s.id);
    assert.equal(new Set(s.steps.map(x => x.id)).size, s.steps.length, `${s.id}: step ids`);
    for (const step of s.steps) assert.ok(step.id && step.instruction && step.expected, `${s.id}/${step.id}`);
    assert.ok(s.settings.some(x => x.key === "enabled" && x.value === true), `${s.id}: module on`);
  }
});

// B41 rebuild (M18): prepare drives the bar, Mick only looks. Every step's check confirms what prepare left on screen.
await test("every step is driven by prepare and confirmed by check", () => {
  for (const s of S.scenarios) for (const step of s.steps) {
    assert.equal(typeof step.prepare, "function", `${s.id}/${step.id}: prepare`);
    assert.equal(typeof step.check, "function", `${s.id}/${step.id}: check`);
  }
});

await test("no instruction asks the GM to select, click, press, pick or type", () => {
  const verbs = /\b(select|click|press|pick|choose|type|tick|drag|plan path|open the)\b/i;
  for (const s of S.scenarios) for (const step of s.steps) {
    assert.ok(!verbs.test(step.instruction), `${s.id}/${step.id}: "${step.instruction}"`);
    assert.ok(/^Look/.test(step.instruction), `${s.id}/${step.id}: starts with Look: "${step.instruction}"`);
  }
});

await test("the new bar is covered: picker, goals with lit squares, How and Avoid rows, Waiting for you", () => {
  const ids = S.scenarios.map(s => s.id);
  for (const id of ["picker", "goals", "avoid", "waiting"]) assert.ok(ids.includes(id), `scenario ${id}: ${ids}`);
});

await test("every bar button a scenario presses is one the layout places", async () => {
  const { PLACE } = await import("../scripts/layout.mjs");
  const code = fs.readFileSync(new URL("../scripts/scenarios.mjs", import.meta.url), "utf8");
  const pressed = [...code.matchAll(/pressBar\(\w+(?:\.t)?, "([\w-]+)"/g)].map(m => m[1]);
  assert.ok(pressed.length >= 10, `found ${pressed.length} presses`);
  const extra = new Set(["pick", "wait", "plan", "fix", "goals"]);
  for (const name of pressed) assert.ok(PLACE[name] || extra.has(name) || /^goal-(next|range|area|away|retreat|hide|hazard|free|protect|there)$/.test(name), `"${name}" has no place on the bar`);
});

await test("the bar and map drivers are shared with the self-test, not copied", () => {
  for (const fn of ["mapClick", "keyPress", "pressBar", "barShows", "barStatus", "mapTexts", "fillWindow"]) assert.equal(typeof S[fn], "function", fn);
  const self = fs.readFileSync(new URL("../scripts/selftest.mjs", import.meta.url), "utf8");
  assert.ok(!/const clickMap = async/.test(self) && !/const press = async/.test(self) && !/const dialog = async/.test(self), "selftest.mjs imports the drivers");
});

await test("nothing is registered without Test Bench, or for a player", () => {
  assert.equal(S.registerScenarios(), false);
  benchActive = true;
  game.user.isGM = false;
  assert.equal(S.registerScenarios(), false);
  game.user.isGM = true;
  assert.equal(registered.length, 0);
  assert.equal(hooked.length, 0);
});

await test("registers once its scenarios and one card hook", () => {
  assert.equal(S.registerScenarios(), true);
  assert.equal(S.registerScenarios(), true);
  assert.deepEqual(registered.map(r => r[0]), ["flight-plan", "flight-plan"]);
  assert.equal(registered[0][1], S.scenarios);
  assert.equal(hooked.length, 1);
});

await test("a card about a creature on a test scene is given that scene; others are left alone", () => {
  game.scenes = new Map([
    ["bench", { flags: { "usedtp-testbench": { module: "flight-plan" } } }],
    ["real", { flags: {} }]
  ]);
  const card = flags => {
    const m = { speaker: { alias: "Flight Plan" }, flags: { "flight-plan": flags }, updateSource: c => { m.speaker.scene = c["speaker.scene"]; } };
    return m;
  };
  const mine = card({ tokenUuid: "Scene.bench.Token.a" });
  assert.equal(S.stampCard(mine), true);
  assert.equal(mine.speaker.scene, "bench");
  const grant = card({ npc: "Scene.bench.Token.b" });
  assert.equal(S.stampCard(grant), true);
  const real = card({ tokenUuid: "Scene.real.Token.a" });
  assert.equal(S.stampCard(real), false);
  assert.equal(real.speaker.scene, undefined);
  assert.equal(S.stampCard({ speaker: {}, flags: {} }), false);
});

await test("an error while marking a card reaches the logger", () => {
  errors.length = 0;
  hooked[0]({ speaker: {}, flags: { "flight-plan": { tokenUuid: "Scene.bench.Token.a" } }, updateSource() { throw new Error("boom"); } });
  assert.ok(errors.length, "logged");
});

console.log(`${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
