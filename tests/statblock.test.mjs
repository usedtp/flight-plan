// 0.77.0: a monster's own stat block abilities on the goals, on real 2024 Monster Manual data (dnd5e's SRD 5.2 compendium in the
// test kit). Run: node --test --test-reporter=spec tests/statblock.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { dnd5e2024 } from "usedtp-logger/test-kit";
import { flightWorld } from "./support/world.mjs";

const env = flightWorld();
const S = await import("../scripts/statblock-core.mjs");
const GT = await import("../scripts/goal-tree.mjs");
const C = await import("../scripts/coach-core.mjs");
const N = await import("../scripts/npc-core.mjs");
const { attacksPerAction } = await import("../scripts/abilities-core.mjs");

const items = name => dnd5e2024("monsters", name).items;
const ability = (monster, name) => S.abilityOf(items(monster).find(i => i.name === name));
const brief = a => a && [a.goal, a.group, a.scope, a.when, a.limit?.text ?? null];
/** A monster as Foundry loads it into the world, run by the GM (no player owns it). */
const monster = (name, data = {}) => env.actor2024(name, { name: `Test ${name}`, ...data });
const left = (more = {}) => ({ used: true, action: true, bonus: true, reaction: true, feet: 30, attacks: 0, haste: false, ...more });

test("MM 2024: each ability is filed under the goal it serves, from its dnd5e data", () => {
  assert.deepEqual(brief(ability("Hell Hound", "Fire Breath")), ["spellDamage", "hurt", "aoe", "Action", "Recharge 5-6"], "damage in a Cone");
  assert.deepEqual(brief(ability("Mummy", "Dreadful Glare")), ["control", "hinder", "single", "Action", null], "Frightened");
  assert.deepEqual([ability("Mummy", "Dreadful Glare").save, ability("Mummy", "Dreadful Glare").range], ["wis", 60], "a Wisdom save, 60 ft");
  assert.deepEqual([ability("Treant", "Animate Trees").scope, ability("Treant", "Animate Trees").range], ["multiple", 60], "up to two trees: Multiple target");
  assert.deepEqual(brief(ability("Dust Mephit", "Blinding Breath")), ["debuff", "hinder", "aoe", "Action", "Recharge 6"], "Blinded");
  assert.deepEqual(brief(ability("Celestial Steed", "Healing Touch")), ["healing", "help", "single", "Bonus Action", "1 of 1 left until a Long Rest"]);
  assert.deepEqual(brief(ability("Bandit Captain", "Parry")), ["buff", "help", "single", "Reaction", null], "a Reaction that fits no other goal helps itself");
  assert.deepEqual(brief(ability("Aboleth", "Dominate Mind")), ["special", "explore", "aoe", "Action", "2 of 2 left today"], "fits no goal: Exploration");
  assert.ok(ability("Gorgon", "Petrifying Breath").tags.includes("control") && ability("Gorgon", "Petrifying Breath").tags.includes("debuff") === false);
});

test("an area is a template with a shape and a size; one cast from itself or at a range", () => {
  const breath = () => structuredClone(items("Hell Hound").find(i => i.name === "Fire Breath"));
  const own = S.abilityOf(breath()).area;
  assert.deepEqual([own.type, own.size, own.self], ["cone", 15, true], "a breath comes from the creature");
  const thrown = breath();
  for (const a of Object.values(thrown.system.activities)) Object.assign(a, { range: { units: "ft", value: 60 }, target: { ...a.target, template: { type: "sphere", size: "10" } } });
  assert.deepEqual([S.abilityOf(thrown).area.self, S.abilityOf(thrown).area.range], [false, 60], "placed 60 ft away");
  const shapeOnly = breath();
  for (const a of Object.values(shapeOnly.system.activities)) a.target.template = { type: "cone", size: "" };
  assert.deepEqual([S.abilityOf(shapeOnly).scope, S.abilityOf(shapeOnly).area], ["single", undefined], "a shape with no size is no area to place");
});

test("MM 2024: what the bar already offers another way, or is no action on its turn, is not an ability button", () => {
  assert.equal(ability("Goblin Warrior", "Nimble Escape"), null, "Bonus Action Hide is on Stay safe");
  assert.equal(ability("Hell Hound", "Multiattack"), null, "Multiattack counts the Attack action");
  assert.equal(ability("Hell Hound", "Pack Tactics"), null, "a trait");
  assert.equal(ability("Adult Red Dragon", "Spellcasting"), null, "its spells are on the spell goals");
  assert.equal(ability("Adult Red Dragon", "Legendary Resistance"), null);
  assert.equal(ability("Adult Red Dragon", "Pounce"), null, "a Legendary Action: not on its own turn");
  assert.equal(ability("Ghoul", "Claw"), null, "an attack: on Attack");
  const fey = items("Fey Steed").find(i => i.name === "Fey Step");
  assert.equal(S.abilityOf(fey, { skip: ["Fey Step"] }), null, "a teleport the bar already offers under Get somewhere");
  assert.ok(S.abilityOf(fey), "without that, it is an ability");
});

test("MM 2024 Limited Usage: the words for Recharge, per day and per rest, ready and used up", () => {
  assert.deepEqual(S.limitOf({ max: "1", spent: 0, recovery: [{ period: "recharge", formula: "5" }] }), { kind: "recharge", ready: true, text: "Recharge 5-6", back: "Recharging: back on 5-6" });
  assert.deepEqual(S.limitOf({ max: "1", spent: 1, recovery: [{ period: "recharge", formula: "6" }] }), { kind: "recharge", ready: false, text: "Recharge 6", back: "Recharging: back on 6" });
  assert.deepEqual(S.limitOf({ max: "3", spent: 1, recovery: [{ period: "day" }] }), { kind: "uses", ready: true, text: "2 of 3 left today", back: "Used up today" });
  assert.equal(S.limitOf({ max: "1", spent: 1, recovery: [{ period: "sr" }] }).back, "Used up: back after a Short or Long Rest");
  assert.equal(S.limitOf({ max: "", spent: 0, recovery: [] }), null, "no limit");
  assert.equal(S.limitOf({ max: "3", spent: 0, recovery: [] }), null, "a number with no way to recover it is no limit the book writes");
});

