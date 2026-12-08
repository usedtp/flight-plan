/**
 * Point-and-click planner.
 * A click sets the end square of the leg; a click elsewhere moves it; clicking it again or Set waypoint locks it
 * (05b 18.10). Right-click undoes, New leg starts the next move, Apply saves.
 * Shows the running cost at every point against the movement left, and where a wall stops the path.
 * Shift+wheel or [ and ] set the height of the end square, else of the next point. The bar picks how the creature moves.
 */
import { familiarSightMode, sightTargets, writeLook } from "./familiar-sight.mjs";
import { SEE_THROUGH_STEP } from "./familiar-sight-core.mjs";
import { log } from "./diag.mjs";
import { MODULE_ID, record } from "./movement-log.mjs";
import { activeCombat, keep, remainingFor, speeds, tokenSpeed } from "./tokens.mjs";
import { floorAt, pricePlan } from "./pricing.mjs";
import { getPlan, legStart, savePlan } from "./plan.mjs";
import { getOverride } from "./override.mjs";
import { getProposal, plansAsProposal, saveProposal } from "./proposals.mjs";
import { watchersAt } from "./hide.mjs";
import { openWallWindow } from "./walls.mjs";
import { jumpingOn, limitFor } from "./jump.mjs";
import { accepts, askMount, mountOf, ridersOf, rideable } from "./mounts.mjs";
import { eligible, freeSpot, landingOk, teleportOn, teleportsOf } from "./teleport.mjs";
import { avoidFor, pathOAs } from "./avoid.mjs";
import { warningText } from "./avoid-core.mjs";
import { litGoal, modeOf, ruleNow } from "./goal-core.mjs";
import { litSquares, plannerConstrain, targetsFor, usesFor } from "./goals.mjs";
import { goalById, level3, readyAllowed, RETREAT_TOGGLES, retreatChoice, WHEN_DEFAULT } from "./goal-tree.mjs";
import { readyFrom } from "./ready-core.mjs";
import { castReadied } from "./extra.mjs";
import { countUse } from "./most-used.mjs";
import { aoeInfo, aoePick, drawArea, freshAoe } from "./aoe.mjs";
import { summaryFor } from "./goal-scene.mjs";
import { dragChange, freshHinder, hinderInfo, hinderLit, isHinder } from "./hinder.mjs";
import { assistInfo, assistLit, freshAssist, isAssist } from "./help.mjs";
import { awayInfo, awayLit, freshAway, isAway } from "./away.mjs";
import { exploreInfo, exploreLit, freshExplore, isExplore } from "./explore.mjs";
import { requestDrag } from "./grapple.mjs";
import { enemyAt, menuLayout, reachRings, setReachPick, thoughtReach } from "./reach.mjs";

/** The planning session, or null. */
export let session = null;
let gfx = null;
let labels = null;
let reachLayer = null; // the reach rings (05a 17j), its own drawing "flight-plan-reach"
let downAt = null;
const listeners = [];

const OK = 0x3fbf5f;     // within movement left
const OVER = 0xd9534f;   // beyond movement left, or blocked
const AMBER = 0xf0ad4e;  // allowed, but against a suggestion or using too little
const LIT = 0x5bc0de;    // a square that serves the goal (17i), no colour rule

export const MOVE_ACTIONS = { walk: "Walk", fly: "Fly", climb: "Climb", swim: "Swim", burrow: "Burrow", crawl: "Crawl", jump: "Jump" };
export const JUMPS = { long: "Long Jump", high: "High Jump" };

export function isPlanning(tokenDoc) {
  return !!session && (!tokenDoc || session.tokenDoc.id === tokenDoc.id);
}

/** Start planning for a token, continuing any saved plan. */
export function startPlanning(tokenDoc, onChange) {
  stopPlanning(false);
  const asProposal = plansAsProposal(tokenDoc);
  const saved = asProposal ? getProposal(tokenDoc) : getPlan(tokenDoc);
  session = {
    tokenDoc,
    asProposal,
    onChange,
    legs: saved ? foundry.utils.deepClone(saved.legs) : [],
    current: saved ? saved.legs.length - 1 : 0,
    preview: null,
    action: null,      // null: walk, or fly when the point is in the air
    jump: null,        // "long" or "high" while action is jump
    teleport: null,    // {id, range} while the next point is a teleport
    picking: null,     // passengers still to place: {point, queue:[id]}
    elevation: null,   // height of the next point; null: same as the last one
    pending: null,     // Drop prone or Stand up before the leg's first point
    avoid: saved?.avoid ?? null, // Avoid row pick (17g.3): {id, label, cost, kind}
    note: saved?.note ?? "",       // "Something else...": a note for the GM (17g.1)
    goal: null,        // goal id (17i), set by the bar's goal buttons
    choice: null,      // level 2 of the goal tree (05b 18.0)
    pick: { use: null, target: null, dash: false, card: null }, // 17i: weapon or spell id, target token id, Dash planned; level 3 card
    aoe: freshAoe(),   // the AoE steps' picks (05b 18.2)
    area: null,        // what the AoE steps show now (aoe.mjs aoeInfo), or null
    hinder: freshHinder(), // the Grapple and Shove picks (05b 18.3); who is pick.target
    away: freshAway(),     // the spot picked for a Get away or Stay safe goal (05b 18.5)
    explore: freshExplore(), // who and which spot, for Search, Study, Utilize and Influence (05b 18.6)
    held: null,        // what those steps show now (hinder.mjs hinderInfo), or null
    assist: freshAssist(), // the Help, Protect and Summon picks (05b 18.4); the ally is pick.target
    aid: null,         // what those steps show now (help.mjs assistInfo), or null
    when: WHEN_DEFAULT, // 05 23.1: Now or Ready
    trigger: null,      // {type: "reach"|"text", text}
    sightCache: null,  // the Targets card rows for the open spell (05d 20.3): {key, info}
    lit: null,         // lit squares for the goal, or null when the goal lights none or is not picked yet
    litKey: ""         // what the lit squares were computed for (recomputed only when it changes)
  };
  if (!session.legs.length) session.legs.push({ waypoints: [] });
  session.current = session.legs.length - 1;
  // Listen on window in the capture phase, before Foundry's canvas handlers see the click.
  const view = canvas.app.view;
  const onBoard = fn => ev => { if (ev.target === view) fn(ev); };
  const on = (type, fn) => { const h = onBoard(fn); window.addEventListener(type, h, true); listeners.push([type, h]); };
  on("pointerdown", ev => log().guard("planner.down", () => {
    // Mac: Ctrl+click is a right-click. Trackpad two-finger tap arrives as button 2.
    const remove = ev.button === 2 || (ev.button === 0 && ev.ctrlKey && isMac());
    downAt = { x: ev.clientX, y: ev.clientY, button: remove ? 2 : ev.button, pointerType: ev.pointerType };
    if (ev.button === 0) { ev.stopPropagation(); ev.preventDefault(); } // left click or tap: ours. Right drag still pans.
  }));
  on("pointerup", ev => log().guard("planner.up", () => onPointerUp(ev)));
  on("contextmenu", ev => { ev.preventDefault(); ev.stopPropagation(); });
  // Shift + wheel: height. Taken before Foundry rotates the token with it. A Mac sends it sideways.
  let turned = 0;
  const wheel = ev => {
    if (!session || !ev.shiftKey || ev.target !== view) return;
    ev.preventDefault(); ev.stopPropagation();
    turned += ev.deltaY || ev.deltaX;
    if (Math.abs(turned) < 40) return;
    const step = turned < 0 ? 1 : -1;
    turned = 0;
    try { changeElevation(step * canvas.grid.distance); } catch (err) { log().error("planner.wheel", err); }
  };
  window.addEventListener("wheel", wheel, { capture: true, passive: false });
  listeners.push(["wheel", wheel]);
  document.addEventListener("keydown", onKey, true);
  canvas.app.view.style.cursor = "crosshair";
  record("planner.start", { token: tokenDoc.uuid, legs: session.legs.length });
  redraw();
  onChange?.();
}

