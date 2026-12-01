import { clearEffects } from "./blocks.mjs";
import { log } from "./diag.mjs";
import { onActivityUsed, onDisengage } from "./disengage.mjs";
import { handlers } from "./cards.mjs";
import { openOptions, postCheckCard, rollCheck } from "./checks.mjs";
import { registerCompanionHooks } from "./companions.mjs";
import { executePlan, resolvePause, running } from "./execute.mjs";
import { onFeatureMessage, registerFeatureButtons, registerFeatureHooks, registerFeatureSettings, registerHouseRules } from "./features.mjs";
import { forcedMove } from "./forced.mjs";
import { holdsOn } from "./grapple.mjs";
import { endHiding } from "./hide.mjs";
import { MODULE_ID, flush, setLocalHandler } from "./movement-log.mjs";
import { getPlan, savePlan } from "./plan.mjs";
import { stopPlanning } from "./planner.mjs";
import { getProposal } from "./proposals.mjs";
import { registerApprovalButtons, registerApprovalSetting } from "./approval.mjs";
import { registerRequestButtons } from "./requests.mjs";
import { scenarios } from "./scenarios.mjs";
import { isHalted, liftHalt } from "./strikes.mjs";
import { origin, remainingFor } from "./tokens.mjs";
import { pathSteps, overrideSteps, coreSteps, ranOutCardStep } from "./selftest-movement.mjs";
import { reachSteps, usedReactionStep, blockSteps, hideSteps, strikeSteps, darkSteps, cunningActionStep, hideUiSteps, reactiveStrikeRuleStep, avoidSteps } from "./selftest-reactions.mjs";
import { hideBarStep, barDrawStep, buttonSteps, cardSteps, plannerSteps, layoutSteps, approvalSteps, goalSteps } from "./selftest-bar.mjs";
import { checkCardSteps, rollSteps } from "./selftest-checks.mjs";
import { holdSteps, escapeArtistStep } from "./selftest-holds.mjs";
import { jumpSteps, jumpUiSteps } from "./selftest-jumps.mjs";
import { teleportSteps, teleportUiSteps } from "./selftest-teleports.mjs";
import { speedEffectSteps, compelSteps, spellSteps, companionSteps, spellUiSteps } from "./selftest-spells.mjs";
import { mountSteps, mountUiSteps } from "./selftest-mounts.mjs";
import { wallSteps, wallUiSteps } from "./selftest-walls.mjs";

/*
 * Live self-test, run by usedtp Logger in the GM's browser once per module version.
 * This file builds the sandbox (a test fighter with Speed 30 and a test goblin in a hidden combat) and the helpers
 * every feature file shares, then runs the feature files' steps in a fixed order (B56: same steps as 0.22.0):
 *   selftest-movement.mjs   paths, running out, Roll back, GM overrides, the movement core
 *   selftest-reactions.mjs  Opportunity Attacks, Reactions, blocks, sight, Hide, Sentinel, Polearm Master
 *   selftest-bar.mjs        the bar, its buttons and windows, card buttons, the planner
 *   selftest-checks.mjs     check cards, Heroic Inspiration, Indomitable, roll bonuses and Speed effects
 *   selftest-holds.mjs      forced movement, grapples, restraints, dragging
 *   selftest-jumps.mjs      jumps; selftest-teleports.mjs teleports; selftest-mounts.mjs mounts; selftest-walls.mjs walls
 *   selftest-spells.mjs     spells and features that move or slow, compelled movement, companions
 * Then the api, Table Rules and movement log steps and the Test Bench scenario builds.
 * A new step goes in the feature file for its area (knowledge/tests.md), never in a new file.
 */

const SQ = 100; // grid size; one square is 5 ft
const BAR = "#flight-plan-panel";
const dry = () => !!globalThis.flightPlanDryRun;

