/*
 * Flight Plan self-test, goal steps: AoE placement, Hinder (Grapple drag spots), the Grapple and Shove bars.
 * Run by goalSteps (selftest-goal-steps.mjs) with `g`, the shared goal context. Split from selftest-bar.mjs (FP-6).
 */
import { MODULE_ID, record } from "./movement-log.mjs";
import { session } from "./planner.mjs";
import { getPlan } from "./plan.mjs";
import { dragSpotsFor, grappleTargetsFor, hinderScene } from "./hinder.mjs";
import { onDragMessage } from "./grapple.mjs";

export async function hinderSteps(t, h, g) {
  const { BAR, SQ, cleanStep, clickMap, fighter, ft, goblin, gt, place, press, shown, until, pressKey, fullMove, hq, square } = g;

  await h.layoutStep("AoE: Burning Hands, Any enemy, Out of enemy reach, Avoid all allies, first spot, its square, Apply", async () => {
    // asserts: scripts/panel.mjs:201 (words), scripts/panel.mjs:169 (fold line), scripts/planner.mjs:350 (open again)
    const was = { x: h.ally._source.x, y: h.ally._source.y, gx: gt._source.x, gy: gt._source.y, fx: ft._source.x, fy: ft._source.y };
    const made = await t.items(fighter, "dnd5e.spells24", ["Burning Hands", "Fire Bolt"]); // Fire Bolt: so Single target is offered too
    for (const i of made) await i.update({ "system.prepared": 1 });
    const extra = [], entries = [];
    let small = null;
    const find = (node, name) => (node?.name === name ? node : (node?.children ?? []).reduce((hit, c) => hit ?? find(c, name), null));
    const preview = () => find(canvas.interface ?? canvas.stage, "flight-plan-area");
    const q = sel => document.querySelector(`${BAR} ${sel}`);
    try {
      // The fighter starts next to a goblin, so Out of enemy reach has to move them.
      await place(ft, 2, 5);
      await place(gt, 3, 5);
      await place(h.ally, 3, 4);
      await fullMove();
      for (const [x, y] of [[4, 5], [3, 6]]) extra.push(await t.token(goblin, { x: x * SQ, y: y * SQ }));
      for (const doc of [h.ally, ...extra]) entries.push(...await h.combat.createEmbeddedDocuments("Combatant", [{ tokenId: doc.id, sceneId: doc.parent.id, actorId: doc.actor.id, initiative: 1 }]));
      t.equal(h.combat.combatant?.tokenId, ft.id, "still the fighter's turn");
      await h.selectToken(ft);
      await press(t, "goal-spellDamage");
      await until(() => q('[data-fp="choice"][data-choice="aoe"]'), () => `level 2 (bar shows: ${shown()})`);
      await press(t, "choice", '[data-fp="choice"][data-choice="aoe"]');
      await until(() => q('[data-fp="card"][data-card="Burning Hands"]'), "level 3");
      await press(t, "card", '[data-fp="card"][data-card="Burning Hands"]');
      await until(() => q('[data-fp="aoeskip"]'), () => `first AoE step: ${q(".fp-goal")?.textContent}`);
      t.equal(q(".fp-aoe .fp-pill")?.textContent, "Which enemy must be hit?", "pill of the first step");
      t.equal(q('[data-fp="aoeskip"]')?.textContent, "Any enemy", "the no button");
      await press(t, "aoeskip");
      await until(() => q('[data-fp="aoeyou"][data-you="safe"]'), () => `You step: ${q(".fp-goal")?.textContent}`);
      const folds = () => Array.from(document.querySelectorAll(`${BAR} .fp-fold`), f => f.textContent);
      t.ok(folds().includes("Any enemy"), `folded line: ${folds().join(" | ")}`);
      t.ok(!/Must hit|Skip/.test(q(".fp-goal").textContent), `old words gone: ${q(".fp-goal").textContent}`);
      // 05 22.7: the first fold line opens the goal again from level 2.
      await press(t, "reopen");
      await until(() => q('[data-fp="choice"][data-choice="aoe"]'), () => `level 2 again: ${q(".fp-goal")?.textContent}`);
      t.ok(q('[data-fp="choice"][data-choice="single"]') && !q('[data-fp="aoeyou"]') && !q('[data-fp="card"]'), `Single target and AoE, no spell picked: ${q(".fp-goal")?.textContent}`);
      await press(t, "choice", '[data-fp="choice"][data-choice="aoe"]');
      await until(() => q('[data-fp="card"][data-card="Burning Hands"]'), "level 3 again");
      await press(t, "card", '[data-fp="card"][data-card="Burning Hands"]');
      await until(() => q('[data-fp="aoeskip"]'), () => `first AoE step again: ${q(".fp-goal")?.textContent}`);
      await press(t, "aoeskip");
      await until(() => q('[data-fp="aoeyou"][data-you="safe"]'), () => `You step again: ${q(".fp-goal")?.textContent}`);
      await press(t, "aoeyou", '[data-fp="aoeyou"][data-you="safe"]');
      await until(() => q('[data-fp="aoeallies"][data-mode="avoid"]'), () => `Allies step: ${q(".fp-goal")?.textContent}`);
      const waits = Array.from(document.querySelectorAll(`${BAR} .fp-wait`)); waits.forEach(e => e.style.display = "none"); const tall = document.querySelector(BAR).getBoundingClientRect().height, view = canvas.app.view.getBoundingClientRect().height; waits.forEach(e => e.style.display = ""); // Waiting for you lists what the chat already holds, not this step
      const inBar = Array.from(document.querySelectorAll(`${BAR} > *, ${BAR} .fp-goal > *`), e => `${e.className} ${Math.round(e.getBoundingClientRect().height)}px "${e.textContent.replace(/\s+/g, " ").trim().slice(0, 60)}"`), parts = `bar width ${document.querySelector(BAR).offsetWidth}; ${inBar.join(" | ")}`; record("selftest.barHeight", { bar: tall, view, window: `${innerWidth} x ${innerHeight}`, parts });
      // The height rule is set for a 1440 x 900 window; a smaller one wraps the bar taller.
      if (innerWidth >= 1440 && innerHeight >= 900) t.ok(tall > 0 && tall < view / 2, `bar height ${tall} under half of the map view ${view}; ${parts}`);
      else small = `bar height not checked: window ${innerWidth} x ${innerHeight} is under 1440 x 900 (the rest of the step passed)`;
      await press(t, "aoeallies", '[data-fp="aoeallies"][data-mode="avoid"]');
      await until(() => q('[data-fp="aoespot"][data-spot="0"]') && preview()?.fpArea, () => `spots and preview: ${q(".fp-goal")?.textContent}`);
      t.ok(q('[data-fp="aoespot"][data-spot="0"]').offsetParent, "the first spot row is visible");
      const area = preview().fpArea;
      const goblins = [gt, ...extra].map(d => d.id);
      t.ok(area.squares.length > 0 && area.enemies.some(id => goblins.includes(id)), `preview holds a goblin (${goblins}): ${JSON.stringify(area)}`);
      t.equal(area.allies.join(","), "", `no ally in the first spot: ${JSON.stringify(area)}`);
      t.ok(!area.squares.some(sq => sq.x === 3 && sq.y === 4), `the ally's square (3,4) is not counted: ${JSON.stringify(area.squares)}`);
      t.ok(q('[data-fp="apply"]')?.offsetParent && !q('[data-fp="done"]'), `Apply is the finish button, no Done: ${shown()}`);
      const next = [[3, 5], [4, 5], [3, 6]].some(([x, y]) => Math.max(Math.abs(area.stand.x - x), Math.abs(area.stand.y - y)) <= 1);
      t.ok(!next, `out of enemy reach: stand ${JSON.stringify(area.stand)}`);
      await press(t, "aoespot", '[data-fp="aoespot"][data-spot="0"]');
      await clickMap(area.stand.x, area.stand.y);
      await h.apply();
      await until(() => getPlan(ft)?.goal?.use === "Burning Hands", () => `plan: ${JSON.stringify(ft.getFlag(MODULE_ID, "plan"))}`);
      const plan = getPlan(ft);
      t.equal(JSON.stringify({ id: plan.goal.id, choice: plan.goal.choice, use: plan.goal.use }), JSON.stringify({ id: "spellDamage", choice: "aoe", use: "Burning Hands" }), JSON.stringify(plan.goal));
      const last = plan.legs[0].waypoints.at(-1);
      t.equal(`${last.x / SQ},${last.y / SQ}`, `${area.stand.x},${area.stand.y}`, `the path ends on the stand square: ${JSON.stringify(plan.legs)}`);
    } finally {
      await pressKey("Escape");
      await ft.unsetFlag(MODULE_ID, "plan");
      for (const e of entries) await h.combat.combatants.get(e.id)?.delete();
      for (const d of extra) await canvas.scene.tokens.get(d.id)?.delete();
      await place(h.ally, was.x / SQ, was.y / SQ);
      await place(gt, was.gx / SQ, was.gy / SQ);
      await place(ft, was.fx / SQ, was.fy / SQ);
      for (const i of made) await i.delete();
    }
    t.equal(h.combat.combatants.filter(c => extra.some(d => d.id === c.tokenId) || c.tokenId === h.ally.id).length, 0, "extra combatants gone");
    if (small) return t.notRun(small);
  }, { proposals: false });

  await cleanStep("Hinder: live Grapple targets hold the goblin beside the fighter, and the best drag spot pulls it through a cast Spike Growth", async () => {
    const was = { x: ft._source.x, y: ft._source.y, gx: gt._source.x, gy: gt._source.y };
    const made = await t.items(fighter, "dnd5e.spells24", ["Spike Growth"]);
    const Placement = dnd5e.canvas.TemplatePlacement;
    const place0 = Placement.place;
    let created = [];
    try {
      await place(ft, 5, 5);
      await place(gt, 6, 5);
      t.ok(grappleTargetsFor(ft).some(c => c.id === gt.id), `targets: ${JSON.stringify(grappleTargetsFor(ft).map(c => c.name))}`);
      await place(gt, 7, 5);
      t.ok(!grappleTargetsFor(ft).some(c => c.id === gt.id), `10 ft away is no target: ${JSON.stringify(grappleTargetsFor(ft).map(c => c.name))}`);
      await place(gt, 6, 5);
      await fullMove();
      const activity = Array.from(made.find(i => i.name === "Burning Hands").system.activities).find(a => a.target?.template?.type);
      // Only the player's map clicks are replaced: dnd5e builds the Region from the activity as a cast does (M12).
      Placement.place = async () => [{ type: "circle", x: 10.5 * SQ, y: 5.5 * SQ, radius: 2.5 * SQ, rotation: 0 }];
      created = await Placement.fromActivity(activity) ?? [];
      Placement.place = place0;
      t.equal(created[0]?.documentName, "Region", `a cast makes a Region: ${created.map(c => c.documentName)}`);
      const inside = c => !!created[0].polygonTree?.testPoint({ x: (c.x + 0.5) * SQ, y: (c.y + 0.5) * SQ });
      const hazards = hinderScene(ft).hazards.filter(z => z.name === "Spike Growth");
      t.ok(hazards.length === 1 && hazards[0].squares.length > 0 && hazards[0].squares.every(inside), `hazard squares from the Region: ${JSON.stringify(hazards)}`);
      const best = dragSpotsFor(ft, gt)[0];
      t.equal(best?.hazard, "Spike Growth", `best drag spot: ${JSON.stringify(best)}`);
      t.ok(best.dragged.some(inside), `the goblin goes through it: ${JSON.stringify(best.dragged)}`);
      t.ok(!best.path.some(inside), `the fighter stays out: ${JSON.stringify(best.path)}`);
      t.equal(best.note, "DM call: Spike Growth damage", JSON.stringify(best));
    } finally {
      Placement.place = place0;
      for (const r of created) await canvas.scene.regions.get(r.id)?.delete();
      for (const i of made) await i.delete();
      await place(ft, was.x / SQ, was.y / SQ);
      await place(gt, was.gx / SQ, was.gy / SQ);
    }
    t.ok(!created.some(r => canvas.scene.regions.get(r.id)), "the area is gone");
  });

  await cleanStep("Hinder: a dragged goblin with a side stays beside the fighter as they walk, not behind", async () => {
    // In a dry run the installed copy moves the dragged goblin too, without the side: the result is a race.
    if (globalThis.flightPlanDryRun) t.notRun("the installed copy also moves the dragged creature: installed run only");
    const was = { x: ft._source.x, y: ft._source.y, gx: gt._source.x, gy: gt._source.y };
    try {
      await place(ft, 5, 5);
      await place(gt, 6, 5);
      await fullMove();
      await h.grappled(goblin, fighter);
      await until(() => h.held(gt), "goblin grappled");
      await onDragMessage({ tokenUuid: ft.uuid, targetId: gt.id, on: true, side: { dx: 1, dy: 0 }, from: game.user.id });
      t.equal(JSON.stringify(ft.getFlag(MODULE_ID, "drag")?.side?.[gt.id]), JSON.stringify({ dx: 1, dy: 0 }), `drag: ${JSON.stringify(ft.getFlag(MODULE_ID, "drag"))}`);
      await h.noPause([{ x: 5 * SQ, y: 7 * SQ, action: "walk" }], 5, 7);
      await h.sits(gt, 6, 7);
      t.ok(h.held(gt), "still grappled");
    } finally {
      await onDragMessage({ tokenUuid: ft.uuid, targetId: gt.id, on: false, from: game.user.id });
      await h.drop(goblin);
      await ft.clearMovementHistory?.();
      await place(ft, was.x / SQ, was.y / SQ);
      await place(gt, was.gx / SQ, was.gy / SQ);
    }
    t.equal(ft.getFlag(MODULE_ID, "drag") ?? null, null, "nothing dragged after");
  });

  await h.layoutStep("Grapple bar: Unarmed Strike, the goblin, Drag it, first spot, its square, Apply saves the goal and the side", async () => {
    // M44 (B93): these two read the branch planner while the installed bar is pressed.
    if (globalThis.flightPlanDryRun) t.notRun("reads the planner's own state: installed run only");
    const was = { x: ft._source.x, y: ft._source.y, gx: gt._source.x, gy: gt._source.y };
    try {
      await place(ft, 4, 5);
      await place(gt, 5, 5);
      await fullMove();
      await h.selectToken(ft);
      await press(t, "goal-grapple");
      await until(() => hq('[data-fp="choice"][data-choice="unarmed"]'), () => `level 2 (bar shows: ${shown()})`);
      await press(t, "choice", '[data-fp="choice"][data-choice="unarmed"]');
      const who = `[data-fp="hwho"][data-token="${gt.id}"]`;
      await until(() => hq(who), () => `Who: ${hq(".fp-goal")?.textContent}`);
      await press(t, "hwho", who);
      await until(() => hq('[data-fp="hafter"][data-after="drag"]'), () => `And after: ${hq(".fp-goal")?.textContent}`);
      t.equal([...document.querySelectorAll(`${BAR} [data-fp="hafter"]`)].map(b => b.dataset.after).join(","), "drag,keep,letgo", "Drag it, Keep attacking, Let go");
      await press(t, "hafter", '[data-fp="hafter"][data-after="drag"]');
      await until(() => hq('[data-fp="hspot"][data-spot="0"]'), () => `drag spots: ${hq(".fp-goal")?.textContent}`);
      const row = hq('[data-fp="hspot"][data-spot="0"]');
      t.ok(row.offsetParent, "the first spot row is visible");
      const [sx, sy] = square(row.dataset.stand), [dx, dy] = square(row.dataset.side);
      await press(t, "hspot", '[data-fp="hspot"][data-spot="0"]');
      await until(() => session?.lit?.length === 1, () => `one lit square: ${JSON.stringify(session?.lit)}`);
      await clickMap(sx, sy);
      await h.apply();
      await until(() => getPlan(ft)?.goal?.id === "grapple", () => `plan: ${JSON.stringify(ft.getFlag(MODULE_ID, "plan"))}`);
      const plan = getPlan(ft);
      t.equal(JSON.stringify({ choice: plan.goal.choice, target: plan.goal.target }), JSON.stringify({ choice: "unarmed", target: "Test Goblin" }), JSON.stringify(plan.goal));
      const last = plan.legs[0].waypoints.at(-1);
      t.equal(`${last.x / SQ},${last.y / SQ}`, `${sx},${sy}`, `the path ends on the stand square: ${JSON.stringify(plan.legs)}`);
      await until(() => ft.getFlag(MODULE_ID, "drag")?.side?.[gt.id], () => `drag saved: ${JSON.stringify(ft.getFlag(MODULE_ID, "drag"))}`);
      t.equal(JSON.stringify(ft.getFlag(MODULE_ID, "drag").side[gt.id]), JSON.stringify({ dx, dy }), "the side of the picked spot");
      t.ok(ft.getFlag(MODULE_ID, "drag").ids?.includes(gt.id), `the goblin is dragged: ${JSON.stringify(ft.getFlag(MODULE_ID, "drag"))}`);
    } finally {
      await pressKey("Escape");
      await ft.unsetFlag(MODULE_ID, "plan");
      await ft.unsetFlag(MODULE_ID, "drag");
      await place(ft, was.x / SQ, was.y / SQ);
      await place(gt, was.gx / SQ, was.gy / SQ);
    }
  }, { proposals: false });

  await h.layoutStep("Shove bar: Push 5 ft, the goblin, first push spot, its square, Apply", async () => {
    // M44 (B93): these two read the branch planner while the installed bar is pressed.
    if (globalThis.flightPlanDryRun) t.notRun("reads the planner's own state: installed run only");
    const was = { x: ft._source.x, y: ft._source.y, gx: gt._source.x, gy: gt._source.y };
    try {
      await place(ft, 2, 5);
      await place(gt, 4, 5);
      await fullMove();
      await h.selectToken(ft);
      await press(t, "goal-shove");
      await until(() => hq('[data-fp="choice"][data-choice="push"]'), () => `level 2 (bar shows: ${shown()})`);
      await press(t, "choice", '[data-fp="choice"][data-choice="push"]');
      const who = `[data-fp="hwho"][data-token="${gt.id}"]`;
      await until(() => hq(who), () => `Who: ${hq(".fp-goal")?.textContent}`);
      await press(t, "hwho", who);
      await until(() => hq('[data-fp="hspot"][data-spot="0"]'), () => `push spots: ${hq(".fp-goal")?.textContent}`);
      const [sx, sy] = square(hq('[data-fp="hspot"][data-spot="0"]').dataset.stand);
      t.equal(Math.max(Math.abs(sx - 4), Math.abs(sy - 5)), 1, `the stand square is beside the goblin: ${sx},${sy}`);
      await press(t, "hspot", '[data-fp="hspot"][data-spot="0"]');
      await until(() => session?.lit?.length === 1, () => `one lit square: ${JSON.stringify(session?.lit)}`);
      await clickMap(sx, sy);
      await h.apply();
      await until(() => getPlan(ft)?.goal?.id === "shove", () => `plan: ${JSON.stringify(ft.getFlag(MODULE_ID, "plan"))}`);
      const plan = getPlan(ft);
      t.equal(JSON.stringify({ choice: plan.goal.choice, target: plan.goal.target }), JSON.stringify({ choice: "push", target: "Test Goblin" }), JSON.stringify(plan.goal));
      const last = plan.legs[0].waypoints.at(-1);
      t.equal(`${last.x / SQ},${last.y / SQ}`, `${sx},${sy}`, `the path ends on the stand square: ${JSON.stringify(plan.legs)}`);
    } finally {
      await pressKey("Escape");
      await ft.unsetFlag(MODULE_ID, "plan");
      await place(ft, was.x / SQ, was.y / SQ);
      await place(gt, was.gx / SQ, was.gy / SQ);
    }
  }, { proposals: false });
}
