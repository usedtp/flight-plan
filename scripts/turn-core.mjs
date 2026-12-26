/**
 * The turn row (05 29.3 to 29.5, B68): the steps of a creature's turn, what an attack does on a hit, and the rules for
 * ordering them. Pure: names and numbers in, steps out. The documents are turn.mjs, the drawing turn-panel.mjs.
 *
 * A step: { id, kind: "move"|"attack"|"ifHit"|"goal", goal, goalLabel, use, useId, target, targetName, needs, cost:
 * "action"|"bonus"|"reaction"|"none", done, rolled, result: "hit"|"miss"|null, ... }. A move has feet. An If you hit
 * step has thing { key, label, mastery, land, mod } and others (the other things that fit that weapon).
 */
import { base, mastered } from "./abilities-core.mjs";

const norm = s => String(s ?? "").trim().toLowerCase().replace(/’/g, "'");

/* ---- 29.4 what an attack does on a hit ---- */

/** land: how the effect shows up when it lands. status: a condition; moved: the target moves; name: an effect's name. */
const MASTERY_HIT = {
  push: { label: "Push 10 ft", land: { moved: true } },
  topple: { label: "Topple", land: { status: "prone" } },
  sap: { label: "Sap", land: { name: "sap" } },
  slow: { label: "Slow", land: { name: "slow" } },
  vex: { label: "Vex", land: { name: "vex" } },
  cleave: { label: "Cleave", land: null },
  graze: { label: "Graze", land: null }
};

const monkWeapon = w => !!w?.unarmed || (w?.melee && (w.type === "simpleM" || (w.type === "martialM" && w.light)));
const sneaky = w => !!(w?.finesse || w?.ranged || /R$/.test(w?.type ?? ""));
/** Features that say "On a hit", in the spec's order. fits: the weapons it works with. */
const FEATURE_HIT = [
  ["stunning strike", "Stunning Strike", monkWeapon, { status: "stunned" }],
  ["trip attack", "Trip Attack", () => true, { status: "prone" }],
  ["pushing attack", "Pushing Attack", () => true, { moved: true }],
  ["menacing attack", "Menacing Attack", () => true, { status: "frightened" }],
  ["disarming attack", "Disarming Attack", () => true, null],
  ["hill's tumble", "Hill's Tumble", () => true, { status: "prone" }],
  ["frost's chill", "Frost's Chill", () => true, { name: "chill" }],
  ["cunning strike", "Cunning Strike", sneaky, null]
];

/**
 * What this creature can do with a hit of this weapon: its own mastery first, then its features.
 * @param {object} weapon  { name, mastery, baseItem, type, melee, ranged, light, finesse, unarmed, mod }
 */
export function onHitThings({ weapon, known = [], features = [] }) {
  const out = [];
  const m = norm(weapon?.mastery);
  if (MASTERY_HIT[m] && mastered(weapon, known)) {
    out.push({ key: m, mastery: true, ...MASTERY_HIT[m], ...(m === "graze" ? { mod: weapon.mod ?? 0 } : {}) });
  }
  const have = new Set(features.map(base));
  for (const [key, label, fits, land] of FEATURE_HIT) if (have.has(key) && fits(weapon)) out.push({ key, label, mastery: false, land });
  return out;
}

/* ---- the steps ---- */

const nextId = steps => `s${steps.reduce((n, s) => Math.max(n, Number(String(s.id).replace(/\D/g, "")) || 0), 0) + 1}`;
const goalName = s => [s.goalLabel, s.use].filter(Boolean).join(": ");

/** The step's words without the target, for the drag rule's line. */
function shortLabel(s) {
  if (s.kind === "move") return `Move ${s.feet} ft`;
  if (s.cleave) return "Cleave attack";
  if (s.ready) return `Ready: ${s.goalLabel}`;
  if (s.kind === "attack") return s.n > 1 ? `Attack ${s.k} of ${s.n}` : "Attack";
  if (s.kind === "ifHit") {
    const t = s.thing;
    if (s.result === "miss") return t.key === "graze" ? `Missed. Graze: ${t.mod} damage` : `Missed: no ${t.label}`;
    if (s.result === "hit") return s.done || !t.mastery ? t.label : `${t.label} (WM5E)`;
    return t.key === "graze" ? `If you miss: Graze ${t.mod} damage` : `If you hit: ${t.label}`;
  }
  if (s.goal === "baAttack") return s.nick ? "Light attack (Nick)" : "Bonus Action attack";
  if (s.goal === "grapple" || s.goal === "shove") return s.goalLabel;
  return goalName(s);
}

