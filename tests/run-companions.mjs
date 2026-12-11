// Node tests with a mocked Foundry (part of the old tests/run.mjs). Run: node tests/run-companions.mjs
import assert from "node:assert/strict";
import { GRID, combat, makeToken, scene, add, T, E, store, GT, ids, allGoals, area, SPHERE10, act, goblin, hinder, spellData, cureWounds, actorData, familiarOf, goalIds, l2Labels, test, done } from "./support/run-env.mjs";

// ---------- 05b section 18.7: companions and mounts (0.35.0, B77) ----------
const chillTouch = () => spellData("Chill Touch", 0, { activities: [act({ type: "attack", damage: { parts: [{}] } })] });
const eldritchBlast = () => spellData("Eldritch Blast", 0, { units: "ft", range: 120, activities: [act({ type: "attack", damage: { parts: [{}] } })] });
const protPoison = () => spellData("Protection from Poison", 2);

await test("18.7 familiar never attacks: exactly its list, Healing from the owner's touch spell", () => {
  const s = familiarOf([cureWounds()]);
  for (const gone of ["attack", "grapple", "shove", "spellDamage"]) assert.ok(!goalIds(s).includes(gone), `${gone} shown: ${goalIds(s)}`);
  assert.deepEqual(goalIds(s), ["cover", "dash", "disengage", "dodge", "healing", "help", "hide", "influence", "movement", "search", "seeThrough", "study"]);
  assert.ok(!goalIds(familiarOf([])).includes("healing"), "no touch spell and no ally down: no Healing");
  assert.deepEqual(["disengage", "dash", "seeThrough"].map(GT.goalLabel), ["Disengage", "Dash", "See through its eyes"]);
  assert.deepEqual(GT.stepsFor("seeThrough").map(x => x.label), ["See through its eyes: your Bonus Action"]);
  assert.deepEqual(GT.level2("seeThrough", s), []);
});
await test("18.7 familiar touch damage: only your touch spell, its Reaction", () => {
  const s = familiarOf([chillTouch(), eldritchBlast()]);
  assert.ok(goalIds(s).includes("spellDamage"), `${goalIds(s)}`);
  assert.deepEqual(l2Labels("spellDamage", s), ["Single target"]);
  const rows = GT.level3("spellDamage", "single", s);
  assert.deepEqual(rows.map(r => r.name), ["Chill Touch"], "Eldritch Blast is not a touch spell");
  assert.ok(rows[0].line2.includes("your touch spell, its Reaction"), rows[0].line2);
  assert.ok(!goalIds(familiarOf([eldritchBlast()])).includes("spellDamage"), "no touch damage spell: no Spell damage");
});
await test("18.7 two givers: your touch spell or it does it, each lists its own rows", () => {
  const s = familiarOf([cureWounds()], { downAlly: true });
  assert.deepEqual(l2Labels("healing", s), ["Your touch spell", "It does it"]);
  const [touch, own] = GT.level2("healing", s).map(c => c.id);
  const rows = GT.level3("healing", touch, s);
  assert.deepEqual(rows.map(r => r.name), ["Cure Wounds"]);
  assert.ok(rows[0].line2.includes("1 target"), rows[0].line2);
  assert.deepEqual(GT.level3("healing", own, s).map(r => r.name), ["First aid"], "its own rows: Stabilize only");
});
await test("18.7 one giver: level 2 is the usual one and the row says who", () => {
  const s = familiarOf([cureWounds()]);
  assert.deepEqual(l2Labels("healing", s), ["Single target"]);
  const row = GT.level3("healing", "single", s)[0];
  assert.equal(row?.name, "Cure Wounds");
  assert.ok(row.line2.includes("your touch spell, its Reaction"), row.line2);
  const own = familiarOf([], { downAlly: true });
  assert.deepEqual(l2Labels("healing", own), ["Stabilize"]);
  assert.ok(GT.level3("healing", "stabilize", own)[0].line2.includes("its own action"), GT.level3("healing", "stabilize", own)[0].line2);
});
await test("18.7 wake or cure: Protection from Poison by touch, or it shakes the sleeper awake", () => {
  const s = familiarOf([protPoison()], { allyConditions: ["poisoned", "spellbound"] });
  assert.deepEqual(l2Labels("endCondition", s), ["Your touch spell", "It does it"]);
  const [touch, own] = GT.level2("endCondition", s).map(c => c.id);
  assert.deepEqual(GT.level3("endCondition", touch, s).map(r => r.name), ["Protection from Poison"]);
  assert.deepEqual(GT.level3("endCondition", own, s).map(r => r.name), ["Shake them awake"]);
  const one = familiarOf([], { allyConditions: ["spellbound"] });
  assert.deepEqual(l2Labels("endCondition", one), ["Unconscious or Incapacitated"], "one giver: the usual level 2");
  assert.deepEqual(GT.level3("endCondition", "spellbound", one).map(r => r.name), ["Shake them awake"]);
  assert.ok(!goalIds(familiarOf([], { allyConditions: ["grappled"] })).includes("endCondition"), "a familiar cannot Shove or Grapple the grappler");
});
const beastOfLand = (name = "Beast of the Land", ctx = {}) => GT.summarise(actorData(name), { helper: "primal", ...ctx });
await test("18.7 companion free goals: Dodge needs no order, Attack has two, others say Command it", () => {
  const s = beastOfLand();
  for (const free of ["dodge", "movement"]) assert.ok(!GT.level2(free, s).some(c => /Command|Instead/.test(c.label)), `${free}: ${l2Labels(free, s)}`);
  assert.deepEqual(GT.level2("dodge", s), []);
  assert.deepEqual(l2Labels("attack", s), ["Command it", "Instead of one of your attacks"]);
  assert.deepEqual(l2Labels("shove", s), ["Push 5 ft", "Knock Prone"]);
  assert.ok(GT.level2("shove", s).every(c => c.line2?.includes("Command it: your Bonus Action")), JSON.stringify(GT.level2("shove", s)));
  assert.ok(GT.stepsFor("disengage", null, null, s).some(x => x.label.includes("Command it: your Bonus Action")), JSON.stringify(GT.stepsFor("disengage", null, null, s)));
  assert.ok(!GT.stepsFor("dodge", null, null, s).some(x => x.label.includes("Command it")), "Dodge is free");
  assert.deepEqual(goalIds(s), ["attack", "cover", "dash", "disengage", "dodge", "help", "hide", "influence", "movement", "search", "shove", "study"]);
  assert.ok(goalIds(beastOfLand("Beast of the Sea")).includes("grapple"), "Beast of the Sea can Grapple");
  const down = beastOfLand("Beast of the Land", { downAlly: true });
  assert.deepEqual(l2Labels("healing", down), ["Stabilize"]);
  assert.ok(GT.level3("healing", "stabilize", down)[0].line2.includes("Command it: your Bonus Action"));
  const alone = beastOfLand("Beast of the Land", { ownerIncapacitated: true });
  assert.deepEqual(GT.level2("attack", alone), [], "you Incapacitated: it acts on its own");
  assert.deepEqual(l2Labels("shove", alone), ["Push 5 ft", "Knock Prone"]);
  assert.ok(!JSON.stringify(GT.level2("shove", alone)).includes("Command it"));
});
await test("18.7 controlled mount: exactly Dodge, Disengage, Take cover, Movement, Dash", () => {
  const horse = GT.summarise(actorData("Test Riding Horse"), { helper: "controlledMount", downAlly: true, allyConditions: ["spellbound"], doorNear: true });
  assert.deepEqual(allGoals(GT.goalTree(horse)).map(g => g.label), ["Dodge", "Disengage", "Take cover", "Movement", "Dash"]);
});
await test("18.7 Find Steed: the type adds its goal, its Bonus Action once per Long Rest", () => {
  const feature = (name, spent = 0) => ({ name, type: "feat", system: { uses: { max: "1", spent }, activities: [] } });
  const steed = (name, spent) => GT.summarise(actorData("Test Steed", [feature(name, spent)]), { helper: "controlledMount" });
  for (const [name, goal] of [["Healing Touch", "healing"], ["Fell Glare", "debuff"], ["Fey Step", "teleport"]]) {
    const s = steed(name, 0);
    assert.ok(goalIds(s).includes(goal), `${name}: ${goalIds(s)}`);
    assert.equal(goalIds(s).length, 6, `${name}: only its own goal added: ${goalIds(s)}`);
    assert.deepEqual(l2Labels(goal, s), ["Single target"]);
    const row = GT.level3(goal, "single", s)[0];
    assert.equal(row.name, name);
    assert.ok(row.line2.includes("Bonus Action") && row.line2.includes("1 use per Long Rest"), row.line2);
    assert.equal(goalIds(steed(name, 1)).length, 5, `${name} used up: not shown`);
  }
  assert.equal(GT.goalLabel("teleport"), "Teleport");
});
await test("18.7 beast: Healing only if its stat block has it, even with an ally down", () => {
  const wolf = GT.summarise(actorData("Test Wolf"), { helper: "beast", downAlly: true });
  assert.ok(goalIds(wolf).includes("attack"), `${goalIds(wolf)}`);
  assert.ok(!goalIds(wolf).includes("healing"), `${goalIds(wolf)}`);
  const healer = GT.summarise(actorData("Test Unicorn", [spellData("Healing Word", 1, { units: "ft", range: 60, activities: [act({ type: "heal" })] })]), { helper: "beast" });
  assert.ok(goalIds(healer).includes("healing"), "a healing spell in the stat block");
});
await test("18.7 summaryFor reads who the creature is: familiar and its owner within 100 ft, primal, beast, ridden mount", async () => {
  const GS = await import("../scripts/goal-scene.mjs");
  const had = globalThis.game.settings;
  globalThis.game.settings = { get: (m, k) => ["companions", "mounts"].includes(k) };
  scene.tokens.length = 0; combat.combatants.length = 0;
  try {
    const owner = add(makeToken({ id: "b77own", x: 0, y: 0 }));
    Object.assign(owner.actor, { uuid: "Actor.b77own", name: "Test Wizard", items: [cureWounds()], effects: [] });
    const pet = add(makeToken({ id: "b77pet", x: 20 * GRID, y: 0 }));
    let flag = { owner: "Actor.b77own", type: "familiar" };
    Object.assign(pet.actor, { uuid: "Actor.b77pet", name: "Test Owl", type: "npc", effects: [], getFlag: (m, k) => (k === "companion" ? flag : undefined) });
    const s = GS.summaryFor(pet);
    assert.equal(s.helper, "familiar");
    assert.ok(goalIds(s).includes("healing"), `100 ft: its owner's touch spell: ${goalIds(s)}`);
    pet._source.x = 21 * GRID;
    assert.ok(!goalIds(GS.summaryFor(pet)).includes("healing"), "105 ft: no touch spell");
    pet._source.x = GRID;
    flag = { owner: "Actor.b77own", type: "beast" };
    assert.equal(GS.summaryFor(pet).helper, "primal");
    assert.deepEqual(l2Labels("attack", GS.summaryFor(pet)), ["Command it", "Instead of one of your attacks"]);
    owner.actor.statuses.add("incapacitated");
    assert.deepEqual(GT.level2("attack", GS.summaryFor(pet)), []);
    owner.actor.statuses.delete("incapacitated");
    flag = undefined;
    pet.actor.system.details = { type: { value: "beast" } };
    assert.equal(GS.summaryFor(pet).helper, "beast");
    await pet.setFlag("flight-plan", "rider", { ids: [owner.id], control: "controlled", owner: "Actor.b77own" });
    assert.equal(GS.summaryFor(pet).helper, "controlledMount");
    assert.equal(GS.summaryFor(owner).helper, null, "an ordinary character");
  } finally { globalThis.game.settings = had; scene.tokens.length = 0; combat.combatants.length = 0; }
});

