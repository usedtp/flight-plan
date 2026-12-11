/**
 * Can one token see another? Foundry's own visibility call uses every active vision source, so it can't answer
 * for one creature. This builds a temporary vision source for the observer and runs Foundry's detection modes
 * from it: walls, light, Darkvision, Blindsight, Truesight, See Invisibility, Blinded and Invisible.
 * Tremorsense is not sight (2024 PHB).
 */
import { log } from "./diag.mjs";
import { origin } from "./tokens.mjs";
import { visibilityTestConfig, visionBlindedStates, visionSourceData } from "./compat.mjs";

const OUT = ["unconscious", "dead"];

const senseRange = (actor, key) => {
  const s = actor?.system?.attributes?.senses;
  return Number(s?.ranges?.[key] ?? s?.[key]) || 0;
};

const configured = (tokenDoc, id) => {
  const d = tokenDoc.detectionModes;
  return Array.isArray(d) ? d.find(m => m.id === id) : d?.[id];
};

/** Detection mode id to range in scene units. */
export function sightModes(observer) {
  const out = new Map();
  const add = (id, range) => { if (range > (out.get(id) ?? 0)) out.set(id, range); };
  const dark = senseRange(observer.actor, "darkvision");
  const trueSight = senseRange(observer.actor, "truesight");
  add("lightPerception", Infinity);
  // A scene without token vision has no lighting rules: only walls and conditions count.
  add("basicSight", observer.parent?.tokenVision === false ? Infinity : Math.max(dark, trueSight));
  add("seeAll", trueSight);
  add("blindsight", senseRange(observer.actor, "blindsight"));
  for (const id of ["seeInvisibility", "seeAll", "blindsight"]) {
    const m = configured(observer, id);
    if (m && m.enabled !== false) add(id, m.range === null ? Infinity : Number(m.range) || 0);
  }
  return out;
}

const place = p => ({ x: p.x, y: p.y, elevation: p.elevation, width: p.width, height: p.height, shape: p.shape });
const defined = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

/**
 * @param {TokenDocument} observer
 * @param {TokenDocument} target
 * @param {object} [p]
 * @param {object} [p.from]       observer position to test from (default: where it is)
 * @param {object} [p.to]         target position to test (default: where it is)
 * @param {boolean} [p.unhidden]  ignore Invisible and Hiding: is there a line of sight at all?
 * @returns {boolean|null}  null when it can't be worked out (the scene is not on this canvas)
 */
export function canSee(observer, target, { from = null, to = null, unhidden = false } = {}) {
  if (!observer?.actor || !target) return null;
  if (OUT.some(s => observer.actor.statuses?.has(s))) return false;
  if (!globalThis.canvas?.ready || observer.parent?.id !== canvas.scene?.id || !observer.object || !target.object) return null;
  const Source = CONFIG.Canvas?.visionSourceClass;
  const modes = CONFIG.Canvas?.detectionModes;
  if (!Source || !modes) return null;
  let source = null;
  try {
    const token = observer.object;
    source = new Source({ sourceId: `flight-plan.sight.${observer.id}`, object: token });
    const eye = observer.getVisionOrigin(defined(place(from ?? origin(observer))));
    const far = canvas.dimensions.maxR;
    const data = visionSourceData(token);
    if (!data) return null;
    Object.assign(source.blinded, visionBlindedStates(token));
    // initialize() only: add() would register the source on the canvas.
    source.initialize({ ...data, x: eye.x, y: eye.y, elevation: eye.elevation, angle: 360, radius: far, lightRadius: far, disabled: false, preview: false });
    const points = target.getVisibilityTestPoints(defined(place(to ?? origin(target))));
    const config = visibilityTestConfig(points, { tolerance: 0, object: unhidden ? null : target.object });
    if (!config) return null;
    return [...sightModes(observer)].some(([id, range]) => !!modes[id]?.testVisibility(source, { enabled: true, range }, config));
  } catch (err) {
    log().error("sight test failed", err, { observer: observer.uuid, target: target.uuid });
    return null;
  } finally {
    try { source?.destroy(); } catch (err) { log().warn("sight test: could not remove the vision source", { message: err.message }); }
  }
}