/** The words on the step's chip. */
export function chipLabel(s) {
  const words = shortLabel(s);
  if (s.kind === "attack" && !s.cleave && !s.ready && s.targetName) return `${words}, ${s.targetName}`;
  if (s.goal === "baAttack" && s.targetName) return `${words}, ${s.targetName}`;
  if ((s.goal === "grapple" || s.goal === "shove") && s.targetName) return `${words}: ${s.targetName}`;
  return words;
}

/** One Action and one Bonus Action: the attacks of one Attack action share it. Later ones are warned, never stopped. */
function withWarnings(steps) {
  const first = {};
  const words = { action: "No Action left", bonus: "No Bonus Action left" };
  return steps.map(({ warn, ...s }) => {
    if (!words[s.cost]) return s;
    const group = s.group ?? s.id;
    first[s.cost] ??= group;
    return first[s.cost] === group ? s : { ...s, warn: words[s.cost] };
  });
}

const same = (a, b) => a.goal === b.goal && !!a.ready === !!b.ready;

/**
 * A thing used from the sheet or a card on the creature's turn (05f 30.2): a done step, unless the row has it already.
 * attack: a weapon attack, part of the Attack action (n attacks).
 */
export function sheetUse(steps, { name, useId = null, cost, attack = false, n = 1 }) {
  if (attack && cost === "action") {
    if (steps.some(s => s.kind === "attack" && !s.rolled && !s.cleave)) return steps;
    const made = attackAction(steps, { goal: "attack", goalLabel: "Attack", use: name, useId, n, cost, things: [] });
    return withWarnings([...steps, ...made]);
  }
  if (cost !== "none" && steps.some(s => s.kind !== "move" && s.kind !== "ifHit" && (s.use === name || s.card === name || s.label === name || (useId && s.useId === useId)))) return steps;
  return withWarnings([...steps, {
    id: nextId(steps), kind: "goal", goal: null, goalLabel: name, label: name, sheet: true, use: null, useId,
    target: null, targetName: null, choice: null, card: null, needs: null, cost, done: true
  }]);
}

/** 0.82.0: a thing another module marked as used (sheetUse) is taken back: its done step leaves the row. */
export function takeBack(steps, name) {
  const next = steps.filter(s => !(s.sheet && s.label === name));
  return next.length === steps.length ? steps : withWarnings(next);
}

/** The step this Apply is about: the one pressed, the next attack still to make, or the same goal not yet rolled. */
function targetStep(steps, add) {
  const fromSheet = add.use ? steps.find(s => s.sheet && s.label === add.use) : null;
  if (fromSheet) return fromSheet;
  const pressed = add.editing ? steps.find(s => s.id === add.editing && s.kind !== "move" && s.kind !== "ifHit") : null;
  if (pressed && !pressed.rolled) return pressed;
  const mine = steps.filter(s => s.kind !== "move" && s.kind !== "ifHit" && !s.cleave && same(s, add));
  if (add.goal === "attack" && !add.ready) return mine.find(s => !s.done) ?? mine.filter(s => !s.rolled).at(-1) ?? null;
  return mine.filter(s => !s.rolled).at(-1) ?? null;
}

const picks = add => ({
  goal: add.goal, goalLabel: add.goalLabel, use: add.use ?? null, useId: add.useId ?? null, target: add.target ?? null,
  targetName: add.targetName ?? null, choice: add.choice ?? null, card: add.card ?? null, reach: add.reach ?? null,
  range: add.range ?? null, light: !!add.light, ...(add.unseen ? { unseen: add.unseen } : {})
});

/** A step for each attack of one Attack action, and the If you hit step after the first. */
function attackAction(steps, add) {
  const out = [];
  const n = add.ready ? 1 : add.n ?? 1;
  let prior = null;
  for (let k = 1; k <= n; k++) {
    const id = nextId([...steps, ...out]);
    out.push({ id, kind: "attack", ...picks(add), ready: !!add.ready, k, n, needs: prior, cost: k === 1 ? add.cost ?? "action" : "none", done: k === 1 });
    out[out.length - 1].group = out[0].id;
    if (k === 1 && add.things?.length && !add.ready) {
      out.push({ id: nextId([...steps, ...out]), kind: "ifHit", needs: id, cost: "none", done: false, thing: add.things[0], others: add.things.slice(1), target: add.target ?? null, targetName: add.targetName ?? null });
    }
    prior = id;
  }
  return out;
}

