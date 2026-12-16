// B67 30A: "You can still" (05f 30.1 to 30.5). Run: node --test --test-reporter=spec tests/coach.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { flightWorld } from "./support/world.mjs";
import { settle } from "./support/settle.mjs";

const env = flightWorld();
const GT = await import("../scripts/goal-tree.mjs");
const C = await import("../scripts/coach-core.mjs");
const T = await import("../scripts/turn-core.mjs");

const feat = (name, extra = {}) => ({ type: "feat", name, system: {}, ...extra });
const longsword = { type: "weapon", name: "Longsword", system: { equipped: true, type: { value: "martialM" } } };
const fighter = () => ({
  ...GT.summarise({ type: "character", name: "Test Fighter", items: [longsword, feat("Extra Attack"), feat("Second Wind")], system: {} }),
  grants: [{ name: "Action Surge", label: "Action Surge: one more Action", gives: { action: 1 }, uses: 1 }]
});
const left = (more = {}) => ({ used: true, action: true, bonus: true, reaction: true, feet: 30, attacks: 0, haste: false, ...more });
const goals = (tree, group) => (tree.groups.find(g => g.id === group)?.goals ?? []).map(g => g.id);
const all = tree => tree.groups.flatMap(g => g.goals);

test("30.1 still tree: only what can still be paid for, attack k of n, no disabled or grey", () => {
  const f = fighter();
  const l = left({ action: false, attacks: 1, feet: 15 });
  const tree = C.stillTree(GT.goalTree(f), l, f);
  assert.equal(tree.heading, "You can still:");
  assert.deepEqual(goals(tree, "hurt"), ["attack"]);
  assert.equal(all(tree).find(g => g.id === "attack").line2, "Attack 2 of 2");
  assert.ok(goals(tree, "help").includes("healing"), `help: ${goals(tree, "help")}`);
  assert.deepEqual(C.stillLevel3("healing", "single", f, l).map(r => r.name), ["Second Wind"]);
  for (const id of ["dodge", "help", "hide"]) assert.ok(!all(tree).some(g => g.id === id), `${id} is gone`);
  assert.ok(!/"(disabled|grey)"/.test(JSON.stringify(tree)));
});

test("30.1 nothing used: the list is today's", () => {
  const f = fighter();
  const tree = C.stillTree(GT.goalTree(f), C.leftOf({ steps: [], speed: 30 }), f);
  assert.equal(tree.heading, "What do you want to do?");
  assert.deepEqual(tree.groups, GT.goalTree(f).groups);
});

test("30.1 grapple and shove stay while an attack of the Action remains", () => {
  const f = fighter();
  const one = C.stillTree(GT.goalTree(f), left({ action: false, attacks: 1 }), f);
  assert.deepEqual(goals(one, "hinder"), ["grapple", "shove"]);
  const none = C.stillTree(GT.goalTree(f), left({ action: false, attacks: 0 }), f);
  assert.deepEqual(goals(none, "hinder"), []);
});

test("30.1 leftOf: actions, bonus, reaction, feet and attacks from the turn steps", () => {
  const steps = T.turnSteps([], { goal: "attack", goalLabel: "Attack", use: "Longsword", useId: "l", n: 2, cost: "action", things: [] });
  const l = C.leftOf({ steps, speed: 30, moved: 10, planned: 5 });
  assert.deepEqual([l.used, l.action, l.bonus, l.reaction, l.feet, l.attacks], [true, false, true, true, 15, 1]);
  assert.equal(C.leftOf({ steps: [{ cost: "bonus" }], speed: 30, reaction: true }).reaction, false);
  assert.equal(C.leftOf({ steps: [], speed: 30, moved: 5 }).used, true, "walking is using something");
});

test("30.2 grants: Action Surge gives the Action back, Dash the Speed again, Haste a limited action", () => {
  const used = [{ cost: "action", id: "s1" }];
  assert.equal(C.leftOf({ steps: used, uses: ["Action Surge"], speed: 30 }).action, true);
  assert.equal(C.leftOf({ steps: used, speed: 30, grants: { action: 1 } }).action, true);
  assert.equal(C.leftOf({ steps: used, uses: ["Dash"], speed: 30, base: 30, moved: 30 }).feet, 30);
  const h = C.leftOf({ steps: used, speed: 30, hasted: true });
  assert.deepEqual([h.action, h.haste], [false, true]);
  assert.equal(C.leftOf({ steps: [...used, { cost: "action", id: "s2" }], speed: 30, hasted: true }).haste, false);
});

