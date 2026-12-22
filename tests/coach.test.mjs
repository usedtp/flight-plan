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

test("0.77.0 recharge: used up it stays as a dimmed button and no row; recharged it is a button and a Spell damage row", () => {
  const npc = v => GT.summarise({ type: "npc", name: "Test Dragon", items: [breath(v)], system: {} });
  const rows = s => GT.level3("spellDamage", "single", s).map(c => c.name);
  const buttons = tree => (tree.abilities ?? []).map(a => `${a.name}${a.spent ? " (spent)" : ""}: ${a.line2}`);
  assert.deepEqual(buttons(GT.goalTree(npc(0))), ["Fire Breath (spent): Recharging: back on 5-6"]);
  assert.deepEqual(rows(npc(0)), [], "spent: nothing to pick");
  assert.deepEqual(buttons(C.stillTree(GT.goalTree(npc(0)), left(), npc(0))), [], "spent: gone once the turn is under way");
  assert.deepEqual(buttons(GT.goalTree(npc(1))), ["Fire Breath: Action, Recharge 5-6"]);
  assert.deepEqual(rows(npc(1)), ["Fire Breath"]);
  assert.ok(!all(GT.goalTree(npc(1))).some(g => g.id === "special" || g.id === "spellDamage"), "its own button, no goal button for it");
  assert.deepEqual(buttons(C.stillTree(GT.goalTree(npc(1)), left({ action: false }), npc(1))), [], "the Action is spent");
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

/* ---- 30B: the creature list (05f 30.6 to 30.10) ---- */

const L = await import("../scripts/creatures-core.mjs");

test("30.7 hurt words: from effective max Hit Points, death saves for characters", () => {
  const word = (hp, more = {}) => L.hurtWord({ hp, max: 7, npc: false, ...more });
  assert.deepEqual([word(7), word(6), word(3), word(1)], [null, "Hurt", "Bloodied", "Near death"]);
  assert.equal(word(0, { npc: true }), "Down");
  assert.equal(word(0, { npc: true, dead: true }), "Dead");
  assert.equal(word(0, { death: { success: 1, failure: 2 } }), "Dying: 1 success, 2 failures");
  assert.equal(word(0, { death: { success: 3, failure: 0 } }), "Stable");
  assert.equal(word(0, { death: { success: 0, failure: 3 } }), "Dead");
});

test("30.7 conditions: words and meaning lines, never a concealed one", () => {
  const o = { concealed: new Set(["prone"]) };
  assert.deepEqual(C.conditionWords(["prone", "poisoned"], o), ["Poisoned"]);
  assert.deepEqual(C.conditionLines(["prone", "poisoned"], o), ["Disadvantage on its attacks"]);
  assert.deepEqual(C.conditionWords(["exhaustion"], { exhaustion: 2 }), ["Exhaustion 2"]);
});

test("30.7 the meaning table holds exactly the 15 PHB conditions", () => {
  assert.deepEqual(Object.keys(C.CONDITION_LINES).sort(), ["blinded", "charmed", "deafened", "exhaustion", "frightened", "grappled",
    "incapacitated", "invisible", "paralyzed", "petrified", "poisoned", "prone", "restrained", "stunned", "unconscious"]);
  assert.ok(Object.values(C.CONDITION_LINES).every(v => v.length > 3));
});

const goblin = (more = {}) => ({ tokenId: "g", name: "Test Goblin", img: "g.png", hidden: false, friendly: false, hp: 7, max: 7, npc: true, statuses: [], ...more });

test("30.6 seen and memory: out of sight keeps the old words and says how long ago", () => {
  const memory = L.memoryNext({}, [goblin({ hp: 6 })], 2, "c1");
  const rows = L.listFor({ gm: false, seen: new Set(), memory, round: 4 }, [goblin({ hp: 1 })]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].words, "Hurt");
  assert.equal(rows[0].line2, "last seen 2 rounds ago");
  assert.equal(L.listFor({ gm: false, seen: new Set(), memory, round: 2 }, [goblin()])[0].line2, "last seen this round");
  assert.equal(L.listFor({ gm: false, seen: new Set(), memory: {}, round: 2 }, [goblin()]).length, 0, "never seen");
});

test("30.6 a hidden combatant is never listed for players; the GM sees it", () => {
  const hidden = goblin({ hidden: true });
  const memory = L.memoryNext({}, [goblin()], 1, "c1");
  assert.deepEqual(L.listFor({ gm: false, seen: new Set(["g"]), memory, round: 1 }, [hidden]), []);
  assert.equal(L.listFor({ gm: true, seen: new Set(), memory: {}, round: 1 }, [hidden]).length, 1);
});

test("30.7 GM rows carry real Hit Points, player rows no digit", () => {
  const g = goblin({ hp: 1 });
  assert.equal(L.listFor({ gm: true, seen: new Set(), memory: {}, round: 1 }, [g])[0].line1, "Test Goblin: 1 of 7 HP · Near death");
  assert.equal(L.listFor({ gm: false, seen: new Set(["g"]), memory: {}, round: 1 }, [g])[0].line1, "Test Goblin: Near death");
});

test("30.8 allies in danger: Dying worst first, then Stable, Near death, Bloodied", () => {
  const ally = (tokenId, hp, more = {}) => ({ tokenId, name: tokenId, friendly: true, hp, max: 20, npc: false, statuses: [], ...more });
  const rows = L.allyRows([ally("wizard", 10), ally("rogue", 4), ally("cleric", 0, { death: { success: 0, failure: 2 } }), ally("healthy", 20)]);
  assert.deepEqual(rows.map(r => r.tokenId), ["cleric", "rogue", "wizard"]);
  assert.equal(rows[0].words, "Dying: 0 successes, 2 failures");
});

test("30.8 ally line: the healing row that reaches and who stands next to it", () => {
  const line = o => L.allyLine2({ heal: { name: "Healing Word", range: 60 }, distance: 40, feet: 30, enemies: 2, ...o });
  assert.equal(line({}), "Healing Word: in range · 2 enemies next to it");
  assert.equal(line({ distance: 80 }), "Healing Word: move 20 ft · 2 enemies next to it");
  assert.equal(line({ distance: 200, enemies: 0 }), "no enemy next to it");
  assert.equal(line({ heal: null, enemies: 1 }), "1 enemy next to it");
});

test("30.9 reach line", () => {
  assert.equal(L.reachLine({ reach: 5, distance: 15, feet: 15 }), "move 10 ft, then attack");
  assert.equal(L.reachLine({ reach: 5, distance: 30, feet: 15 }), "out of reach this turn");
  assert.equal(L.reachLine({ reach: 30, distance: 10, feet: 0 }), "in reach");
});

test("30.9 knock-out hint: a melee attack on a Near death creature only", () => {
  const line = melee => L.rowLine2({ hurt: "Near death", goal: "attack", weapon: { melee } });
  assert.equal(line(true), "Melee: you can knock it out instead (take a prisoner)");
  assert.equal(line(false), null);
  assert.equal(L.rowLine2({ hurt: "Bloodied", goal: "attack", weapon: { melee: true } }), null);
  assert.equal(L.rowLine2({ hurt: "Near death", goal: "spellDamage", weapon: null }), null);
});

test("30.9 damage traits a character saw, from the damage parts", () => {
  // dnd5e's shape (actor.mjs #setDamageActive): active.type.resistance, active.all.immunity, a subtype one level deeper.
  const parts = [{ type: "fire", active: { type: { resistance: true }, multiplier: 0.5 } }, { type: "cold", active: { multiplier: 1 } }, { type: "poison", active: { special: { x: { immunity: true } } } }];
  assert.deepEqual(L.traitsFrom(parts), { fire: "resistance", poison: "immunity" });
  assert.equal(L.traitWords({ fire: "resistance" }), "Fire: Resistance");
});

test("30.7 a learned trait is kept under a key Foundry will not split at its dots", () => {
  assert.equal(L.traitKey("Scene.a.Token.b.Actor.c"), "Scene_a_Token_b_Actor_c");
});

/* ---- 30C: the creature list on a bar card and in the combat tracker (05f 30.11) ---- */

const viewRow = (tokenId, more = {}) => ({ tokenId, name: tokenId, line1: tokenId, line2: null, live: true, danger: false, ...more });

test("30.11 card rows: Allies in danger first, then nearest first, six at most, never the bar's own creature", () => {
  const danger = [viewRow("cleric", { danger: true })];
  const rows = ["me", "g8", "g7", "g6", "g5", "g4", "g3", "g2", "g1"].map(id => viewRow(id));
  const out = L.cardRows({ danger, rows }, { self: "me", distance: id => Number(id.slice(1)) * 5 });
  assert.deepEqual(out.rows.map(r => r.tokenId), ["cleric", "g1", "g2", "g3", "g4", "g5"]);
  assert.equal(out.more, 3);
  assert.equal(L.cardRows({ danger: [], rows: rows.slice(0, 3) }, { self: "me", distance: () => 0 }).more, 0);
  const gone = [viewRow("gone", { live: false }), viewRow("g1")];
  assert.deepEqual(L.cardRows({ danger: [], rows: gone }, { distance: id => (id === "gone" ? 0 : 30) }).rows.map(r => r.tokenId), ["g1", "gone"], "out of sight goes last");
});

test("30.11 tracker text: words without the name, last seen, not seen", () => {
  const data = {
    danger: [viewRow("cleric", { name: "Test Cleric", line1: "Test Cleric: Near death", line2: "Healing Word: in range", danger: true, urgent: true })],
    rows: [viewRow("g", { name: "Test Goblin", line1: "Test Goblin: 1 of 7 HP · Near death", line2: "in reach" }),
      viewRow("old", { name: "Test Orc", line1: "Test Orc: Hurt", line2: "last seen 2 rounds ago", live: false }),
      viewRow("well", { name: "Test Ally", line1: "Test Ally" })]
  };
  assert.deepEqual(L.trackerText(data, "cleric"), { text: "Near death · Healing Word: in range", row: data.danger[0] });
  assert.equal(L.trackerText(data, "g").text, "1 of 7 HP · Near death · in reach");
  assert.equal(L.trackerText(data, "old").text, "last seen 2 rounds ago");
  assert.equal(L.trackerText(data, "well").text, "");
  assert.deepEqual(L.trackerText(data, "unknown"), { text: "not seen", row: null });
});

test("30.11 the GM can put the list in the window, on a bar card or in the combat tracker", async () => {
  const R = await import("../scripts/creatures.mjs");
  const seen = {};
  const was = game.settings;
  game.settings = { register: (m, key, data) => { seen[key] = data; }, get: () => "card" };
  try {
    R.registerCreatureSettings();
    assert.deepEqual(Object.keys(seen.creatureList.choices), ["window", "card", "tracker"]);
    assert.equal(seen.creatureList.default, "window");
    assert.equal(R.creaturePlace(), "card");
    assert.equal(R.creatureListOn(), false, "no window button or auto open");
  } finally { game.settings = was; }
});

/* ---- Foundry creates embedded items in any order: a step that asks for two or more finds each by name. ---- */

test("self-test steps never index a list of two or more new items: item order is not stable", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const dir = new URL("../scripts/", import.meta.url);
  const bad = [];
  for (const file of readdirSync(dir).filter(f => f.startsWith("selftest"))) {
    const lines = readFileSync(new URL(file, dir), "utf8").split("\n");
    let many = null;
    lines.forEach((line, i) => {
      const made = line.match(/const (\w+) = await t\.items\([^[]*\[([^\]]*)\]/);
      if (made) many = made[2].includes(",") ? made[1] : null;
      else if (/(layoutStep|t\.step|Step)\(["`]/.test(line)) many = null;
      if (many && new RegExp(`\\b${many}\\[\\d`).test(line)) bad.push(`${file}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, []);
});

/* ---- 30D (05f 30.12): the hearing house rule and the turn helper ---- */

test("30.12 house rule: Vicious Mockery on a creature you can't see, works unless hidden (default) or the GM decides", async () => {
  const R = await import("../scripts/creatures.mjs");
  const seen = {};
  const was = { settings: game.settings, modules: game.modules };
  try {
    for (const active of [true, false]) {
      game.settings = { register: (m, key, data) => { seen[key] = data; }, get: () => "window" };
      game.modules = { get: id => (id === "table-rules" ? { active } : was.modules?.get?.(id)) };
      R.registerCreatureSettings();
      assert.ok(seen.unseenHearing, `registered: ${Object.keys(seen)}`);
      assert.deepEqual(Object.keys(seen.unseenHearing.choices), ["notHidden", "gm"]);
      assert.equal(seen.unseenHearing.default, "notHidden");
      assert.equal(seen.unseenHearing.scope, "world");
      assert.equal(seen.unseenHearing.config, !active, `shown in Foundry's settings only without Table Rules (table-rules active ${active})`);
    }
  } finally { game.settings = was.settings; game.modules = was.modules; }
});

test("self-test turn helper goes through every turn of the combat, not 4 (reviews/B67-30C suggestion 2)", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../scripts/selftest.mjs", import.meta.url), "utf8");
  const loop = src.split("\n").find(l => l.includes("await combat.nextTurn()") && l.includes("combat.combatant?.tokenId !== token.id"));
  assert.ok(loop, "turnOf's loop line");
  assert.match(loop, /i < combat\.turns\.length && combat\.combatant\?\.tokenId !== token\.id/, loop);
});