export async function suite(t) {
  // Lit everywhere, so sight depends only on walls and conditions.
  await t.scene({ width: 1400, height: 1000, grid: { size: SQ }, environment: { globalLight: { enabled: true } } });
  const fighter = await t.actor({
    name: "Test Fighter", type: "character",
    system: { attributes: { movement: { walk: 30 }, hp: { value: 12, max: 12 } } },
    prototypeToken: { actorLink: true, disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY }
  });
  const goblin = await t.actor({
    name: "Test Goblin", type: "npc",
    system: { attributes: { movement: { walk: 30 }, hp: { value: 7, max: 7 } } },
    prototypeToken: { actorLink: true, disposition: CONST.TOKEN_DISPOSITIONS.HOSTILE }
  });
  const ft = await t.token(fighter, { x: 2 * SQ, y: 2 * SQ });
  const gt = await t.token(goblin, { x: 10 * SQ, y: 8 * SQ });
  // Opportunity Attacks are checked only for player-owned movers. Pretend, for this token only, without giving a player access.
  Object.defineProperty(ft, "hasPlayerOwner", { get: () => true, configurable: true });
  const combat = await t.combat([ft, gt]);
  // Core records movement only for the combat the tracker is showing. Another started combat in the world can take
  // the tracker over after a move, so keep it on the sandbox combat before every move.
  const view = () => { if (game.combat?.id !== combat.id) ui.combat?.initialize?.({ combat, render: false }); };
  view();
  await t.waitFor(() => game.combat?.combatant?.tokenId === ft.id, { message: "fighter's turn" });

  const run = (waypoints, extra = {}) => {
    view();
    return executePlan({ type: "submit", tokenUuid: ft.uuid, waypoints, planId: foundry.utils.randomID(), from: game.user.id, ...extra });
  };
  const at = (x, y) => ft.x === x && ft.y === y;
  const card = kind => game.messages.contents.findLast(m => m.getFlag(MODULE_ID, "kind") === kind && m.getFlag(MODULE_ID, "tokenUuid") === ft.uuid);

  /* ---- Shared helpers, one copy for every feature file. ---- */

  // Start a token's turn.
  const turnOf = async token => {
    for (let i = 0; i < 4 && combat.combatant?.tokenId !== token.id; i++) { await combat.nextTurn(); view(); }
    await t.waitFor(() => game.combat?.combatant?.tokenId === token.id, { message: `${token.name}'s turn` });
  };
  const place = async (doc, x, y) => {
    await doc.update({ x: x * SQ, y: y * SQ }, { animate: false });
    await t.waitFor(() => doc._source.x === x * SQ && doc._source.y === y * SQ, { message: `${doc.name} placed` });
  };
  // Each step below starts on the fighter's turn in a new round, with the fighter at column 1 and the goblin diagonal to it.
  const fresh = async () => {
    // Place them on the goblin's turn: a move on the fighter's own turn would use its movement.
    await turnOf(gt);
    await place(ft, 1, 5);
    await place(gt, 2, 6);
    await savePlan(ft, []);
    await turnOf(ft);
    await t.waitFor(() => remainingFor(ft, ["walk"]) === 30, { timeout: 10000, message: "30 ft at the start of the turn" });
  };
  const oaCards = () => game.messages.contents.filter(m => m.getFlag(MODULE_ID, "kind") === "oa").length;
  const arrives = (x, y) => t.waitFor(() => ft._source.x === x * SQ && ft._source.y === y * SQ, { timeout: 15000, message: `fighter at column ${x}` });
  // A run that waits for an Opportunity Attack card would hang the suite: stop it and fail instead.
  const noPause = async (waypoints, x, y) => {
    const before = oaCards();
    const done = run(waypoints);
    await arrives(x, y).catch(err => {
      for (const planId of running.keys()) resolvePause(planId, "stop");
      throw err;
    });
    await done;
    t.equal(oaCards(), before, "no Opportunity Attack card");
  };

  const feat = (actor, name, uses) => actor.createEmbeddedDocuments("Item", [{ name, type: "feat", system: uses ? { uses: { max: String(uses), spent: 0 } } : {} }])
    .then(([item]) => item);
  const state = msg => msg.getFlag(MODULE_ID, "check");
  const offered = (msg, id) => openOptions(state(msg), ft).some(o => o.trait.id === id);
  const checkFor = async (type, dc) => {
    const msg = await postCheckCard(ft, { roll: { type, key: "str" }, dc, title: "Test check", purpose: "selftest" });
    await rollCheck(msg, { dialog: { configure: false } });
    await t.waitFor(() => state(msg).result, { timeout: 10000, message: "roll recorded" });
    return msg;
  };

  // Movement core (0.10.0).
  const east = (col, row = 5, extra = {}) => ({ x: col * SQ, y: row * SQ, action: "walk", explicit: true, ...extra });
  // The fighter's turn again, with the goblin far off and no leftovers.
  const clear = async () => {
    await fresh();
    await place(gt, 12, 8);
  };
  const effectOn = (actor, data) => t.effectOn(actor, data);
  const setSpeeds = (actor, change) => actor.update(Object.fromEntries(Object.entries(change).map(([k, v]) => [`system.attributes.movement.${k}`, v])));
  const upright = async () => { if (fighter.statuses.has("prone")) await fighter.toggleStatusEffect("prone", { active: false }); };

  // Forced movement, Grappled and Restrained, dragging (0.11.0).
  const sits = (doc, x, y) => t.waitFor(() => doc._source.x === x * SQ && doc._source.y === y * SQ,
    { timeout: 10000, message: `${doc.name} at column ${x} row ${y}` })
    .catch(err => { throw new Error(`${err.message}; it is at ${doc._source.x},${doc._source.y}`); });
  const grappled = (actor, by, dc = 10) => effectOn(actor, {
    name: "Grappled", statuses: ["grappled"], description: `<p>escape DC ${dc}</p>`, system: { origin: { actor: by.uuid } }
  });
  const held = token => holdsOn(token).length;
  const drop = async actor => {
    const ids = Array.from(actor.effects).filter(e => ["grappled", "restrained"].some(s => e.statuses.has(s))).map(e => e.id);
    if (ids.length) await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
  };
  // The fighter at column 3, the goblin just west of it. Placed on the goblin's turn, so no movement is used.
  const side = async () => {
    await drop(fighter);
    await drop(goblin);
    await turnOf(gt);
    await place(ft, 3, 5);
    await place(gt, 2, 5);
    await savePlan(ft, []);
    await turnOf(ft);
    await t.waitFor(() => remainingFor(ft, ["walk"]) === 30, { timeout: 10000, message: "30 ft at the start of the turn" });
  };

  // Sight and Hide (0.12.0).
  const lastCard = kind => card(kind) ?? null;
  const wallAt = (x1, y1, x2, y2) => t.wallAt(x1, y1, x2, y2);
  const unhide = () => endHiding(ft, "self-test");

  // Sentinel and Polearm Master (0.13.0).
  const spearFor = async actor => {
    const [spear] = await t.items(actor, "dnd5e.equipment24", ["Spear"]);
    await spear.update({ "system.equipped": true });
    return spear;
  };
  const stab = async (weapon, target) => {
    // 0.22 is a 16 on the d20.
    t.fixDice(0.22);
    t.target(target);
    await weapon.system.activities.find(a => a.type === "attack").rollAttack({}, { configure: false });
  };
  const cardAbout = (kind, token) => game.messages.contents.findLast(m => m.getFlag(MODULE_ID, "kind") === kind && m.getFlag(MODULE_ID, "tokenUuid") === token.uuid);
  const unhalt = async () => { for (const token of [ft, gt]) if (isHalted(token)) await liftHalt(token); };
  // Check cards and bar buttons (were in selftest-ui.mjs).
  const newest = test => game.messages.contents.findLast(m => m.getFlag(MODULE_ID, "kind") && test(m));
  const cardWith = (action, before) => t.waitFor(() => {
    const m = newest(x => x.content.includes(`data-action="${action}"`));
    return m && m.id !== before ? m : null;
  }, { timeout: 10000, message: `a new card with ${action}` });
  const lastWith = action => newest(x => x.content.includes(`data-action="${action}"`))?.id;
  const left = token => remainingFor(token, ["walk"]);
  const square = token => `${token._source.x / SQ},${token._source.y / SQ}`;

  // The map, the planner and cards (were in selftest-ui2.mjs). Kit helpers from usedtp Logger (t.*) where they fit.
  const scene = ft.parent;
  const until = (fn, message) => t.until(fn, message);
  const pause = (ms = 200) => t.pause(ms);
  const whereLeft = d => `${t.where(d)}, ${remainingFor(d, ["walk"])} ft left`;
  const messages = () => game.messages.contents;
  const ids = () => t.messageIds();
  /** A card posted after `before`, of this kind. */
  const newCard = (before, kind, test = () => true) => t.newCard(before, m => m.getFlag(MODULE_ID, "kind") === kind && test(m), { what: `"${kind}" card` });
  const dropEffects = (actor, test) => t.dropEffects(actor, test);
  /** Use an activity of one of several items made at once. Found by name: the order returned varied between runs. */
  const useActivity = (made, name, id) => t.useActivity(fighter, name, id);
  const untarget = () => { for (const o of Array.from(game.user.targets)) o.setTarget(false, { releaseOthers: false }); };
  const unplan = async () => { for (const planId of running.keys()) resolvePause(planId, "stop"); };

  /** The GM's bar is about the selected token. */
  const selectToken = async token => {
    view();
    canvas.tokens.activate();
    canvas.tokens.releaseAll();
    token.object.control({ releaseOthers: true });
    await pause();
  };
  /**
   * Click a bar button: visible and enabled only (M10). A button in a closed menu (Fix, Goals, More; 0.23.0) is reached
   * the way a person does: press the menu's own button first. Open menus stay open across redraws.
   */
  const shown = () => [...document.querySelectorAll(`${BAR} [data-fp]`)].map(b => `${b.dataset.fp}${b.offsetParent ? "" : " (hidden)"}`).join(", ") || "nothing";
  const press = async (t, name, sel = `[data-fp="${name}"]`) => {
    const menuOf = () => document.querySelector(`${BAR} ${sel}`)?.closest("[data-fp-menu]");
    const menu = menuOf();
    if (menu?.hidden) {
      const id = menu.dataset.fpMenu;
      await t.press(`${BAR} [data-fp="${id}"]`, { label: `bar menu "${id}" for "${name}" (bar shows: ${shown()})` });
      await until(() => !menuOf()?.hidden, `menu "${id}" open for "${name}" (bar shows: ${shown()})`);
    }
    return t.press(`${BAR} ${sel}`, { label: `bar button "${name}" (bar shows: ${shown()})` });
  };
  /**
   * The creature picker (17h): its button for this token. The installed bar in a dry run may predate the picker
   * (0.22.x): then the token is selected directly, so the picker itself is checked only by the installed run.
   */
  const pickCreature = async (t, token) => {
    if (dry() && !document.querySelector(`${BAR} [data-fp="pick"]`)) return selectToken(token);
    return press(t, "pick", `[data-fp="pick"][data-token="${token.id}"]`);
  };
  /**
   * Click a button on a chat card. Does not wait for what the button does. In a dry run the card listeners on screen
   * belong to the installed module, so this build's handler runs on the real button.
   */
  const cardButton = async (t, message, action) => {
    const fn = dry() ? handlers[action] : null;
    if (!fn) return void await t.cardButton(message, action);
    ui.chat?.activate?.();
    const button = await t.until(() => document.querySelector(`[data-message-id="${message.id}"] button[data-action="${action}"]`), `card button "${action}"`);
    Promise.resolve(fn(message, button, button.closest(".flight-plan-card"), new MouseEvent("click")));
  };
  /** Wait for a window, fill its named fields and press one of its buttons. */
  const dialog = async (t, { title = null, button = "ok", fields = {} } = {}) => {
    const wanted = () => [...foundry.applications.instances.values()].find(a => a.rendered && a.element
      && (title ? String(a.title ?? "").startsWith(title) : a.element.querySelector(`button[data-action="${button}"]`)));
    const app = await t.waitFor(wanted, { message: `window ${title ?? `with a "${button}" button`}` });
    try {
      for (const [name, value] of Object.entries(fields)) {
        const field = app.element.querySelector(`[name="${name}"]`);
        t.ok(field, `${app.title}: no field "${name}"`);
        if (field.type === "checkbox") field.checked = !!value;
        else field.value = String(value);
        if (field.tagName === "SELECT") t.equal(field.value, String(value), `${app.title}: "${name}" has no option "${value}"`);
      }
      await t.press(`button[data-action="${button}"]`, { root: app.element, label: `${app.title}: button "${button}"` });
      await t.waitFor(() => !app.rendered, { message: `${app.title} closed` });
    } finally {
      if (app.rendered) await app.close();
    }
  };

  /* ---- The map: clicks and keys as the planner hears them. ---- */

  const clientOf = (col, row) => canvas.clientCoordinatesFromCanvas({ x: (col + 0.5) * SQ, y: (row + 0.5) * SQ });
  const clickMap = async (col, row, button = 0) => {
    const at = clientOf(col, row);
    const data = { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, button, pointerId: 1, pointerType: "mouse", isPrimary: true };
    canvas.app.view.dispatchEvent(new PointerEvent("pointerdown", data));
    canvas.app.view.dispatchEvent(new PointerEvent("pointerup", data));
    await pause(100);
  };
  const key = async name => {
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }));
    await pause(100);
  };
  const shiftWheel = async deltaY => {
    canvas.app.view.dispatchEvent(new WheelEvent("wheel", { deltaY, shiftKey: true, bubbles: true, cancelable: true }));
    await pause(100);
  };
  const statusText = () => document.querySelector(`${BAR} .fp-status`)?.textContent ?? "";
  /** Every text the planner draws on the map (point labels, warnings). */
  const mapLabels = () => {
    const texts = [];
    const walk = node => { if (typeof node.text === "string") texts.push(node.text); (node.children ?? []).forEach(walk); };
    walk(canvas.interface);
    return texts;
  };
  /**
   * The How row (17g.1, 0.25.0): press its button. The installed bar in a dry run may predate it and still have the
   * travel drop-down (the only select on the planning bar): then the drop-down is set, as 0.24.0 did.
   */
  const picker = () => document.querySelector(`${BAR} [data-fp="how"]`) ?? document.querySelector(`${BAR} .fp-rows select`);
  const pick = async value => {
    const el = await until(picker, `How row on the bar (bar shows: ${shown()})`);
    if (el.tagName !== "SELECT") {
      const sel = `[data-fp="how"][data-how="${value}"]`;
      await press(t, "how", sel);
      return void await until(() => document.querySelector(`${BAR} ${sel}`)?.getAttribute("aria-pressed") === "true", `How "${value}" marked on the bar`);
    }
    el.value = value;
    t.equal(el.value, value, `picker has no "${value}": ${[...el.options].map(o => o.value).join(", ")}`);
    el.dispatchEvent(new Event("change", { bubbles: true }));
    await pause();
  };
  /** The GM's planner writes a suggestion for a player's token, else the plan. */
  const saved = () => (getProposal(ft) ?? getPlan(ft))?.legs ?? [];
  const wipePlans = async () => {
    await savePlan(ft, []);
    if (ft.getFlag(MODULE_ID, "proposal")) await ft.unsetFlag(MODULE_ID, "proposal");
  };
  const plan = async (token = ft) => {
    await selectToken(token);
    await press(t, "plan");
    await until(() => document.querySelector(`${BAR} [data-fp=done]`), "planner open (Done on the bar)");
  };
  const closePlanner = async () => {
    if (document.querySelector(`${BAR} [data-fp=done]`)) await key("Escape");
    await pause();
  };

  /** Each step starts on the fighter's turn with no leftovers. */
  const cleanStep = (name, fn, { on = true } = {}) => t.step(name, async () => {
    if (!on) return;
    await closePlanner();
    untarget();
    await fresh();
    await place(gt, 12, 8);
    await clearEffects(ft);
    await clearEffects(gt);
    await wipePlans();
    await selectToken(ft);
    try { await fn(); }
    finally {
      await closePlanner();
      await unplan();
      untarget();
      await wipePlans();
      t.fixDice(0.53);
    }
  });
  const barStep = (name, fn, options = {}) => cleanStep(name, fn, { ...options, on: game.settings.get(MODULE_ID, "enabled") && (options.on ?? true) });
  const parkAlly = () => place(h.ally, 13, 0);
  const turnOrder = () => combat.turns.map(c => c.token?.name).join(", ");

  /** Everything the feature files share. `ally` is made just before the planner steps, as in 0.22.0. */
  const h = {
    SQ, BAR, fighter, goblin, ft, gt, combat, view, run, atXY: at, card, turnOf, place, fresh, oaCards, arrives, noPause,
    feat, state, offered, checkFor, east, clear, effectOn, setSpeeds, upright, sits, grappled, held, drop, side,
    lastCard, wallAt, unhide, spearFor, stab, cardAbout, unhalt,
    newest, cardWith, lastWith, left, square, scene, until, pause, whereLeft, messages, ids, newCard, dropEffects,
    useActivity, untarget, unplan, selectToken, press, pickCreature, shown, cardButton, dialog, clientOf, clickMap, key, shiftWheel,
    statusText, mapLabels, picker, pick, saved, wipePlans, plan, closePlanner, cleanStep, barStep, parkAlly, turnOrder, ally: null
  };

  await pathSteps(t, h);
  await reachSteps(t, h);
  await hideBarStep(t, h);
  await usedReactionStep(t, h);
  await overrideSteps(t, h);
  await checkCardSteps(t, h);
  await blockSteps(t, h);
  await speedEffectSteps(t, h);
  await barDrawStep(t, h);
  await coreSteps(t, h);
  await compelSteps(t, h);
  await holdSteps(t, h);
  await hideSteps(t, h);
  await strikeSteps(t, h);

  // The same features through their buttons and windows, dnd5e's numbers and a dark scene (0.20.0).
  await buttonSteps(t, h);
  await cardSteps(t, h);
  await rollSteps(t, h);
  await darkSteps(t, h);
  await cunningActionStep(t, h);
  await avoidSteps(t, h);
  await jumpSteps(t, h);
  await teleportSteps(t, h);
  await spellSteps(t, h);
  await wallSteps(t, h);
  await companionSteps(t, h);
  await mountSteps(t, h);

  // The 0.14.0 to 0.19.0 features through the map, the bar, cards and windows (0.21.0).
  // Somebody on the fighter's side, out of the way until a step needs it.
  const allyActor = await t.actor({
    name: "Test Ally", type: "npc",
    system: { attributes: { movement: { walk: 30 }, hp: { value: 9, max: 9 }, ac: { calc: "flat", flat: 5 } } },
    prototypeToken: { actorLink: true, disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY }
  });
  h.ally = await t.token(allyActor, { x: 13 * SQ, y: 0 });

  await plannerSteps(t, h);
  await layoutSteps(t, h);
  await approvalSteps(t, h);
  await goalSteps(t, h);
  await hideUiSteps(t, h);
  await ranOutCardStep(t, h);
  await reactiveStrikeRuleStep(t, h);
  await escapeArtistStep(t, h);
  await jumpUiSteps(t, h);
  await teleportUiSteps(t, h);
  await spellUiSteps(t, h);
  await mountUiSteps(t, h);
  await wallUiSteps(t, h);


  if (!globalThis.flightPlanDryRun) {
    await t.step("other modules can call api.forcedMove", async () => {
      t.equal(typeof game.modules.get(MODULE_ID).api?.forcedMove, "function", "api");
    });
  }

  if (game.modules.get("table-rules")?.active) {
    await t.step("Flight Plan is listed in Table Rules", async () => {
      const mine = game.modules.get("table-rules").api.rules().find(m => m.moduleId === MODULE_ID);
      t.ok(mine, "registered with Table Rules");
    });
  }

  if (game.user.isActiveGM) {
    await t.step("the movement log is written to a .json file in today's folder", async () => {
      await flush();
      const day = new Date().toISOString().slice(0, 10);
      const FP = foundry.applications.apps.FilePicker.implementation;
      const res = await FP.browse("data", `modules/${MODULE_ID}/storage/logs/${day}`);
      t.ok(res.files.some(f => f.endsWith(".json")), "a .json batch file exists");
    });
  }

  // Test Bench scenarios (0.22.0): every setup and step preparation builds, and no check passes before the GM acts.
  // Last, because each one makes and shows its own scene.
  const helpers = { t, control: token => token.object?.control({ releaseOthers: true }) };
  for (const scenario of scenarios) {
    await t.step(`Scenario builds: ${scenario.title}`, async () => {
      const before = [];
      let at = "settings";
      try {
        for (const s of scenario.settings ?? []) {
          before.push([s.key, game.settings.get(MODULE_ID, s.key)]);
          await game.settings.set(MODULE_ID, s.key, s.value);
        }
        at = "setup";
        const data = await scenario.setup(t);
        for (const step of scenario.steps) {
          at = `${step.id} prepare`;
          await step.prepare?.(data, helpers);
          if (!step.check) continue;
          at = `${step.id} check`;
          const r = await step.check(data, helpers);
          t.ok(r && r.ok === false, `${step.id}: check should fail before the GM acts: ${JSON.stringify(r)}`);
        }
      } catch (err) {
        throw new Error(`${at}: ${err.message}`);
      } finally {
        await stopPlanning(false);
        for (const planId of running.keys()) resolvePause(planId, "stop");
        for (const [key, value] of before.reverse()) await game.settings.set(MODULE_ID, key, value);
      }
    });
  }
}

