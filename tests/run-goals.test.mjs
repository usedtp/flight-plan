// Node tests with a mocked Foundry (part of the old tests/run.mjs). Run: node --test tests/run-goals.test.mjs
import assert from "node:assert/strict";
import { settle } from "./support/settle.mjs";
import { flags, chat, combat, docs, makeToken, scene, GT, src, GC, mk, groupOf, labels, ids, allGoals, spellOf, area, SPHERE10, spellItem, act, goblin, hinder, test } from "./support/run-env.mjs";

// ---------- 05b section 18.0 and 18.1: the goal tree (0.27.0, B74) ----------
await test("18.0 frame shape: groups in order, every goal has id, label, group; nothing disabled or grey", () => {
  const tree = GT.goalTree(mk());
  assert.deepEqual(tree.groups.map(g => g.id), ["hurt", "hinder", "help", "away", "safe", "somewhere", "explore", "social"]);
  assert.deepEqual(tree.groups.map(g => g.label), ["Hurt enemies", "Hinder enemies", "Help allies", "Get away", "Stay safe", "Get somewhere", "Exploration", "Social interaction"]);
  for (const g of allGoals(tree)) {
    assert.ok(g.id && g.label && g.group, `goal has id, label and group: ${JSON.stringify(g)}`);
    assert.ok(!("disabled" in g) && !("grey" in g) && !("greyed" in g), `${g.id} has no disabled or grey field`);
    assert.equal(groupOf(tree, g.group).goals.includes(g), true, `${g.id} sits in its own group`);
  }
  assert.equal(tree.concentration, null);
});
await test("18.0 not shown, not grey: a fighter with a Longsword and no spells", () => {
  const tree = GT.goalTree(mk());
  const have = allGoals(tree).map(g => g.id);
  for (const gone of ["spellDamage", "control", "debuff", "illusion", "summon", "buff", "healing", "baAttack", "endCondition", "hazard", "escape", "standUp", "mount", "dismount"]) assert.ok(!have.includes(gone), `${gone} not shown (${have})`);
  assert.deepEqual(labels(tree, "hurt"), ["Attack"]);
  assert.deepEqual(labels(tree, "hinder"), ["Grapple", "Shove"]);
  assert.deepEqual(labels(tree, "help"), ["Help", "Protect an ally"]);
  assert.deepEqual(labels(tree, "away"), ["Retreat", "Sneak away"]);
  assert.deepEqual(labels(tree, "safe"), ["Dodge", "Disengage", "Take cover", "Hide", "Drop prone"]); // 0.74.0: Disengage for everyone
  assert.deepEqual(labels(tree, "explore"), ["Search", "Study", "Utilize"]);
  assert.deepEqual(labels(tree, "social"), ["Influence"]);
});
await test("18.0 spell goals appear with a spell or item for them, in 18.1 order", () => {
  const caster = mk({ spells: [spellOf("Fire Bolt", 0), spellOf("Cure Wounds", 1, { tags: ["healing"] }), spellOf("Hold Person", 2, { tags: ["control"] }), spellOf("Bane", 1, { tags: ["debuff"], concentration: true }), spellOf("Bless", 1, { tags: ["buff"], concentration: true }), spellOf("Silent Image", 1, { tags: ["illusion"] }), spellOf("Unseen Servant", 1, { tags: [] })] });
  const tree = GT.goalTree(caster);
  assert.deepEqual(ids(tree, "hurt"), ["attack", "spellDamage"]);
  assert.deepEqual(ids(tree, "hinder"), ["grapple", "shove", "control", "debuff", "illusion"]);
  assert.deepEqual(ids(tree, "help"), ["healing", "buff", "help", "protect", "summon"]);
  const bonus = GT.goalTree(mk({ bonusAttacks: ["Martial Arts"] }));
  assert.deepEqual(ids(bonus, "hurt"), ["attack", "baAttack"]);
  assert.deepEqual(ids(GT.goalTree(mk({ items: [{ name: "Potion of Healing", kind: "magic", tags: ["healing"], scopes: ["single"], action: "Bonus Action", quantity: 1 }] })), "help"), ["healing", "help", "protect"], "an item counts as a source");
});
await test("18.0 Concentration line and the warning under a picked spell", () => {
  const cleric = mk({ concentratingOn: "Bless", spells: [spellOf("Shield of Faith", 1, { tags: ["buff"], concentration: true, effect: "+2 AC" }), spellOf("Cure Wounds", 1, { tags: ["healing"] })] });
  assert.equal(GT.goalTree(cleric).concentration, "Concentrating on Bless");
  const sof = GT.spellRow(cleric.spells[0], cleric);
  assert.equal(sof.warning, "Bless will end");
  assert.equal(sof.concentration, true);
  assert.equal(GT.spellRow(cleric.spells[1], cleric).warning, null, "a spell that needs no Concentration does not end it");
  assert.equal(GT.spellRow(cleric.spells[0], mk()).warning, null, "nothing to end when not concentrating");
});
await test("18.0 magic item rows: potion and wand sit in the goal they serve, line 2 names the action and what is left", () => {
  const cleric = mk({ items: [
    { name: "Potion of Healing", kind: "magic", tags: ["healing"], scopes: ["single"], action: "Bonus Action", quantity: 2 },
    { name: "Wand of Magic Missiles", kind: "magic", tags: ["damage"], scopes: ["single", "multiple"], action: "Magic action", charges: 5 }
  ], spells: [spellOf("Cure Wounds", 1, { tags: ["healing"] })] });
  const heal = GT.level3("healing", "single", cleric);
  const potion = heal.find(r => r.name === "Potion of Healing");
  assert.equal(potion.line2, "Bonus Action, 2 left");
  assert.equal(potion.item, true, "magic item flag (blue outline)");
  assert.equal(potion.when, "Bonus Action");
  const wand = GT.level3("spellDamage", "multiple", cleric).find(r => r.name === "Wand of Magic Missiles");
  assert.equal(wand.line2, "Magic action, 5 charges");
  assert.equal(wand.item, true);
  assert.equal(wand.when, "Action", "a Magic action sits under Action");
  assert.equal(GT.level3("spellDamage", "aoe", cleric).some(r => r.name === "Wand of Magic Missiles"), false, "the wand is not an AoE source");
  assert.equal(heal.find(r => r.name === "Cure Wounds").item, false);
  assert.deepEqual(heal.map(r => r.when), ["Action", "Bonus Action"], "Action rows before Bonus Action rows");
});
await test("18.0 spell scope: every spell level, 0 to 9 (0.48.2; levels 3 and up were hidden for a level 3 party)", () => {
  const wiz = mk({ spells: [spellOf("Burning Hands", 1, { scopes: ["aoe"] }), spellOf("Fireball", 3, { scopes: ["aoe"] }), spellOf("Shatter", 2, { scopes: ["aoe"] }), spellOf("Fire Bolt", 0)] });
  assert.deepEqual(GT.level3("spellDamage", "aoe", wiz).map(r => r.name), ["Burning Hands", "Fireball", "Shatter"]);
  assert.deepEqual(GT.level3("spellDamage", "single", wiz).map(r => r.name), ["Fire Bolt"]);
  assert.deepEqual(GT.level2("spellDamage", wiz).map(c => c.id), ["single", "aoe"], "Multiple target is not shown: no spell for it");
  assert.deepEqual(GT.level2("spellDamage", wiz).map(c => c.label), ["Single target", "AoE"]);
  assert.deepEqual(GT.level2("attack", wiz), [], "Attack has no level 2 (18.2)");
});
await test("18.1 Get somewhere is contextual: Movement alone, then Stand up when Prone", () => {
  assert.deepEqual(labels(GT.goalTree(mk()), "somewhere"), ["Movement"]);
  const prone = GT.goalTree(mk({ conditions: ["prone"] }));
  assert.deepEqual(labels(prone, "somewhere"), ["Movement", "Stand up"]);
  assert.ok(!labels(prone, "safe").includes("Drop prone"), "Drop prone not when Prone");
  assert.ok(labels(GT.goalTree(mk()), "safe").includes("Drop prone"));
});
await test("18.1 Mount: a willing creature within 5 ft; Dismount when mounted", () => {
  assert.deepEqual(labels(GT.goalTree(mk({ mount: { near: true, mounted: false } })), "somewhere"), ["Movement", "Mount"]);
  assert.deepEqual(labels(GT.goalTree(mk({ mount: { near: true, mounted: true } })), "somewhere"), ["Movement", "Dismount"], "mounted: Dismount, not Mount");
  assert.deepEqual(labels(GT.goalTree(mk({ mount: { near: false, mounted: false } })), "somewhere"), ["Movement"]);
});
await test("18.1 Grappled shows Escape (Grappled); a hazard shows Leave a hazard", () => {
  assert.deepEqual(labels(GT.goalTree(mk({ conditions: ["grappled"] })), "away"), ["Retreat", "Sneak away", "Escape (Grappled)"]);
  assert.ok(!labels(GT.goalTree(mk()), "away").includes("Escape (Grappled)"));
  assert.deepEqual(labels(GT.goalTree(mk({ hazard: true })), "away"), ["Retreat", "Sneak away", "Leave a hazard"]);
  assert.ok(!labels(GT.goalTree(mk({ hazard: false })), "away").includes("Leave a hazard"), "outside the area: not shown");
});
await test("18.1 End a condition needs an ally with one and a way; Utilize needs gear or an object", () => {
  const cleric = mk({ allyConditions: ["poisoned"], spells: [spellOf("Lesser Restoration", 2, { tags: ["buff"], cures: ["poisoned"] })] });
  assert.ok(ids(GT.goalTree(cleric), "help").includes("endCondition"));
  assert.ok(!ids(GT.goalTree(mk({ allyConditions: ["poisoned"] })), "help").includes("endCondition"), "an ally is poisoned but this fighter has no way");
  assert.ok(!ids(GT.goalTree({ ...cleric, allyConditions: [] }), "help").includes("endCondition"), "no ally has a condition now");
  assert.ok(ids(GT.goalTree(mk({ allyConditions: ["spellbound"] })), "help").includes("endCondition"), "anyone can shake an ally out of a spell sleep (18.4)");
  assert.deepEqual(labels(GT.goalTree(mk({ gear: false, objectNear: false })), "explore"), ["Search", "Study"]);
  assert.deepEqual(labels(GT.goalTree(mk({ gear: false, objectNear: true })), "explore"), ["Search", "Study", "Utilize"]);
});
await test("18.1 old plan goals map to the new ids (goalFromOld)", () => {
  const map = { next: "attack", range: "attack", area: "spellDamage", away: "retreat", free: "escape", protect: "protect", there: "movement", retreat: "retreat", hide: "hide", hazard: "hazard" };
  for (const [old, now] of Object.entries(map)) assert.equal(GT.goalFromOld(old), now, `${old} -> ${now}`);
  assert.equal(GT.goalFromOld("attack"), "attack", "a new id stays");
  assert.equal(GT.goalFromOld("nonsense"), null);
  assert.equal(GT.goalFromOld(null), null);
  assert.deepEqual(GT.goalFromOldPlan({ id: "next", label: "Get next to", use: "Longsword", target: "Test Goblin" }), { id: "attack", label: "Attack", use: "Longsword", target: "Test Goblin" });
  assert.equal(GT.goalFromOldPlan({ id: "attack", label: "Attack" }).label, "Attack");
  assert.equal(GT.goalFromOldPlan(null), null);
  assert.equal(GT.goalLabel("standUp"), "Stand up");
  assert.equal(GT.goalLabel("escape"), "Escape (Grappled)");
});
await test("18.1 stepsFor: the steps each goal asks (18.2), and a lit goal keeps its lit squares", () => {
  assert.deepEqual(GT.stepsFor("attack").map(s => s.id), ["with", "who", "where", "how", "after"]);
  assert.deepEqual(GT.stepsFor("spellDamage", "aoe").map(s => s.id), ["mustHit", "you", "allies", "spots", "path", "rest"]);
  assert.deepEqual(GT.stepsFor("spellDamage", "single").map(s => s.id), ["targets", "range", "movement", "rest"]);
  assert.deepEqual(GT.stepsFor("dodge").map(s => s.id), ["rest"]);
  assert.ok(GT.stepsFor("retreat").map(s => s.id).includes("path") && GT.stepsFor("retreat").at(-1).id === "rest", "every move goal ends with The path, then Rest of turn (18.0)");
  assert.deepEqual(GT.stepsFor("nonsense"), []);
  for (const id of ["attack", "retreat", "hide", "protect"]) assert.ok(GC.litGoal(id), `${id} lights squares`);
  assert.equal(GC.litGoal("movement"), null);
});
await test("18.2 Bonus Action attack list: only what the creature has", () => {
  assert.deepEqual(GT.level2("baAttack", mk({ bonusAttacks: ["Second Light weapon"] })).map(c => c.label), ["Second Light weapon"]);
  assert.deepEqual(GT.level2("baAttack", mk({ bonusAttacks: ["Martial Arts"] })).map(c => c.label), ["Martial Arts"]);
  assert.ok(!allGoals(GT.goalTree(mk())).some(g => g.id === "baAttack"), "a fighter with only a Longsword has none");
});
await test("goal-tree.mjs: every goal id in the tree has a label and a group, and goalItems places each in its group row", () => {
  const tree = GT.goalTree(mk({ conditions: ["prone", "grappled"], hazard: true, mount: { near: true, mounted: false }, bonusAttacks: ["Martial Arts"], allyConditions: ["unconscious"], spells: [spellOf("Fire Bolt", 0)] }));
  const items = GT.goalItems(tree);
  assert.equal(items.length, allGoals(tree).length);
  for (const it of items) {
    assert.match(it.fp, /^goal-[A-Za-z]+$/);
    assert.equal(it.place, `g-${GT.goalById(it.goal).group}`);
    assert.equal(GT.goalLabel(it.goal), it.label);
  }
});
await test("goal-scene.mjs loads and reads a token with no scene facts: nothing mounted, no hazard, no ally conditions", async () => {
  const GS = await import("../scripts/goal-scene.mjs");
  assert.equal(typeof GS.summaryFor, "function");
  assert.equal(GS.inHazard({ _source: { x: 0, y: 0 }, width: 1, height: 1, parent: { regions: [] } }), false);
  // B65/B60: a cast area is a Region (dnd5e 6.1.2 on v14, template-placement.mjs:132-177). A region that holds the token's
  // centre and whose item (flags.dnd5e.item) has a damage activity is a hazard; the activity uuid is not what is read.
  const spike = { system: { activities: [{ damage: { parts: [{}] } }] } };
  const calm = { system: { activities: [{ damage: { parts: [] } }] } };
  globalThis.fromUuidSync = u => ({ "Item.spike": spike, "Item.calm": calm })[u] ?? null;
  const tokenAt = { _source: { x: 0, y: 0, elevation: 0 }, width: 1, height: 1 };
  const region = (item, holds = p => Math.hypot(p.x - 50, p.y - 50) <= 400, flagKey = "item") => ({ flags: { dnd5e: { [flagKey]: item } }, polygonTree: { testPoint: holds } });
  try {
    assert.equal(GS.inHazard({ ...tokenAt, parent: { regions: [region("Item.spike")] } }), true, "inside a damaging area");
    assert.equal(GS.inHazard({ ...tokenAt, parent: { regions: [region("Item.spike", p => p.x > 2000)] } }), false, "outside it");
    assert.equal(GS.inHazard({ ...tokenAt, parent: { regions: [region("Item.calm")] } }), false, "inside an area that does not hurt");
    assert.equal(GS.inHazard({ ...tokenAt, parent: { regions: [region("Item.spike", undefined, "origin")] } }), false, "no item uuid: the activity uuid is not read");
    assert.equal(GS.inHazard({ ...tokenAt, parent: { regions: [{ polygonTree: { testPoint: () => true } }] } }), false, "a region that is not a dnd5e area");
  } finally { delete globalThis.fromUuidSync; }

  const tok = { id: "t1", disposition: 1, actor: { name: "Test Fighter", type: "character", items: [], statuses: new Set(["prone"]), effects: [] }, parent: { tokens: [], regions: [] }, _source: { x: 0, y: 0 }, width: 1, height: 1, getFlag: () => undefined };
  const sum = GS.summaryFor(tok);
  assert.deepEqual(sum.conditions, ["prone"]);
  assert.deepEqual(sum.mount, { near: false, mounted: false });
  assert.equal(sum.hazard, false);
  assert.deepEqual(sum.allyConditions, []);
});
await test("goal-tree.mjs summarise: one summary from plain actor data (conditions, spells, items, Concentration)", () => {
  const actor = {
    type: "character", statuses: new Set(["prone"]),
    items: [
      { name: "Longsword", type: "weapon", system: { equipped: true, type: { value: "martialM" } } },
      { name: "Fire Bolt", type: "spell", system: { level: 0, activities: [{ type: "attack", damage: { parts: [{}] } }], properties: [] } },
      { name: "Cure Wounds", type: "spell", system: { level: 1, activities: [{ type: "heal" }], properties: [] } },
      { name: "Burning Hands", type: "spell", system: { level: 1, target: { template: { type: "cone" } }, activities: [{ type: "save", damage: { parts: [{}] } }], properties: ["concentration"] } },
      { name: "Fireball", type: "spell", system: { level: 3, target: { template: { type: "sphere" } }, activities: [{ type: "save", damage: { parts: [{}] } }], properties: [] } },
      { name: "Potion of Healing", type: "consumable", system: { quantity: 2, type: { value: "potion" }, activities: [{ type: "heal", activation: { type: "bonus" } }], rarity: "common" } },
      // Real pack data (equipment24 wand-of-magic-missiles.yml): an equipment item of type wand with a "cast" activity, uses.max "7".
      { name: "Wand of Magic Missiles", type: "equipment", system: { type: { value: "wand" }, uses: { max: "7", spent: 2 }, activities: [{ type: "cast", activation: { type: "action" }, spell: { uuid: "Compendium.dnd5e.spells24.Item.phbsplMagicMissi" } }] } }
    ],
    effects: [{ name: "Concentrating: Bless", statuses: new Set(["concentrating"]) }]
  };
  const s = GT.summarise(actor, {});
  assert.deepEqual(s.conditions, ["prone"]);
  assert.equal(s.concentratingOn, "Bless");
  const byName = n => s.spells.find(x => x.name === n);
  assert.deepEqual(byName("Fire Bolt").tags, ["damage"]);
  assert.deepEqual(byName("Fire Bolt").scopes, ["single"]);
  assert.deepEqual(byName("Cure Wounds").tags, ["healing"]);
  assert.deepEqual(byName("Burning Hands").scopes, ["aoe"]);
  assert.equal(byName("Burning Hands").concentration, true);
  assert.equal(byName("Fireball").level, 3);
  assert.equal(s.items.find(i => i.name === "Potion of Healing").quantity, 2);
  assert.equal(s.items.find(i => i.name === "Potion of Healing").action, "Bonus Action");
  const wand = s.items.find(i => i.name === "Wand of Magic Missiles");
  assert.equal(wand.action, "Magic action");
  assert.equal(wand.charges, 5, "7 charges, 2 spent");
  assert.deepEqual(wand.tags, [], "the cast spell cannot be read here: no tag, so no row until B60 reads it");
  globalThis.fromUuidSync = () => ({ system: { target: {}, activities: [{ type: "save", damage: { parts: [{}] } }] } }); // a spell always has a target field (0.76.0 reads only full spells, not index entries)
  try { assert.deepEqual(GT.summarise(actor, {}).items.find(i => i.name === "Wand of Magic Missiles").tags, ["damage"], "when Foundry can read the spell it casts, its tags count (a compendium uuid may give only an index entry live: checked in the self-test)"); } finally { delete globalThis.fromUuidSync; }
});

