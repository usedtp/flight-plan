/**
 * The screen shows what the familiar sees (05d section 24, B122). Foundry shows only the selected token's vision
 * (token.mjs:985-1003), so each client adds the familiar's vision itself. Nothing is written to any document.
 * The decision is the pure viewWanted in familiar-sight-core.mjs.
 */
import { log } from "./diag.mjs";
import { familiarOf, familiarSightMode, fresh, lookOf } from "./familiar-sight.mjs";
import { isBonusSpell, needsSightFor, SIGHT_REACH, viewWanted } from "./familiar-sight-core.mjs";
import { incapacitated } from "./companion-core.mjs";
import { isTurnOf, tokenDistance } from "./tokens.mjs";
import { session } from "./planner-state.mjs";
import { SPELL_GOALS } from "./planner-view.mjs";

/** Token id to true (an extra vision source) or false (switched off), for this client. */
const wanted = new Map();
const PATCHED = Symbol("flight-plan.familiarView");
let failed = false;

/** An own property on the token, never the prototype: the other tokens and modules are not touched. */
export function patchToken(token) {
  if (!token || token[PATCHED] || typeof token._isVisionSource !== "function") return;
  const base = token._isVisionSource;
  token._isVisionSource = function () {
    const want = wanted.get(this.document.id);
    if (want === false) return false;
    if (want === true && canvas.visibility.tokenVision && this.hasSight && this.document.level === canvas.level.id
      && (!this.document.hidden || game.user.isGM)) return true;
    return base.call(this);
  };
  token[PATCHED] = true;
}

/** The Targets step open on this client for this caster: {open, spell}. */
function targetsStep(caster) {
  const s = session;
  if (!s || s.tokenDoc.id !== caster.id || s.when === "ready" || !SPELL_GOALS.includes(s.goal)
    || !["single", "multiple"].includes(s.choice) || !s.pick.card) return { open: false, spell: "" };
  return { open: true, spell: s.pick.card };
}

/** viewWanted's answer for one controlled token, with its familiar; null when it has none here. */
function viewOf(caster, mode) {
  const fam = familiarOf(caster);
  if (!fam?.object) return null;
  const { open, spell } = targetsStep(caster);
  const lookFresh = fresh(caster, lookOf(caster));
  const awake = !incapacitated(fam.actor) && !fam.actor.statuses?.has("unconscious");
  const view = viewWanted({
    selected: true, mode, targetsOpen: open, sightSpell: needsSightFor(spell), lookFresh,
    famUsable: awake && tokenDistance(caster, fam) <= SIGHT_REACH, famHasSight: !!fam.object.hasSight,
    bonusOk: isTurnOf(caster) ? !isBonusSpell(spell) : lookFresh
  });
  return { fam, view };
}

/** Tokens whose entry changed build or drop their vision source, then the canvas redraws what is seen. */
function apply(next) {
  const changed = new Set([...wanted.keys(), ...next.keys()].filter(id => wanted.get(id) !== next.get(id)));
  wanted.clear();
  for (const [id, want] of next) wanted.set(id, want);
  if (!changed.size) return;
  for (const id of changed) {
    const token = canvas.tokens.get(id);
    if (!token) continue;
    patchToken(token);
    token.initializeVisionSource();
  }
  canvas.perception.update({ initializeVisionModes: true, refreshVision: true, refreshLighting: true, refreshSounds: true });
}

/** Run on every bar draw: select, move, look flag, turn, Targets step and the setting all redraw the bar. */
export function refreshView() {
  if (!globalThis.canvas?.ready || !canvas.tokens) return;
  try {
    const next = new Map();
    const mode = familiarSightMode();
    if (mode !== "off") {
      for (const o of canvas.tokens.controlled ?? []) {
        const r = viewOf(o.document, mode);
        if (!r) continue;
        if (r.view.familiar) next.set(r.fam.id, true);
        if (!r.view.own) next.set(o.document.id, false);
      }
    }
    apply(next);
  } catch (err) {
    if (!failed) log().error("familiar view failed: showing Foundry's normal vision", err);
    failed = true;
    try { apply(new Map()); } catch { wanted.clear(); /* already reported */ }
  }
}

/** A new canvas draws new tokens: start empty. */
export function resetView() {
  wanted.clear();
  failed = false;
  for (const token of canvas.tokens?.placeables ?? []) patchToken(token);
}