/** End planning. save=true keeps the plan on the token. */
export async function stopPlanning(save = true, { applied = false } = {}) {
  if (!session) return;
  const s = session;
  if (save) s.legs.forEach(lock);
  const drag = save && !s.asProposal ? dragChange(s.goal, s.pick.target, s.hinder, s.held) : null;
  const look = save && !s.asProposal && !!lookRow(s);
  // 05 23.2: Apply with Ready picked. Without a trigger the planner stays open.
  const hold = applied && s.goal && isReady(s) ? readyPlan(s) : null;
  if (hold?.why) return ui.notifications.warn(`Flight Plan: ${hold.why}`);
  session = null;
  const view = canvas.app?.view;
  for (const [type, fn] of listeners.splice(0)) window.removeEventListener(type, fn, true);
  document.removeEventListener("keydown", onKey, true);
  if (view) view.style.cursor = "";
  gfx?.clear(); labels?.removeChildren().forEach(c => c.destroy());
  if (reachLayer && !reachLayer.destroyed) { reachLayer.removeChildren().forEach(c => c.destroy()); reachLayer.fpLabels = []; }
  if (save) {
    if (s.asProposal) await saveProposal(s.tokenDoc, s.legs, "draft", { avoid: s.avoid, note: s.note });
    else await savePlan(s.tokenDoc, s.legs, { avoid: s.avoid, note: s.note, goal: goalWords(s) });
    if (drag) requestDrag(s.tokenDoc, drag);
    // 18.11: only Apply (the button or Enter) is a use; Esc and switching creature save without counting.
    if (applied && !s.asProposal) await countUse(s.tokenDoc.actor, s.goal, activeCombat());
    if (look) await writeLook(s.tokenDoc);
    if (hold?.ready) await castReadied(s.tokenDoc, hold.ready);
    record("planner.save", { token: s.tokenDoc.uuid, legs: s.legs.map(l => l.waypoints.length) });
  }
  s.onChange?.();
}

/* ---- The end square (05b 18.10): the leg's last point while it is open. ---- */

/** The end square of the current leg, or null. */
export function endSquare() {
  const last = session?.legs[session.current].waypoints.at(-1);
  return last?.open ? last : null;
}

/** The leg's points without the end square and the corner that goes with it: the last of these is locked. */
function lockedPoints(leg) {
  const w = leg.waypoints;
  if (!w.at(-1)?.open) return w;
  let end = w.length - 1;
  while (end > 0 && w[end - 1].corner) end--;
  return w.slice(0, end);
}

/** Lock a leg's end square, with its corner. */
function lock(leg) {
  const end = leg.waypoints.at(-1);
  if (!end?.open) return;
  delete end.open;
  for (let i = leg.waypoints.length - 2; i >= 0 && leg.waypoints[i].corner; i--) delete leg.waypoints[i].corner;
}

/** Set waypoint: the next click sets a new end square that goes on from this one. */
export function setPoint() {
  if (!endSquare()) return;
  lock(session.legs[session.current]);
  session.elevation = null;
  redraw(); session.onChange?.();
}

/** Undo: the end square; with none, the last locked waypoint; with an empty leg, that leg. */
export function undoPoint() {
  if (!session) return;
  session.picking = null;
  const leg = session.legs[session.current];
  if (endSquare()) leg.waypoints.length = lockedPoints(leg).length;
  else if (leg.waypoints.length) leg.waypoints.pop();
  else if (session.legs.length > 1) { session.legs.pop(); session.current = session.legs.length - 1; }
  redraw(); session.onChange?.();
}

/** The height the next click gives: the end square keeps its own, unless the kind of jump changed since it was set. */
export function nextElevation() {
  if (!session) return 0;
  if (session.elevation !== null) return session.elevation;
  const t = session.tokenDoc;
  const placed = lockedPoints(session.legs[session.current]);
  const prev = placed.at(-1) ?? legStart(t, session.legs, session.current);
  const base = prev.elevation ?? t._source?.elevation ?? 0;
  const end = endSquare();
  if (end && (end.fpJump ?? null) === session.jump) return end.elevation ?? base;
  return session.jump === "high" ? base + highJumpHeight(t, { waypoints: placed }, prev) : base;
}

/** How high the next High Jump goes, with the running start the leg gives it so far. */
function highJumpHeight(t, leg, prev) {
  if (!jumpingOn()) return 0;
  try {
    const probe = { x: prev.x, y: prev.y, elevation: (prev.elevation ?? 0) + 1, action: "jump", fpJump: "high" };
    const from = session.current === 0 ? t : startingAt(t, legStart(t, session.legs, session.current), session.legs, session.current);
    const priced = pricePlan(from, [...leg.waypoints, probe], { current: session.current === 0 });
    return Math.floor(priced.jumps.at(-1)?.limit ?? 0);
  } catch (err) {
    log().warn("planner: could not work out the jump height", { message: err.message });
    return Math.floor(limitFor(t, "high", false));
  }
}

export function changeElevation(feet) {
  if (!session) return;
  const end = endSquare();
  // A High Jump is set to the foot.
  const step = (end ? end.fpJump : session.jump) === "high" ? Math.sign(feet) : feet;
  if (end) {
    const t = session.tokenDoc;
    end.elevation = (end.elevation ?? t._source?.elevation ?? 0) + step;
    // Walking becomes flying in the air and back; a jump, climb, swim or teleport stays what it is.
    if (["walk", "fly"].includes(end.action)) end.action = actionFor(t, end);
    const w = session.legs[session.current].waypoints;
    for (let i = w.length - 2; i >= 0 && w[i].corner; i--) Object.assign(w[i], { elevation: end.elevation, action: end.action });
    session.elevation = null;
  } else session.elevation = nextElevation() + step;
  redraw(); session.onChange?.();
}

export function setAction(action) {
  if (!session) return;
  const jump = { longjump: "long", highjump: "high" }[action] ?? null;
  session.jump = jump;
  const trait = String(action).startsWith("tp:") ? teleportsOf(session.tokenDoc).find(t => t.id === action.slice(3)) : null;
  session.teleport = trait ? { id: trait.id, name: trait.name, range: trait.range } : null;
  session.action = trait ? "blink" : jump ? "jump" : MOVE_ACTIONS[action] ? action : null;
  session.elevation = null;
  // The teleport range circle is drawn from the picker, before any point is clicked.
  redraw();
  session.onChange?.();
}

/** Walk, or fly when the point is above the floor and the creature has a Fly Speed. */
function actionFor(t, position) {
  if (session.action) return session.action;
  const airborne = position.elevation > floorAt(t, { ...t._source, ...position });
  return airborne && Number(speeds(t.actor).fly) > 0 ? "fly" : "walk";
}

/**
 * The How row (17g.1): only what this creature has. [value, label, why it is off or null].
 * Walk (or fly when the point is in the air), Climb and Swim always; Fly and Burrow with a Speed; jumps;
 * each teleport by name and range; "Something else..." sends a note to the GM.
 */
