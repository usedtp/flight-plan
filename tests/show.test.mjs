// B94 and 26.5 (05 26.2 to 26.5): Show a creature from the combat tracker and lists, and same-name numbers.
// Run: node --test --test-reporter=spec tests/show.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { flightWorld } from "./support/world.mjs";

const env = flightWorld();
const core = await import("../scripts/show-core.mjs");
const S = await import("../scripts/show.mjs");
const { registerFeatureSettings } = await import("../scripts/features.mjs");
const { keepFrames } = await import("../scripts/selftest-show.mjs");

test("N6 showPlan: what a click shows", () => {
  const plan = o => core.showPlan({ observer: true, visible: true, hidden: false, sameScene: true, isGM: true, ...o });
  assert.deepEqual(plan({}), { sheet: true, pan: true, ping: "local" }, "0.71.0: the GM's ping shows on the GM's screen only");
  assert.deepEqual(plan({ hidden: true }), { sheet: true, pan: true, ping: "local" });
  assert.deepEqual(plan({ isGM: false }), { sheet: true, pan: true, ping: "all" });
  assert.deepEqual(plan({ isGM: false, observer: false }), { sheet: false, pan: true, ping: "all" });
  assert.deepEqual(plan({ sameScene: false }), { sheet: true, pan: false, ping: null });
  assert.deepEqual(plan({ sameScene: false, observer: false, isGM: false }), { sheet: false, pan: false, ping: null });
  assert.deepEqual(plan({ visible: false, isGM: false }), { sheet: true, pan: false, ping: null });
});

test("N7 sameNameNumbers", () => {
  assert.deepEqual(core.sameNameNumbers(["Goblin", "Goblin", "Bugbear", "Goblin 2"]), ["Goblin 1", "Goblin 3", "Bugbear", "Goblin 2"]);
  assert.deepEqual(core.sameNameNumbers(["Goblin"]), ["Goblin"]);
  assert.deepEqual(core.sameNameNumbers(["Goblin 1", "Goblin 2", "Goblin"]), ["Goblin 1", "Goblin 2", "Goblin 3"]);
  assert.deepEqual(core.sameNameNumbers(["Goblin 2", "Goblin 2"]), ["Goblin 2", "Goblin 2"]);
  assert.deepEqual(core.sameNameNumbers(["Wolf", "Goblin"]), ["Wolf", "Goblin"]);
});

/** A scene with a creature, its sheet counted and a local ping recorded. */
function stage({ observer = true, hidden = false } = {}) {
  const scene = env.gridScene();
  const t = env.mover(scene, { id: "goblin", x: 300, y: 400, owner: false, hidden });
  const seen = { sheets: 0, local: [], notes: [] };
  t.actor.sheet = { render: force => { seen.sheets += force ? 1 : 0; } };
  t.actor.testUserPermission = () => observer;
  canvas.controls = { drawPing: p => { seen.local.push(p); } };
  ui.notifications.info = m => seen.notes.push(m);
  return { scene, t, seen };
}

test("a hidden token is pinged on this screen only (26.3, the 0.49.0 bug)", async () => {
  const { t, seen } = stage({ hidden: true });
  await S.showCreature("goblin");
  assert.equal(seen.sheets, 1);
  assert.deepEqual(canvas.pans, [{ x: t.object.center.x, y: t.object.center.y }]);
  assert.deepEqual(canvas.pings, [], "no broadcast ping");
  assert.deepEqual(seen.local, [t.object.center]);
});

test("a visible token: a player's Show pings for everyone, the GM's on the GM's screen only (0.71.0)", async () => {
  const { t, seen } = stage();
  globalThis.game.user = globalThis.game.users.get("p1");
  try {
    await S.showCreature("goblin");
    assert.deepEqual(canvas.pings, [t.object.center]);
    assert.deepEqual(seen.local, []);
  } finally { globalThis.game.user = globalThis.game.users.get("gm"); }
  const gm = stage();
  await S.showCreature("goblin");
  assert.deepEqual(canvas.pings, [], "the GM's ping is not sent to players");
  assert.deepEqual(gm.seen.local, [gm.t.object.center]);
});

test("without Observer: no sheet, map and ping only", async () => {
  const { seen } = stage({ observer: false });
  await S.showCreature("goblin");
  assert.equal(seen.sheets, 0);
  assert.equal(canvas.pans.length, 1);
  assert.equal(canvas.pings.length + seen.local.length, 1);
});

