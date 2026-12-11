// Shared Foundry mock and helpers for the tests/run-*.mjs files (split from tests/run.mjs, FP-6).
// Each run-*.mjs imports what it needs; every file gets a fresh copy in its own process.
import assert from "node:assert/strict";
import { catchGMRequests, escapeHTML, ownedBy, usersOf } from "./foundry.mjs";
import "./logger.mjs";

// ---------- mocks ----------
const GRID = 100; // px per square, 5 ft per square
const flags = new Map();
const chat = [];
const sheetsOpened = [];
const notes = [];
globalThis.foundry = {
  utils: { randomID: () => Math.random().toString(36).slice(2, 10), escapeHTML, deepClone: o => structuredClone(o) },
  applications: { apps: { FilePicker: { implementation: { uploadPersistent: async () => ({}) } } }, api: { ApplicationV2: class {}, DialogV2: {} } }
};
globalThis.CONST = { GRID_TYPES: { GRIDLESS: 0, SQUARE: 1 } };
globalThis.CONFIG = { DND5E: { movementTypes: { walk: {}, climb: { walkFallback: true }, swim: { walkFallback: true }, fly: {}, burrow: {} } },
  Token: { movement: { actions: { walk: {}, crawl: {}, climb: {}, blink: { teleport: true } } } } };
globalThis.ui = { notifications: { info: m => notes.push(m), warn: m => notes.push("WARN " + m), error: m => notes.push("ERR " + m) } };
globalThis.ChatMessage = { getWhisperRecipients: () => [{ id: "gm" }], create: async d => { chat.push(d); return { id: "m" + chat.length }; } };
globalThis.Hooks = { on() {}, once() {} };
globalThis.window = { addEventListener() {} };
globalThis.canvas = {
  ready: true, scene: { id: "s1" },
  grid: {
    size: GRID, distance: 5, type: 1,
    getCenterPoint: o => ({ x: o.j * GRID + GRID / 2, y: o.i * GRID + GRID / 2 }),
    // 5e equidistant diagonals: Chebyshev squares * 5
    measurePath: ([a, b]) => ({ distance: Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) / GRID * 5 })
  }
};
const combat = { id: "c1", round: 1, turn: 0, started: true, scene: null, combatants: [], combatant: null };
globalThis.game = {
  combat, version: "14.369", system: { id: "dnd5e", version: "6.1.0" },
  user: { id: "gm", name: "GM", isGM: true, isActiveGM: true },
  users: usersOf([{ id: "gm", name: "GM", isGM: true }, { id: "p1", name: "Player" }, { id: "player", name: "player" }]),
  modules: { get: () => ({ version: "0.1.0" }) },
  settings: { get: (m, k) => (k === "enabled" || k === "gmProposals" ? true : []) },
  socket: { emit() {}, on() {} }
};
globalThis.fromUuid = async u => docs.get(u);
const docs = new Map();

function makeToken({ id, x, y, disposition = 1, speed = 30, reach = 5, owner = true, statuses = [], weapons = [] }) {
  const f = {};
  const t = {
    id, uuid: `Scene.s1.Token.${id}`, name: id, disposition, width: 1, height: 1, shape: 0, elevation: 0, hidden: false,
    _source: { x, y, elevation: 0, width: 1, height: 1, shape: 0 },
    get x() { return this._source.x; }, get y() { return this._source.y; },
    movementHistory: [],
    hasPlayerOwner: owner,
    actor: { type: owner ? "character" : "npc", statuses: new Set(statuses), items: weapons, system: { isCreature: true, attributes: { hp: { value: 10 }, movement: { speeds: { walk: speed } } } } },
    getFlag: (m, k) => f[k], setFlag: async (m, k, v) => { f[k] = structuredClone(v); }, unsetFlag: async (m, k) => { delete f[k]; },
    // A GM, or a player when the token is player-owned (ids p1 and player); any other id is refused.
    testUserPermission: u => ownedBy(...(owner ? ["p1", "player"] : []))(u),
    getOccupiedGridSpaceOffsets: d => [{ i: Math.round(d.y / GRID), j: Math.round(d.x / GRID) }],
    // Straight-line steps, one square at a time.
    getCompleteMovementPath(path) {
      const out = [{ ...path[0], intermediate: false }];
      for (let k = 1; k < path.length; k++) {
        let a = out.at(-1); const b = path[k];
        while (a.x !== b.x || a.y !== b.y) {
          const nx = a.x + Math.sign(b.x - a.x) * GRID, ny = a.y + Math.sign(b.y - a.y) * GRID;
          const last = nx === b.x && ny === b.y;
          a = { ...b, x: nx, y: ny, intermediate: !last };
          out.push(a);
        }
      }
      return out;
    },
    // 5 ft per step; steps whose x is in difficultCols cost double
    measureMovementPath(steps) {
      let c = 0; const wps = [{ cost: 0 }];
      for (let i = 1; i < steps.length; i++) { c += (t.difficultCols?.includes(steps[i].x / GRID) ? 10 : 5); wps.push({ cost: c }); }
      return { waypoints: wps, distance: (steps.length - 1) * 5, cost: c };
    },
    moves: [],
    async move(piece) { this.moves.push(piece); const end = piece.at(-1); this._source.x = end.x; this._source.y = end.y;
      const mvId = `${id}-mv${this.moves.length}`;
      this.movementHistory.push(...piece.map(() => ({ cost: 5, movementId: mvId }))); this.movement = { id: "mv" + this.moves.length }; this.movement.id = mvId; return true; },
    async revertRecordedMovement(id) { this.reverted = [...(this.reverted ?? []), id]; return true; },
    parent: null, flagsStore: f
  };
  t.actor.sheet = { render: () => sheetsOpened.push(id) };
  docs.set(t.uuid, t);
  return t;
}
const scene = { id: "s1", tokens: [] };
const add = t => { t.parent = scene; scene.tokens.push(t); combat.combatants.push({ tokenId: t.id, token: t }); return t; };