export function howChoices(t, { jumping = false, noJump = null } = {}) {
  const sp = speeds(t.actor);
  const out = [["", "Walk", null], ["climb", "Climb", null], ["swim", "Swim", null]];
  for (const a of ["fly", "burrow"]) if (Number(sp[a]) > 0) out.push([a, MOVE_ACTIONS[a], null]);
  if (jumping) for (const [j, name] of Object.entries(JUMPS)) out.push([`${j}jump`, name, noJump || null]);
  else out.push(["jump", MOVE_ACTIONS.jump, null]);
  for (const [value, text] of teleportChoices(t)) out.push([value, text.replace(/^Teleport: /, ""), null]);
  out.push(["other", "Something else...", null]);
  return out;
}

/** The How value picked now, as howChoices names it. */
export function howNow() {
  if (!session) return "";
  return session.jump ? `${session.jump}jump` : session.teleport ? `tp:${session.teleport.id}` : session.action ?? "";
}

/** Avoid row (17g.3): pick or unpick a way to avoid. A teleport or Flyby sets how the next points are travelled. */
export function setAvoid(id) {
  if (!session) return;
  const option = avoidFor(session.tokenDoc).find(a => a.id === id);
  if (!option) return;
  if (option.kind === "teleport") return setAction(option.how);
  if (option.kind === "fly") return setAction("fly");
  session.avoid = session.avoid?.id === id ? null : option;
  record("planner.avoid", { token: session.tokenDoc.uuid, avoid: session.avoid?.id ?? null });
  redraw(); session.onChange?.();
}

/** "Something else...": the note the GM reads with the route. Empty removes it. */
export function setNote(text) {
  if (!session) return;
  session.note = String(text ?? "").trim();
  session.onChange?.();
}

export async function openNote() {
  if (!session) return;
  const s = session;
  const text = await foundry.applications.api.DialogV2.prompt({
    window: { title: "Something else" },
    content: `<div class="fp-form"><p>Tell the GM how you move (for example: swing on the chandelier). It goes with your route.</p><input type="text" name="note" value="${foundry.utils.escapeHTML(s.note ?? "")}"></div>`,
    ok: { label: "Save", callback: (event, button) => button.form.elements.note.value },
    rejectClose: false
  });
  if (text === null || text === undefined || session !== s) return;
  setNote(text);
}

/* ---- 17i goals with lit squares (0.26.0) ---- */

/** Start a goal on the open planner. Picks from an earlier goal are dropped. */
export function setGoal(id) {
  if (!session) return;
  session.goal = id ?? null;
  session.choice = null; // level 2 (05b 18.0)
  session.aoe = freshAoe();
  session.hinder = freshHinder();
  session.assist = freshAssist();
  session.away = freshAway();
  session.explore = freshExplore();
  session.when = WHEN_DEFAULT; session.trigger = null;
  session.pick = { use: null, target: null, dash: false, card: null }; // card: the level 3 spell or item picked (B60 builds on it)
  const uses = litGoal(id)?.use ? usesFor(session.tokenDoc, id) : [];
  if (uses.length === 1) session.pick.use = uses[0].id;
  session.litKey = "";
  // 05b 18.7: Disengage, Dash and the Fey steed's Teleport are goals of their own: they set how the path is travelled.
  const how = { disengage: "disengageMove", dash: "dash", teleport: "teleport" }[session.goal];
  if (how) applyHow(session.goal, how);
  record("planner.goal", { token: session.tokenDoc.uuid, goal: session.goal });
  redraw(); session.onChange?.();
}

/** With row: the weapon or spell. Target row: the creature. Dash: lit squares within movement plus a Dash. */
export function setGoalUse(id) { return pickGoal({ use: session?.pick.use === id ? null : id }); }
export function setGoalTarget(id) { return pickGoal({ target: session?.pick.target === id ? null : id }); }
export function toggleGoalDash() { return pickGoal({ dash: !session?.pick.dash }); }
/** Level 2 (Single target, Multiple target, AoE, ...): one picked; a new one drops the level 3 pick. */
export function setGoalChoice(id) {
  if (!session) return;
  if (session.goal === "retreat" && RETREAT_TOGGLES.includes(id)) {
    const on = { disengage: ["disengageMove", "disengageDash"].includes(session.choice), dash: ["dash", "disengageDash"].includes(session.choice) };
    const key = id === "dash" ? "dash" : "disengage";
    on[key] = !on[key];
    return chooseGoal(retreatChoice(on));
  }
  return chooseGoal(session.choice === id ? null : id);
}
/** The fold line: the goal again from level 2, everything below it cleared (05 22.7). */
export function reopenGoal() {
  if (!session?.goal) return;
  chooseGoal(null);
}
function chooseGoal(id) {
  session.choice = id;
  session.pick.card = null;
  session.when = WHEN_DEFAULT; session.trigger = null;
  if (isHinder(session.goal) || isAssist(session.goal)) session.pick.target = null;
  if (id === null) session.pick.target = null;
  if (session.goal === "protect") session.pick.target = session.choice; // the ally is the level 2 choice
  if (SPELL_GOALS.includes(session.goal)) session.pick.target = null;
  session.assist = freshAssist();
  session.aoe = freshAoe();
  session.hinder = freshHinder();
  session.away = freshAway();
  session.explore = freshExplore();
  if (isHow(session.goal)) applyHow(session.goal, session.choice);
  record("planner.goalChoice", { token: session.tokenDoc.uuid, goal: session.goal, choice: session.choice });
  redraw(); session.onChange?.();
}
/** Goals whose level 2 is a how (05b 18.5): it sets how the next points are travelled. */
const isHow = goal => goal === "movement" || goal === "hazard" || goal === "retreat" || goal === "sneakAway";
function applyHow(goal, how) {
  const move = { walk: "", climb: "climb", swim: "swim", crawl: "crawl", longjump: "longjump", highjump: "highjump", fly: "fly", burrow: "burrow" };
  const trait = how === "teleport" ? teleportsOf(session.tokenDoc)[0] : null;
  const action = trait ? `tp:${trait.id}` : move[how] ?? "";
  session.jump = { longjump: "long", highjump: "high" }[action] ?? null;
  session.teleport = trait ? { id: trait.id, name: trait.name, range: trait.range } : null;
  session.action = trait ? "blink" : session.jump ? "jump" : MOVE_ACTIONS[action] ? action : null;
  session.elevation = null;
  session.pick.dash = how === "dash" || how === "disengageDash";
  const disengage = ["disengageMove", "disengageDash", "both", "disengage"].includes(how);
  session.avoid = disengage ? avoidFor(session.tokenDoc).find(a => a.id === "disengage") ?? null : null;
}
/** A press on a spot or button of a Get away or Stay safe goal. */
export function setAway(spot) {
  if (!session) return;
  session.away.spot = Number(spot);
  record("planner.away", { token: session.tokenDoc.uuid, goal: session.goal, spot: session.away.spot });
  redraw(); session.onChange?.();
}
/** A press on a creature or spot of Search, Study, Utilize or Influence (05b 18.6). */
export function setExplore(kind, value) {
  if (!session) return;
  if (kind === "who") session.explore = freshExplore();
  session.explore[kind] = kind === "spot" ? Number(value) : value;
  record("planner.explore", { token: session.tokenDoc.uuid, goal: session.goal, kind, value });
  redraw(); session.onChange?.();
}
/** Level 3 card (a spell or item): one picked. */
export function setGoalCard(name) {
  if (!session) return;
  session.when = WHEN_DEFAULT; session.trigger = null;
  session.explore = freshExplore();
  session.aoe = freshAoe();
  session.assist = freshAssist();
  if (SPELL_GOALS.includes(session.goal)) session.pick.target = null;
  return pickGoal({ card: session.pick.card === name ? null : name });
}
/** 05 23.1: the When card and its Trigger card. */
export function setWhen(id) {
  if (!session) return;
  session.when = id;
  session.trigger = null;
  record("planner.when", { token: session.tokenDoc.uuid, when: id });
  redraw(); session.onChange?.();
}
export function setTrigger(type) {
  if (!session) return;
  session.trigger = { type, text: session.trigger?.text ?? "" };
  record("planner.trigger", { token: session.tokenDoc.uuid, type });
  redraw(); session.onChange?.();
}
/** Typing: no redraw, so the box keeps the focus. */
export function setTriggerText(text) {
  if (session) session.trigger = { type: "text", text: String(text ?? "").slice(0, 120) };
}
const isReady = s => s.when === "ready" && !s.asProposal && !!summaryFor(s.tokenDoc).canReady;
/** What Apply would ready, or null with the reason it cannot yet. */
function readyPlan(s) {
  const trigger = s.trigger?.type === "reach" ? { type: "reach" }
    : s.trigger?.type === "text" && s.trigger.text.trim() ? { type: "text", text: s.trigger.text.trim() } : null;
  if (!trigger) return { why: "name the trigger." };
  const actor = s.tokenDoc.actor;
  const weapon = s.goal === "attack" && s.pick.use ? actor.items.get(s.pick.use) : null;
  const item = weapon ?? (s.pick.card ? actor.items.find(i => i.name === s.pick.card) : null);
  const waypoints = s.legs.find(l => l.waypoints.length)?.waypoints ?? [];
  if (s.goal === "movement" && !waypoints.length) return { why: "plan the path first." };
  const row = s.pick.card ? level3(s.goal, s.choice, summaryFor(s.tokenDoc)).find(r => r.name === s.pick.card) : null;
  if (!readyAllowed(s.goal, row)) return { why: "that does not use your Action." };
  return { ready: readyFrom({ goal: s.goal, choice: s.choice, weapon: weapon?.name ?? null, card: s.pick.card, use: item?.uuid ?? null, trigger, waypoints }) };
}