// ---------- 05b section 18.7a: Chain familiar and Bestial Spirit (B73) ----------
const feat = (name, type = null) => ({ name, type: "feat", system: { activities: type ? [act({ type })] : [] } });
const sting = type => ({ name: "Sting", type: "weapon", system: { equipped: true, properties: [], activities: [act({ type })] } });
const chainOf = (items, ctx = {}, spells = []) => familiarOf(spells, { chain: true, ...ctx }, items);
await test("18.7a chain attack: instead of one of your attacks, Chain Master adds Command it, none while you are Incapacitated", () => {
  const s = chainOf([sting("attack")]);
  assert.ok(goalIds(s).includes("attack"), `${goalIds(s)}`);
  assert.deepEqual(l2Labels("attack", s), ["Instead of one of your attacks"]);
  assert.deepEqual(l2Labels("attack", chainOf([sting("attack")], { investment: true })), ["Command it", "Instead of one of your attacks"]);
  assert.ok(!goalIds(chainOf([sting("attack")], { ownerIncapacitated: true })).includes("attack"), "you cannot give up an attack");
});
await test("18.7a chain forms: Scare and a save Sting are Debuff, Invisibility and Burst of Ingenuity are Buff", () => {
  const quasit = chainOf([feat("Scare", "save"), feat("Invisibility"), spellData("Invisibility", 2)]);
  assert.deepEqual(l2Labels("debuff", quasit), ["Single target"]);
  assert.deepEqual(GT.level3("debuff", "single", quasit).map(r => r.name), ["Scare"]);
  assert.deepEqual(l2Labels("buff", quasit), ["Single target"]);
  const inv = GT.level3("buff", "single", quasit);
  assert.deepEqual(inv.map(r => r.name), ["Invisibility"], "one row, though the stat block has it twice");
  assert.ok(inv[0].line2.includes("its own action"), inv[0].line2);
  const dragon = chainOf([sting("save")]);
  assert.deepEqual(GT.level3("debuff", "single", dragon).map(r => r.name), ["Sting"]);
  assert.ok(!goalIds(chainOf([sting("attack")])).includes("debuff"), "an attack-roll Sting is just Attack");
  const sphinx = chainOf([feat("Burst of Ingenuity", "utility")]);
  assert.deepEqual(GT.level3("buff", "single", sphinx).map(r => r.name), ["Burst of Ingenuity"]);
  const both = chainOf([feat("Invisibility")], {}, [spellData("Longstrider", 1)]);
  assert.deepEqual(l2Labels("buff", both), ["Your touch spell", "It does it"]);
  const [touch, own] = GT.level2("buff", both).map(c => c.id);
  assert.deepEqual(GT.level3("buff", touch, both).map(r => r.name), ["Longstrider"]);
  assert.deepEqual(GT.level3("buff", own, both).map(r => r.name), ["Invisibility"]);
});
await test("18.7a plain familiar: the same actions without the pact add no Attack, Debuff or Buff", () => {
  const items = [feat("Scare", "save"), feat("Invisibility"), sting("attack")];
  const plain = familiarOf([], {}, items), chain = chainOf(items);
  for (const id of ["attack", "debuff", "buff"]) {
    assert.ok(goalIds(chain).includes(id), `with the pact ${id}: ${goalIds(chain)}`);
    assert.ok(!goalIds(plain).includes(id), `without the pact ${id}: ${goalIds(plain)}`);
  }
});
const BESTIAL = ["attack", "cover", "dash", "disengage", "dodge", "help", "hide", "influence", "movement", "search", "shove", "study"];
await test("18.7a summaryFor: a Bestial Spirit by mark and spell or by name, a Chain familiar by its owner's feat at any distance", async () => {
  const GS = await import("../scripts/goal-scene.mjs");
  const had = globalThis.game.settings;
  globalThis.game.settings = { get: (m, k) => ["companions", "mounts"].includes(k) };
  scene.tokens.length = 0; combat.combatants.length = 0;
  try {
    const owner = add(makeToken({ id: "b73own", x: 0, y: 0 }));
    Object.assign(owner.actor, { uuid: "Actor.b73own", name: "Test Ranger", items: [spellData("Summon Beast", 2)], effects: [] });
    const pet = add(makeToken({ id: "b73pet", x: GRID, y: 0 }));
    let flag = { owner: "Actor.b73own", type: "summon" };
    Object.assign(pet.actor, { uuid: "Actor.b73pet", name: "Test Spirit", type: "npc", effects: [], items: [], getFlag: (m, k) => (k === "companion" ? flag : undefined) });
    pet.actor.system.details = { type: { value: "beast" } };
    const s = GS.summaryFor(pet);
    assert.equal(s.helper, "bestial");
    assert.deepEqual(goalIds(s), BESTIAL, "no Grapple, no Healing");
    assert.deepEqual(GT.level2("attack", s), [], "commands are free");
    assert.ok(!JSON.stringify(GT.level2("shove", s)).includes("Command it"));
    const fallen = add(makeToken({ id: "b73down", x: 2 * GRID, y: 0 }));
    fallen.actor.system.attributes.hp = { value: 0, max: 10 };
    combat.combatants.push({ tokenId: fallen.id }, { tokenId: pet.id }, { tokenId: owner.id });
    assert.equal(GS.summaryFor(pet).downAlly, true, "an ally at 0 HP");
    assert.ok(goalIds(GS.summaryFor(owner)).includes("healing"), "an ordinary creature gets first aid for it");
    assert.ok(!goalIds(GS.summaryFor(pet)).includes("healing"), "the spirit does not");
    pet.actor.statuses.add("grappled");
    pet.actor.items = [{ name: "Caltrops", type: "loot", system: { properties: [] } }];
    for (const id of ["escape", "utilize"]) assert.ok(goalIds(GS.summaryFor(pet)).includes(id), `${id}: ${goalIds(GS.summaryFor(pet))}`);
    pet.actor.statuses.delete("grappled");
    pet.actor.items = [];
    owner.actor.items = [];
    assert.equal(GS.summaryFor(pet).helper, "beast", "a summon without Summon Beast is not the spirit");
    flag = undefined;
    pet.actor.name = "Bestial Spirit (Land)";
    assert.equal(GS.summaryFor(pet).helper, "bestial", "by name alone");
    flag = { owner: "Actor.b73own", type: "familiar" };
    pet.actor.name = "Test Imp";
    pet.actor.items = [sting("attack")];
    pet._source.x = 40 * GRID;
    assert.ok(!goalIds(GS.summaryFor(pet)).includes("attack"), "no pact");
    owner.actor.items = [{ name: "Pact of the Chain", type: "feat", system: { identifier: "pact-of-the-chain", activities: [] } }];
    assert.deepEqual(l2Labels("attack", GS.summaryFor(pet)), ["Instead of one of your attacks"]);
    owner.actor.items.push({ name: "Investment of the Chain Master", type: "feat", system: { identifier: "investment-of-the-chain-master", activities: [] } });
    assert.deepEqual(l2Labels("attack", GS.summaryFor(pet)), ["Command it", "Instead of one of your attacks"]);
    owner.actor.items.push(cureWounds());
    assert.deepEqual(GS.summaryFor(pet).touch, [], "200 ft: no touch spell, pact or not");
    pet._source.x = GRID;
    assert.deepEqual(GS.summaryFor(pet).touch.map(x => x.name), ["Cure Wounds"], "near: the touch spell");
  } finally { globalThis.game.settings = had; scene.tokens.length = 0; combat.combatants.length = 0; }
});

