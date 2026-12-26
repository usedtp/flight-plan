/*
 * Flight Plan self-test: The bar: hiding it, drawing it, its buttons and windows, card buttons, the planner's clicks and keys,
 * and the 0.23.0 layout (Fix menu, creature picker). The goal steps are in selftest-goal-steps.mjs and its four parts.
 * Called by selftest.mjs in the run order; shared helpers come in `h` (built once in selftest.mjs).
 */
import { releaseTargets } from "./fp-targets.mjs";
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
import { hideBar, renderPanel, showBar } from "./panel.mjs";
import { endSquare, session, setNote, startPlanning, stopPlanning } from "./planner.mjs";
import { getPlan, savePlan } from "./plan.mjs";
import { reactionUsed } from "./reaction.mjs";
import { teleportOn } from "./teleport.mjs";
import { postCard } from "./cards.mjs";
import { allMessages, answerWaiting, changeRoute, getRequest, isOpen, onRouteRequest, onRouteWithdraw, waitingCount, waitingList } from "./approval.mjs";
import { acceptProposal, getProposal, withdrawProposal } from "./proposals.mjs";
import { onExtraRequest } from "./requests.mjs";
import { onDashActivity, onUndashMessage, playerDashButton } from "./spells.mjs";
import { activeCombat, inCombat, ledger } from "./tokens.mjs";
import { coachLeft, coachView } from "./coach.mjs";
import { summaryFor } from "./goal-scene.mjs";
import { level3 } from "./goal-tree.mjs";
import { markUsed, turnFeet, turnView } from "./turn.mjs";
import { budgetLine } from "./turn-core.mjs";
import { startAbility } from "./statblock.mjs";
import { enemyFacts, npcAim, npcView } from "./npc.mjs";
import { subject } from "./panel-state.mjs";

/*
 * Bar steps click the installed bar, so a dry run leaves them out as not run (never as passed, B84) unless it was asked
 * for them (dryRun({ ..., layout: true }), only when the branch changes no bar file: checks/batch.py decides).
 */
const NOT_IN_DRY_RUN = "dry run: bar layout, installed run only";
const skipsLayout = t => !!globalThis.flightPlanDryRun && !t.layout;
/** A dry run must never draw the branch bar (it makes a second one): drive the installed panel instead. */
const panelInUse = async () => (globalThis.flightPlanDryRun
  ? import(`${globalThis.location.origin}/modules/flight-plan/scripts/panel.mjs`)
  : { renderPanel, hideBar, showBar });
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
      await t.until(() => bar()?.querySelector(".fp-titlebar"), "bar with a title strip");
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
      await t.until(() => bar().querySelector(".fp-menu:not([hidden])"), "menu open");
      const items = [...bar().querySelectorAll(".fp-menu button")].map(b => b.textContent.trim());
      t.equal(items.join(" | "), "Report: Error | Report: Unclear | Reset bar position", "menu items");
      menu.click();
      await t.until(() => !bar().querySelector(".fp-menu:not([hidden])"), "menu closed");
      // Drag by empty space in the strip.
      const title = strip.querySelector(".fp-title");
      const tr = title.getBoundingClientRect();
      const x0 = sr.left + sr.width / 2, y0 = tr.top + tr.height / 2;
      const left0 = bar().getBoundingClientRect().left;
      title.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientX: x0, clientY: y0 }));
      window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: x0 - 80, clientY: y0 }));
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: x0 - 80, clientY: y0 }));
      await t.until(() => Math.abs(bar().getBoundingClientRect().left - left0) > 20, "bar moved by its strip");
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
      await t.until(() => bar()?.querySelector("[data-fp=dismiss]"), "bar with a hide button");
      assertOneBar(t);
      await hideBar();
      await t.until(() => !bar(), "bar hidden");
      await combat.nextTurn();
      view();
      await t.until(() => bar(), "bar back on the goblin's turn", { timeout: 10000 });
    } finally {
      await game.settings.set(MODULE_ID, "barHidden", before);
      await renderPanel();
    }
  });
}

/**
 * 0.73.0: the winged d20 button in the combat tracker's header hides the bar and shows it again.
 * 0.75.2: waits only on what the code writes (the button's markup and state, this user's barHidden setting), never on
 * a drawn size: a sidebar tab that is not shown measures 0, which failed the 0.74.0 and 0.75.0 runs.
 */