/**
 * usedtp Logger's shared dry run (B55): `UsedtpLogger.selfTest.dryRun({ repo: "flight-plan", sha })` loads this file
 * from the pushed commit and calls this. Registers what main.mjs would for the suite, without main.mjs: settings not yet
 * registered, feature hooks and card buttons, house rules, companion hooks and the local movement-log handler.
 * Never renders the branch bar (the installed bar is on screen); card buttons run this build's handlers (cardButton).
 * Hooks stay until the page reloads, so a second dry run in the same page is refused (it would add a third copy).
 */
export async function dryRunSetup() {
  if (globalThis.flightPlanDryRunHooks) throw new Error("Flight Plan dry run hooks are already registered in this page: reload the page before another dry run.");
  globalThis.flightPlanDryRunHooks = true;
  globalThis.flightPlanDryRun = true;
  registerFeatureSettings();
  registerFeatureHooks();
  registerFeatureButtons();
  registerHouseRules();
  registerCompanionHooks();
  // 0.24.0 (17b): the route approval setting, route cards, and the request cards Waiting for you answers through.
  registerApprovalSetting();
  registerApprovalButtons();
  registerRequestButtons();
  // main.mjs registers these itself; without them the branch never sees an activity used (B47 Patient Defense).
  Hooks.on("dnd5e.postUseActivity", (...args) => log().guard("dnd5e.postUseActivity", () => onActivityUsed(...args)));
  setLocalHandler(async msg => (await onFeatureMessage(msg)) || (msg?.type === "disengage" ? onDisengage(msg) : false));
  return { suite, title: "Flight Plan", cleanup: () => { delete globalThis.flightPlanDryRun; } };
}