test("MM 2024 Multiattack: the attacks of one Attack action, read from its words", () => {
  const ma = name => { const m = S.multiattackOf(items(name)); return m && [m.n, m.line]; };
  assert.deepEqual(ma("Hell Hound"), [2, "Multiattack: two Bite attacks"]);
  assert.deepEqual(ma("Lion"), [2, "Multiattack: two Rend attacks; one can be Roar"], "a swap is not one more attack");
  assert.deepEqual(ma("Adult Red Dragon"), [3, "Multiattack: three Rend attacks; one can be Spellcasting"]);
  assert.deepEqual(ma("Mummy"), [2, "Multiattack: two Rotting Fist attacks and Dreadful Glare"]);
  assert.deepEqual(ma("Chuul"), [2, "Multiattack: 2 Pincer attacks and Paralyzing Tentacles"], "a number written as a digit");
  assert.deepEqual(ma("Warrior Veteran"), [2, "Multiattack: two Greatsword or Heavy Crossbow attacks"]);
  assert.deepEqual(ma("Hydra"), [1, "Multiattack: as many Bite attacks as it has heads"], "words it cannot count: one attack, and the words");
  assert.equal(S.multiattackOf(items("Goblin Warrior")), null);
  assert.equal(attacksPerAction({ features: [], multiattack: S.multiattackOf(items("Adult Red Dragon")) }), 3);
  assert.equal(attacksPerAction({ features: ["Extra Attack"], multiattack: null }), 2, "a character's Extra Attack as before");
  // As the turn row and the With row count it: from the weapon's own actor (turn.mjs, attacks.mjs, coach.mjs pass the item).
  const hound = monster("Hell Hound");
  const bite = Array.from(hound.items).find(i => i.name === "Bite");
  assert.equal(bite.actor, hound, "the kit's item knows its actor, as Foundry's does");
  assert.equal(attacksPerAction({ features: ["Multiattack", "Pack Tactics"] }, bite), 2, "the Hell Hound's Bite: two attacks");
  assert.equal(attacksPerAction({ features: [] }, Array.from(monster("Goblin Warrior").items).find(i => i.name === "Scimitar")), 1);
});

test("2024 DMG Targets in Area of Effect: how many an area should catch, by shape and size", () => {
  assert.equal(S.areaTargets({ type: "cone", size: 15 }), 2, "Hell Hound's breath");
  assert.equal(S.areaTargets({ type: "cone", size: 30 }), 5);
  assert.equal(S.areaTargets({ type: "cone", size: 60 }), 16);
  assert.equal(S.areaTargets({ type: "sphere", size: 20 }), 10);
  assert.equal(S.areaTargets({ type: "cube", size: 10 }), 1);
  assert.equal(S.areaTargets({ type: "line", size: 60, width: 5 }), 3);
  assert.equal(S.areaTargets({ type: "line", size: 60, width: 10 }), 5);
  assert.equal(S.areaTargets({ type: "cone", size: 5 }), 1, "below the table");
  assert.equal(S.areaTargets({ type: "ring", size: 5 }), 2, "a shape the table lacks");
});

test("on the bar: the Hell Hound's Fire Breath is its own button first in Hurt enemies, Attack says Multiattack, no Spell damage button", () => {
  const s = GT.summarise(monster("Hell Hound"));
  const tree = GT.goalTree(s);
  assert.deepEqual(tree.abilities.map(a => [a.name, a.goal, a.group, a.choice, a.line2, !!a.spent]), [["Fire Breath", "spellDamage", "hurt", "aoe", "Action, Recharge 5-6", false]]);
  assert.ok(!tree.groups.flatMap(g => g.goals).some(g => g.id === "spellDamage" || g.id === "special"), "no goal button stands for it");
  assert.equal(tree.groups.find(g => g.id === "hurt").goals.find(g => g.id === "attack").line2, "Multiattack: two Bite attacks");
  const hurt = GT.goalItems(tree).filter(i => i.place === "g-hurt").map(i => [i.fp, i.label]);
  assert.deepEqual(hurt.slice(0, 2), [["ability-0", "Fire Breath"], ["goal-attack", "Attack"]], "the monster's own ability first");
  // Pressing it opens Spell damage with the area picked: the row is there to pick, with the area spot finder's shape.
  assert.deepEqual(GT.level3("spellDamage", "aoe", s).map(r => [r.name, r.line2]), [["Fire Breath", "Action, Recharge 5-6"]]);
  assert.equal(s.spells.find(x => x.name === "Fire Breath").area.type, "cone");
  assert.equal(s.spells.find(x => x.name === "Fire Breath").save, true, "a save, as a spell's");
  assert.equal(s.abilities[0].save, "dex", "which save: Dexterity");
});