/** A press in the AoE card (05b 18.2). */
export function setAoe(kind, value) {
  if (!session) return;
  aoePick(session.aoe, kind, value);
  record("planner.aoe", { token: session.tokenDoc.uuid, kind, value: value ?? null });
  redraw(); session.onChange?.();
}
/** A press in the Grapple or Shove cards (05b 18.3): who, after, spot. */
export function setHinder(kind, value) {
  if (!session) return;
  if (kind === "who") { session.hinder = freshHinder(); return pickGoal({ target: value }); }
  session.hinder[kind] = kind === "spot" ? Number(value) : value;
  if (kind === "after") session.hinder.spot = null;
  record("planner.hinder", { token: session.tokenDoc.uuid, kind, value });
  redraw(); session.onChange?.();
}
/** A press in the Help, Protect or Summon cards (05b 18.4): ally, enemy, spot. */
export function setAssist(kind, value) {
  if (!session) return;
  if (kind === "ally") { session.assist = freshAssist(); return pickGoal({ target: value }); }
  session.assist[kind] = kind === "spot" ? Number(value) : value;
  if (kind === "enemy") session.assist.spot = null;
  record("planner.assist", { token: session.tokenDoc.uuid, kind, value });
  redraw(); session.onChange?.();
}
function pickGoal(change) {
  if (!session) return;
  Object.assign(session.pick, change);
  record("planner.goalPick", { token: session.tokenDoc.uuid, goal: session.goal, ...session.pick });
  redraw(); session.onChange?.();
}

/** What the bar shows for the goal: its rows' choices, the picks and the lit squares. */
export function goalState() {
  if (!session?.goal) return null;
  const t = session.tokenDoc;
  const rule = ruleNow(session.goal);
  const use = rule?.use ? usesFor(t, session.goal).find(u => u.id === session.pick.use) ?? null : null;
  return {
    id: session.goal, rule, choice: session.choice ?? null, mode: modeOf(session.goal, use),
    uses: rule?.use ? usesFor(t, session.goal) : [],
    targets: rule?.target ? targetsFor(t, session.goal) : [],
    pick: { ...session.pick },
    when: session.when,
    proposal: session.asProposal,
    trigger: session.trigger,
    flank: !!session.lit?.some(s => s.flank),
    area: session.area,
    hinder: session.held,
    assist: session.aid,
    away: session.out,
    explore: session.found,
    sight: sightNow(t),
    lit: session.lit
  };
}

/* ---- 05d section 20 (B72): the Targets card for Single and Multiple target spells ---- */

const SPELL_GOALS = ["spellDamage", "control", "debuff", "buff", "healing"];
/** A press on a creature in the Targets card. */
export function setSight(id) {
  if (!session) return;
  pickGoal({ target: session.pick.target === id ? null : id });
}
/** Where the caster casts from: the plan's last point, else where it stands. */
function castFrom(s) {
  const end = s.legs.at(-1)?.waypoints.at(-1);
  return end ? { x: end.x, y: end.y, elevation: end.elevation ?? s.tokenDoc._source.elevation ?? 0 } : null;
}
/** The Targets card for the picked spell: {spell, rows, picked}, or null when this goal has none. */
function sightNow(t, s = session) {
  if (!s || !SPELL_GOALS.includes(s.goal) || !["single", "multiple"].includes(s.choice) || !s.pick.card) return null;
  const spell = summaryFor(t).spells.find(x => x.name === s.pick.card);
  if (!spell) return null;
  const from = castFrom(s);
  const key = [s.goal, s.choice, spell.name, from?.x, from?.y, t._source.x, t._source.y, activeCombat(t.parent)?.turn, familiarSightMode()].join("|");
  if (s.sightCache?.key !== key) {
    let rows = [];
    try { rows = sightTargets(t, spell, { goal: s.goal, from }); } catch (err) { log().error("planner: the Targets card failed", err, { spell: spell.name }); }
    s.sightCache = { key, info: { spell: spell.name, rows, picked: s.pick.target } };
  }
  return { ...s.sightCache.info, picked: s.pick.target };
}
/** The picked target's row when it is seen only through the familiar, else null. */
const lookRow = s => { const info = sightNow(s.tokenDoc, s); return info?.rows.find(r => r.id === s.pick.target && r.via === "familiar") ?? null; };

/** The goal as saved with the plan: names, so the GM reads it in words. */
function goalWords(s) {
  if (!s.goal) return undefined;
  const g = goalById(s.goal);
  const use = s.pick.use ? usesFor(s.tokenDoc, s.goal).find(u => u.id === s.pick.use)?.name ?? null : s.choice === "aoe" ? s.pick.card ?? null : null;
  const target = s.pick.target ? s.tokenDoc.parent?.tokens.get(s.pick.target)?.name ?? null : null;
  const look = lookRow(s) ? { steps: [`${SEE_THROUGH_STEP}: your Bonus Action`] } : {};
  return { id: s.goal, label: g?.label ?? s.goal, use, target, ...(s.choice ? { choice: s.choice } : {}), ...(s.pick.card ? { card: s.pick.card } : {}), ...look };
}

/** The picked area spell's steps and spots; null when the goal is not an AoE spell. */
function areaNow(t) {
  if (session.choice !== "aoe" || !session.pick.card) return null;
  const summary = summaryFor(t);
  const spell = summary.spells.find(x => x.name === session.pick.card);
  return aoeInfo(t, session.goal, spell, session.aoe, summary);
}

/** The Grapple or Shove steps for the picks so far; null for any other goal. */
function heldNow(t) {
  if (!isHinder(session.goal)) return null;
  return hinderInfo(t, session.goal, session.choice, session.pick.target, session.hinder);
}

/** The Help, Protect or Summon steps for the picks so far; null for any other goal. */
function aidNow(t) {
  if (!isAssist(session.goal)) return null;
  return assistInfo(t, session.goal, session.choice, { ally: session.pick.target, card: session.pick.card }, session.assist, summaryFor(t));
}

