/*
 * Flight Plan self-test, goal steps: Help allies, Summon, Protect, Illusion, the Goals bar, familiar and Bestial Spirit bars, Flanking and the reach ring.
 * Run by goalSteps (selftest-goal-steps.mjs) with `g`, the shared goal context. Split from selftest-bar.mjs (FP-6).
 */
import { MODULE_ID } from "./movement-log.mjs";
import { isPlanning, stopPlanning } from "./planner.mjs";
import { getPlan } from "./plan.mjs";
import { usesFor } from "./goals.mjs";
import { level2, level3 } from "./goal-tree.mjs";
import { summaryFor } from "./goal-scene.mjs";
import { setMaster } from "./selftest-master.mjs";
import { turnFor } from "./turn-core.mjs";
import { preEndTurn } from "./coach.mjs";
import { subject } from "./panel-state.mjs";
import { isDismissed } from "./dismiss.mjs";
import { closeCreatures, decorateTracker, openCreatures, viewAs } from "./creatures.mjs";
import { traitKey } from "./creatures-core.mjs";

/** The reach ring drawings on the canvas (planner-draw.mjs drawReach), one per loaded copy of Flight Plan. */
export const reachDrawings = () => (canvas.interface?.children ?? []).filter(c => c.name === "flight-plan-reach" && !c.destroyed);
/** What each reach ring drawing says, as "Test Goblin 10 ft / Test Ally 5 ft". */
export const reachWords = () => reachDrawings().map(c => (c.fpLabels ?? []).join(" / "));