test("used up: Fire Breath stays last in its row, dimmed with when it comes back, and is not pressable", () => {
  const actor = monster("Hell Hound");
  actor.items.find(i => i.name === "Fire Breath").system.uses.spent = 1;
  const s = GT.summarise(actor);
  const items = GT.goalItems(GT.goalTree(s)).filter(i => i.place === "g-hurt");
  const last = items.at(-1);
  assert.deepEqual([last.label, last.line2, last.spent, last.abilityGoal, last.goal], ["Fire Breath", "Recharging: back on 5-6", true, undefined, undefined]);
  assert.deepEqual(GT.abilityLook(last), { cls: " fp-ability fp-spent", disabled: true, title: "Fire Breath: Recharging: back on 5-6." });
  assert.deepEqual(GT.abilityLook({ ability: "Fire Breath", label: "Fire Breath" }), { cls: " fp-ability", disabled: false, title: "Plan with Fire Breath, from its stat block." });
  assert.equal(GT.abilityLook({ goal: "attack", label: "Attack" }), null, "other goal buttons look as before");
  assert.deepEqual(GT.level3("spellDamage", "aoe", s), [], "nothing to pick");
  assert.deepEqual(C.stillTree(GT.goalTree(s), left(), s).abilities, [], "once the turn is under way it is gone");
});

test("a stat block ability is kept while its Action or Bonus Action is free, as the turn goes on", () => {
  const s = GT.summarise(monster("Celestial Steed"));
  const names = l => C.stillTree(GT.goalTree(s), l, s).abilities.map(a => a.name);
  assert.ok(names(left({ action: false })).includes("Healing Touch"), "a Bonus Action with the Action used");
  assert.ok(!names(left({ bonus: false })).includes("Healing Touch"), "not with the Bonus Action used");
});

test("Spellcasting (MM 2024): the Mage's spells are on the spell goals with their uses per day; used up, they go", () => {
  const actor = monster("Mage");
  const s = GT.summarise(actor);
  assert.equal(s.spells.find(x => x.name === "Fireball")?.effect, "2 of 2 left today");
  assert.ok(GT.goalTree(s).groups.flatMap(g => g.goals).some(g => g.id === "spellDamage"), "Spell damage for its Fireball");
  assert.ok(GT.level3("spellDamage", "aoe", s).some(r => r.name === "Fireball" && /2 of 2 left today/.test(r.line2)));
  const cast = [...actor.items.find(i => i.name === "Spellcasting").system.activities].find(a => /Fireball/.test(a.spell?.uuid ?? ""));
  cast.uses.spent = 2;
  assert.ok(!GT.summarise(actor).spells.some(x => x.name === "Fireball"), "both uses spent");
});

test("a Legendary Action's spell is not offered on the monster's own turn; the same spell from Spellcasting is, once", () => {
  const s = GT.summarise(monster("Adult Red Dragon"));
  assert.equal(s.spells.filter(x => x.name === "Scorching Ray").length, 1, "Spellcasting's copy only");
  assert.ok(!s.abilities.some(a => ["Commanding Presence", "Fiery Rays", "Pounce"].includes(a.name)), "Legendary Actions wait for another release");
  assert.deepEqual(s.abilities.map(a => a.name), ["Fire Breath"]);
});

test("an ability with no limit is always ready: the Mummy's Dreadful Glare is a Control row; one that fits no goal is a Special action choice", () => {
  const mummy = GT.summarise(monster("Mummy"));
  assert.deepEqual(GT.level3("control", "single", mummy).map(r => [r.name, r.line2]), [["Dreadful Glare", "Action"]]);
  assert.ok(!mummy.spells.find(x => x.name === "Dreadful Glare").save === false, "a Wisdom save");
  const aboleth = GT.summarise(monster("Aboleth"));
  assert.deepEqual(GT.level2("special", aboleth).map(c => [c.label, c.line2]), [["Dominate Mind", "Action, 2 of 2 left today"]]);
  assert.ok(!aboleth.spells.some(x => x.name === "Dominate Mind"), "not on a spell goal");
  assert.deepEqual(aboleth.abilities.find(a => a.name === "Dominate Mind").group, "explore");
});

test("players see nothing new: a creature a player owns gets no stat block buttons", () => {
  const s = GT.summarise(monster("Hell Hound", { owners: ["p1"] }));
  assert.deepEqual(s.abilities, []);
  assert.ok(!s.spells.some(x => x.ability));
  assert.deepEqual(GT.goalTree(GT.summarise({ type: "character", items: [] })).abilities, []);
});

test("tactics: per-day abilities are never suggested; an area waits for the DMG count; else a save ability not in Multiattack", () => {
  const area = { type: "cone", size: 30 };
  const pick = (cands, enemies) => N.pickAbility(cands, { enemies, targetsFor: S.areaTargets })?.name ?? null;
  const breath = { name: "Breath", kind: "recharge", area, caught: 4 };
  assert.equal(pick([breath], 6), null, "a 30 ft Cone should catch 5");
  assert.equal(pick([{ ...breath, caught: 5 }], 6), "Breath");
  assert.equal(pick([breath], 4), "Breath", "every enemy present is enough when there are fewer");
  assert.equal(pick([{ ...breath, caught: 0 }], 0), null, "nobody caught");
  assert.equal(pick([{ ...breath, kind: "uses", caught: 6 }], 6), null, "per day: the GM's call");
  const glare = { name: "Glare", kind: null, save: "wis" };
  assert.equal(pick([glare], 3), "Glare", "a save ability rather than a plain Attack");
  assert.equal(pick([{ ...glare, inMultiattack: true }], 3), null, "already part of its Multiattack");
  assert.equal(pick([{ name: "Leap", kind: null }], 3), null, "no save, no area: Attack");
  assert.equal(pick([glare, { ...breath, caught: 5, name: "Big" }, { ...breath, caught: 6 }], 6), "Breath", "the area that catches most first");
});