/** The Get away and Stay safe steps for the picks so far; null for any other goal. */
function outNow(t) {
  if (!isAway(session.goal)) return null;
  return awayInfo(t, session.goal, session.choice, session.away, summaryFor(t));
}

/** The Search, Study, Utilize and Influence steps for the picks so far; null for any other goal. */
function exploreNow(t) {
  if (!isExplore(session.goal)) return null;
  return exploreInfo(t, session.goal, session.choice, { ...session.explore, card: session.pick.card }, summaryFor(t));
}

/** Recompute the lit squares only when the goal, a pick or the current leg's points change. */
function relight(t) {
  const rule = ruleNow(session.goal);
  if (!rule) { session.lit = null; session.litKey = ""; return; }
  const placed = lockedPoints(session.legs[session.current]); // an end square does not move the goal's squares
  const key = JSON.stringify([session.goal, session.pick, session.current, placed.map(w => [w.x, w.y, w.elevation])]);
  if (key === session.litKey) return;
  session.litKey = key;
  const use = rule.use ? usesFor(t, session.goal).find(u => u.id === session.pick.use) ?? null : null;
  const target = rule.target ? t.parent?.tokens.get(session.pick.target) ?? null : null;
  if ((rule.use && !use) || (rule.target && !target)) { session.lit = null; return; }
  const mode = modeOf(session.goal, use);
  const earlier = (session.preview ?? []).slice(0, session.current).reduce((sum, p) => sum + (p?.cost ?? 0), 0);
  const budget = remainingFor(t, ["walk"]) + (session.pick.dash ? tokenSpeed(t, ["walk"]) : 0) - earlier;
  const from = session.current === 0 ? t : startingAt(t, legStart(t, session.legs, session.current), session.legs, session.current);
  const constrain = plannerConstrain(t);
  const t0 = performance.now();
  session.lit = litSquares(from, { goal: mode, use, target, prior: placed, budget, constrain, override: getOverride(t), current: session.current === 0 });
  record("planner.lit", { token: t.uuid, goal: session.goal, mode, squares: session.lit.length, ms: Math.round(performance.now() - t0) });
}

/** Draw the lit squares under the path. */
function drawLit(size) {
  gfx.fpFlanks = []; // squares with the Flanking mark (05b 18.8)
  if (!session.lit?.length) return;
  const fill = { green: OK, amber: AMBER, lit: LIT };
  for (const sq of session.lit) {
    gfx.lineStyle({ width: 2, color: fill[sq.shade] ?? LIT, alpha: 0.8 });
    gfx.beginFill(fill[sq.shade] ?? LIT, 0.22);
    gfx.drawRect(sq.x + 3, sq.y + 3, size - 6, size - 6);
    gfx.endFill();
    if (!sq.flank) continue;
    gfx.lineStyle({ width: 3, color: 0xffffff, alpha: 0.9 }); // the double outline
    gfx.drawRect(sq.x + 9, sq.y + 9, size - 18, size - 18);
    gfx.fpFlanks.push({ x: sq.x, y: sq.y });
  }
  gfx.lineStyle(0);
}

/** The Opportunity Attack warning for the bar (17g.2): names across the legs, and what removed it. */
export function oaWarning() {
  const legs = session?.preview ?? [];
  const names = [...new Set(legs.flatMap(p => p?.oa ?? []).flatMap(o => o.names))];
  const why = legs.find(p => p?.oaWhy)?.oaWhy ?? null;
  return { names, why, text: warningText(names) };
}

/** The teleport picker: one entry per teleport the creature has. */
export function teleportChoices(t) {
  return teleportOn() ? teleportsOf(t).map(x => [`tp:${x.id}`, `Teleport: ${x.name} (${x.range} ft)`]) : [];
}

/** The last point of the current leg, when it is a teleport that can bring someone. */
export function bringable() {
  if (!session) return null;
  const leg = session.legs[session.current];
  const point = leg?.waypoints.at(-1);
  if (!point?.fpTeleport) return null;
  const trait = teleportsOf(session.tokenDoc).find(t => t.id === point.fpTeleport.id);
  if (!trait?.passengers) return null;
  const from = leg.waypoints.at(-2) ?? legStart(session.tokenDoc, session.legs, session.current);
  const who = eligible(session.tokenDoc, trait, from);
  return who.length ? { trait, point, who } : null;
}

/** Choose passengers, then click a landing space for each. */
export async function openBringMenu() {
  const b = bringable();
  if (!b) return;
  const content = `<div class="fp-form"><p>Willing creatures only, up to ${b.trait.passengers.max}.</p>${b.who.map(t =>
    `<label class="fp-report-row"><input type="checkbox" name="who" value="${t.id}"> ${foundry.utils.escapeHTML(t.name)}</label>`).join("")}</div>`;
  const ids = await foundry.applications.api.DialogV2.prompt({
    window: { title: b.trait.name }, content,
    ok: { label: "Bring", callback: (event, button) => [...button.form.querySelectorAll("input[name=who]:checked")].map(i => i.value) },
    rejectClose: false
  });
  if (!ids || !session) return;
  const chosen = ids.slice(0, b.trait.passengers.max);
  b.point.fpTeleport.passengers = chosen.map(id => ({ id }));
  session.picking = chosen.length ? { point: b.point, trait: b.trait, queue: [...chosen] } : null;
  redraw(); session.onChange?.();
}

/** Who the next click places, or null. */
export function placing() {
  const id = session?.picking?.queue[0];
  return id ? Array.from(session.tokenDoc.parent.tokens).find(t => t.id === id)?.name ?? null : null;
}

/** A click that places a passenger. */
function placePassenger(snapped) {
  const { point, trait, queue } = session.picking;
  const t = session.tokenDoc;
  const passenger = Array.from(t.parent.tokens).find(x => x.id === queue[0]);
  const spot = { x: Math.round(snapped.x), y: Math.round(snapped.y), elevation: point.elevation };
  if (passenger && !landingOk(t, passenger, spot, point, trait.passengers.land)) {
    return ui.notifications.warn(`Flight Plan: pick a free space within ${trait.passengers.land} ft of your destination.`);
  }
  const entry = point.fpTeleport.passengers.find(p => p.id === queue[0]);
  if (entry) Object.assign(entry, spot);
  queue.shift();
  if (!queue.length) session.picking = null;
  redraw(); session.onChange?.();
}

/** Will the creature be Prone where the next point starts? */
export function plannedProne() {
  if (!session) return false;
  let prone = !!session.tokenDoc.actor?.statuses?.has("prone");
  const apply = e => { if (e === "drop") prone = true; if (e === "stand") prone = false; };
  session.legs.forEach((leg, i) => {
    if (i > session.current) return;
    for (const w of leg.waypoints) { apply(w.fpBefore); apply(w.fpAfter); }
  });
  apply(session.pending);
  return prone;
}

/** "Drop prone here" or "Stand up here", at the last point (or before the first one). */
export function setProne(type) {
  if (!session) return;
  const last = session.legs[session.current].waypoints.at(-1);
  if (!last) session.pending = session.pending === type ? null : type;
  else if (last.fpAfter) delete last.fpAfter;
  else last.fpAfter = type;
  redraw(); session.onChange?.();
}

/** The point being planned last, or null. */
export const lastPoint = () => session?.legs[session.current].waypoints.at(-1) ?? null;

/** Creatures the planning token could mount at its last planned point. */
export function mountable() {
  const last = lastPoint();
  if (!last || session.current !== 0 || mountOf(session.tokenDoc)) return [];
  return rideable(session.tokenDoc, { ...session.tokenDoc._source, ...keep(last) }).filter(m => accepts(m, session.tokenDoc) || game.user.isGM);
}

