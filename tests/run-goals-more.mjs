// Node tests with a mocked Foundry (part of the old tests/run.mjs). Run: node tests/run-goals-more.mjs
import assert from "node:assert/strict";
import { flags, chat, combat, makeToken, scene, E, settings, GT, mk, labels, ids, allGoals, area, spellItem, act, goblin, hinder, test, done } from "./support/run-env.mjs";

// ---------- 05b 18.4: Help allies rest (B93) ----------
const featItem = name => ({ name, type: "feat", system: {} });
const sheet = items => GT.summarise({ type: "character", statuses: new Set(), effects: [], items }, {});
const rowNames = rows => rows.map(r => r.name);
const choiceIds = (goal, s) => GT.level2(goal, s).map(c => c.id);
const heal4 = (s, o) => ({ ...s, ...o });

await test("18.4 End a condition: Poisoned ally, Lesser Restoration (Bonus Action) and Lay on Hands", () => {
  const s = heal4(sheet([spellItem("Lesser Restoration", 2, { activities: [act({ activation: { type: "bonus" } })] }), featItem("Lay on Hands"), spellItem("Cure Wounds", 1, { activities: [act({ type: "heal" })] })]), { allyConditions: ["poisoned"] });
  assert.ok(allGoals(GT.goalTree(s)).some(g => g.id === "endCondition"));
  assert.deepEqual(GT.level2("endCondition", s).map(c => [c.id, c.label]), [["poisoned", "Poisoned"]]);
  const rows = GT.level3("endCondition", "poisoned", s);
  assert.deepEqual(rowNames(rows).sort(), ["Lay on Hands", "Lesser Restoration"]);
  assert.equal(rows.find(r => r.name === "Lesser Restoration").when, "Bonus Action");
  assert.ok(rows.find(r => r.name === "Lay on Hands").line2.includes("5 points"), rows.find(r => r.name === "Lay on Hands").line2);
  const none = heal4(sheet([spellItem("Cure Wounds", 1, { activities: [act({ type: "heal" })] })]), { allyConditions: ["poisoned"] });
  assert.ok(!allGoals(GT.goalTree(none)).some(g => g.id === "endCondition"), "no way to end it: no goal");
  assert.deepEqual(GT.stepsFor("endCondition", "poisoned").map(x => x.label), ["The path", "Rest of turn"]);
});
await test("18.4 more conditions: Blinded, Deafened, Paralyzed by Lesser Restoration; Charmed by Calm Emotions; Protection from Poison only Poisoned", () => {
  const s = heal4(sheet([spellItem("Lesser Restoration", 2, {}), spellItem("Calm Emotions", 2, {}), spellItem("Protection from Poison", 2, {})]), { allyConditions: ["charmed", "paralyzed", "deafened", "blinded", "poisoned"] });
  assert.deepEqual(GT.level2("endCondition", s).map(c => c.label), ["Poisoned", "Blinded", "Deafened", "Paralyzed", "Charmed"]);
  assert.deepEqual(rowNames(GT.level3("endCondition", "paralyzed", s)), ["Lesser Restoration"]);
  assert.deepEqual(rowNames(GT.level3("endCondition", "charmed", s)), ["Calm Emotions"]);
  assert.deepEqual(rowNames(GT.level3("endCondition", "poisoned", s)).sort(), ["Lesser Restoration", "Protection from Poison"]);
});
await test("18.4 Grappled ally: shove or drag the grappler, and incapacitating spells only when the creature has them", () => {
  const wiz = heal4(sheet([spellItem("Hold Person", 2, {}), spellItem("Tasha’s Hideous Laughter", 1, {}), spellItem("Fire Bolt", 0, {})]), { allyConditions: ["grappled"] });
  assert.deepEqual(rowNames(GT.level3("endCondition", "grappled", wiz)).sort(), ["Drag the grappler away", "Hold Person", "Shove the grappler away", "Tasha’s Hideous Laughter"]);
  const plainAlly = heal4(sheet([]), { allyConditions: ["grappled"] });
  assert.deepEqual(rowNames(GT.level3("endCondition", "grappled", plainAlly)).sort(), ["Drag the grappler away", "Shove the grappler away"]);
});
await test("18.4 shake awake: for a spell sleep, by a familiar or companion, not a controlled mount; no row deals damage", () => {
  for (const helper of [null, "familiar", "companion"]) {
    const s = heal4(sheet([spellItem("Fire Bolt", 0, { activities: [act({ type: "attack", damage: { parts: [{}] } })] })]), { allyConditions: ["spellbound"], helper });
    assert.deepEqual(GT.level2("endCondition", s).map(c => c.label), ["Unconscious or Incapacitated"], String(helper));
    assert.deepEqual(rowNames(GT.level3("endCondition", "spellbound", s)), ["Shake them awake"], String(helper));
  }
  const mount = heal4(sheet([]), { allyConditions: ["spellbound", "grappled"], helper: "controlledMount" });
  assert.deepEqual(GT.level2("endCondition", mount), [], "a controlled mount only has Dash, Disengage, Dodge");
  assert.ok(!allGoals(GT.goalTree(mount)).some(g => g.id === "endCondition"));
});
await test("18.4 allies' conditions are read from the scene: spell sleep is spellbound; a dying ally and plain Unconscious are not; a controlled mount is told", async () => {
  const GS = await import("../scripts/goal-scene.mjs");
  const keep = { combat: game.combat };
  const read = ({ hp = 7, statuses = [], effects = [], mine = {} }) => {
    const me = makeToken({ id: "dme2", x: 0, y: 0 }), friend = makeToken({ id: "dfriend2", x: 100, y: 0, statuses });
    friend.actor.system.attributes.hp = { value: hp, max: 10 };
    friend.actor.effects = effects;
    Object.assign(me, mine);
    me.parent = friend.parent = { id: "s1", tokens: [me, friend], regions: [] };
    game.combat = { id: "c9b", started: true, scene: null, combatants: [{ tokenId: "dme2" }, { tokenId: "dfriend2" }] };
    return GS.summaryFor(me);
  };
  const sleeping = { name: "Sleeping", statuses: new Set(["incapacitated"]), disabled: false };
  try {
    assert.deepEqual(read({ statuses: ["incapacitated"], effects: [sleeping] }).allyConditions, ["spellbound"]);
    assert.deepEqual(read({ hp: 0, statuses: ["unconscious"], effects: [sleeping] }).allyConditions, [], "at 0 HP: Stabilize, not a shake");
    assert.deepEqual(read({ statuses: ["unconscious"] }).allyConditions, [], "unconscious with no spell: nothing to shake");
    assert.deepEqual(read({ statuses: ["blinded", "poisoned", "prone"] }).allyConditions.sort(), ["blinded", "poisoned"]);
    assert.equal(read({}).helper ?? null, null, "on foot");
    const flagged = control => ({ getFlag: (m, k) => (k === "rider" ? { ids: ["dfriend2"], control, owner: "x" } : undefined) });
    assert.equal(read({ mine: flagged("controlled") }).helper, "controlledMount");
    assert.equal(read({ mine: flagged("independent") }).helper, "beast", "an independent mount acts on its own, from its stat block (18.7)");
  } finally { game.combat = keep.combat; }
});
await test("18.4 Help sources: Distracting Strike only for who has it; Help action and ability check for anyone; no Shared Distraction", () => {
  const master = sheet([featItem("Distracting Strike")]), cleric = sheet([featItem("Shared Distraction")]);
  assert.deepEqual(GT.level2("help", master).map(c => c.label), ["Help action", "Distracting Strike", "Assist an ability check"]);
  assert.deepEqual(GT.level2("help", cleric).map(c => c.label), ["Help action", "Assist an ability check"]);
  assert.deepEqual(GT.stepsFor("help", "attack").map(x => x.label), ["Which ally", "Which enemy", "Spot within 5 ft", "The path", "Rest of turn"]);
  assert.deepEqual(GT.stepsFor("help", "distract").map(x => x.label), ["Which ally", "Which enemy", "Rest of turn"]);
  assert.deepEqual(GT.stepsFor("help", "check").map(x => x.label), ["Which ally", "Spot within 5 ft", "The path", "Rest of turn"]);
});
await test("18.4 Help ally rank: Sneak Attack gains most from Advantage, then the nearest", async () => {
  const H = await import("../scripts/help-core.mjs");
  const out = H.helpAllies([{ id: "f", name: "Fighter", features: [], feet: 5 }, { id: "far", name: "Cleric", features: [], feet: 30 }, { id: "r", name: "Rogue", features: ["Sneak Attack"], feet: 20 }]);
  assert.deepEqual(out.map(a => a.id), ["r", "f", "far"]);
});
await test("18.4 Help spots: within 5 ft of the enemy, beside the ally first, only within movement and free", async () => {
  const H = await import("../scripts/help-core.mjs");
  const you = { x: 0, y: 5 }, ally = { x: 6, y: 4 }, enemy = { x: 5, y: 5 };
  const spots = H.helpSpots({ you, enemy, ally, speed: 30, enemies: [enemy], occupied: [ally, enemy] });
  assert.ok(spots.length, "a spot");
  for (const s of spots) {
    assert.equal(Math.max(Math.abs(s.stand.x - 5), Math.abs(s.stand.y - 5)), 1, `beside the enemy: ${JSON.stringify(s.stand)}`);
    assert.ok(!(s.stand.x === 6 && s.stand.y === 4), "not on the ally");
    assert.ok(Math.max(Math.abs(s.stand.x), Math.abs(s.stand.y - 5)) * 5 <= 30, `within movement: ${JSON.stringify(s.stand)}`);
  }
  assert.ok(Math.max(Math.abs(spots[0].stand.x - 6), Math.abs(spots[0].stand.y - 4)) === 1, `first spot is beside the ally: ${JSON.stringify(spots[0])}`);
  assert.deepEqual(H.helpSpots({ you, enemy, ally, speed: 5, enemies: [enemy], occupied: [ally, enemy] }), [], "out of movement: no spot");
});
await test("18.4 guard spots: between the ally and the enemies, in contact, within 5 ft of the ally with Protection", async () => {
  const H = await import("../scripts/help-core.mjs");
  const ally = { x: 2, y: 5 }, enemies = [{ x: 4, y: 4 }, { x: 4, y: 6 }], you = { x: 0, y: 5 };
  const spots = H.guardSpots({ you, ally, enemies, protection: true, speed: 30, occupied: [ally, ...enemies] });
  const s = spots[0]?.stand;
  assert.deepEqual(s, { x: 3, y: 5 }, JSON.stringify(spots.slice(0, 3)));
  assert.ok(spots[0].line2.includes("Protection"), spots[0].line2);
  const without = H.guardSpots({ you, ally, enemies, protection: false, speed: 30, occupied: [ally, ...enemies] });
  assert.deepEqual(without[0].stand, { x: 3, y: 5 }, "between and touching both enemies");
  assert.ok(!without[0].line2.includes("Protection"), without[0].line2);
  const alone = H.guardSpots({ you, ally, enemies: [], protection: true, speed: 30, occupied: [ally] });
  assert.ok(alone.length && alone.every(s => Math.max(Math.abs(s.stand.x - 2), Math.abs(s.stand.y - 5)) === 1), `Protection alone: beside the ally: ${JSON.stringify(alone)}`);
  assert.deepEqual(H.guardSpots({ you, ally, enemies: [], protection: false, speed: 30, occupied: [ally] }), [], "no enemy, no Protection: nowhere to guard");
});
await test("18.4 Protect an ally: level 2 is the ally; steps are spot, path, then the Attack steps", () => {
  const s = heal4(sheet([]), { allies: [{ id: "a1", name: "Wizard", features: [] }] });
  assert.deepEqual(GT.level2("protect", s).map(c => [c.id, c.label]), [["a1", "Wizard"]]);
  assert.deepEqual(GT.stepsFor("protect", "a1").map(x => x.label), ["Spot within 5 ft or in the way", "The path", "Who", "With what", "And after"]);
  assert.deepEqual(GT.level2("protect", sheet([])), [], "no ally in the fight: nobody to pick");
});
await test("18.4 Summon by name: Mage Hand does not show it; 2024 Find Steed is A steed; Unseen Servant a helper; Find Familiar never", () => {
  const hand = sheet([spellItem("Mage Hand", 0, { activities: [act({ type: "summon" })] })]);
  assert.ok(!allGoals(GT.goalTree(hand)).some(g => g.id === "summon"), "Mage Hand is no summon goal");
  const paladin = sheet([spellItem("Find Steed", 2, { activation: { type: "action" }, activities: [act({ type: "summon" })] })]);
  assert.deepEqual(GT.level2("summon", paladin).map(c => c.label), ["A steed"]);
  const wiz = sheet([spellItem("Find Familiar", 1, { activation: { type: "hour" }, activities: [act({ type: "summon", activation: { type: "hour" } })] }), spellItem("Unseen Servant", 1, {})]);
  assert.deepEqual(GT.level2("summon", wiz).map(c => c.label), ["A helper"]);
  assert.deepEqual(rowNames(GT.level3("summon", "helper", wiz)), ["Unseen Servant"]);
  const beast = sheet([spellItem("Summon Beast", 2, { properties: ["concentration"] })]);
  assert.deepEqual(GT.level2("summon", beast).map(c => c.label), ["Fight beside you"]);
  assert.equal(GT.spellRow(beast.spells[0], { ...beast, concentratingOn: "Bless" }).warning, "Bless will end");
  assert.deepEqual(GT.stepsFor("summon", "helper").map(x => x.label), ["The spell", "Where it appears", "Rest of turn"]);
});
await test("18.4 summon spots: a helper or steed beside you, a fighting summon beside the nearest enemy, within the spell's range", async () => {
  const H = await import("../scripts/help-core.mjs");
  const you = { x: 0, y: 0 }, near = { x: 4, y: 0 }, far = { x: 20, y: 0 };
  const beside = H.summonSpots({ kind: "beside", you, enemies: [far, near], range: 90, occupied: [you, near, far] });
  assert.equal(Math.max(Math.abs(beside[0].stand.x - 4), Math.abs(beside[0].stand.y)), 1, JSON.stringify(beside[0]));
  const helper = H.summonSpots({ kind: "helper", you, enemies: [near], range: 60, occupied: [you, near] });
  assert.equal(Math.max(Math.abs(helper[0].stand.x), Math.abs(helper[0].stand.y)), 1, JSON.stringify(helper[0]));
  const outOfRange = H.summonSpots({ kind: "beside", you, enemies: [far], range: 30, occupied: [you, far] });
  assert.ok(outOfRange.length && outOfRange.every(s => Math.max(Math.abs(s.stand.x), Math.abs(s.stand.y)) === 1), `enemy at 100 ft, range 30: beside you instead: ${JSON.stringify(outOfRange)}`);
  const inRange = H.summonSpots({ kind: "beside", you, enemies: [far], range: 120, occupied: [you, far] });
  assert.equal(Math.max(Math.abs(inRange[0].stand.x - 20), Math.abs(inRange[0].stand.y)), 1, `range 120: beside it: ${JSON.stringify(inRange[0])}`);
});

