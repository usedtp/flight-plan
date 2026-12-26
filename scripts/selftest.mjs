import { registerAreaHooks } from "./areas.mjs";
import { startDryRun } from "./copy.mjs";
import { clearEffects } from "./blocks.mjs";
import { log } from "./diag.mjs";
import { onActivityUsed, onDisengage } from "./disengage.mjs";
import { handlers } from "./cards.mjs";
import { openOptions, postCheckCard, rollCheck } from "./checks.mjs";
import { registerCompanionHooks } from "./companions.mjs";
import { executePlan, resolvePause, running } from "./execute.mjs";
import { onObjectAttack, onObjectDamage, registerObjectHooks } from "./objects.mjs";
import { onFeatureMessage, registerFeatureButtons, registerFeatureHooks, registerFeatureSettings, registerHouseRules } from "./features.mjs";
import { forcedMove } from "./forced.mjs";
import { holdsOn } from "./grapple.mjs";
import { endHiding } from "./hide.mjs";
import { MODULE_ID, flush, record, setLocalHandler } from "./movement-log.mjs";
import { getPlan, savePlan } from "./plan.mjs";
import { closeReachMenu, isPlanning, stopPlanning } from "./planner.mjs";
import { getProposal } from "./proposals.mjs";
import { registerApprovalButtons, registerApprovalSetting } from "./approval.mjs";
import { registerRequestButtons } from "./requests.mjs";
import { applyPlan, barShows, barStatus, endScenario, fillWindow, frames, keyPress, mapClick, mapTexts, mapWaypoint, pressBar, scenarios } from "./scenarios.mjs";
import { isHalted, liftHalt } from "./strikes.mjs";
import { origin, remainingFor, usedThisTurn } from "./tokens.mjs";
import { pathSteps, overrideSteps, coreSteps, ranOutCardStep, diagonalSteps, diagonalRowStep } from "./selftest-movement.mjs";
import { mmSteps } from "./selftest-mm.mjs";
import { itemsSteps } from "./selftest-items.mjs";
import { reachSteps, usedReactionStep, blockSteps, hideSteps, strikeSteps, darkSteps, cunningActionStep, hideUiSteps, reactiveStrikeRuleStep, avoidSteps } from "./selftest-reactions.mjs";
import { registerReadySettings } from "./ready-panel.mjs";
import { registerTurnHooks } from "./turn.mjs";
import { registerCoachHooks } from "./coach.mjs";
import { onTraits, registerCreatureHooks, registerCreatureSettings } from "./creatures.mjs";
import { renderPanel } from "./panel-state.mjs";
import { hideBarStep, trackerButtonStep, staySafeStep, rollHelpStep, statblockStep, legendaryStep, lightStep, rageStep, barDrawStep, trackerMarkStep, buttonSteps, cardSteps, plannerSteps, layoutSteps, approvalSteps } from "./selftest-bar.mjs";
import { goalSteps } from "./selftest-goal-steps.mjs";
import { checkCardSteps, rollSteps } from "./selftest-checks.mjs";
import { holdSteps, escapeArtistStep } from "./selftest-holds.mjs";
import { showSteps, keepFrames } from "./selftest-show.mjs";
import { jumpSteps, jumpUiSteps } from "./selftest-jumps.mjs";
import { leapSteps } from "./selftest-leaps.mjs";
import { teleportSteps, teleportUiSteps, bookMoveSteps } from "./selftest-teleports.mjs";
import { speedEffectSteps, compelSteps, spellSteps, companionSteps, spellUiSteps, areaSteps, classFeatureSteps } from "./selftest-spells.mjs";
import { mountSteps, mountUiSteps } from "./selftest-mounts.mjs";
import { wallSteps, wallUiSteps } from "./selftest-walls.mjs";
import { checkVersions, fallSettled, privateApis } from "./compat.mjs";

/*
 * Live self-test, run by usedtp Logger in the GM's browser once per module version.
 * This file builds the sandbox (a test fighter with Speed 30 and a test goblin in a hidden combat) and the helpers
 * every feature file shares, then runs each feature file's steps as one feature (t.feature, B80). Each feature starts
 * from the setup state (h.reset), never relies on an earlier one, and runs alone with dryRun({ ..., only: ["<id>"] }).
 * The RARE ones below run only when `only` names them:
 *   selftest-movement.mjs   paths, running out, Roll back, GM overrides, the movement core
 *   selftest-reactions.mjs  Opportunity Attacks, Reactions, blocks, sight, Hide, Sentinel, Polearm Master
 *   selftest-bar.mjs        the bar, its buttons and windows, card buttons, the planner
 *   selftest-checks.mjs     check cards, Heroic Inspiration, Indomitable, roll bonuses and Speed effects
 *   selftest-holds.mjs      forced movement, grapples, restraints, dragging
 *   selftest-jumps.mjs      jumps; selftest-teleports.mjs teleports; selftest-mounts.mjs mounts; selftest-walls.mjs walls
 *   selftest-spells.mjs     spells and features that move or slow, compelled movement, companions
 * A new step takes creatures of its own with h.freshStep and waits with h.waitIs, h.waitHas or h.cardSays (B104).
 * Outside any feature, so always run: the api, Table Rules and movement log steps. The Test Bench scenario builds are
 * their own feature, "scenarios".
 * A new step goes in the feature file for its area (knowledge/tests.md), never in a new file.
 */

const SQ = 100; // grid size; one square is 5 ft
const BAR = "#flight-plan-panel";
const dry = () => !!globalThis.flightPlanDryRun;
const namesOf = list => Array.from(list, d => d.name).sort().join(", ");

