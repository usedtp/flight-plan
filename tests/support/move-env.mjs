// The movement world shared by tests/movement, features, jump, walls, scenarios and teleport (replaces the copy each
// file sliced from movement.mjs). Built on flightWorld (test kit v2). Every test file gets a fresh one in its process.
import { flightWorld, GRID } from "./world.mjs";

/** table-rules stand-in: set hub.active before F.registerHouseRules(); its register calls land in hubCalls. */
export const hubCalls = [];
export const hub = { id: "table-rules", active: false, api: { register: (...a) => hubCalls.push(a) } };
export const env = flightWorld({ hub });
export const { game } = globalThis;
export const scene = env.gridScene({ _id: "s1" });
export const combat = env.combatOn(scene);
export const chat = game.messages;
export { GRID };

export const F = await import("../../scripts/features.mjs");
export const R = await import("../../scripts/reaction.mjs");
export const O = await import("../../scripts/override.mjs");
export const C = await import("../../scripts/checks.mjs");
export const E = await import("../../scripts/execute.mjs");
export const T = await import("../../scripts/tokens.mjs");
export const TR = await import("../../scripts/movement-traits.mjs");
export const M = await import("../../scripts/movement-core.mjs");
export const P = await import("../../scripts/pricing.mjs");
export const CN = await import("../../scripts/constraints.mjs");
export const CP = await import("../../scripts/compel.mjs");
export const SP = await import("../../scripts/spaces.mjs");
F.registerFeatureSettings();

/** Errors the module logged, as [label, message]. */
export const errors = () => env.errors();
/** Registration data of one of this module's settings. */
export const settingDef = key => env.settingDefs.get(`flight-plan.${key}`);
export const setSetting = env.setSetting;

/** Hook handlers registered by name, in order; drop(name) removes them all. */
export const hooks = {
  get: name => [...env.hooks.values()].filter(h => h.name === name).map(h => h.fn),
  drop: name => { for (const [id, h] of env.hooks) if (h.name === name) env.hooks.delete(id); },
  /** [name, handlers] for every hooked name. */
  *[Symbol.iterator]() {
    const by = new Map();
    for (const h of env.hooks.values()) by.set(h.name, [...(by.get(h.name) ?? []), h.fn]);
    yield* by;
  }
};

/** A combatant token (in the combat, not its turn). */
export function makeToken(opts) {
  const t = env.mover(scene, opts);
  combat.join(t);
  return t;
}
/** Empty scene, combat, chat, logs and notes; settings back to defaults; the GM signed in. */
export function reset() {
  for (const coll of [scene.tokens, combat.combatants, game.messages, game.actors]) coll.clear();
  combat.turnOf(null);
  env.logged.length = 0; env.notes.length = 0; env.rollQueue.length = 0;
  env.resetSettings();
  env.setUser("gm");
}

/** Replaces an actor's items with real kit items (a name or item data each). */
export function setItems(actor, list) {
  actor.items.clear();
  for (const d of list) env.item(actor, typeof d === "string" ? { name: d } : d);
}

export const at = (x, y = 0) => ({ x: x * GRID, y: y * GRID });
/** Lets async hook handlers and queued work finish. */
export const tick = () => env.settle();
export const oas = () => chat.filter(m => m.flags["flight-plan"]?.kind === "oa");
// 5 ft per step; crawl, and climb or swim without that speed, cost double.
export function mover(opts) {
  const t = makeToken(opts);
  t.measureMovementPath = steps => {
    let cost = 0;
    const speeds = t.actor.system.attributes.movement.speeds;
    return { waypoints: steps.map((s, i) => {
      if (i) cost += s.action === "crawl" || (["climb", "swim"].includes(s.action) && !speeds[s.action]) ? 10 : 5;
      return { cost, distance: i * 5 };
    }) };
  };
  // KIT-GAP: Actor#toggleStatusEffect.
  t.actor.toggleStatusEffect = async (id, { active }) => { if (active) t.actor.statuses.add(id); else t.actor.statuses.delete(id); };
  return t;
}
export const go = (t, points, extra = {}) => E.executePlan({ tokenUuid: t.uuid, waypoints: points, from: "gm", ...extra });
