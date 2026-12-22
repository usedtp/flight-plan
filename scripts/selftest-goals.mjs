/*
 * Flight Plan self-test, goal steps: Goals with lit squares, the goal tree and its cards, hazards (Away), Explore and Influence, the Allies step setting.
 * Run by goalSteps (selftest-goal-steps.mjs) with `g`, the shared goal context. Split from selftest-bar.mjs (FP-6).
 */
import { MODULE_ID } from "./movement-log.mjs";
import { session, stopPlanning } from "./planner.mjs";
import { getPlan, savePlan } from "./plan.mjs";
import { tokenDistance } from "./tokens.mjs";
import { targetsFor, usesFor } from "./goals.mjs";
import { goalTree, level2, level3 } from "./goal-tree.mjs";
import { summaryFor } from "./goal-scene.mjs";
import { awayInfo } from "./away.mjs";
import { onUrgeMessage, urgeWait } from "./explore.mjs";
import { setMaster } from "./selftest-master.mjs";

export async function goalPickSteps(t, h, g) {
  const { BAR, SQ, cardButton, cardWith, cleanStep, clickMap, feat, fighter, ft, goblin, gt, lastWith, place, press, shown, state, until, wallAt, pressKey, key, lit, keys, shadeAt, around, equip, useId, carried, treeNow, idsIn, get } = g;

  await cleanStep("Goals: With lists melee weapons and touch spells for Get next to, ranged ones for Get in range; unequipped and area spells left out", async () => {
    // The fighter keeps the Shocking Grasp an earlier step gave it (selftest-reactions.mjs, Hide steps): a touch spell, so it counts.
    const before = { next: usesFor(ft, "next").map(u => u.name), range: usesFor(ft, "range").map(u => u.name) };
    const made = [...await equip(fighter, ["Longsword", "Longbow"]), ...await equip(fighter, ["Dagger"], false), ...await t.items(fighter, "dnd5e.spells24", ["Fire Bolt", "Cure Wounds", "Fireball"])];
    const ours = u => made.some(i => i.id === u.id);
    try {
      t.equal(usesFor(ft, "next").filter(ours).map(u => u.name).join(", "), "Longsword", `Get next to: Cure Wounds deals no damage (05 22.1) (items: ${carried()})`);
      t.equal(usesFor(ft, "range").filter(ours).map(u => u.name).join(", "), "Longbow, Fire Bolt", `Get in range (items: ${carried()})`);
      t.equal(usesFor(ft, "next").filter(u => !ours(u)).map(u => u.name).join(", "), before.next.join(", "), "what the fighter already had is unchanged");
      const kinds = usesFor(ft, "next").map(u => u.kind);
      t.equal(kinds.join(","), [...kinds.filter(k => k === "weapon"), ...kinds.filter(k => k === "spell")].join(","), `weapons before spells: ${usesFor(ft, "next").map(u => u.name)}`);
      t.equal(useId("Longbow")?.normal, 150, "Longbow normal range from the live item");
      t.equal(useId("Longbow")?.long, 600, "Longbow long range");
    } finally { for (const i of made) await i.delete(); }
    t.equal(`${usesFor(ft, "next").map(u => u.name)}|${usesFor(ft, "range").map(u => u.name)}`, `${before.next}|${before.range}`, `cleaned up (items: ${carried()})`);
  });

  await cleanStep("Goals: Get next to lights exactly the squares within reach of the goblin; a Glaive reaches 10 ft; Dash widens it", async () => {
    const made = await equip(fighter, ["Longsword", "Glaive"]);
    try {
      await place(gt, 6, 5);
      const sword = useId("Longsword");
      const near = lit("next", { use: sword, target: gt });
      t.equal(keys(near), around(6, 5), "the 8 squares around the goblin");
      // Straight to (7,5) runs through the goblin (Difficult Terrain in dnd5e, 35 ft): it is lit by going round it.
      t.ok(near.find(s => key(s) === "7,5")?.via, `(7,5) reached round the goblin: ${JSON.stringify(near.find(s => key(s) === "7,5"))}`);
      t.ok(!near.find(s => key(s) === "5,5")?.via, "(5,5) straight, no corner");
      for (const s of near) t.equal(tokenDistance(ft, gt, { posA: { x: s.x, y: s.y, elevation: 0 } }), 5, `5 ft from the goblin at ${key(s)}`);
      t.equal(shadeAt(near, 4, 5), "none", "10 ft away is not lit");
      const glaive = useId("Glaive");
      t.equal(glaive?.reach, 10, "Glaive reach from the live item");
      const far = lit("next", { use: glaive, target: gt });
      t.equal(far.length, 19, `Glaive: within 10 ft and within 30 ft of movement: ${keys(far)}`);
      t.equal(shadeAt(far, 8, 5), "none", "column 8 is 35 ft away: not lit");
      await place(gt, 9, 5);
      t.equal(lit("next", { use: sword, target: gt }).length, 0, "goblin at column 9: nothing within 30 ft");
      t.equal(keys(lit("next", { use: sword, target: gt, dash: true })), around(9, 5), "with Dash: the 8 squares around it");
    } finally { for (const i of made) await i.delete(); }
  });

  await cleanStep("Goals: Get in range shades long range and an enemy within 5 ft amber; Sharpshooter makes them green", async () => {
    const made = await equip(fighter, ["Sling"]);
    try {
      const sling = useId("Sling");
      t.equal(`${sling?.normal}/${sling?.long}`, "30/120", "Sling range from the live item");
      await place(gt, 12, 5);
      let l = lit("range", { use: sling, target: gt });
      t.equal(shadeAt(l, 7, 5), "green", `25 ft from the goblin: ${JSON.stringify(l.find(s => key(s) === "7,5"))}`);
      t.equal(shadeAt(l, 2, 5), "amber", "50 ft: long range");
      t.equal(l.find(s => key(s) === "2,5")?.why, "long range: Disadvantage", "why");
      await place(gt, 8, 5);
      l = lit("range", { use: sling, target: gt });
      t.equal(shadeAt(l, 7, 5), "amber", "next to the goblin");
      t.equal(l.find(s => key(s) === "7,5")?.why, "an enemy within 5 ft: Disadvantage", "why");
      t.equal(shadeAt(l, 5, 5), "green", "15 ft away");
      made.push(await feat(fighter, "Sharpshooter Training"));
      t.equal(shadeAt(lit("range", { use: sling, target: gt }), 7, 5), "amber", "a feat with another name changes nothing");
      made.push(await feat(fighter, "Sharpshooter"));
      t.equal(shadeAt(lit("range", { use: sling, target: gt }), 7, 5), "green", "Sharpshooter: no Disadvantage within 5 ft");
    } finally { for (const i of made) await i.delete(); }
  });

  await cleanStep("Goals: a spell needs a clear shot; Hide lights the squares out of the goblin's sight", async () => {
    const made = await t.items(fighter, "dnd5e.spells24", ["Fire Bolt"]);
    const wall = await wallAt(7, 4, 7, 7);
    try {
      await place(gt, 8, 5);
      const bolt = usesFor(ft, "range").find(u => u.name === "Fire Bolt");
      const l = lit("range", { use: bolt, target: gt });
      t.equal(shadeAt(l, 6, 5), "none", "behind the wall: no clear path");
      t.equal(shadeAt(l, 6, 8), "green", "below the wall's end: clear");
      // GM view: every enemy counts.
      const hide = lit("hide", { gm: true });
      t.equal(shadeAt(hide, 6, 5), "lit", "behind the wall: out of sight");
      t.equal(shadeAt(hide, 6, 8), "none", "in the open: seen");
      // Player view (17g.2): only enemies the player can see. From (1,5) the wall hides the goblin (the fighter is
      // selected, so the canvas shows what it sees): the goblin is not counted, so (6,8) is lit for the player.
      await until(() => gt.object?.isVisible === false, () => `goblin unseen from (1,5): isVisible ${gt.object?.isVisible}`);
      t.equal(shadeAt(lit("hide", { gm: false }), 6, 8), "lit", "player: an enemy they cannot see is not counted");
    } finally { await wall.delete(); for (const i of made) await i.delete(); }
  });

  await cleanStep("Goals: Break away lights squares out of reach; the player assumes 5 ft, the GM uses the Glaive's 10 ft", async () => {
    const [glaive] = await equip(goblin, ["Glaive"]);
    try {
      await place(gt, 2, 5);
      const player = lit("away", { gm: false });
      t.equal(shadeAt(player, 1, 4), "none", "next to the goblin");
      t.equal(shadeAt(player, 1, 2), "lit", "15 ft away");
      t.equal(shadeAt(player, 1, 7), "lit", "player: 10 ft away is out of an assumed 5 ft reach");
      t.equal(shadeAt(lit("away", { gm: true }), 1, 7), "none", "GM: 10 ft away is inside the Glaive's reach");
    } finally { await glaive.delete(); }
  });

  await cleanStep("Goals: Protect lists allies only and lights the squares within 5 ft of the ally", async () => {
    const was = { x: h.ally._source.x, y: h.ally._source.y };
    const combat = h.combat;
    const [entry] = await combat.createEmbeddedDocuments("Combatant", [{ tokenId: h.ally.id, sceneId: h.ally.parent.id, actorId: h.ally.actor.id, initiative: 1 }]);
    try {
      t.equal(combat.combatant?.tokenId, ft.id, "still the fighter's turn after adding the ally");
      await place(h.ally, 5, 5);
      t.equal(targetsFor(ft, "protect").map(x => x.name).join(","), "Test Ally", "allies only, the goblin left out");
      t.equal(keys(lit("protect", { target: h.ally })), around(5, 5), "the 8 squares around the ally");
    } finally {
      await entry.delete();
      await place(h.ally, was.x / SQ, was.y / SQ);
    }
    t.ok(!combat.combatants.some(c => c.tokenId === h.ally.id), "ally out of the combat again");
    t.equal(combat.combatant?.tokenId, ft.id, "still the fighter's turn after removing the ally");
    t.equal(`${h.ally._source.x / SQ},${h.ally._source.y / SQ}`, `${was.x / SQ},${was.y / SQ}`, "ally back where it was");
  });

  await cleanStep("Goal tree: the fighter's goals by intent; Prone adds Stand up and drops Drop prone; Grappled adds Escape", async () => {
    const tree = treeNow();
    const order = ["hurt", "hinder", "help", "away", "safe", "somewhere", "explore", "social"];
    t.equal(tree.groups.map(g => g.id).join(","), order.join(","), `groups in order: ${tree.groups.map(g => g.id)}`);
    t.equal(idsIn("hurt")[0], "attack", `Attack first (hurt: ${idsIn("hurt")})`);
    t.equal(idsIn("hinder").slice(0, 2).join(","), "grapple,shove", `hinder: ${idsIn("hinder")}`);
    t.equal(idsIn("somewhere").join(","), "movement", `standing and unmounted: ${idsIn("somewhere")}`);
    t.ok(idsIn("safe").includes("prone") && !idsIn("away").includes("escape"), `Drop prone shown, no Escape: ${idsIn("safe")} / ${idsIn("away")}`);
    t.ok(tree.groups.flatMap(g => g.goals).every(g => g.id && g.label && g.group && !("disabled" in g) && !("grey" in g)), "every goal has id, label, group; none disabled or grey");
    try {
      await fighter.toggleStatusEffect("prone", { active: true });
      await until(() => fighter.statuses.has("prone"), "Prone");
      t.equal(idsIn("somewhere").join(","), "movement,standUp", `Prone: ${idsIn("somewhere")}`);
      t.ok(!idsIn("safe").includes("prone"), `Prone: no Drop prone (${idsIn("safe")})`);
    } finally { await fighter.toggleStatusEffect("prone", { active: false }); }
    await until(() => !fighter.statuses.has("prone"), "no longer Prone");
    try {
      await fighter.toggleStatusEffect("grappled", { active: true });
      await until(() => fighter.statuses.has("grappled"), "Grappled");
      t.ok(idsIn("away").includes("escape"), `Grappled: ${idsIn("away")}`);
    } finally { await fighter.toggleStatusEffect("grappled", { active: false }); }
    await until(() => !fighter.statuses.has("grappled"), "no longer Grappled");
    t.ok(!idsIn("away").includes("escape"), `after: ${idsIn("away")}`);
  });

  await cleanStep("Goal tree: spells and a Potion of Healing from the pack read into their goals, Fireball (level 3) included", async () => {
    const carriedBefore = carried();
    const made = [...await t.items(fighter, "dnd5e.spells24", ["Fire Bolt", "Cure Wounds", "Burning Hands", "Fireball"]), ...await t.items(fighter, "dnd5e.equipment24", ["Potion of Healing"])];
    for (const i of made.filter(x => x.type === "spell")) await i.update({ "system.prepared": 1 });
    try {
      const sum = summaryFor(ft);
      const spell = n => sum.spells.find(x => x.name === n);
      t.equal(`${spell("Fire Bolt")?.tags}|${spell("Fire Bolt")?.scopes}`, "damage|single", `Fire Bolt: ${JSON.stringify(spell("Fire Bolt"))}`);
      t.equal(String(spell("Cure Wounds")?.tags), "healing", `Cure Wounds: ${JSON.stringify(spell("Cure Wounds"))}`);
      t.equal(`${spell("Burning Hands")?.tags}|${spell("Burning Hands")?.scopes}`, "damage|aoe", `Burning Hands: ${JSON.stringify(spell("Burning Hands"))}`);
      const potion = sum.items.find(x => x.name === "Potion of Healing");
      t.ok(potion && potion.tags.includes("healing") && potion.action === "Bonus Action" && potion.quantity >= 1, `Potion of Healing: ${JSON.stringify(potion)}`);
      t.ok(idsIn("hurt").includes("spellDamage") && idsIn("help").includes("healing"), `Spell damage and Healing shown: ${idsIn("hurt")} / ${idsIn("help")}`);
      const aoe = level3("spellDamage", "aoe", sum).map(r => r.name);
      t.ok(aoe.includes("Burning Hands") && aoe.includes("Fireball"), `AoE rows (spells of every level since 0.48.2): ${aoe}`);
      const heal = level3("healing", "single", sum);
      t.ok(heal.some(r => r.name === "Cure Wounds" && r.when === "Action") && heal.some(r => r.name === "Potion of Healing" && r.item && /^Bonus Action, \d+ left$/.test(r.line2)), `Healing rows: ${JSON.stringify(heal)}`);
      t.equal(level2("spellDamage", sum).map(c => c.id).join(","), "single,aoe", `Spell damage level 2: ${level2("spellDamage", sum).map(c => c.id)}`);
    } finally { for (const i of made) await i.delete(); }
    t.equal(carried(), carriedBefore, "the fighter carries what it did before the step");
  });

  await cleanStep("Goal tree: class abilities reach the goals: dnd5e's own Stunning Strike, and a Trip Attack maneuver, under Control", async () => {
    const carriedBefore = carried();
    // dnd5e's 2024 compendiums only (0.50.3): searching every compendium took the 2014 Stunning Strike first.
    const stun = (await t.find2024("Item", "Stunning Strike"))?.toObject() ?? null;
    const data = [stun ?? { name: "Stunning Strike", type: "feat" }, { name: "Maneuver: Trip Attack", type: "feat" }];
    const made = await fighter.createEmbeddedDocuments("Item", data);
    try {
      const sum = summaryFor(ft);
      const rows = level2("control", sum).flatMap(c => level3("control", c.id, sum)).map(r => r.name);
      t.ok(idsIn("hinder").includes("control"), `Control is offered: ${idsIn("hinder")}`);
      t.ok(rows.includes("Stunning Strike"), `Stunning Strike (${stun ? "dnd5e's own item" : "no dnd5e item found, a plain feature"}) is a Control row: ${rows}`);
      t.ok(rows.includes("Trip Attack"), `"Maneuver: Trip Attack" is a Control row: ${rows}`);
    } finally { for (const i of made) await i.delete(); }
    t.equal(carried(), carriedBefore, "the fighter carries what it did before the step");
  });

  await cleanStep("Goal tree: a plan saved by 0.26 reads as the new goal", async () => {
    const old = { id: "next", label: "Get next to", use: "Longsword", target: "Test Goblin" };
    await savePlan(ft, [{ waypoints: [{ x: 3 * SQ, y: 5 * SQ, action: "walk" }] }], { goal: old });
    try {
      t.equal(ft.getFlag(MODULE_ID, "plan")?.goal?.id, "next", `stored as 0.26 saved it: ${JSON.stringify(ft.getFlag(MODULE_ID, "plan")?.goal)}`);
      t.equal(JSON.stringify(getPlan(ft)?.goal), JSON.stringify({ id: "attack", label: "Attack", use: "Longsword", target: "Test Goblin" }), `read: ${JSON.stringify(getPlan(ft)?.goal)}`);
    } finally { await ft.unsetFlag(MODULE_ID, "plan"); }
    t.equal(ft.getFlag(MODULE_ID, "plan") ?? null, null, "plan flag removed");
  });

  await h.layoutStep("Goal cards: Spell damage folds into one line, Single target opens its spells, one pick has the yellow outline", async () => {
    const made = await t.items(fighter, "dnd5e.spells24", ["Fire Bolt"]);
    const box = () => document.querySelector(`${BAR} .fp-goal`);
    try {
      // The bar does not redraw when an item is added: select the fighter again, as a person would.
      await h.selectToken(ft);
      await press(t, "goal-spellDamage");
      await until(() => box(), () => `goal card open (bar shows: ${shown()})`);
      t.ok(box().querySelector(".fp-fold")?.textContent.includes("Hurt enemies › Spell damage"), `fold line: "${box().querySelector(".fp-fold")?.textContent}"`);
      t.equal(box().querySelector(".fp-pill")?.textContent, "Spell damage", "level 2 card heading");
      const single = () => box().querySelector('[data-fp="choice"][data-choice="single"]');
      t.ok(single()?.offsetParent && single().textContent.includes("Single target"), `Single target row: ${single()?.textContent}`);
      await press(t, "choice", '[data-fp="choice"][data-choice="single"]');
      await until(() => box().querySelector('[data-fp="card"]'), () => `level 3 card (box: "${box().textContent}")`);
      t.ok(box().querySelector(".fp-fold").textContent.endsWith("Single target"), `fold line grows: "${box().querySelector(".fp-fold").textContent}"`);
      // asserts: scripts/panel.mjs:151 (level 2 folds), scripts/panel.mjs:152 (level 3 folds)
      t.equal(box().querySelectorAll('[data-fp="choice"]').length, 0, "level 2 folded away");
      const bolt = () => box().querySelector('[data-fp="card"][data-card="Fire Bolt"]');
      t.ok(bolt()?.querySelector(".fp-l2")?.textContent.startsWith("Action"), `Fire Bolt row, line 2: "${bolt()?.textContent}"`);
      t.equal(box().querySelectorAll('[data-fp="card"].fp-on').length, 0, "nothing picked at level 3 yet");
      await press(t, "card", '[data-fp="card"][data-card="Fire Bolt"]');
      await until(() => box().querySelector(".fp-fold").textContent.endsWith("Fire Bolt"), () => `Fire Bolt folded: "${box().textContent}"`);
      t.equal(box().querySelectorAll('[data-fp="card"]').length, 0, "level 3 folded away");
      t.equal(document.querySelector(`${BAR} .fp-conc`), null, "no Concentration line: the fighter is not concentrating");
      await pressKey("Escape");
      await until(() => !get("apply") && !box(), "planner and card closed");
    } finally { for (const i of made) await i.delete(); }
  });

  await cleanStep("Goal tree: an area cast under the fighter (dnd5e's own placement, a Region) shows Leave a hazard; deleted: not", async () => {
    const made = await t.items(fighter, "dnd5e.spells24", ["Spike Growth"]);
    const at = ft._source;
    const Placement = dnd5e.canvas.TemplatePlacement;
    const place0 = Placement.place;
    let created = [];
    try {
      const activity = Array.from(made.find(i => i.name === "Spike Growth").system.activities).find(a => a.target?.template?.type);
      t.ok(activity, `Spike Growth has an area activity: ${JSON.stringify(made.find(i => i.name === "Spike Growth").system.target?.template)}`);
      // Only the player's map clicks are replaced: dnd5e builds the Region from the activity as a cast does (M12).
      Placement.place = async () => [{ type: "circle", x: at.x + SQ / 2, y: at.y + SQ / 2, radius: 4 * SQ, rotation: 0 }];
      t.ok(!idsIn("away").includes("hazard"), `before: ${idsIn("away")}`);
      created = await Placement.fromActivity(activity) ?? [];
      Placement.place = place0;
      t.equal(created[0]?.documentName, "Region", `a cast makes a Region: ${created.map(c => c.documentName)}`);
      t.equal(created[0].flags?.dnd5e?.item, made.find(i => i.name === "Spike Growth").uuid, `flags: ${JSON.stringify(created[0].flags?.dnd5e)}`);
      await until(() => idsIn("away").includes("hazard"), () => `inside: ${idsIn("away")}, region ${JSON.stringify(created[0].shapes?.map(x => x.toObject?.() ?? x))}`);
      await created[0].delete(); // the spell is still on the fighter: only the area is gone
      await until(() => !idsIn("away").includes("hazard"), () => `area removed: ${idsIn("away")}`);
    } finally {
      Placement.place = place0;
      for (const r of created) await canvas.scene.regions.get(r.id)?.delete();
      for (const i of made) await i.delete();
    }
    t.ok(!idsIn("away").includes("hazard") && !created.some(r => canvas.scene.regions.get(r.id)), `after cleanup: ${idsIn("away")}`);
  });

  await cleanStep("Away (18.5): an ally's Spike Growth with Concentration stays when the turn passes to the fighter inside it; the first exit square is outside the Region", async () => {
    const { combat, turnOf, view } = h;
    const was = { x: ft._source.x, y: ft._source.y, ax: h.ally._source.x, ay: h.ally._source.y };
    const before = Array.from(canvas.scene.regions, r => r.id);
    const [entry] = await combat.createEmbeddedDocuments("Combatant", [{ tokenId: h.ally.id, sceneId: h.ally.parent.id, actorId: h.ally.actor.id, initiative: 1 }]);
    const made = await t.items(h.ally.actor, "dnd5e.spells24", ["Spike Growth"]);
    const Placement = dnd5e.canvas.TemplatePlacement;
    const place0 = Placement.place;
    const allyFocus = () => Array.from(h.ally.actor.effects).filter(e => e.statuses.has("concentrating"));
    try {
      await place(ft, 5, 5);
      await place(h.ally, 12, 1);
      view();
      await turnOf(h.ally);
      const activity = Array.from(made.find(i => i.name === "Spike Growth").system.activities).find(a => a.target?.template?.type);
      // Only the player's map clicks are replaced: a whole use, so dnd5e starts the Concentration and makes the Region (M12).
      Placement.place = async () => [{ type: "circle", x: 5.5 * SQ, y: 5.5 * SQ, radius: 4 * SQ, rotation: 0 }];
      const results = await activity.use({ subsequentActions: false, consume: false }, { configure: false });
      Placement.place = place0;
      const region = results?.templates?.[0]; // M40 ok: the usage results' templates are the Regions dnd5e returned
      t.equal(region?.documentName, "Region", `a cast makes a Region: ${JSON.stringify(results?.templates)}`); // M40 ok: the same returned Regions, in the failure message
      const nameNow = () => canvas.scene.regions.get(region.id)?.name ?? "no Region";
      await t.until(() => nameNow().endsWith(" left"), "the cast area shows its time left", { timeout: 5000 })
        .catch(err => { throw new Error(`${err.message}; "${nameNow()}"`); });
      const castName = nameNow();
      await turnOf(ft);
      // The turn handler has run on this Region once its count has moved (the ally is last: the fighter's turn is a new round).
      await t.until(() => nameNow() !== castName, "the turn change reached the area", { timeout: 5000 })
        .catch(err => { throw new Error(`${err.message}; at the cast "${castName}", now "${nameNow()}", round ${combat.round}, order ${Array.from(combat.turns, c => c.token?.name)}`); });
      t.ok(canvas.scene.regions.get(region.id) && nameNow().endsWith(" left"), `the area is still there on the fighter's turn: "${nameNow()}"`);
      t.equal(allyFocus().length, 1, `the ally still concentrates: ${Array.from(h.ally.actor.effects, e => e.name)}`);
      const live = canvas.scene.regions.get(region.id);
      const inside = c => !!live.polygonTree?.testPoint({ x: (c.x + 0.5) * SQ, y: (c.y + 0.5) * SQ, elevation: 0 });
      t.ok(inside({ x: 5, y: 5 }), "the fighter stands inside it");
      const summary = summaryFor(ft);
      const tree = goalTree(summary);
      t.ok(tree.groups.find(g => g.id === "away")?.goals.some(g => g.id === "hazard"), `Leave a hazard on the fighter's turn: ${JSON.stringify(tree.groups.find(g => g.id === "away"))}`);
      const info = awayInfo(ft, "hazard", "walk", { spot: null }, summary);
      t.ok(info?.spots.length > 0, `exit squares: ${JSON.stringify(info)}`);
      t.ok(info.spots.every(x => !inside(x.stand)), `every exit square is outside the Region: ${JSON.stringify(info.spots)}`);
      t.ok(info.spots[0].line2.includes("outside Spike Growth"), `line 2 names the spell: ${info.spots[0].line2}`);
    } finally {
      Placement.place = place0;
      for (const r of Array.from(canvas.scene.regions).filter(r => !before.includes(r.id))) await r.delete();
      await t.dropEffects(h.ally.actor, e => e.statuses.has("concentrating"));
      for (const i of made) await h.ally.actor.items.get(i.id)?.delete();
      view();
      await turnOf(ft);
      await entry.delete();
      await place(ft, was.x / SQ, was.y / SQ);
      await place(h.ally, was.ax / SQ, was.ay / SQ);
    }
    t.equal(Array.from(canvas.scene.regions).filter(r => !before.includes(r.id)).length, 0, "no Region left");
    t.equal(allyFocus().length, 0, "no Concentration left");
    t.ok(!combat.combatants.some(c => c.tokenId === h.ally.id), "ally out of the combat again");
    t.equal(combat.combatant?.tokenId, ft.id, "still the fighter's turn");
  });

  await h.layoutStep("Hazard bar: Leave a hazard, Walk, first exit square, its square, Apply saves a path that ends outside the area", async () => {
    // M44: reads the planner's own lit square while the installed bar is pressed.
    if (globalThis.flightPlanDryRun) t.notRun("reads the planner's own state: installed run only");
    const was = { x: ft._source.x, y: ft._source.y };
    const q = sel => document.querySelector(`${BAR} ${sel}`);
    const made = await t.items(fighter, "dnd5e.spells24", ["Spike Growth"]);
    const Placement = dnd5e.canvas.TemplatePlacement;
    const place0 = Placement.place;
    let created = [];
    try {
      await place(ft, 5, 5);
      await ft.clearMovementHistory?.();
      const activity = Array.from(made.find(i => i.name === "Spike Growth").system.activities).find(a => a.target?.template?.type);
      Placement.place = async () => [{ type: "circle", x: 5.5 * SQ, y: 5.5 * SQ, radius: 3 * SQ, rotation: 0 }];
      created = await Placement.fromActivity(activity) ?? [];
      Placement.place = place0;
      t.equal(created[0]?.documentName, "Region", `a cast makes a Region: ${created.map(c => c.documentName)}`);
      const inside = c => !!created[0].polygonTree?.testPoint({ x: (c.x + 0.5) * SQ, y: (c.y + 0.5) * SQ, elevation: 0 });
      await h.selectToken(ft);
      await press(t, "goal-hazard");
      await until(() => q('[data-fp="choice"][data-choice="walk"]'), () => `level 2 (bar shows: ${shown()})`);
      await press(t, "choice", '[data-fp="choice"][data-choice="walk"]');
      await until(() => q('[data-fp="wspot"][data-spot="0"]'), () => `exit squares: ${q(".fp-goal")?.textContent}`);
      const row = q('[data-fp="wspot"][data-spot="0"]');
      t.ok(row.offsetParent, "the first spot row is visible");
      const [x, y] = row.dataset.stand.split(",").map(Number);
      t.ok(!inside({ x, y }), `the first square is outside the area: ${row.dataset.stand}`);
      await press(t, "wspot", '[data-fp="wspot"][data-spot="0"]');
      await until(() => session?.lit?.length === 1, () => `one lit square: ${JSON.stringify(session?.lit)}`);
      t.equal(`${session.lit[0].x},${session.lit[0].y}`, `${x * SQ},${y * SQ}`, `the lit square is that exit square: ${JSON.stringify(session.lit)}`);
      await clickMap(x, y);
      await h.apply();
      await until(() => getPlan(ft)?.goal?.id === "hazard", () => `plan: ${JSON.stringify(ft.getFlag(MODULE_ID, "plan"))}`);
      const last = getPlan(ft).legs[0].waypoints.at(-1);
      t.equal(`${last.x / SQ},${last.y / SQ}`, `${x},${y}`, `the path ends on the exit square: ${JSON.stringify(getPlan(ft).legs)}`);
    } finally {
      Placement.place = place0;
      await stopPlanning(false);
      for (const r of created) await canvas.scene.regions.get(r.id)?.delete();
      for (const i of made) await i.delete();
      await ft.unsetFlag(MODULE_ID, "plan");
      await place(ft, was.x / SQ, was.y / SQ);
    }
    t.ok(!created.some(r => canvas.scene.regions.get(r.id)) && !getPlan(ft), "area and plan gone");
  }, { proposals: false });

  await exploreUtilizeStep(t, { fighter, goblin, ft, gt });

  await cleanStep("Influence (18.6): asking the goblin posts a GM card; Hesitant asks a Persuasion check at DC 15; a failure sets a 24 hour wait the GM can clear", async () => {
    const ask = () => onUrgeMessage({ type: "urge", tokenUuid: ft.uuid, targetId: gt.id, how: "persuade", ask: "let us pass", from: game.user.id });
    try {
      t.ok(!urgeWait(ft, gt), "no wait at the start");
      let before = lastWith("fp-urge-check");
      await ask();
      const card = await cardWith("fp-urge-check", before);
      t.ok(card.content.includes("let us pass") && card.content.includes("DC 15") && card.content.includes('data-action="fp-urge-willing"') && card.content.includes('data-action="fp-urge-no"'), card.content);
      before = lastWith("fp-check-failure");
      await cardButton(t, card, "fp-urge-check");
      const check = await cardWith("fp-check-failure", before);
      t.equal(state(check).dc, 15, JSON.stringify(state(check)));
      t.equal(state(check).roll.key, "per", JSON.stringify(state(check)));
      await until(() => state(check).mode === "disadvantage", () => `a Hostile creature: ${JSON.stringify(state(check))}, disposition ${gt.disposition}`);
      before = lastWith("fp-urge-clear");
      await cardButton(t, check, "fp-check-failure");
      await cardWith("fp-urge-clear", before);
      t.ok(urgeWait(ft, gt), `a wait after the failure: ${JSON.stringify(gt.actor.flags?.[MODULE_ID])}`);
      before = lastWith("fp-urge-clear");
      await ask();
      const waiting = await cardWith("fp-urge-clear", before);
      t.ok(!waiting.content.includes('data-action="fp-urge-check"') && /wait/i.test(waiting.content), waiting.content);
      await cardButton(t, waiting, "fp-urge-clear");
      await until(() => !urgeWait(ft, gt), () => `wait cleared: ${JSON.stringify(gt.actor.flags?.[MODULE_ID])}`);
    } finally { await gt.actor.unsetFlag(MODULE_ID, "urgedBy"); }
  });

  await h.layoutStep("Explore bar: Search, A hidden creature or object, first spot, its square, Apply saves the goal; Roll Perception is offered", async () => {
    // M44: reads the planner's own lit square while the installed bar is pressed.
    if (globalThis.flightPlanDryRun) t.notRun("reads the planner's own state: installed run only");
    const was = { x: ft._source.x, y: ft._source.y };
    const q = sel => document.querySelector(`${BAR} ${sel}`);
    try {
      await ft.clearMovementHistory?.();
      await h.selectToken(ft);
      await press(t, "goal-search");
      await until(() => q('[data-fp="choice"][data-choice="hidden"]'), () => `level 2 (bar shows: ${shown()})`);
      await press(t, "choice", '[data-fp="choice"][data-choice="hidden"]');
      await until(() => q('[data-fp="xspot"][data-spot="0"]') && q('[data-fp="xact"][data-act="roll"]'), () => `spots and roll: ${q(".fp-goal")?.textContent}`);
      // A spot that is not the fighter's own square: a click on that one adds no point to the path.
      const own = `${ft._source.x / SQ},${ft._source.y / SQ}`;
      const row = Array.from(document.querySelectorAll(`${BAR} [data-fp="xspot"]`)).find(r => r.dataset.stand !== own);
      t.ok(row?.offsetParent, `a visible spot away from ${own}: ${q(".fp-goal")?.textContent}`);
      t.ok(q('[data-fp="xact"][data-act="roll"]').textContent.includes("Roll Perception"), q('[data-fp="xact"][data-act="roll"]').textContent);
      const [x, y] = row.dataset.stand.split(",").map(Number);
      await press(t, "xspot", `[data-fp="xspot"][data-spot="${row.dataset.spot}"]`);
      await until(() => session?.lit?.length === 1, () => `one lit square: ${JSON.stringify(session?.lit)}`);
      t.equal(`${session.lit[0].x},${session.lit[0].y}`, `${x * SQ},${y * SQ}`, `the lit square is that spot: ${JSON.stringify(session.lit)}`);
      await clickMap(x, y);
      await h.apply();
      await until(() => getPlan(ft)?.goal?.id === "search", () => `plan: ${JSON.stringify(ft.getFlag(MODULE_ID, "plan"))}`);
      t.equal(getPlan(ft).goal.choice, "hidden", JSON.stringify(getPlan(ft).goal));
      const last = getPlan(ft).legs[0].waypoints.at(-1);
      t.equal(`${last.x / SQ},${last.y / SQ}`, `${x},${y}`, `the path ends on the spot: ${JSON.stringify(getPlan(ft).legs)}`);
    } finally {
      await stopPlanning(false);
      await ft.unsetFlag(MODULE_ID, "plan");
      await place(ft, was.x / SQ, was.y / SQ);
    }
    t.ok(!getPlan(ft), "plan gone");
  }, { proposals: false });

  if (!game.modules.get("table-rules")?.active) {
    await t.step("Allies step setting: one value in Table Rules", async () => t.notRun("Table Rules is not active in this world"));
  } else {
    await cleanStep("Allies step setting: one value, set in the Table Rules window, read in Flight Plan, put back", async () => {
      const hub = game.modules.get("table-rules").api;
      const was = { master: game.settings.get("table-rules", "allowHouseRules"), allow: hub.rules().map(m => [m.moduleId, m.allowKey, m.allowed]), rule: game.settings.get(MODULE_ID, "choiceAllies") };
      const win = () => foundry.applications.instances.get("table-rules")?.element;
      try {
        await game.settings.set(MODULE_ID, "choiceAllies", false);
        hub.open();
        await until(() => win()?.querySelector(`[name="rule:${MODULE_ID}:choiceAllies"]`), () => `Table Rules lists the setting: ${win()?.textContent}`);
        t.equal(win().querySelector(`[name="rule:${MODULE_ID}:choiceAllies"]`).checked, false, "shown off in Table Rules");
        t.equal(summaryFor(ft).choiceAllies, false, "off before the click");
        const master = win().querySelector('[name="master"]');
        if (!master.checked) master.click();
        const box = win().querySelector(`[name="rule:${MODULE_ID}:choiceAllies"]`);
        await until(() => !box.disabled, "rule row enabled");
        box.click();
        win().querySelector('button[type="submit"]').click();
        await until(() => game.settings.get(MODULE_ID, "choiceAllies") === true, () => `Flight Plan's setting: ${game.settings.get(MODULE_ID, "choiceAllies")}`);
        t.equal(summaryFor(ft).choiceAllies, true, "the goal tree reads it");
      } finally {
        await foundry.applications.instances.get("table-rules")?.close();
        await game.settings.set(MODULE_ID, "choiceAllies", was.rule);
        await setMaster(hub, was.master);
        for (const [id, key, value] of was.allow) await game.settings.set(id, key, value);
      }
      t.equal(game.settings.get(MODULE_ID, "choiceAllies"), was.rule, "put back");
      t.equal(game.settings.get("table-rules", "allowHouseRules"), was.master, "master put back");
    });
  }
}