test("a token on another scene: the sheet only, with a note", async () => {
  const { t, seen } = stage();
  env.gridScene();
  await S.showToken(t, t.actor);
  assert.equal(seen.sheets, 1);
  assert.deepEqual(canvas.pans, []);
  assert.deepEqual(canvas.pings, []);
  assert.deepEqual(seen.notes, ["Not on this scene"]);
});

test("a token this user cannot see: no map move and no ping", async () => {
  const { t, seen } = stage();
  Object.defineProperty(t.object, "isVisible", { get: () => false, configurable: true });
  await S.showCreature("goblin");
  assert.equal(seen.sheets, 1, "the sheet still opens");
  assert.deepEqual(canvas.pans, []);
  assert.deepEqual(canvas.pings, []);
  assert.deepEqual(seen.local, []);
});

/* ---- the combat tracker ---- */

/** A tracker row and its root, enough for the Show button and name clicks (no DOM in Node). */
function tracker(combatants) {
  const rows = combatants.map(c => {
    const row = { html: "", dataset: { combatantId: c.id },
      querySelector: sel => (sel === ".fp-show" && row.html.includes("fp-show") ? {} : null),
      insertAdjacentHTML: (where, html) => { row.html += html; } };
    return row;
  });
  const listeners = {};
  const root = { querySelectorAll: () => rows, addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); } };
  /** A click on the part `sel` of a row, as the capture listener gets it. */
  const fire = async (type, id, sel) => {
    const row = rows.find(r => r.dataset.combatantId === id);
    const node = { closest: s => (s === "[data-combatant-id]" ? row : s.split(",").map(x => x.trim()).includes(sel) ? node : null) };
    const event = { type, target: node, stopped: false, stopPropagation() { this.stopped = true; }, preventDefault() {} };
    for (const fn of listeners[type] ?? []) await fn(event);
    return event;
  };
  return { rows, root, fire };
}

function trackerStage(mode) {
  registerFeatureSettings();
  env.setSetting("trackerShow", mode);
  const s = stage();
  const combat = env.combatOn(s.scene);
  const c = combat.join(s.t);
  const app = { viewed: combat };
  let controlled = 0;
  s.t.object.control = () => { controlled++; return true; };
  return { ...s, c, app, controlled: () => controlled, ...tracker([c]) };
}

test("setting icon: each row gets one Show button, clicking it shows; the name is left to Foundry", async () => {
  const s = trackerStage("icon");
  S.addShowControls(s.app, s.root);
  S.addShowControls(s.app, s.root);
  assert.equal(s.rows[0].html.match(/data-action="fpShowCreature"/g)?.length, 1, s.rows[0].html);
  assert.match(s.rows[0].html, /title="Show: sheet, map and ping"/);
  assert.equal((await s.fire("click", s.c.id, ".token-name")).stopped, false);
  assert.equal(s.seen.sheets, 0);
  assert.equal((await s.fire("click", s.c.id, ".fp-show")).stopped, true);
  assert.equal(s.seen.sheets, 1, "one listener, one show");
  assert.equal(canvas.pings.length + (s.seen.local?.length ?? 0), 1);
});

test("setting name: no button; a click on the name shows and controls, a double click does nothing more", async () => {
  const s = trackerStage("name");
  S.addShowControls(s.app, s.root);
  assert.equal(s.rows[0].html, "");
  assert.equal((await s.fire("click", s.c.id, "button")).stopped, false, "the row's own buttons stay Foundry's");
  assert.equal(s.seen.sheets, 0);
  assert.equal((await s.fire("click", s.c.id, ".token-name")).stopped, true);
  assert.equal(s.seen.sheets, 1);
  assert.equal(s.controlled(), 1);
  assert.equal((await s.fire("dblclick", s.c.id, ".token-name")).stopped, true);
  assert.equal(s.seen.sheets, 1);
});

/* ---- same names (26.5) ---- */

function goblins(n, { setting = true, hidden = false } = {}) {
  registerFeatureSettings();
  env.setSetting("numberSameNames", setting);
  const scene = env.gridScene();
  const combat = env.combatOn(scene);
  const tokens = [], combatants = [];
  for (let i = 0; i < n; i++) {
    const t = env.mover(scene, { id: `g${i}`, x: i * 100, owner: false, hidden: hidden && i === 1 });
    t.name = "Goblin";
    tokens.push(t);
    combatants.push(combat.join(t));
  }
  return { scene, combat, tokens, combatants };
}