export async function trackerButtonStep(t, h) {
  const { view } = h;
  const button = () => ui.combat?.element?.querySelector?.(".fp-bar-button") ?? null;
  const hidden = () => game.settings.get(MODULE_ID, "barHidden")?.combatId === game.combat?.id;
  const seen = () => `button ${button() ? `pressed ${button().getAttribute("aria-pressed")}` : "missing"}, bar ${hidden() ? "hidden" : "shown"}`;
  const before = game.settings.get(MODULE_ID, "barHidden") ?? null;
  try {
    await t.check("Combat tracker: the winged d20 button hides the Flight Plan bar and shows it again", {
      do: [
        async () => {
          if (skipsLayout(t)) t.notRun(NOT_IN_DRY_RUN);
          if (!game.settings.get(MODULE_ID, "enabled")) t.notRun("Flight Plan is switched off in this world");
          const { renderPanel } = await panelInUse();
          view();
          await game.settings.set(MODULE_ID, "barHidden", null);
          await renderPanel();
          await ui.combat?.render?.(true);
          const b = await t.until(() => button(), "the button in the combat tracker's header");
          return { pressed: b.getAttribute("aria-pressed"), inHeader: !!b.closest(".combat-tracker-header, .encounter-controls"), icon: !!b.querySelector("svg.fp-winged-d20") };
        },
        async () => {
          button().click();
          await t.until(() => hidden() && button()?.getAttribute("aria-pressed") === "false", () => `expected bar hidden, button unpressed; seen ${seen()}`);
          return { hidden: true };
        },
        async () => { button().click(); return true; }
      ],
      expect: [
        [r => r[0]?.inHeader, "the button sits in the tracker's header controls"],
        [r => r[0]?.icon, "the button holds the winged d20 icon"],
        [r => r[0]?.pressed === "true", r => `expected pressed while the bar is open; seen ${r[0]?.pressed}`],
        [r => r[1]?.hidden, "the first press hid the bar"],
        [() => !hidden() && button()?.getAttribute("aria-pressed") === "true", () => `expected bar shown, button pressed after the second press; seen ${seen()}`]
      ]
    });
  } finally {
    await game.settings.set(MODULE_ID, "barHidden", before);
    const { renderPanel } = await panelInUse();
    await renderPanel();
  }
}

/** 0.74.0: Disengage is a Stay safe goal for characters too (it was only for companions and mounts). */
export async function staySafeStep(t, h) {
  const { BAR, combat, ft, press, selectToken, shown } = h;
  const hq = sel => document.querySelector(`${BAR} ${sel}`);
  try {
    await t.check("Stay safe: the fighter is offered Disengage, and pressing it plans a move with Disengage", {
      turn: [combat, ft],
      do: [
        async () => {
          if (skipsLayout(t)) t.notRun(NOT_IN_DRY_RUN);
          if (!game.settings.get(MODULE_ID, "enabled")) t.notRun("Flight Plan is switched off in this world");
          await game.settings.set(MODULE_ID, "barHidden", null);
          await selectToken(ft);
          await t.until(() => hq('[data-fp="goal-disengage"]'), () => `Disengage goal on the bar (bar shows: ${shown()})`);
          return true;
        },
        async () => { await press(t, "goal-disengage"); return true; }
      ],
      expect: [
        [() => session?.goal === "disengage", () => `planning with the Disengage goal; goal ${session?.goal}`],
        [() => session?.avoid?.id === "disengage", () => `the move provokes no Opportunity Attacks; avoid ${session?.avoid?.id}`]
      ]
    });
  } finally { await stopPlanning(true); }
}

/** 0.75.0: a check goal names the roll options the creature has: Hide with Heroic Inspiration. */
export async function rollHelpStep(t, h) {
  const { BAR, combat, ft, press, selectToken, shown } = h;
  const next = () => document.querySelector(`${BAR} .fp-next`)?.textContent ?? "";
  const had = !!ft.actor?.system?.attributes?.inspiration;
  try {
    await t.check("Goals: Hide names the fighter's Heroic Inspiration as a roll option", {
      turn: [combat, ft],
      do: [
        async () => {
          if (skipsLayout(t)) t.notRun(NOT_IN_DRY_RUN);
          if (!game.settings.get(MODULE_ID, "enabled")) t.notRun("Flight Plan is switched off in this world");
          if (!game.settings.get(MODULE_ID, "rollOptions")) t.notRun("Check card roll options are switched off in this world");
          await ft.actor.update({ "system.attributes.inspiration": true });
          await game.settings.set(MODULE_ID, "barHidden", null);
          await selectToken(ft);
          await t.until(() => document.querySelector(`${BAR} [data-fp="goal-hide"]`), () => `Hide goal on the bar (bar shows: ${shown()})`);
          return true;
        },
        async () => { await press(t, "goal-hide"); return true; }
      ],
      expect: [
        [() => session?.goal === "hide", () => `planning with the Hide goal; goal ${session?.goal}`],
        [() => next().includes("On the roll: Use Heroic Inspiration"), () => `the Next line names it; it reads "${next()}"`]
      ]
    });
  } finally {
    await stopPlanning(true);
    await ft.actor?.update({ "system.attributes.inspiration": had });
  }
}

/**
 * 0.77.0: a 2024 monster's own stat block ability on the GM bar. The Hell Hound (MM 2024) has Fire Breath (Recharge 5-6, a
 * 15 ft Cone) and Multiattack (two Bite attacks): its button is filed under Hurt enemies, pressing it plans Fire Breath,
 * and once used it stays, dimmed, with when it comes back. Reads the bar's own state, not what is drawn.
 */