test("30.2 action surge row on top while the Action is spent; gone once it is back", () => {
  const f = fighter();
  const spent = C.stillTree(GT.goalTree(f), left({ action: false }), f);
  assert.equal(spent.groups[0].id, "more");
  assert.deepEqual(spent.groups[0].goals.map(g => [g.label, g.line2]), [["Action Surge: one more Action", "1 use left"]]);
  assert.ok(!all(spent).some(g => g.id === "dodge"));
  const back = C.stillTree(GT.goalTree(f), left({ action: true }), f);
  assert.ok(all(back).some(g => g.id === "dodge"));
  assert.ok(!back.groups.some(g => g.id === "more"));
  const none = { ...f, grants: [{ ...f.grants[0], uses: 0 }] };
  assert.ok(!C.stillTree(GT.goalTree(none), left({ action: false }), none).groups.some(g => g.id === "more"));
});

test("30.2 haste: one weapon attack, Dash, Disengage, Hide, Utilize come back, Help and Dodge do not", () => {
  const f = { ...fighter(), gear: true, objectNear: true };
  const l = left({ action: false, haste: true });
  const tree = C.stillTree(GT.goalTree(f), l, f);
  assert.equal(all(tree).find(g => g.id === "attack").line2, "one weapon attack");
  assert.ok(C.stillLevel2("movement", f, l).some(c => c.id === "dash"));
  assert.ok(C.stillLevel2("retreat", f, l).some(c => c.id === "disengageMove"));
  assert.ok(all(tree).some(g => g.id === "hide"));
  assert.ok(!all(tree).some(g => ["help", "dodge", "grapple", "shove", "search"].includes(g.id)));
});

test("30.2 a sheet use becomes a done step, once", () => {
  const one = T.sheetUse([], { name: "Second Wind", useId: "sw", cost: "bonus" });
  assert.deepEqual(one.map(s => [s.label, s.cost, s.done, s.kind]), [["Second Wind", "bonus", true, "goal"]]);
  assert.equal(T.chipLabel(one[0]), "Second Wind");
  const applied = T.turnSteps([], { goal: "healing", goalLabel: "Healing", use: "Second Wind", cost: "bonus" });
  assert.equal(T.sheetUse(applied, { name: "Second Wind", useId: "sw", cost: "bonus" }), applied, "Apply then the sheet: one step");
  assert.equal(T.turnSteps(one, { goal: "healing", goalLabel: "Healing", use: "Second Wind", cost: "bonus" }).length, 1, "the sheet then Apply: one step");
  const attack = T.turnSteps([], { goal: "attack", goalLabel: "Attack", use: "Longsword", useId: "l", n: 2, cost: "action", things: [] });
  assert.equal(T.sheetUse(attack, { name: "Longsword", useId: "l", cost: "action", attack: true, n: 2 }), attack, "part of the Attack action");
  const fresh = T.sheetUse([], { name: "Longsword", useId: "l", cost: "action", attack: true, n: 2 });
  assert.equal(C.leftOf({ steps: fresh, speed: 30 }).attacks, 1, "one attack of two left");
});

test("30.3 hints show while waiting only", () => {
  const state = { when: "waiting", fade: "never" };
  assert.equal(C.hintShown("row:Second Wind", { ...state, ownTurn: true }), false);
  assert.equal(C.hintShown("row:Second Wind", { ...state, ownTurn: false }), true);
  assert.equal(C.hintShown("row:Second Wind", { ...state, when: "always", ownTurn: true }), true);
});

test("30.3 timer: the first seconds of its own turn", () => {
  const state = { when: "timer", timer: 30, fade: "never", ownTurn: true, turnStart: 1000000 };
  assert.equal(C.hintShown("row:x", { ...state, now: 1010000 }), true);
  assert.equal(C.hintShown("row:x", { ...state, now: 1040000 }), false);
  assert.equal(C.hintShown("row:x", { ...state, ownTurn: false, now: 1040000 }), true);
});

test("30.4 fade after own uses; a new item starts again", () => {
  const base = { when: "waiting", ownTurn: false, fade: "uses", fadeCount: 3 };
  let learned = { "row:Second Wind": { n: 2, combats: [] } };
  learned = C.learn(learned, "row:Second Wind", { shown: false, turn: "c.1.0" });
  assert.equal(learned["row:Second Wind"].n, 3);
  assert.equal(C.learn(learned, "row:Second Wind", { shown: false, turn: "c.1.0" })["row:Second Wind"].n, 3, "once per turn");
  assert.equal(C.learn({}, "row:x", { shown: true, turn: "t" })["row:x"], undefined, "a use with the hint on screen does not count");
  assert.equal(C.hintShown("row:Second Wind", { ...base, learned }), false);
  assert.equal(C.hintShown("row:Healing Word", { ...base, learned }), true);
});