/** dnd5e gives uses back when the clock passes one of these (CalendarData5e.handleTimePassage). Landing on one counts. */
function boundaries(seconds, { worldTime, calendar }) {
  const was = calendar.timeToComponents(worldTime), then = calendar.timeToComponents(worldTime + seconds);
  if (was.year !== then.year || was.day !== then.day) return ["midnight"];
  const { minutesPerHour: mph, secondsPerMinute: spm } = calendar.days;
  const hour = c => c.hour + (c.minute + c.second / spm) / mph;
  return ["sunrise", "sunset"].filter(name => {
    if (!(name in calendar)) return false;
    const at = calendar[name](then);
    return hour(was) < at && hour(then) >= at;
  });
}

/**
 * What moving the world clock forward by `seconds` would change for good (B101): winding it back restores none of it.
 * Empty means safe. Effects answer for themselves (isExpiryTrackable, isExpiryEvent, so dnd5e's own rules count);
 * dnd5e gives uses back past midnight, sunrise or sunset; Dark Vision Check puts out lights that have burned down.
 */
export function timeRisks(seconds, world = game) {
  const risks = [];
  const effects = (owner, list) => {
    for (const e of list ?? []) {
      const d = e.duration ?? {};
      if (!e.isExpiryTrackable || d.expired || (Number.isFinite(d.value) && d.secondsRemaining > seconds)) continue;
      if (e.isExpiryEvent("updateWorldTime", {})) risks.push(`${owner}: ${e.name}`);
    }
  };
  const unlinked = Array.from(world.scenes, sc => Array.from(sc.tokens).filter(x => !x.actorLink && x.actor).map(x => x.actor)).flat();
  for (const actor of [...world.actors, ...unlinked]) {
    effects(actor.name, actor.effects);
    for (const item of actor.items) effects(`${actor.name}, ${item.name}`, item.effects);
  }
  for (const item of world.items) effects(item.name, item.effects);
  for (const name of boundaries(seconds, world.time)) risks.push(`the clock would pass ${name}`);
  for (const scene of Array.from(world.scenes).filter(sc => sc.active || sc.isView)) {
    for (const token of scene.tokens) {
      const lit = token.flags?.["dark-vision-check"]?.lit;
      if (lit?.burn && world.time.worldTime + seconds >= (lit.litAt ?? 0) + lit.burn) risks.push(`${token.name}: ${lit.name} burns out`);
    }
  }
  return risks;
}

/**
 * The only way a self-test moves the world clock (preflight M50): `body` runs after the clock has moved forward by
 * `seconds`, and the clock ends where it was. The window is the next `seconds` (forward, run, back) or, when that would
 * end something for good, the last `seconds` (back, then forward to now, run), where nothing passes the present.
 * Only when both would end something is the step recorded as not run. The live 3-run of 2026-12-19 skipped a step on
 * its first run only, because the world clock then sat near a time that would have changed Mick's world (0.64.3).
 */
export async function safeAdvance(t, seconds, body) {
  if (!(seconds > 0)) throw new Error(`safeAdvance only moves the clock forward, not ${seconds} s`);
  const was = game.time.worldTime;
  const ahead = timeRisks(seconds);
  if (!ahead.length) {
    await game.time.advance(seconds);
    try {
      await t.until(() => game.time.worldTime === was + seconds, () => `${seconds} s later`);
      return await body();
    } finally { await game.time.advance(-seconds); }
  }
  // Back first: the forward move then ends at the present, so it can end only what is already due.
  const behind = timeRisks(0).concat(boundaries(seconds, { worldTime: was - seconds, calendar: game.time.calendar }).map(n => `the clock would pass ${n}`));
  if (behind.length) t.notRun(`world time not advanced, it would end: ${ahead.join(", ")}; going back first would end: ${behind.join(", ")}`);
  await game.time.advance(-seconds);
  let back = true;
  try {
    await t.until(() => game.time.worldTime === was - seconds, () => `${seconds} s earlier`);
    await game.time.advance(seconds);
    back = false;
    await t.until(() => game.time.worldTime === was, () => `${seconds} s later, back at the present`);
    return await body();
  } finally { if (back) await game.time.advance(seconds); }
}

/**
 * What differs from the setup state (B85): the fighter's and the goblin's square, elevation, effects, items and plan,
 * and the test scene's token and drawing counts. `cast` holds each creature as it was set up, `setup` the counts.
 */
export function leftBehind({ cast, scene, setup, getPlan: planOf = getPlan }) {
  const out = [];
  for (const s of cast.slice(0, 2)) {
    const d = s.doc;
    for (const k of ["x", "y", "elevation"]) {
      const now = d._source[k] ?? 0;
      if (now !== s[k]) out.push(`${d.name} ${k} ${now} (setup ${s[k]})`);
    }
    if (namesOf(d.actor.effects) !== s.effectNames) out.push(`${d.name} effects: ${namesOf(d.actor.effects) || "none"} (setup: ${s.effectNames || "none"})`);
    if (namesOf(d.actor.items) !== s.itemNames) out.push(`${d.name} items: ${namesOf(d.actor.items) || "none"} (setup: ${s.itemNames || "none"})`);
    if (planOf(d)) out.push(`${d.name} has a plan`);
  }
  for (const k of ["tokens", "drawings"]) if (scene[k].size !== setup[k]) out.push(`${k} ${scene[k].size} (setup ${setup[k]})`);
  return out;
}

/* ---- B104, for new steps: creatures of their own, and waits on the very thing a step asserts. ---- */

