/*
 * Flight Plan self-test, goal steps: Familiar sight bars, Walk fixes, Most used, the Familiar sight setting and two-line rows.
 * Run by goalSteps (selftest-goal-steps.mjs) with `g`, the shared goal context. Split from selftest-bar.mjs (FP-6).
 */
import { MODULE_ID } from "./movement-log.mjs";
import { stopPlanning } from "./planner.mjs";
import { getPlan } from "./plan.mjs";
import { isTurnOf } from "./tokens.mjs";
import { litSquares, plannerConstrain, usesFor } from "./goals.mjs";
import { canSee } from "./sight.mjs";

export async function viewSteps(t, h, g) {
  const { BAR, SQ, clickMap, fighter, ft, gt, place, press, shown, until, pressKey, key, shadeAt, useId, fullMove, hq } = g;

  /** A dark scene with token vision for one step; the wizard (the fighter) has no Darkvision, its owl has. */
  const darkWith = async fn => {
    const scene = ft.parent;
    const was = { tokenVision: scene.tokenVision, light: scene.environment.globalLight.enabled, dark: scene.environment.darknessLevel };
    const rules = { homebrew: game.settings.get(MODULE_ID, "homebrew"), sight: game.settings.get(MODULE_ID, "familiarSight") };
    const pos = { x: ft._source.x, y: ft._source.y, gx: gt._source.x, gy: gt._source.y };
    const spells = await t.items(fighter, "dnd5e.spells24", ["Mind Spike", "Fire Bolt", "Unseen Servant"]);
    for (const i of spells) await i.update({ "system.prepared": 1 });
    const owlActor = await t.actor({ name: "Test Sight Owl", type: "npc", system: { attributes: { hp: { value: 2, max: 2 }, senses: { ranges: { darkvision: 120 } } } },
      flags: { [MODULE_ID]: { companion: { owner: fighter.uuid, type: "familiar" } } }, prototypeToken: { actorLink: true, disposition: 1 } });
    const owl = await t.token(owlActor, { x: 6 * SQ, y: 5 * SQ });
    const walls = [];
    const drawing = () => canvas.interface.children.find(c => c.name === "flight-plan-planner" && !c.destroyed); // M31 ok: emptied below, before the step plans
    if (drawing()) drawing().fpDots = [];
    const setRule = r => game.settings.set(MODULE_ID, "familiarSight", r);
    /** A wall that blocks sight and not movement, between the wizard (column 1) and the goblin (column 7). */
    const sightWall = async () => { const [w] = await scene.createEmbeddedDocuments("Wall", [{ c: [4 * SQ, 3 * SQ, 4 * SQ, 8 * SQ], move: 0, sight: 20, light: 0, sound: 0 }]); walls.push(w); return w; };
    try {
      await scene.update({ tokenVision: true, "environment.globalLight.enabled": false, "environment.darknessLevel": 1 });
      await game.settings.set(MODULE_ID, "homebrew", true);
      await place(ft, 1, 5); await place(gt, 7, 5); await place(owl, 6, 5);
      await h.turnOf(ft);
      t.ok(isTurnOf(ft), "it is the wizard's turn (the Bonus Action rule on your own turn)");
      await fullMove();
      await h.selectToken(ft);
      t.equal(canSee(ft, gt), false, "the wizard alone can't see the goblin in the dark");
      t.equal(canSee(owl, gt), true, "the owl sees it (Darkvision)");
      await fn({ owl, setRule, sightWall });
    } finally {
      await stopPlanning(false);
      await scene.update({ tokenVision: was.tokenVision, "environment.globalLight.enabled": was.light, "environment.darknessLevel": was.dark });
      await game.settings.set(MODULE_ID, "homebrew", rules.homebrew);
      await game.settings.set(MODULE_ID, "familiarSight", rules.sight);
      await ft.unsetFlag(MODULE_ID, "plan");
      await fighter.unsetFlag(MODULE_ID, "seeingThrough");
      for (const w of walls) await w.delete();
      await owl.delete(); await owlActor.delete();
      for (const i of spells) await i.delete();
      await place(ft, pos.x / SQ, pos.y / SQ); await place(gt, pos.gx / SQ, pos.gy / SQ);
      t.equal(game.settings.get(MODULE_ID, "familiarSight"), rules.sight, "the setting is put back");
    }
  };

  const pillText = () => Array.from(document.querySelectorAll(`${BAR} .fp-pill`)).map(p => p.textContent).join("|");

  /** Debuff, Single target, the spell: waits until the Targets card itself is drawn. */
  const openTargets = async spell => {
    await press(t, "goal-debuff");
    await press(t, "choice", '[data-fp="choice"][data-choice="single"]');
    await until(() => hq(`[data-fp="card"][data-card="${spell}"]`)?.offsetParent, () => `the ${spell} row (bar shows: ${shown()})`);
    await press(t, "card", `[data-fp="card"][data-card="${spell}"]`);
    await h.waitHas(t, "the Targets card is drawn", pillText, ["Targets"]);
  };

  const row = () => hq(`[data-fp="sight"][data-token="${gt.id}"]`);

  const FAM = "Through your familiar's eyes (house rule)";

  await h.layoutStep("Familiar sight bar: Mind Spike's Targets card lists the goblin only through the owl's eyes (rule on), with the house-rule line", async () => {
    // asserts: scripts/planner.mjs:461 (sightNow), scripts/panel.mjs:169 (sightCard), scripts/familiar-sight.mjs:73 (seesFor)
    await darkWith(async ({ setRule }) => {
      await setRule("off");
      await openTargets("Mind Spike");
      t.ok(!row(), `rule off: no goblin row (card: ${hq(".fp-goal")?.textContent})`);
      t.ok(hq(".fp-goal")?.textContent.includes("No creature you can target from here."), "rule off: the card says so");
      await setRule("both");
      await h.waitIs(t, "rule on: the goblin row is listed, without pressing the card again", () => !!row()?.offsetParent, true);
      t.ok(row().textContent.includes(FAM), `line 2: ${row().textContent}`);
    });
  }, { proposals: false });

  await h.layoutStep("Familiar sight bar: a wall that blocks sight keeps the goblin off the Targets card; without the wall it is there", async () => {
    // asserts: scripts/familiar-sight.mjs:41 (clearPath), scripts/planner.mjs:461 (sightNow)
    await darkWith(async ({ setRule, sightWall }) => {
      await setRule("both");
      await openTargets("Mind Spike");
      await h.waitIs(t, "no wall: the goblin row is listed", () => !!row()?.offsetParent, true);
      await stopPlanning(false);
      await sightWall();
      await h.selectToken(ft);
      await openTargets("Mind Spike");
      await h.waitHas(t, "the empty line", () => hq(".fp-goal")?.textContent, ["No creature you can target from here."]);
      t.ok(!row(), "behind the wall: no goblin row");
    });
  }, { proposals: false });

  await h.layoutStep("Familiar sight bar: picking the goblin and Apply writes the flag on the wizard and the Bonus Action step in the plan", async () => {
    // asserts: scripts/planner.mjs:483 (goalWords steps), scripts/planner.mjs:143 (writeLook on Apply), scripts/familiar-sight.mjs:122 (writeLook)
    await darkWith(async ({ owl, setRule }) => {
      await setRule("both");
      await openTargets("Mind Spike");
      await h.waitIs(t, "the goblin row is listed", () => !!row()?.offsetParent, true);
      await press(t, "sight", `[data-fp="sight"][data-token="${gt.id}"]`);
      await clickMap(2, 5);
      await press(t, "apply");
      await h.waitIs(t, "the flag names the owl", () => fighter.getFlag(MODULE_ID, "seeingThrough")?.familiar, owl.id);
      await h.waitIs(t, "the saved plan's steps", () => (getPlan(ft)?.goal?.steps ?? []).join("|"), "See through its eyes: your Bonus Action");
      t.equal(getPlan(ft)?.goal?.target, "Test Goblin", "the target is in the plan");
    });
  }, { proposals: false });

  await h.layoutStep("Familiar sight bar: Attack with Fire Bolt in the dark lights squares amber (Disadvantage); a sight wall leaves none on the wizard's side", async () => {
    // asserts: scripts/goals.mjs:120 (clearPath, unseen), scripts/goal-core.mjs:117 (amber)
    await darkWith(async ({ sightWall }) => {
      const spell = usesFor(ft, "range").find(u => u.name === "Fire Bolt");
      t.ok(spell, `Fire Bolt is a use: ${usesFor(ft, "range").map(u => u.name)}`);
      const lights = () => litSquares(ft, { goal: "range", use: spell, target: gt, budget: 30, gm: false, constrain: plannerConstrain(ft) });
      const open = lights();
      t.ok(open.length > 0, "lit squares in the dark");
      t.equal(shadeAt(open, 2, 5), "amber", `a square 25 ft away is amber: ${open.slice(0, 3).map(q => `${key(q)} ${q.shade}`)}`);
      t.ok(open.every(q => q.shade === "amber" && q.why === "can't see it: Disadvantage"), `every lit square is amber and says why: ${JSON.stringify(open.slice(0, 2))}`);
      await sightWall();
      const behind = lights();
      t.ok(behind.length > 0 && behind.length < open.length, `the squares east of the wall stay: ${behind.length} of ${open.length}`);
      t.equal(shadeAt(behind, 2, 5), "none", "the square west of the wall is not lit");
      t.ok(behind.some(q => q.x >= 4 * SQ), `a square east of the wall is lit: ${behind.map(key)}`);
    });
  }, { proposals: false });

  await h.layoutStep("Familiar sight bar: Unseen Servant's spots beside the wizard come through the owl's eyes (rule on) and are none with the rule off", async () => {
    // asserts: scripts/help.mjs:53 (spaceVerdict filter), scripts/familiar-sight.mjs:94 (spaceVerdict)
    await darkWith(async ({ setRule }) => {
      const open = async () => {
        await h.selectToken(ft);
        await press(t, "goal-summon");
        await press(t, "choice", '[data-fp="choice"][data-choice="helper"]');
        await until(() => hq('[data-fp="card"][data-card="Unseen Servant"]')?.offsetParent, () => `the spell row (bar shows: ${shown()})`);
        await press(t, "card", '[data-fp="card"][data-card="Unseen Servant"]');
      };
      await setRule("both");
      await open();
      await h.waitHas(t, "a spot beside you, through the owl", () => hq(".fp-goal")?.textContent, ["beside you", FAM]);
      await stopPlanning(false);
      await setRule("off");
      await open();
      await h.waitHas(t, "rule off: no spot", () => hq(".fp-goal")?.textContent, ["No spot within reach."]); // panel.mjs: the Summon card's empty line
      t.ok(!hq(".fp-goal")?.textContent.includes(FAM), "rule off: no familiar line");
    });
  }, { proposals: false });

  /* ---- 05d section 24 (B122): the screen shows what the familiar sees ---- */

  /** darkWith, with token vision on for the wizard and the owl. `errors` holds what the familiar view logged as an error. */
  const viewWith = async fn => {
    const was = { enabled: ft.sight.enabled, range: ft.sight.range };
    const errors = [];
    const real = console.error;
    console.error = (...args) => { if (String(args[0]).includes("familiar view")) errors.push(args.map(String).join(" ")); real.apply(console, args); };
    try {
      await darkWith(async ctx => {
        await ft.update({ "sight.enabled": true, "sight.range": 0 });
        await ctx.owl.update({ "sight.enabled": true, "sight.range": 120 });
        await h.selectToken(ft);
        await fn({ ...ctx, errors });
      });
    } finally {
      console.error = real;
      await ft.update({ "sight.enabled": was.enabled, "sight.range": was.range });
    }
  };
  const sees = token => !!token.object?.vision?.active;
  const gobShown = () => !!gt.object?.isVisible;

  /** Mind Spike on the goblin and Apply: the look flag is on the wizard and the Targets step is closed. */
  const look = async owl => {
    await openTargets("Mind Spike");
    await h.waitIs(t, "the goblin row is listed", () => !!row()?.offsetParent, true);
    await press(t, "sight", `[data-fp="sight"][data-token="${gt.id}"]`);
    await clickMap(2, 5);
    await press(t, "apply");
    await h.waitIs(t, "the look flag names the owl", () => fighter.getFlag(MODULE_ID, "seeingThrough")?.familiar, owl.id);
    await h.waitIs(t, "the Targets step is closed", () => !!row(), false);
  };

  await h.layoutStep("Familiar view: Targets step: the owl's sight is on the screen and the goblin shows", async () => {
    // asserts: scripts/familiar-view.mjs:72 (refreshView), scripts/familiar-sight-core.mjs:104 (viewWanted)
    await viewWith(async ({ owl, setRule }) => {
      await setRule("both");
      await h.waitIs(t, "before: the owl's vision is off", () => sees(owl), false);
      await h.waitIs(t, "before: the goblin is not on the screen", gobShown, false);
      await openTargets("Mind Spike");
      await h.waitIs(t, "Targets step: the owl's vision", () => sees(owl), true);
      await h.waitIs(t, "Targets step: the goblin shows", gobShown, true);
      t.equal(sees(ft), true, "the wizard's own vision stays on");
    });
  }, { proposals: false });

  await h.layoutStep("Familiar view: the look lasts after Apply and ends at the wizard's next turn", async () => {
    // asserts: scripts/familiar-view.mjs:72 (refreshView), scripts/familiar-sight.mjs:147 (clearLook)
    await viewWith(async ({ owl, setRule }) => {
      await setRule("both");
      await look(owl);
      await h.waitIs(t, "the bar's step closed: the owl's vision stays", () => sees(owl), true);
      await h.waitIs(t, "the goblin still shows", gobShown, true);
      await h.turnOf(gt);
      await h.selectToken(ft);
      t.equal(fighter.getFlag(MODULE_ID, "seeingThrough")?.familiar, owl.id, "goblin's turn: the look flag is still set");
      await h.waitIs(t, "goblin's turn: the owl's vision stays", () => sees(owl), true);
      await h.waitIs(t, "goblin's turn: the goblin still shows", gobShown, true);
      await h.turnOf(ft);
      await h.selectToken(ft);
      await h.waitIs(t, "next turn: the flag is cleared", () => !!fighter.getFlag(MODULE_ID, "seeingThrough"), false);
      await h.waitIs(t, "next turn: the owl's vision is off", () => sees(owl), false);
      await h.waitIs(t, "next turn: the goblin is gone", gobShown, false);
      t.equal(sees(ft), true, "the wizard's own vision is on");
    });
  }, { proposals: false });

  await h.layoutStep("Familiar view: release: with the wizard released the owl's vision goes off", async () => {
    // asserts: scripts/familiar-view.mjs:72 (refreshView on controlToken)
    await viewWith(async ({ owl, setRule }) => {
      await setRule("both");
      await look(owl);
      await h.waitIs(t, "looking: the owl's vision", () => sees(owl), true);
      ft.object.release();
      await h.waitIs(t, "released: the owl's vision is off", () => sees(owl), false);
      await h.selectToken(ft);
      await h.waitIs(t, "selected again: the look is still there", () => sees(owl), true);
    });
  }, { proposals: false });

  await h.layoutStep("Familiar view: its eyes only: the wizard's own sight is dark during the look", async () => {
    // asserts: scripts/familiar-view.mjs:25 (own off)
    const hub = game.modules.get("table-rules")?.active ? game.modules.get("table-rules").api : null;
    if (typeof hub?.applyChanges !== "function") t.notRun("Table Rules 0.2.0 is not active in this world");
    const set = value => hub.applyChanges([{ moduleId: MODULE_ID, key: "familiarSight", value }], { notice: "gm" });
    await viewWith(async ({ owl, setRule }) => {
      await setRule("both");
      await look(owl);
      await set("itsEyes");
      await h.waitIs(t, "its eyes only: the wizard's vision is off", () => sees(ft), false);
      await h.waitIs(t, "the owl's vision is on", () => sees(owl), true);
      await set("both");
      await h.waitIs(t, "put back: the wizard's vision is on again", () => sees(ft), true);
      t.equal(sees(owl), true, "both: the owl's too");
    });
  }, { proposals: false });

  await h.layoutStep("Familiar view: owl vision off: nothing extra on the screen and no error", async () => {
    // asserts: scripts/familiar-view.mjs:50 (famHasSight)
    await viewWith(async ({ owl, setRule, errors }) => {
      await setRule("both");
      await openTargets("Mind Spike");
      await h.waitIs(t, "control: the owl's vision is on first", () => sees(owl), true);
      await stopPlanning(false);
      await owl.update({ "sight.enabled": false });
      await h.selectToken(ft);
      await openTargets("Mind Spike");
      await h.waitIs(t, "owl vision off: no vision source", () => sees(owl), false);
      await h.waitIs(t, "the goblin is not on the screen", gobShown, false);
      t.equal(sees(ft), true, "the wizard's own vision is on");
      t.equal(errors.length, 0, `no error logged: ${errors.join(" | ")}`);
    });
  }, { proposals: false });

  await h.layoutStep("Walk fixes bar: heading, goals without a press, Hide and Drop prone once, More shows Hide", async () => {
    // asserts: scripts/layout.mjs:86 (GM rows), scripts/panel.mjs:582 (heading)
    const was = game.settings.get(MODULE_ID, "hide");
    try {
      await game.settings.set(MODULE_ID, "hide", true);
      await h.selectToken(gt);
      await until(() => hq('[data-fp="goal-attack"]'), () => `the goblin's goals (bar shows: ${shown()})`);
      t.ok(hq("[data-fp-ask]")?.offsetParent, `heading shown (bar shows: ${shown()})`);
      t.ok(hq('[data-fp="goal-attack"]').offsetParent, "Attack on screen without a press");
      t.ok(!hq('[data-fp="goals"]'), "no Goals button");
      const seen = text => Array.from(document.querySelectorAll(`${BAR} button`)).filter(b => b.offsetParent && b.textContent.trim() === text).length;
      t.equal(seen("Hide"), 1, `Hide once: ${shown()}`);
      t.equal(seen("Drop prone"), 1, `Drop prone once: ${shown()}`);
      await t.press(`${BAR} [data-fp="more"]`, { label: "More" });
      await until(() => hq('[data-fp="hide"]')?.offsetParent, () => `Hide shown under More (bar shows: ${shown()})`);
    } finally {
      await game.settings.set(MODULE_ID, "hide", was);
      await h.selectToken(ft);
    }
  }, { proposals: false });

  const walkFixes = async (spells, fn) => {
    const was = { x: ft._source.x, y: ft._source.y, gx: gt._source.x, gy: gt._source.y, ax: h.ally._source.x, ay: h.ally._source.y };
    const made = await t.items(fighter, "dnd5e.spells24", spells);
    for (const i of made) await i.update({ "system.prepared": 1 });
    let entry = [];
    try {
      await place(ft, 2, 5);
      await place(gt, 3, 5);
      await place(h.ally, 2, 4);
      if (!Array.from(h.combat.combatants).some(c => c.tokenId === h.ally.id)) entry = await h.combat.createEmbeddedDocuments("Combatant", [{ tokenId: h.ally.id, sceneId: h.ally.parent.id, actorId: h.ally.actor.id, initiative: 1 }]);
      t.equal(h.combat.combatant?.tokenId, ft.id, "still the fighter's turn");
      await h.selectToken(ft);
      await fn();
    } finally {
      await pressKey("Escape");
      await ft.unsetFlag(MODULE_ID, "plan");
      for (const e of entry) await h.combat.combatants.get(e.id)?.delete();
      for (const i of made) await i.delete();
      await place(ft, was.x / SQ, was.y / SQ);
      await place(gt, was.gx / SQ, was.gy / SQ);
      await place(h.ally, was.ax / SQ, was.ay / SQ);
    }
  };

  const texts = fp => Array.from(document.querySelectorAll(`${BAR} [data-fp="${fp}"]`), b => b.textContent.trim());

  const sightNames = () => Array.from(document.querySelectorAll(`${BAR} [data-fp="sight"] .fp-l1`), b => b.textContent);

  const pickSpell = async (goal, spell) => {
    await press(t, `goal-${goal}`);
    await until(() => hq('[data-fp="choice"][data-choice="single"]'), () => `level 2 (bar shows: ${shown()})`);
    await press(t, "choice", '[data-fp="choice"][data-choice="single"]');
    await until(() => hq(`[data-fp="card"][data-card="${spell}"]`), () => `the ${spell} row (bar shows: ${shown()})`);
    await press(t, "card", `[data-fp="card"][data-card="${spell}"]`);
    await until(() => sightNames().length > 0, () => `Targets rows (bar shows: ${shown()})`);
  };

  await h.layoutStep("Walk fixes bar: Attack takes no heal, buff or control spell, and targets the enemy only", async () => {
    // asserts: scripts/goal-core.mjs:78 (damage spells only), scripts/goals.mjs:49 (enemy targets)
    await walkFixes(["Sacred Flame", "Healing Word", "Bless", "Command"], async () => {
      await press(t, "goal-attack");
      await until(() => texts("use").some(x => x.startsWith("Sacred Flame")), () => `With row (bar shows: ${shown()})`);
      t.ok(!texts("use").some(x => /^(Healing Word|Bless|Command)/.test(x)), `With: ${texts("use")}`);
      await press(t, "use", `[data-fp="use"][data-use="${useId("Sacred Flame").id}"]`);
      await until(() => texts("aim").length > 0, () => `Target row (bar shows: ${shown()})`);
      t.equal(texts("aim").join(","), "Test Goblin", "Target row");
    });
  }, { proposals: false });

  await h.layoutStep("Walk fixes bar: Healing Word targets You then the ally; Command targets the goblin only", async () => {
    // asserts: scripts/familiar-sight.mjs:128 (side), scripts/familiar-sight.mjs:138 (You first)
    await walkFixes(["Healing Word", "Command"], async () => {
      await pickSpell("healing", "Healing Word");
      t.equal(sightNames().join(","), `You,${h.ally.name}`, "Healing Word targets");
      await pressKey("Escape");
      await until(() => !hq(".fp-goal"), "planner closed");
      await h.selectToken(ft);
      await pickSpell("control", "Command");
      t.equal(sightNames().join(","), "Test Goblin", "Command targets");
    });
  }, { proposals: false });

  await h.layoutStep("Walk fixes bar: Retreat shows Disengage and Dash once each, both on, saved as disengageDash", async () => {
    // asserts: scripts/goal-tree.mjs:277 (choice id), scripts/panel.mjs:147 (both on), scripts/panel.mjs:393 (no Avoid Disengage)
    await walkFixes([], async () => {
      await press(t, "goal-retreat");
      const row = id => `[data-fp="choice"][data-choice="${id}"]`;
      await until(() => hq(row("disengageMove")), () => `Retreat card (bar shows: ${shown()})`);
      await press(t, "choice", row("disengageMove"));
      await until(() => hq(row("disengageMove"))?.getAttribute("aria-pressed") === "true", "Disengage on");
      await press(t, "choice", row("dash"));
      await until(() => hq(row("dash"))?.getAttribute("aria-pressed") === "true" && hq(row("disengageMove"))?.getAttribute("aria-pressed") === "true", () => `both on: ${hq(".fp-goal")?.textContent}`);
      const named = word => Array.from(document.querySelectorAll(`${BAR} button`)).filter(b => (b.querySelector(".fp-l1")?.textContent ?? b.textContent).trim().startsWith(word)).length;
      t.equal(named("Dash"), 1, `one Dash button: ${shown()}`);
      t.equal(named("Disengage"), 1, `one Disengage button: ${shown()}`);
      t.ok(!hq('[data-fp="goaldash"]'), "no With row Dash");
      await clickMap(0, 5);
      await h.apply();
      await until(() => getPlan(ft)?.goal?.choice === "disengageDash", () => `plan: ${JSON.stringify(ft.getFlag(MODULE_ID, "plan"))}`);
    });
  }, { proposals: false });

  const usedFlags = ["goalUses", "goalUsedAt", "mostUsed"];

  const clearUsed = async () => { for (const k of usedFlags) await ft.actor.unsetFlag(MODULE_ID, k); };

  const usedRow = () => Array.from(document.querySelectorAll(`${BAR} [data-row="g-used"] button[data-fp^="goal-"]`), b => b.dataset.fp).join(",");

  // The test's player ownership is faked on the token only (selftest.mjs): the counts need it on the actor.
  const owned = async fn => {
    Object.defineProperty(ft.actor, "hasPlayerOwner", { get: () => true, configurable: true });
    try { await clearUsed(); await fn(); } finally { await clearUsed(); delete ft.actor.hasPlayerOwner; }
  };

  const retreatApply = async () => {
    const row = '[data-fp="choice"][data-choice="disengageMove"]';
    await press(t, "goal-retreat");
    await until(() => hq(row), () => `Retreat card (bar shows: ${shown()})`);
    await press(t, "choice", row);
    await until(() => hq(row)?.getAttribute("aria-pressed") === "true", "Disengage on");
    await clickMap(0, 5);
    await h.apply();
    await until(() => !hq('[data-fp="apply"]'), "planner closed");
  };

  await h.layoutStep("Most used bar: Apply counts the goal once a turn; a goal backed out of with Esc is not counted", async () => {
    // asserts: scripts/planner.mjs:145 (counts on Apply), scripts/most-used.mjs:15 (once a turn)
    await walkFixes([], async () => {
      const uses = () => JSON.stringify(ft.actor.getFlag(MODULE_ID, "goalUses") ?? null);
      await owned(async () => {
        await retreatApply();
        await h.waitIs(t, "counted on Apply", () => ft.actor.getFlag(MODULE_ID, "goalUses") ?? null, { retreat: 1 });
        await press(t, "goal-dodge");
        await until(() => hq('[data-fp="apply"]'), () => `Dodge planner (bar shows: ${shown()})`);
        await pressKey("Escape");
        await until(() => !hq('[data-fp="apply"]'), "planner closed");
        await press(t, "goal-dodge");
        await until(() => hq('[data-fp="apply"]'), () => `Dodge planner (bar shows: ${shown()})`);
        await h.pickCreature(t, gt);
        await until(() => !hq('[data-fp="apply"]'), "planner closed by switching creature");
        await h.selectToken(ft);
        await retreatApply();
        await h.pause(500);
        t.equal(uses(), JSON.stringify({ retreat: 1 }), "second Apply the same turn, and Dodge never counted (Esc, switching creature)");
      });
    });
  }, { proposals: false });

  await h.layoutStep("Most used bar: the row holds still mid-turn and changes at the next turn start", async () => {
    // asserts: scripts/main.mjs:117 (snapshot), scripts/most-used.mjs:9 (row)
    await walkFixes([], async () => {
      await owned(async () => {
        await ft.actor.setFlag(MODULE_ID, "goalUses", { dodge: 4, retreat: 4 });
        await ft.actor.setFlag(MODULE_ID, "mostUsed", ["dodge"]);
        await until(() => usedRow() === "goal-dodge", () => `Most used shows Dodge: "${usedRow()}" (bar shows: ${shown()})`);
        await retreatApply();
        await h.waitIs(t, "Retreat counted", () => ft.actor.getFlag(MODULE_ID, "goalUses")?.retreat, 5);
        t.equal(usedRow(), "goal-dodge", "no change mid-turn");
        t.equal(JSON.stringify(ft.actor.getFlag(MODULE_ID, "mostUsed")), JSON.stringify(["dodge"]), "snapshot unchanged");
        await h.turnOf(gt);
        await h.turnOf(ft);
        await h.waitIs(t, "snapshot at the turn start", () => ft.actor.getFlag(MODULE_ID, "mostUsed"), ["retreat", "dodge"]);
        await h.selectToken(ft);
        await until(() => usedRow() === "goal-retreat,goal-dodge", () => `Most used row: "${usedRow()}" (bar shows: ${shown()})`);
        t.ok(!document.querySelector(`${BAR} [data-row="g-away"] [data-fp="goal-retreat"]`), `Retreat is not also in Get away: ${shown()}`);
      });
    });
  }, { proposals: false });

  await t.step("Familiar sight setting: Table Rules sets it and Flight Plan reads the same value, put back after", async () => {
    // asserts: scripts/features.mjs:195 (setting), scripts/features.mjs:261 (Table Rules row)
    if (!game.modules.get("table-rules")?.active) t.notRun("Table Rules is not active in this world");
    const hub = game.modules.get("table-rules").api;
    // Table Rules 0.2.0 api.applyChanges is the write its window saves with (table-rules scripts/sync.mjs:53).
    if (typeof hub.applyChanges !== "function") t.notRun("Table Rules is older than 0.2.0");
    const was = game.settings.get(MODULE_ID, "familiarSight");
    try {
      await game.settings.set(MODULE_ID, "familiarSight", "off");
      await hub.applyChanges([{ moduleId: MODULE_ID, key: "familiarSight", value: "both" }], { notice: "gm" });
      await h.waitIs(t, "Flight Plan's value", () => game.settings.get(MODULE_ID, "familiarSight"), "both");
      const rule = hub.rules().find(m => m.moduleId === MODULE_ID)?.rules?.find(r => r.key === "familiarSight");
      t.equal(rule?.value, "both", `Table Rules reads the same: ${JSON.stringify(rule)}`);
    } finally { await game.settings.set(MODULE_ID, "familiarSight", was); }
    t.equal(game.settings.get(MODULE_ID, "familiarSight"), was, "put back");
  });

  await t.step("Layout: a two-line row keeps line 2 inside its button", async () => {
    // asserts: styles/flight-plan.css .fp-opt, .fp-l1, .fp-l2 (a row of two lines is as tall as both)
    const own = !document.getElementById("flight-plan-panel");
    const host = document.getElementById("flight-plan-panel") ?? Object.assign(document.body.appendChild(document.createElement("div")), { id: "flight-plan-panel" });
    const card = host.appendChild(document.createElement("div"));
    card.className = "fp-card";
    card.innerHTML = '<button class="fp-opt"><span class="fp-l1">Mind Spike</span><small class="fp-l2">Action, Concentration</small></button>';
    try {
      const b = card.querySelector("button").getBoundingClientRect();
      const l1 = card.querySelector(".fp-l1").getBoundingClientRect();
      const l2 = card.querySelector(".fp-l2").getBoundingClientRect();
      t.ok(b.height > 0 && l1.height > 0 && l2.height > 0, `the test row is laid out, not hidden: ${b.height}, ${l1.height}, ${l2.height}`);
      t.ok(b.height >= l1.height + l2.height - 0.5, `the row (${b.height}) is as tall as both lines (${l1.height} + ${l2.height})`);
      t.ok(l2.bottom <= b.bottom + 0.5, `line 2 bottom ${l2.bottom} is inside the button bottom ${b.bottom}`);
      t.ok(l2.top >= l1.bottom - 0.5, `line 2 top ${l2.top} starts below line 1 bottom ${l1.bottom}`);
    } finally { card.remove(); if (own) host.remove(); }
  });
}