test("30.4 fade after combats, and per player", () => {
  const base = { when: "waiting", ownTurn: false, fadeCount: 3 };
  const learned = { "row:x": { n: 5, combats: ["a", "b", "c"] } };
  assert.equal(C.hintShown("row:x", { ...base, fade: "combats", learned }), false);
  assert.equal(C.hintShown("row:x", { ...base, fade: "combats", learned: C.learnCombat({}, "row:x", "a") }), true);
  assert.equal(C.hintShown("row:x", { ...base, fade: "usesOverride", userMode: "Full", learned }), true);
  assert.equal(C.hintShown("row:x", { ...base, fade: "usesOverride", userMode: "Off", learned }), false);
  assert.equal(C.hintShown("row:x", { ...base, fade: "usesOverride", userMode: "Auto", learned }), false);
  assert.equal(C.hintShown("row:x", { ...base, fade: "perPlayer", userMode: "Auto", learned }), true);
  assert.equal(C.hintShown("row:x", { ...base, fade: "off", userMode: "Full", learned }), false);
});

test("30.3 end box: planned mode needs a step or a saved plan before the turn; never the GM", () => {
  const rows = ["Healing (Second Wind)"];
  assert.equal(C.endBoxNeeded({ mode: "planned", planned: false, rows }), false);
  assert.equal(C.endBoxNeeded({ mode: "planned", planned: true, rows }), true);
  assert.equal(C.endBoxNeeded({ mode: "always", rows }), true);
  assert.equal(C.endBoxNeeded({ mode: "always", gm: true, rows }), false);
  assert.equal(C.endBoxNeeded({ mode: "off", planned: true, rows }), false);
  assert.equal(C.endBoxNeeded({ mode: "always", rows: [] }), false);
});

test("30.3 end box rows: the Action and Bonus Action rows still free, at most three", () => {
  const f = fighter();
  assert.deepEqual(C.endRows(f, left({ action: false })), ["Healing (Second Wind)"]);
  assert.deepEqual(C.endRows(f, left()), ["Healing (Second Wind)", "Attack", "Grapple"], "spells and items by name; a lore row is not named");
  assert.deepEqual(C.endRows(f, left({ action: false, bonus: false })), []);
});

const breath = value => ({
  type: "feat", name: "Fire Breath",
  system: { uses: { max: "1", spent: 1 - value, recovery: [{ period: "recharge", formula: "5" }] }, activities: [{ type: "save", activation: { type: "action" }, damage: { parts: [{}] } }] }
});

test("30.5 recharge: not listed with no use left; listed under Special action when recharged", () => {
  const npc = v => GT.summarise({ type: "npc", name: "Test Dragon", items: [breath(v)], system: {} });
  const rows = s => GT.level2("special", s).map(c => c.label);
  assert.ok(!all(GT.goalTree(npc(0))).some(g => g.id === "special"));
  assert.ok(!all(C.stillTree(GT.goalTree(npc(0)), left(), npc(0))).some(g => g.id === "special"), "spent: no Special action goal");
  assert.ok(all(C.stillTree(GT.goalTree(npc(1)), left(), npc(1))).some(g => g.id === "special"), "recharged: it is there");
  assert.deepEqual(rows(npc(0)), []);
  assert.ok(goals(GT.goalTree(npc(1)), "hurt").includes("special"));
  assert.deepEqual(rows(npc(1)), ["Fire Breath"]);
  assert.ok(!all(C.stillTree(GT.goalTree(npc(1)), left({ action: false }), npc(1))).some(g => g.id === "special"), "the Action is spent");
});

test("30.5 legendary rows: other creatures' turns, value left, not Incapacitated", () => {
  const item = name => ({ name, system: { activities: [{ activation: { type: "legendary" } }] } });
  const npc = { name: "Test Dragon", tokenId: "d", isNPC: true, legact: { max: 3, value: 2 }, incapacitated: false, items: [item("Detect"), item("Tail"), item("Wing"), item("Fourth")] };
  assert.deepEqual(C.legendaryRows([npc], "fighter"), [{ tokenId: "d", text: "Test Dragon can still: Legendary Action", line2: "2 of 3 left: Detect, Tail, Wing" }]);
  assert.deepEqual(C.legendaryRows([npc], "d"), [], "not on its own turn");
  assert.deepEqual(C.legendaryRows([{ ...npc, incapacitated: true }], "f"), []);
  assert.deepEqual(C.legendaryRows([{ ...npc, legact: { max: 3, value: 0 } }], "f"), []);
  assert.deepEqual(C.legendaryRows([{ ...npc, isNPC: false }], "f"), []);
});