export async function statblockStep(t, h) {
  const { combat, fresh, selectToken, turnOf, view } = h;
  let hound = null, houndActor = null;
  const abilities = () => (hound ? coachView(hound, summaryFor(hound)).tree.abilities ?? [] : []);
  const breath = () => abilities().find(a => a.name === "Fire Breath") ?? null;
  const mine = () => Array.from(combat.combatants ?? []).filter(c => hound && c.tokenId === hound.id);
  // What each action saw, for the expects and their messages (the kit reads a message with no argument).
  const seen = { ready: null, attacks: null, plan: null, spent: null, view: null, trace: [] };
  const now = () => `${session ? `planning ${session.tokenDoc?.name}: goal ${session.goal}, choice ${session.choice}, card ${session.pick?.card}` : "not planning"}`
    + `; bar about ${subject()?.name ?? "no one"}, bar hidden ${!!game.settings.get(MODULE_ID, "barHidden")}`
    // Why the bar is about no one (panel-state chosen): the scene, the combat it reads, its turn and the selection.
    + `; scene ${canvas?.scene?.id ?? "none"}, hound on ${hound?.parent?.id ?? "none"}, combat ${game.combat?.id ?? "none"} started ${!!game.combat?.started}`
    + ` on ${game.combat?.scene?.id ?? "no scene"}, test combat ${combat.id}, active ${activeCombat()?.id ?? "none"}, turn of ${game.combat?.combatant?.tokenId ?? "none"}`
    + `, hound ${hound?.id ?? "none"} in combat ${hound ? inCombat(hound) : false}, selected ${(canvas?.tokens?.controlled ?? []).map(o => o.document?.id).join("+") || "none"}`;
  const hidden = game.settings.get(MODULE_ID, "barHidden") ?? null;
  // The full run of 0.77.0: a Hell Hound left on the map was a second enemy for the goal steps after this one (Hide, reach
  // ring). The step takes its combatant, token and actor away; the runner removes them only when the whole run ends.
  const scene = () => hound?.parent ?? null;
  const gone = () => !(scene()?.tokens?.has?.(hound?.id)) && !(houndActor && game.actors?.has?.(houndActor.id));
  const remove = async () => {
    if (mine().length) await combat.deleteEmbeddedDocuments("Combatant", mine().map(c => c.id));
    if (hound && scene()?.tokens?.has?.(hound.id)) await scene().deleteEmbeddedDocuments("Token", [hound.id]);
    if (houndActor && game.actors?.has?.(houndActor.id)) await houndActor.delete();
  };
  try {
    await t.check("Stat block: the Hell Hound's Fire Breath is its own button under Hurt enemies, plans itself, and shows when it recharges once used", {
      do: [
        async () => {
          if (skipsLayout(t)) t.notRun(NOT_IN_DRY_RUN);
          if (!game.settings.get(MODULE_ID, "enabled")) t.notRun("Flight Plan is switched off in this world");
          const source = await t.find2024("Actor", "Hell Hound");
          if (!source) t.notRun("no 2024 Hell Hound in dnd5e's compendiums");
          await game.settings.set(MODULE_ID, "barHidden", null);
          houndActor = await t.actor({ ...source.toObject(), name: "Test Hell Hound" });
          hound = await t.token(houndActor, { x: 0, y: 0 });
          await combat.createEmbeddedDocuments("Combatant", [{ tokenId: hound.id, sceneId: hound.parent.id, actorId: hound.actorId, initiative: 1 }]);
          // The GM's bar is about the Hell Hound: its turn, selected.
          await turnOf(hound);
          await selectToken(hound);
          seen.ready = breath() ? { ...breath() } : null;
          seen.attacks = summaryFor(hound).multiattack?.n ?? null;
          return true;
        },
        async () => {
          // The table's own combat can take the tracker back after a select (one-checks of 001a13f and cccdc1e: the bar
          // was about no one). game.combat is the tracker's combat: show the test combat again, as the moves do.
          view();
          // 0.78.0: the GM's suggestion words on its turn (npc.mjs npcView): style, fighting style, motive, talking. Read after
          // view(): with the table's own combat on the tracker there is no active combat and no suggestion.
          seen.view = npcView(hound, summaryFor(hound), coachView(hound, summaryFor(hound)).tree)?.line ?? null;
          seen.trace.push(`before: ${now()}`);
          await startAbility(hound, { abilityGoal: seen.ready?.goal, choice: seen.ready?.choice, ability: "Fire Breath" });
          seen.trace.push(`after: ${now()}`);
          seen.plan = { goal: session?.goal ?? null, choice: session?.choice ?? null, card: session?.pick?.card ?? null };
          return true;
        },
        async () => {
          await stopPlanning(true);
          await hound.actor.items.getName("Fire Breath").update({ "system.uses.spent": 1 });
          seen.spent = breath() ? { ...breath() } : null;
          return true;
        },
        async () => {
          await stopPlanning(true);
          await remove();
          return true;
        }
      ],
      expect: [
        [() => seen.ready?.goal === "spellDamage" && seen.ready.group === "hurt" && seen.ready.choice === "aoe" && !seen.ready.spent
          && seen.ready.line2 === "Action, Recharge 5-6", () => `Fire Breath ready under Hurt enemies as an area, "Action, Recharge 5-6"; seen ${JSON.stringify(seen.ready)}`],
        [() => seen.attacks === 2, () => `Multiattack counts two Bite attacks; seen ${seen.attacks}`],
        [() => String(seen.view ?? "").endsWith("; Brute: closes in and trades blows; Pack Tactics: goes for an enemy an ally is next to (Advantage); wants to spread corruption; backs off if outmatched"),
          () => `the GM's suggestion says Brute (Str 17, Con 14), its Pack Tactics, a fiend's motive, and Wis 13 with no voice backs off; seen ${JSON.stringify(seen.view)}`],
        [() => seen.plan?.goal === "spellDamage" && seen.plan.choice === "aoe" && seen.plan.card === "Fire Breath",
          () => `its button plans Fire Breath; seen ${JSON.stringify(seen.plan)} (${seen.trace.join(" | ")})`],
        [() => seen.spent?.spent === true && seen.spent.line2 === "Recharging: back on 5-6", () => `used up: kept, dimmed, says when it comes back; seen ${JSON.stringify(seen.spent)}`],
        [() => gone(), () => `its Hell Hound is off the map for the steps after it; token ${scene()?.tokens?.has?.(hound?.id) ? "still there" : "gone"}, actor ${houndActor && game.actors?.has?.(houndActor.id) ? "still there" : "gone"}`]
      ]
    });
  } finally {
    await stopPlanning(true);
    await remove();
    if ((game.settings.get(MODULE_ID, "barHidden") ?? null) !== hidden) await game.settings.set(MODULE_ID, "barHidden", hidden);
    await fresh?.();
  }
}

