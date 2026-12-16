// B68 29.3 to 29.5: the turn row, If you hit and the redraw rules (release 29B).
// Run: node --test --test-reporter=spec tests/turn.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { flightWorld } from "./support/world.mjs";

flightWorld();
const T = await import("../scripts/turn-core.mjs");

const warhammer = { name: "Warhammer", mastery: "push", baseItem: "warhammer", type: "martialM", melee: true, mod: 3 };
const greatsword = { name: "Greatsword", mastery: "graze", baseItem: "greatsword", type: "martialM", melee: true, mod: 3 };
const known = ["warhammer", "greatsword", "handaxe"];
const things = (weapon, features = []) => T.onHitThings({ weapon, known, features });
const attackAdd = (more = {}) => ({ goal: "attack", goalLabel: "Attack", use: "Warhammer", useId: "wh", target: "gob", targetName: "Goblin", n: 2, things: things(warhammer), cost: "action", ...more });
const three = () => T.turnSteps([], attackAdd());
const labels = steps => steps.map(T.chipLabel);

test("29.3 turn row steps: Attack 1 of 2, If you hit: Push 10 ft, Attack 2 of 2", () => {
  const s = three();
  assert.deepEqual(labels(s), ["Attack 1 of 2, Goblin", "If you hit: Push 10 ft", "Attack 2 of 2, Goblin"]);
  assert.equal(s[1].needs, s[0].id);
  assert.equal(s[2].needs, s[0].id);
  assert.deepEqual(s.map(x => x.cost), ["action", "none", "none"]);
  assert.deepEqual(s.map(x => x.kind), ["attack", "ifHit", "attack"]);
  assert.deepEqual(s.map(x => !!x.done), [true, false, false], "Apply makes the first attack; the rest are still to do");
});

test("29.3 one attack has no 'of N'; other goals read Goal: use", () => {
  assert.deepEqual(labels(T.turnSteps([], attackAdd({ n: 1, things: [] }))), ["Attack, Goblin"]);
  assert.deepEqual(labels(T.turnSteps([], { goal: "dodge", goalLabel: "Dodge", cost: "action" })), ["Dodge"]);
  assert.deepEqual(labels(T.turnSteps([], { goal: "healing", goalLabel: "Healing", use: "Healing Word", cost: "bonus" })), ["Healing: Healing Word"]);
  assert.deepEqual(labels(T.turnSteps([], { goal: "attack", goalLabel: "Attack", ready: true, cost: "action" })), ["Ready: Attack"]);
});

test("29.3 a planned move goes before the goal's steps as Move <ft> ft", () => {
  const s = T.turnSteps([], attackAdd({ n: 1, things: [], moves: [{ feet: 10 }] }));
  assert.deepEqual(labels(s), ["Move 10 ft", "Attack, Goblin"]);
  assert.equal(s[0].kind, "move");
  assert.equal(s[0].cost, "none");
  // Planning again replaces the move still to do, and keeps one that was walked.
  assert.deepEqual(labels(T.turnSteps(s, attackAdd({ n: 1, things: [], moves: [{ feet: 15 }] }))), ["Move 15 ft", "Attack, Goblin"]);
});

test("29.3 the Attack goal again is the next attack; with none left it re-plans the last until it is rolled", () => {
  const s = three();
  const next = T.turnSteps(s, attackAdd({ target: "orc", targetName: "Orc" }));
  assert.deepEqual(labels(next), ["Attack 1 of 2, Goblin", "If you hit: Push 10 ft", "Attack 2 of 2, Orc"]);
  assert.equal(next[2].done, true);
  assert.deepEqual(labels(T.turnSteps(next, attackAdd({ target: "rat", targetName: "Rat" }))), ["Attack 1 of 2, Goblin", "If you hit: Push 10 ft", "Attack 2 of 2, Rat"]);
  const rolled = T.recordRoll(T.turnSteps([], attackAdd({ n: 1, things: [] })), { useId: "wh", hit: true });
  const again = T.turnSteps(rolled, attackAdd({ n: 1, things: [] }));
  assert.deepEqual(labels(again), ["Attack, Goblin", "Attack, Goblin"], "another Attack action");
  assert.equal(again[1].warn, "No Action left");
  assert.deepEqual(labels(T.turnSteps(T.turnSteps([], { goal: "healing", goalLabel: "Healing", use: "Healing Word", cost: "bonus" }), { goal: "healing", goalLabel: "Healing", use: "Cure Wounds", cost: "action" })), ["Healing: Cure Wounds"], "the same goal again is a change of mind");
});

test("29.3 budget line", () => {
  const steps = [{ id: "a", kind: "attack", cost: "action", done: true }, { id: "m", kind: "move", cost: "none", feet: 10 }];
  assert.equal(T.budgetLine(steps, { moved: 5, planned: 10, speed: 30, reaction: false }), "Action used · Bonus Action left · Reaction left · 15 of 30 ft");
  assert.equal(T.budgetLine([{ id: "b", kind: "goal", cost: "bonus" }], { moved: 0, planned: 0, speed: 30, reaction: true }), "Action left · Bonus Action used · Reaction used · 30 of 30 ft");
});