test("tactics: a Cunning or Leader monster aims a save at the enemy worst at it; others as before", () => {
  const e = (tokenId, wis, distance) => ({ tokenId, name: tokenId, distance, reach: true, ac: 15, saves: { wis } });
  const foes = [e("near", 5, 5), e("weak", -1, 20), e("mid", 2, 10)];
  assert.deepEqual(N.suggestTarget({ style: "cunning", save: "wis" }, foes), { tokenId: "weak", reason: "lowest WIS save" });
  assert.deepEqual(N.suggestTarget({ style: "leader", save: "wis" }, foes), { tokenId: "weak", reason: "lowest WIS save" });
  assert.equal(N.suggestTarget({ style: "cunning", save: null }, foes).reason, "lowest AC", "no save: as before");
  assert.equal(N.suggestTarget({ style: "instinct", save: "wis", wis: 10 }, foes).tokenId, "near", "an instinct monster takes the nearest");
});

test("the live step runs on real code and data: the Hell Hound's button plans Fire Breath, and used up it shows when it recharges", async () => {
  const P = await import("../scripts/planner.mjs");
  const { statblockStep } = await import("../scripts/selftest-bar.mjs");
  // The step presses the button's own startAbility (statblock.mjs).
  const { registerDismissSetting } = await import("../scripts/dismiss.mjs");
  game.settings.register("flight-plan", "enabled", { scope: "world", config: true, type: Boolean, default: true });
  registerDismissSetting();
  const scene = env.gridScene();
  env.plannerCanvas();
  env.livePage(env.trackerHeader());
  const combat = env.combatOn(scene);
  const made = [];
  const results = [];
  const t = {
    notRun: reason => { throw new Error(`not run: ${reason}`); },
    find2024: async (doc, name) => (doc === "Actor" ? { toObject: () => dnd5e2024("monsters", name) } : null),
    actor: async data => { const { _id, ...rest } = data; const a = env.actor(rest); for (const it of a.items) env.liveActivities(it); return a; },
    token: async (actor, at) => { const tk = env.token(scene, actor, { _id: "hound", name: actor.name, ...at }); made.push(tk); return tk; },
    check: async (name, { do: actions, expect }) => {
      const r = [];
      for (const a of actions) r.push(await a(r));
      for (const [ok, what] of expect) results.push([!!ok(r), what(r)]);
    }
  };
  game.user = game.users.get("gm");
  let fresh = 0;
  await statblockStep(t, { combat, turnOf: async tk => { combat.current = { combatantId: Array.from(combat.combatants).find(c => c.tokenId === tk.id)?.id, round: combat.round }; }, selectToken: async () => {}, view: () => {}, fresh: async () => { fresh++; } });
  assert.deepEqual(results.filter(([ok]) => !ok), [], JSON.stringify(results, null, 1));
  assert.equal(results.length, 6);
  assert.equal(P.isPlanning(), false, "planning stopped");
  assert.equal(Array.from(combat.combatants).length, 0, "its combatant removed");
  assert.equal(fresh, 1, "the fight put back as the other steps expect it");
});

test("the drawn bar's ability buttons are wired to plan with their ability; a used up one and the goal buttons are left to others", async () => {
  const P = await import("../scripts/planner.mjs");
  const { wireAbilities } = await import("../scripts/statblock.mjs");
  const scene = env.gridScene();
  env.plannerCanvas();
  env.livePage(env.trackerHeader());
  const combat = env.combatOn(scene);
  game.user = game.users.get("gm");
  const hound = env.token(scene, monster("Hell Hound"), { _id: "hound2", name: "Test Hell Hound" });
  combat.join(hound); combat.turnOf(hound);
  const button = fp => ({ fp, on: [], addEventListener(type, fn) { if (type === "click") this.on.push(fn); } });
  const buttons = new Map();
  const el = { querySelector: sel => { const fp = /data-fp=([\w-]+)/.exec(sel)?.[1]; if (!buttons.has(fp)) buttons.set(fp, button(fp)); return buttons.get(fp); } };
  const items = GT.goalItems(GT.goalTree(GT.summarise(hound.actor)));
  const used = { fp: "ability-9", ability: "Old Breath", spent: true, label: "Old Breath" };
  wireAbilities(el, hound, { rows: [{ items: [...items, used] }] });
  assert.deepEqual([...buttons.keys()], ["ability-0"], "only the ready ability; goal buttons are wired by panel-wire.mjs");
  await buttons.get("ability-0").on[0]();
  assert.deepEqual([P.session?.goal, P.session?.choice, P.session?.pick?.card], ["spellDamage", "aoe", "Fire Breath"]);
  await P.stopPlanning(true);
});