/** 0.79.0: between its turns a legendary monster's bar offers its Legendary Actions, under their goals, with the uses left. */
export async function legendaryStep(t, h) {
  const { SQ, combat, ft, turnOf, view } = h;
  let dragon = null, dragonActor = null;
  const seen = { left: null, rows: null, own: null, prone: !!ft.actor?.statuses?.has("prone") };
  const mine = () => Array.from(combat.combatants ?? []).filter(c => dragon && c.tokenId === dragon.id);
  const remove = async () => {
    if (mine().length) await combat.deleteEmbeddedDocuments("Combatant", mine().map(c => c.id));
    if (dragon && dragon.parent?.tokens?.has?.(dragon.id)) await dragon.parent.deleteEmbeddedDocuments("Token", [dragon.id]);
    if (dragonActor && game.actors?.has?.(dragonActor.id)) await dragonActor.delete();
  };
  const rows = () => coachView(dragon, summaryFor(dragon)).tree.abilities.filter(a => a.when === "Legendary").map(a => `${a.name} (${a.goal}): ${a.line2}`);
  try {
    await t.check("Legendary Actions: between its turns the Adult Red Dragon's bar offers Fiery Rays under Hurt enemies with its uses left, and none on its own turn", {
      do: [
        async () => {
          if (!game.settings.get(MODULE_ID, "enabled")) t.notRun("Flight Plan is switched off in this world");
          const source = await t.find2024("Actor", "Adult Red Dragon");
          if (!source) t.notRun("no 2024 Adult Red Dragon in dnd5e's compendiums");
          dragonActor = await t.actor({ ...source.toObject(), name: "Test Red Dragon" });
          // 0.81.1: on squares 5 to 7 of rows 0 to 2, clear of the fighter (2,2), the goblin (10,8) and the parked ally
          // (13,0). The full run of 0.81.0 made it on 0,0, over the fighter: its turn ended in the dragon's space and it
          // was Prone for every step after (spaces.mjs onTurnEndSpaces).
          dragon = await t.token(dragonActor, { x: 5 * SQ, y: 0 });
          await combat.createEmbeddedDocuments("Combatant", [{ tokenId: dragon.id, sceneId: dragon.parent.id, actorId: dragon.actorId, initiative: 1 }]);
          await dragonActor.update({ "system.resources.legact.spent": 1 });
          await turnOf(ft);
          view();
          seen.left = coachLeft(dragon).legendary ?? null;
          seen.rows = rows();
          return true;
        },
        async () => {
          await turnOf(dragon);
          view();
          seen.own = rows();
          await turnOf(ft);
          await remove();
          return true;
        }
      ],
      expect: [
        [() => seen.left === 2, () => `2 of 3 uses left after one spent; seen ${seen.left}`],
        [() => (seen.rows ?? []).includes("Fiery Rays: Scorching Ray (spellDamage): Legendary, 2 of 3 left"), () => `Fiery Rays under Hurt enemies with its uses; seen ${JSON.stringify(seen.rows)}`],
        [() => Array.isArray(seen.own) && seen.own.length === 0, () => `none on its own turn; seen ${JSON.stringify(seen.own)}`],
        [() => !mine().length && !(dragonActor && game.actors?.has?.(dragonActor.id)), () => "its dragon is off the map for the steps after it"],
        [() => !!ft.actor?.statuses?.has("prone") === seen.prone, () => `the fighter ended no turn in the dragon's space: Prone ${!!ft.actor?.statuses?.has("prone")}, before ${seen.prone}`]
      ]
    });
  } finally {
    await remove();
  }
}

/**
 * 0.82.0: with dnd5e's own 2024 Rage on the fighter, on its turn: Rage is listed under Buff until its effect is on, and a
 * Bonus Action marked by another module (usedtp Rage Tracker, "Extend Rage") shows as used and can be taken back. Reads
 * what the bar draws from, not the screen.
 */