/** Wait until read() equals `want` (compared as JSON). The wait is the assertion, so nothing is asserted after waiting on something else. */
export async function waitIs(t, what, read, want, options) {
  const text = value => JSON.stringify(value, (key, v) => {
    if (v instanceof Set || v instanceof Map) throw new Error(`${what}: compare a list, not a ${v.constructor.name} (Array.from)`);
    return typeof v === "number" && !Number.isFinite(v) ? `${v}` : v;
  })?.replace(/^"(NaN|-?Infinity)"$/, "$1");
  const wanted = text(want);
  let got;
  await t.until(() => text(got = read()) === wanted, () => `${what}: expected ${wanted}, got ${text(got)}`, options);
  return got;
}

/** Wait until the text read() gives (a card, the bar) holds every part. Returns the text. */
export async function waitHas(t, what, read, parts, options) {
  if (!parts.length) throw new Error(`${what}: no text asked for`);
  let text = "";
  await t.until(() => { text = String(read() ?? ""); return parts.every(p => text.includes(p)); },
    () => `${what}: no "${parts.find(p => !text.includes(p))}" in "${text}"`, options);
  return text;
}

/** Wait for a card posted after `before` (t.messageIds()) that passes `test` and already says every part: data is often saved first. */
export async function cardSays(t, before, test, parts, list = () => game.messages.contents, options) {
  if (!parts.length) throw new Error("new card: no text asked for");
  const fresh = () => list().filter(m => !before.has(m.id) && test(m));
  return t.until(() => fresh().findLast(m => parts.every(p => m.content.includes(p))),
    () => `new card saying "${parts.join('", "')}"; new cards that match: ${fresh().map(m => `"${m.content}"`).join(", ") || "none"}`, options);
}

/**
 * A step with creatures of its own. `make({ name, at: [column, row], combat, initiative, ...actor data })` creates a linked
 * actor and its token, in the combat unless combat is false, and returns the token. All of it is removed when the step
 * ends, passed or failed; anything that stays fails the step by name. `world` is { SQ, scene, combat, actors }.
 */
export async function freshStep(t, world, name, fn) {
  const { SQ, scene, combat, actors } = world;
  const made = [];
  const make = async ({ at: [col, row], combat: fights = true, initiative = 1, prototypeToken, ...data }) => {
    const actor = await t.actor({ type: "npc", ...data, prototypeToken: { actorLink: true, ...prototypeToken } });
    const one = { actor, token: null, combatant: null };
    made.push(one);
    one.token = await t.token(actor, { x: col * SQ, y: row * SQ });
    if (fights) [one.combatant] = await combat.createEmbeddedDocuments("Combatant", [{ tokenId: one.token.id, sceneId: scene.id, actorId: actor.id, initiative }]);
    return one.token;
  };
  const remove = async () => {
    const left = [];
    const removeOne = async (kind, one, doc, has, drop) => {
      if (!doc || !has(doc.id)) return;
      let why = "";
      try { await drop(doc); } catch (err) { why = ` (${err.message})`; }
      if (has(doc.id)) left.push(`${kind} ${one.actor.name}${why}`);
    };
    const newest = [...made].reverse();
    for (const one of newest) await removeOne("combatant", one, one.combatant, id => combat.combatants.has(id), d => combat.deleteEmbeddedDocuments("Combatant", [d.id]));
    for (const one of newest) await removeOne("token", one, one.token, id => scene.tokens.has(id), d => scene.deleteEmbeddedDocuments("Token", [d.id]));
    for (const one of newest) await removeOne("actor", one, one.actor, id => actors.has(id), d => d.delete());
    return left.join(", ");
  };
  await t.step(name, async () => {
    made.length = 0;
    let failed = null;
    try { await fn(make); } catch (err) { failed = err; }
    const left = await remove();
    if (left) throw new Error(failed ? `${failed.message}; also left behind: ${left}` : `left behind: ${left}`);
    if (failed) throw failed;
  });
}

/**
 * Rare features (B103, 17c Part 11): they never caught a real bug, so they run only when the run names them in `only`
 * (checks/batch.py does when a change reaches one). The run after a release leaves them out. Same list as "rare" in
 * tests/features.json.
 */
export const RARE = ["checks", "holds", "mounts", "movement", "reactions", "teleports", "walls"];

/** The setting is ticked: this run takes every part, and the setting is cleared as the run starts. */
const everyPartNext = () => { try { return game.settings.get(MODULE_ID, "selfTestEveryPart") === true; } catch { return false; } };

/** From here on, t.feature passes over a rare feature the run does not name. */
function leaveRareOut(t) {
  const feature = t.feature.bind(t);
  // The GM's setting "Self-test: run every part next time" names them all, for the run after it is ticked (0.69.3).
  const every = everyPartNext();
  t.feature = async (id, fn) => { if (!RARE.includes(id) || t.only?.includes(id) || every) await feature(id, fn); };
}

export async function suite(t) {
  // 26.5: older steps place several creatures of one name and assert it, so this run keeps names (L6 turns it back on).
  globalThis.flightPlanKeepNames = true;
  const stopFrames = keepFrames();
  try { await suiteSteps(t); } finally { stopFrames(); delete globalThis.flightPlanKeepNames; }
}

