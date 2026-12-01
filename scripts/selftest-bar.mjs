/*
 * Flight Plan self-test: The bar: hiding it, drawing it, its buttons and windows, card buttons, the planner's clicks and keys,
 * and the 0.23.0 layout (Fix menu, creature picker, goals).
 * Called by selftest.mjs in the run order; shared helpers come in `h` (built once in selftest.mjs).
 */
import { ON_HIT } from "./block-traits.mjs";
import { cantOpportunityAttack, clearEffects, effectsOn, onHitMessage } from "./blocks.mjs";
import { accept, postCheckCard } from "./checks.mjs";
import { setCompelled } from "./compel.mjs";
import { compelledOf } from "./constraints.mjs";
import { isDisengaged, setDisengaged } from "./disengage.mjs";
import { effectsEnabled } from "./fear.mjs";
import { endHiding, hideOn, isHidden, setHidden } from "./hide.mjs";
import { jumpingOn } from "./jump.mjs";
import { MODULE_ID } from "./movement-log.mjs";
import { getOverride, onAllowRequest } from "./override.mjs";
import { hideBar, renderPanel } from "./panel.mjs";
import { savePlan } from "./plan.mjs";
import { reactionUsed } from "./reaction.mjs";
import { teleportOn } from "./teleport.mjs";

/** The bar can be hidden and comes back. */
export async function hideBarStep(t, h) {
  const { combat, goblin, run, view } = h;
  await t.step("the bar can be hidden and comes back on the next NPC turn", async () => {
    // No bar to test while Flight Plan is switched off. A pre-release dry run has the installed bar on screen too.
    if (!game.settings.get(MODULE_ID, "enabled") || globalThis.flightPlanDryRun) return;
    const before = game.settings.get(MODULE_ID, "barHidden") ?? null;
    const bar = () => document.getElementById("flight-plan-panel");
    try {
      view();
      await game.settings.set(MODULE_ID, "barHidden", null);
      await renderPanel();
      await t.waitFor(() => bar()?.querySelector("[data-fp=dismiss]"), { message: "bar with a hide button" });
      await hideBar();
      await t.waitFor(() => !bar(), { message: "bar hidden" });
      await combat.nextTurn();
      view();
      await t.waitFor(() => bar(), { timeout: 10000, message: "bar back on the goblin's turn" });
    } finally {
      await game.settings.set(MODULE_ID, "barHidden", before);
      await renderPanel();
    }
  });
}

/** The bar draws for a token with a saved plan. */
export async function barDrawStep(t, h) {
  const { clear, east, ft, run, view } = h;
  await t.step("the bar draws for a token with a saved plan", async () => {
    // A dry run must leave only the installed bar on screen: the button steps click it.
    if (!game.settings.get(MODULE_ID, "enabled") || globalThis.flightPlanDryRun) return;
    await clear();
    const before = game.settings.get(MODULE_ID, "barHidden") ?? null;
    try {
      await game.settings.set(MODULE_ID, "barHidden", null);
      await savePlan(ft, [{ waypoints: [east(2)] }]);
      view();
      await renderPanel();
      await t.waitFor(() => document.querySelector("#flight-plan-panel [data-fp=go]"), { message: "Next button on the bar" });
    } finally {
      await savePlan(ft, []);
      await game.settings.set(MODULE_ID, "barHidden", before);
      await renderPanel();
    }
  });
}