/* ---- B60 (05b 18.2, 18.4 as fixed after B65): areas on the grid ---- */
const key = sq => sq.map(s => `${s.x},${s.y}`).sort();
await test("18.2 half square: a 10 ft Sphere at the intersection (5,5) covers exactly the 12 squares at least half inside (DMG p46)", async () => {
  const A = await area();
  const got = A.coveredSquares(SPHERE10, { origin: { x: 5, y: 5 } });
  const want = [[3,4],[4,3],[4,4],[5,3],[5,4],[6,4],[3,5],[4,5],[4,6],[5,5],[5,6],[6,5]].map(([x, y]) => ({ x, y }));
  assert.deepEqual(key(got), key(want));
});
await test("18.2 shapes: cone, cube and line count the squares at least half inside, the origin outside a cone and a line", async () => {
  const A = await area();
  // A 15 ft cube from the east face of the caster's square (5,5): squares 6 to 8, three rows.
  assert.deepEqual(key(A.coveredSquares({ type: "cube", size: 15 }, { origin: { x: 6, y: 4 } })), key([6, 7, 8].flatMap(x => [4, 5, 6].map(y => ({ x, y })))));
  // Line 30 ft long, 10 ft wide, east from the intersection (6,5): rows 4 and 5, six squares long.
  assert.deepEqual(key(A.coveredSquares({ type: "line", size: 30, width: 10 }, { origin: { x: 6, y: 5 }, direction: 0 })), key([6, 7, 8, 9, 10, 11].flatMap(x => [4, 5].map(y => ({ x, y })))));
  // 15 ft cone east from the middle of the caster's east face (6,5.5): its width equals the distance (PHB p523).
  const cone = key(A.coveredSquares({ type: "cone", size: 15 }, { origin: { x: 6, y: 5.5 }, direction: 0 }));
  for (const k of ["6,5", "7,5", "8,5", "8,4", "8,6"]) assert.ok(cone.includes(k), `${k} in ${cone}`);
  for (const k of ["5,5", "6,3", "6,7", "9,5", "6,4"]) assert.ok(!cone.includes(k), `${k} not in ${cone}`);
  // Emanation 10 ft round a 1x1 creature at (5,5): its own square is not counted (PHB p519, Emanation).
  const em = key(A.coveredSquares({ type: "emanation", size: 10 }, { source: { x: 5, y: 5, width: 1, height: 1 } }));
  assert.ok(em.includes("7,5") && em.includes("3,5") && !em.includes("5,5") && !em.includes("8,5"), `${em}`);
});
await test("18.2 Large creature: any occupied square counted means inside; a Medium goblin just outside is not", async () => {
  const A = await area();
  const sq = A.coveredSquares(SPHERE10, { origin: { x: 5, y: 5 } });
  assert.equal(A.inArea({ x: 6, y: 4, width: 2, height: 2 }, sq), true);
  assert.equal(A.inArea({ x: 8, y: 5, width: 1, height: 1 }, sq), false);
});
await test("18.2 Total Cover cuts: no square behind the wall from (6,3) to (6,8) (PHB p519)", async () => {
  const A = await area();
  const sq = A.coveredSquares(SPHERE10, { origin: { x: 5, y: 5 }, walls: [[6, 3, 6, 8]] });
  assert.ok(sq.length >= 6, `squares left: ${key(sq)}`);
  assert.ok(sq.every(s => s.x < 6), `behind the wall: ${key(sq.filter(s => s.x >= 6))}`);
});
const friend = (id, x, y) => ({ id, side: "ally", x, y, width: 1, height: 1 });
const thunder = (o = {}) => ({
  area: { type: "cube", size: 15 }, self: true, caster: { x: 5, y: 5, width: 1, height: 1 }, speed: 30,
  creatures: [goblin("g1", 6, 5), goblin("g2", 7, 5), goblin("g3", 6, 6), friend("a1", 6, 4)], mustHit: ["g2"], you: "any", allies: { mode: "avoid" }, ...o
});
const squareHas = (spot, c) => spot.squares.some(s => s.x === c.x && s.y === c.y);
await test("18.2 spots rank: Thunderwave covers all 3 goblins and not the ally; every spot holds the must-hit goblin, none the ally", async () => {
  const A = await area();
  const spots = A.aoeSpots(thunder());
  assert.ok(spots.length > 1, `spots: ${spots.length}`);
  assert.deepEqual([...spots[0].enemies].sort(), ["g1", "g2", "g3"]);
  assert.deepEqual(spots[0].allies, []);
  assert.equal(spots[0].moved, 0, "the best spot needs no movement");
  assert.deepEqual(spots[0].stand, { x: 5, y: 5 });
  for (const s of spots) {
    assert.ok(squareHas(s, { x: 7, y: 5 }) && s.enemies.includes("g2"), `must hit inside: ${JSON.stringify(s.enemies)}`);
    assert.ok(!squareHas(s, { x: 6, y: 4 }) && !s.allies.includes("a1"), `ally inside: ${JSON.stringify(s)}`);
    assert.ok(!thunder().creatures.some(c => c.x === s.stand.x && c.y === s.stand.y), "never stands in another creature's space");
    assert.ok(s.moved <= 30, `within Speed: ${s.moved}`);
  }
});
await test("18.2 out of reach: with You = Out of enemy reach no spot stands within 5 ft of a goblin", async () => {
  const A = await area();
  const spots = A.aoeSpots(thunder({ you: "safe", mustHit: [] }));
  assert.ok(spots.length > 0, "some spot is left");
  const g = thunder().creatures.filter(c => c.side === "enemy");
  for (const s of spots) for (const c of g) assert.ok(Math.max(Math.abs(s.stand.x - c.x), Math.abs(s.stand.y - c.y)) > 1, `${JSON.stringify(s.stand)} next to ${c.id}`);
});
await test("18.2 max damage ties: with Max damage the spot that hits no ally comes first", async () => {
  const A = await area();
  // Two clusters of 3 goblins; the east one has an ally in its middle that every 3-goblin spot covers.
  const creatures = [goblin("w1", 3, 3), goblin("w2", 5, 3), goblin("w3", 4, 5), goblin("e1", 13, 13), goblin("e2", 15, 13), goblin("e3", 14, 15), friend("ally", 14, 14)];
  const spots = A.aoeSpots({ area: SPHERE10, self: false, range: 60, caster: { x: 8, y: 8, width: 1, height: 1 }, speed: 30, creatures, mustHit: [], you: "any", allies: { mode: "max" }, limit: 500 });
  const three = spots.filter(s => s.enemies.length === 3);
  assert.ok(three.some(s => s.allies.includes("ally")), "a spot with 3 enemies and 1 ally is listed");
  assert.ok(three.some(s => !s.allies.length), "a spot with 3 enemies and no ally is listed");
  assert.equal(spots[0].enemies.length, 3);
  assert.deepEqual(spots[0].allies, []);
  assert.ok(spots.findIndex(s => s.allies.length) > spots.findIndex(s => !s.allies.length));
});
await test("18.2 allies step: avoid only the picked allies; a Careful Spell pick counts as safe; the caster is an ally in a point area", async () => {
  const A = await area();
  const base = thunder({ mustHit: [], creatures: [...thunder().creatures, friend("a2", 7, 6)] });
  const picked = A.aoeSpots({ ...base, allies: { mode: "pick", avoid: ["a1"] } });
  assert.ok(picked.every(s => !s.allies.includes("a1")) && picked.some(s => s.allies.includes("a2")), "a2 may be hit, a1 not");
  const careful = A.aoeSpots({ ...base, allies: { mode: "avoid", safe: ["a1", "a2"] } });
  assert.ok(careful.some(s => squareHas(s, { x: 6, y: 4 }) && !s.allies.includes("a1")), "a safe ally is not counted");
  const point = A.aoeSpots({ area: SPHERE10, self: false, range: 60, caster: { x: 5, y: 5, width: 1, height: 1 }, speed: 0, creatures: [goblin("g", 6, 5)], mustHit: [], you: "any", allies: { mode: "avoid" } });
  assert.ok(point.length > 0 && point.every(s => !squareHas(s, { x: 5, y: 5 })), "the caster stays out of its own Sphere");
});
await test("18.2 speed: 40x40 squares, 12 creatures, Burning Hands and Shatter each under 100 ms (B65 review)", async () => {
  const A = await area();
  const creatures = Array.from({ length: 12 }, (_, i) => (i % 4 === 3 ? friend : goblin)(`c${i}`, 15 + (i % 4) * 3, 15 + Math.floor(i / 4) * 3));
  const common = { caster: { x: 20, y: 25, width: 1, height: 1 }, speed: 30, creatures, mustHit: [], you: "any", allies: { mode: "max" }, bounds: { width: 40, height: 40 } };
  for (const [name, o] of [["Burning Hands", { area: { type: "cone", size: 15 }, self: true }], ["Shatter", { area: SPHERE10, self: false, range: 60 }]]) {
    A.aoeSpots({ ...common, ...o }); // warm up
    const t0 = performance.now();
    const spots = A.aoeSpots({ ...common, ...o });
    const ms = performance.now() - t0;
    console.log(`     ${name}: ${ms.toFixed(1)} ms, ${spots.length} spots`);
    assert.ok(spots.length > 0, `${name} finds spots`);
    assert.ok(ms < 100, `${name}: ${ms.toFixed(1)} ms`);
  }
});
await test("18.2 Careful Spell row: only a creature with Careful Spell gets it", () => {
  const sorc = GT.allyChoices(mk({ features: ["Careful Spell"] }), { save: true });
  assert.deepEqual(sorc.map(c => c.label), ["Avoid all allies", "Pick allies to avoid", "Max damage", "Careful Spell"]);
  assert.deepEqual(GT.allyChoices(mk(), { save: true }).map(c => c.label), ["Avoid all allies", "Pick allies to avoid", "Max damage"]);
  assert.equal(GT.allyChoices(mk({ features: ["Careful Spell"] }), { save: false }).length, 3, "saving throw spells only");
  // From a real actor: the pack feat is named "Careful Spell" (classes24/sorcerer/metamagic-options/careful-spell.yml:2).
  const burning = spellItem("Burning Hands", 1, { target: { template: { type: "cone", size: 15 } }, range: { units: "self" }, activities: [act({ type: "save", damage: { parts: [{}] } })] });
  const who = feats => GT.summarise({ type: "character", statuses: new Set(), effects: [], items: [burning, ...feats.map(name => ({ name, type: "feat", system: {} }))] }, {});
  for (const [feats, n] of [[["Careful Spell"], 4], [[], 3]]) { const sum = who(feats); assert.equal(GT.allyChoices(sum, sum.spells[0]).length, n, `${feats}`); }
});
await test("18.2 thrown flask: Alchemist's Fire is in With what, replaces one attack, 20 ft", () => {
  const uses = GC.attackUses([{ id: "af", name: "Alchemist's Fire", type: "consumable", system: { quantity: 1, activities: [] } }, { id: "p", name: "Potion of Healing", type: "consumable", system: { quantity: 1, activities: [] } }], { character: true });
  assert.deepEqual(uses.map(u => [u.name, u.line2]), [["Alchemist's Fire", "replaces one attack, 20 ft"]]);
});
await test("18.2 chosen creatures: Sleep skips the Allies step unless the setting is on; line 2 says you choose", () => {
  const actor = { type: "character", statuses: new Set(), effects: [], items: [spellItem("Sleep", 1, { target: { template: { type: "sphere", size: 5, units: "ft" }, affects: { choice: true } }, range: { value: 60, units: "ft" }, activities: [act({ type: "save" })] })] };
  // Real pack data: Sleep has target.affects.choice false; "creatures of your choice" is only in the text (sleep.yml:5).
  const text = { ...actor, items: [spellItem("Sleep", 1, { description: { value: "<p>Each creature of your choice in a 5-foot-radius Sphere</p>" }, target: { template: { type: "sphere", size: 5 }, affects: { choice: false } }, activities: [act({ type: "save" })] })] };
  const fromText = GT.summarise(text, {});
  assert.ok(GT.level3("control", "aoe", fromText)[0].line2.includes("You choose who is affected"), "from the text");
  assert.deepEqual(GT.stepsFor("control", "aoe", fromText.spells[0], fromText).map(s => s.id), ["mustHit", "you", "spots", "path", "rest"], "the text alone skips the Allies step");
  const plain = GT.summarise({ ...actor, items: [spellItem("Faerie Fire", 1, { description: { value: "<p>Each object in a 20-foot Cube is outlined</p>" }, target: { template: { type: "cube", size: 20 }, affects: { choice: false } }, activities: [act({ type: "save" })] })] }, {});
  assert.ok(!GT.level3("debuff", "aoe", plain)[0].line2.includes("You choose"), GT.level3("debuff", "aoe", plain)[0].line2);
  assert.ok(GT.stepsFor("debuff", "aoe", plain.spells[0], plain).some(s => s.id === "allies"), "an area that hits everyone keeps the Allies step");
  const off = GT.summarise(actor, {});
  const sleep = off.spells[0];
  assert.deepEqual(sleep.tags, ["control"]);
  assert.deepEqual(sleep.area, { type: "sphere", size: 5, width: null, self: false, range: 60 });
  assert.deepEqual(GT.stepsFor("control", "aoe", sleep, off).map(s => s.id), ["mustHit", "you", "spots", "path", "rest"]);
  const row = GT.level3("control", "aoe", off)[0];
  assert.equal(row.name, "Sleep");
  assert.ok(row.line2.includes("You choose who is affected"), row.line2);
  const on = GT.summarise(actor, { choiceAllies: true });
  assert.deepEqual(GT.stepsFor("control", "aoe", on.spells[0], on).map(s => s.id), ["mustHit", "you", "allies", "spots", "path", "rest"]);
});
await test("18.2, 18.4 Control, Debuff and Buff spells are tagged; their AoE asks the 5 steps, single the Spell damage steps", () => {
  const actor = { type: "character", statuses: new Set(), effects: [], items: [
    spellItem("Hold Person", 2, { activities: [act({ type: "save" })] }), spellItem("Bane", 1, { target: { affects: { count: 3 } }, activities: [act({ type: "save" })] }),
    spellItem("Bless", 1, { target: { affects: { count: 3 } }, activities: [act()] }), spellItem("Faerie Fire", 1, { target: { template: { type: "cube", size: 20, units: "ft" } }, range: { value: 60, units: "ft" }, activities: [act({ type: "save" })] }),
    spellItem("Mage Hand", 0, { activities: [act()] })
  ] };
  const s = GT.summarise(actor, {});
  const tags = Object.fromEntries(s.spells.map(x => [x.name, x.tags]));
  assert.deepEqual([tags["Hold Person"], tags.Bane, tags.Bless, tags["Faerie Fire"], tags["Mage Hand"]], [["control"], ["debuff"], ["buff"], ["debuff"], []]);
  const goals = allGoals(GT.goalTree(s)).map(g => g.id);
  for (const id of ["control", "debuff", "buff"]) assert.ok(goals.includes(id), `${id} in ${goals}`);
  assert.deepEqual(GT.level2("buff", s).map(c => c.id), ["multiple"]);
  assert.deepEqual(GT.stepsFor("debuff", "aoe", s.spells.find(x => x.name === "Faerie Fire"), s).map(x => x.id), ["mustHit", "you", "allies", "spots", "path", "rest"]);
  for (const g of ["control", "debuff", "buff"]) assert.deepEqual(GT.stepsFor(g, "single").map(x => x.id), ["targets", "range", "movement", "rest"], g);
});
await test("18.2 healing no AoE: Prayer of Healing (10 minutes) is never a turn choice", () => {
  const actor = { type: "character", statuses: new Set(), effects: [], items: [
    spellItem("Cure Wounds", 1, { activities: [act({ type: "heal" })] }), spellItem("Healing Word", 1, { activities: [act({ type: "heal", activation: { type: "bonus" } })] }),
    spellItem("Prayer of Healing", 2, { target: { affects: { count: 5 } }, activities: [act({ type: "heal", activation: { type: "minute", value: 10 } })] })
  ] };
  const s = GT.summarise(actor, {});
  assert.deepEqual(GT.level2("healing", s).map(c => c.label), ["Single target"]);
  assert.ok(!GT.level3("healing", "multiple", s).some(r => r.name === "Prayer of Healing"));
});
await test("18.4 Stabilize only at 0 HP", () => {
  const sources = [spellOf("A", 1, { tags: ["healing"] }), spellOf("B", 2, { tags: ["healing"], scopes: ["multiple"] }), spellOf("C", 2, { tags: ["healing"], scopes: ["aoe"] })];
  assert.deepEqual(GT.level2("healing", mk({ spells: sources, downAlly: false })).map(c => c.label), ["Single target", "Multiple target", "AoE"]);
  assert.deepEqual(GT.level2("healing", mk({ spells: sources, downAlly: true })).map(c => c.label), ["Single target", "Multiple target", "AoE", "Stabilize"]);
});
await test("18.4 an ally at 0 HP is read from the scene (summaryFor); above 0 HP is not", async () => {
  const GS = await import("../scripts/goal-scene.mjs");
  const keep = { combat: game.combat };
  const read = hp => {
    const me = makeToken({ id: "dme", x: 0, y: 0 }), friend = makeToken({ id: "dfriend", x: 100, y: 0 });
    friend.actor.system.attributes.hp = { value: hp, max: 10 };
    me.parent = friend.parent = { id: "s1", tokens: [me, friend], regions: [] };
    game.combat = { id: "c9", started: true, scene: null, combatants: [{ tokenId: "dme" }, { tokenId: "dfriend" }] };
    return GS.summaryFor(me);
  };
  try {
    assert.equal(read(0).downAlly, true, "ally at 0 HP");
    assert.equal(read(3).downAlly, false, "ally at 3 HP");
  } finally { game.combat = keep.combat; }
});
await test("18.4 martial healing: Healer feat, Potion of Healing, Second Wind; Stabilize has the Healer's Kit and first aid", () => {
  const actor = { type: "character", statuses: new Set(), effects: [], items: [
    { name: "Healer", type: "feat", system: {} }, { name: "Second Wind", type: "feat", system: {} },
    { name: "Healer's Kit", type: "consumable", system: { quantity: 1, uses: { max: "10", spent: 0 }, activities: [] } },
    { name: "Potion of Healing", type: "consumable", system: { quantity: 1, type: { value: "potion" }, activities: [act({ type: "heal", activation: { type: "bonus" } })] } }
  ] };
  const s = GT.summarise(actor, { downAlly: true });
  const single = GT.level3("healing", "single", s);
  assert.deepEqual(single.map(r => r.name).sort(), ["Battle Medic", "Potion of Healing", "Second Wind"]);
  assert.equal(single.find(r => r.name === "Potion of Healing").line2, "Bonus Action, 1 left");
  assert.ok(single.find(r => r.name === "Second Wind").line2.includes("self"), single.find(r => r.name === "Second Wind").line2);
  const stab = GT.level3("healing", "stabilize", s).map(r => r.name);
  assert.deepEqual(stab.sort(), ["First aid", "Healer's Kit"]);
  assert.ok(allGoals(GT.goalTree(GT.summarise({ type: "character", statuses: new Set(), effects: [], items: [] }, { downAlly: true }))).some(g => g.id === "healing"), "an ally at 0 HP: anyone can give first aid");
});
await test("18.2 AoE card: one step after the other; a new pick drops the chosen spot", async () => {
  const A = await import("../scripts/aoe.mjs");
  const ids = ["mustHit", "you", "allies", "spots", "path", "rest"];
  const a = A.freshAoe();
  assert.equal(A.stepNow(a, ids), "mustHit");
  A.aoePick(a, "must", "g1"); A.aoePick(a, "must", "g2"); A.aoePick(a, "must", "g1");
  assert.equal(A.stepNow(a, ids), "mustHit", "picking does not move on");
  A.aoePick(a, "ok");
  assert.deepEqual(a.must, ["g2"]);
  assert.equal(A.stepNow(a, ids), "you");
  A.aoePick(a, "you", "safe");
  assert.equal(A.stepNow(a, ids), "allies");
  assert.equal(A.stepNow(a, ids.filter(x => x !== "allies")), "spots", "no Allies step: straight to the spots");
  A.aoePick(a, "allies", "pick"); A.aoePick(a, "ally", "a1");
  assert.equal(A.stepNow(a, ids), "allies", "the picks need Done");
  A.aoePick(a, "ok");
  assert.deepEqual([a.allies, a.avoid, A.stepNow(a, ids)], ["pick", ["a1"], "spots"]);
  A.aoePick(a, "spot", "2");
  assert.equal(a.spot, 2);
  A.aoePick(a, "you", "any");
  assert.equal(a.spot, null);
  const c = A.freshAoe(); c.must = []; c.you = "any";
  A.aoePick(c, "allies", "careful"); A.aoePick(c, "ally", "a1"); A.aoePick(c, "ok");
  assert.deepEqual([c.safe, c.allies, A.stepNow(c, ids)], [["a1"], null, "allies"], "Careful Spell protects, then the Allies choice is still asked");
});
// B78 installed run 213/1 (M13): Allow sets the override first and saves the card after a server round trip.
await test("self-test 'Card: Ask to allow' waits for the card, not only for the override", async () => {
  const { cardSteps } = await import("../scripts/selftest-bar.mjs");
  const ft = makeToken({ id: "allowft", x: 0, y: 0 }); docs.set(ft.uuid, ft);
  const steps = {};
  const t = { step: (name, fn) => { steps[name] = fn; }, ok: (v, m) => assert.ok(v, m), equal: (a, b, m) => assert.equal(a, b, m) };
  const until = async (fn, message) => {
    for (let i = 0; i < 100; i++) { if (fn()) return; await settle(1); }
    throw new Error(typeof message === "function" ? message() : message);
  };
  const cardButton = async (_t, card, action) => {
    if (action === "fp-allow-no") { card.content += "GM: refused"; return; }
    await ft.setFlag("flight-plan", "override", { allow: true, combat: game.combat.id });
    settle(3).then(() => { card.content += "GM: allowed"; }); // the card is saved a few turns later
  };
  const create = ChatMessage.create;
  ChatMessage.create = async d => ({ id: "allow" + chat.push(d), content: d.content ?? "" });
  try {
    await cardSteps(t, { ft, fresh: async () => {}, until, cardButton });
    await steps["Card: Ask to allow, Refuse and Allow"]();
  } finally { ChatMessage.create = create; }
});

