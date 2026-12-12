// flight-plan's world for Node tests: usedtp-logger test kit v2 (installWorld) plus what the kit does not model yet.
// Every addition here is marked KIT-GAP: it belongs in the kit, and goes there when the kit grows it.
//   import { flightWorld } from "./support/world.mjs";
//   const env = flightWorld();                        // GM "gm" signed in, player "p1"
//   const scene = env.gridScene();                    // on the canvas, 100 px squares of 5 ft
//   const pc = env.mover(scene, { id: "pc", x: 0 });  // a TokenDocument that walks the grid
import { installWorld, OWNERSHIP } from "usedtp-logger/test-kit";

export { OWNERSHIP };
export const GRID = 100;
export const MODULE = "flight-plan";

/**
 * @param {object} [o] installWorld options, plus:
 * @param {object} [o.hub] table-rules module stand-in ({ active, api }); omit for none
 */
export function flightWorld(o = {}) {
  const env = installWorld({
    users: [{ id: "gm", name: "GM", isGM: true }, { id: "p1", name: "Player" }, { id: "player", name: "player" }],
    me: "gm",
    modules: { [MODULE]: { id: MODULE, active: true, version: "0.0.0-test" }, ...(o.hub ? { "table-rules": o.hub } : {}) },
    ...o
  });
  const g = globalThis.game;

  // KIT-GAP: User#isActiveGM (Foundry v14 getter).
  for (const u of g.users.contents) Object.defineProperty(u, "isActiveGM", { get() { return g.users.activeGM === this; }, configurable: true });

  // KIT-GAP: game.settings.settings (the registry) and the registration data (config, onChange, choices).
  env.settingDefs = new Map();
  const register = g.settings.register;
  g.settings.register = (m, k, data = {}) => { env.settingDefs.set(`${m}.${k}`, data); register(m, k, data); };
  g.settings.settings = { has: key => env.settingDefs.has(key), get: key => env.settingDefs.get(key) };
  /** Sets this module's setting at once (game.settings.set's store write is synchronous in the kit). */
  env.setSetting = (key, value) => { g.settings.set(MODULE, key, value); };
  /** Puts every registered setting back to its default. */
  env.resetSettings = () => { for (const [key, data] of env.settingDefs) env.store.set(key, structuredClone(data.default)); };

  // KIT-GAP: dnd5e and token movement config the code reads.
  globalThis.CONST.GRID_TYPES = { GRIDLESS: 0, SQUARE: 1 };
  globalThis.CONFIG.DND5E = {
    movementTypes: { walk: {}, climb: { walkFallback: true }, swim: { walkFallback: true }, fly: {}, burrow: {} },
    abilities: { str: { label: "Strength" }, dex: { label: "Dexterity" } }, skills: {}
  };
  globalThis.CONFIG.Token = { movement: { actions: { walk: {}, crawl: {}, climb: {}, swim: {}, fly: {}, burrow: {}, jump: {}, blink: { teleport: true } } } };

  // KIT-GAP: ChatMessage.getWhisperRecipients("GM").
  globalThis.ChatMessage.getWhisperRecipients = () => g.users.filter(u => u.isGM);
  // KIT-GAP: browser globals the UI files touch at load.
  globalThis.window ??= { addEventListener() {} };
  globalThis.foundry.applications.api ??= { ApplicationV2: class {}, DialogV2: {} };

  /** A scene on the canvas whose grid measures 5 ft squares (5e equidistant diagonals). */
  env.gridScene = (data = {}) => {
    const scene = env.scene({ name: "Grid", ...data });
    env.view(scene);
    // KIT-GAP: canvas.grid measuring.
    Object.assign(globalThis.canvas.grid, {
      getCenterPoint: c => ({ x: c.j * GRID + GRID / 2, y: c.i * GRID + GRID / 2 }),
      getOffset: p => ({ i: Math.floor(p.y / GRID), j: Math.floor(p.x / GRID) }),
      measurePath: ([a, b]) => ({ distance: Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) / GRID * 5 })
    });
    return scene;
  };

  /**
   * A token that moves on the grid: an actor (owned by p1 when owner) and its TokenDocument, with the v14 movement API
   * the code calls. KIT-GAP: getCompleteMovementPath, measureMovementPath, move, movementHistory, _source.
   * move() changes x and y directly (no updateToken or moveToken hook), as the old mocks did.
   */
  env.mover = (scene, { id, x = 0, y = 0, disposition = 1, speed = 30, owner = true, statuses = [], actor: actorData = {}, ...tokenData } = {}) => {
    const actor = env.actor({
      _id: `a-${id}`, name: id, type: owner ? "character" : "npc", owners: owner ? ["p1", "player"] : [],
      ...actorData,
      system: { attributes: { inspiration: false, hp: { value: 10, max: 10 }, movement: { speeds: { walk: speed } } }, ...actorData.system }
    });
    actor.statuses = new Set(statuses); // KIT-GAP: Actor#statuses
    actor.sheet = { render() {} };
    const t = env.token(scene, actor, { _id: id, name: id, x, y, disposition, ...tokenData });
    Object.defineProperties(t, {
      hasPlayerOwner: { get() { return owner; }, configurable: true }, // KIT-GAP: TokenDocument#hasPlayerOwner
      // A live view: tests and stubs that write _source.x move the token, as an update would.
      _source: { get() {
        const view = {};
        for (const k of ["x", "y", "elevation", "width", "height", "shape"]) {
          Object.defineProperty(view, k, { get: () => t[k] ?? 0, set: v => { t[k] = v; }, enumerable: true });
        }
        return view;
      }, configurable: true }
    });
    Object.assign(t, {
      movementHistory: [], moves: 0,
      getOccupiedGridSpaceOffsets: (d = t) => [{ i: Math.round(d.y / GRID), j: Math.round(d.x / GRID) }],
      // Straight-line steps, one square at a time.
      getCompleteMovementPath(path) {
        const out = [{ ...path[0], intermediate: false }];
        for (let k = 1; k < path.length; k++) {
          let a = out.at(-1); const b = path[k];
          while (a.x !== b.x || a.y !== b.y) {
            const nx = a.x + Math.sign(b.x - a.x) * GRID, ny = a.y + Math.sign(b.y - a.y) * GRID;
            a = { ...b, x: nx, y: ny, intermediate: !(nx === b.x && ny === b.y) };
            out.push(a);
          }
        }
        return out;
      },
      // perStep ft a square (5 unless the test sets it).
      measureMovementPath: steps => {
        const per = t.perStep ?? 5;
        return { waypoints: steps.map((s, i) => ({ cost: i * per, distance: i * 5 })), cost: (steps.length - 1) * per, distance: (steps.length - 1) * 5 };
      },
      async move(piece) {
        const end = piece.at(-1);
        const squares = Math.max(Math.abs(end.x - t.x), Math.abs(end.y - t.y)) / GRID;
        t.x = end.x; t.y = end.y;
        t.movement = { id: `${id}-${++t.moves}` };
        for (let i = 0; i < squares; i++) t.movementHistory.push({ cost: t.perStep ?? 5, movementId: t.movement.id });
        return true;
      },
      async revertRecordedMovement(mid) { t.reverted = [...(t.reverted ?? []), mid]; return true; }
    });
    // KIT-GAP: Token (placeable) movement measuring; code asks tokenDoc.object first. Reads what the test set on the doc.
    if (t.object) {
      Object.defineProperties(t.object, {
        measureMovementPath: { get: () => t.measureMovementPath, configurable: true },
        createTerrainMovementPath: { get: () => t.createTerrainMovementPath, configurable: true }
      });
    }
    return t;
  };

  /** A started combat on scene; join(token) adds its combatant, turnOf(token) makes it current. */
  env.combatOn = scene => {
    const combat = new globalThis.Combat({ _id: "c1", active: true, started: true, round: 1, turn: 0, scene: scene.id });
    g.combats.set(combat.id, combat);
    // KIT-GAP: Combat#scene is the Scene document in Foundry (the kit keeps the id).
    Object.defineProperty(combat, "scene", { get: () => scene, set() {}, configurable: true });
    combat.join = t => {
      const c = new globalThis.Combatant({ _id: `cb-${t.id}`, tokenId: t.id, sceneId: scene.id, actorId: t.actorId }, { parent: combat });
      combat.combatants.set(c.id, c);
      return c;
    };
    combat.turnOf = t => { combat.current = { combatantId: t ? `cb-${t.id}` : null, round: combat.round }; };
    return combat;
  };

  // KIT-GAP: ui.combat, the combat tracker app: the combat it shows and how often it redrew.
  globalThis.ui.combat = { viewed: null, renders: 0, render() { this.renders++; } };
  /**
   * KIT-GAP: the combat tracker's rendered rows (no DOM in Node). One row per combatant with a .token-name part;
   * what code inserts is kept as HTML: root.html(combatantId) reads it back.
   */
  env.trackerRoot = combat => {
    const rows = new Map();
    for (const cb of Array.from(combat.combatants)) {
      const name = { html: "", insertAdjacentHTML(where, html) { this.html += html; } };
      rows.set(cb.id, {
        dataset: { combatantId: cb.id }, name,
        querySelector: sel => (sel === ".token-name" ? name : sel.startsWith(".") && name.html.includes(sel.slice(1)) ? {} : null)
      });
    }
    return {
      querySelectorAll: () => [...rows.values()],
      querySelector: sel => rows.get(/data-combatant-id="([^"]+)"/.exec(sel)?.[1]) ?? null,
      html: id => rows.get(id)?.name.html ?? ""
    };
  };

  /** Errors the module logged, as [label, error message] (guard logs "<label> failed"). */
  env.errors = () => env.logged.filter(l => l.level === "error").map(l => [String(l.msg).replace(/ failed$/, ""), l.err?.message]);
  return env;
}