export async function allySteps(t, h, g) {
  const { BAR, SQ, cleanStep, clickMap, fighter, ft, goblin, gt, place, press, shown, until, pressKey, equip, useId, idsIn, rowText, status, get, fullMove, hq, square } = g;

  /** The test ally joins the fight for one step: only allies in the combat count (05b 18.4). */
  const withAlly = async fn => {
    const combatants = () => Array.from(h.combat.combatants).filter(c => c.tokenId === h.ally.id);
    const joined = combatants().length > 0;
    const was = { x: h.ally._source.x, y: h.ally._source.y };
    if (!joined) await h.combat.createEmbeddedDocuments("Combatant", [{ tokenId: h.ally.id, sceneId: h.ally.parent.id, actorId: h.ally.actorId }]);
    try { await fn(); }
    finally {
      if (!joined) await h.combat.deleteEmbeddedDocuments("Combatant", combatants().map(c => c.id));
      await place(h.ally, was.x / SQ, was.y / SQ);
    }
  };

  await cleanStep("Help allies: a Poisoned ally in the combat shows End a condition with Lesser Restoration; cured: not", async () => {
    const made = await t.items(fighter, "dnd5e.spells24", ["Lesser Restoration"]);
    for (const i of made) await i.update({ "system.prepared": 1 });
    try {
      await withAlly(async () => {
        t.ok(!summaryFor(ft).allyConditions.includes("poisoned"), `before: ${summaryFor(ft).allyConditions}`);
        await h.ally.actor.toggleStatusEffect("poisoned", { active: true });
        await until(() => summaryFor(ft).allyConditions.includes("poisoned"), () => `ally poisoned: ${summaryFor(ft).allyConditions}`);
        t.ok(idsIn("help").includes("endCondition"), `Help allies: ${idsIn("help")}`);
        const row = level3("endCondition", "poisoned", summaryFor(ft)).find(r => r.name === "Lesser Restoration");
        t.equal(row?.when, "Bonus Action", `the pack's Lesser Restoration: ${JSON.stringify(row)}`);
        await h.ally.actor.toggleStatusEffect("poisoned", { active: false });
        await until(() => !summaryFor(ft).allyConditions.includes("poisoned"), () => `cured: ${summaryFor(ft).allyConditions}`);
      });
    } finally {
      await h.ally.actor.toggleStatusEffect("poisoned", { active: false });
      for (const i of made) await i.delete();
    }
  });

  await cleanStep("Help allies: an ally asleep from the pack's Sleep effect can be shaken awake; at 0 HP: not", async () => {
    const made = await t.items(fighter, "dnd5e.spells24", ["Sleep"]);
    const effects = () => Array.from(h.ally.actor.effects).filter(e => e.name === "Sleeping");
    const hp = h.ally.actor.system.attributes.hp.value;
    try {
      await withAlly(async () => {
        const source = Array.from(made[0].effects).find(e => e.name === "Sleeping");
        t.ok(source, `Sleep has its effect: ${Array.from(made[0].effects, e => e.name)}`);
        t.ok(!summaryFor(ft).allyConditions.includes("spellbound"), `before: ${summaryFor(ft).allyConditions}`);
        // As the card's Apply does: a copy of the spell's effect on the target, with the spell as its origin.
        await h.ally.actor.createEmbeddedDocuments("ActiveEffect", [{ ...source.toObject(), origin: source.uuid, transfer: false, disabled: false }]);
        await until(() => summaryFor(ft).allyConditions.includes("spellbound"), () => `asleep: ${summaryFor(ft).allyConditions}, statuses ${Array.from(h.ally.actor.statuses)}`);
        t.ok(level3("endCondition", "spellbound", summaryFor(ft)).some(r => r.name === "Shake them awake"), "Shake them awake");
        await h.ally.actor.update({ "system.attributes.hp.value": 0 });
        await until(() => !summaryFor(ft).allyConditions.includes("spellbound"), () => `at 0 HP: ${summaryFor(ft).allyConditions}`);
        t.ok(summaryFor(ft).downAlly, "that is Stabilize");
      });
    } finally {
      await h.ally.actor.update({ "system.attributes.hp.value": hp });
      if (effects().length) await h.ally.actor.deleteEmbeddedDocuments("ActiveEffect", effects().map(e => e.id));
      for (const i of made) await i.delete();
    }
  });

  await cleanStep("Summon by name: the pack's Mage Hand shows no Summon goal; Find Steed shows it as A steed", async () => {
    t.ok(!idsIn("help").includes("summon"), `before: ${idsIn("help")}`);
    const made = await t.items(fighter, "dnd5e.spells24", ["Mage Hand"]);
    try {
      t.ok(!idsIn("help").includes("summon"), `with Mage Hand: ${idsIn("help")}`);
      made.push(...await t.items(fighter, "dnd5e.spells24", ["Find Steed"]));
      for (const i of made) await i.update({ "system.prepared": 1 });
      t.ok(idsIn("help").includes("summon"), `with Find Steed (cast as an action, not dropped): ${idsIn("help")}`);
      t.ok(level2("summon", summaryFor(ft)).some(c => c.label === "A steed"), JSON.stringify(level2("summon", summaryFor(ft))));
    } finally { for (const i of made) await i.delete(); }
  });

  await h.layoutStep("Help bar: Help action, the ally, the goblin, first spot, its square, Apply saves the goal", async () => {
    const was = { x: ft._source.x, y: ft._source.y, gx: gt._source.x, gy: gt._source.y };
    try {
      await withAlly(async () => {
        await place(ft, 2, 5);
        await place(gt, 5, 5);
        await place(h.ally, 6, 4);
        await fullMove();
        await h.selectToken(ft);
        await press(t, "goal-help");
        await until(() => hq('[data-fp="choice"][data-choice="attack"]'), () => `level 2 (bar shows: ${shown()})`);
        await press(t, "choice", '[data-fp="choice"][data-choice="attack"]');
        const ally = `[data-fp="sally"][data-token="${h.ally.id}"]`;
        await until(() => hq(ally), () => `Which ally: ${hq(".fp-goal")?.textContent}`);
        await press(t, "sally", ally);
        const foe = `[data-fp="senemy"][data-token="${gt.id}"]`;
        await until(() => hq(foe), () => `Which enemy: ${hq(".fp-goal")?.textContent}`);
        await press(t, "senemy", foe);
        await until(() => hq('[data-fp="sspot"][data-spot="0"]'), () => `spots: ${hq(".fp-goal")?.textContent}`);
        t.ok(hq('[data-fp="sspot"][data-spot="0"]').offsetParent, "the first spot row is visible");
        const [sx, sy] = square(hq('[data-fp="sspot"][data-spot="0"]').dataset.stand);
        t.equal(Math.max(Math.abs(sx - 5), Math.abs(sy - 5)), 1, `within 5 ft of the goblin: ${sx},${sy}`);
        await press(t, "sspot", '[data-fp="sspot"][data-spot="0"]');
        await until(() => hq('[data-fp="sspot"][data-spot="0"][aria-pressed="true"]'), "the spot is picked");
        await clickMap(sx, sy);
        await h.apply();
        await until(() => getPlan(ft)?.goal?.id === "help", () => `plan: ${JSON.stringify(ft.getFlag(MODULE_ID, "plan"))}`);
        const plan = getPlan(ft);
        t.equal(JSON.stringify({ choice: plan.goal.choice, target: plan.goal.target }), JSON.stringify({ choice: "attack", target: "Test Ally" }), JSON.stringify(plan.goal));
        const last = plan.legs[0].waypoints.at(-1);
        t.equal(`${last.x / SQ},${last.y / SQ}`, `${sx},${sy}`, `the path ends on the spot: ${JSON.stringify(plan.legs)}`);
      });
    } finally {
      await pressKey("Escape");
      await ft.unsetFlag(MODULE_ID, "plan");
      await place(ft, was.x / SQ, was.y / SQ);
      await place(gt, was.gx / SQ, was.gy / SQ);
    }
  }, { proposals: false });

  await h.layoutStep("Protect bar: pick the ally, first guard spot between them and the goblin, its square, Apply", async () => {
    const was = { x: ft._source.x, y: ft._source.y, gx: gt._source.x, gy: gt._source.y };
    try {
      await withAlly(async () => {
        await place(ft, 5, 6);
        await place(h.ally, 6, 4);
        await place(gt, 8, 4);
        await fullMove();
        await h.selectToken(ft);
        await press(t, "goal-protect");
        const ally = `[data-fp="choice"][data-choice="${h.ally.id}"]`;
        await until(() => hq(ally), () => `Pick the ally (bar shows: ${shown()})`);
        await press(t, "choice", ally);
        await until(() => hq('[data-fp="sspot"][data-spot="0"]'), () => `guard spots: ${hq(".fp-goal")?.textContent}`);
        const [sx, sy] = square(hq('[data-fp="sspot"][data-spot="0"]').dataset.stand);
        t.equal(`${sx},${sy}`, "7,4", "between the ally and the goblin, touching both");
        await press(t, "sspot", '[data-fp="sspot"][data-spot="0"]');
        await until(() => hq('[data-fp="sspot"][data-spot="0"][aria-pressed="true"]'), "the spot is picked");
        await clickMap(sx, sy);
        await h.apply();
        await until(() => getPlan(ft)?.goal?.id === "protect", () => `plan: ${JSON.stringify(ft.getFlag(MODULE_ID, "plan"))}`);
        const plan = getPlan(ft);
        t.equal(plan.goal.target, "Test Ally", JSON.stringify(plan.goal));
        const last = plan.legs[0].waypoints.at(-1);
        t.equal(`${last.x / SQ},${last.y / SQ}`, "7,4", `the path ends on the guard spot: ${JSON.stringify(plan.legs)}`);
      });
    } finally {
      await pressKey("Escape");
      await ft.unsetFlag(MODULE_ID, "plan");
      await place(ft, was.x / SQ, was.y / SQ);
      await place(gt, was.gx / SQ, was.gy / SQ);
    }
  }, { proposals: false });

  await h.layoutStep("Summon bar: A helper, Unseen Servant, a spot beside the fighter is offered and picked", async () => {
    const made = await t.items(fighter, "dnd5e.spells24", ["Unseen Servant"]);
    for (const i of made) await i.update({ "system.prepared": 1 });
    try {
      await fullMove();
      await h.selectToken(ft);
      await press(t, "goal-summon");
      await until(() => hq('[data-fp="choice"][data-choice="helper"]'), () => `level 2 (bar shows: ${shown()})`);
      await press(t, "choice", '[data-fp="choice"][data-choice="helper"]');
      await until(() => hq('[data-fp="card"][data-card="Unseen Servant"]'), () => `level 3: ${hq(".fp-goal")?.textContent}`);
      await press(t, "card", '[data-fp="card"][data-card="Unseen Servant"]');
      await until(() => hq('[data-fp="sspot"][data-spot="0"]'), () => `where it appears: ${hq(".fp-goal")?.textContent}`);
      const [sx, sy] = square(hq('[data-fp="sspot"][data-spot="0"]').dataset.stand);
      t.equal(Math.max(Math.abs(sx - ft._source.x / SQ), Math.abs(sy - ft._source.y / SQ)), 1, `beside the fighter: ${sx},${sy}`);
      await press(t, "sspot", '[data-fp="sspot"][data-spot="0"]');
      await until(() => hq('[data-fp="sspot"][data-spot="0"][aria-pressed="true"]'), "the spot is picked");
    } finally {
      await pressKey("Escape");
      for (const i of made) await i.delete();
    }
  });

  await h.layoutStep("Illusion bar: Silent Image gives Frighten or entrance with its image of a creature; no Deceive without Disguise Self", async () => {
    const made = await t.items(fighter, "dnd5e.spells24", ["Silent Image"]);
    for (const i of made) await i.update({ "system.prepared": 1 });
    try {
      // The bar does not redraw when an item is added: select the fighter again, as a person would.
      await h.selectToken(ft);
      await press(t, "goal-illusion");
      await until(() => hq('[data-fp="choice"][data-choice="frighten"]'), () => `level 2 (bar shows: ${shown()})`);
      t.equal([...document.querySelectorAll(`${BAR} [data-fp="choice"]`)].map(b => b.dataset.choice).join(","), "block,lure,frighten,intimidate", "rows for Silent Image only");
      await press(t, "choice", '[data-fp="choice"][data-choice="frighten"]');
      const card = '[data-fp="card"][data-card="Silent Image"]';
      await until(() => hq(card), () => `level 3: ${hq(".fp-goal")?.textContent}`);
      t.ok(hq(card).offsetParent && hq(card).querySelector(".fp-l2")?.textContent.includes("an image of a creature"), `line 2: ${hq(card).textContent}`);
    } finally {
      await pressKey("Escape");
      for (const i of made) await i.delete();
    }
  }, { proposals: false });

  await h.layoutStep("Goals bar: Attack asks With and Target; Dash lights 8 squares; the goal is saved with the plan", async () => {
    const made = await equip(fighter, ["Longsword", "Glaive"]);
    try {
      await place(gt, 9, 5);
      await press(t, "goal-attack");
      await until(() => document.querySelector(`${BAR} [data-fp="use"]`), () => `With row on the bar (bar shows: ${shown()})`);
      // Exactly the module's list (the fighter also keeps an earlier step's Shocking Grasp), with both new weapons first.
      const listed = usesFor(ft, "attack").map(u => u.name.split(" ")[0]).join(",");
      const ours = usesFor(ft, "attack").filter(u => made.some(i => i.id === u.id)).map(u => u.name).sort().join(","); // the list follows the actor's item order, which the pack gives
      t.equal(rowText("use"), listed, "With row, shown, the same as usesFor");
      t.equal(ours, "Glaive,Longsword", `the step's own weapons (both listed): ${ours}`);
      t.ok(status().includes("Pick the weapon or spell"), `asks for the weapon: "${status()}"`);
      // 0.70.0: the card's Next line follows the rows, With then Target, and one press on the creature targets it.
      const nextLine = () => hq(".fp-next")?.textContent ?? "";
      t.equal(nextLine(), "Next: With", "the card asks for the weapon first, as the status line does");
      await press(t, "use", `[data-fp="use"][data-use="${useId("Longsword").id}"]`);
      await until(() => document.querySelector(`${BAR} [data-fp="aim"]`), () => `Target row (bar shows: ${shown()})`);
      await until(() => nextLine() === "Next: Target", () => `the weapon picked, the card asks for the target: "${nextLine()}"`);
      t.equal(rowText("aim"), "Test", "Target row: Test Goblin only, shown");
      t.equal(document.querySelector(`${BAR} [data-fp="aim"]`)?.textContent, "Test Goblin", "target name");
      t.ok(!hq('.fp-aim [data-fp="ctarget"]'), "one button per creature in the Target row, no crosshair beside it");
      await press(t, "aim", `[data-fp="aim"][data-token="${gt.id}"]`);
      await until(() => nextLine() === "Next: Where", () => `both picked, the card asks where: "${nextLine()}"`);
      t.equal(game.user.targets.size, 0, "0.71.0: the pick puts no target mark on the goblin (every user would see it)");
      await until(() => status().includes("No square serves this goal"), () => `nothing within 30 ft: "${status()}"`);
      t.ok(get("goaldash")?.offsetParent, `Dash shown (bar shows: ${shown()})`);
      await press(t, "goaldash");
      await until(() => status().includes("8 squares lit"), () => `with Dash, lit count on the bar: "${status()}"`);
      t.equal(get("goaldash")?.getAttribute("aria-pressed"), "true", "Dash marked");
      await clickMap(8, 5);
      await press(t, "apply");
      const want = JSON.stringify({ id: "attack", label: "Attack", use: "Longsword", target: "Test Goblin" });
      await until(() => JSON.stringify(getPlan(ft)?.goal) === want, () => `goal saved with the plan: ${JSON.stringify(getPlan(ft))}`);
      t.equal(getPlan(ft)?.legs?.[0]?.waypoints?.at(-1)?.x, 8 * SQ, "the clicked square is the plan's last point");
      t.equal(game.user.targets.size, 0, "0.71.0: no target mark after Apply either");
      // 0.71.0: using the attack (dnd5e's own Longsword attack activity) targets the goblin, so its usage card names it.
      const sword = made.find(i => i.name === "Longsword");
      const before = new Set(game.messages.contents.map(m => m.id));
      const used = sword.system.activities.find(a => a.type === "attack").use({ subsequentActions: false, consume: false }, { configure: false });
      const usage = () => game.messages.contents.find(m => !before.has(m.id) && m.getAssociatedItem?.()?.name === "Longsword");
      // Table Check (when active) asks first: the goblin is out of reach until the planned move runs. Continue uses it.
      await until(() => {
        for (const app of foundry.applications.instances.values()) {
          if (app.title !== "Check your targets") continue;
          [...app.element?.querySelectorAll("button[data-action]") ?? []].find(b => b.textContent.trim() === "Continue")?.click();
        }
        return usage();
      }, "the Longsword's usage card");
      await used;
      t.equal(JSON.stringify(Array.from(usage().system.targets ?? [], x => x.token)), JSON.stringify([gt.uuid]), "the usage card aims at the goblin");
    } finally { for (const i of made) await i.delete(); }
  }, { proposals: false });

  await h.layoutStep("Goals bar: the mastered weapon row says its mastery; with Extra Attack it counts Attack 1 of 2, and the turn row lists the turn", async () => {
    // asserts: scripts/panel-items.mjs:154, scripts/panel.mjs:57, scripts/panel.mjs:92, scripts/attacks.mjs:13, scripts/turn.mjs:82, scripts/turn.mjs:110, scripts/turn.mjs:139, scripts/turn-panel.mjs:25, scripts/turn-panel.mjs:66
    const before = [...(fighter.system.traits?.weaponProf?.mastery?.value ?? [])];
    const made = [...await equip(fighter, ["Warhammer", "Club"]), ...await t.items(fighter, "dnd5e.classes24", ["Extra Attack"])];
    try {
      await h.fresh();
      await fighter.update({ "system.traits.weaponProf.mastery.value": ["warhammer"] });
      await ft.unsetFlag("flight-plan", "turn");
      await h.selectToken(ft); // the bar does not redraw when an item is added
      await press(t, "goal-attack");
      await until(() => document.querySelector(`${BAR} [data-fp="use"]`), () => `With row on the bar (bar shows: ${shown()})`);
      const row = name => hq(`[data-fp="use"][data-use="${useId(name).id}"]`);
      const words = "Push: hit, push it up to 10 ft away (Large or smaller)";
      t.ok(row("Warhammer")?.textContent.includes(words) && row("Warhammer").querySelector(".fp-l3")?.offsetParent, `Warhammer row: "${row("Warhammer")?.textContent}"`);
      const l3 = row("Warhammer").querySelector(".fp-l3").getBoundingClientRect(), whole = row("Warhammer").getBoundingClientRect();
      t.ok(l3.top >= whole.top + 10, `the words are on their own line: ${Math.round(l3.top - whole.top)} px below the row's top`);
      t.ok(row("Club") && !row("Club").querySelector(".fp-l3") && !row("Club").textContent.includes(":"), `Club is not mastered: "${row("Club")?.textContent}"`);
      t.equal(hq(".fp-row[data-row=\"what\"] .fp-pill")?.textContent, "With what · Attack 1 of 2", "the With pill");
      await press(t, "use", `[data-fp="use"][data-use="${useId("Warhammer").id}"]`);
      await press(t, "aim", `[data-fp="aim"][data-token="${gt.id}"]`);
      await press(t, "apply");
      const labels = () => [...document.querySelectorAll(`${BAR} .fp-step-label`)].map(x => x.textContent);
      const want = ["Attack 1 of 2, Test Goblin", "Next: If you hit: Push 10 ft", "Attack 2 of 2, Test Goblin"];
      await h.waitIs(t, "the turn row after Apply", labels, want);
      const row0 = hq('[data-fp="turnrow"]');
      t.ok(row0.offsetParent && (row0.compareDocumentPosition(hq("[data-fp-ask]")) & Node.DOCUMENT_POSITION_FOLLOWING), "the turn row is above What do you want to do?");
      const chips = () => [...document.querySelectorAll(`${BAR} .fp-step`)];
      t.ok(chips()[0].querySelector(".fa-check") && !chips()[0].querySelector('[data-fp="stepx"]'), "the made attack has a check and no x");
      t.ok(chips()[1].querySelector('[data-fp="stepx"]')?.offsetParent && chips()[2].querySelector('[data-fp="stepx"]')?.offsetParent, "steps still to do have an x");
      // A drop that breaks a rule slides back with one line.
      const data = new DataTransfer();
      chips()[1].dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: data }));
      chips()[0].dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: data }));
      await h.waitIs(t, "the drag rule's line", () => hq("[data-fp-refused]")?.textContent ?? "", "If you hit: Push 10 ft needs Attack 1 of 2 before it.");
      t.equal(labels().join(" | "), want.join(" | "), "nothing moved");
      // Pressing a step still to do opens its goal with the picks kept.
      await press(t, "step", `[data-fp="step"][data-step="${chips()[2].dataset.step}"]`);
      await until(() => hq(".fp-row[data-row=\"what\"] .fp-pill")?.textContent === "With what · Attack 2 of 2", () => `Attack again (bar shows: ${shown()})`);
      t.ok(!hq('[data-fp="turnrow"]'), "no turn row while planning");
      t.equal(row("Warhammer")?.getAttribute("aria-pressed"), "true", "the same weapon is picked");
      t.equal(hq(`[data-fp="aim"][data-token="${gt.id}"]`)?.getAttribute("aria-pressed"), "true", "the same target is picked");
      await press(t, "apply");
      await until(() => chips().length === 3 && chips()[2].querySelector(".fa-check"), () => `the second attack made (bar shows: ${shown()})`);
    } finally {
      if (isPlanning()) await stopPlanning(false); // a failed step leaves the planner open
      await ft.unsetFlag("flight-plan", "turn");
      await fighter.update({ "system.traits.weaponProf.mastery.value": before });
      for (const i of made) await i.delete();
    }
  }, { proposals: false });

  await h.layoutStep("Turn row: the roll fills hit or miss, asks with no target, redraws when the target moves or is Prone, x removes", async () => {
    // asserts: scripts/turn.mjs:146, scripts/turn.mjs:179, scripts/turn.mjs:135, scripts/turn.mjs:134, scripts/turn-core.mjs:221, scripts/turn-core.mjs:254, scripts/turn-core.mjs:205, scripts/turn-core.mjs:294, scripts/turn-panel.mjs:17, scripts/turn-panel.mjs:25
    const before = { mastery: [...(fighter.system.traits?.weaponProf?.mastery?.value ?? [])], str: fighter.system.abilities.str.value, ac: foundry.utils.deepClone(goblin._source.system.attributes.ac) };
    const made = [...await equip(fighter, ["Warhammer", "Greatsword"]), ...await t.items(fighter, "dnd5e.classes24", ["Extra Attack"])];
    // This turn's steps only: after a new turn the flag keeps the old row until the next goal is written, and a wait
    // on the raw flag passes on it at once (batch D d2f5c87: the roll ran before the row was there).
    const steps = () => turnFor(ft, game.combat).steps;
    const ifHit = () => steps().find(s => s.kind === "ifHit");
    const chip = id => hq(`.fp-step[data-step="${id}"]`);
    const chipWords = id => chip(id)?.querySelector(".fp-step-label")?.textContent ?? "";
    const goblinAc = flat => goblin.update({ "system.attributes.ac": { calc: "flat", flat } });
    // Table Check asks first when there is no target or it is out of reach: rollAttack returns at once and rolls on Continue.
    // WM5E asks which way to push after a hit: closed here, the step moves the goblin itself.
    const direction = () => [...foundry.applications.instances.values()].filter(app => /: direction$/.test(app.title ?? ""));
    // push: a hit with a Push weapon, so WM5E (when active) opens its direction window.
    const roll = async (name, die, { push = false } = {}) => {
      t.fixDice(die);
      const activity = fighter.items.get(useId(name).id).system.activities.contents.find(a => a.type === "attack");
      let fired = false;
      const hook = Hooks.once("dnd5e.rollAttackV2", () => { fired = true; });
      const done = activity.rollAttack({}, { configure: false });
      try {
        await t.until(() => {
          for (const app of foundry.applications.instances.values()) {
            if (app.title !== "Check your targets") continue;
            [...app.element?.querySelectorAll("button[data-action]") ?? []].find(b => b.textContent.trim() === "Continue")?.click();
          }
          return fired;
        }, `${name} attack rolled`, { timeout: 10000, interval: 200 });
        await done;
        t.ok(fired, `${name} attack rolled`);
      } finally { Hooks.off("dnd5e.rollAttackV2", hook); }
      // The window may not come (a WM5E setting): wait for it no longer than the old 1.5 s pause, then close it.
      if (push && game.modules.get("wm5e-auto-masteries")?.active) {
        await t.until(() => direction().length, "the WM5E push direction window", { timeout: 1500 }).catch(() => {});
      } else await t.idle();
      for (const app of direction()) await app.close();
    };
    const attack = async (name, { aim = true } = {}) => {
      await h.selectToken(ft);
      await press(t, "goal-attack");
      await until(() => hq('[data-fp="use"]'), () => `With row on the bar (bar shows: ${shown()})`);
      await press(t, "use", `[data-fp="use"][data-use="${useId(name).id}"]`);
      if (aim) await press(t, "aim", `[data-fp="aim"][data-token="${gt.id}"]`);
    };
    try {
      await h.fresh();
      await fighter.update({ "system.traits.weaponProf.mastery.value": ["warhammer", "greatsword"], "system.abilities.str.value": 16 });
      await goblinAc(15);
      // 15 ft apart: Attack with a move to the square beside it.
      await place(gt, 4, 5);
      await attack("Warhammer");
      await clickMap(3, 5);
      await press(t, "apply");
      await until(() => steps().length === 4, () => `Move, Attack, If you hit, Attack: ${JSON.stringify(steps())}`);
      t.equal(steps().map(s => s.kind).join(" "), "move attack ifHit attack", "the steps of the turn");
      const [move, first, hit, second] = steps().map(s => s.id);
      await h.waitIs(t, "the planned move", () => chipWords(move), "Next: Move 10 ft");
      gt.object.setTarget(true, { releaseOthers: true });
      await roll("Warhammer", 0.22, { push: true });
      await until(() => steps().find(s => s.id === first)?.result === "hit", () => `attack 1 is a hit: ${JSON.stringify(steps())}`);
      await h.waitIs(t, "If you hit, until the push lands", () => chipWords(hit), "Push 10 ft (WM5E)");
      await place(gt, 6, 5);
      await until(() => ifHit()?.done, () => `the push landed when the goblin moved: ${JSON.stringify(ifHit())}`);
      await h.waitIs(t, "the move follows the goblin, 5 ft short of it", () => chipWords(move), "Next: Move 20 ft");
      t.ok(!chip(second).textContent.includes("Out of reach"), `no Out of reach with the move planned: "${chip(second).textContent}"`);
      await gt.actor.toggleStatusEffect("prone", { active: true });
      await h.waitIs(t, "the Prone line", () => chip(second)?.querySelector(".fp-step-note")?.textContent ?? "", "Prone: Advantage within 5 ft, Disadvantage farther");
      await gt.actor.toggleStatusEffect("prone", { active: false });
      await h.waitIs(t, "the Prone line goes", () => (chip(second) ? chip(second).querySelector(".fp-step-note")?.textContent ?? "" : "no chip"), "");
      await press(t, "stepx", `[data-fp="stepx"][data-step="${move}"]`);
      await until(() => !steps().some(s => s.kind === "move") && !chip(move), () => `the move is gone: ${JSON.stringify(steps())}`);
      await h.waitIs(t, "no move left: out of reach", () => chip(second)?.querySelector(".fp-step-red")?.textContent ?? "", "Out of reach: move first");

      // A new turn clears the row. A miss with a Graze weapon.
      await h.fresh();
      await h.selectToken(ft);
      await until(() => hq('[data-fp="turnrow"]') && !hq(".fp-step"), () => `the row is empty at the turn start (bar shows: ${shown()})`);
      await goblinAc(16);
      await attack("Greatsword");
      await press(t, "apply");
      await until(() => ifHit(), () => `the Graze step: ${JSON.stringify(steps())}`);
      gt.object.setTarget(true, { releaseOthers: true });
      await roll("Greatsword", 0.53);
      await h.waitIs(t, "the miss", () => chipWords(ifHit().id), "Missed. Graze: 3 damage");
      t.ok(!steps().at(-1).done, "the next attack is still to do");

      // No target: the step asks. No creature picked on the bar, so Flight Plan targets none at the roll (0.71.0).
      await h.fresh();
      await attack("Warhammer", { aim: false });
      await press(t, "apply");
      await until(() => ifHit(), () => `the If you hit step: ${JSON.stringify(steps())}`);
      gt.object.setTarget(false, {});
      await roll("Warhammer", 0.22);
      await until(() => hq('[data-fp="ifhit-yes"]')?.offsetParent && hq('[data-fp="ifhit-no"]')?.offsetParent, () => `Hit and Missed buttons (bar shows: ${shown()})`);
      await press(t, "ifhit-no");
      await until(() => ifHit()?.result === "miss", () => `pressed Missed: ${JSON.stringify(ifHit())}`);
    } finally {
      if (isPlanning()) await stopPlanning(false);
      gt.object?.setTarget(false, {});
      await gt.actor.toggleStatusEffect("prone", { active: false });
      await ft.unsetFlag("flight-plan", "turn");
      await goblin.update({ "system.attributes.ac": before.ac, "system.attributes.hp.value": goblin.system.attributes.hp.max });
      await fighter.update({ "system.traits.weaponProf.mastery.value": before.mastery, "system.abilities.str.value": before.str });
      for (const i of made) await i.delete();
      await h.fresh();
    }
  }, { proposals: false });

  await h.layoutStep("Goals bar: Bonus Action attack with a second Light weapon lists only Light weapons and lights squares", async () => {
    // asserts: scripts/goal-tree.mjs (bonusAttacks, STEPS.baAttack), scripts/goal-core.mjs (usesForGoal baAttack)
    const made = await equip(fighter, ["Dagger", "Shortsword", "Longsword"]);
    try {
      await place(gt, 7, 5);
      await h.selectToken(ft); // the bar does not redraw when an item is added
      await until(() => hq('[data-fp="goal-baAttack"]'), () => `Bonus Action attack offered with two Light weapons (bar shows: ${shown()})`);
      await press(t, "goal-baAttack");
      const pick = '[data-fp="choice"][data-choice="Second Light weapon"]';
      await until(() => hq(pick), () => `level 2 (bar shows: ${shown()})`);
      await press(t, "choice", pick);
      await until(() => document.querySelector(`${BAR} [data-fp="use"]`), () => `With row on the bar (bar shows: ${shown()})`);
      const ours = usesFor(ft, "baAttack", "Second Light weapon").filter(u => made.some(i => i.id === u.id)).map(u => u.name).sort().join(",");
      t.equal(ours, "Dagger,Shortsword", `Light weapons only, no Longsword: ${ours}`);
      t.equal(rowText("use"), usesFor(ft, "baAttack", "Second Light weapon").map(u => u.name.split(" ")[0]).join(","), "With row, shown, the same as usesFor");
      await press(t, "use", `[data-fp="use"][data-use="${useId("Shortsword").id}"]`);
      await until(() => document.querySelector(`${BAR} [data-fp="aim"]`), () => `Target row (bar shows: ${shown()})`);
      await press(t, "aim", `[data-fp="aim"][data-token="${gt.id}"]`);
      await until(() => /squares? lit|square serves this goal/.test(status()), () => `squares worked out for the Shortsword: "${status()}"`);
    } finally {
      await pressKey("Escape");
      for (const i of made) await i.delete();
    }
  }, { proposals: false });

  await h.layoutStep("Familiar bar: Healing asks Your touch spell or It does it; the touch spell lists Cure Wounds", async () => {
    // asserts: scripts/goal-tree.mjs:151 (familiarChoices), :343 (level2); scripts/panel.mjs:148 (choice rows)
    const hp = h.ally.actor.system.attributes.hp.value;
    const made = await t.items(fighter, "dnd5e.spells24", ["Cure Wounds"]);
    let owl = null, owlActor = null;
    try {
      for (const i of made) await i.update({ "system.prepared": 1 });
      owlActor = await t.actor({ name: "Test Owl", type: "npc", system: { attributes: { hp: { value: 2, max: 2 } } },
        flags: { [MODULE_ID]: { companion: { owner: fighter.uuid, type: "familiar" } } }, prototypeToken: { actorLink: true, disposition: 1 } });
      owl = await t.token(owlActor, { x: 1 * SQ, y: 7 * SQ });
      await h.combat.createEmbeddedDocuments("Combatant", [{ tokenId: owl.id, sceneId: owl.parent.id, actorId: owl.actorId, initiative: 1 }]);
      await withAlly(async () => {
        await h.ally.actor.update({ "system.attributes.hp.value": 0 });
        await until(() => summaryFor(owl).downAlly, () => `an ally at 0 HP: ${JSON.stringify(summaryFor(owl).allies)}`);
        await h.selectToken(owl);
        await until(() => hq('[data-fp="goal-healing"]'), () => `the familiar's Healing (bar shows: ${shown()})`);
        t.ok(!hq('[data-fp="goal-attack"]'), `a familiar never attacks: ${shown()}`);
        await press(t, "goal-healing");
        const choices = () => Array.from(document.querySelectorAll(`${BAR} [data-fp="choice"]`));
        await h.waitIs(t, "level 2 of Healing", () => choices().map(b => b.querySelector(".fp-l1")?.textContent), ["Your touch spell", "It does it"]);
        t.equal(choices().filter(b => b.offsetParent).length, 2, "both rows are visible");
        await press(t, "choice", '[data-fp="choice"][data-choice="touch"]');
        const card = () => hq('[data-fp="card"][data-card="Cure Wounds"]');
        await until(() => card()?.offsetParent, () => `level 3 lists the touch spell: ${hq(".fp-goal")?.textContent}`);
        t.ok(!hq('[data-fp="choice"][data-choice="single"]'), `no Single target step: ${hq(".fp-goal")?.textContent}`);
      });
    } finally {
      await pressKey("Escape");
      await h.ally.actor.update({ "system.attributes.hp.value": hp });
      if (owl) {
        await h.combat.deleteEmbeddedDocuments("Combatant", Array.from(h.combat.combatants).filter(c => c.tokenId === owl.id).map(c => c.id));
        await owl.delete();
      }
      await owlActor?.delete();
      for (const i of made) await i.delete();
      await h.selectToken(ft);
    }
    t.ok(!owl || !ft.parent.tokens.has(owl.id), "the familiar is gone");
  }, { proposals: false });

  await h.layoutStep("Bestial Spirit bar: level 1 offers Attack and Shove, never Grapple", async () => {
    // asserts: scripts/goal-scene.mjs:139 (helper "bestial"), scripts/goal-tree.mjs:161 (bestial goal list)
    let spirit = null, spiritActor = null;
    try {
      spiritActor = await t.actor({ name: "Bestial Spirit", type: "npc", system: { attributes: { hp: { value: 20, max: 20 } }, details: { type: { value: "beast" } } },
        prototypeToken: { actorLink: true, disposition: 1 } });
      spirit = await t.token(spiritActor, { x: 1 * SQ, y: 7 * SQ });
      await h.combat.createEmbeddedDocuments("Combatant", [{ tokenId: spirit.id, sceneId: spirit.parent.id, actorId: spirit.actorId, initiative: 1 }]);
      await h.selectToken(spirit);
      await until(() => hq('[data-fp="goal-attack"]') && !hq('[data-fp="goal-grapple"]'), () => `the spirit's goals (bar shows: ${shown()})`);
      await until(() => hq('[data-fp="goal-attack"]')?.offsetParent, () => `Attack on screen (bar shows: ${shown()})`);
      t.ok(hq('[data-fp="goal-shove"]')?.offsetParent, `Shove is offered: ${shown()}`);
      t.ok(!hq('[data-fp="goal-grapple"]'), `no Grapple: ${shown()}`);
    } finally {
      await pressKey("Escape");
      if (spirit) {
        await h.combat.deleteEmbeddedDocuments("Combatant", Array.from(h.combat.combatants).filter(c => c.tokenId === spirit.id).map(c => c.id));
        await spirit.delete();
      }
      await spiritActor?.delete();
      await h.selectToken(ft);
    }
    t.ok(!spirit || !ft.parent.tokens.has(spirit.id), "the spirit is gone");
  }, { proposals: false });

  await h.layoutStep("Flanking bar: with the house rule on, only the square opposite the ally is marked, and the Where step says so", async () => {
    // asserts: scripts/goals.mjs:128 (flank on a lit square), scripts/planner.mjs:511 (mark drawn), scripts/goal-tree.mjs:427 (Where step)
    const was = { x: ft._source.x, y: ft._source.y, gx: gt._source.x, gy: gt._source.y };
    const rules = { flanking: game.settings.get(MODULE_ID, "flanking"), homebrew: game.settings.get(MODULE_ID, "homebrew") };
    const made = await equip(fighter, ["Longsword"]);
    const planner = () => canvas.interface.children.find(c => c.name === "flight-plan-planner" && !c.destroyed); // M31 ok: emptied below, before this step plans
    const marks = () => (planner()?.fpFlanks ?? []).map(p => `${p.x / SQ},${p.y / SQ}`).sort();
    if (planner()) planner().fpFlanks = []; // an earlier closed planner keeps its drawing
    try {
      await game.settings.set(MODULE_ID, "homebrew", true);
      await game.settings.set(MODULE_ID, "flanking", true);
      await withAlly(async () => {
        await place(ft, 8, 5);
        await place(gt, 5, 5);
        await place(h.ally, 4, 5);
        await fullMove();
        await h.selectToken(ft);
        await press(t, "goal-attack");
        await h.pickUse(useId("Longsword"));
        await press(t, "aim", `[data-fp="aim"][data-token="${gt.id}"]`);
        await h.waitIs(t, "flank marks on the map", marks, ["6,5"]);
        await h.waitHas(t, "the Where step", () => hq(".fp-goal")?.textContent, ["Flank: Flanking (house rule)"]);
      });
    } finally {
      await stopPlanning(false);
      await game.settings.set(MODULE_ID, "flanking", rules.flanking);
      await game.settings.set(MODULE_ID, "homebrew", rules.homebrew);
      await ft.unsetFlag(MODULE_ID, "plan");
      for (const i of made) await i.delete();
      await place(ft, was.x / SQ, was.y / SQ);
      await place(gt, was.gx / SQ, was.gy / SQ);
    }
  }, { proposals: false });

  await h.layoutStep("Reach ring bar: planning draws a ring labelled with the reach the player picked for the goblin (17j)", async () => {
    // asserts: scripts/planner.mjs:815 (label pushed to reachLayer.fpLabels), :793 (reset), scripts/reach.mjs:36 (reachRings)
    const was = { x: ft._source.x, y: ft._source.y, gx: gt._source.x, gy: gt._source.y };
    const made = await equip(goblin, ["Glaive"]);
    // Every copy's drawing: a dry run loads a second copy with its own drawing of the same name, and the first one on the
    // canvas was the other copy's, "Test Fighter 5 ft / Test Ally 5 ft" (one-check of 18b386f).
    const words = () => reachWords().find(w => w === "Test Goblin 10 ft") ?? reachWords().join(" | ");
    for (const c of reachDrawings()) c.fpLabels = []; // an earlier closed planner keeps its drawing
    try {
      await place(ft, 1, 5);
      await place(gt, 3, 5);
      await fullMove();
      await ft.actor.unsetFlag(MODULE_ID, "knownReach"); // M31: the pick is replaced, not merged
      await ft.actor.setFlag(MODULE_ID, "knownReach", { [gt.actorId]: 10 });
      await h.selectToken(ft);
      await press(t, "goal-attack");
      await h.waitIs(t, "the reach ring label", words, "Test Goblin 10 ft");
    } finally {
      await stopPlanning(false);
      await ft.actor.unsetFlag(MODULE_ID, "knownReach");
      await ft.unsetFlag(MODULE_ID, "plan");
      for (const i of made) await i.delete();
      await place(ft, was.x / SQ, was.y / SQ);
      await place(gt, was.gx / SQ, was.gy / SQ);
    }
  }, { proposals: false });

  await h.layoutStep("Flanking setting: off by default, shown off in Table Rules, set on there reads in Flight Plan, put back", async () => {
    // asserts: scripts/features.mjs:181 (setting), :226 (Table Rules row)
    if (!game.modules.get("table-rules")?.active) t.notRun("Table Rules is not active in this world");
    const hub = game.modules.get("table-rules").api;
    const was = { master: game.settings.get("table-rules", "allowHouseRules"), allow: hub.rules().map(m => [m.moduleId, m.allowKey, m.allowed]), rule: game.settings.get(MODULE_ID, "flanking") };
    const win = () => foundry.applications.instances.get("table-rules")?.element;
    const box = () => win()?.querySelector(`[name="rule:${MODULE_ID}:flanking"]`);
    t.equal(game.settings.settings.get(`${MODULE_ID}.flanking`)?.default, false, "registered off");
    try {
      await game.settings.set(MODULE_ID, "flanking", false);
      hub.open();
      await until(box, () => `Table Rules lists the setting: ${win()?.textContent}`);
      t.equal(box().checked, false, "shown off in Table Rules");
      const master = win().querySelector('[name="master"]');
      if (!master.checked) master.click();
      await until(() => !box().disabled, "rule row enabled");
      box().click();
      win().querySelector('button[type="submit"]').click();
      await h.waitIs(t, "Flight Plan's Flanking setting", () => game.settings.get(MODULE_ID, "flanking"), true);
    } finally {
      await foundry.applications.instances.get("table-rules")?.close();
      await game.settings.set(MODULE_ID, "flanking", was.rule);
      await setMaster(hub, was.master);
      for (const [id, key, value] of was.allow) await game.settings.set(id, key, value);
    }
    t.equal(game.settings.get(MODULE_ID, "flanking"), was.rule, "put back");
  });

  /* ---- 05f section 30 (30A): You can still, sheet uses, the end-turn box, Legendary Actions ---- */

  const heading = () => hq("[data-fp-ask]")?.textContent ?? "";
  const endBox = () => Array.from(foundry.applications.instances.values()).find(a => a.options?.window?.title === "End your turn?");

  await h.layoutStep("Coaching bar: Second Wind used from the sheet joins the turn row and leaves the list", async () => {
    // asserts: scripts/coach.mjs:158, scripts/turn.mjs:59, scripts/coach-core.mjs:136, scripts/coach-core.mjs:131, scripts/coach-core.mjs:122, scripts/panel-wire.mjs:162
    const made = await t.items(fighter, "dnd5e.classes24", ["Second Wind", "Action Surge"]);
    const usageWindow = () => Array.from(foundry.applications.instances.values()).find(a => a.constructor.name === "ActivityUsageDialog");
    try {
      // With no class levels these have no uses of their own.
      const [wind, surge] = ["Second Wind", "Action Surge"].map(n => made.find(i => i.name === n)); // order is not stable
      await wind.update({ "system.uses.max": "2" });
      await surge.update({ "system.uses.max": "1" });
      await h.fresh();
      await h.selectToken(ft);
      await until(() => hq('[data-fp="goal-healing"]'), () => `Healing offered before the use (bar shows: ${shown()})`);
      t.equal(heading(), "What do you want to do?", "nothing used yet");
      const activity = wind.system.activities.contents[0];
      await activity.use({ subsequentActions: false, consume: false }, { configure: false });
      const step = () => turnFor(ft, game.combat).steps.find(s => s.label === "Second Wind");
      await until(() => step(), () => `the sheet use on the turn row: ${JSON.stringify(turnFor(ft, game.combat).steps)}`);
      t.equal(`${step().cost}:${step().done}`, "bonus:true", `the step: ${JSON.stringify(step())}`);
      await h.waitIs(t, "the heading", heading, "You can still:");
      t.ok(!hq('[data-fp="goal-healing"]'), `Healing is gone with its only row (bar shows: ${shown()})`);
      t.ok(hq('[data-fp="goal-dodge"]'), `the Action is free: Dodge stays (bar shows: ${shown()})`);
      // With the Action spent, Action Surge is offered; pressing it gives the Action back.
      const combat = game.combat;
      await ft.setFlag(MODULE_ID, "turn", { combat: combat.id, round: combat.round, turn: combat.turn, steps: [{ id: "s1", kind: "goal", goal: "dodge", cost: "action", done: true }] });
      await until(() => hq('[data-fp="grant"]') && !hq('[data-fp="goal-dodge"]'), () => `Action Surge offered with the Action spent (bar shows: ${shown()})`);
      hq('[data-fp="grant"]').click();
      await until(() => usageWindow()?.element.querySelector('button[data-action="use"]'), () => "the Action Surge window");
      usageWindow().element.querySelector('button[data-action="use"]').click();
      await until(() => hq('[data-fp="goal-dodge"]') && !hq('[data-fp="grant"]'), () => `the Action is back (bar shows: ${shown()})`);
    } finally {
      await usageWindow()?.close();
      await ft.unsetFlag("flight-plan", "turn");
      for (const i of made) await i.delete();
      await h.fresh();
    }
  });

  await h.layoutStep("Coaching: ending the turn with a Bonus Action row free asks first; the GM is never asked", async () => {
    // asserts: scripts/coach.mjs:201, scripts/coach.mjs:203, scripts/coach-core.mjs:205, scripts/coach-core.mjs:197, scripts/coach.mjs:187, scripts/coach.mjs:191
    const made = await t.items(fighter, "dnd5e.classes24", ["Second Wind"]);
    const mode = game.settings.get(MODULE_ID, "coachEndBox");
    try {
      await h.fresh();
      await game.settings.set(MODULE_ID, "coachEndBox", "always");
      const combat = game.combat;
      await ft.setFlag(MODULE_ID, "turn", { combat: combat.id, round: combat.round, turn: combat.turn, steps: [{ id: "s1", kind: "goal", goal: "dodge", cost: "action", done: true }] });
      const next = { turn: combat.turn + 1 };
      t.equal(preEndTurn(combat, next, game.user.id, { gm: true }), true, "the GM's end of turn goes through");
      t.ok(!endBox(), "no box for the GM");
      const before = `${combat.round}:${combat.turn}`;
      t.equal(preEndTurn(combat, next, game.user.id, { gm: false }), false, "the player's end of turn is held");
      await until(() => endBox()?.element, () => "the End your turn box");
      const box = endBox().element;
      t.equal(box.querySelector(".dialog-content")?.textContent.trim(), "You can still: Healing (Second Wind). End your turn?", `the box: ${box.textContent}`);
      t.equal(Array.from(box.querySelectorAll(".form-footer button[data-action]"), b => b.textContent.trim()).join(","), "End turn,Go back", `buttons: ${box.textContent}`);
      t.equal(`${combat.round}:${combat.turn}`, before, "the turn has not moved");
      box.querySelector('button[data-action="end"]').click();
      await until(() => `${combat.round}:${combat.turn}` !== before, () => `End turn moves the turn, still ${combat.round}:${combat.turn}`);
    } finally {
      await endBox()?.close();
      await game.settings.set(MODULE_ID, "coachEndBox", mode);
      await ft.unsetFlag("flight-plan", "turn");
      for (const i of made) await i.delete();
      await h.fresh();
    }
  });

  /* ---- 05f 30.15, 30.16 (30F): the GM's NPC style and suggestion ---- */
  /** Wolves: Test Wolf (Int 3, Wis 12, Speed 40, Bite, Pack Tactics) 15 ft from the fighter, Test Wolf 2 (another kind) next to it, and
   *  a second token of Test Wolf's own actor (same kind) far off. The wolves' enemies are the friendly tokens in the combat: only the fighter
   *  (h.ally is not in the combat; Test Goblin is hostile like the wolves). */
  const withWolves = async fn => {
    const made = [], joined = [];
    const styles = foundry.utils.deepClone(game.settings.get(MODULE_ID, "npcStyles") ?? {});
    try {
      await h.fresh();
      const sys = { abilities: { int: { value: 3 }, wis: { value: 12 } }, details: { type: { value: "beast" } }, attributes: { hp: { value: 11, max: 11 }, movement: { walk: 40 } } };
      const items = [
        { type: "weapon", name: "Bite", system: { type: { value: "natural" }, damage: { base: { number: 1, denomination: 6, types: ["piercing"] } }, equipped: true } },
        { type: "feat", name: "Pack Tactics", system: { type: { value: "monster" } } }
      ];
      const wolfActor = await t.actor({ name: "Test Wolf", type: "npc", system: sys });
      const wolf2Actor = await t.actor({ name: "Test Wolf 2", type: "npc", system: sys });
      for (const a of [wolfActor, wolf2Actor]) await a.createEmbeddedDocuments("Item", items);
      made.push(await t.token(wolfActor, { x: 5 * SQ, y: 2 * SQ }), await t.token(wolf2Actor, { x: 3 * SQ, y: 2 * SQ }), await t.token(wolfActor, { x: 12 * SQ, y: 12 * SQ }));
      joined.push(...await h.combat.createEmbeddedDocuments("Combatant", made.map(d => ({ tokenId: d.id, sceneId: d.parent.id, actorId: d.actorId, initiative: 2 }))));
      await place(ft, 2, 2); // Test Wolf 2 at 3,2 is next to it; Test Wolf at 5,2 is 15 ft away, in reach after a 40 ft move
      t.ok(!Array.from(h.combat.combatants).some(c => c.tokenId === h.ally.id), "the test ally is not in the combat");
      await fn(made[0], made[1], made[2]);
    } finally {
      await game.settings.set(MODULE_ID, "npcStyles", styles);
      await h.combat.deleteEmbeddedDocuments("Combatant", joined.map(c => c.id));
      for (const d of made) await d.delete();
      await h.fresh();
    }
  };
  const suggested = () => hq('[data-fp="suggest"]');
  const aimRow = id => hq(`[data-fp="aim"][data-token="${id}"]`)?.closest(".fp-aim");

  await h.layoutStep("NPC suggestion: on the wolf's turn the GM bar marks Attack with its style, then the fighter with the Pack Tactics reason; a character's bar has none", async () => {
    // asserts: scripts/npc.mjs:114, scripts/npc.mjs:155, scripts/npc.mjs:170, scripts/npc.mjs:176, scripts/panel.mjs:71, scripts/panel-items.mjs:167
    await withWolves(async wolf => {
      await h.turnOf(wolf);
      await h.selectToken(wolf);
      await until(() => suggested()?.offsetParent, () => `a suggested goal on the wolf's bar (bar shows: ${shown()})`);
      const goalRow = suggested().closest("[data-fp^=\"goal-\"]");
      t.equal(goalRow?.dataset.fp, "goal-attack", `the suggested goal: ${goalRow?.outerHTML}`);
      t.ok(goalRow.textContent.includes("Pack style: Int 3, Wis 12"), `line 2: "${goalRow.textContent}"`);
      await press(t, "goal-attack");
      await until(() => aimRow(ft.id)?.querySelector('[data-fp="suggest"]'), () => `the suggested target row (rows: ${Array.from(document.querySelectorAll(`${BAR} .fp-aim`), e => e.textContent).join(" | ")})`);
      t.ok(aimRow(ft.id).textContent.includes("Pack Tactics: Test Wolf 2 is next to it (Advantage)"), `target line: "${aimRow(ft.id).textContent}"`);
      t.equal(document.querySelectorAll(`${BAR} .fp-aim [data-fp="suggest"]`).length, 1, "one target marked");
      // A character's bar never has a mark (suggestions are for NPCs only; a player's own login is not tried here).
      await h.turnOf(ft);
      await h.selectToken(ft);
      await until(() => document.querySelector(`${BAR} .fp-name`)?.textContent.includes("Test Fighter") && hq('[data-fp="goal-attack"]'), () => `the fighter's bar (bar shows: ${shown()})`);
      t.ok(!suggested(), `no suggestion on a character's bar: ${suggested()?.outerHTML}`);
    });
  });

  await h.layoutStep("NPC suggestion: the GM picks Cunning for Test Wolf's kind from the style words; its other token follows, Test Wolf 2 keeps Pack", async () => {
    // asserts: scripts/npc.mjs:184, scripts/npc.mjs:193, scripts/npc.mjs:203
    const words = () => hq('[data-fp="npcstyle"]')?.textContent ?? "";
    await withWolves(async (wolf, wolf2, wolfTwin) => {
      await h.turnOf(wolf);
      await h.selectToken(wolf);
      await until(() => hq('[data-fp="npcstyle"]')?.offsetParent && words().includes("Pack style"), () => `the style words "${words()}" (bar shows: ${shown()})`);
      hq('[data-fp="npcstyle"]').click();
      await until(() => hq('[data-fp="npcstyle-pick"][data-style="cunning"]')?.offsetParent, () => `the style menu (bar shows: ${shown()})`);
      t.equal(Array.from(document.querySelectorAll(`${BAR} [data-fp="npcstyle-pick"]`), b => b.dataset.style).join(","), "auto,mindless,instinct,pack,cunning,leader", "menu choices");
      hq('[data-fp="npcstyle-pick"][data-style="cunning"]').click();
      const kind = wolf.actor._stats?.compendiumSource ?? wolf.actor.name;
      await until(() => game.settings.get(MODULE_ID, "npcStyles")?.[kind] === "cunning", () => `npcStyles: ${JSON.stringify(game.settings.get(MODULE_ID, "npcStyles"))} (kind ${kind})`);
      await until(() => words().includes("Cunning style"), () => `style words after the pick: "${words()}"`);
      await h.turnOf(wolfTwin);
      await h.selectToken(wolfTwin);
      await until(() => words().includes("Cunning style"), () => `the same kind's other token: "${words()}" (bar shows: ${shown()})`);
      await h.turnOf(wolf2);
      await h.selectToken(wolf2);
      await until(() => words().includes("Pack style"), () => `Test Wolf 2, another kind, keeps Pack: "${words()}" (bar shows: ${shown()})`);
    });
  });

  await h.layoutStep("Coaching bar: a Legendary creature has a row on the GM bar between turns, not on its own", async () => {
    // asserts: scripts/coach-core.mjs:217, scripts/coach-core.mjs:218, scripts/panel.mjs:90, scripts/panel-wire.mjs:163
    const dragonActor = await t.actor({ name: "Test Dragon", type: "npc", system: { attributes: { hp: { value: 50, max: 50 } }, resources: { legact: { max: 3, spent: 1 } } } });
    await dragonActor.createEmbeddedDocuments("Item", [{ name: "Tail", type: "feat", system: { activities: { dnd5eactivity000: { _id: "dnd5eactivity000", type: "utility", activation: { type: "legendary", value: 1 } } } } }]);
    const dragon = await t.token(dragonActor, { x: 8 * SQ, y: 8 * SQ });
    const mine = () => Array.from(h.combat.combatants).filter(c => c.tokenId === dragon.id);
    try {
      await h.combat.createEmbeddedDocuments("Combatant", [{ tokenId: dragon.id, sceneId: dragon.parent.id, actorId: dragon.actorId, initiative: 1 }]);
      await h.fresh();
      await h.selectToken(ft);
      // Set after the turn changes above: dnd5e gives Legendary Actions back on them.
      await dragon.actor.update({ "system.resources.legact.spent": 1 });
      const row = () => hq('[data-fp="legendary"]');
      await until(() => row()?.offsetParent && row().textContent.includes("2 of 3 left"), () => `the Legendary Action row, 2 of 3: "${row()?.textContent}" (bar shows: ${shown()})`);
      t.ok(row().textContent.includes("Test Dragon can still: Legendary Action") && row().textContent.includes("2 of 3 left: Tail"), `row: "${row().textContent}"`);
      await h.turnOf(dragon);
      await h.selectToken(dragon);
      await until(() => document.querySelector(`${BAR} .fp-name`)?.textContent.includes("Test Dragon") && !row(), () => `no row on its own turn (bar shows: ${shown()})`);
      // The row is pressed: the bar becomes about that creature.
      await h.turnOf(ft);
      await h.selectToken(ft);
      await until(() => row()?.offsetParent, () => `the row again (bar shows: ${shown()})`);
      row().click();
      await until(() => document.querySelector(`${BAR} .fp-name`)?.textContent.includes("Test Dragon"), () => `the bar about the dragon (bar shows: ${shown()})`);
    } finally {
      await h.combat.deleteEmbeddedDocuments("Combatant", mine().map(c => c.id));
      await dragon.delete();
      await h.fresh();
    }
  });

  /* ---- 05f section 30 (30B): the creature list, the Creatures window, targeting ---- */

  const win = () => document.getElementById("flight-plan-creatures");
  const creatureRow = id => win()?.querySelector(`[data-fp-row="${id}"]`);
  const line1 = id => creatureRow(id)?.querySelector(".fp-cline1")?.textContent ?? "";
  const playerView = () => openCreatures({ gm: false, eyes: [ft] });
  const sightWallAt = async c => (await ft.parent.createEmbeddedDocuments("Wall", [{ c: c.map(v => v * SQ), move: 0, sight: 20, light: 0, sound: 0 }]))[0];
  const untargetAll = () => { for (const o of Array.from(game.user.targets)) o.setTarget(false, { releaseOthers: false }); };

  await h.layoutStep("Creatures window: a combat opens it, Allies in danger come first, then the turn order with now", async () => {
    // asserts: scripts/creatures.mjs:404 (combatStart hook), scripts/creatures.mjs:324, scripts/creatures.mjs:137, scripts/creatures.mjs:211
    const hp = h.ally.actor.system.attributes.hp;
    const was = hp.value;
    let cleric = null, joined = [];
    await closeCreatures();
    try {
      await h.fresh();
      // A character in danger too: the GM owns every character, so none of them may be left out as "you".
      const actor = await t.actor({ name: "Test Cleric", type: "character", system: { attributes: { hp: { value: 0, max: 20 } } } });
      cleric = await t.token(actor, { x: 1 * SQ, y: 3 * SQ });
      joined = await h.combat.createEmbeddedDocuments("Combatant", [{ tokenId: cleric.id, sceneId: cleric.parent.id, actorId: cleric.actorId, initiative: 1 }]);
      await withAlly(async () => {
        await h.ally.actor.update({ "system.attributes.hp.value": Math.floor(hp.max / 4) });
        await game.settings.set(MODULE_ID, "creaturesClosed", "");
        Hooks.callAll("combatStart", h.combat, { round: 1, turn: 0 });
        await until(() => creatureRow(h.ally.id), () => `the window with the ally (window: "${win()?.textContent}")`);
        const order = Array.from(win().querySelectorAll(".fp-cgroup, [data-fp-row]"), e => e.classList.contains("fp-cgroup") ? e.textContent : e.dataset.fpRow);
        t.equal(order.slice(0, 3).join("|"), `Allies in danger|${cleric.id}|${h.ally.id}`, `rows: ${order}`);
        t.ok(creatureRow(ft.id)?.querySelector(".fp-tag")?.textContent === "now", `now on the current creature: ${creatureRow(ft.id)?.textContent}`);
      });
    } finally {
      await h.ally.actor.update({ "system.attributes.hp.value": was });
      await closeCreatures();
      await h.combat.deleteEmbeddedDocuments("Combatant", joined.map(c => c.id));
      await cleric?.delete();
    }
  });

  await h.layoutStep("Creatures window: the GM sees Hit Points, a player only the hurt word", async () => {
    // asserts: scripts/creatures-core.mjs:55, scripts/creatures-core.mjs:58
    const was = { value: gt.actor.system.attributes.hp.value, max: gt.actor.system.attributes.hp.max };
    try {
      await h.fresh();
      await gt.actor.update({ "system.attributes.hp.max": 7, "system.attributes.hp.value": 1 });
      await openCreatures({ gm: true });
      await until(() => line1(gt.id).includes("1 of 7 HP"), () => `GM row: "${line1(gt.id)}"`);
      await playerView();
      await h.waitIs(t, "the player's row line 1", () => line1(gt.id), "Test Goblin: Near death");
      t.ok(!/\d/.test(line1(gt.id)), "no digit");
    } finally {
      await gt.actor.update({ "system.attributes.hp.max": was.max, "system.attributes.hp.value": was.value });
      await closeCreatures();
    }
  });

  await h.layoutStep("Creatures window: a familiar's sight counts for the player under the familiar sight rule, not without it", async () => {
    // asserts: scripts/creatures.mjs:33 (seenBy), scripts/familiar-sight.mjs:25 (familiarOf)
    const rules = { homebrew: game.settings.get(MODULE_ID, "homebrew"), sight: game.settings.get(MODULE_ID, "familiarSight") };
    let owl = null, owlActor = null, wall = null;
    try {
      await h.fresh();
      owlActor = await t.actor({ name: "Test Sight Owl", type: "npc", system: { attributes: { hp: { value: 2, max: 2 } } },
        flags: { [MODULE_ID]: { companion: { owner: fighter.uuid, type: "familiar" } } }, prototypeToken: { actorLink: true, disposition: 1 } });
      await place(gt, 7, 5);
      owl = await t.token(owlActor, { x: 6 * SQ, y: 5 * SQ });
      wall = await sightWallAt([4, 3, 4, 8]);
      await game.settings.set(MODULE_ID, "homebrew", true);
      await game.settings.set(MODULE_ID, "familiarSight", "both");
      await fighter.unsetFlag(MODULE_ID, "seen");
      await playerView();
      await until(() => creatureRow(gt.id), () => `the goblin through the owl (window: "${win()?.textContent}")`);
      await closeCreatures();
      await game.settings.set(MODULE_ID, "familiarSight", "off");
      await fighter.unsetFlag(MODULE_ID, "seen");
      await playerView();
      await until(() => win(), () => "the window");
      t.ok(!creatureRow(gt.id), `rule off: the goblin is not listed (window: "${win()?.textContent}")`);
    } finally {
      await closeCreatures();
      await game.settings.set(MODULE_ID, "homebrew", rules.homebrew);
      await game.settings.set(MODULE_ID, "familiarSight", rules.sight);
      await fighter.unsetFlag(MODULE_ID, "seen");
      await wall?.delete();
      await owl?.delete(); await owlActor?.delete();
    }
  });

  await h.layoutStep("Creatures window: damage traits are learned only by a character who saw them", async () => {
    // asserts: scripts/creatures.mjs:357, scripts/creatures.mjs:370
    const was = { dr: Array.from(gt.actor.system.traits.dr.value), hp: gt.actor.system.attributes.hp.value };
    let rogue = null, wall = null, combatants = [];
    try {
      await h.fresh();
      const rogueActor = await t.actor({ name: "Test Rogue", type: "character" });
      rogue = await t.token(rogueActor, { x: 1 * SQ, y: 1 * SQ });
      combatants = await h.combat.createEmbeddedDocuments("Combatant", [{ tokenId: rogue.id, sceneId: rogue.parent.id, actorId: rogue.actorId, initiative: 1 }]);
      wall = await sightWallAt([0, 3, 6, 3]);
      await fighter.unsetFlag(MODULE_ID, "traits");
      await gt.actor.update({ "system.traits.dr.value": ["fire"] });
      await gt.actor.applyDamage([{ value: 10, type: "fire" }]);
      await until(() => fighter.getFlag(MODULE_ID, "traits")?.[traitKey(gt.actor.uuid)]?.fire === "resistance",
        () => `fighter: ${JSON.stringify(fighter.getFlag(MODULE_ID, "traits"))}`);
      // A wrong write for the rogue would be just behind.
      await t.never(() => rogueActor.getFlag(MODULE_ID, "traits"), () => `behind the wall: ${JSON.stringify(rogueActor.getFlag(MODULE_ID, "traits"))}`, { ms: 1500 });
      await wall.delete(); wall = null;
      await gt.actor.update({ "system.attributes.hp.value": was.hp });
      await gt.actor.applyDamage([{ value: 1, type: "fire" }]);
      await until(() => rogueActor.getFlag(MODULE_ID, "traits")?.[traitKey(gt.actor.uuid)]?.fire === "resistance",
        () => `no wall, the rogue learns too: ${JSON.stringify(rogueActor.getFlag(MODULE_ID, "traits"))}`);
      await playerView();
      await until(() => line1(gt.id).includes("Fire: Resistance"), () => `the player's row: "${line1(gt.id)}"`);
    } finally {
      await closeCreatures();
      await gt.actor.update({ "system.traits.dr.value": was.dr, "system.attributes.hp.value": was.hp });
      await fighter.unsetFlag(MODULE_ID, "traits"); await fighter.unsetFlag(MODULE_ID, "seen");
      await wall?.delete();
      await h.combat.deleteEmbeddedDocuments("Combatant", combatants.map(c => c.id));
      await rogue?.delete();
    }
  });

  await h.layoutStep("Creatures window: a rogue's row says Sneak Attack works while the fighter stands next to the goblin, and not after it steps away", async () => {
    // asserts: scripts/creatures.mjs:168, scripts/creatures.mjs:208, scripts/creatures.mjs:266, scripts/coach-core.mjs:280
    // Only coachReasons "always" runs live; ownTurn and hints are Node tests (tests/reasons.test.mjs).
    const was = { fx: ft._source.x / SQ, fy: ft._source.y / SQ, gx: gt._source.x / SQ, gy: gt._source.y / SQ };
    let rogue = null, combatants = [];
    const wasReasons = game.settings.get(MODULE_ID, "coachReasons");
    const line2 = id => creatureRow(id)?.querySelector(".fp-cline2")?.textContent ?? "";
    const why = "Sneak Attack works: Test Fighter is next to it";
    try {
      await h.fresh();
      await game.settings.set(MODULE_ID, "coachReasons", "always");
      const rogueActor = await t.actor({ name: "Test Rogue", type: "character" });
      await rogueActor.createEmbeddedDocuments("Item", [
        { type: "weapon", name: "Rapier", system: { type: { value: "martialM", baseItem: "rapier" }, properties: ["fin"], damage: { base: { number: 1, denomination: 8, types: ["piercing"] } }, equipped: true } },
        { type: "feat", name: "Sneak Attack", system: { type: { value: "class" } } }
      ]);
      rogue = await t.token(rogueActor, { x: 6 * SQ, y: 8 * SQ });
      combatants = await h.combat.createEmbeddedDocuments("Combatant", [{ tokenId: rogue.id, sceneId: rogue.parent.id, actorId: rogue.actorId, initiative: 1 }]);
      await place(gt, 10, 8); // set here: run alone, the goblin is not where earlier steps leave it
      await place(ft, 9, 8); // next to the goblin
      await openCreatures({ gm: false, eyes: [rogue] });
      await until(() => line2(gt.id).includes(why), () => `fighter next to it: rogue's goblin row line 2 "${line2(gt.id)}" (fighter ${t.where(ft)}, goblin ${t.where(gt)})`);
      await openCreatures({ gm: true });
      await until(() => /of \d+ HP/.test(creatureRow(gt.id)?.textContent ?? ""), () => `the GM's window: "${creatureRow(gt.id)?.textContent}"`);
      t.ok(!line2(gt.id).includes("Sneak Attack"), `fighter still next to it, the GM's rows carry no reasons: "${line2(gt.id)}"`);
      await place(ft, 2, 2);
      await openCreatures({ gm: false, eyes: [rogue] });
      await until(() => creatureRow(gt.id) && !/of \d+ HP/.test(creatureRow(gt.id).textContent) && !line2(gt.id).includes("Sneak Attack"), () => `fighter away: line 2 "${line2(gt.id)}" (fighter ${t.where(ft)})`);
    } finally {
      await closeCreatures();
      await game.settings.set(MODULE_ID, "coachReasons", wasReasons);
      await place(ft, was.fx, was.fy);
      await place(gt, was.gx, was.gy);
      await h.combat.deleteEmbeddedDocuments("Combatant", combatants.map(c => c.id));
      await rogue?.delete();
    }
  });

  await h.layoutStep("Creatures window: the crosshair targets one creature and Apply releases it", async () => {
    // asserts: scripts/fp-targets.mjs:10, scripts/planner.mjs:113 (releaseTargets on Apply)
    const made = await t.items(fighter, "dnd5e.equipment24", ["Longsword"]);
    try {
      for (const i of made) await i.update({ "system.equipped": true });
      await h.fresh();
      untargetAll();
      await openCreatures({ gm: true });
      await until(() => creatureRow(gt.id), () => `the goblin row (window: "${win()?.textContent}")`);
      creatureRow(gt.id).querySelector('[data-fp="ctarget"]').click();
      await h.waitIs(t, "only the goblin is targeted", () => Array.from(game.user.targets, x => x.document.id), [gt.id]);
      await h.selectToken(ft);
      await press(t, "goal-attack");
      t.equal(Array.from(game.user.targets, x => x.document.id).join(), gt.id, "still targeted just before Apply");
      await press(t, "apply");
      await h.waitIs(t, "after Apply nothing is targeted", () => game.user.targets.size, 0);
    } finally {
      untargetAll();
      await closeCreatures();
      await ft.unsetFlag(MODULE_ID, "plan");
      for (const i of made) await i.delete();
      await h.fresh();
    }
  }, { proposals: false });

  await h.layoutStep("Creatures window: shift-click adds a second target", async () => {
    // asserts: scripts/fp-targets.mjs:10, scripts/creatures.mjs:217 (onCrosshair)
    let extra = null, joined = [];
    try {
      await h.fresh();
      const actor = await t.actor({ name: "Test Goblin Two", type: "npc", system: { attributes: { hp: { value: 7, max: 7 } } } });
      extra = await t.token(actor, { x: 3 * SQ, y: 5 * SQ });
      joined = await h.combat.createEmbeddedDocuments("Combatant", [{ tokenId: extra.id, sceneId: extra.parent.id, actorId: extra.actorId, initiative: 1 }]);
      untargetAll();
      await openCreatures({ gm: true });
      await until(() => creatureRow(extra.id) && creatureRow(gt.id), () => `both rows (window: "${win()?.textContent}")`);
      creatureRow(gt.id).querySelector('[data-fp="ctarget"]').click();
      await h.waitIs(t, "one target", () => game.user.targets.size, 1);
      creatureRow(extra.id).querySelector('[data-fp="ctarget"]').dispatchEvent(new MouseEvent("click", { shiftKey: true, bubbles: true }));
      await h.waitIs(t, "two targets", () => game.user.targets.size, 2);
    } finally {
      untargetAll();
      await closeCreatures();
      await h.combat.deleteEmbeddedDocuments("Combatant", joined.map(c => c.id));
      await extra?.delete();
    }
  });

  /* ---- 05f 30.11 (30C): the list on a bar card and in the combat tracker ---- */

  await h.layoutStep("Creature card: six rows, the rest in the window, folded away while Attack is open", async () => {
    // asserts: scripts/creatures.mjs:352 (cardBox), scripts/creatures.mjs:365 (fillCard), scripts/creatures-core.mjs:101 (nearest first)
    const was = game.settings.get(MODULE_ID, "creatureList");
    const card = () => document.querySelector(`${BAR} [data-fp="ccard"]`);
    const cardRowCount = () => card()?.querySelectorAll("[data-fp-row]").length ?? 0;
    const tokens = [];
    let joined = [], made = [];
    try {
      await h.fresh();
      made = await t.items(fighter, "dnd5e.equipment24", ["Longsword"]);
      for (const i of made) await i.update({ "system.equipped": true });
      for (let n = 0; n < 7; n++) {
        const actor = await t.actor({ name: `Test Goblin ${n + 2}`, type: "npc", system: { attributes: { hp: { value: 7, max: 7 } } } });
        tokens.push(await t.token(actor, { x: (2 + n) * SQ, y: 8 * SQ }));
      }
      joined = await h.combat.createEmbeddedDocuments("Combatant", tokens.map(d => ({ tokenId: d.id, sceneId: d.parent.id, actorId: d.actorId, initiative: 1 })));
      const [fx, fy] = [ft._source.x / SQ, ft._source.y / SQ];
      await place(gt, fx, fy + 3);
      await place(tokens[0], fx + 1, fy);
      await game.settings.set(MODULE_ID, "creatureList", "card");
      await h.selectToken(ft);
      const others = Array.from(h.combat.combatants).filter(c => c.tokenId !== ft.id && c.token?.actor).length; // the GM lists hidden ones too
      await until(() => cardRowCount() === 6, () => `six rows on the card: ${cardRowCount()} (bar shows: ${shown()})`);
      t.ok(card().offsetParent, "the card is on screen");
      const order = () => Array.from(card().querySelectorAll("[data-fp-row]"), e => e.dataset.fpRow);
      await until(() => order().indexOf(tokens[0].id) === 0 && order().indexOf(gt.id) > 0, () => `nearest first: ${order()} (near ${tokens[0].id}, farther ${gt.id})`);
      const onCard = (fp, id) => card().querySelector(`[data-fp="${fp}"][data-token="${id}"]`);
      untargetAll();
      t.ok(onCard("ctarget", tokens[0].id)?.offsetParent, "the card's crosshair is on screen");
      onCard("ctarget", tokens[0].id).click();
      await h.waitIs(t, "the card's crosshair targets that goblin", () => Array.from(game.user.targets, x => x.document.id), [tokens[0].id]);
      untargetAll();
      onCard("cwords", gt.id).click();
      await t.never(() => game.user.targets.size > 0, () => `0.71.0: the GM's press on the words puts no target mark: ${Array.from(game.user.targets, x => x.document.id)}`, { ms: 500 });
      untargetAll();
      await h.selectToken(ft);
      await until(() => cardRowCount() === 6, () => `the card again: ${cardRowCount()} (bar shows: ${shown()})`);
      t.equal(card().querySelector('[data-fp="cmore"]')?.textContent.trim(), `+${others - 6} more`, `the rest of ${others}`);
      t.ok(!win(), "no window opened by the card");
      card().querySelector('[data-fp="cmore"]').click();
      await until(() => win()?.querySelectorAll("[data-fp-row]").length > 6, () => `+more opens the window: "${win()?.textContent}"`);
      await closeCreatures();
      await press(t, "goal-attack");
      await until(() => !card() && hq(`[data-fp="aim"][data-token="${gt.id}"]`), () => `no card with Attack open, the Target rows are there (bar shows: ${shown()})`);
      t.ok(!hq(`.fp-aim [data-fp="ctarget"][data-token="${gt.id}"]`), "the Target row has no crosshair: its one button picks and targets (0.70.0)");
      await press(t, "apply"); // not h.fresh: the turn helper steps through 4 turns and nine creatures are in the combat
      await until(() => cardRowCount() === 6, () => `Attack closed, the card is back: ${cardRowCount()} (bar shows: ${shown()})`);
    } finally {
      await game.settings.set(MODULE_ID, "creatureList", was);
      await closeCreatures();
      if (hq('[data-fp="apply"]')) await press(t, "apply");
      await h.combat.deleteEmbeddedDocuments("Combatant", joined.map(c => c.id));
      for (const d of tokens) await d.delete();
      await h.fresh();
      await ft.unsetFlag(MODULE_ID, "plan");
      await fighter.unsetFlag(MODULE_ID, "seen");
      for (const i of made) await i.delete();
    }
  }, { proposals: false });

  await h.layoutStep("Creature list in the combat tracker: not seen, then Bloodied with a crosshair", async () => {
    // asserts: scripts/creatures.mjs:405 (trackerText), scripts/creatures.mjs:406 (red outline), scripts/creatures-core.mjs:108
    const was = game.settings.get(MODULE_ID, "creatureList");
    const hp = { value: gt.actor.system.attributes.hp.value, max: gt.actor.system.attributes.hp.max };
    const entry = Array.from(h.combat.combatants).find(c => c.tokenId === gt.id);
    const row = () => ui.combat?.element?.querySelector?.(`[data-combatant-id="${entry.id}"]`);
    const words = () => row()?.querySelector(".fp-track")?.textContent ?? "";
    const allyHp = h.ally.actor.system.attributes.hp.value;
    const tab = ui.sidebar.tabGroups?.primary;
    let wall = null;
    await withAlly(async () => {
    try {
      await h.fresh();
      await h.ally.actor.update({ "system.attributes.hp.value": Math.floor(h.ally.actor.system.attributes.hp.max / 4) });
      const allyRow = () => ui.combat?.element?.querySelector?.(`[data-combatant-id="${Array.from(h.combat.combatants).find(c => c.tokenId === h.ally.id)?.id}"]`);
      await gt.actor.update({ "system.attributes.hp.max": 7, "system.attributes.hp.value": 3 });
      await place(gt, 7, 5);
      wall = await sightWallAt([4, 0, 4, 12]);
      await fighter.unsetFlag(MODULE_ID, "seen");
      await game.settings.set(MODULE_ID, "creatureList", "tracker");
      await viewAs({ gm: false, eyes: [ft] });
      h.view();
      ui.sidebar.changeTab("combat", "primary");
      ui.sidebar.expand();
      await ui.combat.render(true);
      await until(() => words().includes("not seen"), () => `behind the wall: "${row()?.textContent}"`);
      t.ok(!row().querySelector('[data-fp="ctarget"]'), "no crosshair on a creature not seen");
      t.ok(row().querySelector(".fp-track").offsetParent, "the line is on screen");
      await until(() => allyRow()?.classList.contains("fp-urgent-row"), () => `the ally Near death has the red outline: "${allyRow()?.className}"`);
      t.ok(!row().classList.contains("fp-urgent-row") && !row().classList.contains("fp-danger-row"), `no outline on the goblin: ${row().className}`);
      await wall.delete(); wall = null;
      await until(() => words().includes("Bloodied") && row().querySelector('[data-fp="ctarget"]'), () => `seen: "${row()?.textContent}"`);
      await Promise.all([decorateTracker(ui.combat, ui.combat.element), decorateTracker(ui.combat, ui.combat.element)]);
      t.equal(row().querySelectorAll(".fp-track").length, 1, "one line after two draws at once");
      t.ok(row().querySelector('[data-fp="ctarget"]').offsetParent, "the crosshair is on screen");
      untargetAll();
      row().querySelector('[data-fp="ctarget"]').click();
      await h.waitIs(t, "the goblin is targeted from the tracker", () => Array.from(game.user.targets, x => x.document.id), [gt.id]);
    } finally {
      untargetAll();
      await game.settings.set(MODULE_ID, "creatureList", was);
      await closeCreatures();
      await gt.actor.update({ "system.attributes.hp.max": hp.max, "system.attributes.hp.value": hp.value });
      await fighter.unsetFlag(MODULE_ID, "seen");
      await h.ally.actor.update({ "system.attributes.hp.value": allyHp });
      if (tab) ui.sidebar.changeTab(tab, "primary");
      await wall?.delete();
    }
    });
  });


  /* ---- 05f 30.12 (30D): can't see it now. Written by the design (Opus, 2026-12-16), built in 30D (Sonnet). ---- */
  // The new bar parts the build adds: [data-fp="unseen-line"] under "You can still:", [data-fp="guess"] (the square attacked,
  // "col,row"), [data-fp="aoe-spot"] (the area centre, "col,row"); cards of kind "unseen-result" (the player's Hit or Miss),
  // "unseen-truth" (GM only) and "unseen-hear" (GM only, house rule gm); card buttons fp-unseen-damage, fp-hear-yes, fp-hear-no; world setting unseenHearing.
  const unseenLine = () => hq('[data-fp="unseen-line"]')?.textContent ?? "";
  const guessAt = () => hq('[data-fp="guess"]')?.textContent ?? "";
  /** The fighter sees the goblin once (it is remembered), then a sight wall comes between them. Returns the wall. */
  const outOfSight = async (wallLine, x, y) => {
    await place(gt, x, y);
    await fighter.unsetFlag(MODULE_ID, "seen");
    await playerView();
    await until(() => creatureRow(gt.id) && !creatureRow(gt.id).classList.contains("fp-past"), () => `seen first (window: "${win()?.textContent}")`);
    await closeCreatures();
    const wall = await sightWallAt(wallLine);
    await playerView();
    await until(() => creatureRow(gt.id)?.classList.contains("fp-past"), () => `remembered, not seen (window: "${win()?.innerHTML}")`);
    return wall;
  };
  const pressWords = async () => {
    untargetAll();
    creatureRow(gt.id).querySelector('[data-fp="cwords"]').click();
    // The press starts "You can still" afresh: no goal open from before (05f 30.12 Trigger), so nothing stale is read.
    await until(() => unseenLine() && get("goal-attack")?.offsetParent && !hq('[data-fp="card"]') && !hq('[data-fp="choice"]'),
      () => `the can't-see line and the goal list, no goal open (bar shows: ${shown()})`);
  };
  /** Roll one attack of an item with no target, as the player would from the sheet; Table Check's box is continued. */
  const rollAttack = async (item, die) => {
    t.fixDice(die);
    const activity = item.system.activities.contents.find(a => a.type === "attack");
    let rolls = null;
    const hook = Hooks.once("dnd5e.rollAttackV2", r => { rolls = r; });
    const done = activity.rollAttack({}, { configure: false });
    try {
      await t.until(() => {
        for (const app of foundry.applications.instances.values()) {
          if (app.title !== "Check your targets") continue;
          [...app.element?.querySelectorAll(".form-footer button[data-action]") ?? []].find(b => b.textContent.trim() === "Continue")?.click();
        }
        return rolls;
      }, `${item.name} attack rolled`, { timeout: 10000, interval: 200 });
      await done;
    } finally { Hooks.off("dnd5e.rollAttackV2", hook); t.fixDice(0.53); }
    t.ok(rolls?.[0], `${item.name} attack rolled`);
    return rolls[0];
  };
  /** Attack the goblin you can't see with the Longsword: words, Attack, the weapon, the guess square, Apply. */
  const attackUnseen = async (sword, guess = null) => {
    await pressWords();
    await press(t, "goal-attack");
    await h.pickUse(sword);
    await until(() => guessAt(), () => `the square to attack (bar shows: ${shown()})`);
    if (guess) {
      await clickMap(...guess);
      await h.waitIs(t, "the square picked", guessAt, guess.join(","));
    }
    await press(t, "apply");
  };

  await h.layoutStep("Can't see it now: pressing a creature out of sight opens the bar about it, with no target set", async () => {
    // asserts: creatures.mjs:240, creatures.mjs:249, unseen.mjs:39, unseen.mjs:105, panel.mjs:56
    let wall = null;
    try {
      await h.fresh();
      await h.selectToken(ft);
      t.ok(get("goal-dodge")?.offsetParent, `before: Dodge is offered on the normal bar (bar shows: ${shown()})`);
      wall = await outOfSight([4, 0, 4, 12], 7, 5);
      await pressWords();
      t.equal(unseenLine(), "Test Goblin: can't see it now · last seen this round", "the line under You can still");
      t.equal(game.user.targets.size, 0, "no target mark on a creature not seen");
      t.ok(get("goal-attack")?.offsetParent, `Attack offered (bar shows: ${shown()})`);
      t.ok(!get("goal-dodge"), `Stay safe goals left out (bar shows: ${shown()})`);
      // Found in the full run (B67 30D): the words' own restart finished late and shut down a goal pressed right after.
      // Both clicks in one go, so the goal is always there first. No plan is open when the words are pressed.
      t.ok(!isPlanning(), "no goal open before the words are pressed again");
      creatureRow(gt.id).querySelector('[data-fp="cwords"]').click();
      get("goal-attack").click();
      t.ok(isPlanning(), "the goal pressed right after the words starts planning");
      await t.never(() => !isPlanning(), () => `the goal closed again, it must stay open (bar shows: ${shown()})`, { ms: 500 });
      await stopPlanning(true);
      await closeCreatures();
      await wall.delete(); wall = null;
      await playerView();
      await until(() => creatureRow(gt.id) && !creatureRow(gt.id).classList.contains("fp-past"), () => `seen again (window: "${win()?.textContent}")`);
      creatureRow(gt.id).querySelector('[data-fp="cwords"]').click();
      await h.waitIs(t, "a creature seen is targeted as before", () => Array.from(game.user.targets, x => x.document.id), [gt.id]);
      await h.waitIs(t, "no can't-see line once seen", unseenLine, "");
      await until(() => get("goal-dodge")?.offsetParent, () => `Dodge is back on the normal bar (bar shows: ${shown()})`);
    } finally {
      untargetAll();
      await closeCreatures();
      await fighter.unsetFlag(MODULE_ID, "seen");
      await wall?.delete();
    }
  });

  await h.layoutStep("Can't see it now: a Longsword at the wrong square shows the player Miss only, with Disadvantage; the GM's card says why", async () => {
    // asserts: unseen.mjs:221, unseen.mjs:249, unseen-core.mjs:44
    const made = await equip(fighter, ["Longsword"]);
    const sword = made.find(i => i.name === "Longsword");
    const hp = gt.actor.system.attributes.hp.value;
    let wall = null;
    try {
      await h.fresh();
      // Beside the fighter at 1,5, behind a sight-only wall: in reach, not seen.
      wall = await outOfSight([2, 3, 2, 8], 2, 5);
      await place(gt, 2, 6); // it moves after it was last seen
      await attackUnseen(sword);
      t.equal(guessAt(), "2,5", "the last seen square was the first guess");
      const before = h.ids();
      const roll = await rollAttack(sword, 0.12);
      t.equal(roll.options.advantageMode, CONFIG.Dice.D20Roll.ADV_MODE.DISADVANTAGE, `Disadvantage: ${JSON.stringify(roll.options)}`);
      t.equal(roll.dice[0]?.results?.length, 2, `two d20s rolled: ${roll.formula}`);
      const result = await h.newCard(before, "unseen-result");
      t.ok(/\bMiss\b/.test(result.content), `player card: ${result.content}`);
      t.ok(!/nothing|empty|moved/i.test(result.content), `the player is not told the square was empty: ${result.content}`);
      const truth = await h.newCard(before, "unseen-truth");
      t.ok(truth.content.includes("Nothing on that square"), `GM card: ${truth.content}`);
      t.equal(JSON.stringify([...truth.whisper].sort()), JSON.stringify(game.users.filter(u => u.isGM).map(u => u.id).sort()), "the GM card goes to the GM only");
      t.equal(gt.actor.system.attributes.hp.value, hp, "the goblin is not hurt");
    } finally {
      untargetAll();
      await closeCreatures();
      await fighter.unsetFlag(MODULE_ID, "seen");
      await ft.unsetFlag(MODULE_ID, "plan"); await ft.unsetFlag(MODULE_ID, "turn");
      await wall?.delete();
      for (const i of made) await i.delete();
    }
  }, { proposals: false });

  await h.layoutStep("Can't see it now: a Longsword at the right square hits, and its damage lands on the goblin", async () => {
    // asserts: unseen.mjs:261, unseen.mjs:267, unseen.mjs:277
    const made = await equip(fighter, ["Longsword"]);
    const sword = made.find(i => i.name === "Longsword");
    const was = { hp: gt.actor.system.attributes.hp.value, max: gt.actor.system.attributes.hp.max, ac: foundry.utils.deepClone(goblin._source.system.attributes.ac) };
    let wall = null;
    try {
      await h.fresh();
      await gt.actor.update({ "system.attributes.hp.max": 40, "system.attributes.hp.value": 40, "system.attributes.ac": { calc: "flat", flat: 15 } });
      wall = await outOfSight([2, 3, 2, 8], 2, 5);
      await attackUnseen(sword);
      const before = h.ids();
      await rollAttack(sword, 0.12); // 18 on both d20s
      const result = await h.newCard(before, "unseen-result");
      t.ok(/\bHit\b/.test(result.content), `player card: ${result.content}`);
      const truth = await h.newCard(before, "unseen-truth");
      t.ok(truth.content.includes("Test Goblin was on that square: Hit (AC 15"), `GM card: ${truth.content}`);
      let total = null;
      const hook = Hooks.once("dnd5e.rollDamageV2", rolls => { total = rolls.reduce((n, r) => n + r.total, 0); });
      try {
        await h.cardButton(t, result, "fp-unseen-damage");
        await until(() => total !== null, "the damage rolled");
      } finally { Hooks.off("dnd5e.rollDamageV2", hook); }
      await h.waitIs(t, "the goblin took the damage", () => gt.actor.system.attributes.hp.value, 40 - total);
    } finally {
      untargetAll();
      await closeCreatures();
      await gt.actor.update({ "system.attributes.hp.max": was.max, "system.attributes.hp.value": was.hp, "system.attributes.ac": was.ac });
      await fighter.unsetFlag(MODULE_ID, "seen");
      await ft.unsetFlag(MODULE_ID, "plan"); await ft.unsetFlag(MODULE_ID, "turn");
      await wall?.delete();
      for (const i of made) await i.delete();
    }
  }, { proposals: false });

  await h.layoutStep("Can't see it now: Vicious Mockery is offered unless the goblin is hidden right now", async () => {
    // asserts: unseen.mjs:87, unseen.mjs:67, unseen-core.mjs:35
    const made = await t.items(fighter, "dnd5e.spells24", ["Vicious Mockery", "Fire Bolt"]);
    const mock = () => hq('[data-fp="card"][data-card="Vicious Mockery"]');
    const bolt = () => hq('[data-fp="card"][data-card="Fire Bolt"]');
    let wall = null;
    // Says what the bar was doing when Single target never came (B67 30D: failed once, only after the whole bar part).
    const state = () => {
      const s = subject();
      return `planning ${isPlanning()}, dismissed ${isDismissed(game.combat)}, subject ${s?.name ?? s?.token?.name ?? (s ? "set" : "none")}`;
    };
    const open = async which => {
      await pressWords();
      const before = state();
      await press(t, "goal-spellDamage");
      const after = state();
      let late = "not read";
      await until(() => { late = state(); return hq('[data-fp="choice"][data-choice="single"]'); },
        () => `Single target (${which}; before the press: ${before}; right after: ${after}; at the end: ${late}; bar shows: ${shown()})`);
      await press(t, "choice", '[data-fp="choice"][data-choice="single"]');
      await until(() => bolt(), () => `level 3 with Fire Bolt, which needs no sight (bar shows: ${shown()})`);
    };
    try {
      await h.fresh();
      wall = await outOfSight([4, 0, 4, 12], 7, 5);
      await gt.actor.toggleStatusEffect("hiding", { active: true });
      await open("goblin hidden");
      t.ok(bolt().offsetParent, "the Single target list is drawn");
      t.ok(!mock(), `hidden: no Vicious Mockery (level 3: ${hq(".fp-goal")?.textContent})`);
      await gt.actor.toggleStatusEffect("hiding", { active: false });
      await open("goblin not hidden"); // pressing the words again starts the bar afresh (no goal open), so the list is read anew
      t.ok(mock()?.offsetParent, `not hidden: Vicious Mockery offered (level 3: ${hq(".fp-goal")?.textContent})`);
    } finally {
      await gt.actor.toggleStatusEffect("hiding", { active: false });
      await closeCreatures();
      await fighter.unsetFlag(MODULE_ID, "seen");
      await wall?.delete();
      for (const i of made) await i.delete();
    }
  });

  await h.layoutStep("Can't see it now: with the house rule GM decides, Vicious Mockery asks the GM, and No tells the player", async () => {
    // asserts: unseen.mjs:298, unseen.mjs:312
    const rule = game.settings.get(MODULE_ID, "unseenHearing");
    const made = await t.items(fighter, "dnd5e.spells24", ["Vicious Mockery"]);
    let wall = null;
    try {
      await game.settings.set(MODULE_ID, "unseenHearing", "gm");
      await h.fresh();
      wall = await outOfSight([4, 0, 4, 12], 7, 5);
      await gt.actor.toggleStatusEffect("hiding", { active: true }); // offered anyway: the GM decides
      await pressWords();
      await press(t, "goal-spellDamage");
      await press(t, "choice", '[data-fp="choice"][data-choice="single"]');
      await press(t, "card", '[data-fp="card"][data-card="Vicious Mockery"]');
      const before = h.ids();
      await press(t, "apply");
      const ask = await h.newCard(before, "unseen-hear");
      t.ok(ask.content.includes('data-action="fp-hear-yes"') && ask.content.includes('data-action="fp-hear-no"'), `GM card: ${ask.content}`);
      t.ok(ask.content.includes("hear Test Goblin"), `the card names the goblin: ${ask.content}`);
      const after = h.ids();
      await h.cardButton(t, ask, "fp-hear-no");
      const told = await h.newCard(after, "unseen-result");
      t.ok(told.content.includes("You can't hear it"), `player card: ${told.content}`);
    } finally {
      await game.settings.set(MODULE_ID, "unseenHearing", rule ?? "notHidden");
      await gt.actor.toggleStatusEffect("hiding", { active: false });
      await closeCreatures();
      await fighter.unsetFlag(MODULE_ID, "seen");
      await ft.unsetFlag(MODULE_ID, "plan"); await ft.unsetFlag(MODULE_ID, "turn");
      await wall?.delete();
      for (const i of made) await i.delete();
    }
  }, { proposals: false });

  await h.layoutStep("Can't see it now: Fireball starts on the last seen square and moves where the player clicks", async () => {
    // asserts: planner-draw.mjs:184, unseen.mjs:186, panel-cards.mjs:60
    const made = await t.items(fighter, "dnd5e.spells24", ["Fireball"]);
    const slots = { value: fighter.system.spells.spell3.value, override: fighter.system.spells.spell3.override };
    const spot = () => hq('[data-fp="aoe-spot"]')?.textContent ?? "";
    let wall = null;
    try {
      await made.find(i => i.name === "Fireball").update({ "system.prepared": 1 });
      await fighter.update({ "system.spells.spell3.value": 1, "system.spells.spell3.override": 1 });
      await h.fresh();
      wall = await outOfSight([4, 0, 4, 12], 8, 4);
      await pressWords();
      await press(t, "goal-spellDamage");
      await press(t, "choice", '[data-fp="choice"][data-choice="aoe"]');
      await press(t, "card", '[data-fp="card"][data-card="Fireball"]');
      await h.waitIs(t, "the area starts on the last seen square", spot, "8,4");
      await clickMap(9, 4);
      await h.waitIs(t, "the area moved to the clicked square", spot, "9,4");
    } finally {
      await fighter.update({ "system.spells.spell3.value": slots.value, "system.spells.spell3.override": slots.override });
      await closeCreatures();
      await fighter.unsetFlag(MODULE_ID, "seen");
      await wall?.delete();
      for (const i of made) await i.delete();
    }
  });
}