/** The steps after a goal was applied: its move(s) first, then what the goal itself adds. */
export function turnSteps(steps, add) {
  let out = steps.map(s => ({ ...s }));
  // The plan is replaced as a whole: so are the moves still to walk.
  if (add.moves) out = out.filter(s => s.kind !== "move" || s.done);
  const moveAt = out.length;
  const old = add.goal === "movement" || add.goal === "dash" ? null : targetStep(out, add);
  if (old) {
    const nick = old.goal === "baAttack" ? { nick: !!add.nick, cost: add.cost ?? old.cost } : {};
    Object.assign(old, picks(add), nick, { done: true });
    if (old.kind === "attack") {
      for (const h of out.filter(s => s.kind === "ifHit" && s.needs === old.id && !s.result)) {
        if (add.things?.length) Object.assign(h, { thing: add.things[0], others: add.things.slice(1), target: old.target, targetName: old.targetName });
      }
    }
  } else if (add.goal === "attack") {
    out.push(...attackAction(out, add));
  } else if (add.goal && add.goal !== "movement") {
    const step = { id: nextId(out), kind: "goal", ...picks(add), ready: !!add.ready, nick: !!add.nick, needs: null, cost: add.cost ?? "action", done: true };
    if (add.goal === "baAttack" && add.light) step.needs = out.filter(s => s.kind === "attack" && s.light).at(-1)?.id ?? null;
    // Grapple and Shove are Unarmed Strikes: each takes the place of an attack still to make.
    const spare = add.goal === "grapple" || add.goal === "shove" ? out.filter(s => s.kind === "attack" && !s.done && !s.cleave).at(-1) : null;
    if (spare) out.splice(out.indexOf(spare), 1, { ...step, id: spare.id, needs: spare.needs, cost: "none", group: spare.group });
    else out.push(step);
  }
  const moves = [];
  for (const m of add.moves ?? []) {
    moves.push({
      id: nextId([...out, ...moves]), kind: "move", goal: add.goal ?? null, goalLabel: add.goalLabel ?? null, useId: add.useId ?? null,
      choice: add.choice ?? null, card: add.card ?? null, target: add.target ?? null, targetAt: add.targetAt ?? null, reach: add.reach ?? null,
      needs: null, cost: "none", done: false, feet: m.feet
    });
  }
  // The first leg is walked before the goal, the others after it.
  if (moves.length) out.splice(old ? Math.max(0, out.indexOf(old)) : moveAt, 0, moves[0]);
  out.push(...moves.slice(1));
  return withWarnings(out);
}

/* ---- order, removal ---- */

/** The first step that stands before the one it needs, or null. */
const broken = steps => steps.find((s, i) => s.needs && steps.findIndex(x => x.id === s.needs) > i) ?? null;

export function moveStep(steps, id, toIndex) {
  const from = steps.findIndex(s => s.id === id);
  if (from < 0) return { steps, error: null };
  const out = [...steps];
  const [step] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(toIndex, out.length)), 0, step);
  const bad = broken(out);
  if (!bad) return { steps: withWarnings(out), error: null };
  return { steps, error: `${shortWant(bad)} needs ${shortWant(steps.find(s => s.id === bad.needs))} before it.` };
}

/** An If you hit step is named by what it does, whatever its state; the others by their short words. */
const shortWant = s => (s.cleave ? "Cleave attack" : s.kind === "ifHit" && s.thing.key === "cleave" ? "Cleave" : shortLabel(s));

/** A step still to do, and every step that needs it, leave the row. */
export function removeStep(steps, id) {
  const at = steps.find(s => s.id === id);
  if (!at || at.done) return steps;
  const gone = new Set([id]);
  for (let more = true; more;) {
    more = false;
    for (const s of steps) if (!gone.has(s.id) && !s.done && gone.has(s.needs)) { gone.add(s.id); more = true; }
  }
  return withWarnings(steps.filter(s => !gone.has(s.id)));
}

/* ---- 29.4 the roll and what follows ---- */

/** Once the hit or miss is known, the If you hit step (and Cleave's extra attack) follow. */
function settle(steps, h, hit) {
  h.result = hit ? "hit" : "miss";
  h.ask = false;
  const graze = h.thing.key === "graze";
  // Nothing to wait for: a miss, Graze on a hit, and what has no effect to watch.
  h.done = !hit || graze || !h.thing.land;
  if (hit && h.thing.key === "cleave" && !steps.some(s => s.cleave)) {
    const a = steps.find(s => s.id === h.needs);
    steps.splice(steps.indexOf(h) + 1, 0, { ...a, id: nextId(steps), cleave: true, needs: h.id, cost: "none", done: false, rolled: false, result: null, group: a?.group });
  }
}

