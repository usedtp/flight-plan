// 0.75.0: class features and roll options on the goals. Run: node --test --test-reporter=spec tests/goal-notes.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { flightWorld } from "./support/world.mjs";

const env = flightWorld();
const GT = await import("../scripts/goal-tree.mjs");
game.settings.register("flight-plan", "rollOptions", { scope: "world", config: true, type: Boolean, default: true });

/** A 2024 Guard, with any 2024 class or origin features added by name. */
function guard(features = []) {
  const actor = env.actor2024("Guard", { name: "Test Guard" });
  for (const [pack, name] of features) env.item2024(actor, pack, name);
  return actor;
}
const first = (goal, actor, choice = null) => GT.stepsFor(goal, choice, null, GT.summarise(actor))[0].label;

test("with no class features or roll options a goal's first step reads as before", () => {
  env.setSetting("rollOptions", true);
  const plain = guard();
  assert.equal(first("hide", plain), "Spot out of every enemy's sight");
  assert.equal(first("attack", plain), "With");
  assert.equal(first("movement", plain), "How");
});

test("Hide and the other check goals name the roll options this creature has: Heroic Inspiration and Halfling Luck", () => {
  env.setSetting("rollOptions", true);
  const actor = guard([["origins", "Luck"]]);
  actor.system.attributes.inspiration = true;
  for (const goal of ["hide", "sneakAway", "search", "study", "influence", "escape"]) {
    assert.match(first(goal, actor), / · On the roll: Use Heroic Inspiration, Halfling Luck$/, goal);
  }
  assert.doesNotMatch(first("attack", actor), /On the roll/, "attack rolls are not check cards");
});

test("an option used up or switched off is not listed", () => {
  const actor = guard([["origins", "Luck"]]);
  actor.system.attributes.inspiration = false;
  env.setSetting("rollOptions", true);
  assert.match(first("hide", actor), /On the roll: Halfling Luck$/, "no Heroic Inspiration to spend");
  env.setSetting("rollOptions", false);
  assert.equal(first("hide", actor), "Spot out of every enemy's sight", "Check card roll options off: no line");
  env.setSetting("rollOptions", true);
});