/** A combat whose turn is a player's fighter with a free Second Wind, so the end box is due. */
const dueCombat = () => ({
  id: "c", round: 1, turn: 0, nextTurn: async () => {},
  combatant: { token: { id: "t", isOwner: true, uuid: "Scene.s.Token.t", parent: { tokens: [], walls: [], regions: [] }, getFlag: () => undefined, _source: { x: 0, y: 0 },
    actor: { id: "a", type: "character", name: "Test Fighter", items: [feat("Second Wind")], statuses: new Set(), effects: [], system: {} } } }
});

test("30.3 the end box holds a player's turn change, never the GM's, another user's or a change that is not a turn", async () => {
  const M = await import("../scripts/coach.mjs");
  M.registerCoachSettings(() => {});
  env.setSetting("coachEndBox", "always");
  const combat = dueCombat();
  assert.equal(M.preEndTurn(combat, { turn: 1 }, game.user.id, { gm: false }), false, "due: held");
  assert.equal(M.preEndTurn(combat, { round: 2 }, game.user.id, { gm: false }), false);
  assert.equal(M.preEndTurn(combat, { turn: 1 }, game.user.id, { gm: true }), true);
  assert.equal(M.preEndTurn(combat, { turn: 1 }, "someone-else", { gm: false }), true);
  assert.equal(M.preEndTurn(combat, { sort: 1 }, game.user.id, { gm: false }), true, "not a turn change");
  env.setSetting("coachEndBox", "off");
  assert.equal(M.preEndTurn(combat, { turn: 1 }, game.user.id, { gm: false }), true, "off");
});

test("30.3 End turn in the box moves the turn without asking again", async () => {
  const M = await import("../scripts/coach.mjs");
  env.setSetting("coachEndBox", "always");
  const was = foundry.applications.api.DialogV2;
  foundry.applications.api.DialogV2 = { wait: async () => "end" };
  const combat = dueCombat();
  let second;
  combat.nextTurn = async () => { second ??= M.preEndTurn(combat, { turn: 1 }, game.user.id, { gm: false }); };
  try {
    assert.equal(M.preEndTurn(combat, { turn: 1 }, game.user.id, { gm: false }), false, "asks first");
    await settle();
    assert.equal(second, true, "its own nextTurn passes");
    assert.equal(M.preEndTurn(combat, { turn: 1 }, game.user.id, { gm: false }), false, "the next turn asks again");
    await settle();
  } finally { foundry.applications.api.DialogV2 = was; env.setSetting("coachEndBox", "off"); }
});

test("30.3 the registered preUpdateCombat hook holds the player's own end of turn", async () => {
  const M = await import("../scripts/coach.mjs");
  env.setSetting("coachEndBox", "always");
  const hooks = {};
  const was = globalThis.Hooks;
  const user = game.user;
  globalThis.Hooks = { ...was, on: (name, fn) => { hooks[name] = fn; } };
  try {
    M.registerCoachHooks(async () => {});
    game.user = { id: "p1", isGM: false, getFlag: () => undefined, setFlag: async () => {} };
    assert.equal(hooks.preUpdateCombat(dueCombat(), { turn: 1 }, {}, "p1"), false);
  } finally { globalThis.Hooks = was; game.user = user; env.setSetting("coachEndBox", "off"); }
});

test("30.5 the GM's bar lists a Legendary creature; a player's has none", async () => {
  const M = await import("../scripts/coach.mjs");
  const token = { id: "d", name: "Test Dragon", actor: { type: "npc", statuses: new Set(), items: [{ name: "Tail", system: { activities: [{ activation: { type: "legendary" } }] } }],
    system: { resources: { legact: { max: 3, value: 2 } }, attributes: { hp: { value: 50 } } } } };
  const combat = { combatants: [{ token }], combatant: { token: { id: "f" } } };
  assert.deepEqual(M.legendaryFor(combat).map(r => r.line2), ["2 of 3 left: Tail"]);
  const user = game.user;
  game.user = { id: "p1", isGM: false };
  try { assert.deepEqual(M.legendaryFor(combat), []); } finally { game.user = user; }
});