test("29.3 drag rule: If you hit cannot go before its attack; a move can go between", () => {
  const s = three();
  const bad = T.moveStep(s, s[1].id, 0);
  assert.equal(bad.error, "If you hit: Push 10 ft needs Attack 1 of 2 before it.");
  assert.deepEqual(labels(bad.steps), labels(s), "nothing moved");
  const withMove = [...s, { id: "m", kind: "move", cost: "none", feet: 10 }];
  const ok = T.moveStep(withMove, "m", 1);
  assert.equal(ok.error, null);
  assert.deepEqual(labels(ok.steps), ["Attack 1 of 2, Goblin", "Move 10 ft", "If you hit: Push 10 ft", "Attack 2 of 2, Goblin"]);
});

test("29.3 over budget: a second Action is a warning, never disabled", () => {
  const s = T.turnSteps(T.turnSteps([], attackAdd()), { goal: "dodge", goalLabel: "Dodge", cost: "action" });
  assert.equal(s.at(-1).warn, "No Action left");
  assert.deepEqual(s.slice(0, 3).map(x => x.warn ?? null), [null, null, null], "the attacks share one Action");
  assert.ok(!s.some(x => "disabled" in x || "grey" in x));
  const two = T.turnSteps(T.turnSteps([], { goal: "healing", goalLabel: "Healing", cost: "bonus" }), { goal: "buff", goalLabel: "Buff", cost: "bonus" });
  assert.equal(two.at(-1).warn, "No Bonus Action left");
});

test("29.3 remove: a step still to do goes, with what needs it; a done step stays", () => {
  const s = three();
  assert.deepEqual(labels(T.removeStep(s, s[1].id)), ["Attack 1 of 2, Goblin", "Attack 2 of 2, Goblin"]);
  assert.deepEqual(labels(T.removeStep(s, s[2].id)), ["Attack 1 of 2, Goblin", "If you hit: Push 10 ft"]);
  assert.equal(T.removeStep(s, s[0].id).length, 3, "a done step stays");
  const open = s.map((x, i) => (i ? x : { ...x, done: false }));
  assert.deepEqual(labels(T.removeStep(open, open[0].id)), [], "what needs it goes with it");
});

test("29.3 clear at turn start: another round's row is empty", () => {
  const flags = { turn: { combat: "c1", round: 2, turn: 0, steps: three() } };
  const token = { id: "t", getFlag: (m, k) => flags[k] };
  assert.equal(T.turnFor(token, { id: "c1", round: 2, turn: 0 }).steps.length, 3);
  assert.deepEqual(T.turnFor(token, { id: "c1", round: 3, turn: 0 }).steps, []);
  assert.deepEqual(T.turnFor(token, { id: "c2", round: 2, turn: 0 }).steps, []);
});

test("29.4 what fits an attack: the weapon's mastery first, then the features, each only where the book allows", () => {
  const keys = (weapon, features) => things(weapon, features).map(x => x.label);
  assert.deepEqual(keys(warhammer, ["Maneuver: Trip Attack", "Stunning Strike"]), ["Push 10 ft", "Trip Attack"], "Stunning Strike needs a Monk weapon");
  assert.deepEqual(keys({ name: "Club", type: "simpleM", melee: true, baseItem: "club" }, ["Stunning Strike"]), ["Stunning Strike"]);
  assert.deepEqual(keys({ name: "Unarmed Strike", type: "natural", melee: true, unarmed: true }, ["Stunning Strike", "Hill's Tumble (Hill Giant)"]), ["Stunning Strike", "Hill's Tumble"]);
  assert.deepEqual(keys({ name: "Longbow", type: "martialR", mastery: "slow", baseItem: "longbow" }, ["Cunning Strike"]), ["Cunning Strike"], "Slow not mastered");
  assert.deepEqual(keys({ name: "Maul", type: "martialM", melee: true, mastery: "topple", baseItem: "maul" }, ["Cunning Strike"]), [], "no Sneak Attack without Finesse or range");
  assert.deepEqual(keys(greatsword, []), ["Graze"]);
});

test("29.4 hit and miss on the row", () => {
  const hit = T.recordRoll(three(), { useId: "wh", hit: true });
  assert.equal(hit[0].done, true);
  assert.equal(hit[0].result, "hit");
  assert.equal(T.chipLabel(hit[1]), "Push 10 ft (WM5E)");
  assert.ok(!hit[1].done, "until the effect lands");
  assert.equal(T.landed(hit, { moved: "gob" })[1].done, true, "the target moved");
  assert.equal(T.landed(hit, { moved: "other" })[1].done, false);

  const missed = T.recordRoll(three(), { useId: "wh", hit: false });
  assert.equal(T.chipLabel(missed[1]), "Missed: no Push 10 ft");
  assert.ok(!missed[2].done, "the next attack stays");

  const graze = T.turnSteps([], attackAdd({ use: "Greatsword", useId: "gs", things: things(greatsword) }));
  assert.equal(T.chipLabel(graze[1]), "If you miss: Graze 3 damage");
  assert.equal(T.chipLabel(T.recordRoll(graze, { useId: "gs", hit: false })[1]), "Missed. Graze: 3 damage");
});