export async function rageStep(t, h) {
  const { fighter, ft, turnOf, view } = h;
  const seen = {};
  let made = [], effect = null;
  const listed = () => level3("buff", "single", summaryFor(ft)).some(r => r.name === "Rage");
  const budget = () => budgetLine(turnView(ft).steps, { ...turnFeet(ft), reaction: false });
  const remove = async () => {
    if (effect && fighter.effects.has(effect.id)) await effect.delete();
    for (const i of made) if (fighter.items.has(i.id)) await i.delete();
    await ft.unsetFlag(MODULE_ID, "turn");
  };
  try {
    await t.check("Rage: not offered while it is on; a Bonus Action that extended it shows as used, and can be taken back", {
      do: [
        async () => {
          made = await t.items(fighter, "dnd5e.classes24", ["Rage"]);
          await turnOf(ft);
          view();
          await ft.unsetFlag(MODULE_ID, "turn");
          seen.before = listed();
          const [rage] = made, own = Array.from(rage.effects)[0].toObject();
          // As dnd5e's own card applies it: the feature's effect copied onto the actor.
          [effect] = await fighter.createEmbeddedDocuments("ActiveEffect", [{ ...own, disabled: false, transfer: false, system: { ...own.system, origin: { item: rage.uuid } } }]);
          seen.raging = listed();
          seen.free = budget();
          seen.answer = await markUsed(ft, { name: "Extend Rage", cost: "bonus" });
          seen.spent = budget();
          seen.left = coachLeft(ft).bonus;
          await markUsed(ft, { name: "Extend Rage", cost: "bonus", undo: true });
          seen.back = budget();
          await remove();
        }
      ],
      expect: [
        [() => seen.before === true && seen.raging === false, () => `Rage listed before it is on, not while it is on; seen ${seen.before} then ${seen.raging}`],
        [() => /Bonus Action left/.test(seen.free ?? ""), () => `Bonus Action left at the start; seen ${seen.free}`],
        [() => seen.answer === true && /Bonus Action used/.test(seen.spent ?? "") && seen.left === false, () => `Bonus Action used once marked; seen ${seen.answer}, ${seen.spent}, left ${seen.left}`],
        [() => /Bonus Action left/.test(seen.back ?? ""), () => `Bonus Action left again after it is taken back; seen ${seen.back}`],
        [() => !Array.from(fighter.items).some(i => i.name === "Rage") && !turnView(ft).steps.length, () => "its Rage and its marks are gone for the steps after it"]
      ]
    });
  } finally { await remove(); }
}

/**
 * 0.80.0: Light Sensitivity (MM 2024 Cloaker). In a scene with its daylight off, a real light's Bright Light on one enemy: the
 * Cloaker's suggested target is the other, out of the light. With the daylight on, that enemy is in sunlight. Reads the
 * module's own reads (enemyFacts, npcAim), not what is drawn.
 */
export async function lightStep(t, h) {
  const { SQ, combat, ft, turnOf, view } = h;
  const made = { actors: [], tokens: [], lights: [] };
  let cloaker = null, lit = null, dark = null, daylight = null, scene = null;
  const seen = { sun: null, litOn: null, darkOn: null, aim: null, litOff: null, prone: !!ft.actor?.statuses?.has("prone") };
  const facts = e => enemyFacts(cloaker, e, { combat, feet: 10, reach: 5 });
  const mine = () => Array.from(combat.combatants ?? []).filter(c => made.tokens.some(x => x.id === c.tokenId));
  const remove = async () => {
    if (mine().length) await combat.deleteEmbeddedDocuments("Combatant", mine().map(c => c.id));
    const lights = made.lights.filter(l => scene?.lights?.has?.(l.id)).map(l => l.id);
    if (lights.length) await scene.deleteEmbeddedDocuments("AmbientLight", lights);
    const tokens = made.tokens.filter(x => scene?.tokens?.has?.(x.id)).map(x => x.id);
    if (tokens.length) await scene.deleteEmbeddedDocuments("Token", tokens);
    for (const a of made.actors) if (game.actors?.has?.(a.id)) await a.delete();
    if (daylight !== null && scene?.environment?.globalLight?.enabled !== daylight) await scene.update({ "environment.globalLight.enabled": daylight });
  };
  try {
    await t.check("Light Sensitivity: with a light on one enemy, the Cloaker's suggested target is the one out of its Bright Light", {
      do: [
        async () => {
          if (!game.settings.get(MODULE_ID, "enabled")) t.notRun("Flight Plan is switched off in this world");
          const source = await t.find2024("Actor", "Cloaker");
          if (!source) t.notRun("no 2024 Cloaker in dnd5e's compendiums");
          scene = ft.parent;
          daylight = !!scene.environment?.globalLight?.enabled;
          const actor = await t.actor({ ...source.toObject(), name: "Test Cloaker" });
          const target = async (name, ac) => t.actor({ name, type: "npc", system: { attributes: { movement: { walk: 30 }, hp: { value: 10, max: 10 }, ac: { flat: ac, calc: "flat" } } },
            prototypeToken: { actorLink: true, disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY } });
          const [la, da] = [await target("Test Lit", 10), await target("Test Dark", 15)];
          made.actors.push(actor, la, da);
          // The Large Cloaker on squares 5 and 6 of rows 5 and 6; the lit one next to it (lowest AC, the better target by
          // score), the dark one 10 ft off. No two share a square, nor with the fighter (2,2), goblin (10,8) or ally (13,0).
          cloaker = await t.token(actor, { x: 5 * SQ, y: 5 * SQ });
          lit = await t.token(la, { x: 7 * SQ, y: 5 * SQ });
          dark = await t.token(da, { x: 3 * SQ, y: 5 * SQ });
          made.tokens.push(cloaker, lit, dark);
          await combat.createEmbeddedDocuments("Combatant", made.tokens.map((x, i) => ({ tokenId: x.id, sceneId: scene.id, actorId: x.actorId, initiative: 2 - i })));
          view();
          seen.sun = daylight ? facts(dark).sun : null;
          if (daylight) await scene.update({ "environment.globalLight.enabled": false });
          const [light] = await scene.createEmbeddedDocuments("AmbientLight", [{ x: 7 * SQ + SQ / 2, y: 5 * SQ + SQ / 2, config: { bright: 3, dim: 4 } }]);
          made.lights.push(light);
          await t.until(() => facts(lit).lit === true, () => `the lit one in Bright Light; seen ${JSON.stringify(facts(lit))}`);
          await turnOf(cloaker);
          view();
          seen.litOn = facts(lit).lit;
          seen.darkOn = facts(dark).lit;
          seen.aim = npcAim(cloaker, "attack");
          return true;
        },
        async () => {
          await scene.deleteEmbeddedDocuments("AmbientLight", made.lights.map(l => l.id));
          made.lights = [];
          await t.until(() => facts(lit).lit === false, () => `the light gone; seen ${JSON.stringify(facts(lit))}`);
          seen.litOff = facts(lit).lit;
          await turnOf(ft);
          await remove();
          return true;
        }
      ],
      expect: [
        [() => seen.sun === null || seen.sun === true, () => `with the scene's daylight on, an enemy is in sunlight; seen ${seen.sun}`],
        [() => seen.litOn === true && seen.darkOn === false, () => `Bright Light on the lit one only; seen lit ${seen.litOn}, dark ${seen.darkOn}`],
        [() => !!seen.aim && seen.aim.tokenId !== lit?.id && /^Light Sensitivity: out of the Bright Light/.test(seen.aim.reason), () => `the Cloaker goes for one out of the light; seen ${JSON.stringify(seen.aim)}`],
        [() => seen.litOff === false, () => `no light: not in Bright Light; seen ${seen.litOff}`],
        [() => !mine().length && !made.actors.some(a => game.actors?.has?.(a.id)) && (daylight === null || !!scene.environment?.globalLight?.enabled === daylight), () => "its creatures are gone and the daylight is as it was"],
        [() => !!ft.actor?.statuses?.has("prone") === seen.prone, () => `the fighter ended no turn in another creature's space: Prone ${!!ft.actor?.statuses?.has("prone")}, before ${seen.prone}`]
      ]
    });
  } finally {
    await remove();
  }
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
      await t.until(() => document.querySelector("#flight-plan-panel [data-fp=go]"), "Next button on the bar");
      assertOneBar(t);
    } finally {
      await savePlan(ft, []);
      await game.settings.set(MODULE_ID, "barHidden", before);
      await renderPanel();
    }
  });
}