/** A live run of statblockStep as the usedtp Logger kit runs a check: a message is read with no argument when its expect fails. */
async function runStep({ hidden = null, turn = true, world = false } = {}) {
  const { statblockStep } = await import("../scripts/selftest-bar.mjs");
  const { registerDismissSetting } = await import("../scripts/dismiss.mjs");
  game.settings.register("flight-plan", "enabled", { scope: "world", config: true, type: Boolean, default: true });
  registerDismissSetting();
  const scene = env.gridScene();
  env.plannerCanvas();
  env.livePage(env.trackerHeader());
  const combat = env.combatOn(scene);
  game.user = game.users.get("gm");
  env.setSetting("barHidden", hidden === "this" ? { combatId: combat.id, seen: [] } : hidden);
  const failures = [];
  let passed = 0;
  const t = {
    notRun: reason => { throw new Error(`not run: ${reason}`); },
    find2024: async (doc, name) => (doc === "Actor" ? { toObject: () => dnd5e2024("monsters", name) } : null),
    actor: async data => { const { _id, ...rest } = data; const a = env.actor(rest); for (const it of a.items) env.liveActivities(it); return a; },
    // As the kit's t.token: the token is made from the actor's prototype (dnd5e's "Hell Hound", hostile).
    token: async (actor, at) => env.token(scene, actor, { _id: `hound-${Math.random()}`, name: actor.prototypeToken?.name ?? actor.name, disposition: actor.prototypeToken?.disposition ?? 0, ...at }),
    check: async (name, { do: actions, expect }) => {
      const results = [];
      for (const a of actions) results.push(await a(results));
      for (const [fn, message] of expect) {
        if (fn(results)) { passed++; continue; }
        let text;
        try { text = typeof message === "function" ? message() : message; } catch (err) { text = `condition (state unreadable: ${err?.message})`; }
        failures.push(`timed out waiting for ${text}`);
      }
    }
  };
  // world: the table's own combat, on another scene, takes the tracker back after the step selects its token, as the
  // one-checks of 001a13f and cccdc1e found (KIT-GAP env.trackerShows: game.combat is the tracker's combat).
  const view = () => { if (game.combat?.id !== combat.id) ui.combat.initialize({ combat, render: false }); };
  const theirs = world ? new globalThis.Combat({ _id: "c-world", active: true, started: true, round: 3, turn: 0, scene: "elsewhere" }) : null;
  if (theirs) { game.combats.set(theirs.id, theirs); env.trackerShows(combat); }
  const turnOf = async tk => { view(); if (turn) combat.current = { combatantId: Array.from(combat.combatants).find(c => c.tokenId === tk.id)?.id, round: combat.round }; };
  const selectToken = async () => { view(); if (theirs) ui.combat.initialize({ combat: theirs, render: false }); };
  await statblockStep(t, { combat, turnOf, selectToken, view, fresh: async () => {} });
  if (theirs) { game.combats.delete(theirs.id); env.trackerShows(null); }
  return { failures, passed, combat, scene };
}