/** Bar buttons and their windows. */
export async function buttonSteps(t, h) {
  const { SQ, cardButton, cardWith, dialog, east, fighter, fresh, ft, goblin, gt, lastWith, left, press, selectToken: select, state, until, square: where } = h;
  const buttonStep = (name, fn) => t.step(`Bar: ${name}`, async () => {
    if (!game.settings.get(MODULE_ID, "enabled")) return;
    await fresh();
    await clearEffects(ft);
    await clearEffects(gt);
    await select(ft);
    await fn();
  });

  await buttonStep("5 ft and -5 ft change movement left", async () => {
    await press(t, "plus");
    await until(() => left(ft) === 35, `35 ft, got ${left(ft)}`);
    await press(t, "minus");
    await until(() => left(ft) === 30, `30 ft, got ${left(ft)}`);
  });

  await buttonStep("Drop prone, then Stand up for half Speed", async () => {
    await press(t, "drop");
    await until(() => fighter.statuses.has("prone"), "Prone");
    await select(ft);
    await press(t, "stand");
    await until(() => !fighter.statuses.has("prone"), "no longer Prone");
    await until(() => left(ft) === 15, `15 ft left, got ${left(ft)}`);
  });

  await buttonStep("Disengage on and off", async () => {
    await press(t, "disengage");
    await until(() => isDisengaged(ft), "Disengaged");
    await select(ft);
    await press(t, "disengage");
    await until(() => !isDisengaged(ft), "Disengaged removed");
  });

  await buttonStep("Reaction marks and gives back", async () => {
    if (!game.settings.get(MODULE_ID, "trackReactions")) return;
    await press(t, "reaction");
    await until(() => reactionUsed(ft), "Reaction used");
    await select(ft);
    await press(t, "reaction");
    await until(() => !reactionUsed(ft), "Reaction back");
  });

  await buttonStep("Override: Free move and Set movement left", async () => {
    await press(t, "override");
    await dialog(t, { title: "Override", fields: { free: true, left: 10 } });
    await until(() => getOverride(ft)?.free, "Free move set");
    await until(() => left(ft) === 10, `10 ft left, got ${left(ft)}`);
    await select(ft);
    await press(t, "override");
    await dialog(t, { title: "Override", fields: { free: false } });
    await until(() => !getOverride(ft), "override removed");
  });

  await buttonStep("Effects: Speed minus 10 ft, no Opportunity Attacks, remove all", async () => {
    if (!effectsOn()) return;
    await press(t, "effects");
    await dialog(t, { title: "Effects", fields: { what: "speed", preset: "", kind: "minus", feet: 10, until: "removed" } });
    await until(() => left(ft) === 20, `20 ft left, got ${left(ft)}`);
    await select(ft);
    await press(t, "effects");
    await dialog(t, { title: "Effects", fields: { what: "oa", until: "removed" } });
    await until(() => cantOpportunityAttack(ft), "no Opportunity Attacks");
    await select(ft);
    await press(t, "effects");
    await dialog(t, { title: "Effects", fields: { what: "clear" } });
    await until(() => !cantOpportunityAttack(ft) && left(ft) === 30, `all removed, ${left(ft)} ft left`);
  });

  await buttonStep("Compel: can't move, then back to automatic", async () => {
    if (!effectsEnabled()) return;
    try {
      await press(t, "compel");
      await dialog(t, { title: "Compel", fields: { kind: "stay", until: "removed" } });
      await until(() => compelledOf(ft)?.kind === "stay", "compelled to stay");
      await select(ft);
      await press(t, "compel");
      await dialog(t, { title: "Compel", fields: { kind: "auto" } });
      await until(() => compelledOf(ft)?.kind !== "stay", "automatic again");
    } finally { await setCompelled(ft, null); }
  });

  await buttonStep("Forced move: 10 ft east uses no movement", async () => {
    await press(t, "forced");
    await dialog(t, { title: "Forced move", fields: { preset: "", direction: "e", feet: 10 } });
    await until(() => ft._source.x === 3 * SQ, `2 squares east, at ${where(ft)}`);
    t.equal(left(ft), 30, "no movement used");
  });

  await buttonStep("Swap places costs 5 ft", async () => {
    const a = where(ft), b = where(gt);
    await press(t, "swap");
    await dialog(t, { title: "Swap places", fields: { other: gt.id, cost: true } });
    await until(() => where(ft) === b && where(gt) === a, `swapped: fighter ${where(ft)}, goblin ${where(gt)}`);
    await until(() => left(ft) === 25, `25 ft left, got ${left(ft)}`);
  });

  await buttonStep("Hide, the card's Stealth, Roll, Accept, then Made noise", async () => {
    if (!hideOn()) return;
    try {
      t.fixDice(0.22);
      const before = lastWith("fp-hide-ok");
      await press(t, "hide");
      const ask = await cardWith("fp-hide-ok", before);
      const checks = lastWith("fp-check-roll");
      await cardButton(t, ask, "fp-hide-ok");
      const check = await cardWith("fp-check-roll", checks);
      await cardButton(t, check, "fp-check-roll");
      await dialog(t, { button: "normal" });
      await until(() => state(check).result, "Stealth rolled");
      t.ok(state(check).result.success, `Stealth succeeds, total ${state(check).result.total}`);
      await cardButton(t, check, "fp-check-accept");
      await until(() => isHidden(ft), "Hiding");
      await select(ft);
      await press(t, "noise");
      await until(() => !isHidden(ft), "hiding ended");
    } finally {
      t.fixDice(0.53);
      await endHiding(ft, "self-test");
    }
  });
}