/** 0.47.0: the combat tracker shows a route mark beside a creature with a saved path, and drops it with the path. */
export async function trackerMarkStep(t, h) {
  const { clear, combat, east, ft, view } = h;
  await t.step("the combat tracker marks a creature that has a saved path", async () => {
    // asserts: scripts/plan-mark.mjs markPlans (renderCombatTracker), onPlanChange (updateToken redraws the tracker)
    const entry = Array.from(combat.combatants).find(c => c.tokenId === ft.id);
    t.ok(entry, "the fighter is in the sandbox combat");
    if (!entry) return;
    const mark = () => ui.combat?.element?.querySelector?.(`[data-combatant-id="${entry.id}"] .fp-plan-ready`) ?? null;
    await clear();
    try {
      view();
      await ui.combat?.render?.(true);
      await t.until(() => ui.combat?.element?.querySelector?.(`[data-combatant-id="${entry.id}"]`), "the fighter's row on the tracker");
      t.equal(mark(), null, "no mark before a path is saved");
      await savePlan(ft, [{ waypoints: [east(2)] }]);
      await t.until(() => mark(), "route mark after the path is saved");
      t.equal(ui.combat.element.querySelectorAll(`[data-combatant-id="${entry.id}"] .fp-plan-ready`).length, 1, "one mark, even with two copies listening");
      await savePlan(ft, []);
      await t.until(() => !mark(), "the mark goes when the path is deleted");
    } finally {
      await savePlan(ft, []);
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
      // Only a card posted after this roll: an earlier step can leave an open Search card far up in the chat.
      const seen = new Set(game.messages.map(m => m.id));
      await goblin.rollSkill({ skill: "prc" }, { configure: false });
      const second = await t.until(() => newest(x => !seen.has(x.id) && x.content.includes('data-action="fp-found"')) ?? null,
        "second Search card", { timeout: 10000 });
      await cardButton(t, second, "fp-found");
      await until(() => !isHidden(ft), "found");
    } finally { await endHiding(ft, "self-test"); }
  });
}