// ---------- 05a section 17j: reach you think (B52) ----------
await test("17j kind shared by actor, AoE reach and lit squares use the pick for a player, the GM keeps real reach", async () => {
  const RC = await import("../scripts/reach.mjs");
  const AOE = await import("../scripts/aoe.mjs");
  const GO = await import("../scripts/goals.mjs");
  const dims = canvas.dimensions;
  canvas.dimensions = { width: 2000, height: 1200 };
  scene.tokens.length = 0; combat.combatants.length = 0;
  const glaive = { id: "gl", name: "Glaive", type: "weapon", system: { equipped: true, range: { reach: 10 } } };
  try {
    const me = add(makeToken({ id: "b52me", x: 8 * GRID, y: 5 * GRID }));
    const store = {};
    Object.assign(me.actor, { getFlag: (m, k) => store[k], setFlag: async (m, k, v) => { store[k] = { ...(store[k] ?? {}), ...structuredClone(v) }; } });
    const g1 = add(makeToken({ id: "b52g1", x: 5 * GRID, y: 5 * GRID, disposition: -1, owner: false, weapons: [glaive] }));
    const g2 = add(makeToken({ id: "b52g2", x: 5 * GRID, y: 9 * GRID, disposition: -1, owner: false, weapons: [glaive] }));
    const orc = add(makeToken({ id: "b52orc", x: 1 * GRID, y: 1 * GRID, disposition: -1, owner: false, weapons: [glaive] }));
    g1.actorId = g2.actorId = "ga"; orc.actorId = "oa";
    // No pick: 5 ft everywhere, the same as before B52.
    assert.equal(RC.thoughtReach(me, g1, { gm: false }), 5, "no pick");
    assert.equal(AOE.areaCreatures(me, { gm: false }).find(c => c.id === "b52g1").reach, 5, "AoE reach with no pick");
    const lit = () => GO.litSquares(me, { goal: "away", use: null, target: null, budget: 30, gm: false });
    const spot = q => q.x === 7 * GRID && q.y === 5 * GRID; // 10 ft from the goblin at column 5
    assert.ok(lit().some(spot), "10 ft from the goblin is outside an assumed 5 ft reach: lit");
    await RC.setReachPick(me, g1, 10);
    assert.equal(store.knownReach?.ga, 10, `saved on the mover's actor: ${JSON.stringify(store)}`);
    assert.equal(RC.thoughtReach(me, g2, { gm: false }), 10, "another token of the same actor");
    assert.equal(RC.thoughtReach(me, orc, { gm: false }), 5, "another kind");
    assert.equal(AOE.areaCreatures(me, { gm: false }).find(c => c.id === "b52g1").reach, 10, "AoE reach uses the pick");
    assert.ok(!lit().some(spot), "with a 10 ft pick that square is inside the reach: not lit");
    // FP-3: a lighting stops at its time budget, nearest squares first, and says so.
    const cut = GO.litSquares(me, { goal: "away", use: null, target: null, budget: 30, gm: false, timeBudget: -1 });
    assert.ok(cut.stopped > 0 && cut.length === 0, `stopped: ${cut.stopped}`);
    assert.match(GO.litText(cut), /skipped to keep the game responsive/);
    assert.ok(!GO.litText(lit()).includes("skipped"), "a full lighting says nothing about skipping");
    await RC.setReachPick(me, g1, 15);
    assert.equal(RC.thoughtReach(me, g1, { gm: true }), 10, "the GM sees the real reach, the pick is ignored");
    assert.equal(RC.thoughtReach(me, orc, { gm: true }), 10, "the GM: the orc's own real reach");
    assert.equal(AOE.areaCreatures(me, { gm: true }).find(c => c.id === "b52g1").reach, 10, "GM AoE reach is real");
  } finally { canvas.dimensions = dims; scene.tokens.length = 0; combat.combatants.length = 0; }
});

