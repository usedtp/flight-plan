/**
 * Every private (underscore) Foundry and dnd5e call Flight Plan makes, in one place (FP-12). A core or system update
 * can rename or remove any of them, so each wrapper checks the member is there and returns the answer its callers
 * already handle when it is not. Outside the versions these were written for, the first call logs that they are
 * untested. Leaf file: imports diag.mjs only. The self-test checks each one is present (selftest.mjs, "private APIs").
 */
import { log } from "./diag.mjs";

/** Major versions these calls were written and tested for. */
export const TESTED = { core: [14], system: [6] };

const major = v => Number(String(v ?? "").split(".")[0]) || null;
const noted = new Set();
/** Once per session per key: the logger's "unclear" where the logger has it. */
const note = (key, msg, data) => {
  if (noted.has(key)) return;
  noted.add(key);
  const l = log();
  if (l.unclear) l.unclear(key, msg, data); else l.warn(msg, data);
};

/**
 * The value that deletes a field in an update: `{ "flags.x.y": deleted() }`. Foundry v14's global `_del`
 * (foundry.data.operators.ForcedDeletion); the old "-=key" keys are deprecated in v14 and gone in v16.
 */
export const deleted = () => globalThis._del ?? globalThis.foundry?.data?.operators?.ForcedDeletion?.create?.();

/** Logs once when Foundry or dnd5e is a major version these calls were not tested on. Unknown versions pass. */
export function checkVersions(world = globalThis.game) {
  const core = major(world?.release?.generation ?? world?.version);
  const system = world?.system?.id === "dnd5e" ? major(world.system.version) : null;
  const off = [];
  if (core && !TESTED.core.includes(core)) off.push(`Foundry ${core}`);
  if (system && !TESTED.system.includes(system)) off.push(`dnd5e ${system}`);
  if (off.length) note("compat.version", `private Foundry and dnd5e calls are untested on ${off.join(" and ")}; sight and falling may misjudge`, { tested: TESTED });
  return !off.length;
}

const missing = (name, data) => { checkVersions(); note(`compat.${name}`, `${name} is missing in this Foundry or dnd5e version`, data); };

/* ---- Sight (sight.mjs): Foundry core ---- */

/** Token#_getVisionBlindedStates: which blindness states apply. {} when missing (sight then ignores Blinded). */
export function visionBlindedStates(token) {
  if (typeof token?._getVisionBlindedStates !== "function") { missing("Token._getVisionBlindedStates"); return {}; }
  return token._getVisionBlindedStates() ?? {};
}

/** Token#_getVisionSourceData: the vision source data for this token, or null when missing (no sight test). */
export function visionSourceData(token) {
  if (typeof token?._getVisionSourceData !== "function") { missing("Token._getVisionSourceData"); return null; }
  return token._getVisionSourceData();
}

/** CanvasVisibility#_createVisibilityTestConfig, or null when missing (no sight test). */
export function visibilityTestConfig(points, options) {
  const v = globalThis.canvas?.visibility;
  if (typeof v?._createVisibilityTestConfig !== "function") { missing("CanvasVisibility._createVisibilityTestConfig"); return null; }
  return v._createVisibilityTestConfig(points, options);
}

/* ---- Floors and falling (surface.mjs, pricing.mjs, mounts.mjs, execute.mjs): dnd5e ---- */

/** TokenDocument#_findSupportingSurface: elevation of the floor under a position; 0 when missing. */
export function supportingSurface(tokenDoc, position) {
  if (typeof tokenDoc?._findSupportingSurface !== "function") { if (tokenDoc) missing("TokenDocument._findSupportingSurface"); return 0; }
  return tokenDoc._findSupportingSurface({ position })?.elevation ?? 0;
}

/** Does this dnd5e have TokenDocument#_isFalling? Without it Flight Plan prices no falls. */
export const hasFalling = tokenDoc => {
  if (typeof tokenDoc?._isFalling === "function") return true;
  if (tokenDoc) missing("TokenDocument._isFalling");
  return false;
};

/** TokenDocument#_isFalling at a position (or where it is); false when missing. */
export function isFalling(tokenDoc, options) {
  return hasFalling(tokenDoc) ? !!tokenDoc._isFalling(options) : false;
}

/** Actor#_falling: the promise dnd5e keeps while it settles a fall after a move. Resolves at once when missing. */
export async function fallSettled(actor) {
  await actor?._falling;
}

/** Self-test: name of each private member, and whether it is present here. */
export function privateApis({ token, tokenDoc } = {}) {
  return [
    ["Token._getVisionBlindedStates", typeof token?._getVisionBlindedStates === "function"],
    ["Token._getVisionSourceData", typeof token?._getVisionSourceData === "function"],
    ["CanvasVisibility._createVisibilityTestConfig", typeof globalThis.canvas?.visibility?._createVisibilityTestConfig === "function"],
    ["TokenDocument._findSupportingSurface", typeof tokenDoc?._findSupportingSurface === "function"],
    ["TokenDocument._isFalling", typeof tokenDoc?._isFalling === "function"],
    ["_del (ForcedDeletion, deletes flags)", !!globalThis.foundry?.data?.operators?.ForcedDeletion && globalThis._del instanceof globalThis.foundry.data.operators.ForcedDeletion]
  ];
}