async function suiteSteps(t) {
  leaveRareOut(t);
  if (everyPartNext()) await game.settings.set(MODULE_ID, "selfTestEveryPart", false);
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
  await t.until(() => game.combat?.combatant?.tokenId === ft.id, "fighter's turn");

  const run = (waypoints, extra = {}) => {
    view();
    return executePlan({ type: "submit", tokenUuid: ft.uuid, waypoints, planId: foundry.utils.randomID(), from: game.user.id, ...extra });
  };
  const at = (x, y) => ft.x === x && ft.y === y;
  const card = kind => game.messages.contents.findLast(m => m.getFlag(MODULE_ID, "kind") === kind && m.getFlag(MODULE_ID, "tokenUuid") === ft.uuid);

  /* ---- Shared helpers, one copy for every feature file. ---- */

  // Start a token's turn.
  const turnOf = turnStarter({ t, combat, view });
  const place = async (doc, x, y) => {
    await doc.update({ x: x * SQ, y: y * SQ }, { animate: false });
    await t.until(() => doc._source.x === x * SQ && doc._source.y === y * SQ, () => `${doc.name} placed`);
  };
  // Each step below starts on the fighter's turn in a new round, with the fighter at column 1 and the goblin diagonal to it.
  const fresh = async () => {
    // Place them on the goblin's turn: a move on the fighter's own turn would use its movement.
    await turnOf(gt);
    await place(ft, 1, 5);
    await place(gt, 2, 6);
    await savePlan(ft, []);
    await turnOf(ft);
    await t.until(() => remainingFor(ft, ["walk"]) === 30, "30 ft at the start of the turn", { timeout: 10000 });
  };
  const oaCards = () => game.messages.contents.filter(m => m.getFlag(MODULE_ID, "kind") === "oa").length;
  const arrives = (x, y) => t.until(() => ft._source.x === x * SQ && ft._source.y === y * SQ, () => `fighter at column ${x}`, { timeout: 15000 });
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
    await t.until(() => state(msg).result, "roll recorded", { timeout: 10000 });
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
  const sits = (doc, x, y) => t.until(() => doc._source.x === x * SQ && doc._source.y === y * SQ, () => `${doc.name} at column ${x} row ${y}`, { timeout: 10000 })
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
    await t.until(() => remainingFor(ft, ["walk"]) === 30, "30 ft at the start of the turn", { timeout: 10000 });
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
  const cardWith = (action, before) => t.until(() => {
    const m = newest(x => x.content.includes(`data-action="${action}"`));
    return m && m.id !== before ? m : null;
  }, () => `a new card with ${action}`, { timeout: 10000 });
  const lastWith = action => newest(x => x.content.includes(`data-action="${action}"`))?.id;
  const left = token => remainingFor(token, ["walk"]);
  const square = token => `${token._source.x / SQ},${token._source.y / SQ}`;

  // The map, the planner and cards (were in selftest-ui2.mjs). Kit helpers from usedtp Logger (t.*) where they fit.
  const scene = ft.parent;
  const until = (fn, message) => t.until(fn, message);
  const whereLeft = d => `${t.where(d)}, ${remainingFor(d, ["walk"])} ft left`;
  const messages = () => game.messages.contents;
  const ids = () => t.messageIds();
  /** A card posted after `before`, of this kind. */
  const newCard = (before, kind, test = () => true) => t.newCard(before, m => m.getFlag(MODULE_ID, "kind") === kind && test(m), { what: `"${kind}" card` });
  const dropEffects = (actor, test) => t.dropEffects(actor, test);
  /** Use an activity of one of several items made at once. Found by name: the order returned varied between runs. */
  const useActivity = (made, name, id) => t.useActivity(fighter, name, id);
  /** Pick a weapon or item on the bar. The only one is already picked, and a second press would drop it. */
  const pickUse = async item => {
    const sel = `[data-fp="use"][data-use="${item.id}"]`;
    await t.until(() => document.querySelector(`${BAR} ${sel}`), () => `${item.name} on the bar`);
    if (document.querySelector(`${BAR} ${sel}`).getAttribute("aria-pressed") !== "true") await press(t, "use", sel);
    await t.until(() => document.querySelector(`${BAR} ${sel}`)?.getAttribute("aria-pressed") === "true", () => `${item.name} marked`);
  };
  const untarget = () => { for (const o of Array.from(game.user.targets)) o.setTarget(false, { releaseOthers: false }); };
  const unplan = async () => { for (const planId of running.keys()) resolvePause(planId, "stop"); };

  /** The GM's bar is about the selected token. */
  const selectToken = async token => {
    view();
    canvas.tokens.activate();
    canvas.tokens.releaseAll();
    token.object.control({ releaseOthers: true });
    await until(() => token.object?.controlled, `${token.name} selected`);
    // The bar redraws 16 ms after a select: let the canvas and a few frames pass.
    await t.idle();
    await frames();
  };
  /**
   * Click a bar button: visible and enabled only (M10). A button in a closed menu (Fix, Goals, More; 0.23.0) is reached
   * the way a person does: press the menu's own button first. Open menus stay open across redraws.
   */
  const shown = barShows;
  const press = pressBar;
  /**
   * The creature picker (17h): its button for this token. The installed bar in a dry run may predate the picker
   * (0.22.x): then the token is selected directly, so the picker itself is checked only by the installed run.
   */
  const pickCreature = async (t, token) => {
    if (dry() && !t.layout && !document.querySelector(`${BAR} [data-fp="pick"]`)) return selectToken(token);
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
  const dialog = fillWindow;

  /* ---- The map: clicks and keys as the planner hears them. ---- */

  const clientOf = (col, row) => canvas.clientCoordinatesFromCanvas({ x: (col + 0.5) * SQ, y: (row + 0.5) * SQ });
  const clickMap = mapClick;
  const waypoint = mapWaypoint;
  const apply = () => applyPlan(t);
  const key = keyPress;
  const shiftWheel = async deltaY => {
    canvas.app.view.dispatchEvent(new WheelEvent("wheel", { deltaY, shiftKey: true, bubbles: true, cancelable: true }));
    await frames(3);
  };
  const statusText = barStatus;
  const mapLabels = mapTexts;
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
    await t.idle();
    await frames();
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
    await until(() => document.querySelector(`${BAR} [data-fp=leg]`), "planner open (New leg on the bar)");
  };
  /**
   * Close the planner with its own calls, not a key press: Escape first closes a reach menu, and goes to whatever has
   * focus, so one Escape could leave the planner open for every later step (live 3-run, 2026-12-18: 101 steps).
   * Saves the path as Escape does. Escape itself is checked in its own steps.
   */
  const closePlanner = async () => {
    const legOnBar = () => document.querySelector(`${BAR} [data-fp=leg]`);
    if (isPlanning() || legOnBar()) {
      closeReachMenu();
      if (isPlanning()) await stopPlanning(true);
      await renderPanel();
      await until(() => !isPlanning() && !legOnBar(), () => `planner closed (no New leg on the bar); planning ${isPlanning()}, bar shows: ${barShows()}`);
    }
    await t.idle();
  };

  /** Each step starts on the fighter's turn with no leftovers. */
  // A planner that will not close is one fault; the steps after it are blocked, not failed (usedtp Logger t.reset).
  const cleanStep = (name, fn, { on = true } = {}) => t.step(name, async () => {
    if (!on) return;
    await t.reset(closePlanner);
    untarget();
    await clearEffects(ft);
    await clearEffects(gt);
    await fresh();
    await place(gt, 12, 8);
    await wipePlans();
    await selectToken(ft);
    try { await fn(); }
    finally {
      await t.reset(closePlanner);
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
    newest, cardWith, lastWith, left, pickUse, square, scene, until, whereLeft, messages, ids, newCard, dropEffects,
    useActivity, untarget, unplan, selectToken, press, pickCreature, shown, cardButton, dialog, clientOf, clickMap, waypoint, apply, key, shiftWheel,
    statusText, mapLabels, picker, pick, saved, wipePlans, plan, closePlanner, cleanStep, barStep, parkAlly, turnOrder, safeAdvance, ally: null
  };
  Object.assign(h, { waitIs, waitHas, cardSays, freshStep: (name, fn) => freshStep(t, { SQ, scene, combat, actors: game.actors }, name, fn) });

  // Somebody on the fighter's side, out of the way until a step needs it.
  const allyActor = await t.actor({
    name: "Test Ally", type: "npc",
    system: { attributes: { movement: { walk: 30 }, hp: { value: 9, max: 9 }, ac: { calc: "flat", flat: 5 } } },
    prototypeToken: { actorLink: true, disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY }
  });
  h.ally = await t.token(allyActor, { x: 13 * SQ, y: 0 });

  /* ---- The setup state. Every feature starts from it, so a feature can run alone (B80, 02-usedtp-logger "Test order"). ---- */
  t.fixDice(0.53);
  const copy = v => foundry.utils.deepClone(v ?? {});
  const cast = [ft, gt, h.ally].map(doc => ({
    doc, x: doc._source.x, y: doc._source.y, elevation: doc._source.elevation ?? 0, system: copy(doc.actor._source.system),
    items: new Set(Array.from(doc.actor.items, i => i.id)), itemNames: namesOf(doc.actor.items),
    effects: new Set(Array.from(doc.actor.effects, e => e.id)), effectNames: namesOf(doc.actor.effects)
  }));
  const setupTurn = combat.turn;
  const setupCounts = { tokens: scene.tokens.size, drawings: scene.drawings.size };
  const setupCombatants = new Set(Array.from(combat.combatants, c => c.id));
  const setupTokens = new Set(cast.map(s => s.doc.id));
  const flagsOff = async doc => {
    for (const key of Object.keys(doc?.flags?.[MODULE_ID] ?? {})) await doc.unsetFlag(MODULE_ID, key);
  };
  const removeAll = async (parent, type, ids) => { if (ids.length) await parent.deleteEmbeddedDocuments(type, ids); };

  /** Put the sandbox back as it was set up. */
  const resetSandbox = async () => {
    await closePlanner();
    await unplan();
    untarget();
    await t.removeMessages();
    // Whatever a feature added: combatants, creatures, walls.
    await removeAll(combat, "Combatant", Array.from(combat.combatants, c => c.id).filter(id => !setupCombatants.has(id)));
    await removeAll(scene, "Token", Array.from(scene.tokens, d => d.id).filter(id => !setupTokens.has(id)));
    await removeAll(scene, "Wall", Array.from(scene.walls, w => w.id));
    // Flags first: a mount, a drag or a block left on a token would refuse the move back.
    for (const s of cast) {
      await flagsOff(s.doc);
      await flagsOff(s.doc.actor);
      await removeAll(s.doc.actor, "Item", Array.from(s.doc.actor.items, i => i.id).filter(id => !s.items.has(id)));
      await dropEffects(s.doc.actor, e => !s.effects.has(e.id));
    }
    // Moved on the goblin's turn, so the fighter's movement is not used.
    await turnOf(gt);
    for (const s of cast) {
      const back = { x: s.x, y: s.y, elevation: s.elevation };
      if (Object.entries(back).some(([k, v]) => (s.doc._source[k] ?? 0) !== v)) await s.doc.update(back, { animate: false });
      await t.until(() => s.doc._source.x === s.x && s.doc._source.y === s.y && (s.doc._source.elevation ?? 0) === s.elevation, () => `${s.doc.name} back on its setup square`, { timeout: 10000 });
    }
    // The actor's own numbers (HP, Speeds) go back once it stands on its setup square.
    for (const s of cast) await s.doc.actor.update({ system: copy(s.system) }, { recursive: false, diff: false });
    // A creature that was in the air: dnd5e may still be setting or clearing Falling. Wait, then clear what it added.
    for (const s of cast) {
      await fallSettled(s.doc.actor);
      await dropEffects(s.doc.actor, e => !s.effects.has(e.id));
      await t.until(() => !s.doc.actor.statuses.has("falling"), () => `${s.doc.name} not Falling`, { timeout: 5000 });
    }
    await turnOf(ft);
    for (const s of cast) {
      await s.doc.clearMovementHistory?.();
      await savePlan(s.doc, []);
      await flagsOff(s.doc);
    }
    for (const c of combat.combatants) await flagsOff(c);
    await flagsOff(combat);
    t.fixDice(0.53);
    await selectToken(ft);
  };
  /** The fighter and the goblin are as set up. */
  const asSetUp = () => {
    for (const s of cast.slice(0, 2)) {
      const d = s.doc, hp = d.actor.system.attributes.hp;
      for (const [k, v] of [["x", s.x], ["y", s.y], ["elevation", s.elevation]]) t.equal(d._source[k] ?? 0, v, `${d.name} ${k}`);
      t.equal(hp.value, hp.max, `${d.name} HP at its maximum`);
      t.equal(namesOf(d.actor.effects), s.effectNames, `${d.name} effects`);
      t.equal(namesOf(d.actor.items), s.itemNames, `${d.name} items`);
      t.equal(getPlan(d), null, `${d.name} has no plan`);
    }
    t.equal(combat.turn, setupTurn, `combat on the setup turn; ${turnOrder()}`);
  };
  const resetStep = id => t.step(`${id}: reset puts back`, async () => {
    await resetSandbox();
    asSetUp();
  });
  /* ---- Nothing left behind (B85): each feature ends by putting the sandbox back; the runner then asks what differs. ---- */
  let resetFailed = null;
  const leave = async () => {
    try { await resetSandbox(); } catch (err) { resetFailed = err.message; }
  };
  t.afterFeature = async () => {
    const failed = resetFailed ? [`reset after the feature failed: ${resetFailed}`] : [];
    resetFailed = null;
    return [...failed, ...leftBehind({ cast, scene, setup: setupCounts })];
  };
  Object.assign(h, { reset: resetSandbox, asSetUp, resetStep, leave, setupCounts });

  /* ---- FP-12: every private Foundry and dnd5e member Flight Plan calls (compat.mjs) is here. Outside any feature, so every run checks. ---- */
  // asserts: compat.mjs privateApis and checkVersions
  for (const [name, present] of privateApis({ token: ft.object, tokenDoc: ft })) {
    await t.step(`private API present: ${name}`, async () => t.ok(present, `${name} is missing: sight or falling will misjudge until compat.mjs is updated`));
  }
  await t.step("Foundry and dnd5e are major versions compat.mjs was tested on", async () => t.ok(checkVersions(), `untested: Foundry ${game.release?.generation}, dnd5e ${game.system?.version}`));

  await t.feature("movement", async () => {
    await h.resetStep("movement");
    await t.step("reset really resets: both moved, hurt, with a new effect, item and plan, the fighter in the air", async () => {
      await turnOf(gt);
      // A Fly Speed, so 10 ft up is no fall (a fall card would clear the plan under test).
      await setSpeeds(fighter, { fly: 30 });
      await setSpeeds(goblin, { fly: 30 });
      await ft.update({ x: 4 * SQ, y: 4 * SQ, elevation: 10 }, { animate: false });
      await gt.update({ x: 8 * SQ, y: 6 * SQ, elevation: 5 }, { animate: false });
      await t.until(() => ft._source.x === 4 * SQ && ft._source.elevation === 10 && gt._source.x === 8 * SQ, "both moved");
      for (const actor of [fighter, goblin]) await fallSettled(actor);
      await fighter.toggleStatusEffect("prone", { active: true });
      await effectOn(goblin, { name: "Reset Probe Mark", img: "icons/svg/aura.svg" });
      for (const actor of [fighter, goblin]) {
        await actor.update({ "system.attributes.hp.value": actor.system.attributes.hp.max - 3 });
        await feat(actor, "Reset Probe");
      }
      await savePlan(ft, [{ waypoints: [east(6, 4)] }]);
      await savePlan(gt, [{ waypoints: [east(9, 6)] }]);
      for (const s of cast.slice(0, 2)) {
        const d = s.doc, hp = d.actor.system.attributes.hp;
        for (const [k, v] of [["x", s.x], ["y", s.y], ["elevation", s.elevation]]) t.ok((d._source[k] ?? 0) !== v, `${d.name} ${k} changed: ${d._source[k]}`);
        t.equal(hp.value, hp.max - 3, `${d.name} HP changed`);
        t.ok(namesOf(d.actor.effects) !== s.effectNames, `${d.name} effects changed: ${namesOf(d.actor.effects)}`);
        t.ok(namesOf(d.actor.items) !== s.itemNames, `${d.name} items changed: ${namesOf(d.actor.items)}`);
        t.ok(getPlan(d), `${d.name} has a plan`);
      }
      t.ok(combat.turn !== setupTurn, `turn changed: ${combat.turn}`);
      await h.reset();
      h.asSetUp();
    });
    await t.step("left behind: after a reset the check lists nothing", async () => {
      await h.reset();
      t.equal(JSON.stringify(await t.afterFeature("movement")), "[]", "differences after a reset");
    });
    await t.step("left behind: Prone and an extra token are listed, and nothing after a reset", async () => {
      await h.reset();
      try {
        await fighter.toggleStatusEffect("prone", { active: true });
        await t.token(goblin, { x: 0, y: 9 * SQ });
        const list = await t.afterFeature("movement");
        const text = list.join("; ");
        t.ok(list.some(d => d.startsWith("Test Fighter effects") && d.includes("Prone")), `Prone listed: ${text}`);
        t.ok(list.includes(`tokens ${h.setupCounts.tokens + 1} (setup ${h.setupCounts.tokens})`), `extra token listed: ${text}`);
      } finally { await h.reset(); }
      t.equal(JSON.stringify(await t.afterFeature("movement")), "[]", "differences after cleanup");
    });
    await pathSteps(t, h);
    await overrideSteps(t, h);
    await coreSteps(t, h);
    await ranOutCardStep(t, h);
    await diagonalSteps(t, h);
    await diagonalRowStep(t, h);
    await h.leave();
  });
  await t.feature("reactions", async () => {
    await h.resetStep("reactions");
    await reachSteps(t, h);
    await usedReactionStep(t, h);
    await blockSteps(t, h);
    await hideSteps(t, h);
    await strikeSteps(t, h);
    await darkSteps(t, h);
    await cunningActionStep(t, h);
    await avoidSteps(t, h);
    await hideUiSteps(t, h);
    await reactiveStrikeRuleStep(t, h);
    await h.leave();
  });
  await t.feature("bar", async () => {
    await h.resetStep("bar");
    await hideBarStep(t, h);
    await trackerButtonStep(t, h);
    await staySafeStep(t, h);
    await rollHelpStep(t, h);
    await statblockStep(t, h);
    await legendaryStep(t, h); await lightStep(t, h); await rageStep(t, h);
    await barDrawStep(t, h);
    await trackerMarkStep(t, h);
    await showSteps(t, h);
    // The same features through their buttons and windows (0.20.0), then the 0.14.0 to 0.19.0 ones through the map (0.21.0).
    await buttonSteps(t, h);
    await cardSteps(t, h);
    await plannerSteps(t, h);
    await layoutSteps(t, h);
    await approvalSteps(t, h);
    await goalSteps(t, h);
    await h.leave();
  });
  await t.feature("checks", async () => {
    await h.resetStep("checks");
    await checkCardSteps(t, h);
    await rollSteps(t, h);
    await h.leave();
  });
  await t.feature("spells", async () => {
    await h.resetStep("spells");
    await speedEffectSteps(t, h);
    await compelSteps(t, h);
    await spellSteps(t, h);
    await companionSteps(t, h);
    await spellUiSteps(t, h);
    await areaSteps(t, h);
    await classFeatureSteps(t, h);
    await h.leave();
  });
  await t.feature("holds", async () => {
    await h.resetStep("holds");
    await holdSteps(t, h);
    await escapeArtistStep(t, h);
    await h.leave();
  });
  await t.feature("jumps", async () => {
    await h.resetStep("jumps");
    await jumpSteps(t, h);
    await jumpUiSteps(t, h);
    await leapSteps(t, h);
    await h.leave();
  });
  // Monster Manual traits (0.68.0, 0.69.0). Not rare: a feature's new steps must run in the run after its release.
  await t.feature("mm", async () => {
    await h.resetStep("mm");
    await mmSteps(t, h);
    await h.leave();
  });
  // Magic items that cast area spells and attacking objects (0.76.0). Not rare: new steps run in the run after the release.
  await t.feature("items", async () => {
    await h.resetStep("items");
    await itemsSteps(t, h);
    await h.leave();
  });
  await t.feature("teleports", async () => {
    await h.resetStep("teleports");
    await teleportSteps(t, h);
    await teleportUiSteps(t, h);
    await bookMoveSteps(t, h);
    await h.leave();
  });
  await t.feature("walls", async () => {
    await h.resetStep("walls");
    await wallSteps(t, h);
    await wallUiSteps(t, h);
    await h.leave();
  });
  await t.feature("mounts", async () => {
    await h.resetStep("mounts");
    await mountSteps(t, h);
    await mountUiSteps(t, h);
    await h.leave();
  });

  /* B104: the step helpers themselves, on the real world. Outside any feature, so every live run has them. */
  const probe = {};
  await h.freshStep("fresh creatures: one is made for the step, joins the combat, and the waits read what they assert", async make => {
    // asserts: scripts/selftest.mjs:180 (combatant made), :139 (waitIs), :160 (cardSays), :151 (waitHas)
    probe.counts = [scene.tokens.size, combat.combatants.size].join();
    const token = await make({ name: "Fresh Probe", type: "npc", at: [6, 1], system: { attributes: { hp: { value: 5, max: 5 } } } });
    probe.ids = { actor: token.actorId, token: token.id };
    t.equal(combat.combatants.filter(c => c.tokenId === token.id).length, 1, "one combatant for it");
    await token.update({ x: 7 * SQ }, { animate: false });
    await h.waitIs(t, "Fresh Probe position", () => `${token._source.x},${token._source.y}`, `${7 * SQ},${SQ}`);
    const before = ids();
    await ChatMessage.create({ content: "<p>Fresh Probe waits</p>", speaker: { alias: "Fresh Probe", actor: token.actorId, scene: scene.id } });
    const said = await h.cardSays(t, before, m => m.speaker?.actor === token.actorId, ["Fresh Probe waits"]);
    await said.update({ content: "<p>Fresh Probe moved on</p>" });
    await h.waitHas(t, "Fresh Probe card", () => said.content, ["moved on"]);
  });
  await t.step("fresh creatures: gone after their step, the shared creatures stay", async () => {
    // asserts: scripts/selftest.mjs:183 (freshStep removes combatants, tokens, actors)
    t.ok(probe.ids, "the step before made a creature");
    t.ok(!game.actors.has(probe.ids.actor), `actor ${probe.ids.actor} removed`);
    t.ok(!scene.tokens.has(probe.ids.token), `token ${probe.ids.token} removed`);
    t.equal([scene.tokens.size, combat.combatants.size].join(), probe.counts, "tokens and combatants as before it");
    t.ok(game.actors.has(fighter.id) && scene.tokens.has(ft.id), "the fighter is still there");
  });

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
      // asserts: today's log folder holds a .json file after one entry is recorded and flushed
      // (upload: scripts/movement-log.mjs:119). Records its own entry: a run of only some steps may have moved nothing since the page loaded.
      record("selftest.log", {});
      await flush();
      const day = new Date().toISOString().slice(0, 10);
      const FP = foundry.applications.apps.FilePicker.implementation;
      const res = await FP.browse("data", `modules/${MODULE_ID}/storage/logs/${day}`);
      t.ok(res.files.some(f => f.endsWith(".json")), "a .json batch file exists");
    });
  }

  // Test Bench scenarios (0.22.0, rebuilt B41): every setup builds, and every step's prepare drives the bar to what the
  // GM is asked to look at; its check confirms it (prepare drives, the GM judges: M18). Last: each makes its own scene.
  await t.feature("scenarios", async () => {
    const helpers = { t, control: token => token.object?.control({ releaseOthers: true }) };
    for (const scenario of scenarios) {
      await t.step(`Scenario builds: ${scenario.title}`, async () => {
        const before = [];
        let at = "settings";
        let data = null;
        let failed = false;
        let cleanup = null;
        try {
          for (const s of scenario.settings ?? []) {
            before.push([s.key, game.settings.get(MODULE_ID, s.key)]);
            await game.settings.set(MODULE_ID, s.key, s.value);
          }
          at = "setup";
          data = await scenario.setup(t);
          for (const step of scenario.steps) {
            at = `${step.id} prepare`;
            await step.prepare(data, helpers);
            at = `${step.id} check`;
            const r = await step.check(data, helpers);
            t.ok(r?.ok === true, `${scenario.id}/${step.id}: what the GM looks at is on screen after prepare: ${JSON.stringify(r)}`);
          }
        } catch (err) {
          failed = true;
          throw new Error(`${scenario.id}/${at}: ${err.message} (bar shows: ${barShows()}; status "${barStatus()}")`);
        } finally {
          // Windows, planner and paused runs (this build's and, in a dry run, the installed one's). Settings are restored
          // even when this fails; its error is reported only when the step itself did not fail.
          try { await endScenario(data, t); } catch (err) { cleanup = err; }
          for (const [key, value] of before.reverse()) await game.settings.set(MODULE_ID, key, value);
        }
        if (cleanup && !failed) throw new Error(`${scenario.id}: end of scenario: ${cleanup.message}`);
      });
    }
  });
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
  // Only this branch copy acts while the dry run runs: the installed copy's writing hooks stand down (0.69.3).
  const stopActing = startDryRun();
  registerFeatureSettings();
  registerFeatureHooks();
  registerFeatureButtons();
  registerHouseRules();
  registerCompanionHooks();
  // B97: the area hooks are the branch's own, so a dry run casts and counts areas with this build.
  registerAreaHooks();
  // 0.24.0 (17b): the route approval setting, route cards, and the request cards Waiting for you answers through.
  registerApprovalSetting();
  registerReadySettings();
  registerApprovalButtons();
  registerRequestButtons();
  registerTurnHooks(() => renderPanel());
  registerCoachHooks(() => renderPanel());
  registerCreatureSettings();
  registerCreatureHooks();
  // main.mjs registers these itself; without them the branch never sees an activity used (B47 Patient Defense).
  Hooks.on("dnd5e.postUseActivity", (...args) => log().guard("dnd5e.postUseActivity", () => onActivityUsed(...args)));
  // 0.76.0: the object hooks and messages are main.mjs's; without them a dry run judged no attack at an object.
  registerObjectHooks();
  const objectMessages = { objectAttack: onObjectAttack, objectDamage: onObjectDamage };
  setLocalHandler(async msg => (await onFeatureMessage(msg)) || (msg?.type === "disengage" ? onDisengage(msg) : msg?.type === "traits" ? onTraits(msg)
    : Object.hasOwn(objectMessages, msg?.type) ? objectMessages[msg.type](msg) : false));
  return { suite, title: "Flight Plan", cleanup: () => { stopActing(); delete globalThis.flightPlanDryRun; } };
}

/**
 * Start a token's turn in the sandbox combat. 0.75.4: the tracker is put back on the sandbox combat (view) before the
 * wait, also when no turn passes. Run alone (one-step dry run), the familiar sight step found it already the fighter's
 * turn, so view() never ran, and the tracker showed the world's own combat: "timed out waiting for Test Fighter's turn".
 */
export function turnStarter({ t, combat, view }) {
  return async token => {
    let advanced = false;
    for (let i = 0; i < combat.turns.length && combat.combatant?.tokenId !== token.id; i++) { await combat.nextTurn(); view(); advanced = true; }
    view();
    await t.until(() => game.combat?.combatant?.tokenId === token.id, () => `${token.name}'s turn`);
    // The turn start clears the movement history a moment later: a move sent before that can run out of movement.
    if (advanced) await t.until(() => usedThisTurn(token) === 0, () => `${token.name}'s movement is back at its turn start`);
  };
}