/**
 * Explore (18.6), Utilize: real 2024 gear from dnd5e's equipment24 reads into Utilize, and a grappled goblin adds Bind.
 * 0.76.1: in the list form (it failed in the 0.76.0 run, see CHANGELOG). Waits only on what the code reads.
 */
export async function exploreUtilizeStep(t, { fighter, goblin, ft, gt }) {
  const r = {};
  const ids = () => level2("utilize", summaryFor(ft)).map(c => c.id);
  const names = choice => level3("utilize", choice, summaryFor(ft)).map(x => x.name);
  try {
      await t.check("Explore (18.6): Caltrops and Rope from the pack read into Utilize; a grappled goblin adds Bind a creature; a Wand of Web stays out of Utilize, its Web is AoE", {
      place: [[ft, 2, 2], [gt, 6, 2]],
      do: [async () => {
        r.made = await t.items(fighter, "dnd5e.equipment24", ["Caltrops", "Rope", "Wand of Web"]);
        r.before = ids();
        r.wand = r.made.find(i => i.name === "Wand of Web");
        r.unattuned = level3("control", "single", summaryFor(ft)).map(x => x.name).concat(level3("control", "aoe", summaryFor(ft)).map(x => x.name));
        await r.wand.update({ "system.attuned": true });
        await goblin.toggleStatusEffect("grappled", { active: true });
      }],
      expect: [
        [() => r.before?.includes("slow") && !r.before.includes("bind"), () => `Caltrops, nobody to bind yet: ${r.before}`],
        [() => ids().includes("bind"), () => `grappled goblin: ${ids()}; creatures ${JSON.stringify(summaryFor(ft).creatures)}`],
        [() => names("slow").includes("Caltrops") && names("bind").includes("Rope"), () => `slow ${names("slow")}, bind ${names("bind")}`],
        [() => !["slow", "bind", "anchor", "way", "signal"].flatMap(names).some(n => /Wand of Web/.test(n)), () => `utilize ${["slow", "bind", "anchor", "way", "signal"].flatMap(names)}`],
        // 0.76.0: the wand's Web is an AoE entry, once the wand is attuned (DMG 2024 Attunement); never a single-target row.
        [() => !r.unattuned?.some(n => /Wand of Web/.test(n)), () => `not attuned, Control lists ${r.unattuned}`],
        [() => level3("control", "aoe", summaryFor(ft)).some(x => x.name === "Web (Wand of Web)") && !level3("control", "single", summaryFor(ft)).some(x => /Wand of Web/.test(x.name)),
          () => `attuned: Control AoE ${level3("control", "aoe", summaryFor(ft)).map(x => x.name)}; single ${level3("control", "single", summaryFor(ft)).map(x => x.name)}`]
      ]
    });
  } finally {
    await goblin.toggleStatusEffect("grappled", { active: false });
    for (const i of r.made ?? []) await i.delete();
  }
}