/** Planner: clicks and keys. */
export async function plannerSteps(t, h) {
  const { SQ, ally: at, apply, barStep, clickMap, feat, fighter, ft, gt, key, mapLabels, pick, picker, place, plan, press, saved, shiftWheel, statusText, until, waypoint } = h;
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
      await until(() => mapLabels().some(s => s.includes("in sight of Test Goblin")), () => `map labels: ${mapLabels().filter(s => s.includes("ft")).join(" / ")}`);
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
    await ft.unsetFlag(MODULE_ID, "turn"); // 05f 30.1: a row left by an earlier step would filter the goal list
    try { await fn(); } finally {
      await closeMenus();
      releaseTargets(); // 0.70.0: an applied attack keeps its target for the roll; the next step starts with none of Flight Plan's
      if (proposals !== null) await game.settings.set(MODULE_ID, "gmProposals", before);
    }
  }));

  /** Settings of this browser for one step, put back afterwards. */
  const withSettings = async (settings, fn) => {
    const was = Object.keys(settings).map(k => [k, game.settings.get(MODULE_ID, k)]);
    try {
      for (const [k, v] of Object.entries(settings)) await game.settings.set(MODULE_ID, k, v);
      await fn();
    } finally {
      for (const [k, v] of was) await game.settings.set(MODULE_ID, k, v);
    }
  };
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
    await withSettings({ gmReadiedLayout: "rows", barFolds: { wait: true, readied: false } }, async () => {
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
  });

  // 05 section 25: the readied actions list. Flags are set directly; the Ready flow itself is tested with the spells.
  const reachSword = { kind: "action", goal: "attack", label: "Longsword attack", trigger: { type: "reach" } };
  const doorBow = { kind: "action", goal: "attack", label: "Shortbow attack", trigger: { type: "text", text: "the door opens" } };
  const q = sel => document.querySelector(`${BAR} ${sel}`);
  const gmLines = () => Array.from(document.querySelectorAll(`${BAR} [data-row="readied-gm"]`));
  /** Both creatures ready, the given settings of this browser, one open route request; all put back afterwards. */
  const withReadied = (settings, fn, { cards = 1 } = {}) => withSettings(settings, async () => {
    const made = [];
    try {
      await ft.setFlag(MODULE_ID, "ready", reachSword);
      await gt.setFlag(MODULE_ID, "ready", doorBow);
      for (let i = 0; i < cards; i++) {
        const msg = await postCard({ kind: "route", title: "Route", lines: [`self-test request ${i + 1}`], flags: { tokenUuid: ft.uuid }, buttons: [{ action: "fp-route-yes", label: "Approve" }] });
        t.track(msg);
        made.push(msg);
      }
      await pickCreature(t, ft);
      await fn(made);
    } finally {
      for (const d of [ft, gt]) await d.unsetFlag(MODULE_ID, "ready");
      for (const msg of made) await msg.delete();
    }
  });
  const gmText = token => `${token.name}: ${token === ft ? "Longsword attack. When an enemy enters their reach" : "Shortbow attack. When the door opens"}`;
  const listLines = key => Array.from(q(`[data-fp-list="${key}"]`)?.children ?? [], c => c.querySelector(".fp-readied-text")?.textContent ?? c.textContent.trim());

  await layoutStep("Bar layout: Waiting for you and Readied are two folding rows, kept open or closed", async () => {
    // asserts: scripts/ready-panel.mjs:61, scripts/ready-panel.mjs:62, scripts/panel-wire.mjs:157, scripts/panel-wire.mjs:161
    await withReadied({ gmReadiedLayout: "rows", barFolds: { wait: true, readied: false } }, async ([msg]) => {
      const waits = () => waitingList(allMessages()).length;
      await until(() => q(`[data-fp="fold-wait"]`)?.textContent.trim() === `Waiting for you (${waits()})` && q(`[data-fp="fold-readied"]`)?.textContent.trim() === "Readied (2)",
        () => `the two rows: ${shown()}`);
      t.equal(q(`[data-fp="fold-wait"]`).getAttribute("aria-expanded"), "true", "Waiting for you open, as set");
      t.ok(q(`[data-fp-list="wait"] .fp-wait[data-msg="${msg.id}"]`)?.offsetParent, `the request is listed: ${shown()}`);
      t.equal(q(`[data-fp="fold-readied"]`).getAttribute("aria-expanded"), "false", "Readied starts closed");
      t.equal(gmLines().length, 0, "no readied lines while closed");
      await press(t, "fold-readied");
      await until(() => gmLines().length === 2, () => `two readied lines: ${shown()}`);
      t.equal(JSON.stringify(listLines("readied")), JSON.stringify(["Players", gmText(ft), "NPCs", gmText(gt)]), "players then NPCs");
      t.equal(Array.from(gmLines()[0].querySelectorAll("button"), b => b.textContent.trim()).join(","), "Show,Now,Let go", "the three buttons");
      t.ok(gmLines()[0].querySelector("button").offsetParent, "shown");
      await press(t, "readied-show", `[data-row="readied-gm"][data-token="${gt.id}"] [data-fp="readied-show"]`);
      await until(() => gt.object?.controlled, "Show selects the goblin");
      await pickCreature(t, ft);
      const panel = await panelInUse();
      await panel.hideBar();
      await until(() => !document.querySelector(BAR), "bar gone");
      await panel.showBar();
      await until(() => gmLines().length === 2, () => `Readied still open after the bar is drawn anew: ${shown()}`);
      t.equal(q(`[data-fp="fold-readied"]`).getAttribute("aria-expanded"), "true", "still marked open");
    });
  });

  await layoutStep("Bar layout: the one box lists the requests, then the players' and NPCs' readied actions", async () => {
    // asserts: scripts/ready-panel.mjs:57, scripts/ready-panel.mjs:58
    await withReadied({ gmReadiedLayout: "box" }, async ([msg]) => {
      // The card's line draws a moment after the readied ones: wait for the very line this step reads.
      await until(() => gmLines().length === 2 && q(`.fp-wait[data-msg="${msg.id}"]`), () => `the request and two readied lines: ${shown()}`);
      t.equal(document.querySelectorAll(`${BAR} [data-fp-list]`).length, 1, "one box");
      // Requests left by other work may be listed too; ours is the one checked.
      const lines = Array.from(q("[data-fp-list]").children).filter(c => !c.matches(".fp-wait") || c.dataset.msg === msg.id)
        .map(c => (c.matches(".fp-wait") ? "our request" : c.querySelector(".fp-readied-text")?.textContent ?? c.textContent.trim()));
      t.equal(JSON.stringify(lines), JSON.stringify(["our request", "Readied: players", gmText(ft), "Readied: NPCs", gmText(gt)]), "order in the box");
      t.equal(document.querySelectorAll(`${BAR} [data-fp^="fold-"]`).length, 0, "no fold buttons");
    });
  });

  let smallWindow = null;
  await layoutStep("Bar layout: six open requests scroll inside four lines", async () => {
    // asserts: scripts/ready-panel.mjs:61, styles/flight-plan.css:77
    await withReadied({ gmReadiedLayout: "rows", barFolds: { wait: true, readied: false } }, async made => {
      const list = () => q(`[data-fp-list="wait"]`);
      await until(() => made.every(m => list()?.querySelector(`.fp-wait[data-msg="${m.id}"]`)), () => `six requests listed: ${shown()}`);
      const line = list().firstElementChild.offsetHeight;
      t.ok(line > 0 && list().clientHeight <= 4 * line + 2, `list ${list().clientHeight} px, a line ${line} px`);
      t.ok(list().scrollHeight > list().clientHeight, `the rest scrolls: ${list().scrollHeight} over ${list().clientHeight}`);
      const tall = document.querySelector(BAR).getBoundingClientRect().height;
      // The height rule is set for a 1440 x 900 window; a smaller one wraps the bar taller.
      if (innerWidth >= 1440 && innerHeight >= 900) t.ok(tall > 0 && tall < 900, `bar height ${tall}`);
      else smallWindow = `${innerWidth} x ${innerHeight}`;
    }, { cards: 6 });
  });
  if (smallWindow) await t.step("Bar layout: bar height under 900 px", async () => t.notRun(`window ${smallWindow} is under 1440 x 900`));

  await layoutStep("Bar layout: the creature's own readied action is a line under its name, with Now", async () => {
    // asserts: scripts/ready-panel.mjs:77, scripts/panel.mjs:93
    await withReadied({ playerReadiedView: "line" }, async () => {
      await until(() => q(`[data-row="readied"]`), () => `the line: ${shown()}`);
      t.equal(q(`[data-row="readied"] .fp-k`).textContent, "Readied", "label");
      t.equal(q(`[data-row="readied"] .fp-readied-text`).textContent, "Longsword attack. When an enemy enters your reach", "its own words");
      const now = document.querySelectorAll(`${BAR} [data-fp="readied"]`);
      t.equal(Array.from(now, b => b.textContent.trim()).join(" | "), "Now", "one button, named Now");
      t.ok(now[0].offsetParent, "shown");
    });
  });

  await layoutStep("Bar layout: the short mark puts the readied action on the name line", async () => {
    // asserts: scripts/ready-panel.mjs:75, scripts/panel-items.mjs:254
    await withReadied({ playerReadiedView: "mark" }, async () => {
      await until(() => q("[data-fp-mark]"), () => `the mark: ${shown()}`);
      t.ok(q(".fp-left").textContent.includes(" · Readied: Longsword attack"), q(".fp-left").textContent);
      t.equal(q("[data-fp-mark]").title, "When an enemy enters your reach", "trigger on hover");
      t.equal(q(`[data-row="readied"]`), null, "no own line");
      const now = q(`[data-fp="readied"]`);
      t.equal(now?.textContent.trim(), "Readied Longsword attack now", "the button stays");
      t.ok(now.offsetParent, "shown");
    });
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
  await layoutStep("Bar name: pressing it opens the creature's sheet and centres the canvas on its token (B94)", async () => {
    await ft.actor.sheet?.close?.();
    await pickCreature(t, ft);
    await until(() => name() !== "", "the bar names a creature");
    await t.press(`${BAR} .fp-name[data-fp="who"]`, { label: "the bar's name" });
    await until(() => ft.actor.sheet?.rendered, "the creature's sheet is open");
    const c = ft.object?.center, p = canvas.stage?.pivot;
    await until(() => c && p && Math.hypot(p.x - c.x, p.y - c.y) < canvas.grid.size, () => `canvas centred on the token: pivot ${p?.x},${p?.y}, token ${c?.x},${c?.y}`);
    await ft.actor.sheet?.close?.();
  });
}

/**
 * 0.24.0: route approval, Waiting for you and player Dash (05 section 17b). GM side only: a player's drag and
 * Send to GM run in player browsers, so they are Node tests (tests/features.mjs "17b.1").
 */
export async function approvalSteps(t, h) {
  const { SQ, cardButton, cleanStep, east, fighter, ft, left, until } = h;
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
    await until(() => !getRequest(ft), () => `request cleared after Approve: ${JSON.stringify(getRequest(ft))}`);
    await until(() => getPlan(ft) === null, () => `the leg ran, plan used up: ${JSON.stringify(getPlan(ft))}`);
  });

  await cleanStep("Route request: Refuse leaves the token in place and keeps the plan", async () => {
    await savePlan(ft, [{ waypoints: [east(4)] }]);
    const msg = await request([east(4)], "fpselftestr2");
    await cardButton(t, msg, "fp-route-no");
    await until(() => msg.content.includes("Refused"), () => `card says Refused: ${msg.content}`);
    t.equal(at(), "1,5", "not moved after Refuse");
    t.equal(getPlan(ft)?.legs[0]?.waypoints.at(-1)?.x, 4 * SQ, `plan kept: ${JSON.stringify(getPlan(ft))}`);
    // The card is written first, the request cleared after it.
    await until(() => !getRequest(ft), () => `request cleared after Refuse: ${JSON.stringify(getRequest(ft))}`);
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
    await t.never(() => left(ft) !== 60 || ledger(ft).dashes?.length !== 1, () => `Disengage changed the Dashes: ${JSON.stringify(ledger(ft))}`, { ms: 300 });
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
