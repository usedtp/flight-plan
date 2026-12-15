/**
 * Jumping (2024 PHB, 2024 DMG): limits, running or standing, High Jump landings, Long Jump into Difficult Terrain.
 * Ledger (per turn): jumpDouble (Step of the Wind), jumpMultiplier (GM), jumpSpring (the 10 ft jump is used).
 * Plan points carry fpJump: "long", "high" or "deadly" (Deadly Leap).
 * Ledger (per turn), monster leaps: leapUsed (Leap, the Bonus Action), deadlyUsed (Deadly Leap, the Action).
 */
import { quickStand } from "./book-moves-core.mjs";
import { standUpAllowed, standUpCost } from "./geometry.mjs";
import { MODULE_ID, record, sendToGM } from "./movement-log.mjs";
import { activeCombat, label, ledger, origin, speedFor, updateLedger } from "./tokens.mjs";
import { findJumps, jumpKind, jumpLimit, ledgeReach, replaceStretch, runUp, runUpNeeded, SPRING } from "./jump-core.mjs";
import { deadlyWhy, leapLimit, leapTraits, resolveText, useLeap } from "./leap-core.mjs";

const norm = s => String(s ?? "").trim().toLowerCase();
const round = n => Math.round(n * 10) / 10;
const items = actor => Array.from(actor?.items ?? []);
const hasItem = (actor, name) => items(actor).some(i => norm(i.name) === norm(name));
const effects = actor => Array.from(actor?.appliedEffects ?? actor?.effects ?? []).filter(e => !e.disabled && !e.isSuppressed && !e.duration?.expired);
const hasEffect = (actor, name) => effects(actor).some(e => norm(e.name) === norm(name));
const setting = key => { try { return game.settings.get(MODULE_ID, key); } catch { return undefined; } };

export const jumpingOn = () => setting("jumping") !== false;
export const highDescent = () => (setting("homebrew") ? setting("highJumpDescent") ?? "notFall" : "notFall");
export const highRunUp = () => (setting("homebrew") ? setting("highJumpRunUp") ?? "walk" : "walk");

/** Creatures in the middle of a Flight Plan jump: they are in the air on purpose. */
export const midJump = new Set();

export const isAthlete = actor => hasItem(actor, "Athlete");

/** What standing up costs this creature in feet, or null if it can't (Speed 0, or Tasha's Hideous Laughter). */
export const standCostOf = actor => standUpAllowed(Array.from(actor?.appliedEffects ?? actor?.effects ?? [], e => e.name))
  ? standUpCost(speedFor(actor, ["walk"]), quickStand(Array.from(actor?.items ?? [], i => i.name))) : null;

/** Boots of Striding and Springing, worn (DMG). */
export const wearsStriding = actor => items(actor).some(i => norm(i.name) === "boots of striding and springing" && i.system?.equipped !== false);

/** What gives the 10 ft jump of up to 30 ft, or null. */
export function springSource(actor) {
  if (wearsStriding(actor)) return "Boots";
  return hasEffect(actor, "Jump") ? "Jump spell" : null;
}