// ---------- imports ----------
const G = await import("../../scripts/geometry.mjs");
const T = await import("../../scripts/tokens.mjs");
const E = await import("../../scripts/execute.mjs");
const R = await import("../../scripts/requests.mjs");
const PR = await import("../../scripts/proposals.mjs");

// Shared helpers that more than one run-*.mjs file uses.
const store = {};
const settings = { get: game.settings.get, set: game.settings.set, register: game.settings.register };
const gmUser = game.user;
const asPlayer = () => { game.user = { id: "player", isGM: false }; };
game.settings.get = (m, k) => (k === "barHidden" ? store[k] ?? null : settings.get(m, k));
game.settings.set = async (m, k, v) => { store[k] = v; };
const L = await import("../../scripts/layout.mjs");
const GT = await import("../../scripts/goal-tree.mjs");
const { readFileSync } = await import("node:fs");
// panel.mjs and planner.mjs are split into parts (0.45.2); a source check of either reads all its parts.
const PARTS = { "panel.mjs": ["panel", "panel-state", "panel-cards", "panel-items", "panel-wire"],
  "planner.mjs": ["planner", "planner-state", "planner-measure", "planner-view", "planner-draw", "planner-goals", "planner-edit", "planner-reach", "planner-input"] };
const read = f => readFileSync(new URL(`../../scripts/${f}`, import.meta.url), "utf8");
const src = f => (PARTS[f] ? PARTS[f].map(p => read(`${p}.mjs`)).join("\n") : read(f));
const baseSummary = { name: "Test Fighter", kind: "character", conditions: [], spells: [], items: [{ name: "Longsword", kind: "weapon" }], features: [], concentratingOn: null, mount: { near: false, mounted: false }, hazard: false, bonusAttacks: [], allyConditions: [], gear: true, objectNear: false };
const AV = await import("../../scripts/avoid-core.mjs");
const GC = await import("../../scripts/goal-core.mjs");
const mk = (o = {}) => ({ ...baseSummary, ...o });
const groupOf = (tree, id) => tree.groups.find(g => g.id === id);
const labels = (tree, id) => (groupOf(tree, id)?.goals ?? []).map(g => g.label);
const ids = (tree, id) => (groupOf(tree, id)?.goals ?? []).map(g => g.id);
const allGoals = tree => tree.groups.flatMap(g => g.goals);
const spellOf = (name, level, o = {}) => ({ name, level, tags: ["damage"], scopes: ["single"], action: "Action", concentration: false, effect: "", ...o });
const area = async () => import("../../scripts/area-core.mjs");
const SPHERE10 = { type: "sphere", size: 10 };
const spellItem = (name, level, system) => ({ name, type: "spell", system: { level, properties: [], activities: [], ...system } });
const act = (o = {}) => ({ type: "utility", activation: { type: "action" }, ...o });
const goblin = (id, x, y) => ({ id, side: "enemy", x, y, width: 1, height: 1, reach: 5 });
const hinder = () => import("../../scripts/hinder-core.mjs");
const spellData = (name, level, o = {}) => ({ name, type: "spell", system: { level, properties: [], range: { units: o.units ?? "touch", value: o.range ?? null }, activities: o.activities ?? [act()] } });
const cureWounds = () => spellData("Cure Wounds", 1, { activities: [act({ type: "heal" })] });
const actorData = (name, items = [], o = {}) => ({ name, type: "npc", statuses: new Set(), effects: [], items, system: { attributes: { movement: { speeds: { walk: 30 } } } }, ...o });
const familiarOf = (spells, ctx = {}, items = []) => GT.summarise(actorData("Test Owl", items), { helper: "familiar", owner: actorData("Test Wizard", spells), ...ctx });
const goalIds = s => allGoals(GT.goalTree(s)).map(g => g.id).sort();
const l2Labels = (goal, s) => GT.level2(goal, s).map(c => c.label);
const FSC = await import("../../scripts/familiar-sight-core.mjs");
const FSV = await import("../../scripts/familiar-sight.mjs");

let pass = 0, failN = 0;
export const test = async (name, fn) => { try { await fn(); pass++; console.log("ok  ", name); } catch (e) { failN++; console.log("FAIL", name, "\n   ", e.message); } };
/** Print the total and exit 1 on any failure. Call once at the end of a run-*.mjs file. */
export const done = () => { console.log(`\n${pass} passed, ${failN} failed`); process.exit(failN ? 1 : 0); };

export { GRID, flags, chat, sheetsOpened, notes, combat, docs, makeToken, scene, add, G, T, E, R, PR, store, settings, gmUser, asPlayer, L, GT, readFileSync, src, baseSummary, AV, GC, mk, groupOf, labels, ids, allGoals, spellOf, area, SPHERE10, spellItem, act, goblin, hinder, spellData, cureWounds, actorData, familiarOf, goalIds, l2Labels, FSC, FSV };