/** Card buttons. */
export async function cardSteps(t, h) {
  const { cardButton, cardWith, feat, fighter, fresh, ft, goblin, gt, lastWith, newest, state, until } = h;
  // Card buttons.
  await t.step("Card: Ask to allow, Refuse and Allow", async () => {
    await fresh();
    const no = await onAllowRequest({ tokenUuid: ft.uuid, from: game.user.id });
    await cardButton(t, no, "fp-allow-no");
    await until(() => no.content.includes("GM: refused"), "card says refused");
    t.ok(!getOverride(ft), "no override after Refuse");
    const yes = await onAllowRequest({ tokenUuid: ft.uuid, from: game.user.id });
    await cardButton(t, yes, "fp-allow-yes");
    await until(() => getOverride(ft)?.allow, "Allow this plan set");
    t.ok(yes.content.includes("GM: allowed"), "card says allowed");
  });

  await t.step("Card: Advantage, then Success closes a check", async () => {
    await fresh();
    const msg = await postCheckCard(ft, { roll: { type: "ability", key: "str" }, dc: 10, title: "Test check", purpose: "selftest" });
    await cardButton(t, msg, "fp-check-adv");
    await until(() => state(msg).mode === "advantage", "Advantage set");
    await cardButton(t, msg, "fp-check-success");
    await until(() => state(msg).resolved, "closed");
    t.equal(state(msg).result.success, true, "a success");
  });

  await t.step("Card: It hit applies Shocking Grasp", async () => {
    if (!effectsOn()) return;
    await fresh();
    await clearEffects(gt);
    try {
      const before = lastWith("fp-hit");
      const name = ON_HIT.find(e => e.names.includes("Shocking Grasp")).names[0];
      await onHitMessage({ targets: [gt.uuid], source: fighter.uuid, name, known: false });
      const msg = await cardWith("fp-hit", before);
      await cardButton(t, msg, "fp-hit");
      await until(() => cantOpportunityAttack(gt), "goblin can't make Opportunity Attacks");
      await until(() => msg.content.includes("It hit."), "card says It hit");
    } finally { await clearEffects(gt); }
  });

  await t.step("Card: Sentinel Skip uses no Reaction, Grant uses it", async () => {
    await fresh();
    const sentinel = await feat(fighter, "Sentinel");
    try {
      let before = lastWith("fp-guard-skip");
      await setDisengaged(gt, true, "self-test");
      const first = await cardWith("fp-guard-skip", before);
      await cardButton(t, first, "fp-guard-skip");
      await until(() => first.content.includes("Skipped."), "card says Skipped");
      t.ok(!reactionUsed(ft), "no Reaction used");
      await setDisengaged(gt, false, "self-test");
      before = lastWith("fp-guard-skip");
      await setDisengaged(gt, true, "self-test");
      const second = await cardWith("fp-guard-skip", before);
      await cardButton(t, second, "fp-guard");
      await until(() => reactionUsed(ft), "Reaction used");
    } finally {
      await setDisengaged(gt, false, "self-test");
      await sentinel.delete();
    }
  });

  await t.step("Card: Search, Not found keeps hiding, Found ends it", async () => {
    if (!hideOn()) return;
    await fresh();
    await setHidden(ft, 16);
    try {
      let before = lastWith("fp-notfound");
      await goblin.rollSkill({ skill: "prc" }, { configure: false });
      const first = await cardWith("fp-notfound", before);
      await cardButton(t, first, "fp-notfound");
      await until(() => !first.content.includes('data-action="fp-found"'), "first card closed");
      t.ok(isHidden(ft), "still hidden");
      before = first.id;
      await goblin.rollSkill({ skill: "prc" }, { configure: false });
      const second = await t.waitFor(() => {
        const m = newest(x => x.content.includes('data-action="fp-found"'));
        return m && m.id !== before ? m : null;
      }, { timeout: 10000, message: "second Search card" });
      await cardButton(t, second, "fp-found");
      await until(() => !isHidden(ft), "found");
    } finally { await endHiding(ft, "self-test"); }
  });
}