/** "Mount here": the path runs to the last point, then mounts. Click again to remove. */
export async function mountHere() {
  const s = session, point = lastPoint();
  if (!s || !point) return ui.notifications.info("Flight Plan: add a point within 5 ft of the mount first.");
  if (point.fpMount) delete point.fpMount;
  else {
    const near = mountable();
    const picked = near.length ? await askMount(s.tokenDoc, near) : null;
    if (!picked) return;
    point.fpMount = { id: picked.mount.id, control: picked.control };
  }
  redraw(); s.onChange?.();
}

/** "Dismount here": the mount runs to the last point, then the rider picks a space. */
export function dismountHere() {
  const point = lastPoint();
  if (!point || !ridersOf(session.tokenDoc).length) return ui.notifications.info("Flight Plan: add a point to the mount's path first.");
  if (point.fpDismount) delete point.fpDismount;
  else point.fpDismount = true;
  redraw(); session.onChange?.();
}

export function newLeg() {
  if (!session) return;
  if (!session.legs[session.current].waypoints.length) return ui.notifications.info("Flight Plan: add at least one point to this leg first.");
  lock(session.legs[session.current]);
  session.elevation = null;
  session.legs.push({ waypoints: [] });
  session.current = session.legs.length - 1;
  redraw(); session.onChange?.();
}

export function clearAll() {
  if (!session) return;
  session.picking = null;
  session.legs = [{ waypoints: [] }];
  session.current = 0;
  redraw(); session.onChange?.();
}

/** Summary for the bar: cost of each leg, and whether the first is within movement left. */
export function summary() {
  if (!session) return null;
  return { legs: session.legs.map(l => l.waypoints.length), current: session.current, preview: session.preview };
}

function isMac() {
  return /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
}

function onKey(ev) {
  if (!session) return;
  if (ev.key === "[" || ev.key === "]") {
    if (ev.target?.closest?.("input, textarea, [contenteditable]")) return;
    ev.stopPropagation(); ev.preventDefault(); changeElevation((ev.key === "]" ? 1 : -1) * canvas.grid.distance);
  } else if (ev.key === "Escape") {
    ev.stopPropagation(); ev.preventDefault();
    if (session.reachMenu) closeReachMenu(); // 05a 17j: Escape closes the menu first, planning goes on
    else stopPlanning(true);
  }
  else if (ev.key === "Enter") { ev.stopPropagation(); ev.preventDefault(); stopPlanning(true, { applied: true }); }
  else if (ev.key === "Backspace" || ev.key === "Delete" || (ev.key === "z" && (ev.metaKey || ev.ctrlKey))) {
    if (ev.target?.closest?.("input, textarea, [contenteditable]")) return; // typing in chat
    ev.stopPropagation(); ev.preventDefault(); undoPoint();
  }
}

function onPointerUp(ev) {
  if (!session || !downAt) return;
  const moved = Math.hypot(ev.clientX - downAt.x, ev.clientY - downAt.y);
  const button = downAt.button;
  // Trackpads and touch wobble a few pixels during a tap; more than this is a drag (panning).
  // Mac trackpads report as "mouse", so allow some wobble for everyone.
  const slop = downAt.pointerType === "touch" || downAt.pointerType === "pen" ? 16 : 10;
  if (moved > slop) { downAt = null; return; }
  downAt = null;
  if (button === 2) { ev.stopPropagation(); undoPoint(); return; }
  if (button !== 0) return;
  ev.stopPropagation(); ev.preventDefault();
  const t = session.tokenDoc;
  const p = canvas.canvasCoordinatesFromClient({ x: ev.clientX, y: ev.clientY });
  const size = canvas.grid.size;
  if (session.picking) {
    const passenger = Array.from(t.parent.tokens).find(x => x.id === session.picking.queue[0]) ?? t;
    const corner = { x: p.x - (passenger.width * size) / 2, y: p.y - (passenger.height * size) / 2 };
    return placePassenger(passenger.object?.getSnappedPosition?.(corner) ?? corner);
  }
  // 05a 17j: the menu is open (a button picks, anywhere else closes it), or a player clicked a seen enemy (opens it).
  if (session.reachMenu) return reachMenuClick(p);
  const seen = enemyAt(t, p);
  if (seen) return openReachMenu(seen);
  const topLeft = { x: p.x - (t.width * size) / 2, y: p.y - (t.height * size) / 2 };
  const snapped = t.object?.getSnappedPosition?.(topLeft) ?? topLeft;
  const leg = session.legs[session.current];
  const open = endSquare();
  const at = w => Math.round(w.x) === Math.round(snapped.x) && Math.round(w.y) === Math.round(snapped.y);
  // The end square again, at the same height: Set waypoint.
  if (open && at(open) && (session.elevation === null || session.elevation === open.elevation)) return setPoint();
  const placed = lockedPoints(leg);
  const prev = placed.at(-1) ?? legStart(t, session.legs, session.current);
  const elevation = nextElevation();
  const before = prev.elevation ?? t._source?.elevation ?? t.elevation;
  // The same square is a point only when it goes up or down.
  if (at(prev) && elevation === before) return;
  const point = { x: Math.round(snapped.x), y: Math.round(snapped.y), elevation, explicit: true, open: true };
  point.action = actionFor(t, point);
  if (point.action === "jump" && session.jump) point.fpJump = session.jump;
  if (session.teleport) {
    point.fpTeleport = { ...session.teleport };
    // The next point is ordinary movement again.
    session.teleport = null;
    session.action = null;
  } else if (open?.fpTeleport && !session.action) moveTeleport(open, point);
  // What was set on the old end square goes with it.
  for (const k of ["fpBefore", "fpAfter", "fpMount", "fpDismount"]) if (open?.[k]) point[k] = open[k];
  if (!placed.length && session.pending) { point.fpBefore = session.pending; session.pending = null; }
  // 17i: a lit square reached round a creature: its corner point goes in first, so the path drawn is the one priced.
  // A drag or push spot has a whole route (05b 18.3): its turns go in the same way, from the token's own square.
  const here = !point.fpTeleport && session.lit?.find(sq => (sq.via || sq.route) && sq.x === point.x && sq.y === point.y);
  const corners = here?.via ? [here.via] : here?.route && !placed.length && session.current === 0 ? here.route : [];
  leg.waypoints.length = placed.length; // the old end square and its corners go
  for (const c of corners) leg.waypoints.push({ x: c.x, y: c.y, elevation: point.elevation, explicit: true, action: point.action, corner: true });
  leg.waypoints.push(point);
  session.elevation = null;
  redraw(); session.onChange?.();
  // The GM is asked at once what is beyond an unanswered wall.
  const ask = session.preview?.[session.current]?.wallAsk;
  if (ask && game.user.isGM) openWallWindow(t, ask.wallId, ask.side);
}

/* ---- 05a 17j: reach you think. A click on a seen enemy opens a menu: 5, 10 or 15 ft. ---- */

/** The open menu for the bar and the tests: who, the reach now thought, the three buttons; or null. */
export function reachMenu() {
  const m = session?.reachMenu;
  if (!m) return null;
  return { id: m.hostile.id, name: m.hostile.name, now: thoughtReach(session.tokenDoc, m.hostile, { gm: false }), items: menuLayout(m.hostile, canvas.grid.size).items };
}

function openReachMenu(hostile) {
  session.reachMenu = { hostile };
  record("planner.reachMenu", { token: session.tokenDoc.uuid, enemy: hostile.uuid });
  redraw(); session.onChange?.();
}

export function closeReachMenu() {
  if (!session?.reachMenu) return;
  session.reachMenu = null;
  redraw(); session.onChange?.();
}