/** Height in feet for catching a ledge: the sheet's height, else the creature's space. */
export function creatureHeight(actor) {
  const text = String(actor?.system?.details?.height ?? "").trim();
  const imperial = text.match(/^(\d+)\s*(?:'|ft|feet)\s*(\d+)?/i);
  if (imperial) return Number(imperial[1]) + Number(imperial[2] ?? 0) / 12;
  return { tiny: 2.5, sm: 4, med: 5, lg: 10, huge: 15, grg: 20 }[actor?.system?.traits?.size] ?? 5;
}

/** Monster leap traits (Monster Manual): Leap, Standing Leap, Running Leap, Deadly Leap. */
export function traitsOf(actor) {
  const list = items(actor).filter(i => /leap/i.test(i.name ?? "")).map(i => {
    const acts = i.system?.activities;
    const lookup = (path, id) => {
      const from = id ? (acts?.get?.(id) ?? acts?.[id] ?? null) : i.system;
      return path === "name" ? i.name : String(path).split(".").reduce((o, k) => o?.[k], from);
    };
    return { name: i.name, text: resolveText(i.system?.description?.value ?? "", lookup) };
  });
  return list.length ? leapTraits(list, actor?.name) : { leap: null, standing: null, running: null, deadly: null };
}

/** The longest jump right now. ran: feet of run-up, for Running Leap (default: a full running start when running). */
export function limitFor(tokenDoc, kind, running, { current = true, ran = null } = {}) {
  const actor = tokenDoc.actor;
  const jumper = hasItem(actor, "Jumper");
  const abilities = actor?.system?.abilities;
  // Second-Story Work: the higher of Strength and Dexterity (PHB, Thief).
  const nimble = hasItem(actor, "Second-Story Work") && (abilities?.dex?.value ?? 0) > (abilities?.str?.value ?? 0);
  const ability = abilities?.[jumper || nimble ? "dex" : "str"];
  const l = current ? ledger(tokenDoc) : {};
  const feet = jumpLimit({
    kind, score: Number(ability?.value) || 10, mod: Number(ability?.mod) || 0, running,
    double: !!l.jumpDouble, multiplier: l.jumpMultiplier ?? 1, plus: hasEffect(actor, "Peerless Athlete") ? 10 : 0
  });
  return leapLimit(feet, { kind, ran: ran ?? (running ? Infinity : 0), traits: traitsOf(actor) });
}

/**
 * Before measuring: after a High Jump that catches nothing, add the way back down.
 * A climb next, or a surface at that height, means the ledge was caught.
 */
export function addDescents(tokenDoc, points, floorAt) {
  if (!jumpingOn() || highDescent() === "fall") return points;
  const out = [];
  let from = origin(tokenDoc);
  points.forEach((w, i) => {
    out.push(w);
    const next = points[i + 1];
    const rise = (w.elevation ?? from.elevation ?? 0) - (from.elevation ?? 0);
    const down = { ...w, elevation: from.elevation ?? 0, action: "displace", fpDown: true };
    delete down.fpJump; delete down.fpBefore; delete down.fpAfter;
    const descends = w.action === "jump" && rise > 0 && jumpKind(w, from) === "high"
      && !(next && ["climb", "displace"].includes(next.action))
      && floorAt(tokenDoc, { ...tokenDoc._source, x: w.x, y: w.y, elevation: w.elevation }) !== w.elevation;
    if (descends) { out.push(down); from = down; } else from = w;
  });
  return out;
}

/**
 * Price the jumps of a measured path.
 * @returns {{costs:number[], distances:number[], jumps:object[]}}
 *   jumps: {from, to, kind, running, length, limit, spring, why}. why: the rule it breaks, or null.
 */
export function priceJumps(tokenDoc, { points, steps, segments, costs, distances, events, current, startProne }) {
  if (!jumpingOn()) return { costs, distances, jumps: [] };
  const actor = tokenDoc.actor;
  const athlete = isAthlete(actor);
  const need = runUpNeeded(athlete);
  const walk = speedFor(actor, ["walk"]);
  // Nothing before a Stand up counts as a run-up.
  const breaks = new Set(events.filter(e => e.type === "stand" && e.step > 0).map(e => e.step));
  const onFoot = highRunUp() === "walkOrCrawl" ? ["walk", "crawl"] : ["walk"];
  const spring = current && !ledger(tokenDoc).jumpSpring ? springSource(actor) : null;
  let springLeft = !!spring;
  const traits = traitsOf(actor);
  const l = current ? ledger(tokenDoc) : {};
  let leapLeft = current && !l.leapUsed ? traits.leap : null;
  const jumps = [];
  for (const found of findJumps(points, segments)) {
    const { k, from, to } = found;
    const point = points[k];
    const a = steps[from], b = steps[to];
    const rise = (b.elevation ?? 0) - (a.elevation ?? 0);
    const kind = point.fpJump === "deadly" ? "deadly" : rise > 0 ? jumpKind(point, a) : "long";
    const flat = i => canvas.grid.measurePath([{ x: a.x, y: a.y }, { x: steps[i].x, y: steps[i].y }]).distance;
    const ran = runUp(steps, distances, from, { actions: kind === "high" ? onFoot : null, breaks });
    const running = ran >= need - 1e-6;
    const limit = kind === "deadly" ? (traits.deadly?.range ?? 0) : limitFor(tokenDoc, kind, running, { current, ran });
    const length = kind === "high" ? rise : flat(to);
    const along = [];
    for (let i = from; i <= to; i++) along.push(kind === "high" ? Math.max(0, Math.min((steps[i].elevation ?? 0) - (a.elevation ?? 0), rise)) : flat(i));
    const deadly = kind === "deadly";
    // The 10 ft jump is used only when it helps.
    const useSpring = !deadly && springLeft && Math.max(length, flat(to)) <= SPRING.feet + 1e-6 && (length > SPRING.cost || length > limit);
    // Leap (Bonus Action): only when a normal jump can't reach.
    const leapNow = !deadly && !useSpring && useLeap(leapLeft, { length: Math.max(length, flat(to)), limit });
    const caught = kind === "high" && !steps[to + 1]?.fpDown && length > limit && !leapNow;
    let values = along;
    // A ledge caught with the arms: only the height of the jump itself is movement.
    if (caught) values = along.map(v => Math.min(v, limit));
    if (useSpring) { springLeft = false; values = along.map(v => Math.min(v, SPRING.cost)); }
    if (leapNow) { values = along.map(v => Math.min(v, leapLeft.cost)); }
    const leap = leapNow ? leapLeft : null;
    if (leapNow) leapLeft = null;
    if (deadly) values = along.map(v => Math.min(v, traits.deadly?.cost ?? v));

    let why = null;
    if (point.fpProne ?? startProne) why = "Prone: stand up to jump";
    else if (!walk) why = "Speed 0: can't jump";
    else if (deadly) why = deadlyWhy(traits.deadly, { length, used: !!l.deadlyUsed, occupants: null });
    else if (kind === "long" && rise > 1e-6) why = "A Long Jump can't gain height: use High Jump";
    else if (!useSpring && !leap) {
      const name = `${kind === "high" ? "High" : "Long"} Jump`;
      if (kind === "high" && flat(to) > canvas.grid.distance + 1e-6) why = "High Jump goes up: land no more than one square away";
      else {
        const max = caught ? ledgeReach(limit, creatureHeight(actor)) : limit;
        if (length > max + 1e-6) why = `${name} ${round(length)} ft: limit ${round(max)} ft`;
      }
    }

    costs = replaceStretch(costs, from, to, values);
    distances = replaceStretch(distances, from, to, values);
    // Coming back down costs nothing.
    if (steps[to + 1]?.fpDown) {
      let end = to + 1;
      while (steps[end + 1] && segments[end + 1] === segments[to + 1]) end++;
      const none = new Array(end - to + 1).fill(0);
      costs = replaceStretch(costs, to, end, none);
      distances = replaceStretch(distances, to, end, none);
    }
    jumps.push({ k, from, to, kind, running, ran, length, limit, spring: useSpring ? spring : null, leap, deadly: deadly ? traits.deadly : null, caught, why });
  }
  return { costs, distances, jumps };
}

/** "15 ft long jump, running (limit 16)". */
export function jumpText(j) {
  const kind = j.kind === "high" ? "high" : "long";
  if (j.spring) return `${round(j.length)} ft jump (${j.spring}) for ${SPRING.cost} ft`;
  if (j.deadly) return `${round(j.length)} ft Deadly Leap (Action) for ${j.deadly.cost} ft`;
  if (j.leap) return `${round(Math.max(j.length, 0))} ft Leap (Bonus Action) for ${j.leap.cost} ft`;
  return `${round(j.length)} ft ${kind} jump, ${j.running ? "running" : "standing"} (limit ${round(j.limit)})`;
}

/** What the picker shows for each kind. */
export function limitText(tokenDoc, kind) {
  const traits = traitsOf(tokenDoc.actor);
  if (kind === "deadly") {
    const d = traits.deadly;
    return d ? `Deadly Leap (Action): ${d.cost} ft of movement to land on creatures up to ${d.range} ft away.` : "No Deadly Leap.";
  }
  const leapNote = traits.leap && !ledger(tokenDoc).leapUsed ? ` Leap (Bonus Action): up to ${traits.leap.feet} ft for ${traits.leap.cost} ft.` : "";
  const spring = springSource(tokenDoc.actor);
  const need = runUpNeeded(isAthlete(tokenDoc.actor));
  const name = kind === "high" ? "High Jump" : "Long Jump";
  const extra = spring && !ledger(tokenDoc).jumpSpring ? ` ${spring}: one jump up to ${SPRING.feet} ft for ${SPRING.cost} ft.` : "";
  return `${name}: ${round(limitFor(tokenDoc, kind, true))} ft after ${need} ft of movement, ${round(limitFor(tokenDoc, kind, false))} ft standing.${extra}${leapNote}`;
}

/** Why the creature can't jump at all, or null. */
export function cantJump(tokenDoc, prone) {
  if (!jumpingOn()) return null;
  if (prone) return "Prone";
  return speedFor(tokenDoc.actor, ["walk"]) ? null : "Speed 0";
}

/* -------------------------------------------- */
/*  What doubles or extends a jump               */
/* -------------------------------------------- */

function combatTokenOf(actor) {
  const c = activeCombat();
  if (!c || !actor) return null;
  return c.combatants.find(cb => cb.token && (cb.token.actor === actor || cb.actor === actor))?.token ?? null;
}

/** dnd5e.postUseActivity, in the browser of whoever used it. */
export function onJumpActivity(activity) {
  if (!jumpingOn()) return;
  const names = [activity?.name, activity?.item?.name].map(norm);
  // Step of the Wind doubles the jump only when a Focus Point is spent.
  const wind = names.some(n => n.includes("step of the wind")) && !!activity?.consumption?.targets?.length;
  const peerless = names.some(n => n === "peerless athlete");
  if (!wind && !peerless) return;
  const tokenDoc = combatTokenOf(activity.actor);
  if (!tokenDoc) return;
  sendToGM({ type: "jumpBoost", tokenUuid: tokenDoc.uuid, what: wind ? "wind" : "peerless" });
}

/** GM side. */
export async function onJumpBoost(msg) {
  const tokenDoc = await fromUuid(msg.tokenUuid);
  const user = game.users.get(msg.from);
  if (!tokenDoc?.actor || (user && !user.isGM && !tokenDoc.testUserPermission(user, "OWNER"))) return;
  if (msg.what === "wind") await updateLedger(tokenDoc, { set: { jumpDouble: true }, note: "Step of the Wind: jump distance doubled" });
  // dnd5e's own effect is used when the feature has one; otherwise add it for 1 hour.
  else if (!hasEffect(tokenDoc.actor, "Peerless Athlete")) {
    await tokenDoc.actor.createEmbeddedDocuments("ActiveEffect", [{
      name: "Peerless Athlete", img: "icons/svg/wing.svg", duration: { value: 3600, units: "seconds" },
      flags: { [MODULE_ID]: { peerless: true } }
    }]);
  }
  record("jump.boost", { token: tokenDoc.uuid, what: msg.what });
}

/** GM bar: other things that stretch a jump. Kept until the turn ends. */
export async function openJumpMultiplier(tokenDoc) {
  const now = ledger(tokenDoc).jumpMultiplier ?? 1;
  const value = await foundry.applications.api.DialogV2.prompt({
    window: { title: `Jump distance: ${label(tokenDoc)}` },
    content: `<div class="fp-form"><label>Multiply jump distance by <input type="number" name="x" min="0.5" step="0.5" value="${now}"></label><p class="hint">Until the end of the turn. 1 clears it.</p></div>`,
    ok: { label: "Apply", callback: (event, button) => Number(button.form.elements.x.value) },
    rejectClose: false
  });
  if (!(value > 0)) return;
  await updateLedger(tokenDoc, { set: { jumpMultiplier: value }, note: `GM: jump distance x${value}` });
  record("override", { token: tokenDoc.uuid, who: game.user.name, what: `jump x${value}` });
}