// ---------- 05b section 18.5: Get away, Stay safe, Get somewhere (0.33.0, B76) ----------
const walker = (o = {}) => mk({ speeds: { walk: 30 }, teleports: [], water: false, climbable: false, holds: [], athlete: false, ...o });
const l2 = (goal, s) => GT.level2(goal, s).map(c => c.label);
await test("18.5 hows apply: Movement shows only the hows this creature has", () => {
  assert.deepEqual(l2("movement", walker()), ["Walk", "Crawl", "Long Jump", "High Jump", "Dash"]);
  assert.deepEqual(l2("movement", walker({ speeds: { walk: 30, fly: 30 } })), ["Walk", "Crawl", "Long Jump", "High Jump", "Fly", "Dash"]);
  assert.deepEqual(l2("movement", walker({ speeds: { walk: 30, climb: 30, swim: 30, burrow: 10 }, teleports: ["Misty Step"] })),
    ["Walk", "Climb", "Swim", "Crawl", "Long Jump", "High Jump", "Burrow", "Dash", "Teleport"]);
  assert.deepEqual(l2("movement", walker({ climbable: true })), ["Walk", "Climb", "Crawl", "Long Jump", "High Jump", "Dash"], "something to climb, no water");
  assert.deepEqual(l2("movement", walker({ water: true })), ["Walk", "Swim", "Crawl", "Long Jump", "High Jump", "Dash"], "water, nothing to climb");
  assert.deepEqual(GT.level2("movement", walker({ teleports: ["Misty Step"] })).find(c => c.id === "teleport").line2, "Misty Step");
});
await test("18.5 Retreat and Leave a hazard hows", () => {
  assert.deepEqual(l2("retreat", walker()), ["Disengage", "Dash"]);
  assert.deepEqual(l2("retreat", walker({ speeds: { walk: 30, fly: 30 }, teleports: ["Misty Step"], water: true, climbable: true })),
    ["Disengage", "Dash", "Teleport", "Climb", "Swim", "Fly"]);
  assert.deepEqual(l2("hazard", walker()), ["Walk", "Long Jump", "High Jump", "Dash"]);
  assert.deepEqual(l2("hazard", walker({ climbable: true, water: true, teleports: ["Misty Step"] })), ["Walk", "Long Jump", "High Jump", "Climb", "Swim", "Dash", "Teleport"]);
});
await test("18.5 Sneak away rows: Hide as a Bonus Action only with a feature for it", () => {
  const rogue = GT.level2("sneakAway", walker({ features: ["Cunning Action"] }));
  assert.deepEqual(rogue.map(c => c.id), ["both", "moveHide", "disengage"]);
  assert.deepEqual(rogue.map(c => c.label), ["Disengage, move, Hide", "Move, Hide", "Disengage, move"]);
  assert.equal(rogue[0].line2, "Hide as a Bonus Action");
  assert.equal(rogue[1].line2, "Opportunity Attack risk");
  assert.equal(rogue[2].line2, "Hide next turn");
  assert.deepEqual(GT.level2("sneakAway", walker()).map(c => c.id), ["moveHide", "disengage"], "a fighter cannot do both this turn");
  assert.deepEqual(GT.level2("sneakAway", walker({ features: ["Nimble Escape"] })).map(c => c.id), ["both", "moveHide", "disengage"]);
});
await test("18.5 Hide, Take cover, Escape and the goals with no level 2", () => {
  assert.deepEqual(l2("hide", walker()), ["Hide action"]);
  assert.deepEqual(l2("hide", walker({ features: ["Cunning Action"] })), ["Hide action", "Hide as a Bonus Action"]);
  assert.deepEqual(l2("cover", walker()), ["Move behind it", "Drop prone behind it"]);
  assert.match(GT.level2("cover", walker())[1].line2, /ranged attacks against you have Disadvantage/);
  const held = walker({ conditions: ["grappled"], holds: [{ skill: "ath", dc: 12 }, { skill: "acr", dc: 12 }] });
  assert.deepEqual(l2("escape", held), ["Strength (Athletics)", "Dexterity (Acrobatics)"]);
  assert.deepEqual(GT.level2("escape", held).map(c => [c.id, c.line2]), [["ath", "escape DC 12"], ["acr", "escape DC 12"]]);
  for (const id of ["dodge", "prone", "standUp", "mount", "dismount"]) assert.deepEqual(GT.level2(id, held), [], `${id} has no level 2`);
});
await test("18.5 steps: moves end with The path and Rest of turn; Stand up and Drop prone", () => {
  const ids = (g, c = null, s = walker()) => GT.stepsFor(g, c, null, s).map(x => x.id);
  assert.deepEqual(ids("retreat"), ["way", "go", "path", "rest"]);
  assert.deepEqual(ids("sneakAway"), ["spot", "path", "roll"]);
  assert.match(GT.stepsFor("sneakAway").at(-1).label, /DC 15 Dexterity \(Stealth\)/);
  assert.deepEqual(ids("hazard"), ["how", "go", "path", "rest"]);
  assert.deepEqual(ids("cover"), ["spot", "path", "rest"]);
  assert.deepEqual(ids("movement"), ["how", "path", "rest"]);
  assert.deepEqual(ids("escape"), ["check"]);
  assert.deepEqual(ids("dodge"), ["rest"]);
  assert.deepEqual(ids("prone"), ["done"]);
  const up = GT.stepsFor("standUp", null, null, walker({ conditions: ["prone"] }));
  assert.equal(up[0].cost, 15, JSON.stringify(up));
  assert.match(up[0].label, /15 ft/);
  assert.equal(GT.stepsFor("standUp", null, null, walker({ athlete: true }))[0].cost, 5, "Athlete");
  assert.equal(GT.stepsFor("standUp", null, null, walker({ speeds: { walk: 25 } }))[0].cost, 12);
});
await test("18.5 the buttons of the goals that need no square: Stand up and Escape; other goals have none", async () => {
  const A = await import("../scripts/away.mjs");
  const up = A.awayInfo({}, "standUp", null, { spot: null }, walker({ conditions: ["prone"] }));
  assert.deepEqual(up.actions.map(a => [a.id, a.line2]), [["standUp", "Stand up: costs 15 ft"]]);
  const held = walker({ holds: [{ skill: "acr", dc: 13, effectId: "eff1" }] });
  const out = A.awayInfo({}, "escape", "acr", { spot: null }, held);
  assert.deepEqual(out.actions.map(a => [a.id, a.label, a.effect, a.skill, a.line2]), [["escape", "Roll Acrobatics", "eff1", "acr", "Uses your action, escape DC 13"]]);
  assert.equal(A.awayInfo({}, "escape", null, { spot: null }, held), null, "nothing until the skill is picked");
  assert.equal(A.awayInfo({}, "attack", null, { spot: null }, held), null);
});
await test("18.5 summarise reads Speeds and Athlete from the actor and the scene facts from the context", () => {
  const actor = { type: "character", system: { attributes: { movement: { speeds: { walk: 25, fly: 10 } } } }, items: [{ type: "feat", name: "Athlete", system: {} }] };
  const s = GT.summarise(actor, { water: true, climbable: false, teleports: ["Misty Step"], holds: [{ skill: "ath", dc: 11 }] });
  assert.equal(s.speeds.walk, 25);
  assert.equal(s.speeds.fly, 10);
  assert.equal(s.athlete, true);
  assert.equal(s.water, true);
  assert.equal(s.climbable, false);
  assert.deepEqual(s.teleports, ["Misty Step"]);
  assert.deepEqual(s.holds, [{ skill: "ath", dc: 11 }]);
});
const dist = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
await test("18.5 hiding spots: only squares no enemy sees, nearest first", async () => {
  const C = await import("../scripts/away-core.mjs");
  const you = { x: 5, y: 5 }, goblins = [{ id: "a", x: 10, y: 5 }, { id: "b", x: 10, y: 8 }];
  const only = C.hideSpots({ you, speed: 30, enemies: goblins, sees: (e, s) => !(s.x === 3 && s.y === 8), occupied: goblins });
  assert.deepEqual(only.map(s => s.stand), [{ x: 3, y: 8 }]);
  // One goblin sees (3,8), the other does not: not a hiding spot.
  const one = C.hideSpots({ you, speed: 30, enemies: goblins, sees: (e, s) => e.id === "a" || !(s.x === 3 && s.y === 8), occupied: goblins });
  assert.deepEqual(one, []);
  const two = C.hideSpots({ you, speed: 30, enemies: goblins, sees: (e, s) => !((s.x === 3 && s.y === 8) || (s.x === 4 && s.y === 5)), occupied: goblins });
  assert.deepEqual(two.map(s => s.stand), [{ x: 4, y: 5 }, { x: 3, y: 8 }], "5 ft before 15 ft");
  assert.match(two[0].line2, /move 5 ft/);
});
const growth = [];
for (let x = 3; x <= 8; x++) for (let y = 3; y <= 7; y++) growth.push({ x, y });
await test("18.5 hazard exit: squares outside the area, nearest first", async () => {
  const C = await import("../scripts/away-core.mjs");
  const you = { x: 7, y: 5 };
  const out = C.hazardSquares({ you, speed: 30, hazards: [{ name: "Spike Growth", squares: growth }] });
  assert.ok(out.length > 0);
  assert.ok(out.every(s => !growth.some(c => c.x === s.stand.x && c.y === s.stand.y)), JSON.stringify(out));
  assert.equal(dist(out[0].stand, you), 2, `nearest outside square is 10 ft east: ${JSON.stringify(out[0])}`);
  assert.equal(out[0].stand.x, 9);
  const costs = out.map(s => dist(s.stand, you));
  assert.deepEqual(costs, [...costs].sort((a, b) => a - b));
  assert.match(out[0].line2, /outside Spike Growth/);
  assert.deepEqual(C.hazardSquares({ you, speed: 5, hazards: [{ name: "Spike Growth", squares: growth }] }), [], "no way out within 5 ft");
  const two = C.hazardSquares({ you, speed: 30, hazards: [{ name: "Spike Growth", squares: growth }, { name: "Fog", squares: [{ x: 9, y: 5 }] }] });
  assert.ok(!two.some(s => s.stand.x === 9 && s.stand.y === 5), "outside every area");
});
await test("18.5 hazard name with time: the area is read by its spell, so a renamed Region gives the same squares", async () => {
  const H = await import("../scripts/hinder.mjs");
  const had = { canvas: globalThis.canvas, from: globalThis.fromUuidSync, game: globalThis.game };
  globalThis.fromUuidSync = u => (u === "Item.spike" ? { name: "Spike Growth", system: { activities: [{ damage: { parts: [{}] } }] } } : null);
  globalThis.canvas = { grid: { size: 100, distance: 5 } };
  globalThis.game = { ...(had.game ?? {}), combats: [], combat: null };
  const region = name => ({ name, flags: { dnd5e: { item: "Item.spike" } }, polygonTree: { testPoint: p => Math.hypot(p.x - 550, p.y - 550) <= 200 } });
  const read = name => H.hinderScene({ id: "t", _source: { x: 500, y: 500, elevation: 0 }, width: 1, height: 1, disposition: 1, parent: { regions: [region(name)], tokens: [] } }).hazards;
  try {
    const plain = read("Spike Growth"), timed = read("Spike Growth [GM]: 9 rounds left");
    assert.ok(plain.length === 1 && plain[0].squares.length > 4, JSON.stringify(plain));
    assert.deepEqual(timed, plain);
    assert.equal(timed[0].name, "Spike Growth", "the label is the spell's name");
    const C = await import("../scripts/away-core.mjs");
    const exits = hazards => C.hazardSquares({ you: { x: 5, y: 5 }, speed: 30, hazards });
    assert.ok(exits(plain).length > 0);
    assert.deepEqual(exits(timed), exits(plain), "the same exit squares with the time in the Region name");
  } finally { globalThis.canvas = had.canvas; globalThis.fromUuidSync = had.from; globalThis.game = had.game; }
});
await test("18.5 retreat spots: out of reach and sight first, then farthest from the nearest enemy; none in reach", async () => {
  const C = await import("../scripts/away-core.mjs");
  const you = { x: 5, y: 5 }, goblin = { id: "a", x: 6, y: 5 };
  const got = C.retreatSpots({ you, speed: 30, enemies: [goblin], reach: 5, sees: (e, s) => !(s.x === 2 && s.y === 5), occupied: [goblin] });
  assert.deepEqual(got[0].stand, { x: 2, y: 5 }, "the only unseen square comes first");
  assert.match(got[0].line2, /out of sight/);
  assert.ok(got.every(s => dist(s.stand, goblin) > 1), "never within the enemy's reach");
  assert.equal(dist(got[1].stand, goblin), 7, `then the farthest: ${JSON.stringify(got[1])}`);
  const long = C.retreatSpots({ you, speed: 30, enemies: [goblin], reach: 10, sees: () => true, occupied: [goblin] });
  assert.ok(long.length && long.every(s => dist(s.stand, goblin) > 2), "a 10 ft reach");
});
await test("18.5 cover spots: behind cover from the most enemies first; no cover, not listed", async () => {
  const C = await import("../scripts/away-core.mjs");
  const you = { x: 5, y: 5 }, goblins = [{ id: "a", x: 10, y: 5 }, { id: "b", x: 10, y: 8 }];
  const level = { "4,5": { a: 1, b: 0 }, "3,8": { a: 2, b: 3 }, "5,2": { a: 3, b: 3 } };
  const got = C.coverSpots({ you, speed: 30, enemies: goblins, cover: (e, s) => level[`${s.x},${s.y}`]?.[e.id] ?? 0, occupied: goblins });
  assert.deepEqual(got.map(s => s.stand), [{ x: 5, y: 2 }, { x: 3, y: 8 }, { x: 4, y: 5 }]);
  assert.match(got[0].line2, /Total Cover from 2/);
  assert.match(got[1].line2, /Three-Quarters Cover from 1/);
  assert.match(got[2].line2, /Half Cover from 1/);
});
await test("18.5 cover lines on a grid (DMG p47): corners of the best attacker corner; 1-2 blocked Half, 3 or 4 Three-Quarters", async () => {
  const C = await import("../scripts/away-core.mjs");
  const e = { x: 10, y: 5 }, s = { x: 2, y: 5 };
  assert.equal(C.coverLevel(e, s, () => false), 0);
  assert.equal(C.coverLevel(e, s, (from, to) => to.y === 5), 1, "two corners blocked from every attacker corner");
  assert.equal(C.coverLevel(e, s, (from, to) => !(to.x === 3 && to.y === 6)), 2, "three blocked");
  assert.equal(C.coverLevel(e, s, () => true), 2, "all four lines blocked is still Three-Quarters here; Total Cover is out of sight");
  // The attacker picks the corner: one clear corner beats three blocked ones.
  assert.equal(C.coverLevel(e, s, (from, to) => !(from.x === 10 && from.y === 5)), 0);
});