/** A click while the menu is open: a button picks that reach, anywhere else closes the menu and plans nothing. */
function reachMenuClick(p) {
  const hit = reachMenu().items.find(i => p.x >= i.x && p.x <= i.x + i.w && p.y >= i.y && p.y <= i.y + i.h);
  return hit ? pickReach(hit.feet) : closeReachMenu();
}

/** Save the pick at once, then redraw the rings and the warning. */
export async function pickReach(feet) {
  const s = session;
  const m = s?.reachMenu;
  if (!m) return;
  s.reachMenu = null;
  try { await setReachPick(s.tokenDoc, m.hostile, feet); }
  catch (err) { log().warn("planner: could not save the reach pick", { message: err.message }); ui.notifications.warn("Flight Plan: could not save the reach you picked."); }
  record("planner.reach", { token: s.tokenDoc.uuid, enemy: m.hostile.uuid, feet });
  if (session !== s) return;
  redraw(); s.onChange?.();
}

/** The reach rings: a dashed red outline round the squares in each seen enemy's reach, labelled with it. */
function drawReach(size) {
  if (!reachLayer || reachLayer.destroyed) { reachLayer = new PIXI.Container(); reachLayer.name = "flight-plan-reach"; (canvas.interface ?? canvas.stage).addChild(reachLayer); }
  reachLayer.removeChildren().forEach(c => c.destroy());
  reachLayer.fpLabels = [];
  let rings = [];
  try { rings = reachRings(session.tokenDoc); } catch (err) { log().warn("planner: could not work out the reach rings", { message: err.message }); }
  const g = new PIXI.Graphics();
  reachLayer.addChild(g);
  const style = new PIXI.TextStyle({ fontSize: Math.max(12, size / 5), fill: 0xff9a9a, stroke: 0x000000, strokeThickness: 4, fontWeight: "bold", align: "center" });
  for (const ring of rings) {
    const key = (x, y) => `${Math.round(x / size)},${Math.round(y / size)}`;
    const inside = new Set(ring.squares.map(q => key(q.x, q.y)));
    for (let dx = 0; dx < ring.width; dx++) for (let dy = 0; dy < ring.height; dy++) inside.add(key(ring.at.x + dx * size, ring.at.y + dy * size));
    // The outline is the edges of the ring's squares that face a square outside it.
    for (const q of ring.squares) {
      const edges = [[0, -1, q.x, q.y, q.x + size, q.y], [1, 0, q.x + size, q.y, q.x + size, q.y + size], [0, 1, q.x, q.y + size, q.x + size, q.y + size], [-1, 0, q.x, q.y, q.x, q.y + size]];
      for (const [nx, ny, ax, ay, bx, by] of edges) {
        if (inside.has(key(q.x + nx * size, q.y + ny * size))) continue;
        drawSegment({ x: ax, y: ay }, { x: bx, y: by }, OVER, 3, 0.9, true, g);
      }
    }
    const text = `${ring.name} ${ring.feet} ft`;
    const label = new PIXI.Text(text, style.clone());
    label.anchor.set(0.5, 1); label.position.set(ring.at.x + (ring.width * size) / 2, ring.at.y - 4);
    reachLayer.addChild(label);
    reachLayer.fpLabels.push(text);
  }
}

/** The open menu: the enemy's name and one button per reach, the one now thought marked. */
function drawReachMenu(size, note) {
  const m = session.reachMenu;
  if (!m) return;
  const now = thoughtReach(session.tokenDoc, m.hostile, { gm: false });
  const box = menuLayout(m.hostile, size);
  note(`${m.hostile.name} reach you think`, { x: box.title.x + (size * 1.2) / 2, y: box.title.y + 8 }, 0xffffff, 0.5);
  for (const i of box.items) {
    const marked = i.feet === now;
    gfx.lineStyle({ width: 2, color: 0xffffff, alpha: 1 });
    gfx.beginFill(marked ? OK : 0x222222, 0.9);
    gfx.drawRect(i.x, i.y, i.w, i.h);
    gfx.endFill();
    note(`${i.feet} ft`, { x: i.x + i.w / 2, y: i.y + i.h / 2 }, 0xffffff, 0.5);
  }
  gfx.lineStyle(0);
}

/** A moved teleport end square stays a teleport; landing spaces picked for passengers move with the destination. */
function moveTeleport(from, to) {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.elevation - (from.elevation ?? 0);
  const passengers = from.fpTeleport.passengers?.map(p => (p.x === undefined ? p : { ...p, x: p.x + dx, y: p.y + dy, elevation: (p.elevation ?? 0) + dz }));
  to.fpTeleport = { ...from.fpTeleport, ...(passengers ? { passengers } : {}) };
  to.action = "blink";
}

/** Price a leg: steps, cost, where it stops and why. Only the first leg has this turn's limits. */
function measureLeg(t, legs, index) {
  const leg = legs[index];
  // A later leg is priced from where the earlier one ends.
  const from = index === 0 ? t : startingAt(t, legStart(t, legs, index), legs, index);
  const constrain = (steps, options = {}) => {
    try { return t.object.constrainMovementPath(steps, { preview: true, ...options }); }
    catch { return [steps, false]; /* no constraint info: show the raw path */ }
  };
  return pricePlan(from, leg.waypoints, { override: getOverride(t), current: index === 0, constrain });
}

/** The token as if it stood at a later leg's start. */
function startingAt(t, start, legs, index) {
  let prone = !!t.actor?.statuses?.has("prone");
  for (const leg of legs.slice(0, index)) {
    for (const w of leg.waypoints) for (const e of [w.fpBefore, w.fpAfter]) { if (e === "drop") prone = true; if (e === "stand") prone = false; }
  }
  const statuses = new Set(t.actor?.statuses ?? []);
  if (prone) statuses.add("prone"); else statuses.delete("prone");
  const actor = t.actor ? new Proxy(t.actor, { get: (a, k) => {
    if (k === "statuses") return statuses;
    const v = Reflect.get(a, k);
    return typeof v === "function" && k !== "constructor" ? v.bind(a) : v;
  } }) : t.actor;
  const source = { ...t._source, ...keep(start) };
  return new Proxy(t, { get: (doc, k) => {
    if (k === "_source") return source;
    if (k === "actor") return actor;
    const v = Reflect.get(doc, k);
    return typeof v === "function" ? v.bind(doc) : v;
  } });
}

function drawSegment(a, b, color, width, alpha, dashed, g = gfx) {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const parts = dashed && length ? Math.max(1, Math.round(length / 16)) : 1;
  for (let k = 0; k < parts; k++) {
    const p = f => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
    const from = p(k / parts), to = p((k + (dashed ? 0.55 : 1)) / parts);
    g.lineStyle({ width: width + 3, color: 0x000000, alpha: 0.45 });
    g.moveTo(from.x, from.y); g.lineTo(to.x, to.y);
    g.lineStyle({ width, color, alpha });
    g.moveTo(from.x, from.y); g.lineTo(to.x, to.y);
  }
}

