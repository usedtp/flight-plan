// Test Bench scenarios (0.22.0, rebuilt B41): shape, driven steps, registration, test cards. Run: node --test tests/scenarios.test.mjs
import assert from "node:assert/strict";
import { settle } from "./support/settle.mjs";
import { test } from "node:test";
import fs from "node:fs";
import { game, errors, env } from "./support/move-env.mjs";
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

// 0.27.5 installed run: createEmbeddedDocuments order is not stable, and the walls scenario answered the wrong wall (M4).
await test("walls scenario: the answered wall is the one by the fighter, whatever order Foundry returns", async () => {
  const walls = S.scenarios.find(s => s.id === "walls");
  globalThis.CONST.TOKEN_DISPOSITIONS ??= { FRIENDLY: 1, HOSTILE: -1 };
  globalThis.foundry.utils.mergeObject ??= (a, b) => Object.assign(a, b);
  for (const flip of [false, true]) {
    const scene = { createEmbeddedDocuments: async (type, list) => { const made = list.map((w, i) => ({ id: `w${i}`, ...w })); return flip ? made.reverse() : made; } };
    const t = { scene: async () => scene, actor: async data => ({ name: data.name }), token: async actor => ({ id: actor.name, parent: scene }), combat: async () => ({}) };
    const d = await walls.setup(t);
    assert.equal(d.real.c[1], 400, `real wall is beside the fighter (order flipped: ${flip}): ${d.real.c}`);
    assert.equal(d.open.c[1], 0, `open wall is the top one (order flipped: ${flip}): ${d.open.c}`);
  }
});

await test("every bar button a scenario presses is one the layout places", async () => {
  const { PLACE } = await import("../scripts/layout.mjs");
  const code = fs.readFileSync(new URL("../scripts/scenarios.mjs", import.meta.url), "utf8");
  const pressed = [...code.matchAll(/pressBar\(\w+(?:\.t)?, "([\w-]+)"/g)].map(m => m[1]);
  assert.ok(pressed.length >= 10, `found ${pressed.length} presses`);
  const extra = new Set(["pick", "wait", "plan", "fix", "goals", "choice"]);
  for (const name of pressed) assert.ok(PLACE[name] || extra.has(name) || /^goal-(attack|retreat|hide|protect|movement)$/.test(name), `"${name}" has no place on the bar`);
});

await test("the bar and map drivers are shared with the self-test, not copied", () => {
  for (const fn of ["mapClick", "keyPress", "pressBar", "barShows", "barStatus", "mapTexts", "fillWindow"]) assert.equal(typeof S[fn], "function", fn);
  const self = fs.readFileSync(new URL("../scripts/selftest.mjs", import.meta.url), "utf8");
  assert.ok(!/const clickMap = async/.test(self) && !/const press = async/.test(self) && !/const dialog = async/.test(self), "selftest.mjs imports the drivers");
});

// B41 (installed 0.27.3 run, and the f9b9e0c dry run): "What is beyond" closes first and saves the answer on the wall
// after a server round trip. fillWindow returned on close, so walls/answered read the wall too early (M13).
await test("fillWindow waits for what the window saves, not only for it to close", async () => {
  let saved = null;
  const field = { type: "select-one", tagName: "SELECT", value: "" };
  const app = {
    rendered: true, title: "What is beyond the wall?",
    element: { querySelector: sel => (sel === '[name="type"]' ? field : sel.startsWith("button") ? { click: () => { app.rendered = false; settle(3).then(() => { saved = field.value; }); } } : null) },
    close: async () => { app.rendered = false; }
  };
  globalThis.foundry ??= {};
  globalThis.foundry.applications ??= {};
  const before = globalThis.foundry.applications.instances;
  globalThis.foundry.applications.instances = new Map([["a", app]]);
  const t = {
    ok: (v, m) => assert.ok(v, m), equal: (a, b, m) => assert.equal(a, b, m),
    press: async (sel, { root }) => root.querySelector(sel).click(),
    // Turns instead of time, like usedtp Logger's t.until.
    until: async (fn, message) => {
      for (let i = 0; i < 100; i++) { const v = fn(); if (v) return v; await settle(1); }
      throw new Error(`timed out waiting for ${typeof message === "function" ? message() : message}`);
    }
  };
  try {
    await S.fillWindow(t, { title: "What is beyond", fields: { type: "swim" }, done: () => saved === "swim", saved: "the answer on the wall" });
    assert.equal(saved, "swim", "fillWindow returned before the answer was saved");
  } finally { globalThis.foundry.applications.instances = before; }
  const code = fs.readFileSync(new URL("../scripts/scenarios.mjs", import.meta.url), "utf8");
  const answered = code.slice(code.indexOf('id: "answered"'), code.indexOf("const teleport"));
  assert.match(answered, /fillWindow\([^)]*done:/, "walls/answered waits for the saved answer");
});

await test("nothing is registered without Test Bench, or for a player", () => {
  assert.equal(S.registerScenarios(), false);
  benchActive = true;
  env.setUser("p1");
  assert.equal(S.registerScenarios(), false);
  env.setUser("gm");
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
  env.scene({ _id: "bench", view: false, flags: { "usedtp-testbench": { module: "flight-plan" } } });
  env.scene({ _id: "real", view: false });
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
  env.logged.length = 0;
  hooked[0]({ speaker: {}, flags: { "flight-plan": { tokenUuid: "Scene.bench.Token.a" } }, updateSource() { throw new Error("boom"); } });
  assert.ok(errors().length, "logged");
});

// A dry run presses the installed bar, so a scenario that drives an old goal flow fails only after the release (B93, 0.31.0 228/1).
await test("a scenario picks a target or a weapon only for a goal whose bar has that row", async () => {
  const GC = await import("../scripts/goal-core.mjs");
  const code = fs.readFileSync(new URL("../scripts/scenarios.mjs", import.meta.url), "utf8");
  const calls = [...code.matchAll(/await goal\(d, h, "(\w+)"(?:, \{([^}]*)\})?\)/g)];
  assert.ok(calls.length >= 5, `found ${calls.length} goal calls`);
  for (const [, id, opts = ""] of calls) {
    if (/\btarget\b/.test(opts)) assert.ok(GC.ruleNow(id)?.target, `${id}: the bar has no Target row for this goal`);
    if (/\buse\b/.test(opts)) assert.ok(GC.ruleNow(id)?.use, `${id}: the bar has no With row for this goal`);
  }
});