test("two combatants with the same name are numbered, on the token and the tracker", async () => {
  const s = goblins(2, { hidden: true });
  await Promise.all(s.combatants.map(c => S.onCombatantCreated(c)));
  assert.deepEqual(s.tokens.map(t => t.name), ["Goblin 1", "Goblin 2"], "hidden ones are counted");
  assert.deepEqual(s.combatants.map(c => c.name), ["Goblin 1", "Goblin 2"]);
});

test("numbering is off with the setting, in a kept-names run, and for one of a name", async () => {
  const off = goblins(2, { setting: false });
  await S.onCombatantCreated(off.combatants[1]);
  assert.deepEqual(off.tokens.map(t => t.name), ["Goblin", "Goblin"]);
  const kept = goblins(2);
  globalThis.flightPlanKeepNames = true;
  try { await S.onCombatantCreated(kept.combatants[1]); } finally { delete globalThis.flightPlanKeepNames; }
  assert.deepEqual(kept.tokens.map(t => t.name), ["Goblin", "Goblin"]);
  const one = goblins(1);
  await S.onCombatantCreated(one.combatants[0]);
  assert.equal(one.tokens[0].name, "Goblin");
});

test("only the active GM numbers", async () => {
  const s = goblins(2);
  const gm = game.user;
  game.user = game.users.get("p1");
  try { await S.onCombatantCreated(s.combatants[1]); } finally { game.user = gm; }
  assert.deepEqual(s.tokens.map(t => t.name), ["Goblin", "Goblin"]);
});

test("the feature hooks draw the tracker buttons and number new combatants", async () => {
  const src = await (await import("node:fs/promises")).readFile(new URL("../scripts/features.mjs", import.meta.url), "utf8");
  assert.match(src, /hook\("renderCombatTracker", addShowControls/);
  assert.match(src, /hook\("createCombatant", onCombatantCreated/);
});

test("the names in the GM's readied list call the same Show (05 26.2)", async () => {
  const { readiedBar } = await import("../scripts/ready-panel.mjs");
  const entries = () => [{ tokenUuid: "u", id: "gob", name: "Goblin <1>", playerOwned: false, turnIndex: 0,
    ready: { label: "Scimitar", trigger: { type: "reach" } } }];
  const { top } = readiedBar({ isOwner: false }, { gm: true, entries, layout: "box", view: "line", folds: {} });
  assert.match(top, /<span class="fp-showname" role="button" tabindex="0" data-fp="showname" data-token="gob"[^>]*>Goblin &lt;1&gt;<\/span>: Scimitar\. When /);
  const wire = await (await import("node:fs/promises")).readFile(new URL("../scripts/panel-wire.mjs", import.meta.url), "utf8");
  assert.match(wire, /querySelectorAll\("\[data-fp=who\], \[data-fp=showname\]"\)/);
});

test("the live numbering step renames its creatures before they join the combat (t.token takes no name)", async () => {
  const src = await (await import("node:fs/promises")).readFile(new URL("../scripts/selftest-show.mjs", import.meta.url), "utf8");
  const renamed = src.indexOf('await doc.update({ name: "Test Twin" });'), joined = src.indexOf('combat.createEmbeddedDocuments("Combatant"');
  assert.ok(renamed > 0 && joined > renamed, `renamed ${renamed}, joined ${joined}`);
});

// M76: a Browser pane that is not painting draws no frames; the live suite then drives the canvas itself.
function rig() {
  const r = { now: 1000, frames: [], ticks: [], tick: null, ended: false };
  r.stop = keepFrames({
    ticker: { update: t => r.ticks.push(t) }, now: () => r.now,
    frame: fn => r.frames.push(fn),
    clock: fn => { r.tick = fn; return () => { r.ended = true; }; }
  });
  r.draw = () => r.frames.splice(0).forEach(fn => fn());
  return r;
}

test("M76: with no frame from the page the clock drives the canvas", () => {
  const r = rig();
  r.now += 300; r.tick();
  assert.deepEqual(r.ticks, [1300]);
});

test("M76: while the page draws frames the clock stays out of the way", () => {
  const r = rig();
  r.now += 300; r.draw(); r.now += 100; r.tick();
  assert.deepEqual(r.ticks, []);
});

test("M76: stop ends the clock and the frame loop", () => {
  const r = rig();
  r.stop();
  assert.equal(r.ended, true);
  r.draw();
  assert.equal(r.frames.length, 0, "no new frame is asked for");
});