/**
 * An attack roll: the oldest attack not yet rolled takes it. hit null: the card does not know (no single target).
 * A later attack without its own If you hit step gets one now, from things.
 */
export function recordRoll(steps, { useId = null, hit = null, things = [], target = null, targetName = null } = {}) {
  const out = steps.map(s => ({ ...s }));
  const open = out.filter(s => (s.kind === "attack" || s.goal === "baAttack") && !s.rolled);
  const a = open.find(s => s.useId === useId) ?? open[0];
  if (!a) return steps;
  Object.assign(a, { rolled: true, done: true, result: hit === null ? null : hit ? "hit" : "miss" });
  if (target) Object.assign(a, { target, targetName: targetName ?? a.targetName });
  let h = out.find(s => s.kind === "ifHit" && s.needs === a.id && !s.result);
  const once = t => ["cleave"].includes(t.key) && out.some(s => s.kind === "ifHit" && s.thing.key === t.key && s.result === "hit");
  if (!h && a.kind === "attack" && !a.cleave && things.length && !once(things[0])) {
    h = { id: nextId(out), kind: "ifHit", needs: a.id, cost: "none", done: false, thing: things[0], others: things.slice(1) };
    out.splice(out.indexOf(a) + 1, 0, h);
  }
  if (h) {
    Object.assign(h, { target: a.target, targetName: a.targetName });
    if (hit === null) h.ask = true;
    else settle(out, h, hit);
  }
  return withWarnings(out);
}

/** The Hit and Missed buttons. */
export function setResult(steps, id, hit) {
  const out = steps.map(s => ({ ...s }));
  const h = out.find(s => s.id === id && s.kind === "ifHit");
  if (!h) return steps;
  const a = out.find(s => s.id === h.needs);
  if (a) a.result = hit ? "hit" : "miss";
  settle(out, h, hit);
  return withWarnings(out);
}

/** Something happened on the map: a waiting If you hit step whose effect this is becomes done. */
export function landed(steps, { moved = null, on = null, status = [], effect = "" } = {}) {
  const set = new Set(status);
  return steps.map(s => {
    if (s.kind !== "ifHit" || s.result !== "hit" || s.done) return s;
    const land = s.thing.land ?? {};
    const hit = (land.moved && moved && moved === s.target)
      || (land.status && on === s.target && set.has(land.status))
      // WM5E marks the target or the attacker: either counts.
      || (land.name && on && norm(effect).includes(land.name));
    return hit ? { ...s, done: true } : s;
  });
}

/** Swap an If you hit step for another thing that fits the weapon. */
export function swapThing(steps, id, key) {
  return steps.map(s => {
    if (s.id !== id || s.kind !== "ifHit" || s.result) return s;
    const next = s.others.find(t => t.key === key);
    return next ? { ...s, thing: next, others: [s.thing, ...s.others.filter(t => t.key !== key)] } : s;
  });
}

/* ---- the flag, the budget, the redraw ---- */

/** This turn's steps: a row from another combat, round or turn is gone. */
export function turnFor(tokenDoc, combat) {
  const f = tokenDoc?.getFlag?.("flight-plan", "turn");
  const now = f && combat && f.combat === combat.id && f.round === combat.round && f.turn === combat.turn;
  return { steps: now ? f.steps ?? [] : [] };
}

export function budgetLine(steps, { moved = 0, planned = 0, speed = 0, reaction = false } = {}) {
  const used = cost => (steps.some(s => s.cost === cost) ? "used" : "left");
  return `Action ${used("action")} · Bonus Action ${used("bonus")} · Reaction ${reaction ? "used" : "left"} · ${Math.max(0, speed - moved - planned)} of ${speed} ft`;
}

/** Feet still to walk to stand within reach of a target this far away. */
export const moveFeet = (distance, reach = 5) => Math.max(0, distance - reach);

/** The second line of an attack still to make, and the red line when it cannot reach. */
export function attackNote({ prone = false, distance = 0, range = 5, moveBefore = false } = {}) {
  return {
    line: prone ? "Prone: Advantage within 5 ft, Disadvantage farther" : null,
    out: distance > range && !moveBefore ? "Out of reach: move first" : null
  };
}