test("the one-check of 001a13f: a failed plan check said only \"state unreadable\"; the step now says what it saw", async () => {
  // Nobody's turn and nothing selected: the bar is about no one, so its draw ends the plan, and the plan check fails.
  const { failures, passed } = await runStep({ turn: false });
  assert.equal(passed, 4);
  // Nobody's turn: no suggestion either (0.78.0), and it says what it saw.
  assert.equal(failures.length, 2, failures.join("\n"));
  assert.match(failures[0], /the GM's suggestion says Brute .*; seen null/, failures[0]);
  failures.shift();
  assert.doesNotMatch(failures[0], /state unreadable/, failures[0]);
  assert.match(failures[0], /its button plans Fire Breath; seen \{"goal":null,"choice":null,"card":null\} \(before: not planning; bar about no one, bar hidden false; [^|]*turn of none[^|]*\| after: not planning; bar about no one/, failures[0]);
});

test("the one-check of cccdc1e: with the table's own combat back on the tracker the bar was about no one; the step puts its combat back", async () => {
  const { failures, passed } = await runStep({ world: true });
  assert.deepEqual(failures, []);
  assert.equal(passed, 6);
});

test("the live step shows the bar for itself when this GM hid it, and hides it again after", async () => {
  const { failures, passed, combat } = await runStep({ hidden: "this" });
  assert.deepEqual(failures, []);
  assert.equal(passed, 6);
  assert.deepEqual(game.settings.get("flight-plan", "barHidden"), { combatId: combat.id, seen: [] }, "put back as it was");
});

test("the full run of 0.77.0: the Hell Hound stayed on the map, so the reach ring and Hide steps after it saw a second enemy; the step now removes its creature", async () => {
  const hounds = () => Array.from(game.actors).filter(a => a.name === "Test Hell Hound").length;
  const before = hounds();
  const { failures, passed, scene } = await runStep();
  assert.deepEqual(failures, []);
  assert.equal(passed, 6);
  const { hostilesOf } = await import("../scripts/tokens.mjs");
  const { reachRings } = await import("../scripts/reach.mjs");
  // The goal steps that ran next: the fighter and the goblin on the same scene.
  const fighter = env.mover(scene, { id: "Test Fighter", x: 100, y: 500 });
  env.token(scene, monster("Goblin Warrior"), { _id: "gob", name: "Test Goblin", disposition: -1, x: 300, y: 500 });
  // Hide lights a square no enemy sees (goals.mjs: hostilesOf); the reach ring labels every enemy (reach.mjs reachRings).
  assert.deepEqual(hostilesOf(fighter).map(h => h.name), ["Test Goblin"], "Hide counts only the goblin");
  assert.deepEqual(reachRings(fighter, { gm: true }).map(r => r.name), ["Test Goblin"], "one reach ring label, the goblin's");
  assert.ok(!Array.from(scene.tokens).some(t => t.name === "Hell Hound"), "its token is gone");
  assert.equal(hounds(), before, "its actor is gone");
});

test("the reach ring step reads every reach ring drawing on the canvas, not only the first one", async () => {
  const P = await import("../scripts/planner.mjs");
  const { reachWords } = await import("../scripts/selftest-goals-allies.mjs");
  const scene = env.gridScene();
  env.plannerCanvas({ layers: true });
  env.livePage(env.trackerHeader());
  const combat = env.combatOn(scene);
  game.user = game.users.get("gm");
  const ft = env.mover(scene, { id: "fighter18", name: "Test Fighter", x: 100, y: 500 });
  const gt = env.token(scene, monster("Goblin Warrior"), { _id: "gob18", name: "Test Goblin", disposition: -1, x: 300, y: 500 });
  combat.join(ft); combat.join(gt); combat.turnOf(ft);
  // Another drawing of the same name, first on the canvas.
  const other = new PIXI.Container();
  other.name = "flight-plan-reach";
  other.fpLabels = ["Test Fighter 5 ft", "Test Ally 5 ft"];
  canvas.interface.addChild(other);
  P.startPlanning(ft);
  await env.settle?.();
  const first = canvas.interface.children.find(c => c.name === "flight-plan-reach" && !c.destroyed);
  assert.equal(first.fpLabels.join(" / "), "Test Fighter 5 ft / Test Ally 5 ft", "what the old step read");
  assert.deepEqual(reachWords(), ["Test Fighter 5 ft / Test Ally 5 ft", "Test Goblin 5 ft"], "this copy's ring is the goblin's, the fighter's only enemy");
  await P.stopPlanning(false);
  assert.deepEqual(reachWords(), ["Test Fighter 5 ft / Test Ally 5 ft", ""], "planning ended: this copy's drawing says nothing");
});

// Release 3 (Mick's go Dec 22): Legendary Actions filed under the goals they serve, between the monster's turns.
test("MM 2024 Legendary Actions: each is filed under its goal, a cast by the spell it casts, with the uses left", () => {
  const m = dnd5e2024("monsters", "Adult Red Dragon");
  const rows = S.legendariesOf(m.items, { max: 3, spent: 1 }).map(a => [a.name, a.goal, a.when, a.limit.text, a.limit.ready]);
  assert.ok(rows.length >= 3, JSON.stringify(rows));
  for (const r of rows) assert.deepEqual(r.slice(2), ["Legendary", "2 of 3 left", true], r[0]);
  const rays = rows.find(r => /^Fiery Rays: /.test(r[0]));
  assert.ok(rays, `the cast names its spell: ${JSON.stringify(rows)}`);
  assert.equal(rays[1], "spellDamage", "Scorching Ray deals damage");
  assert.ok(rows.some(r => r[0] === "Pounce"), "Pounce, a utility, is its own row");
  const spent = S.legendariesOf(m.items, { max: 3, spent: 3 })[0].limit;
  assert.deepEqual([spent.ready, spent.back], [false, "Used up: back at the start of its turn"]);
  assert.deepEqual(S.abilitiesOf(m.items).map(a => a.when).filter(w => w === "Legendary"), [], "never on its own turn's list");
});

test("MM 2024 Legendary Actions: Command is a special order with no damage, Pounce hurts enemies and is no longer a buff", () => {
  const m = dnd5e2024("monsters", "Adult Red Dragon");
  const rows = Object.fromEntries(S.legendariesOf(m.items, { max: 3 }).map(a => [a.name, [a.goal, a.tags]]));
  assert.deepEqual(rows["Commanding Presence: Command"], ["special", []]);
  assert.deepEqual(rows["Pounce"], ["spellDamage", ["damage"]]);
  assert.deepEqual(rows["Fiery Rays: Scorching Ray"], ["spellDamage", ["damage"]]);
});

test("MM 2024 Legendary Actions: an action with no cost written costs one use", () => {
  const m = structuredClone(dnd5e2024("monsters", "Adult Red Dragon"));
  const pounce = m.items.find(i => i.name === "Pounce");
  for (const a of Object.values(pounce.system.activities)) if (a.activation?.type === "legendary") a.activation.value = null;
  const row = S.legendariesOf(m.items, { max: 3, spent: 3 }).find(a => a.name === "Pounce");
  assert.deepEqual([row.cost, row.limit.ready], [1, false]);
});

test("between its turns, a legendary monster's bar offers only its Legendary Actions and Reactions, with their uses", () => {
  const d = monster("Adult Red Dragon");
  d.system.resources.legact = { max: 3, spent: 0, value: 3 };
  const summary = GT.summarise(d, { between: true });
  const tree = C.stillTree(GT.goalTree(summary), { used: true, action: false, bonus: false, reaction: true, legendary: 3, feet: 0, attacks: 0 }, summary);
  const shown = tree.abilities.map(a => [a.name, a.when, a.line2]);
  assert.ok(shown.length >= 3 && shown.every(a => a[1] === "Legendary" || a[1] === "Reaction"), JSON.stringify(shown));
  assert.ok(shown.some(a => /^Fiery Rays: /.test(a[0]) && a[2] === "Legendary, 3 of 3 left"), JSON.stringify(shown));
  const goals = tree.groups.flatMap(g => g.goals.map(x => x.id));
  assert.ok(!goals.includes("attack"), `no Attack action between turns: ${goals}`);
  const own = C.stillTree(GT.goalTree(GT.summarise(d)), { used: true, action: true, bonus: true, reaction: true, feet: 30, attacks: 0 }, GT.summarise(d));
  assert.ok(!own.abilities.some(a => a.when === "Legendary"), "on its own turn: none");
  const none = C.stillTree(GT.goalTree(summary), { used: true, action: false, bonus: false, reaction: true, legendary: 0, feet: 0, attacks: 0 }, summary);
  assert.ok(!none.abilities.some(a => a.when === "Legendary"), "no uses left: none");
});

test("tactics: a Legendary Action is never the suggestion (when to spend one is the GM's call)", () => {
  assert.equal(N.pickAbility([{ name: "Fiery Rays: Scorching Ray", kind: "legendary", save: undefined, inMultiattack: false }, { name: "Pounce", kind: "legendary", save: "dex" }], { enemies: 2 }), null);
});

test("the Legendary Actions live step runs on real code and data: Fiery Rays with 2 of 3 uses between turns, none on its own, and it cleans up", async () => {
  const { legendaryStep } = await import("../scripts/selftest-bar.mjs");
  game.settings.register("flight-plan", "enabled", { scope: "world", config: true, type: Boolean, default: true });
  const scene = env.gridScene();
  env.plannerCanvas();
  env.livePage(env.trackerHeader());
  const combat = env.combatOn(scene);
  game.user = game.users.get("gm");
  const ft = env.mover(scene, { id: "fighterL", name: "Test Fighter", x: 100, y: 500 });
  combat.join(ft);
  const dragons = () => Array.from(game.actors).filter(a => a.name === "Test Red Dragon").length;
  const before = dragons();
  const failures = [];
  let passed = 0;
  const t = {
    notRun: reason => { throw new Error(`not run: ${reason}`); },
    find2024: async (doc, name) => (doc === "Actor" ? { toObject: () => dnd5e2024("monsters", name) } : null),
    actor: async data => { const { _id, ...rest } = data; const a = env.actor(rest); for (const it of a.items) env.liveActivities(it); return a; },
    token: async (actor, at) => env.token(scene, actor, { _id: `dragon-${Math.random()}`, name: actor.prototypeToken?.name ?? actor.name, disposition: actor.prototypeToken?.disposition ?? 0, ...at }),
    check: async (name, { do: actions, expect }) => {
      for (const a of actions) await a();
      for (const [fn, message] of expect) { if (fn()) passed++; else failures.push(message()); }
    }
  };
  const turnOf = async tk => { combat.current = { combatantId: Array.from(combat.combatants).find(c => c.tokenId === tk.id)?.id, round: combat.round }; };
  await legendaryStep(t, { SQ: 100, combat, ft, turnOf, view: () => {} });
  assert.deepEqual(failures, []);
  assert.equal(passed, 5);
  assert.equal(dragons(), before, "its actor is gone");
  assert.ok(!Array.from(scene.tokens).some(x => x.name === "Adult Red Dragon"), "its token is gone");
});

test("the Legendary Actions live step, with the table's own combat taking the tracker back after each turn change, still reads the sandbox fight", async () => {
  const { legendaryStep } = await import("../scripts/selftest-bar.mjs");
  game.settings.register("flight-plan", "enabled", { scope: "world", config: true, type: Boolean, default: true });
  const scene = env.gridScene();
  env.plannerCanvas();
  env.livePage(env.trackerHeader());
  const combat = env.combatOn(scene);
  game.user = game.users.get("gm");
  const ft = env.mover(scene, { id: "fighterL", name: "Test Fighter", x: 100, y: 500 });
  combat.join(ft);
  const dragons = () => Array.from(game.actors).filter(a => a.name === "Test Red Dragon").length;
  const before = dragons();
  const failures = [];
  let passed = 0;
  const t = {
    notRun: reason => { throw new Error(`not run: ${reason}`); },
    find2024: async (doc, name) => (doc === "Actor" ? { toObject: () => dnd5e2024("monsters", name) } : null),
    actor: async data => { const { _id, ...rest } = data; const a = env.actor(rest); for (const it of a.items) env.liveActivities(it); return a; },
    token: async (actor, at) => env.token(scene, actor, { _id: `dragon-${Math.random()}`, name: actor.prototypeToken?.name ?? actor.name, disposition: actor.prototypeToken?.disposition ?? 0, ...at }),
    check: async (name, { do: actions, expect }) => {
      for (const a of actions) await a();
      for (const [fn, message] of expect) { if (fn()) passed++; else failures.push(message()); }
    }
  };
  // As the one-checks of 001a13f and cccdc1e found: the table's own combat, on another scene, takes the tracker back.
  const theirs = new globalThis.Combat({ _id: "c-world-l", active: true, started: true, round: 3, turn: 0, scene: "elsewhere" });
  game.combats.set(theirs.id, theirs);
  env.trackerShows(combat);
  const view = () => { if (game.combat?.id !== combat.id) ui.combat.initialize({ combat, render: false }); };
  const turnOf = async tk => { combat.current = { combatantId: Array.from(combat.combatants).find(c => c.tokenId === tk.id)?.id, round: combat.round }; ui.combat.initialize({ combat: theirs, render: false }); };
  await legendaryStep(t, { SQ: 100, combat, ft, turnOf, view });
  game.combats.delete(theirs.id);
  env.trackerShows(null);
  assert.deepEqual(failures, []);
  assert.equal(passed, 5);
  assert.equal(dragons(), before, "its actor is gone");
  assert.ok(!Array.from(scene.tokens).some(x => x.name === "Adult Red Dragon"), "its token is gone");
});

test("the Light Sensitivity live step runs on real code and 2024 Cloaker data, with the table's combat taking the tracker back, and puts the daylight back", async () => {
  const { lightStep } = await import("../scripts/selftest-bar.mjs");
  game.settings.register("flight-plan", "enabled", { scope: "world", config: true, type: Boolean, default: true });
  const scene = env.gridScene();
  scene.environment = { globalLight: { enabled: true } };
  env.sceneLights(scene);
  env.plannerCanvas();
  env.livePage(env.trackerHeader());
  const combat = env.combatOn(scene);
  game.user = game.users.get("gm");
  const ft = env.mover(scene, { id: "fighterLs", name: "Test Fighter", x: 100, y: 100 });
  combat.join(ft);
  const failures = [];
  let passed = 0;
  const t = {
    notRun: reason => { throw new Error(`not run: ${reason}`); },
    find2024: async (doc, name) => (doc === "Actor" ? { toObject: () => dnd5e2024("monsters", name) } : null),
    actor: async data => { const { _id, ...rest } = data; const a = env.actor(rest); for (const it of a.items) env.liveActivities(it); return a; },
    token: async (actor, at) => env.token(scene, actor, { _id: `light-${Math.random()}`, name: actor.name, disposition: actor.prototypeToken?.disposition ?? 0, ...at }),
    until: async (fn, message) => { for (let i = 0; i < 20; i++) { if (fn()) return; await env.settle?.(); } failures.push(`timed out waiting for ${message()}`); },
    check: async (name, { do: actions, expect }) => {
      for (const a of actions) await a();
      for (const [fn, message] of expect) { if (fn()) passed++; else failures.push(message()); }
    }
  };
  const theirs = new globalThis.Combat({ _id: "c-world-light", active: true, started: true, round: 3, turn: 0, scene: "elsewhere" });
  game.combats.set(theirs.id, theirs);
  env.trackerShows(combat);
  const view = () => { if (game.combat?.id !== combat.id) ui.combat.initialize({ combat, render: false }); };
  const turnOf = async tk => { combat.current = { combatantId: Array.from(combat.combatants).find(c => c.tokenId === tk.id)?.id, round: combat.round }; ui.combat.initialize({ combat: theirs, render: false }); };
  try {
    await lightStep(t, { SQ: 100, combat, ft, turnOf, view });
  } finally { game.combats.delete(theirs.id); env.trackerShows(null); env.light(); }
  assert.deepEqual(failures, []);
  assert.equal(passed, 6);
  assert.equal(scene.environment.globalLight.enabled, true, "the daylight is back on");
  assert.equal(Array.from(scene.lights ?? []).length, 0, "its light is gone");
  assert.ok(!Array.from(game.actors).some(a => /^Test (Cloaker|Lit|Dark)$/.test(a.name)), "its actors are gone");
});

// Mick's full run of 0.81.0: 237 passed, 11 failed, every failure after the Legendary Actions and Light Sensitivity steps
// in the bar feature, and all of them the fighter acting Prone (Drop prone gone, Stand up shown, moves costing double).
// Cause: the Huge dragon was made on square 0,0, over the fighter's square 2,2; turnOf moves the turn on with
// combat.nextTurn, the fighter's turn ended inside the dragon's space, and Flight Plan made it Prone (spaces.mjs
// onTurnEndSpaces), as it should. This runs both steps with the live run's squares and its turn ends.
test("the full run of 0.81.0: the Legendary Actions and Light Sensitivity steps leave no creature in another's space, so nobody ends a turn Prone", async () => {
  const { legendaryStep, lightStep } = await import("../scripts/selftest-bar.mjs");
  const { onTurnEndSpaces } = await import("../scripts/spaces.mjs");
  for (const key of ["enabled", "creatureSpaces"]) game.settings.register("flight-plan", key, { scope: "world", config: true, type: Boolean, default: true });
  const scene = env.gridScene();
  scene.environment = { globalLight: { enabled: true } };
  env.sceneLights(scene);
  env.plannerCanvas();
  env.livePage(env.trackerHeader());
  const combat = env.combatOn(scene);
  game.user = game.users.get("gm");
  // The live run's tokens: the fighter on 2,2, the goblin on 10,8, the ally parked on 13,0.
  const ft = env.mover(scene, { id: "fighterFR", name: "Test Fighter", x: 200, y: 200 });
  const gt = env.mover(scene, { id: "goblinFR", name: "Test Goblin", x: 1000, y: 800, disposition: -1, owner: false });
  env.mover(scene, { id: "allyFR", name: "Test Ally", x: 1300, y: 0 });
  combat.join(ft); combat.join(gt);
  const failures = [];
  let passed = 0;
  const t = {
    notRun: reason => { throw new Error(`not run: ${reason}`); },
    find2024: async (doc, name) => (doc === "Actor" ? { toObject: () => dnd5e2024("monsters", name) } : null),
    actor: async data => { const { _id, ...rest } = data; const a = env.actor(rest); for (const it of a.items) env.liveActivities(it); return a; },
    // As t.token does in Foundry: the token takes its size from the actor's prototype (the dragon is Huge, 3 by 3).
    token: async (actor, at) => env.covers(env.token(scene, actor, { _id: `fr-${Math.random()}`, name: actor.name, disposition: actor.prototypeToken?.disposition ?? 0,
      width: actor.prototypeToken?.width ?? 1, height: actor.prototypeToken?.height ?? 1, ...at })),
    until: async (fn, message) => { for (let i = 0; i < 20; i++) { if (fn()) return; await env.settle?.(); } failures.push(`timed out waiting for ${message()}`); },
    check: async (name, { do: actions, expect }) => {
      for (const a of actions) await a();
      for (const [fn, message] of expect) { if (fn()) passed++; else failures.push(message()); }
    }
  };
  // As the live turnOf: each turn passed on ends that creature's turn (features.mjs runs onTurnEndSpaces for it).
  const turnOf = async tk => {
    const ending = Array.from(combat.combatants).find(c => c.id === combat.current?.combatantId)?.token;
    if (ending && ending.id !== tk.id) await onTurnEndSpaces(ending);
    combat.current = { combatantId: Array.from(combat.combatants).find(c => c.tokenId === tk.id)?.id, round: combat.round };
  };
  await turnOf(ft);
  try {
    await legendaryStep(t, { SQ: 100, combat, ft, turnOf, view: () => {} });
    await lightStep(t, { SQ: 100, combat, ft, turnOf, view: () => {} });
  } finally { env.light(); }
  assert.equal(ft.actor.statuses.has("prone"), false, "the fighter is not Prone");
  assert.equal(gt.actor.statuses.has("prone"), false, "the goblin is not Prone");
  assert.deepEqual(failures, []);
  assert.equal(passed, 11);
});