// ---------- 05b section 18.8: Flanking house rule (B77) ----------
const flankScene = async ({ ally, on, weapon, incapacitated = false }) => {
  const GO = await import("../scripts/goals.mjs");
  const GC2 = await import("../scripts/goal-core.mjs");
  const had = globalThis.game.settings, dims = canvas.dimensions;
  globalThis.game.settings = { get: (m, k) => ((k === "flanking" || k === "homebrew") ? on : false) };
  canvas.dimensions = { width: 2000, height: 1200 };
  scene.tokens.length = 0; combat.combatants.length = 0;
  try {
    const me = add(makeToken({ id: "b77me", x: 8 * GRID, y: 5 * GRID }));
    add(makeToken({ id: "b77ally", x: ally[0] * GRID, y: ally[1] * GRID, statuses: incapacitated ? ["incapacitated"] : [] }));
    const gob = add(makeToken({ id: "b77gob", x: 5 * GRID, y: 5 * GRID, disposition: -1, owner: false }));
    const use = GC2.useOf(weapon, { character: true });
    const lit = GO.litSquares(me, { goal: GC2.modeOf("attack", use), use, target: gob, budget: 30, gm: true });
    const at = (x, y) => lit.find(q => q.x === x * GRID && q.y === y * GRID);
    return { lit, at, flanked: lit.filter(q => q.flank).map(q => `${q.x / GRID},${q.y / GRID}`).sort() };
  } finally { globalThis.game.settings = had; canvas.dimensions = dims; scene.tokens.length = 0; combat.combatants.length = 0; }
};
const longsword = { id: "ls", name: "Longsword", type: "weapon", system: { equipped: true, type: { value: "martialM" }, range: { reach: 5 }, activities: [{ type: "attack" }] } };
const shortbow = { id: "sb", name: "Shortbow", type: "weapon", system: { equipped: true, type: { value: "simpleR" }, range: { value: 80, long: 320 }, activities: [{ type: "attack" }] } };
await test("18.8 flanking squares: the square opposite the ally, melee only, off by the setting", async () => {
  const r = await flankScene({ ally: [4, 5], on: true, weapon: longsword });
  for (const [x, y] of [[6, 5], [6, 4], [5, 4]]) assert.ok(r.at(x, y), `${x},${y} is lit`);
  assert.deepEqual(r.flanked, ["6,5"]);
  assert.deepEqual((await flankScene({ ally: [4, 5], on: false, weapon: longsword })).flanked, []);
  const bow = await flankScene({ ally: [4, 5], on: true, weapon: shortbow });
  assert.ok(bow.lit.length, "the bow lights squares");
  assert.deepEqual(bow.flanked, [], "a ranged weapon never flanks");
});
await test("18.8 flanking corner, and an Incapacitated ally does not flank", async () => {
  assert.deepEqual((await flankScene({ ally: [4, 4], on: true, weapon: longsword })).flanked, ["6,6"]);
  const out = await flankScene({ ally: [4, 4], on: true, weapon: longsword, incapacitated: true });
  assert.ok(out.at(6, 6), "6,6 still lit");
  assert.deepEqual(out.flanked, []);
});
await test("18.8 flanking in Help: the flanking spot comes first, from the scene, only with the rule on", async () => {
  const HP = await import("../scripts/help.mjs");
  const had = globalThis.game.settings, dims = canvas.dimensions;
  canvas.dimensions = { width: 2000, height: 1200 };
  let on = true;
  globalThis.game.settings = { get: (m, k) => ((k === "flanking" || k === "homebrew") ? on : false) };
  scene.tokens.length = 0; combat.combatants.length = 0;
  try {
    const me = add(makeToken({ id: "b77h", x: 7 * GRID, y: 5 * GRID }));
    const friend = add(makeToken({ id: "b77f", x: 4 * GRID, y: 5 * GRID }));
    const gob = add(makeToken({ id: "b77g", x: 5 * GRID, y: 5 * GRID, disposition: -1, owner: false }));
    const spots = () => HP.assistInfo(me, "help", "attack", { ally: friend.id, card: null }, { enemy: gob.id, spot: null }, {}).spots;
    assert.deepEqual(spots()[0].stand, { x: 6, y: 5 }, JSON.stringify(spots().slice(0, 3)));
    assert.ok(spots()[0].line2.includes("Flanking (house rule)"), spots()[0].line2);
    on = false;
    assert.ok(spots().length, "spots with the rule off");
    assert.ok(!spots().some(q => q.line2.includes("Flanking")), JSON.stringify(spots()));
    on = true; friend.actor.statuses.add("incapacitated");
    assert.ok(spots().length, "spots with the ally Incapacitated");
    assert.ok(!spots().some(q => q.line2.includes("Flanking")), "an Incapacitated ally");
  } finally { globalThis.game.settings = had; canvas.dimensions = dims; scene.tokens.length = 0; combat.combatants.length = 0; }
});
await test("18.8 flanking in Protect: reorders the guard spots, only with the rule on", async () => {
  const H = await import("../scripts/help-core.mjs");
  const you = { x: 3, y: 7 }, ally = { x: 2, y: 5 }, gob = { x: 5, y: 5 }, other = { x: 6, y: 4 };
  const base = { you, ally, enemies: [gob], speed: 30, occupied: [other, ally, gob] };
  const on = H.guardSpots({ ...base, flankers: [other, ally] });
  assert.deepEqual(on[0].stand, { x: 4, y: 6 }, JSON.stringify(on));
  assert.ok(on[0].line2.includes("Flanking (house rule)"), on[0].line2);
  const off = H.guardSpots(base);
  assert.deepEqual(off[0].stand, { x: 4, y: 5 }, JSON.stringify(off));
  assert.ok(!off.some(q => q.line2.includes("Flanking")), JSON.stringify(off));
  const all = flankers => H.guardSpots({ ...base, flankers, limit: 99 }).map(q => `${q.stand.x},${q.stand.y}`).sort();
  assert.deepEqual(all([other, ally]), all([]), "the same spots, only reordered");
});
await test("18.8 flanking by hand: a Large foe, adjacent sides do not count, and the house rule master switch", async () => {
  const FC = await import("../scripts/flank-core.mjs");
  const FS = await import("../scripts/flank.mjs");
  const big = { x: 5, y: 5, width: 2, height: 2 };
  assert.equal(FC.flanks({ x: 4, y: 5 }, { x: 7, y: 6 }, big), true, "opposite sides of a Large foe");
  assert.equal(FC.flanks({ x: 4, y: 5 }, { x: 5, y: 4 }, big), false, "two adjacent sides");
  assert.equal(FC.flanks({ x: 3, y: 5 }, { x: 7, y: 5 }, big), false, "you are not beside it");
  const had = globalThis.game.settings;
  try {
    for (const [flanking, homebrew, want] of [[true, true, true], [true, false, false], [false, true, false]]) {
      globalThis.game.settings = { get: (m, k) => ({ flanking, homebrew })[k] };
      assert.equal(FS.flankingOn(), want, `flanking ${flanking}, homebrew ${homebrew}`);
    }
  } finally { globalThis.game.settings = had; }
});
await test("18.8 the Where step says Flank when a flanking square is lit", () => {
  const where = s => GT.stepsFor("attack", null, null, s).find(x => x.id === "where").label;
  assert.ok(where({ flank: true }).includes("Flank: Flanking (house rule)"), where({ flank: true }));
  assert.equal(where({}), "Where");
});