/** The end square: a dashed outline of the token's whole space. Its own drawing, so it is gone with the next redraw. */
function drawEndSquare(w, h, point, color) {
  const g = new PIXI.Graphics();
  g.name = "flight-plan-end";
  g.fpColor = color;
  const { x, y } = point;
  const corners = [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
  corners.forEach((a, i) => drawSegment(a, corners[(i + 1) % 4], color, 4, 1, true, g));
  labels.addChild(g);
}

function redraw() {
  if (!session || !canvas?.ready) return;
  if (!gfx || gfx.destroyed) { gfx = new PIXI.Graphics(); gfx.name = "flight-plan-planner"; (canvas.interface ?? canvas.stage).addChild(gfx); }
  if (!labels || labels.destroyed) { labels = new PIXI.Container(); (canvas.interface ?? canvas.stage).addChild(labels); }
  gfx.clear(); labels.removeChildren().forEach(c => c.destroy());
  gfx.fpDots = []; // where locked waypoints are drawn (the end square is its own drawing)
  const t = session.tokenDoc;
  const size = canvas.grid.size;
  const center = w => ({ x: w.x + ((w.width ?? t.width) * size) / 2, y: w.y + ((w.height ?? t.height) * size) / 2 });
  const style = new PIXI.TextStyle({ fontSize: Math.max(14, size / 4), fill: 0xffffff, stroke: 0x000000, strokeThickness: 4, fontWeight: "bold", align: "center" });
  const note = (text, at, color, anchorY) => {
    const s = style.clone(); s.fill = color;
    const txt = new PIXI.Text(text, s);
    txt.anchor.set(0.5, anchorY); txt.position.set(at.x, at.y);
    labels.addChild(txt);
  };

  // The range of the teleport being placed.
  if (session.teleport && canvas.grid.distance) {
    const c = center(lockedPoints(session.legs[session.current]).at(-1) ?? legStart(t, session.legs, session.current));
    gfx.lineStyle({ width: 3, color: AMBER, alpha: 0.8 });
    gfx.drawCircle(c.x, c.y, (session.teleport.range / canvas.grid.distance) * size + size / 2);
  }
  try { relight(t); } catch (err) { session.lit = null; log().warn("planner: could not light squares", { message: err.message }); }
  try { session.area = areaNow(t); } catch (err) { session.area = null; log().warn("planner: could not work out the area", { message: err.message }); }
  if (session.area) {
    // A picked spot lights the square to stand on; the player clicks it.
    const spot = session.aoe.spot === null ? null : session.area.shown;
    session.lit = spot ? [{ x: spot.stand.x * size, y: spot.stand.y * size, shade: "lit", why: "stand here" }] : null;
    session.litKey = "";
  }
  try { session.held = heldNow(t); } catch (err) { session.held = null; log().warn("planner: could not work out Grapple or Shove", { message: err.message }); }
  if (session.held) {
    // The picked spot lights the square to stand on, with the route to it.
    session.lit = hinderLit(session.held);
    session.litKey = "";
  }
  try { session.aid = aidNow(t); } catch (err) { session.aid = null; log().warn("planner: could not work out Help, Protect or Summon", { message: err.message }); }
  if (session.aid) {
    session.lit = assistLit(session.aid);
    session.litKey = "";
  }
  try { session.out = outNow(t); } catch (err) { session.out = null; log().warn("planner: could not work out the way out", { message: err.message }); }
  if (session.out?.shown) {
    session.lit = awayLit(session.out);
    session.litKey = "";
  }
  try { session.found = exploreNow(t); } catch (err) { session.found = null; log().warn("planner: could not work out the search or the item", { message: err.message }); }
  if (session.found?.shown) {
    session.lit = exploreLit(session.found);
    session.litKey = "";
  }
  drawLit(size);
  drawReach(size);
  if (session.area) drawArea(labels, session.area, size, drawSegment);
  session.preview = [];
  session.legs.forEach((leg, li) => {
    if (!leg.waypoints.length) { session.preview.push({ cost: 0, over: false, blocked: false }); return; }
    let m;
    try { m = measureLeg(t, session.legs, li); } catch (err) { log().warn("planner: could not measure a leg", { message: err.message }); return; }
    const pts = m.steps.map(center);
    const width = li === session.current ? 4 : 3;
    const colorAt = i => (i > m.end || (m.occupied && i === m.steps.length - 1) ? OVER : m.amber.length ? AMBER : OK);
    for (let i = 1; i < pts.length; i++) drawSegment(pts[i - 1], pts[i], colorAt(i), width, li === session.current ? 1 : 0.6, ["crawl", "blink"].includes(m.steps[i].action));
    // At each clicked point: running cost of this leg, then what this part costs.
    const open = leg.waypoints.at(-1)?.open ? leg.waypoints.at(-1) : null;
    for (const mark of m.marks) {
      const s = m.steps[mark.step];
      // Hidden: say where an enemy could see the creature.
      const watchers = watchersAt(t, s).map(w => w.name);
      const base = colorAt(mark.step);
      const color = watchers.length && base === OK ? AMBER : base;
      if (open && mark === m.marks.at(-1)) drawEndSquare((open.width ?? t.width) * size, (open.height ?? t.height) * size, open, color);
      else {
        gfx.beginFill(color, 1); gfx.drawCircle(pts[mark.step].x, pts[mark.step].y, 7); gfx.endFill();
        gfx.fpDots.push({ x: pts[mark.step].x, y: pts[mark.step].y });
      }
      const height = s.elevation ? ` · ${s.elevation} ft up` : "";
      const seen = watchers.length ? `\nin sight of ${watchers.join(", ")}` : "";
      note(`${Math.round(mark.cost)} ft${height}\n${mark.text}${mark.prone ? " · Prone" : ""}${seen}`, pts[mark.step], watchers.length ? AMBER : 0xffffff, 1.2);
    }
    // 17g.2: where the path leaves a reach, marked on the map.
    let oa = { list: [], why: null };
    try { oa = pathOAs(li === 0 ? t : startingAt(t, legStart(t, session.legs, li), session.legs, li), m.steps, m.end, { avoid: session.avoid }); }
    catch (err) { log().warn("planner: could not check Opportunity Attacks", { message: err.message }); }
    for (const o of oa.list) {
      const at = pts[o.index];
      gfx.lineStyle({ width: 3, color: OVER, alpha: 1 }); gfx.drawCircle(at.x, at.y, Math.max(12, size / 5));
      note(`Opportunity Attack: ${o.names.join(", ")}`, at, OVER, -0.6);
    }
    const end = pts.at(-1);
    const warnings = [
      m.wallAsk ? "Wall: ask GM" : m.wall || m.walls?.stop ? "Wall" : null,
      m.occupied ? "Occupied" : null,
      m.falls ? `Falls ${m.falls} ft` : null,
      m.walls?.fall && m.steps.length > m.walls.fall.step ? `Drop ${m.walls.fall.feet} ft: falls` : null,
      m.why && m.why !== "movement" ? m.why : null,
      ...m.amber
    ].filter(Boolean);
    if (warnings.length) note(warnings.join("\n"), end, m.wall || m.walls?.stop || m.occupied || m.falls || (m.why && m.why !== "movement") ? OVER : AMBER, -0.4);
    session.preview.push({
      cost: m.cost, over: li === 0 && m.end < m.steps.length - 1, blocked: m.wall, wallAsk: m.wallAsk, remaining: li === 0 ? m.left[m.end] : null,
      falls: m.falls, occupied: m.occupied?.name ?? null, why: m.why, amber: m.amber, marks: m.marks.map(x => x.text),
      oa: oa.list, oaWhy: oa.why
    });
  });
  drawReachMenu(size, note);
}

/** Redraw when the token or movement left changes. */
export function refreshPlanner() {
  if (session) redraw();
}

/** Cost of each saved leg, for the bar. */
export function legCosts(tokenDoc, legs) {
  return legs.map((leg, i) => {
    try { return Math.round(measureLeg(tokenDoc, legs, i).cost); }
    catch { return null; }
  });
}

/** What the bar needs about the next saved leg: where it stops and why. */
export function nextLeg(tokenDoc, legs) {
  try { return legs?.length ? measureLeg(tokenDoc, legs, 0) : null; }
  catch (err) { log().warn("planner: could not measure the next leg", { message: err.message }); return null; }
}