/** Planner: clicks and keys. */
export async function plannerSteps(t, h) {
  const { SQ, ally: at, barStep, clickMap, feat, fighter, ft, gt, key, pause, pick, picker, place, plan, press, saved, shiftWheel, statusText, until } = h;
  /* ---- Planner: clicks and keys ---- */

  await barStep("Planner: map clicks add points, right-click and Backspace remove, Enter saves", async () => {
    await plan();
    await clickMap(3, 5);
    await clickMap(5, 5);
    await clickMap(6, 5);
    await clickMap(6, 5, 2);
    await clickMap(5, 7);
    await key("Backspace");
    await key("Enter");
    await until(() => saved()[0]?.waypoints.length === 2, () => `2 points saved, got ${JSON.stringify(saved())}`);
    t.equal(saved()[0].waypoints[1].x, 5 * SQ, "second point at column 5");
  });

  await barStep("Planner: [ ] and Shift+wheel set the height, Escape saves", async () => {
    await plan();
    await key("]");
    await until(() => /Next point: 5 ft up/.test(statusText()), () => `5 ft up after ], bar says "${statusText()}"`);
    await key("[");
    await until(() => /Next point: 0 ft up/.test(statusText()), () => `0 ft after [, bar says "${statusText()}"`);
    await shiftWheel(-100);
    await until(() => /Next point: 5 ft up/.test(statusText()), () => `5 ft up after Shift+wheel, bar says "${statusText()}"`);
    await clickMap(2, 5);
    await key("Escape");
    await until(() => saved()[0]?.waypoints[0]?.elevation === 5, () => `point 5 ft up, got ${JSON.stringify(saved())}`);
  });

  await barStep("Planner: New leg, and a hidden creature is told who would see it", async () => {
    await place(gt, 8, 5);
    await setHidden(ft, 16);
    try {
      await plan();
      await clickMap(3, 5);
      await pause();
      const texts = [];
      const walk = node => { if (typeof node.text === "string") texts.push(node.text); (node.children ?? []).forEach(walk); };
      walk(canvas.interface);
      t.ok(texts.some(s => s.includes("in sight of Test Goblin")), `map labels: ${texts.filter(s => s.includes("ft")).join(" / ")}`);
      await press(t, "leg");
      await clickMap(4, 5);
      await press(t, "done");
      await until(() => saved().length === 2, () => `two legs, got ${saved().length}`);
    } finally { await endHiding(ft, "self-test"); }
  }, { on: hideOn() });

  await barStep("Planner: the picker sets a High Jump and ] adds 1 ft", async () => {
    const str = fighter.system.abilities.str.value;
    await fighter.update({ "system.abilities.str.value": 16 });
    try {
      await plan();
      await pick("highjump");
      await until(() => /High Jump: 6 ft/.test(statusText()), () => `limits on the bar: "${statusText()}"`);
      await key("]");
      await until(() => /Next point: 4 ft up/.test(statusText()), () => `standing 3 ft plus 1: "${statusText()}"`);
      await clickMap(2, 5);
      await press(t, "done");
      await until(() => saved()[0]?.waypoints[0]?.fpJump === "high", () => JSON.stringify(saved()));
    } finally { await fighter.update({ "system.abilities.str.value": str }); }
  }, { on: jumpingOn() });

  await barStep("Planner: the picker plans a teleport with a map click", async () => {
    const jaunt = await feat(fighter, "Cloud's Jaunt");
    try {
      await plan();
      await pick("tp:clouds-jaunt");
      await clickMap(5, 5);
      await press(t, "done");
      await until(() => saved()[0]?.waypoints[0]?.fpTeleport?.id === "clouds-jaunt", () => JSON.stringify(saved()));
      t.equal(saved()[0].waypoints[0].action, "blink", "a blink point");
    } finally { await jaunt.delete(); }
  }, { on: teleportOn() });
}

/**
 * 0.23.0 layout (05 section 17a, 17h, 17i). The dry run has the installed bar on screen, which may predate this
 * layout, so these steps return at once in a dry run and are checked by the installed run.
 */