test("Steady Aim (2024 Rogue) is noted on Attack, Fleet Step (2024 Monk) on Retreat and Movement", () => {
  const rogue = guard([["classes", "Steady Aim"]]);
  assert.match(first("attack", rogue), /^With · Steady Aim: Bonus Action for Advantage if you haven't moved this turn; Speed 0 after$/);
  const monk = guard([["classes", "Fleet Step"]]);
  assert.match(first("retreat", monk), /· Fleet Step: Step of the Wind right after another Bonus Action/);
  assert.match(first("movement", monk), /· Fleet Step: Step of the Wind right after another Bonus Action/);
  assert.doesNotMatch(first("attack", monk), /Fleet Step/);
});

// The SRD holds neither Cloak of Shadows nor Trickster's Transposition, and Roving Aim only in part: these go by feature name.
test("Roving Aim keeps Speed, Cloak of Shadows is noted on Movement and Sneak away, Trickster's Transposition on Movement", () => {
  const notes = (goal, features) => GT.stepsFor(goal, null, null, { features })[0].label;
  assert.match(notes("attack", ["Steady Aim", "Roving Aim"]), /Steady Aim: Bonus Action for Advantage if you haven't moved this turn$/);
  assert.match(notes("movement", ["Cloak of Shadows"]), /Cloak of Shadows: while shrouded, through occupied spaces as Difficult Terrain/);
  assert.match(notes("sneakAway", ["Cloak of Shadows"]), /Cloak of Shadows: while shrouded, Invisible and through occupied spaces/);
  assert.match(notes("movement", ["Trickster’s Transposition"]), /Trickster's Transposition: move your illusion \(Bonus Action\) and swap places with it/);
});

test("more than three roll options: the first three and how many more", () => {
  // Real 2024 sources: Portent (Divination Wizard), Heroic Inspiration, Luck (Halfling), Bardic Inspiration (the Inspired effect).
  const help = GT.rollHelpFor({ items: [{ name: "Portent", uses: { max: 0, value: 0 } }, { name: "Luck", uses: { max: 0, value: 0 } }], effects: ["Inspired"], inspiration: true });
  assert.deepEqual(help.hide, ["Portent", "Use Heroic Inspiration", "Halfling Luck", "Bardic Inspiration"]);
  assert.match(GT.stepsFor("hide", null, null, { rollHelp: help })[0].label, /On the roll: Portent, Use Heroic Inspiration, Halfling Luck and 1 more$/);
});

test("options tied to one skill or ability, or to proficiency, show only on goals that roll it", () => {
  // Winter Camouflage: Stealth only. Glibness: Charisma checks. Psi-Bolstered Knack: proficient checks.
  const holder = { items: ["Winter Camouflage", "Psi-Bolstered Knack"].map(name => ({ name, uses: { max: 0, value: 0 } })), effects: ["Glibness"] };
  const help = GT.rollHelpFor(holder, ["prc"]);
  assert.ok(help.hide?.includes("Winter Camouflage") && !help.search?.includes("Winter Camouflage"), JSON.stringify(help));
  assert.ok(help.influence?.includes("Glibness") && !help.hide?.includes("Glibness"), JSON.stringify(help));
  assert.ok(help.search?.includes("Psi-Bolstered Knack") && !help.study?.includes("Psi-Bolstered Knack"), JSON.stringify(help));
});

test("the live step picks Hide on the bar and reads the roll option on its Next line", async () => {
  const P = await import("../scripts/planner.mjs");
  const { summaryFor } = await import("../scripts/goal-scene.mjs");
  const { rollHelpStep } = await import("../scripts/selftest-bar.mjs");
  const { registerDismissSetting } = await import("../scripts/dismiss.mjs");
  game.settings.register("flight-plan", "enabled", { scope: "world", config: true, type: Boolean, default: true });
  registerDismissSetting();
  env.setSetting("rollOptions", true);
  const scene = env.gridScene();
  env.plannerCanvas();
  const ft = env.token(scene, guard(), { _id: "fighter", name: "Test Guard" });
  const combat = env.combatOn(scene);
  combat.join(ft); combat.turnOf(ft);
  // The bar as the live step reads it: the Hide goal button, and the Next line of the goal being planned.
  env.livePage(env.trackerHeader(), { onBar: sel => (sel.endsWith('[data-fp="goal-hide"]') ? { sel }
    : sel.endsWith(".fp-next") && P.session ? { textContent: `Next: ${GT.stepsFor(P.session.goal, null, null, summaryFor(ft))[0].label}` } : null) });
  const results = [];
  const t = {
    notRun: reason => { throw new Error(`not run: ${reason}`); },
    until: async (fn, message) => { if (!fn()) throw new Error(typeof message === "function" ? message() : message); },
    check: async (name, { do: actions, expect }) => {
      for (const a of actions) await a();
      for (const [ok, what] of expect) results.push([!!ok(), what()]);
    }
  };
  const press = async (_t, fp) => { P.startPlanning(ft, () => {}); P.setGoal(fp.replace("goal-", "")); };
  await rollHelpStep(t, { BAR: "#flight-plan-panel", combat, ft, press, selectToken: async () => {}, shown: () => "" });
  assert.deepEqual(results.filter(([ok]) => !ok), [], JSON.stringify(results));
  assert.equal(results.length, 2);
  assert.equal(ft.actor.system.attributes.inspiration, false, "Heroic Inspiration put back as it was");
  assert.equal(P.isPlanning(), false);
});

test("an option paid from a pool shows only while the pool has uses: Tactical Mind and Second Wind (2024 Fighter)", () => {
  env.setSetting("rollOptions", true);
  const actor = guard([["classes", "Tactical Mind"], ["classes", "Second Wind"]]);
  const wind = Array.from(actor.items).find(i => i.name === "Second Wind");
  wind.system.uses.max = 2; // as Foundry prepares @scale.fighter.second-wind for a level 2 Fighter
  assert.match(first("search", actor), /On the roll: Tactical Mind$/, "two uses of Second Wind left");
  wind.system.uses.spent = 2;
  assert.doesNotMatch(first("search", actor), /Tactical Mind/, "Second Wind used up");
});

test("an option for proficient checks shows on goals using a skill the creature is proficient in (the 2024 Guard: Perception)", () => {
  env.setSetting("rollOptions", true);
  const actor = guard();
  // The SRD has no Soulknife: Psi-Bolstered Knack goes by name.
  env.item(actor, { name: "Psi-Bolstered Knack", type: "feat" });
  assert.match(first("search", actor), /Psi-Bolstered Knack/, "Search can use Perception");
  assert.doesNotMatch(first("study", actor), /Psi-Bolstered Knack/, "Study uses no skill the Guard is proficient in");
});

test("0.75.2: each roll option is checked once per creature, not once per goal (summarise runs on every bar draw)", async () => {
  const { ROLL_TRAITS } = await import("../scripts/roll-traits.mjs");
  const reads = new Map();
  // The real 2024 options, each counting how often its item names are read.
  const traits = ROLL_TRAITS.map(t => new Proxy(t, { get(o, k) { if (k === "items") reads.set(o.id, (reads.get(o.id) ?? 0) + 1); return o[k]; } }));
  const help = GT.rollHelpFor({ items: [{ name: "Luck", uses: { max: 0, value: 0 } }], effects: [], inspiration: true }, [], traits);
  assert.deepEqual(help.hide, ["Use Heroic Inspiration", "Halfling Luck"], "same answer");
  assert.ok(reads.size > 0, "the options passed in are the ones read");
  const most = Math.max(...reads.values());
  assert.ok(most <= 3, `an option's items read at most 3 times; most: ${most} (${[...reads].filter(([, n]) => n === most).map(([id]) => id)})`);
});

test("options for saving throws only (Fanatical Focus, 2024 Berserker) are not named on a check goal", () => {
  const help = GT.rollHelpFor({ items: [{ name: "Fanatical Focus", uses: { max: 0, value: 0 } }], effects: [] });
  assert.deepEqual(help, {}, JSON.stringify(help));
});

test("the live Hide step is not run in a dry run, and says what the bar showed when the Hide goal is missing", async () => {
  const { rollHelpStep } = await import("../scripts/selftest-bar.mjs");
  const scene = env.gridScene();
  env.plannerCanvas();
  const ft = env.token(scene, guard(), { _id: "fighter2", name: "Test Guard" });
  const combat = env.combatOn(scene);
  combat.join(ft); combat.turnOf(ft);
  env.livePage(env.trackerHeader());
  const t = {
    notRun: reason => { throw new Error(`not run: ${reason}`); },
    until: async (fn, message) => { if (!fn()) throw new Error(typeof message === "function" ? message() : message); },
    check: async (name, { do: actions }) => { for (const a of actions) await a(); }
  };
  const h = { BAR: "#flight-plan-panel", combat, ft, press: async () => {}, selectToken: async () => {}, shown: () => "Attack, Dodge" };
  globalThis.flightPlanDryRun = true;
  try { await assert.rejects(rollHelpStep(t, h), /not run: dry run/); } finally { delete globalThis.flightPlanDryRun; }
  env.setSetting("rollOptions", false);
  await assert.rejects(rollHelpStep(t, h), /not run: Check card roll options are switched off/, "never passed with the options off");
  env.setSetting("rollOptions", true);
  await assert.rejects(rollHelpStep(t, h), /Hide goal on the bar \(bar shows: Attack, Dodge\)/);
  assert.equal(ft.actor.system.attributes.inspiration, false, "Heroic Inspiration put back");
});
