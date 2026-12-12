/** Editing the path: points, height, how the creature moves, prone, mounts, teleport passengers and legs. */
import { log } from "./diag.mjs";
import { record } from "./movement-log.mjs";
import { keep, speeds } from "./tokens.mjs";
import { floorAt, pricePlan } from "./pricing.mjs";
import { legStart } from "./plan.mjs";
import { jumpingOn, limitFor, traitsOf } from "./jump.mjs";
import { accepts, askMount, mountOf, ridersOf, rideable } from "./mounts.mjs";
import { eligible, teleportOn, teleportsOf } from "./teleport.mjs";
import { avoidFor } from "./avoid.mjs";
import { endSquare, JUMPS, lastPoint, lock, lockedPoints, MOVE_ACTIONS, session } from "./planner-state.mjs";
import { startingAt } from "./planner-measure.mjs";
import { redraw } from "./planner-draw.mjs";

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
  const jump = { longjump: "long", highjump: "high", deadlyjump: "deadly" }[action] ?? null;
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
export function actionFor(t, position) {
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
  // Deadly Leap (Bulette): only for a creature that has it.
  if (jumping && traitsOf(t.actor).deadly) out.push(["deadlyjump", "Deadly Leap", noJump || null]);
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

/** A moved teleport end square stays a teleport; landing spaces picked for passengers move with the destination. */
export function moveTeleport(from, to) {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.elevation - (from.elevation ?? 0);
  const passengers = from.fpTeleport.passengers?.map(p => (p.x === undefined ? p : { ...p, x: p.x + dx, y: p.y + dy, elevation: (p.elevation ?? 0) + dz }));
  to.fpTeleport = { ...from.fpTeleport, ...(passengers ? { passengers } : {}) };
  to.action = "blink";
}