export async function layoutSteps(t, h) {
  const { BAR, barStep, clickMap, ft, gt, key, left, pickCreature, plan, press, saved, shown, until } = h;
  const get = fp => document.querySelector(`${BAR} [data-fp="${fp}"]`);
  const visible = fp => !!get(fp)?.offsetParent;
  const name = () => document.querySelector(`${BAR} .fp-name`)?.textContent ?? "";
  /** Close any open menu, so the next step starts with the bar as a person first sees it. */
  const closeMenus = async () => {
    for (const id of ["fix", "goals", "more"]) {
      if (get(id)?.getAttribute("aria-expanded") === "true") {
        await t.press(`${BAR} [data-fp="${id}"]`, { label: `close menu "${id}"` });
        await until(() => get(id)?.getAttribute("aria-expanded") === "false", `menu "${id}" closed`);
      }
    }
  };
  const layoutStep = (title, fn) => barStep(title, async () => {
    if (globalThis.flightPlanDryRun) return;
    await closeMenus();
    try { await fn(); } finally { await closeMenus(); }
  });

  await layoutStep("Bar layout: 5 ft is hidden until Fix opens, and Fix stays open after a redraw", async () => {
    t.ok(get("plus"), `5 ft button in the page, bar shows: ${shown()}`);
    t.equal(visible("plus"), false, "5 ft hidden while Fix is closed");
    t.equal(visible("disengage"), true, "Disengage shown in the Action row");
    await t.press(`${BAR} [data-fp="fix"]`, { label: "Fix" });
    await until(() => visible("plus"), "5 ft shown after Fix");
    await t.press(`${BAR} [data-fp="plus"]`, { label: "5 ft" });
    await until(() => left(ft) === 35, `35 ft, got ${left(ft)}`);
    // Wait for the bar itself to show the new number, so the checks below read the redrawn bar.
    const barFeet = () => document.querySelector(`${BAR} .fp-left b`)?.textContent;
    await until(() => barFeet() === "35", () => `bar redrawn with 35 ft, shows "${barFeet()}"`);
    t.equal(visible("plus"), true, "5 ft still shown after the redraw");
    t.equal(get("fix")?.getAttribute("aria-expanded"), "true", "Fix still marked open");
    await t.press(`${BAR} [data-fp="fix"]`, { label: "Fix again" });
    await until(() => !visible("plus") && !!get("plus"), "5 ft hidden again, still in the page");
  });

  await layoutStep("Bar layout: the picker makes the bar about another creature and selects it", async () => {
    t.equal(name(), ft.name, "bar starts on the fighter");
    t.ok(get("pick"), `picker drawn, bar shows: ${shown()}`);
    t.equal(document.querySelectorAll(`${BAR} [data-fp="switch0"]`).length, 0, "no Switch to button");
    await pickCreature(t, gt);
    await until(() => name() === gt.name && gt.object?.controlled, () => `bar on ${gt.name}, got "${name()}", goblin selected ${!!gt.object?.controlled}`);
    t.equal(document.querySelector(`${BAR} [data-fp="pick"][data-token="${gt.id}"]`)?.getAttribute("aria-pressed"), "true", "goblin marked in the picker");
    await pickCreature(t, ft);
    await until(() => name() === ft.name && ft.object?.controlled, () => `bar back on ${ft.name}, got "${name()}"`);
  });

  await layoutStep("Bar layout: picking while planning saves the path first", async () => {
    await plan();
    await clickMap(3, 5);
    await pickCreature(t, gt);
    await until(() => name() === gt.name && !get("done"), () => `bar on ${gt.name} with the planner closed, got "${name()}", Done ${!!get("done")}`);
    t.equal(saved()[0]?.waypoints.length, 1, `the fighter's path was saved: ${JSON.stringify(saved())}`);
    await pickCreature(t, ft);
  });

  await layoutStep("Bar layout: Goals opens the goal rows, and a goal opens the planner with its steps", async () => {
    t.equal(visible("goal-away"), false, "goal rows hidden while Goals is closed");
    await press(t, "goal-away");
    await until(() => visible("done"), "planner open (Done on the bar)");
    const box = () => document.querySelector(`${BAR} .fp-goal`)?.textContent ?? "";
    t.ok(box().includes("Break away") && box().includes("Disengage"), `goal steps on the bar: "${box()}"`);
    t.ok(/Press Done before you select another token/.test(document.querySelector(`${BAR} .fp-status`)?.textContent ?? ""), "planning status contains the Done reminder");
    await key("Escape");
    await until(() => !get("done") && !document.querySelector(`${BAR} .fp-goal`), "planner and goal steps closed");
  });
}