// The reviewer's FAIL on B93: the Protect check expected a spot the module never ranks first.
await test("the Protect scenario's check passes on the spot the module ranks first, and on no other", async () => {
  const H = await import("../scripts/help-core.mjs");
  const step = S.scenarios.find(s => s.id === "goals").steps.find(x => x.id === "protect");
  const homes = new Map([["ft", [1, 5]], ["gt", [6, 5]], ["al", [3, 8]]]);
  const at = id => ({ x: homes.get(id)[0], y: homes.get(id)[1], name: id });
  const spots = H.guardSpots({ you: at("ft"), ally: at("al"), enemies: [at("gt")], protection: false, speed: 30, occupied: [at("al"), at("gt")], bounds: { width: 14, height: 10 } });
  assert.ok(spots.length >= 2, `two spots to tell apart: ${JSON.stringify(spots)}`);
  const was = globalThis.document;
  const run = spot => {
    const button = { dataset: { stand: `${spot.stand.x},${spot.stand.y}` }, textContent: `Spot 1${spot.line2}`, getAttribute: () => "true" };
    const text = textContent => ({ textContent });
    globalThis.document = { querySelector: sel => sel.includes("sspot") ? button : sel.includes("fp-fold")
      ? text("Help allies \u203a Protect an ally \u203a Test Ally") : text("Click the lit square to stand there, then Apply.") };
    return step.check({ token: { id: "al" }, homes });
  };
  try {
    const first = run(spots[0]);
    assert.equal(first.ok, true, `${JSON.stringify(spots[0])}: ${first.detail}`);
    assert.equal(run(spots[1]).ok, false, `the second spot must not pass: ${JSON.stringify(spots[1])}`);
  } finally { globalThis.document = was; }
});

// Live self-test 0.46.1 (2026-12-12): familiar-player/owl-on prepare timed out with the bar empty and the wizard selected.
// Another started combat in the world was shown just after the select (B111); the check tried again, prepare did not.
await test("a prepare that selects a creature shows the scenario's combat again and selects once more when the bar is gone", async t => {
  const step = S.scenarios.find(s => s.id === "familiar-player").steps.find(x => x.id === "owl-on");
  const ours = { id: "ours", turn: 0 }, other = { id: "other" };
  let shown = other, controls = 0;
  const token = { id: "wa", name: "Walk Wizard A", parent: { id: globalThis.canvas.scene.id },
    object: { controlled: false, center: { x: 0, y: 0 }, release() { this.controlled = false; } } };
  const h = {
    control: tk => { tk.object.controlled = true; if (++controls === 1) shown = other; }, // the world's other combat takes over once
    t: { until: async (fn, message) => {
      for (let i = 0; i < 20; i++) { if (fn()) return true; await settle(1); }
      throw new Error(`timed out waiting for ${typeof message === "function" ? message() : message}`);
    }, idle: async () => settle(1) }
  };
  // KIT-GAP: which combat Foundry shows (ui.combat), canvas.tokens, and the bar in the DOM; set here for this one case.
  const had = { combat: Object.getOwnPropertyDescriptor(game, "combat"), ui: globalThis.ui.combat, doc: globalThis.document,
    tokens: globalThis.canvas.tokens, pan: globalThis.canvas.animatePan, ready: globalThis.canvas.ready, raf: globalThis.requestAnimationFrame };
  // KIT-GAP: no drawn frames in Node; a frame here is one fake-timer tick.
  globalThis.requestAnimationFrame = fn => setTimeout(fn, 16);
  Object.defineProperty(game, "combat", { configurable: true, get: () => shown });
  globalThis.ui.combat = { initialize: ({ combat }) => { shown = combat; } };
  globalThis.canvas.tokens = { activate() {}, releaseAll() {} };
  globalThis.canvas.animatePan = () => {};
  globalThis.canvas.ready = true;
  globalThis.document = {
    querySelector: sel => (sel.endsWith(".fp-name") ? { textContent: shown === ours && token.object.controlled ? token.name : "" } : null),
    querySelectorAll: () => []
  };
  t.mock.timers.enable({ apis: ["setTimeout"] });
  try {
    let done = false, error = null;
    step.prepare({ combat: ours, ft: token }, h).then(() => { done = true; }, err => { error = err; });
    for (let i = 0; i < 200 && !done && !error; i++) { t.mock.timers.tick(200); await settle(1); }
    assert.equal(error?.message, undefined, "prepare finished");
    assert.ok(done, "prepare finished");
    assert.equal(controls, 2, "selected once more after the other combat took over");
  } finally {
    t.mock.timers.reset();
    if (had.combat) Object.defineProperty(game, "combat", had.combat); else delete game.combat;
    globalThis.ui.combat = had.ui; globalThis.document = had.doc;
    globalThis.canvas.tokens = had.tokens; globalThis.canvas.animatePan = had.pan; globalThis.canvas.ready = had.ready;
    if (had.raf) globalThis.requestAnimationFrame = had.raf; else delete globalThis.requestAnimationFrame;
  }
});