test("29.4 a condition or a named effect on the target settles its If you hit", () => {
  const hitWith = (weapon, known) => T.recordRoll(T.turnSteps([], attackAdd({ n: 1, use: weapon.name, useId: "w", things: T.onHitThings({ weapon, known, features: [] }) })), { useId: "w", hit: true });
  const maul = hitWith({ name: "Maul", mastery: "topple", baseItem: "maul", type: "martialM", melee: true }, ["maul"]);
  assert.equal(T.landed(maul, { on: "other", status: ["prone"] })[1].done, false, "someone else falls");
  assert.equal(T.landed(maul, { on: "gob", status: ["stunned"] })[1].done, false, "another condition");
  assert.equal(T.landed(maul, { on: "gob", status: ["prone"] })[1].done, true);
  const mace = hitWith({ name: "Mace", mastery: "sap", baseItem: "mace", type: "simpleM", melee: true }, ["mace"]);
  assert.equal(T.landed(mace, { on: "gob", effect: "Bless" })[1].done, false);
  assert.equal(T.chipLabel(T.landed(mace, { on: "gob", effect: "Sap (Weapon Mastery)" })[1]), "Sap");
  assert.equal(T.landed(mace, { on: "gob", effect: "Sap (Weapon Mastery)" })[1].done, true);
});

test("29.4 no single target: Hit or Missed is asked, and pressing one settles it", () => {
  const rolled = T.recordRoll(three(), { useId: "wh", hit: null });
  assert.equal(rolled[0].done, true);
  assert.equal(rolled[1].ask, true);
  const no = T.setResult(rolled, rolled[1].id, false);
  assert.equal(no[0].result, "miss");
  assert.equal(no[1].result, "miss");
  assert.ok(!no[1].ask);
});

test("29.4 the second attack gets its own If you hit when it is rolled", () => {
  const first = T.landed(T.recordRoll(three(), { useId: "wh", hit: true }), { moved: "gob" });
  const second = T.recordRoll(first, { useId: "wh", hit: true, things: things(warhammer) });
  assert.deepEqual(labels(second), ["Attack 1 of 2, Goblin", "Push 10 ft", "Attack 2 of 2, Goblin", "Push 10 ft (WM5E)"]);
});

test("29.4 Cleave: a hit adds its extra attack, which needs the hit", () => {
  const axe = { name: "Greataxe", mastery: "cleave", baseItem: "greataxe", type: "martialM", melee: true };
  const s = T.turnSteps([], attackAdd({ n: 1, use: "Greataxe", useId: "ax", things: T.onHitThings({ weapon: axe, known: ["greataxe"], features: [] }) }));
  assert.deepEqual(labels(s), ["Attack, Goblin", "If you hit: Cleave"]);
  const hit = T.recordRoll(s, { useId: "ax", hit: true });
  assert.deepEqual(labels(hit), ["Attack, Goblin", "Cleave", "Cleave attack"]);
  assert.equal(hit[2].needs, hit[1].id);
  assert.equal(T.moveStep(hit, hit[2].id, 0).error, "Cleave attack needs Cleave before it.");
});

test("29.3 the Light extra attack needs an attack with a Light weapon before it", () => {
  const first = T.turnSteps([], attackAdd({ n: 1, things: [], use: "Shortsword", useId: "ss", light: true }));
  const both = T.turnSteps(first, { goal: "baAttack", goalLabel: "Bonus Action attack", use: "Dagger", useId: "dg", target: "gob", targetName: "Goblin", light: true, cost: "bonus" });
  assert.equal(both[1].needs, both[0].id);
  assert.equal(T.moveStep(both, both[1].id, 0).error, "Bonus Action attack needs Attack before it.");
});

test("29.3 Grapple or Shove takes the place of an attack still to make", () => {
  const s = T.turnSteps(three(), { goal: "shove", goalLabel: "Shove", targetName: "Goblin", cost: "action" });
  assert.deepEqual(labels(s), ["Attack 1 of 2, Goblin", "If you hit: Push 10 ft", "Shove: Goblin"]);
  assert.equal(s[2].cost, "none");
  assert.equal(s[2].warn ?? null, null);
});

test("29.5 redraw: the move's feet and the attack's line from where the target is now", () => {
  assert.equal(T.moveFeet(15, 5), 10);
  assert.equal(T.moveFeet(5, 5), 0);
  assert.equal(T.attackNote({ prone: true, distance: 5, range: 5 }).line, "Prone: Advantage within 5 ft, Disadvantage farther");
  assert.equal(T.attackNote({ prone: false, distance: 15, range: 5 }).out, "Out of reach: move first");
  assert.equal(T.attackNote({ prone: false, distance: 15, range: 5, moveBefore: true }).out, null);
  assert.equal(T.attackNote({ prone: false, distance: 60, range: 120 }).out, null);
});
