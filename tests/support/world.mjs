// flight-plan's world for Node tests: usedtp-logger test kit v2 (installWorld) plus what the kit does not model yet.
// Every addition here is marked KIT-GAP: it belongs in the kit, and goes there when the kit grows it.
//   import { flightWorld } from "./support/world.mjs";
//   const env = flightWorld();                        // GM "gm" signed in, player "p1"
//   const scene = env.gridScene();                    // on the canvas, 100 px squares of 5 ft
//   const pc = env.mover(scene, { id: "pc", x: 0 });  // a TokenDocument that walks the grid
import { dnd5e2024, installWorld, OWNERSHIP } from "usedtp-logger/test-kit";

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


  // User#isActiveGM, the settings registry (game.settings.settings), getWhisperRecipients, DialogV2, ui.combat,
  // grid constants and Combat#scene as the Scene document are the kit's.
  env.settingDefs = g.settings.settings;
  /** Sets this module's setting at once (game.settings.set's store write is synchronous in the kit). */
  env.setSetting = (key, value) => { g.settings.set(MODULE, key, value); };
  /** Puts every registered setting back to its default. */
  env.resetSettings = () => { for (const [key, data] of env.settingDefs) env.store.set(key, structuredClone(data.default)); };

  // KIT-GAP: dnd5e and token movement config the code reads.
  globalThis.CONFIG.DND5E = {
    movementTypes: { walk: {}, climb: { walkFallback: true }, swim: { walkFallback: true }, fly: {}, burrow: {} },
    abilities: { str: { label: "Strength" }, dex: { label: "Dexterity" } }, skills: {}
  };
  globalThis.CONFIG.Token = { movement: { actions: { walk: {}, crawl: {}, climb: {}, swim: {}, fly: {}, burrow: {}, jump: {}, blink: { teleport: true } } } };

  // KIT-GAP: how many handlers are registered for a hook name, so a wiring test can see a hook was registered.
  const live = new Map();
  const { on, once, off } = globalThis.Hooks;
  globalThis.Hooks.on = (name, fn) => { const hid = on(name, fn); live.set(hid, name); return hid; };
  globalThis.Hooks.once = (name, fn) => { const hid = once(name, (...a) => { live.delete(hid); return fn(...a); }); live.set(hid, name); return hid; };
  globalThis.Hooks.off = (name, hid) => { live.delete(hid); return off(name, hid); };
  env.hookCount = name => [...live.values()].filter(n => n === name).length;

  // KIT-GAP: browser globals the UI files touch at load.
  globalThis.window ??= { addEventListener() {} };

  /** A scene on the canvas whose grid measures 5 ft squares (5e equidistant diagonals). */
  env.gridScene = (data = {}) => {
    const scene = env.scene({ name: "Grid", ...data });
    env.view(scene);
    // KIT-GAP: Canvas#animatePan and Canvas#ping, recorded so a test can see where the canvas went.
    Object.assign(globalThis.canvas, { pans: [], pings: [], async animatePan(p) { this.pans.push(p); }, ping(p) { this.pings.push(p); } });
    // canvas.grid measuring (getCenterPoint, getOffset, measurePath) is the kit's.
    // KIT-GAP: Regions made with their behaviors, firing createRegion as Foundry does.
    const create = scene.createEmbeddedDocuments.bind(scene);
    scene.createEmbeddedDocuments = async (type, data, options) => {
      if (type !== "Region") return create(type, data, options);
      const made = data.map(d => env.area(scene, { name: d.name, behaviors: d.behaviors ?? [] }));
      for (const r of made) globalThis.Hooks.callAll("createRegion", r, options ?? {}, globalThis.game.user.id);
      return made;
    };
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
    // KIT-GAP: Actor#toggleStatusEffect, kept to the statuses Set.
    actor.toggleStatusEffect ??= async (status, { active = !actor.statuses.has(status) } = {}) => {
      if (active) actor.statuses.add(status); else actor.statuses.delete(status);
      return active;
    };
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

  /**
   * KIT-GAP: a Region with its RegionBehaviors (the kit has Regions but not their behaviors or shape).
   * inside(point) stands in for Region#polygonTree.testPoint; a behavior's system.types is a Set, as dnd5e's SetField.
   */
  env.area = (scene, { name, inside = () => false, behaviors = [] } = {}) => {
    const region = env.placeable(scene, "Region", { name });
    const typed = (b, k) => {
      const made = { id: `b${k}`, ...b };
      made.system = Object.assign({}, b.system, { types: new Set(b.system?.types ?? []) });
      return made;
    };
    const list = behaviors.map(typed);
    Object.defineProperty(list, "contents", { get: () => list });
    Object.assign(region, {
      polygonTree: { testPoint: inside },
      behaviors: list,
      async createEmbeddedDocuments(type, data) { const made = data.map((d, k) => typed(d, list.length + k)); list.push(...made); return made; },
      async updateEmbeddedDocuments(type, updates) {
        for (const u of updates) { const b = list.find(x => x.id === u._id); if (b && u["system.types"]) b.system.types = new Set(u["system.types"]); }
        return updates;
      }
    });
    return region;
  };

  /** A started combat on scene; join(token) adds its combatant, turnOf(token) makes it current. */
  env.combatOn = scene => {
    const combat = new globalThis.Combat({ _id: "c1", active: true, started: true, round: 1, turn: 0, scene: scene.id });
    g.combats.set(combat.id, combat);
    combat.join = t => {
      const c = new globalThis.Combatant({ _id: `cb-${t.id}`, tokenId: t.id, sceneId: scene.id, actorId: t.actorId }, { parent: combat });
      combat.combatants.set(c.id, c);
      return c;
    };
    combat.turnOf = t => { combat.current = { combatantId: t ? `cb-${t.id}` : null, round: combat.round }; };
    return combat;
  };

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

  /**
   * KIT-GAP: the combat tracker's header (no DOM in Node). A header with Foundry's right-hand control buttons;
   * a button inserted there is parsed into a small element (attributes, classes, disabled, hidden, click listener).
   * env.onPage(...roots) makes document.querySelectorAll find their buttons, as the browser would.
   */
  env.trackerHeader = ({ controls = true } = {}) => {
    const host = { kids: [] };
    const sidebar = () => globalThis.ui.sidebar;
    const shown = () => !sidebar() || (sidebar().tabGroups.primary === "combat" && sidebar().expanded !== false);
    const element = html => {
      const open = html.slice(0, html.indexOf(">") + 1); // the button's own tag, not the svg inside it
      const attrs = Object.fromEntries([...open.matchAll(/\s([a-z-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
      const classes = new Set((attrs.class ?? "").split(" ").filter(Boolean));
      const el = {
        html, attrs, listeners: {}, hidden: false, disabled: / disabled>/.test(open),
        classList: { contains: c => classes.has(c), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) },
        get className() { return [...classes].join(" "); },
        getAttribute: k => attrs[k] ?? null, setAttribute: (k, v) => { attrs[k] = String(v); },
        addEventListener(type, fn) { this.listeners[type] = fn; },
        // The drawn icon has the size its width and height attributes give it; the host is the header's controls.
        // A tab the sidebar does not show, or a collapsed sidebar, lays nothing out: 0 x 0, as in the browser.
        querySelector: sel => ((sel === "svg" && html.includes("<svg")) || (sel === "svg.fp-winged-d20" && html.includes('<svg class="fp-winged-d20"')) ? { getBoundingClientRect: () => (shown() ? { width: 27, height: 18 } : { width: 0, height: 0 }) } : null),
        closest: sel => (sel.includes(".encounter-controls") ? host : null),
        remove() { host.kids = host.kids.filter(k => k !== el); },
        click() {
          if (this.disabled) return undefined;
          const event = { stopped: false, prevented: false, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; } };
          this.lastEvent = event;
          return this.listeners.click?.(event);
        }
      };
      return el;
    };
    host.insertAdjacentHTML = (where, html) => { const el = element(html); el.where = where; host.kids.push(el); };
    host.querySelector = sel => (sel === ".fp-bar-button" ? host.kids.find(k => k.classList.contains("fp-bar-button")) ?? null : null);
    const root = {
      host,
      // controls: false is a header with none of Foundry's control groups: the button goes first in the tracker.
      querySelector: sel => (sel === ".encounter-controls .control-buttons.right" && controls ? host : host.querySelector(sel)),
      insertAdjacentHTML: (where, html) => host.insertAdjacentHTML(where, html),
      addEventListener() {}, // Show's one click listener on the tracker (show.mjs)
      querySelectorAll: sel => host.kids.filter(k => sel === ".fp-bar-button" && k.classList.contains("fp-bar-button")),
      buttons: () => host.kids.filter(k => k.classList.contains("fp-bar-button"))
    };
    return root;
  };
  env.onPage = (...roots) => {
    globalThis.document = { querySelectorAll: sel => roots.flatMap(r => r.querySelectorAll(sel)) };
  };
  /**
   * KIT-GAP: the page a live step looks at: the sidebar tracker's element is `root`, and the Flight Plan bar is on
   * the page while this user's barHidden setting is empty (no DOM in Node, so the bar is a stand-in).
   */
  env.livePage = (root, { onBar = () => null } = {}) => {
    env.onPage(root);
    globalThis.document.getElementById = id => (id === "flight-plan-panel" && !g.settings.get(MODULE, "barHidden") ? { id } : null);
    // onBar(selector): what the bar shows for a selector the step looks for, or null.
    globalThis.document.querySelector = sel => onBar(sel);
    // The planner's key listeners on the page.
    globalThis.document.addEventListener = () => {};
    globalThis.document.removeEventListener = () => {};
    globalThis.ui.combat.element = root;
    // KIT-GAP: the sidebar's tabs, on Chat as during a self-test run (its whispers land there).
    globalThis.ui.sidebar = {
      tabGroups: { primary: "chat" }, expanded: true,
      changeTab(name, group) { this.tabGroups[group] = name; }, expand() { this.expanded = true; }, collapse() { this.expanded = false; }
    };
  };

  /**
   * KIT-GAP: PIXI and the canvas layers the planner draws on, and its click listeners (no DOM in Node). Drawing is
   * never what a test using this checks. Same stand-in as tests/planner-gone.test.mjs.
   */
  env.plannerCanvas = ({ layers = false } = {}) => {
    const noop = () => new Proxy(function () {}, { set: () => true, get: (o, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : k === "children" ? [] : noop()), apply: () => noop(), construct: () => noop() });
    globalThis.PIXI = noop();
    globalThis.window.removeEventListener ??= () => {};
    Object.assign(globalThis.canvas, { app: { view: { style: {} } }, interface: noop(), stage: noop() });
    if (!layers) return;
    // KIT-GAP: PIXI.Container keeping its children and fields, for a test that reads what was drawn on canvas.interface
    // (the reach ring labels). Graphics and Text stay stand-ins.
    class Container {
      constructor() { this.children = []; this.destroyed = false; }
      addChild(c) { this.children.push(c); return c; }
      removeChildren() { const was = this.children; this.children = []; return was; }
      destroy() { this.destroyed = true; }
    }
    const stand = noop();
    globalThis.PIXI = new Proxy(stand, { get: (o, k) => (k === "Container" ? Container : stand[k]) });
    Object.assign(globalThis.canvas, { interface: new Container(), ready: true });
  };

  /** Errors the module logged, as [label, error message] (guard logs "<label> failed"). */
  env.errors = () => env.logged.filter(l => l.level === "error").map(l => [String(l.msg).replace(/ failed$/, ""), l.err?.message]);
  // KIT-GAP: Actor#appliedEffects. Foundry v14 applies an item's transfer effects to its actor without copying them;
  // dnd5e suppresses them while the item is unequipped, or not attuned when it needs attunement.
  if (!Object.getOwnPropertyDescriptor(globalThis.Actor.prototype, "appliedEffects")) {
    Object.defineProperty(globalThis.Actor.prototype, "appliedEffects", {
      configurable: true,
      // A test may still set its own list on an actor.
      set(v) { Object.defineProperty(this, "appliedEffects", { value: v, writable: true, configurable: true }); },
      get() {
        const own = Array.from(this.effects ?? []).filter(e => !e.disabled);
        const fromItems = Array.from(this.items ?? []).flatMap(i => {
          const sys = i.system ?? {};
          if (sys.equipped === false || (sys.attunement === "required" && !sys.attuned)) return [];
          return Array.from(i.effects ?? []).filter(e => !e.disabled && e.transfer !== false);
        });
        return [...own, ...fromItems];
      }
    });
  }

  /**
   * KIT-GAP: sight. Foundry's vision test pieces sight.mjs canSee calls (a vision source class, detection modes, the
   * visibility test config, Token#_getVisionSourceData), with every creature in plain view of every other. Pass the
   * tokens that look or are looked at, after the scene is on the canvas.
   */
  env.clearSight = (...docs) => {
    const mode = { testVisibility: () => true };
    globalThis.CONFIG.Canvas = { ...globalThis.CONFIG.Canvas, visionSourceClass: class { constructor() { this.blinded = {}; } initialize() {} destroy() {} },
      detectionModes: { lightPerception: mode, basicSight: mode, seeAll: mode } };
    globalThis.canvas.dimensions = { ...globalThis.canvas.dimensions, maxR: 99999 };
    globalThis.canvas.visibility = { _createVisibilityTestConfig: (points, o) => ({ points, ...o }) };
    for (const d of docs) {
      d.getVisionOrigin ??= p => p;
      d.getVisibilityTestPoints ??= p => [p];
      Object.assign(d.object, { _getVisionSourceData: () => ({}), _getVisionBlindedStates: () => ({}) });
    }
  };

  /**
   * KIT-GAP: the combat the tracker shows. Foundry's game.combat is the tracker's viewed combat (ui.combat.viewed),
   * which ui.combat.initialize({ combat }) sets; the kit's is the first active combat. `shown` is the one shown now.
   */
  env.trackerShows = shown => {
    globalThis.ui.combat = { ...globalThis.ui.combat, viewed: shown, initialize({ combat }) { this.viewed = combat; } };
    Object.defineProperty(globalThis.game, "combat", { get: () => globalThis.ui.combat.viewed ?? g.combats.active, configurable: true });
  };

  /**
   * KIT-GAP: sight in the dark. As clearSight, but only the tokens in `seers` see anyone (a creature with Darkvision
   * in an unlit scene); the others see no one. No wall blocks a line (CONFIG.Canvas.polygonBackends.sight).
   */
  env.darkSight = (seers, ...docs) => {
    env.clearSight(...docs);
    const ids = new Set(seers.map(d => `flight-plan.sight.${d.id}`));
    const mode = { testVisibility: source => ids.has(source.sourceId) };
    globalThis.CONFIG.Canvas = { ...globalThis.CONFIG.Canvas,
      visionSourceClass: class { constructor({ sourceId } = {}) { this.sourceId = sourceId; this.blinded = {}; } initialize() {} destroy() {} },
      detectionModes: { lightPerception: mode, basicSight: mode, seeAll: mode },
      polygonBackends: { ...globalThis.CONFIG.Canvas?.polygonBackends, sight: { testCollision: () => false } } };
  };

  // KIT-GAP: User#getFlag, setFlag and unsetFlag (the coach keeps what each user learned on the user).
  for (const u of Array.from(g.users ?? [])) {
    if (typeof u.setFlag === "function") continue;
    u.flags ??= {};
    u.getFlag = (scope, key) => u.flags[scope]?.[key];
    u.setFlag = async (scope, key, value) => { u.flags[scope] = { ...u.flags[scope], [key]: value }; return u; };
    u.unsetFlag = async (scope, key) => { delete u.flags[scope]?.[key]; return u; };
  }

  // KIT-GAP: the squares a token of any size covers (Foundry's getOccupiedGridSpaceOffsets: width by height squares from
  // its top-left square). env.mover's covers one square; a token from env.token covers none until this is applied.
  env.covers = token => {
    token.getOccupiedGridSpaceOffsets = (d = token) => {
      const w = d.width ?? token.width ?? 1, h = d.height ?? token.height ?? 1, i0 = Math.round(d.y / GRID), j0 = Math.round(d.x / GRID);
      return Array.from({ length: w * h }, (_, k) => ({ i: i0 + Math.floor(k / w), j: j0 + (k % w) }));
    };
    return token;
  };

  // KIT-GAP: the scene's light. global: the global light (daylight) is on; bright: [{ x, y, bright }] light sources, as
  // canvas.environment.globalLightSource and canvas.effects.lightSources read them. env.light() puts both back to none.
  env.light = ({ global = false, bright = [] } = {}) => {
    for (const k of ["environment", "effects"]) Object.defineProperty(globalThis.canvas, k, { configurable: true, writable: true, value: globalThis.canvas[k] });
    globalThis.canvas.environment = { ...globalThis.canvas.environment, globalLightSource: { active: global } };
    globalThis.canvas.effects = { ...globalThis.canvas.effects, lightSources: bright.map(b => ({ active: true, data: { x: b.x, y: b.y, bright: b.bright } })) };
  };

  // KIT-GAP: the canvas light Foundry builds from a scene: its daylight (environment.globalLight.enabled) as the global light
  // source, and each AmbientLight as a light source whose bright radius is in pixels (config.bright is in feet).
  env.sceneLights = scene => {
    const size = scene.grid?.size ?? GRID, distance = scene.grid?.distance ?? 5;
    Object.defineProperty(globalThis.canvas, "environment", { configurable: true, get: () => ({ globalLightSource: { active: !!scene.environment?.globalLight?.enabled } }) });
    Object.defineProperty(globalThis.canvas, "effects", { configurable: true, get: () => ({ lightSources: Array.from(scene.lights ?? [], l => ({ active: true,
      data: { x: l.x, y: l.y, bright: (Number(l.config?.bright) || 0) / distance * size } })) }) });
  };

  // KIT-GAP: Foundry's wall collision test (CONFIG.Canvas.polygonBackends move and sight testCollision) on a scene's walls:
  // a closed door or a wall blocks a straight line that crosses it.
  env.wallCollisions = scene => {
    const cross = (a, b, c, d) => {
      const o = (p, q, r) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
      return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
    };
    const test = (from, to) => Array.from(scene.walls ?? []).some(w => !(w.door && w.ds === 1)
      && cross(from, to, { x: w.c[0], y: w.c[1] }, { x: w.c[2], y: w.c[3] }));
    globalThis.CONFIG.Canvas = { ...globalThis.CONFIG.Canvas,
      polygonBackends: { ...globalThis.CONFIG.Canvas?.polygonBackends, move: { testCollision: test }, sight: { testCollision: test } } };
  };

  // KIT-GAP: items made on an actor get live activities, and an attack activity rolls as dnd5e 6.1.2 does for the hooks:
  // dnd5e.preRollAttackV2 (config.subject), then dnd5e.rollAttackV2 (rolls, { subject }); rollDamage gives rolls with
  // options.type. The d20 follows CONFIG.Dice.randomUniform as Foundry's dice do. bonus: the attack's modifier.
  env.dnd5eRolls = ({ bonus = 5, damage = 7, type = "slashing" } = {}) => {
    const live = item => {
      env.liveActivities(item);
      for (const a of Array.from(item.system?.activities ?? [])) {
        a.rollAttack ??= async () => {
          const config = { subject: a };
          globalThis.Hooks.call("dnd5e.preRollAttackV2", config, {}, {});
          const d20 = Math.ceil((1 - (globalThis.CONFIG.Dice.randomUniform?.() ?? Math.random())) * 20);
          const roll = { total: d20 + bonus, dice: [{ results: [{ result: d20, active: true }] }] };
          globalThis.Hooks.callAll("dnd5e.rollAttackV2", [roll], { subject: a });
          return [roll];
        };
        a.damageCalls = [];
        a.rollDamage ??= async (config, dialog) => { a.damageCalls.push([config, dialog]); return [{ total: damage, options: { type } }]; };
      }
    };
    globalThis.Hooks.on("createItem", live);
    return live;
  };

  // KIT-GAP: Foundry v14's game.settings.get throws for a setting no module registered; the kit gives undefined.
  // env.strictSettings() turns the throw on and returns the undo.
  env.strictSettings = () => {
    const get = g.settings.get;
    g.settings.get = (m, k) => { if (!g.settings.settings.has(`${m}.${k}`)) throw new Error(`"${m}.${k}" is not a registered game setting`); return get.call(g.settings, m, k); };
    return () => { g.settings.get = get; };
  };

  // KIT-GAP: the movement log's entries as the GM's browser would save them: flush() with Foundry's file picker standing in.
  env.flushLog = async () => {
    const ML = await import("../../scripts/movement-log.mjs");
    const FP = globalThis.foundry.applications.apps.FilePicker.implementation;
    const saved = { up: FP.uploadPersistent, browse: FP.browse, mk: FP.createDirectory };
    const entries = [];
    FP.browse = async () => ({ files: [] });
    FP.createDirectory = async () => ({});
    FP.uploadPersistent = async (id, path, file) => { entries.push(...JSON.parse(await file.text()).entries); return { path: `${path}/${file.name}` }; };
    try { await ML.flush(); } finally { Object.assign(FP, { uploadPersistent: saved.up, browse: saved.browse, createDirectory: saved.mk }); }
    return entries;
  };

  // KIT-GAP: dnd5e's 2024 spell compendium, as Foundry v14 reads it. Until a spell is loaded, fromUuidSync on its uuid
  // gives the index entry (no system data); fromUuid loads it. loaded: true for a pack already read.
  env.spellPack = (names, { loaded = true } = {}) => {
    const pack = g.packs.get("dnd5e.spells24") ?? env.pack("dnd5e.spells24", { docs: [] });
    const Cls = globalThis.Item;
    for (const n of names) {
      const doc = env.liveActivities(new Cls(dnd5e2024("spells", n)));
      Object.defineProperty(doc, "pack", { value: "dnd5e.spells24", enumerable: false, configurable: true });
      pack.contents.set(doc.id, doc);
    }
    const ready = new Set(loaded ? names.map(n => dnd5e2024("spells", n)._id) : []);
    pack.loadedIds = ready;
    pack.get = id => { const d = pack.contents.get(id); return !d ? undefined : ready.has(id) ? d : { _id: d.id, name: d.name, type: d.type, uuid: d.uuid }; };
    const fromUuid = globalThis.fromUuid;
    if (!fromUuid.spellPack) {
      globalThis.fromUuid = Object.assign(async uuid => {
        const m = /^Compendium\.dnd5e\.spells24\.Item\.(.+)$/.exec(String(uuid));
        if (m) g.packs.get("dnd5e.spells24")?.loadedIds?.add(m[1]);
        return fromUuid(uuid);
      }, { spellPack: true });
    }
    return pack;
  };

  return env;
}
