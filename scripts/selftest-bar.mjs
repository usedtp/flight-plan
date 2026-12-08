/*
 * Flight Plan self-test: The bar: hiding it, drawing it, its buttons and windows, card buttons, the planner's clicks and keys,
 * the 0.23.0 layout (Fix menu, creature picker, goals) and the 0.26.0 goals with lit squares (17i).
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
import { MODULE_ID, record } from "./movement-log.mjs";
import { getOverride, onAllowRequest } from "./override.mjs";
import { hideBar, renderPanel } from "./panel.mjs";
import { endSquare, session, setNote, startPlanning, stopPlanning } from "./planner.mjs";
import { getPlan, savePlan } from "./plan.mjs";
import { reactionUsed } from "./reaction.mjs";
import { teleportOn } from "./teleport.mjs";
import { allMessages, answerWaiting, changeRoute, getRequest, isOpen, onRouteRequest, onRouteWithdraw, waitingCount, waitingList } from "./approval.mjs";
import { acceptProposal, getProposal, withdrawProposal } from "./proposals.mjs";
import { onExtraRequest } from "./requests.mjs";
import { onDashActivity, onUndashMessage, playerDashButton } from "./spells.mjs";
import { isTurnOf, ledger, remainingFor, tokenDistance } from "./tokens.mjs";
import { litSquares, plannerConstrain, targetsFor, usesFor } from "./goals.mjs";
import { goalFromOldPlan, goalTree, level2, level3 } from "./goal-tree.mjs";
import { summaryFor } from "./goal-scene.mjs";
import { canSee } from "./sight.mjs";
import { dragSpotsFor, grappleTargetsFor, hinderScene } from "./hinder.mjs";
import { awayInfo } from "./away.mjs";
import { onUrgeMessage, urgeWait } from "./explore.mjs";
import { onDragMessage } from "./grapple.mjs";

/*
 * Bar steps click the installed bar, so a dry run leaves them out as not run (never as passed, B84) unless it was asked
 * for them (dryRun({ ..., layout: true }), only when the branch changes no bar file: checks/batch.py decides).
 */
const NOT_IN_DRY_RUN = "dry run: bar layout, installed run only";
const skipsLayout = t => !!globalThis.flightPlanDryRun && !t.layout;
/** A dry run must never draw the branch bar (it makes a second one): drive the installed panel instead. */
const panelInUse = async () => (globalThis.flightPlanDryRun
  ? import(`${globalThis.location.origin}/modules/flight-plan/scripts/panel.mjs`)
  : { renderPanel, hideBar });
/** A second copy of the panel module would append a second bar, and these steps would not notice. */
const assertOneBar = t => t.equal(document.querySelectorAll("#flight-plan-panel").length, 1, "one bar on the page");