// ---------- 05b section 18.6: Exploration and Social interaction (0.34.0, B76) ----------
const critter = (id, name, type, o = {}) => ({ id, name, type, conditions: [], attitude: "hostile", ...o });
const scout = (o = {}) => mk({ creatures: [critter("g", "Goblin", "humanoid")], utility: [], illusions: [], inMaze: false, doorNear: false, ...o });
const rows = (goal, s) => GT.level2(goal, s).map(c => c.label);
await test("18.6 Study type skill: the creature's type picks the skill (PHB Areas of Knowledge)", () => {
  assert.equal(GT.studySkill("undead").label, "Religion");
  assert.equal(GT.studySkill("beast").label, "Nature");
  assert.equal(GT.studySkill("monstrosity").label, "Arcana");
  assert.equal(GT.studySkill("giant").label, "History");
  assert.equal(GT.studySkill("undead").key, "rel");
});
await test("18.6 Study contextual: no illusion and not in Maze shows neither row; with them both show", () => {
  assert.deepEqual(rows("study", scout()), ["Recall a creature", "A trap, magic or other lore"]);
  assert.deepEqual(rows("study", scout({ illusions: ["Silent Image"], inMaze: true })), ["Recall a creature", "Is it an illusion?", "Escape Maze", "A trap, magic or other lore"]);
  assert.deepEqual(rows("study", scout({ creatures: [] })), ["A trap, magic or other lore"], "no creature to recall");
});
await test("18.6 Keen Mind: the check line says Action or Bonus Action (Quick Study); without it, Action", () => {
  const check = s => GT.stepsFor("study", "recall", null, s).find(x => x.id === "check").label;
  assert.match(check(scout({ features: ["Keen Mind"] })), /Action or Bonus Action \(Quick Study\)/);
  assert.equal(check(scout()), "The check: Action");
  assert.deepEqual(GT.stepsFor("study", "recall", null, scout()).map(x => x.id), ["which", "check"], "no move step");
  assert.deepEqual(GT.stepsFor("study", "maze", null, scout()).map(x => x.id), ["check"]);
});
const wand = { name: "Wand of Web", kind: "magic", tags: ["control"], scopes: ["single"], action: "Magic action", charges: 7 };
const bound = () => scout({ utility: ["Caltrops", "Rope"], items: [wand], creatures: [critter("g", "Goblin", "humanoid", { conditions: ["grappled"] })] });
await test("18.6 Utilize gear only: Caltrops slow enemies down, Rope binds; a Wand of Web stays under Control", () => {
  const s = bound();
  assert.deepEqual(GT.level2("utilize", s).map(c => [c.id, c.label, c.line2]), [["slow", "Slow enemies down", "Caltrops"], ["bind", "Bind a creature", "Rope"]]);
  assert.deepEqual(GT.level3("utilize", "slow", s).map(r => r.name), ["Caltrops"]);
  assert.match(GT.level3("utilize", "slow", s)[0].line2, /Utilize action.*5 ft square within 5 ft/);
  assert.match(GT.level3("utilize", "bind", s)[0].line2, /DC 10 Dexterity \(Sleight of Hand\)/);
  assert.deepEqual(GT.level2("control", s).map(c => c.id), ["single"]);
  assert.deepEqual(GT.level3("control", "single", s).map(r => r.name), ["Wand of Web"]);
  assert.ok(!["slow", "bind", "anchor", "way", "signal"].some(c => GT.level3("utilize", c, s).some(r => r.name === "Wand of Web")));
});
await test("18.6 Utilize rows: only for gear carried or a door nearby; the goal follows them", () => {
  assert.deepEqual(rows("utilize", scout({ utility: ["Grappling Hook", "Spikes, Iron", "Bell"] })), ["Climb or anchor", "Block or open the way", "Signal"]);
  assert.deepEqual(rows("utilize", scout({ doorNear: true })), ["Block or open the way"]);
  assert.deepEqual(rows("utilize", scout({ utility: ["Rope"] })), [], "nobody to bind");
  const explore = s => labels(GT.goalTree(s), "explore");
  assert.deepEqual(explore(scout()), ["Search", "Study"]);
  assert.deepEqual(explore(scout({ utility: ["Caltrops"] })), ["Search", "Study", "Utilize"]);
  assert.deepEqual(explore(scout({ doorNear: true })), ["Search", "Study", "Utilize"]);
});
await test("18.6 summarise keeps ordinary gear apart from magic items and reads the scene facts", () => {
  const it = (type, name, system = {}) => ({ type, name, system });
  const actor = { type: "character", system: { attributes: { movement: { speeds: { walk: 30 } } } }, items: [
    it("consumable", "Caltrops"), it("loot", "Spikes, Iron"), it("loot", "Rope"), it("equipment", "Chain Mail", { type: { value: "heavy" } }),
    it("equipment", "Wand of Web", { type: { value: "wand" } }), it("loot", "Rope of Climbing", { properties: ["mgc"] }), it("loot", "Chain", { properties: ["mgc"] }), it("consumable", "Oil of Sharpness")] };
  const s = GT.summarise(actor, { creatures: [critter("g", "Goblin", "humanoid")], illusions: ["Silent Image"], inMaze: true, doorNear: true });
  assert.deepEqual(s.utility, ["Caltrops", "Spikes, Iron", "Rope"]);
  assert.deepEqual(s.creatures.map(c => c.id), ["g"]);
  assert.deepEqual(s.illusions, ["Silent Image"]);
  assert.equal(s.inMaze, true);
  assert.equal(s.doorNear, true);
});
await test("18.6 Bind target: none until the goblin is Grappled, Incapacitated or Restrained", () => {
  assert.deepEqual(GT.bindTargets(scout()), []);
  for (const c of ["grappled", "incapacitated", "restrained"]) {
    assert.deepEqual(GT.bindTargets(scout({ creatures: [critter("g", "Goblin", "humanoid", { conditions: [c] })] })).map(x => x.id), ["g"], c);
  }
});
await test("18.6 Influence DC: 15 or the Intelligence score, the higher, on the GM's card", async () => {
  const M = await import("../scripts/mounts-core.mjs");
  assert.equal(M.influenceDc(5), 15);
  assert.equal(M.influenceDc(19), 19);
  const E = await import("../scripts/explore.mjs");
  const had = { game: globalThis.game, from: globalThis.fromUuid };
  globalThis.game = { ...had.game, users: { get: () => undefined }, time: { worldTime: 0 } };
  try {
    for (const [name, int, dc] of [["Ogre", 5, 15], ["Mind Flayer", 19, 19]]) {
      const target = { id: "t", name, disposition: -1, actor: { system: { abilities: { int: { value: int } } }, getFlag: () => undefined } };
      globalThis.fromUuid = async () => ({ uuid: "r", id: "r", name: "Test Fighter", actor: {}, parent: { tokens: new Map([["t", target]]) } });
      await E.onUrgeMessage({ tokenUuid: "r", targetId: "t", how: "persuade", ask: "let us pass" });
      assert.match(chat.at(-1).content, new RegExp(`DC ${dc} Persuasion`), name);
    }
  } finally { globalThis.game = had.game; globalThis.fromUuid = had.from; }
});
await test("18.6 Influence hows: Calm a Beast or Monstrosity only when one is there", () => {
  const human = scout(), beast = scout({ creatures: [critter("g", "Goblin", "humanoid"), critter("w", "Wolf", "beast")] });
  assert.deepEqual(rows("influence", human), ["Persuade", "Deceive", "Intimidate", "Amuse"]);
  assert.deepEqual(rows("influence", beast), ["Persuade", "Deceive", "Intimidate", "Amuse", "Calm a Beast or Monstrosity"]);
  assert.match(GT.level2("influence", human)[0].line2, /Persuasion.*it must understand you/);
  assert.match(GT.level2("influence", human)[1].line2, /Deception.*it must understand you/);
  assert.doesNotMatch(GT.level2("influence", human)[2].line2, /understand/);
  assert.deepEqual(GT.stepsFor("influence", "persuade", null, human).map(x => x.id), ["who", "ask", "check"], "no move step");
});
await test("18.6 Search: four finds with their skill; the path and the check come last", () => {
  assert.deepEqual(GT.level2("search", scout()).map(c => [c.id, c.line2]),
    [["hidden", "Wisdom (Perception)"], ["mind", "Wisdom (Insight)"], ["ailment", "Wisdom (Medicine)"], ["tracks", "Wisdom (Survival)"]]);
  assert.deepEqual(GT.level2("search", scout({ creatures: [] })).map(c => c.id), ["hidden", "tracks"]);
  assert.deepEqual(GT.stepsFor("search", "mind", null, scout()).map(x => x.id), ["who", "spot", "path", "rest", "check"]);
  assert.deepEqual(GT.stepsFor("search", "hidden", null, scout()).map(x => x.id), ["spot", "path", "rest", "check"]);
  assert.deepEqual(GT.stepsFor("utilize", "slow", null, scout()).map(x => x.id), ["item", "spot", "path", "rest"]);
  assert.deepEqual(GT.stepsFor("utilize", "signal", null, scout()).map(x => x.id), ["item", "rest"]);
});
await test("18.6 who rows and checks without a map: Study recall and maze, Influence by how", async () => {
  const E = await import("../scripts/explore.mjs");
  const s = scout({ creatures: [critter("g", "Goblin", "humanoid"), critter("w", "Wolf", "beast", { attitude: "indifferent" })] });
  const info = (goal, choice, picks = {}) => E.exploreInfo({}, goal, choice, { who: null, spot: null, card: null, ...picks }, s);
  assert.equal(info("study", "recall").step, "who");
  assert.deepEqual(info("study", "recall").rows.map(r => [r.id, r.line2]), [["g", "History"], ["w", "Nature"]]);
  assert.deepEqual(info("study", "recall", { who: "w" }).actions.map(a => [a.id, a.label, a.skill]), [["roll", "Roll Nature", "nat"]]);
  assert.match(info("study", "maze").actions[0].line2, /DC 20/);
  assert.equal(info("study", "maze").actions[0].skill, "inv");
  assert.deepEqual(info("study", "lore", { card: "A trap" }).actions.map(a => a.skill), ["inv"]);
  assert.deepEqual(info("study", "lore").actions, [], "nothing to roll until a lore is picked");
  assert.deepEqual(info("influence", "persuade").rows.map(r => [r.id, r.line2]), [["g", "Hostile"], ["w", "Indifferent"]]);
  assert.deepEqual(info("influence", "calm").rows.map(r => r.id), ["w"]);
  const urge = info("influence", "persuade", { who: "g" }).actions[0];
  assert.deepEqual([urge.id, urge.target, urge.how], ["urge", "g", "persuade"]);
  assert.match(urge.line2, /DC 15 or its Intelligence/);
  assert.equal(E.exploreInfo({}, "attack", null, { who: null, spot: null, card: null }, s), null);
});
await test("18.6 search spots: a clear line to the target, out of enemy reach first", async () => {
  const C = await import("../scripts/explore-core.mjs");
  const you = { x: 5, y: 5 }, goblin = { id: "g", x: 8, y: 5 };
  const out = C.searchSpots({ you, speed: 30, enemies: [goblin], target: goblin, sees: s => s.x <= 6, occupied: [goblin] });
  assert.ok(out.length && out.every(s => s.stand.x <= 6), JSON.stringify(out));
  assert.deepEqual(out[0].stand, you, "out of reach and no move");
  assert.match(out[0].line2, /clear line.*out of enemy reach.*stay here/);
  const blind = C.searchSpots({ you, speed: 30, enemies: [goblin], target: goblin, sees: s => s.y === 3, occupied: [goblin] });
  assert.ok(blind.every(s => s.stand.y === 3) && blind[0].stand.x === 5, JSON.stringify(blind));
  const free = C.searchSpots({ you: { x: 7, y: 5 }, speed: 30, enemies: [goblin], target: null, occupied: [goblin] });
  assert.ok(Math.abs(free[0].stand.x - 8) > 1 || Math.abs(free[0].stand.y - 5) > 1, "first spot is out of reach: " + JSON.stringify(free[0]));
});
await test("18.6 spots within reach of a thing: beside the target, nearest first", async () => {
  const C = await import("../scripts/explore-core.mjs");
  const goblin = { id: "g", x: 9, y: 5 };
  const out = C.nearSpots({ you: { x: 5, y: 5 }, speed: 30, enemies: [goblin], target: goblin, within: 5, occupied: [goblin] });
  assert.ok(out.length && out.every(s => Math.max(Math.abs(s.stand.x - 9), Math.abs(s.stand.y - 5)) === 1), JSON.stringify(out));
  assert.match(out[0].line2, /move 15 ft/);
  assert.deepEqual(C.nearSpots({ you: { x: 0, y: 0 }, speed: 10, enemies: [goblin], target: goblin, within: 5, occupied: [goblin] }), [], "too far");
});

await test("18.6 a check card can be posted with the GM's mode already on it (one write, no race)", async () => {
  const K = await import("../scripts/checks.mjs");
  const had = globalThis.game;
  globalThis.game = { ...had, users: [], settings: { get: () => false } };
  try {
    await K.postCheckCard({ uuid: "t1", name: "Test Fighter", actor: null, testUserPermission: () => false }, { roll: { type: "skill", key: "per" }, dc: 15, title: "Influence", mode: "disadvantage" });
    const sent = chat.at(-1);
    assert.equal(sent.flags["flight-plan"].check.mode, "disadvantage");
    assert.match(sent.content, /GM: Disadvantage/);
  } finally { globalThis.game = had; }
});

done();