// Installed 0.29.0 217/1: with "GM can propose paths" on, Apply on the player-owned fighter wrote only a suggestion.
await test("B60 installed fix: the AoE bar step turns GM suggestions off, as every step that applies and reads the plan", async () => {
  const { readFileSync } = await import("node:fs");
  const src = ["selftest-bar.mjs", "selftest-goals.mjs", "selftest-goals-hinder.mjs", "selftest-goals-allies.mjs", "selftest-goals-views.mjs", "selftest-familiar-view.mjs"]
    .map(f => readFileSync(new URL(`../scripts/${f}`, import.meta.url), "utf8")).join("\n");
  const steps = src.split(/\n(?= {2}await (?:h\.)?layoutStep\()/).slice(1).map(b => b.slice(0, b.search(/\n {2}\}(?:, \{[^\n]*\})?\);/) + 40));
  const applies = steps.filter(b => /h\.apply\(\)|await apply\(\)|press\(t, "apply"\)/.test(b) && /getPlan\(/.test(b));
  assert.ok(applies.some(b => b.includes('layoutStep("AoE: Burning Hands')), "the AoE step is one of them");
  // B59: one step tests the suggestion itself, so it turns suggestions ON; every other one turns them off.
  const mine = applies.filter(b => b.includes('layoutStep("Avoid row: a GM suggestion keeps'));
  assert.equal(mine.length, 1, "the suggestion step is one of them");
  assert.match(mine[0], /\}, \{ proposals: true \}\);/, "and it turns GM suggestions on");
  for (const b of applies.filter(x => !mine.includes(x))) assert.match(b, /\}, \{ proposals: false \}\);/, b.split("\n")[0]);
});