// ---------- B61: diagonals follow the grid's rule ----------
const ALT = (dx, dy) => { const a = Math.abs(dx), b = Math.abs(dy); return 5 * (Math.max(a, b) + Math.floor(Math.min(a, b) / 2)); }; // 5/10/5 (DMG 2024 p47)
const at = (x, y, o = {}) => ({ x, y, width: 1, height: 1, size: "med", side: "enemy", ...o });
const find = (list, x, y) => list.find(s => (s.stand ?? s).x === x && (s.stand ?? s).y === y);

await test("B61 help spots: a square 2 diagonals away costs 15 under 5/10/5 and is out of 10 ft; 5 ft diagonals keep it at 10", async () => {
  const H = await import("../scripts/help-core.mjs");
  const you = { x: 0, y: 0 };
  assert.equal(find(H.reachable({ you, speed: 10 }), 2, 2)?.cost, 10);
  const alt = H.reachable({ you, speed: 10, feet: ALT });
  assert.equal(find(alt, 1, 1)?.cost, 5);
  assert.equal(find(alt, 2, 2), undefined);
  assert.equal(find(H.reachable({ you, speed: 15, feet: ALT }), 2, 2)?.cost, 15);
  const enemy = at(3, 2);
  assert.match(find(H.helpSpots({ you, enemy, ally: enemy, speed: 30, enemies: [enemy], feet: ALT }), 2, 2).line2, /move 15 ft/);
  assert.match(find(H.guardSpots({ you, ally: at(3, 3, { side: "ally" }), enemies: [at(0, 3)], protection: true, speed: 30, feet: ALT }), 2, 2).line2, /\S/);
  assert.equal(find(H.guardSpots({ you, ally: at(3, 3, { side: "ally" }), enemies: [at(0, 3)], protection: true, speed: 10, feet: ALT }), 2, 2), undefined);
  assert.equal(find(H.summonSpots({ kind: "beside", you: { x: 0, y: 0 }, enemies: [at(3, 3)], range: 10, feet: ALT }), 2, 2), undefined);
});
await test("B61 grapple and shove: 2 diagonals is 15 ft for reach, shove movement and drag cost under 5/10/5", async () => {
  const H = await hinder();
  const you = at(0, 0, { side: "ally" }), far = at(2, 2);
  assert.equal(H.feetBetween(you, far), 10);
  assert.equal(H.feetBetween(you, far, ALT), 15);
  assert.equal(H.feetBetween(you, at(1, 1), ALT), 5);
  assert.equal(H.grappleTargets(you, [far], 10).length, 1);
  assert.equal(H.grappleTargets(you, [far], 10, ALT).length, 0);
  const shove = o => H.shoveSpots({ you, target: at(3, 3), speed: 30, ...o });
  assert.equal(find(shove({}), 2, 2)?.moved, 10);
  assert.equal(find(shove({ feet: ALT }), 2, 2)?.moved, 15);
  assert.equal(find(shove({ speed: 10, feet: ALT }), 2, 2), undefined);
  const drag = H.dragSpots({ you: at(5, 5), target: at(6, 5), speed: 60, feet: ALT, limit: 500 });
  const diagonals = s => s.path.filter((c, i) => i && c.x !== s.path[i - 1].x && c.y !== s.path[i - 1].y).length;
  assert.ok(drag.some(s => diagonals(s) >= 2), "a drag with 2 diagonals is offered");
  for (const s of drag) {
    const d = diagonals(s), straight = s.path.length - 1 - d;
    assert.equal(s.feet, ALT(d, d) + straight * 5, JSON.stringify(s.path));
    assert.equal(s.cost, s.feet * 2);
    assert.ok(s.cost <= 60, `cost ${s.cost}`);
  }
  assert.equal(H.oaNote({ you, path: [at(2, 2)], ledge: () => 20, reach: 10, feet: ALT }), null);
  assert.ok(H.oaNote({ you, path: [at(2, 2)], ledge: () => 20, reach: 10 }));
});
await test("B61 area spots: movement, enemy reach and spell range follow 5/10/5", async () => {
  const A = await area();
  const caster = { x: 5, y: 5, width: 1, height: 1 };
  const base = { area: SPHERE10, self: false, caster, creatures: [goblin("g", 12, 12)], limit: 500 };
  const walk = A.aoeSpots({ ...base, range: 20, speed: 30, feet: ALT });
  assert.ok(walk.some(s => s.stand.x !== 5 && s.stand.y !== 5), "a diagonal walk is offered");
  for (const s of walk) {
    assert.equal(s.moved, ALT(s.stand.x - 5, s.stand.y - 5), JSON.stringify(s.stand));
    assert.ok(s.moved <= 30, `moved ${s.moved}`);
  }
  const off = o => ALT(Math.max(0, caster.x - o.x, o.x - (caster.x + 1)), Math.max(0, caster.y - o.y, o.y - (caster.y + 1)));
  const still = f => A.aoeSpots({ ...base, creatures: [goblin("g", 8, 8)], range: 10, speed: 0, ...f });
  assert.ok(still({}).some(s => off(s.origin) > 10), "5 ft diagonals offer an origin 5/10/5 puts out of range");
  const near = still({ feet: ALT });
  assert.ok(near.length && near.every(s => off(s.origin) <= 10), JSON.stringify(near.map(s => s.origin)));
  const safe = A.aoeSpots({ ...base, creatures: [{ ...goblin("g", 7, 7), reach: 10 }], range: 60, speed: 0, you: "safe", feet: ALT });
  assert.ok(safe.length, "2 diagonals from a 10 ft reach is safe under 5/10/5");
});
await test("B61 explore and get away spots: reach filters and distance text follow 5/10/5", async () => {
  const E = await import("../scripts/explore-core.mjs");
  const C = await import("../scripts/away-core.mjs");
  const you = { x: 0, y: 0 };
  const near = o => E.nearSpots({ you, speed: 30, target: at(3, 3), within: 10, limit: 500, ...o });
  assert.ok(find(near({}), 1, 1), "2 diagonals is within 10 ft at 5 ft each");
  assert.equal(find(near({ feet: ALT }), 1, 1), undefined);
  const slow = E.slowSpots({ you, speed: 0, enemies: [at(2, 2)], feet: ALT });
  assert.equal(slow[0].line2, "out of enemy reach · 15 ft from the nearest enemy · stay here");
  const search = E.searchSpots({ you, speed: 0, enemies: [at(2, 2, { reach: 10 })], feet: ALT });
  assert.match(search[0].line2, /out of enemy reach/);
  const away = C.retreatSpots({ you, speed: 0, enemies: [at(2, 2)], reach: 10, sees: () => true, feet: ALT });
  assert.equal(away[0]?.line2, "in sight · 15 ft from the nearest enemy · stay here");
  for (const [name, fn] of [["hide", C.hideSpots], ["hazard", C.hazardSquares]]) {
    const out = fn({ you, speed: 10, sees: () => false, hazards: [{ name: "Fire", squares: [you] }], limit: 500, feet: ALT });
    assert.ok(out.length && !find(out, 2, 2), `${name}: ${out.length}`);
  }
});
await test("B61 live wrappers measure squares with Foundry's grid", async () => {
  const T = await import("../scripts/tokens.mjs");
  const had = canvas.grid.measurePath, seen = [];
  canvas.grid.measurePath = pts => { seen.push(pts); return { distance: 15 }; };
  try { assert.equal(T.gridFeet(-2, 2), 15); } finally { canvas.grid.measurePath = had; }
  assert.deepEqual(seen, [[{ x: 0, y: 0 }, { x: 2 * GRID, y: 2 * GRID }]]);
  const fs = await import("node:fs");
  const read = f => fs.readFileSync(new URL(`../scripts/${f}`, import.meta.url), "utf8");
  for (const [f, line] of [
    ["help.mjs", "const base = { you, occupied: s.occupied, blocked: s.blocked, bounds: s.bounds, feet: gridFeet };"],
    ["explore.mjs", "const base = { you: bodyOf(tokenDoc), speed: remainingFor(tokenDoc, [\"walk\"]), occupied: s.occupied, blocked: s.blocked, bounds: s.bounds, enemies: s.enemies, feet: gridFeet };"],
    ["away.mjs", "const base = { you: bodyOf(tokenDoc), speed, occupied: s.occupied, blocked: s.blocked, bounds: s.bounds, enemies: s.enemies, feet: gridFeet };"],
    ["aoe.mjs", "feet: gridFeet,"],
    ["hinder.mjs", "feet: gridFeet"]
  ]) assert.ok(read(f).includes(line), `${f}: ${line}`);
});

done();