/** The bar can be hidden and comes back. */
export async function hideBarStep(t, h) {
  const { combat, goblin, run, view } = h;
  await t.step("Title strip: title, menu and close in the top corner like a Foundry window, drag by the strip", async () => {
    // asserts: scripts/panel.mjs .fp-titlebar, .fp-title, [data-fp=menu], [data-fp=dismiss]; scripts/drag.mjs addTitleDrag
    if (skipsLayout(t)) t.notRun(NOT_IN_DRY_RUN);
    if (!game.settings.get(MODULE_ID, "enabled")) return;
    const { renderPanel } = await panelInUse();
    const bar = () => document.getElementById("flight-plan-panel");
    const before = game.settings.get(MODULE_ID, "barHidden") ?? null;
    try {
      view();
      await game.settings.set(MODULE_ID, "barHidden", null);
      await renderPanel();
      await t.waitFor(() => bar()?.querySelector(".fp-titlebar"), { message: "bar with a title strip" });
      const strip = bar().querySelector(".fp-titlebar");
      const sr = strip.getBoundingClientRect();
      t.ok(sr.width > 0 && sr.height > 0, `the strip is laid out: ${sr.width} x ${sr.height}`);
      t.equal(bar().firstElementChild, strip, "the strip is the first thing in the bar");
      t.equal(strip.querySelector(".fp-title")?.textContent.trim(), "Flight Plan", "title text");
      const menu = strip.querySelector("[data-fp=menu]");
      const close = strip.querySelector("[data-fp=dismiss]");
      t.ok(menu && close, "menu and close buttons are in the strip");
      const mr = menu.getBoundingClientRect();
      const cr = close.getBoundingClientRect();
      t.ok(cr.right >= sr.right - 12, `close is in the top right corner: close right ${cr.right}, strip right ${sr.right}`);
      t.ok(mr.right <= cr.left + 0.5, `the menu button sits left of close: ${mr.right} <= ${cr.left}`);
      t.ok(cr.top >= sr.top - 0.5 && cr.bottom <= sr.bottom + 0.5, "close is inside the strip's height");
      t.ok(!bar().querySelector(".fp-grip"), "no grip dots");
      t.ok(!bar().querySelector(".fp-main [data-fp=dismiss], .fp-main .fp-report"), "no close button and no Error/Unclear row in the name row");
      // The menu holds the reports and the reset.
      menu.click();
      await t.waitFor(() => bar().querySelector(".fp-menu:not([hidden])"), { message: "menu open" });
      const items = [...bar().querySelectorAll(".fp-menu button")].map(b => b.textContent.trim());
      t.equal(items.join(" | "), "Report: Error | Report: Unclear | Reset bar position", "menu items");
      menu.click();
      await t.waitFor(() => !bar().querySelector(".fp-menu:not([hidden])"), { message: "menu closed" });
      // Drag by empty space in the strip.
      const title = strip.querySelector(".fp-title");
      const tr = title.getBoundingClientRect();
      const x0 = sr.left + sr.width / 2, y0 = tr.top + tr.height / 2;
      const left0 = bar().getBoundingClientRect().left;
      title.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientX: x0, clientY: y0 }));
      window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: x0 - 80, clientY: y0 }));
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: x0 - 80, clientY: y0 }));
      await t.waitFor(() => Math.abs(bar().getBoundingClientRect().left - left0) > 20, { message: "bar moved by its strip" });
      t.ok(bar().getBoundingClientRect().left < left0, `moved left: ${left0} -> ${bar().getBoundingClientRect().left}`);
    } finally {
      await game.settings.set(MODULE_ID, "panelPos", null);
      await game.settings.set(MODULE_ID, "barHidden", before);
      await renderPanel();
    }
  });

  await t.step("the bar can be hidden and comes back on the next NPC turn", async () => {
    if (skipsLayout(t)) t.notRun(NOT_IN_DRY_RUN);
    // No bar to test while Flight Plan is switched off.
    if (!game.settings.get(MODULE_ID, "enabled")) return;
    const { renderPanel, hideBar } = await panelInUse();
    const before = game.settings.get(MODULE_ID, "barHidden") ?? null;
    const bar = () => document.getElementById("flight-plan-panel");
    try {
      view();
      await game.settings.set(MODULE_ID, "barHidden", null);
      await renderPanel();
      await t.waitFor(() => bar()?.querySelector("[data-fp=dismiss]"), { message: "bar with a hide button" });
      assertOneBar(t);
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
    if (skipsLayout(t)) t.notRun(NOT_IN_DRY_RUN);
    if (!game.settings.get(MODULE_ID, "enabled")) return;
    const { renderPanel } = await panelInUse();
    await clear();
    const before = game.settings.get(MODULE_ID, "barHidden") ?? null;
    try {
      await game.settings.set(MODULE_ID, "barHidden", null);
      await savePlan(ft, [{ waypoints: [east(2)] }]);
      view();
      await renderPanel();
      await t.waitFor(() => document.querySelector("#flight-plan-panel [data-fp=go]"), { message: "Next button on the bar" });
      assertOneBar(t);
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
    // Before the fresh turn: a Speed effect an earlier step left would keep it waiting for 30 ft.
    await clearEffects(ft);
    await clearEffects(gt);
    await fresh();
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
    try {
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
    } finally { await clearEffects(ft); }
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
    // The card is saved after the override (a server round trip): wait for the card, then both are done (M13).
    await until(() => yes.content.includes("GM: allowed"), () => `card says allowed: ${yes.content}`);
    t.ok(getOverride(ft)?.allow, "Allow this plan set");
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
  const { SQ, ally: at, apply, barStep, clickMap, feat, fighter, ft, gt, key, mapLabels, pause, pick, picker, place, plan, press, saved, shiftWheel, statusText, until, waypoint } = h;
  /* ---- Planner: clicks and keys ---- */

  await barStep("Planner: a click sets the end square, clicking it again locks it; right-click and Backspace undo; Enter saves", async () => {
    await plan();
    await waypoint(3, 5);
    await waypoint(5, 5);
    await clickMap(6, 5);
    await clickMap(6, 5, 2);
    await clickMap(5, 7);
    await key("Backspace");
    await key("Enter");
    await until(() => saved()[0]?.waypoints.length === 2, () => `2 points saved, got ${JSON.stringify(saved())}`);
    t.equal(saved()[0].waypoints[1].x, 5 * SQ, "second point at column 5");
  });

  // 05b 18.10. Branch planner on the map (no bar), so it also runs in a dry run.
  await barStep("Planner: clicking the end square again locks it, and saving keeps both squares", async () => {
    startPlanning(ft, () => {});
    try {
      await clickMap(5, 5);
      t.equal(endSquare()?.x, 5 * SQ, `an end square after one click: ${JSON.stringify(session?.legs)}`);
      await clickMap(5, 5);
      t.equal(endSquare(), null, `locked by the second click: ${JSON.stringify(session?.legs)}`);
      await clickMap(7, 5);
      t.equal(endSquare()?.x, 7 * SQ, `a new end square after the lock: ${JSON.stringify(session?.legs)}`);
    } finally { await stopPlanning(true); }
    const w = saved()[0]?.waypoints ?? [];
    t.equal(JSON.stringify(w.map(p => [p.x / SQ, p.y / SQ])), "[[5,5],[7,5]]", `saved: ${JSON.stringify(saved())}`);
    t.equal(w.filter(p => "open" in p).length, 0, `no open field saved: ${JSON.stringify(w)}`);
  });

  await barStep("Planner: the end square is a dashed outline in the path colour; a locked waypoint stays a dot", async () => {
    const find = (name, node = canvas.interface, out = []) => { if (node.name === name) out.push(node); for (const c of node.children ?? []) find(name, c, out); return out; };
    // In a dry run the installed copy's planner drawing stays on the map after it closes, with its last dots: drop them.
    for (const g of find("flight-plan-planner")) g.fpDots = [];
    startPlanning(ft, () => {});
    try {
      await clickMap(3, 5);
      await clickMap(3, 5);
      await clickMap(6, 5);
      const ends = find("flight-plan-end");
      t.equal(ends.length, 1, `one end square outline, found ${ends.length}`);
      const b = ends[0].getLocalBounds();
      const where = `outline bounds ${JSON.stringify([b.x, b.y, b.width, b.height])}`;
      t.ok(Math.abs(b.x - 6 * SQ) <= 6 && Math.abs(b.y - 5 * SQ) <= 6, `at square (6,5): ${where}`);
      t.ok(Math.abs(b.width - SQ) <= 12 && Math.abs(b.height - SQ) <= 12, `one square wide and high: ${where}`);
      t.equal(ends[0].fpColor, 0x3fbf5f, "path colour: green within movement");
      const dots = JSON.stringify(find("flight-plan-planner").flatMap(g => g.fpDots ?? []));
      t.equal(dots, JSON.stringify([{ x: 3.5 * SQ, y: 5.5 * SQ }]), `only the locked waypoint is a dot: ${dots}`);
    } finally { await stopPlanning(false); }
    t.equal(find("flight-plan-end").length, 0, "outline gone with the planner");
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
      const texts = mapLabels();
      t.ok(texts.some(s => s.includes("in sight of Test Goblin")), `map labels: ${texts.filter(s => s.includes("ft")).join(" / ")}`);
      await press(t, "leg");
      await clickMap(4, 5);
      await apply();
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
      await apply();
      await until(() => saved()[0]?.waypoints[0]?.fpJump === "high", () => JSON.stringify(saved()));
    } finally { await fighter.update({ "system.abilities.str.value": str }); }
  }, { on: jumpingOn() });

  await barStep("Planner: the picker plans a teleport with a map click", async () => {
    const jaunt = await feat(fighter, "Cloud's Jaunt");
    try {
      await plan();
      await pick("tp:clouds-jaunt");
      await clickMap(5, 5);
      await apply();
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
  const { BAR, barStep, clickMap, fighter, ft, gt, key, left, pickCreature, place, plan, press, saved, setSpeeds, shown, until } = h;
  const get = fp => document.querySelector(`${BAR} [data-fp="${fp}"]`);
  const visible = fp => !!get(fp)?.offsetParent;
  const name = () => document.querySelector(`${BAR} .fp-name`)?.textContent ?? "";
  /** Close any open menu, so the next step starts with the bar as a person first sees it. */
  const closeMenus = async () => {
    for (const id of ["fix", "more"]) {
      if (get(id)?.getAttribute("aria-expanded") === "true") {
        await t.press(`${BAR} [data-fp="${id}"]`, { label: `close menu "${id}"` });
        await until(() => get(id)?.getAttribute("aria-expanded") === "false", `menu "${id}" closed`);
      }
    }
  };
  /**
   * proposals: false turns "GM can propose paths" off for the step: with it on, the GM planning for the fighter (a
   * player-owned token in the test) writes a suggestion, not the plan the step reads. proposals: true is for the step
   * that tests the suggestion itself.
   */
  const layoutStep = (title, fn, { proposals = null } = {}) => (skipsLayout(t)
    ? t.step(title, async () => t.notRun(NOT_IN_DRY_RUN))
    : barStep(title, async () => {
    const before = game.settings.get(MODULE_ID, "gmProposals");
    if (proposals !== null) await game.settings.set(MODULE_ID, "gmProposals", proposals);
    await closeMenus();
    try { await fn(); } finally {
      await closeMenus();
      if (proposals !== null) await game.settings.set(MODULE_ID, "gmProposals", before);
    }
  }));

  h.layoutStep = layoutStep; // goalSteps' bar step uses the same menus and gmProposals handling
  await layoutStep("Bar layout: 5 ft is hidden until Fix opens, and Fix stays open after a redraw", async () => {
    t.ok(get("plus"), `5 ft button in the page, bar shows: ${shown()}`);
    t.equal(visible("plus"), false, "5 ft hidden while Fix is closed");
    t.equal(visible("disengage"), false, "Disengage is under More");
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
    await until(() => name() === gt.name && !get("apply"), () => `bar on ${gt.name} with the planner closed, got "${name()}", Apply ${!!get("apply")}`);
    t.equal(saved()[0]?.waypoints.length, 1, `the fighter's path was saved: ${JSON.stringify(saved())}`);
    await pickCreature(t, ft);
  });

  await layoutStep("Bar layout: Waiting for you shows a route request, and Approve on the bar runs it", async () => {
    await savePlan(ft, [{ waypoints: [h.east(3)] }]);
    const before = waitingCount(allMessages(), ft.uuid);
    const msg = await onRouteRequest({ type: "routeRequest", tokenUuid: ft.uuid, waypoints: [h.east(3)], fromPlan: true, requestId: "fpselftestw1", from: game.user.id });
    const line = () => document.querySelector(`${BAR} .fp-wait[data-msg="${msg.id}"]`);
    await until(() => line(), () => `Waiting for you line on the bar, bar shows: ${shown()}`);
    t.ok(line().textContent.includes(ft.name), `line names the fighter: "${line().textContent}"`);
    const n = before + 1;
    const pickText = () => document.querySelector(`${BAR} [data-fp="pick"][data-token="${ft.id}"]`)?.textContent ?? "";
    await until(() => pickText().includes(`(${n})`), () => `picker shows ${n} open for the fighter: "${pickText()}"`);
    await press(t, "wait", `[data-fp="wait"][data-action="fp-route-yes"][data-msg="${msg.id}"]`);
    await until(() => ft._source.x === 3 * h.SQ, () => `fighter moved after Approve on the bar, at ${ft._source.x / h.SQ}`);
    await until(() => !line(), "Waiting for you line gone");
    await until(() => msg.content.includes("Approved"), () => `card text: ${msg.content}`);
    t.ok(msg.content.includes("Approved"), `card closed too: ${msg.content}`); // M13 ok: waited on this text just above
  });

  // 05b 18.10: the planning bar.
  await layoutStep("Planning bar: Set waypoint only with an end square; Set waypoint, Undo, New leg, Start over, Apply", async () => {
    const row = () => [...document.querySelectorAll(`${BAR} [data-fp]`)].filter(b => ["setpoint", "undo", "leg", "wipe", "apply"].includes(b.dataset.fp));
    const order = () => row().map(b => b.dataset.fp).join(",");
    await plan();
    t.equal(get("setpoint"), null, `nothing open yet, no Set waypoint: ${order()}`);
    await clickMap(3, 5);
    await until(() => get("setpoint")?.offsetParent, () => `Set waypoint after a click: ${order()}`);
    t.equal(order(), "setpoint,undo,leg,wipe,apply", `order on the bar: ${shown()}`);
    t.equal(row().filter(b => !b.offsetParent).map(b => b.dataset.fp).join(","), "", `all shown: ${order()}`);
    t.equal(get("undo").textContent.trim(), "Undo", "Undo label");
    t.equal([...document.querySelectorAll(`${BAR} button`)].filter(b => b.textContent.trim() === "Done").length, 0, `no Done button on the planning bar: ${shown()}`);
    await press(t, "setpoint");
    await until(() => !get("setpoint"), () => `Set waypoint gone once locked: ${order()}`);
    await press(t, "apply");
    await until(() => !get("apply"), "planner closed");
    await until(() => saved()[0]?.waypoints.length === 1, () => `the path saved: ${JSON.stringify(saved())}`);
    t.equal(JSON.stringify(saved()[0].waypoints.map(p => [p.x / h.SQ, p.y / h.SQ])), "[[3,5]]", `saved: ${JSON.stringify(saved())}`);
  }, { proposals: false });

  await layoutStep("Bar layout: Dashed shows on the bar, and Remove Dash takes it back", async () => {
    await playerDashButton(ft);
    const barText = () => document.querySelector(`${BAR} .fp-left`)?.textContent ?? "";
    const barFeet = () => document.querySelector(`${BAR} .fp-left b`)?.textContent;
    await until(() => barFeet() === "60", () => `bar shows 60 ft: "${barFeet()}"`);
    await until(() => barText().includes("Dashed"), () => `bar shows Dashed: "${barText()}"`);
    await press(t, "undash");
    await until(() => left(ft) === 30, () => `30 ft after Remove Dash, got ${left(ft)}`);
    await until(() => !barText().includes("Dashed"), () => `Dashed gone from the bar: "${barText()}"`);
  });

  await layoutStep("Bar layout: Goals opens the goal rows, and a goal opens the planner with its card and steps (05b 18.1)", async () => {
    t.equal(visible("goal-retreat"), true, "goal rows are open without a press (05 22.5)");
    await press(t, "goal-retreat");
    await until(() => visible("apply"), "planner open (Apply on the bar)");
    const box = () => document.querySelector(`${BAR} .fp-goal`)?.textContent ?? "";
    t.ok(box().includes("Get away › Retreat") && box().includes("Next: Way out"), `goal fold line and next step on the bar: "${box()}"`);
    await key("Escape");
    await until(() => !get("apply"), "planner closed");
    // read the goal rows as drawn
    const goalButtons = [...document.querySelectorAll(`${BAR} [data-fp^="goal-"]`)];
    t.ok(goalButtons.length >= 10, `goal buttons drawn: ${goalButtons.length}`);
    t.equal(goalButtons.filter(b => b.disabled || b.getAttribute("aria-disabled") === "true" || /fp-off|fp-grey/.test(b.className)).length, 0, `no goal button disabled or grey: ${goalButtons.map(b => b.className).join("|")}`);
    await press(t, "goal-retreat");
    await until(() => visible("apply"), "planner open again");
    t.ok(/Press Apply before you select another token/.test(document.querySelector(`${BAR} .fp-status`)?.textContent ?? ""), "planning status contains the Apply reminder");
    await key("Escape");
    await until(() => !get("apply") && !document.querySelector(`${BAR} .fp-goal`), "planner and goal steps closed");
  });

  /* ---- 0.25.0 How row and Avoid row on the bar (17g) ---- */
  const how = () => [...document.querySelectorAll(`${BAR} [data-fp="how"]`)].map(b => `${b.dataset.how}${b.offsetParent ? "" : " (hidden)"}`).join(",");
  const status = () => document.querySelector(`${BAR} .fp-status`)?.textContent ?? "";

  await layoutStep("How row: only what the fighter has; Fly appears with a Fly Speed; Climb plans climb points", async () => {
    const jumps = jumpingOn() ? "longjump,highjump" : "jump";
    await plan();
    t.equal(how(), `,climb,swim,${jumps},other`, `walk-only fighter, bar shows: ${shown()}`);
    await key("Escape");
    await until(() => !get("apply"), "planner closed");
    await setSpeeds(fighter, { fly: 30 });
    try {
      await plan();
      await until(() => how().includes("fly"), () => `Fly with a Fly Speed: ${how()}`);
      t.equal(how(), `,climb,swim,fly,${jumps},other`, "with a Fly Speed");
      await press(t, "how", `[data-fp="how"][data-how="climb"]`);
      await until(() => document.querySelector(`${BAR} [data-fp="how"][data-how="climb"]`)?.getAttribute("aria-pressed") === "true", () => `Climb marked: ${how()}`);
      await clickMap(2, 5);
      await press(t, "apply");
      await until(() => saved()[0]?.waypoints[0]?.action === "climb", () => `a climb point: ${JSON.stringify(saved())}`);
    } finally { await setSpeeds(fighter, { fly: 0 }); }
  });

  await layoutStep("Avoid row: the bar warns of an Opportunity Attack; Disengage in the Avoid row clears the warning", async () => {
    await place(gt, 2, 5);
    await plan();
    await clickMap(1, 8);
    await until(() => status().includes("This path provokes an Opportunity Attack: Test Goblin."), () => `warning on the bar: "${status()}"`);
    t.ok(get("avoid")?.offsetParent, `Avoid row shown, bar shows: ${shown()}`);
    await press(t, "avoid", `[data-fp="avoid"][data-avoid="disengage"]`);
    await until(() => status().includes("No Opportunity Attacks: Disengage."), () => `cleared on the bar: "${status()}"`);
    t.ok(!status().includes("This path provokes"), `no warning left: "${status()}"`);
    await press(t, "apply");
    await until(() => getPlan(ft)?.avoid?.id === "disengage", () => `the pick saved with the plan: ${JSON.stringify(getPlan(ft))}`);
  }, { proposals: false });

  // B59 (0.37.1): "GM can propose paths" on, so the GM's plan for the player-owned fighter is a suggestion; it keeps the pick and the note.
  await layoutStep("Avoid row: a GM suggestion keeps the Avoid pick and the note, and Accept makes them the plan", async () => { // M14 ok: GM suggestions are on for this step on purpose
    if (globalThis.flightPlanDryRun) t.notRun("dry run: the step reads and sets the planner it imports, the installed bar is the one pressed");
    if (getProposal(ft)) await withdrawProposal(ft); // no old suggestion: the planner would load its legs and pick
    await savePlan(ft, []); // no plan: the pick the Accept leaves must come from the suggestion
    await place(gt, 2, 5);
    await plan();
    t.equal(session?.asProposal, true, "the GM's plan is a suggestion (GM can propose paths is on)");
    await clickMap(1, 8);
    await press(t, "avoid", `[data-fp="avoid"][data-avoid="disengage"]`);
    await until(() => status().includes("No Opportunity Attacks: Disengage."), () => `pick shown on the bar: "${status()}"`);
    setNote("over the table");
    await press(t, "apply");
    await until(() => getProposal(ft)?.avoid?.id === "disengage", () => `the pick saved with the suggestion: ${JSON.stringify(getProposal(ft))}`); // asserts: scripts/planner.mjs:133 and scripts/proposals.mjs:32
    t.equal(getProposal(ft)?.note, "over the table", `the note saved with the suggestion: ${JSON.stringify(getProposal(ft))}`);
    t.equal(getPlan(ft), null, `a suggestion is not the player's plan: ${JSON.stringify(getPlan(ft))}`);
    await acceptProposal(ft);
    await until(() => getPlan(ft)?.avoid?.id === "disengage", () => `Accept made the pick the plan's: ${JSON.stringify(getPlan(ft))}`); // asserts: scripts/proposals.mjs:55
    t.equal(getPlan(ft)?.note, "over the table", `Accept made the note the plan's: ${JSON.stringify(getPlan(ft))}`);
    t.equal(getProposal(ft), null, "the suggestion is used up");
  }, { proposals: true });
}

/**
 * 0.24.0: route approval, Waiting for you and player Dash (05 section 17b). GM side only: a player's drag and
 * Send to GM run in player browsers, so they are Node tests (tests/features.mjs "17b.1").
 */
export async function approvalSteps(t, h) {
  const { SQ, cardButton, cleanStep, east, fighter, ft, left, pause, until } = h;
  const at = () => `${ft._source.x / SQ},${ft._source.y / SQ}`;
  const request = (waypoints, requestId, how) => onRouteRequest({ type: "routeRequest", tokenUuid: ft.uuid, waypoints, fromPlan: true, requestId, from: game.user.id, how });
  const waiting = () => waitingList(allMessages());
  const listed = m => waiting().some(w => w.id === m?.id);

  await cleanStep("Route request: Approve on the card runs the leg and closes the card", async () => {
    await savePlan(ft, [{ waypoints: [east(3)] }]);
    const msg = await request([east(3)], "fpselftestr1");
    t.equal(msg?.getFlag(MODULE_ID, "kind"), "route", "route card posted");
    t.equal(getRequest(ft)?.id, "fpselftestr1", `request on the token: ${JSON.stringify(getRequest(ft))}`);
    t.equal(at(), "1,5", "not moved before Approve");
    await cardButton(t, msg, "fp-route-yes");
    await until(() => at() === "3,5", () => `fighter at 3,5 after Approve, at ${at()}`);
    await until(() => msg.content.includes("Approved"), () => `card says Approved: ${msg.content}`);
    t.equal(isOpen(msg), false, "card has no answer buttons left");
    t.equal(getRequest(ft), undefined, `request cleared: ${JSON.stringify(getRequest(ft))}`);
    await until(() => getPlan(ft) === null, () => `the leg ran, plan used up: ${JSON.stringify(getPlan(ft))}`);
  });

  await cleanStep("Route request: Refuse leaves the token in place and keeps the plan", async () => {
    await savePlan(ft, [{ waypoints: [east(4)] }]);
    const msg = await request([east(4)], "fpselftestr2");
    await cardButton(t, msg, "fp-route-no");
    await until(() => msg.content.includes("Refused"), () => `card says Refused: ${msg.content}`);
    t.equal(at(), "1,5", "not moved after Refuse");
    t.equal(getPlan(ft)?.legs[0]?.waypoints.at(-1)?.x, 4 * SQ, `plan kept: ${JSON.stringify(getPlan(ft))}`);
    t.equal(getRequest(ft), undefined, "request cleared");
  });

  await cleanStep("Route request: Change makes it the GM's suggestion; Take it back closes a card", async () => {
    const before = game.settings.get(MODULE_ID, "gmProposals");
    try {
      await game.settings.set(MODULE_ID, "gmProposals", true);
      const msg = await request([east(4)], "fpselftestr3");
      // The card's Change also opens the planner; the planner is covered by the bar steps.
      await changeRoute(msg, { open: false });
      await until(() => getProposal(ft)?.legs[0]?.waypoints.at(-1)?.x === 4 * SQ, () => `suggestion holds the route: ${JSON.stringify(getProposal(ft))}`);
      t.equal(isOpen(msg), false, `card closed after Change: ${msg.content}`);
      t.equal(getRequest(ft), undefined, "request cleared after Change");
      const back = await request([east(2)], "fpselftestr4");
      t.equal(isOpen(back), true, "second card open");
      await onRouteWithdraw({ type: "routeWithdraw", tokenUuid: ft.uuid, requestId: "fpselftestr4", from: game.user.id });
      await until(() => back.content.includes("Taken back"), () => `card says Taken back: ${back.content}`);
      t.equal(getRequest(ft), undefined, "request cleared after Take it back");
      t.equal(at(), "1,5", "never moved");
    } finally {
      await withdrawProposal(ft);
      await game.settings.set(MODULE_ID, "gmProposals", before);
    }
  });

  await cleanStep("Waiting for you: lists open route, Ask to allow and More movement cards; answering closes each", async () => {
    // Cards other steps left open for the fighter still count: compare with the number before.
    const open0 = waitingCount(allMessages(), ft.uuid);
    const route = await request([east(3)], "fpselftestr5");
    const allow = await onAllowRequest({ type: "allowRequest", tokenUuid: ft.uuid, from: game.user.id });
    const extra = await onExtraRequest({ type: "extraRequest", tokenUuid: ft.uuid, amount: 10, reason: "Self-test", duration: { units: "turn", value: 1 }, from: game.user.id });
    for (const [m, kind] of [[route, "route"], [allow, "allow"], [extra, "extra"]]) t.ok(listed(m), `${kind} card listed: ${JSON.stringify(waiting())}`);
    t.equal(waitingCount(allMessages(), ft.uuid), open0 + 3, `three more open for the fighter (picker count), ${open0} before`);
    await answerWaiting(extra.id, "fp-extra-no");
    await until(() => !listed(extra), () => `More movement gone: ${JSON.stringify(waiting())}`);
    await until(() => extra.content.includes("Denied"), () => `card text: ${extra.content}`);
    t.ok(extra.content.includes("Denied"), `More movement card closed as Denied: ${extra.content}`); // M13 ok: waited on this text just above
    await answerWaiting(allow.id, "fp-allow-no");
    await until(() => !listed(allow), () => `Ask to allow gone: ${JSON.stringify(waiting())}`);
    await until(() => allow.content.includes("GM: refused"), () => `card text: ${allow.content}`);
    t.ok(allow.content.includes("GM: refused"), `Ask to allow card closed as refused: ${allow.content}`); // M13 ok: waited on this text just above
    await answerWaiting(route.id, "fp-route-no");
    await until(() => !listed(route), () => `route gone: ${JSON.stringify(waiting())}`);
    t.equal(waitingCount(allMessages(), ft.uuid), open0, "back to the number before");
    t.equal(left(ft), 30, "nothing was granted");
  });

  await cleanStep("Route request: the goal saved with the plan is in the GM's words, on the card and in Waiting for you (17i)", async () => {
    const goal = { id: "attack", label: "Attack", use: "Longbow", target: "Test Goblin" };
    await savePlan(ft, [{ waypoints: [east(3)] }], { goal });
    t.equal(JSON.stringify(getPlan(ft)?.goal), JSON.stringify(goal), `goal saved on the plan: ${JSON.stringify(getPlan(ft))}`);
    const msg = await request([east(3)], "fpselftestr8");
    const want = "Walk · Goal: Attack Test Goblin with Longbow";
    t.equal(msg?.getFlag(MODULE_ID, "how"), want, `card flag: ${JSON.stringify(msg?.flags?.[MODULE_ID])}`);
    t.ok(msg.content.includes(`How: ${want}`), `card line: ${msg.content}`);
    t.equal(waiting().find(w => w.id === msg.id)?.text, `Route: Test Fighter. ${want}`, `Waiting for you: ${JSON.stringify(waiting())}`);
    await answerWaiting(msg.id, "fp-route-no");
    await until(() => !listed(msg), () => `route gone: ${JSON.stringify(waiting())}`);
    t.equal(at(), "1,5", "not moved");
  });

  await cleanStep("Route request: the GM card words come from the plan (Avoid pick, note) or from the player's message; Waiting for you shows them (17g.4)", async () => {
    const avoid = { id: "cunning", label: "Disengage (Cunning Action)", cost: "Bonus Action", kind: "disengage" };
    await savePlan(ft, [{ waypoints: [east(3)] }], { avoid, note: "self-test note" });
    const msg = await request([east(3)], "fpselftestr6");
    const want = "Walk · Avoid: Disengage (Cunning Action), Bonus Action · Note: self-test note";
    t.equal(msg?.getFlag(MODULE_ID, "how"), want, `card flag: ${JSON.stringify(msg?.flags?.[MODULE_ID])}`);
    t.ok(msg.content.includes(`How: ${want}`), `card line: ${msg.content}`);
    const line = waiting().find(w => w.id === msg.id);
    t.equal(line?.text, `Route: Test Fighter. ${want}`, `Waiting for you: ${JSON.stringify(waiting())}`);
    await answerWaiting(msg.id, "fp-route-no");
    await until(() => !listed(msg), () => `route gone: ${JSON.stringify(waiting())}`);
    // A player's Send to GM carries its own words (sendRoute, Node-tested): the card uses them, not the plan.
    const sent = await request([east(3)], "fpselftestr7", "Climb · Note: sent words");
    t.ok(sent.content.includes("How: Climb · Note: sent words"), `card uses the sent words: ${sent.content}`);
    await answerWaiting(sent.id, "fp-route-no");
    await until(() => !listed(sent), () => `second route gone: ${JSON.stringify(waiting())}`);
    t.equal(at(), "1,5", "not moved");
  });

  await cleanStep("Dash: the bar button and a sheet Dash add one Dash; a second sheet Dash adds; Remove Dash takes one back", async () => {
    t.equal(left(ft), 30, "30 ft at the start");
    await playerDashButton(ft);
    await until(() => left(ft) === 60, () => `60 ft after the Dash button, got ${left(ft)}, ledger ${JSON.stringify(ledger(ft))}`);
    const dash = { name: "Dash", item: { name: "Cunning Action" }, actor: fighter };
    await onDashActivity(dash);
    await until(() => ledger(ft).dashes?.[0]?.sheet === true, () => `sheet Dash paired with the button: ${JSON.stringify(ledger(ft))}`);
    t.equal(left(ft), 60, "the same Dash from the sheet adds nothing");
    // A name that must not match: Disengage from the same item adds no Dash (checked by the exact list below).
    await onDashActivity({ name: "Disengage", item: { name: "Cunning Action" }, actor: fighter });
    await pause(300);
    await onDashActivity(dash);
    await until(() => left(ft) === 90, () => `90 ft after a second Dash, got ${left(ft)}, ledger ${JSON.stringify(ledger(ft))}`);
    const dashes = () => JSON.stringify(ledger(ft).dashes);
    t.equal(dashes(), JSON.stringify([{ feet: 30, button: true, sheet: true }, { feet: 30, sheet: true }]), `two Dashes, the first paired, no Disengage: ${JSON.stringify(ledger(ft))}`);
    await onUndashMessage({ type: "undash", tokenUuid: ft.uuid, from: game.user.id });
    await until(() => left(ft) === 60, () => `60 ft after Remove Dash, got ${left(ft)}`);
    t.equal(dashes(), JSON.stringify([{ feet: 30, button: true, sheet: true }]), `the last Dash removed: ${JSON.stringify(ledger(ft))}`);
    t.equal(ledger(ft).dashed, true, `still Dashed: ${JSON.stringify(ledger(ft))}`);
  });
}

/**
 * 0.26.0: goals with lit squares (05 section 17i). The lit squares come from this build's goals.mjs directly, so
 * these run in the dry run too; the goal rows on the bar are the last step (installed run only).
 * The fighter stands at (1,5) with 30 ft (cleanStep). Squares are "col,row" of the token's top-left corner.
 */
export async function goalSteps(t, h) {
  const { BAR, SQ, cardButton, cardWith, cleanStep, clickMap, feat, fighter, ft, goblin, gt, lastWith, place, press, shown, state, until, wallAt } = h;
  const pressKey = h.key;
  const key = s => `${s.x / SQ},${s.y / SQ}`;
  // The planner's own wall and creature constraint, so these steps run the path the bar runs (reviewer, M14).
  const lit = (goal, o = {}) => litSquares(ft, { goal, budget: remainingFor(ft, ["walk"]) + (o.dash ? 30 : 0), gm: false, constrain: plannerConstrain(ft), ...o });
  const keys = l => l.map(key).sort().join(" ");
  const shadeAt = (l, col, row) => l.find(s => key(s) === `${col},${row}`)?.shade ?? "none";
  const around = (c, r) => [-1, 0, 1].flatMap(dx => [-1, 0, 1].map(dy => [c + dx, r + dy])).filter(([x, y]) => x !== c || y !== r).map(([x, y]) => `${x},${y}`).sort().join(" ");
  const equip = async (actor, names, equipped = true) => {
    const made = await t.items(actor, "dnd5e.equipment24", names);
    for (const i of made) await i.update({ "system.equipped": equipped });
    return made;
  };
  const useId = name => usesFor(ft, "attack").find(u => u.name === name);
  const carried = () => fighter.items.map(i => i.name).join(", ");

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

  /* ---- 05b 18.0 and 18.1: the goal tree from real actor data (runs in the dry run: the branch's own goal-tree.mjs and goal-scene.mjs) ---- */
  const treeNow = () => goalTree(summaryFor(ft));
  const idsIn = (group, tree = treeNow()) => tree.groups.find(g => g.id === group)?.goals.map(g => g.id) ?? [];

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

  await cleanStep("Goal tree: spells and a Potion of Healing from the pack read into their goals, level 3 only to spell level 2", async () => {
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
      t.ok(aoe.includes("Burning Hands") && !aoe.includes("Fireball"), `AoE rows (Fireball is level 3): ${aoe}`);
      const heal = level3("healing", "single", sum);
      t.ok(heal.some(r => r.name === "Cure Wounds" && r.when === "Action") && heal.some(r => r.name === "Potion of Healing" && r.item && /^Bonus Action, \d+ left$/.test(r.line2)), `Healing rows: ${JSON.stringify(heal)}`);
      t.equal(level2("spellDamage", sum).map(c => c.id).join(","), "single,aoe", `Spell damage level 2: ${level2("spellDamage", sum).map(c => c.id)}`);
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

  const rowText = fp => [...document.querySelectorAll(`${BAR} [data-fp="${fp}"]`)].map(b => `${b.textContent.trim().split(" ")[0]}${b.offsetParent ? "" : " (hidden)"}`).join(",");
  const status = () => document.querySelector(`${BAR} .fp-status`)?.textContent ?? "";
  const get = fp => document.querySelector(`${BAR} [data-fp="${fp}"]`);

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
      const activity = Array.from(made[0].system.activities).find(a => a.target?.template?.type);
      t.ok(activity, `Spike Growth has an area activity: ${JSON.stringify(made[0].system.target?.template)}`);
      // Only the player's map clicks are replaced: dnd5e builds the Region from the activity as a cast does (M12).
      Placement.place = async () => [{ type: "circle", x: at.x + SQ / 2, y: at.y + SQ / 2, radius: 4 * SQ, rotation: 0 }];
      t.ok(!idsIn("away").includes("hazard"), `before: ${idsIn("away")}`);
      created = await Placement.fromActivity(activity) ?? [];
      Placement.place = place0;
      t.equal(created[0]?.documentName, "Region", `a cast makes a Region: ${created.map(c => c.documentName)}`);
      t.equal(created[0].flags?.dnd5e?.item, made[0].uuid, `flags: ${JSON.stringify(created[0].flags?.dnd5e)}`);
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
      const activity = Array.from(made[0].system.activities).find(a => a.target?.template?.type);
      // Only the player's map clicks are replaced: a whole use, so dnd5e starts the Concentration and makes the Region (M12).
      Placement.place = async () => [{ type: "circle", x: 5.5 * SQ, y: 5.5 * SQ, radius: 4 * SQ, rotation: 0 }];
      const results = await activity.use({ subsequentActions: false, consume: false }, { configure: false });
      Placement.place = place0;
      const region = results?.templates?.[0]; // M40 ok: the usage results' templates are the Regions dnd5e returned
      t.equal(region?.documentName, "Region", `a cast makes a Region: ${JSON.stringify(results?.templates)}`); // M40 ok: the same returned Regions, in the failure message
      const nameNow = () => canvas.scene.regions.get(region.id)?.name ?? "no Region";
      await t.waitFor(() => nameNow().endsWith(" left"), { timeout: 5000, message: "the cast area shows its time left" })
        .catch(err => { throw new Error(`${err.message}; "${nameNow()}"`); });
      const castName = nameNow();
      await turnOf(ft);
      // The turn handler has run on this Region once its count has moved (the ally is last: the fighter's turn is a new round).
      await t.waitFor(() => nameNow() !== castName, { timeout: 5000, message: "the turn change reached the area" })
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
      const activity = Array.from(made[0].system.activities).find(a => a.target?.template?.type);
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

  await cleanStep("Explore (18.6): Caltrops and Rope from the pack read into Utilize; a grappled goblin adds Bind a creature; a Wand of Web stays out", async () => {
    const made = await t.items(fighter, "dnd5e.equipment24", ["Caltrops", "Rope", "Wand of Web"]);
    const now = () => summaryFor(ft);
    const ids = () => level2("utilize", now()).map(c => c.id);
    try {
      t.ok(ids().includes("slow") && !ids().includes("bind"), `Caltrops, nobody to bind yet: ${ids()}; creatures ${JSON.stringify(now().creatures)}`);
      await goblin.toggleStatusEffect("grappled", { active: true });
      await until(() => goblin.statuses.has("grappled"), "goblin Grappled");
      t.ok(ids().includes("bind"), `grappled goblin: ${ids()}; creatures ${JSON.stringify(now().creatures)}`);
      const names = choice => level3("utilize", choice, now()).map(r => r.name);
      t.ok(names("slow").includes("Caltrops") && names("bind").includes("Rope"), `slow ${names("slow")}, bind ${names("bind")}`);
      const all = ["slow", "bind", "anchor", "way", "signal"].flatMap(names);
      // A magic item is listed as Single target (summarise), whatever area its spell has.
      const control = level3("control", "single", now()).map(r => r.name);
      t.ok(!all.includes("Wand of Web") && control.includes("Wand of Web"), `utilize ${all}; control ${control}`);
    } finally {
      await goblin.toggleStatusEffect("grappled", { active: false });
      for (const i of made) await i.delete();
    }
    await until(() => !goblin.statuses.has("grappled"), "goblin free");
  });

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
        await game.settings.set("table-rules", "allowHouseRules", was.master);
        for (const [id, key, value] of was.allow) await game.settings.set(id, key, value);
      }
      t.equal(game.settings.get(MODULE_ID, "choiceAllies"), was.rule, "put back");
      t.equal(game.settings.get("table-rules", "allowHouseRules"), was.master, "master put back");
    });
  }

  /** Putting the fighter on a square during their own turn counts as movement: drag and shove spots need a full move. */
  const fullMove = async () => {
    await ft.clearMovementHistory?.();
    await until(() => remainingFor(ft, ["walk"]) >= 20, () => `at least 20 ft left: ${remainingFor(ft, ["walk"])} ft, ledger ${JSON.stringify(ledger(ft))}`);
  };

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
      const tall = document.querySelector(BAR).getBoundingClientRect().height, view = canvas.app.view.getBoundingClientRect().height;
      record("selftest.barHeight", { bar: tall, view, window: `${innerWidth} x ${innerHeight}` });
      // The height rule is set for a 1440 x 900 window. A smaller one wraps the bar taller (B69, 1091 x 930): not run.
      if (innerWidth >= 1440 && innerHeight >= 900) t.ok(tall > 0 && tall < view / 2, `bar height ${tall} under half of the map view ${view}`);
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

  /* ---- 18.3 Hinder enemies (B75). A ledge needs a height surface the sandbox has none of: Node covers it. ---- */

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
      const activity = Array.from(made[0].system.activities).find(a => a.target?.template?.type);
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

  const hq = sel => document.querySelector(`${BAR} ${sel}`);
  const square = text => String(text ?? "").split(",").map(Number);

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
      await press(t, "use", `[data-fp="use"][data-use="${useId("Longsword").id}"]`);
      await until(() => document.querySelector(`${BAR} [data-fp="aim"]`), () => `Target row (bar shows: ${shown()})`);
      t.equal(rowText("aim"), "Test", "Target row: Test Goblin only, shown");
      t.equal(document.querySelector(`${BAR} [data-fp="aim"]`)?.textContent, "Test Goblin", "target name");
      await press(t, "aim", `[data-fp="aim"][data-token="${gt.id}"]`);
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
    } finally { for (const i of made) await i.delete(); }
  }, { proposals: false });

  /* ---- 05b 18.7 and 18.8 (0.35.0, B77): who gives the order, and the Flanking house rule. ---- */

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
        const use = `[data-fp="use"][data-use="${useId("Longsword")?.id}"]`;
        await until(() => hq(use), () => `With row (bar shows: ${shown()})`);
        if (hq(use).getAttribute("aria-pressed") !== "true") await press(t, "use", use);
        await until(() => hq(use)?.getAttribute("aria-pressed") === "true", "Longsword picked");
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
    const drawing = () => canvas.interface.children.find(c => c.name === "flight-plan-reach" && !c.destroyed); // M31 ok: emptied below, before this step plans
    const words = () => (drawing()?.fpLabels ?? []).join(" / ");
    if (drawing()) drawing().fpLabels = []; // an earlier closed planner keeps its drawing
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
      await game.settings.set("table-rules", "allowHouseRules", was.master);
      for (const [id, key, value] of was.allow) await game.settings.set(id, key, value);
    }
    t.equal(game.settings.get(MODULE_ID, "flanking"), was.rule, "put back");
  });

  /* ---- 05d section 20 (B72): see through a familiar's eyes. ---- */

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

  /* ---- 05b 18.11 Most used row (B71) ---- */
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
      await hub.applyChanges([{ moduleId: MODULE_ID, key: "familiarSight", value: "both" }], { whisper: true });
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