/* ---- 05b 18.3 Hinder enemies (B75) ---- */
const sq = (x, y, extra = {}) => ({ x, y, width: 1, height: 1, ...extra });
const has = (cells, c) => cells.some(a => a.x === c.x && a.y === c.y);
const SPIKES = { name: "Spike Growth", squares: [8, 9].flatMap(x => [3, 4, 5, 6, 7].map(y => ({ x, y }))) };

await test("18.3 grapple size: a Medium fighter can grab a Small and a Large enemy within 5 ft, not a Huge one, a far one or an ally", async () => {
  const H = await hinder();
  const you = sq(5, 5, { size: "med" });
  const creatures = [
    sq(6, 5, { id: "goblin", side: "enemy", size: "sm" }),
    { id: "ogre", side: "enemy", size: "lg", x: 3, y: 4, width: 2, height: 2 },
    { id: "giant", side: "enemy", size: "huge", x: 4, y: 2, width: 3, height: 3 },
    sq(9, 5, { id: "far", side: "enemy", size: "sm" }),
    sq(5, 6, { id: "friend", side: "ally", size: "med" })
  ];
  assert.deepEqual(H.grappleTargets(you, creatures).map(c => c.id), ["goblin", "ogre"]);
});
await test("18.3 drag cost: dragging 10 ft takes 20 ft of movement; with no extra cost it takes 10", async () => {
  const H = await hinder();
  assert.equal(H.dragCost(10), 20);
  assert.equal(H.dragCost(10, 0), 10);
});
await test("18.3 drag spot hazard: the best spot pulls the goblin through Spike Growth while you stay out, with the DM call note", async () => {
  const H = await hinder();
  const spots = H.dragSpots({ you: sq(5, 5), target: sq(6, 5), speed: 30, extra: 1, hazards: [SPIKES] });
  const best = spots[0];
  assert.ok(best.dragged.some(c => has(SPIKES.squares, c)), `the goblin's path crosses: ${JSON.stringify(best.dragged)}`);
  assert.ok(!best.path.some(c => has(SPIKES.squares, c)), `you stay out: ${JSON.stringify(best.path)}`);
  assert.equal(best.hazard, "Spike Growth");
  assert.equal(best.note, "DM call: Spike Growth damage");
  assert.equal(best.cost, best.feet * 2);
  assert.ok(best.cost <= 30, `within movement: ${best.cost}`);
  assert.deepEqual(best.stand, best.path.at(-1));
  assert.equal(best.path.length, best.dragged.length);
  assert.deepEqual(best.dragged.at(-1), { x: best.stand.x + best.side.dx, y: best.stand.y + best.side.dy }, "it stays beside you");
  assert.ok(Math.max(Math.abs(best.side.dx), Math.abs(best.side.dy)) === 1);
  const none = H.dragSpots({ you: sq(5, 5), target: sq(6, 5), speed: 30, extra: 1, hazards: [] });
  assert.ok(none.length > 0 && none.every(s => s.hazard === null && s.note === null), `no hazard, no note: ${none.length}`);
  assert.deepEqual(H.dragSpots({ you: sq(5, 5), target: sq(6, 5), speed: 5, extra: 1, hazards: [SPIKES] }), [], "5 ft of movement cannot drag a square (10 ft)");
});
await test("18.3 drag spots: with no hazard an edge comes first, and walls stop both of you", async () => {
  const H = await hinder();
  const drop = c => (c.y <= 3 ? 20 : 0);
  const best = H.dragSpots({ you: sq(5, 5), target: sq(6, 5), speed: 30, extra: 1, ledge: drop })[0];
  assert.equal(best.drop, 20);
  assert.ok(best.path.every(c => !drop(c)), "you stay on the high ground");
  const walled = H.dragSpots({ you: sq(5, 5), target: sq(6, 5), speed: 30, extra: 1, blocked: (a, b) => b.x >= 8 || a.x >= 8 });
  assert.ok(walled.length > 0 && walled.every(s => [...s.path, ...s.dragged].every(c => c.x < 8)), `nobody crosses the wall: ${walled.length}`);
  const ally = sq(6, 3, { id: "a", name: "Cleric" });
  const away = H.dragSpots({ you: sq(5, 5), target: sq(6, 5), speed: 30, extra: 1, allies: [ally] })[0];
  const far = c => Math.max(Math.abs(c.x - ally.x), Math.abs(c.y - ally.y));
  assert.ok(away && far(away.dragged.at(-1)) > far({ x: 6, y: 5 }), `dragged away from your ally: ${JSON.stringify(away)}`);
});
await test("18.3 shove ledge: the first push spot is over the ledge: falls 20 ft, 2d6, Prone", async () => {
  const H = await hinder();
  const drop = c => (c.x >= 7 ? 20 : 0);
  const spots = H.shoveSpots({ you: sq(5, 5), target: sq(6, 5), speed: 30, ledge: drop });
  assert.equal(spots[0].drop, 20);
  assert.ok(spots[0].to.x >= 7, JSON.stringify(spots[0]));
  assert.equal(spots[0].line2, "falls 20 ft, 2d6, Prone");
  assert.deepEqual({ dx: spots[0].to.x - 6, dy: spots[0].to.y - 5 }, { dx: Math.sign(6 - spots[0].stand.x), dy: Math.sign(5 - spots[0].stand.y) }, "5 ft straight away from where you stand");
  assert.ok(Math.max(Math.abs(spots[0].stand.x - 6), Math.abs(spots[0].stand.y - 5)) === 1, "you stand next to it");
});
await test("18.3 shove: into a hazard comes next, then away from an ally; a wall behind it leaves that push out", async () => {
  const H = await hinder();
  const into = H.shoveSpots({ you: sq(5, 5), target: sq(7, 5), speed: 30, hazards: [SPIKES] })[0];
  assert.ok(has(SPIKES.squares, into.to), JSON.stringify(into));
  assert.equal(into.line2, "into Spike Growth");
  const ally = sq(6, 4, { id: "a", name: "Cleric" });
  const away = H.shoveSpots({ you: sq(5, 5), target: sq(6, 5), speed: 30, allies: [ally] })[0];
  assert.ok(Math.max(Math.abs(away.to.x - 6), Math.abs(away.to.y - 4)) === 2, `farther from the ally: ${JSON.stringify(away)}`);
  assert.equal(away.line2, "away from Cleric");
  const walled = H.shoveSpots({ you: sq(5, 5), target: sq(6, 5), speed: 30, blocked: (a, b) => b.x >= 7 });
  assert.ok(walled.length && walled.every(s => s.to.x < 7), "no push through a wall");
});
await test("18.3 OA can be a Shove: shown when the enemy's path beside you passes a ledge, not without one", async () => {
  const H = await hinder();
  const walk = { you: sq(5, 5), path: [{ x: 6, y: 5 }, { x: 6, y: 4 }, { x: 6, y: 2 }] };
  assert.equal(H.oaNote({ ...walk, ledge: c => (c.x >= 7 ? 20 : 0) }), "Your Opportunity Attack can be a Shove");
  assert.equal(H.oaNote({ ...walk, ledge: () => 0 }), null);
  assert.equal(H.oaNote({ ...walk, ledge: c => (c.y <= 0 ? 20 : 0) }), null, "a ledge only far from your reach");
});
await test("18.3 grapple and shove: level 2 choices and their steps", () => {
  const fighter = mk();
  assert.deepEqual(GT.level2("grapple", fighter).map(c => [c.label, c.line2]), [["Unarmed Strike", "One of your attacks, a free hand"]]);
  assert.deepEqual(GT.level2("grapple", mk({ grappleAttacks: ["Tentacle"] })).map(c => c.label), ["Unarmed Strike", "Tentacle"]);
  assert.deepEqual(GT.level2("shove", fighter).map(c => c.label), ["Push 5 ft", "Knock Prone"]);
  assert.deepEqual(GT.stepsFor("grapple", "unarmed").map(s => s.label), ["Who", "The path", "And after"]);
  assert.deepEqual(GT.stepsFor("shove", "push").map(s => s.label), ["Who", "Spots, best first", "The path", "And after"]);
  assert.deepEqual(GT.stepsFor("shove", "prone").map(s => s.label), ["Who", "The path", "And after"]);
  const monster = GT.summarise({ type: "npc", statuses: new Set(), effects: [], items: [
    { name: "Tentacle", type: "feat", system: { description: { value: "<p>Hit: 8 damage, and the target has the Grappled condition (escape DC 14).</p>" }, activities: [{ type: "attack" }] } },
    { name: "Bite", type: "weapon", system: { equipped: true, description: { value: "<p>Hit: 4 Piercing damage.</p>" }, activities: [{ type: "attack" }] } }
  ] }, {});
  assert.deepEqual(monster.grappleAttacks, ["Tentacle"]);
});
await test("18.3 illusion level 2: a wizard with Minor Illusion, Silent Image and Disguise Self sees 5 rows with their spells", () => {
  const ill = name => spellOf(name, name === "Minor Illusion" ? 0 : 1, { tags: ["illusion"], concentration: name === "Silent Image" });
  const wiz = mk({ spells: [ill("Minor Illusion"), ill("Silent Image"), ill("Disguise Self")] });
  assert.deepEqual(GT.level2("illusion", wiz).map(c => c.label), ["Block their sight", "Lure or distract", "Deceive", "Frighten or entrance", "Intimidate"]);
  const names = id => GT.level3("illusion", id, wiz).map(r => r.name);
  assert.deepEqual(names("deceive"), ["Disguise Self"]);
  assert.deepEqual(names("block"), ["Minor Illusion", "Silent Image"]);
  assert.deepEqual(names("lure"), ["Minor Illusion", "Silent Image"]);
  assert.deepEqual(names("frighten"), ["Minor Illusion", "Silent Image"]);
  assert.deepEqual(names("intimidate"), ["Minor Illusion", "Silent Image"]);
  const line = (id, name) => GT.level3("illusion", id, wiz).find(r => r.name === name).line2;
  assert.ok(line("frighten", "Minor Illusion").includes("a sound, such as a roar"), line("frighten", "Minor Illusion"));
  assert.ok(line("frighten", "Silent Image").includes("an image of a creature"), line("frighten", "Silent Image"));
  assert.ok(line("frighten", "Silent Image").includes("the DM decides"), line("frighten", "Silent Image"));
  assert.ok(line("block", "Minor Illusion").includes("an object, 5-foot Cube"), line("block", "Minor Illusion"));
  assert.ok(line("intimidate", "Silent Image").includes("then Influence"), line("intimidate", "Silent Image"));
  assert.deepEqual(GT.stepsFor("illusion", "deceive").map(s => s.label), ["Where it goes", "Rest of turn"]);
  const one = mk({ spells: [ill("Silent Image")] });
  assert.deepEqual(GT.level2("illusion", one).map(c => c.id), ["block", "lure", "frighten", "intimidate"], "no Disguise Self, no Deceive");
  assert.ok(GT.level2("illusion", mk({ spells: [spellOf("Phantasmal Force", 2, { tags: ["illusion"] })] })).map(c => c.id).join() === "frighten");
});
await test("18.3 the Illusion goal is only for those spells: Blur or Invisibility alone does not show it", () => {
  const shows = s => GT.goalTree(s).groups.flatMap(g => g.goals.map(x => x.id)).includes("illusion");
  assert.equal(shows(mk({ spells: [spellOf("Blur", 2, { tags: ["illusion", "buff"] })] })), false);
  assert.equal(shows(mk({ spells: [spellOf("Minor Illusion", 0, { tags: ["illusion"] })] })), true);
});

