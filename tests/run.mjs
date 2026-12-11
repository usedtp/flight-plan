// Node tests with a mocked Foundry. Run: node tests/run.mjs
import assert from "node:assert/strict";
import { catchGMRequests, escapeHTML, ownedBy, usersOf } from "./support/foundry.mjs";
import "./support/logger.mjs";
let pass = 0, failN = 0;
const test = async (name, fn) => { try { await fn(); pass++; console.log("ok  ", name); } catch (e) { failN++; console.log("FAIL", name, "\n   ", e.message); } };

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
const G = await import("../scripts/geometry.mjs");
const T = await import("../scripts/tokens.mjs");
const E = await import("../scripts/execute.mjs");
const R = await import("../scripts/requests.mjs");
const PR = await import("../scripts/proposals.mjs");

// ---------- geometry ----------
await test("hostility: friendly vs hostile, neutral never", () => {
  assert.equal(G.isHostile(1, -1), true); assert.equal(G.isHostile(1, -2), true);
  assert.equal(G.isHostile(1, 1), false); assert.equal(G.isHostile(0, -1), false);
});
await test("last reachable step stops at movement left", () => {
  assert.equal(G.lastReachableIndex([0, 5, 10, 20, 25], 15), 2);
  assert.equal(G.lastReachableIndex([0, 5, 10], 30), 2);
  assert.equal(G.lastReachableIndex([0, 10], 5), 0);
  assert.equal(G.lastReachableIndex([0, 5, Infinity, 15], 30), 1);
});
await test("opportunity attack when leaving reach, not when teleporting, once per hostile", () => {
  const steps = [{ p: 0 }, { p: 1 }, { p: 2, teleport: true }, { p: 3 }];
  const h = { r: [0] };
  assert.deepEqual(G.findOpportunityAttacks(steps, [h], (s, x) => x.r.includes(s.p)).map(o => o.index), [0]);
  const h2 = { r: [1] };
  assert.equal(G.findOpportunityAttacks(steps, [h2], (s, x) => x.r.includes(s.p)).length, 0, "teleport out of reach never provokes");
  const h3 = { r: [0, 2] };
  assert.equal(G.findOpportunityAttacks([{ p: 0 }, { p: 1 }, { p: 2 }, { p: 3 }], [h3], (s, x) => x.r.includes(s.p)).length, 1, "one per hostile");
});
await test("segments pause at each attack", () => {
  assert.deepEqual(G.segmentsFor([3, 1], 6), [{ from: 0, to: 1, pause: true }, { from: 1, to: 3, pause: true }, { from: 3, to: 6, pause: false }]);
  assert.deepEqual(G.segmentsFor([0], 4), [{ from: 0, to: 0, pause: true }, { from: 0, to: 4, pause: false }]);
});
await test("stand up costs half speed rounded down, impossible at 0", () => {
  assert.equal(G.standUpCost(30), 15); assert.equal(G.standUpCost(25), 12); assert.equal(G.standUpCost(0), null);
});

// ---------- execution ----------
await test("plan within speed: moves whole path, clears plan", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0;
  const pc = add(makeToken({ id: "pc", x: 0, y: 0 }));
  await pc.setFlag("flight-plan", "plan", { waypoints: [{ x: 300, y: 0 }] });
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 300, y: 0 }], fromPlan: true, from: "player" });
  assert.equal(pc.moves.length, 1);
  assert.equal(pc._source.x, 300);
  assert.equal(pc.getFlag("flight-plan", "plan"), undefined);
});
await test("over speed: stops when movement runs out, keeps the rest as next plan, warns GM", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0; chat.length = 0;
  const pc = add(makeToken({ id: "pc2", x: 0, y: 0, speed: 15 }));
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 600, y: 0 }], from: "player" });
  assert.equal(pc._source.x, 300, "15 ft = 3 squares");
  assert.deepEqual(pc.getFlag("flight-plan", "plan").legs[0].waypoints.at(-1), { x: 600, y: 0 });
  assert.ok(chat.some(c => c.flags["flight-plan"].kind === "overspeed"));
});
await test("difficult terrain costs double and shortens the move", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0;
  const pc = add(makeToken({ id: "pc3", x: 0, y: 0, speed: 20 }));
  pc.difficultCols = [2, 3];
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 500, y: 0 }], from: "player" });
  // col1 5 ft, col2 10 ft (total 15), col3 10 ft (total 25 > 20): stops at col 2
  assert.equal(pc._source.x, 200);
});
await test("opportunity attack: pauses before leaving reach, opens attacker sheet, continues on GM click", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0; chat.length = 0; sheetsOpened.length = 0;
  const pc = add(makeToken({ id: "pc4", x: 0, y: 0, speed: 30 }));
  add(makeToken({ id: "goblin", x: 100, y: 100, disposition: -1, owner: false }));
  const run = E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 500, y: 0 }], from: "player" });
  await new Promise(r => setTimeout(r, 20));
  // Goblin at (1,1) reaches cols 0..2 of row 0. Leaving reach = step from col 2 to col 3. Pause at col 2.
  assert.equal(pc._source.x, 200, "paused at the last square inside reach");
  assert.deepEqual(sheetsOpened, ["goblin"]);
  const card = chat.find(c => c.flags["flight-plan"].kind === "oa");
  assert.ok(card, "GM card posted");
  assert.ok(E.resolvePause(card.flags["flight-plan"].planId, "continue"));
  await run;
  assert.equal(pc._source.x, 500, "finished the path after Continue");
});
await test("opportunity attack: Stop here ends the move and drops the rest", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0; chat.length = 0;
  const pc = add(makeToken({ id: "pc5", x: 0, y: 0 }));
  add(makeToken({ id: "orc", x: 100, y: 100, disposition: -1, owner: false }));
  const run = E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 500, y: 0 }], from: "player" });
  await new Promise(r => setTimeout(r, 20));
  E.resolvePause(chat.find(c => c.flags["flight-plan"].kind === "oa").flags["flight-plan"].planId, "stop");
  await run;
  assert.equal(pc._source.x, 200);
});
await test("Disengage: no Opportunity Attack pause for the rest of the turn", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0; chat.length = 0;
  const pc = add(makeToken({ id: "pc6", x: 0, y: 0, speed: 30 }));
  add(makeToken({ id: "gob2", x: 100, y: 100, disposition: -1, owner: false }));
  const T2 = await import("../scripts/tokens.mjs");
  await T2.updateLedger(pc, { disengaged: true, note: "Disengage" });
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 500, y: 0 }], from: "player" });
  assert.equal(pc._source.x, 500, "walked the whole path");
  assert.ok(!chat.some(c => c.flags["flight-plan"].kind === "oa"), "no Opportunity Attack card");
});
await test("Disengage names: Disengage and Step of the Wind count, Nimble Escape asks, Dash does not", async () => {
  const { disengageKind } = await import("../scripts/disengage.mjs");
  assert.equal(disengageKind(["Disengage", "Cunning Action"]), "yes");
  assert.equal(disengageKind([null, "Step of the Wind"]), "yes");
  assert.equal(disengageKind(["Nimble Escape", "Nimble Escape"]), "ask");
  assert.equal(disengageKind(["Dash", "Cunning Action"]), null);
});
await test("Escape Artist is Disengage when grappling is off; with it on, grapple handles it", async () => {
  const D = await import("../scripts/disengage.mjs");
  scene.tokens.length = 0; combat.combatants.length = 0;
  const pc = add(makeToken({ id: "pc8", x: 0, y: 0 }));
  const saved = { get: game.settings.get, user: game.user };
  const sent = [];
  game.user = { id: "p1", name: "Player", isGM: false, isActiveGM: false };
  const undo = catchGMRequests(sent);
  const use = grapple => {
    game.settings.get = (m, k) => (k === "grapple" ? grapple : saved.get(m, k));
    D.onActivityUsed({ name: "Escape Artist", item: { name: "Boon of Speed" }, actor: pc.actor });
  };
  try {
    use(true);
    assert.equal(sent.length, 0, "grappling on: nothing from Disengage detection");
    use(false);
    assert.equal(sent.length, 1, "grappling off: Disengage sent");
    assert.equal(sent[0].type, "disengage");
    assert.equal(sent[0].tokenUuid, pc.uuid);
  } finally { Object.assign(game, { user: saved.user }); game.settings.get = saved.get; undo(); }
});
await test("Patient Defense and Evasive Footwork set Disengaged (B47: they grant it without the name)", async () => {
  const D = await import("../scripts/disengage.mjs");
  assert.equal(D.disengageKind(["Patient Defense", "Monk's Focus"]), "yes", "free Patient Defense");
  assert.equal(D.disengageKind(["Patient Defense (Focus Point)", "Monk's Focus"]), "yes", "Focus Point Patient Defense");
  assert.equal(D.disengageKind([null, "Evasive Footwork"]), "yes", "Evasive Footwork item");
  assert.equal(D.disengageKind(["Maneuver: Evasive Footwork", "Battle Master"]), "yes", "Evasive Footwork activity");
  assert.equal(D.disengageKind(["Flurry of Blows", "Monk's Focus"]), null, "another Monk's Focus activity");
  scene.tokens.length = 0; combat.combatants.length = 0;
  const pc = add(makeToken({ id: "pc9", x: 0, y: 0 }));
  const saved = { user: game.user };
  const sent = [];
  game.user = { id: "p1", name: "Player", isGM: false, isActiveGM: false };
  const undo = catchGMRequests(sent);
  try {
    D.onActivityUsed({ name: "Patient Defense", consumption: { targets: [] }, item: { name: "Monk's Focus" }, actor: pc.actor });
    assert.equal(sent.length, 1, `Patient Defense sent Disengage: ${JSON.stringify(sent)}`);
    assert.equal(sent[0].type, "disengage");
    assert.equal(sent[0].kind, "yes");
    assert.equal(sent[0].tokenUuid, pc.uuid);
  } finally { Object.assign(game, { user: saved.user }); undo(); }
});
await test("free Step of the Wind (Dash only) is not Disengage; Focus Point versions are", async () => {
  const { isFreeStepOfTheWind } = await import("../scripts/disengage.mjs");
  const itemUses = [{ type: "itemUses", value: "1" }];
  assert.equal(isFreeStepOfTheWind({ name: "Step of the Wind", consumption: { targets: [] }, item: { name: "Monk's Focus" } }), true, "free activity");
  assert.equal(isFreeStepOfTheWind({ name: "Step of the Wind", consumption: { targets: itemUses }, item: { name: "Monk's Focus" } }), false, "Focus Point costs a use");
  assert.equal(isFreeStepOfTheWind({ name: "Step of the Wind (Focus Point)", consumption: { targets: itemUses } }), false, "named Focus Point");
  assert.equal(isFreeStepOfTheWind({ name: "Step of the Wind (Focus Point, Heightened)", consumption: { targets: itemUses } }), false, "heightened Focus Point");
  assert.equal(isFreeStepOfTheWind({ name: "Disengage", consumption: { targets: [] } }), false, "Disengage activity");
  assert.equal(isFreeStepOfTheWind(null), false, "no activity");
});
await test("unconscious or allied creatures never trigger", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0; chat.length = 0;
  const pc = add(makeToken({ id: "pc6", x: 0, y: 0 }));
  add(makeToken({ id: "ko", x: 100, y: 100, disposition: -1, owner: false, statuses: ["unconscious"] }));
  add(makeToken({ id: "ally", x: 100, y: 100, disposition: 1 }));
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 500, y: 0 }], from: "player" });
  assert.equal(pc._source.x, 500);
  assert.equal(chat.filter(c => c.flags["flight-plan"].kind === "oa").length, 0);
});
await test("reach weapon (10 ft) extends where the pause happens", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0; chat.length = 0;
  const pc = add(makeToken({ id: "pc7", x: 0, y: 0, speed: 40 }));
  add(makeToken({ id: "pike", x: 100, y: 100, disposition: -1, owner: false, weapons: [{ type: "weapon", system: { range: { reach: 10 } } }] }));
  const run = E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 700, y: 0 }], from: "player" });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(pc._source.x, 300, "10 ft reach covers cols 0..3");
  E.resolvePause(chat.find(c => c.flags["flight-plan"].kind === "oa").flags["flight-plan"].planId, "continue");
  await run;
});
await test("prone mover crawls (action set to crawl)", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0;
  const pc = add(makeToken({ id: "pc8", x: 0, y: 0, statuses: ["prone"] }));
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 200, y: 0, action: "walk" }], from: "player" });
  assert.equal(pc.moves[0].at(-1).action, "crawl");
});
await test("Dash bonus from the GM adds movement", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0;
  const pc = add(makeToken({ id: "pc9", x: 0, y: 0, speed: 10 }));
  await T.updateLedger(pc, { bonus: 10, note: "Dash" });
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 400, y: 0 }], from: "player" });
  assert.equal(pc._source.x, 400);
});
await test("rollback reverts recorded moves in reverse and restores the plan", async () => {
  const pc = add(makeToken({ id: "pc10", x: 0, y: 0 }));
  await E.rollback(pc.uuid, ["a", "b"], [{ x: 300, y: 0 }], [{ waypoints: [{ x: 300, y: 300 }] }]);
  assert.deepEqual(pc.reverted, ["b", "a"]);
  const p = pc.getFlag("flight-plan", "plan");
  assert.deepEqual(p.legs.map(l => l.waypoints), [[{ x: 300, y: 0 }], [{ x: 300, y: 300 }]]);
});

await test("multi-leg plan: Execute runs leg 1, leg 2 stays saved, Run-on-my-turn resets", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0;
  const pc = add(makeToken({ id: "pc11", x: 0, y: 0 }));
  await pc.setFlag("flight-plan", "plan", { legs: [{ waypoints: [{ x: 200, y: 0 }] }, { waypoints: [{ x: 200, y: 200 }] }], armed: true, by: "player" });
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 200, y: 0 }], fromPlan: true, from: "player" });
  assert.equal(pc._source.x, 200);
  const p = pc.getFlag("flight-plan", "plan");
  assert.deepEqual(p.legs.map(l => l.waypoints), [[{ x: 200, y: 200 }]]);
  assert.equal(p.armed, false);
  assert.equal(p.by, "player");
});
await test("leg longer than movement: unreached part stays in front of later legs", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0;
  const pc = add(makeToken({ id: "pc12", x: 0, y: 0, speed: 10 }));
  await pc.setFlag("flight-plan", "plan", { legs: [{ waypoints: [{ x: 400, y: 0 }] }, { waypoints: [{ x: 400, y: 400 }] }] });
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 400, y: 0 }], fromPlan: true, from: "player" });
  assert.equal(pc._source.x, 200);
  const p = pc.getFlag("flight-plan", "plan");
  assert.equal(p.legs.length, 2);
  assert.deepEqual(p.legs[0].waypoints.at(-1), { x: 400, y: 0 });
});
await test("drag on own turn does not touch a saved multi-leg plan", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0;
  const pc = add(makeToken({ id: "pc13", x: 0, y: 0 }));
  await pc.setFlag("flight-plan", "plan", { legs: [{ waypoints: [{ x: 0, y: 400 }] }] });
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 100, y: 0 }], fromPlan: false, from: "player" });
  assert.deepEqual(pc.getFlag("flight-plan", "plan").legs[0].waypoints, [{ x: 0, y: 400 }]);
});

await test("Back: undoes the last leg this turn and puts it back first in the plan", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0;
  const pc = add(makeToken({ id: "pc14", x: 0, y: 0 }));
  await pc.setFlag("flight-plan", "plan", { legs: [{ waypoints: [{ x: 200, y: 0 }] }, { waypoints: [{ x: 200, y: 200 }] }] });
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 200, y: 0 }], fromPlan: true, from: "player" });
  assert.equal(R.movedLegs(pc).length, 1);
  await R.onBack({ tokenUuid: pc.uuid });
  assert.deepEqual(pc.reverted, ["pc14-mv1"]);
  assert.deepEqual(pc.getFlag("flight-plan", "plan").legs.map(l => l.waypoints), [[{ x: 200, y: 0 }], [{ x: 200, y: 200 }]]);
  assert.equal(R.movedLegs(pc).length, 0);
});
await test("Back after an Opportunity Attack needs the GM", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0; chat.length = 0;
  const pc = add(makeToken({ id: "pc15", x: 0, y: 0 }));
  add(makeToken({ id: "gob2", x: 100, y: 100, disposition: -1, owner: false }));
  const run = E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 500, y: 0 }], fromPlan: true, from: "player" });
  await new Promise(r => setTimeout(r, 20));
  E.resolvePause(chat.find(c => c.flags["flight-plan"].kind === "oa").flags["flight-plan"].planId, "continue");
  await run;
  await R.onBack({ tokenUuid: pc.uuid });
  assert.equal(pc.reverted, undefined, "nothing undone yet");
  assert.ok(chat.some(c => c.flags["flight-plan"].kind === "back"), "GM asked");
});
await test("Extra movement approved for this turn adds to movement left", async () => {
  const pc = add(makeToken({ id: "pc16", x: 0, y: 0, speed: 30 }));
  const msg = { flags: { "flight-plan": { tokenUuid: pc.uuid, amount: 10, reason: "Dash", duration: { units: "turn", value: 1 } } }, content: '<div class="fp-buttons">x</div>', update: async () => {} };
  await R.approveExtra(msg);
  assert.equal(T.remainingFor(pc, ["walk"]), 40);
});
await test("Extra movement approved for 10 rounds creates a movement bonus effect", async () => {
  const pc = add(makeToken({ id: "pc17", x: 0, y: 0 }));
  let created; pc.actor.uuid = "Actor.pc17"; pc.actor.createEmbeddedDocuments = async (t, d) => { created = d[0]; };
  const msg = { flags: { "flight-plan": { tokenUuid: pc.uuid, amount: 10, reason: "Longstrider", duration: { units: "rounds", value: 10 } } }, content: "", update: async () => {} };
  await R.approveExtra(msg);
  assert.equal(created.system.changes[0].key, "system.attributes.movement.bonus");
  assert.deepEqual(created.duration, { value: 10, units: "rounds" });
});

await test("NPC plan run by the GM never pauses for player Opportunity Attacks", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0; chat.length = 0;
  const npc = add(makeToken({ id: "wolf", x: 0, y: 0, disposition: -1, owner: false }));
  add(makeToken({ id: "pcA", x: 100, y: 100, disposition: 1 }));
  await E.executePlan({ tokenUuid: npc.uuid, waypoints: [{ x: 500, y: 0 }], fromPlan: true, from: "gm" });
  assert.equal(npc._source.x, 500);
  assert.equal(chat.filter(c => c.flags["flight-plan"].kind === "oa").length, 0);
});

await test("GM proposal: GM's path is a proposal for a PC; player's plan untouched until Accept", async () => {
  const pc = add(makeToken({ id: "pc18", x: 0, y: 0 }));
  await pc.setFlag("flight-plan", "plan", { legs: [{ waypoints: [{ x: 0, y: 100 }] }], by: "player" });
  assert.equal(PR.plansAsProposal(pc), true);
  await PR.saveProposal(pc, [{ waypoints: [{ x: 300, y: 0 }] }], "draft");
  await PR.sendProposal(pc);
  assert.equal(PR.getProposal(pc).status, "sent");
  assert.deepEqual(pc.getFlag("flight-plan", "plan").legs[0].waypoints, [{ x: 0, y: 100 }], "player's plan kept");
  await PR.acceptProposal(pc);
  assert.deepEqual(pc.getFlag("flight-plan", "plan").legs[0].waypoints, [{ x: 300, y: 0 }]);
  assert.equal(PR.getProposal(pc), null);
});
await test("GM proposal: Decline keeps the player's own plan", async () => {
  const pc = add(makeToken({ id: "pc19", x: 0, y: 0 }));
  await pc.setFlag("flight-plan", "plan", { legs: [{ waypoints: [{ x: 0, y: 100 }] }] });
  await PR.saveProposal(pc, [{ waypoints: [{ x: 300, y: 0 }] }], "sent");
  await PR.declineProposal(pc);
  assert.equal(PR.getProposal(pc), null);
  assert.deepEqual(pc.getFlag("flight-plan", "plan").legs[0].waypoints, [{ x: 0, y: 100 }]);
});
await test("B59 GM proposal: the Avoid pick and the note go with the suggestion and become the plan on Accept", async () => {
  const pc = add(makeToken({ id: "pc59", x: 0, y: 0 }));
  await pc.setFlag("flight-plan", "plan", { legs: [{ waypoints: [{ x: 0, y: 100 }] }], avoid: { id: "old", label: "Old", kind: "x" }, note: "player note" });
  const pick = { id: "disengage", label: "Disengage", cost: "Action", kind: "disengage" };
  await PR.saveProposal(pc, [{ waypoints: [{ x: 300, y: 0 }] }], "draft", { avoid: pick, note: "swing on the chandelier" });
  assert.deepEqual(PR.getProposal(pc).avoid, pick, "pick kept in the draft");
  assert.equal(PR.getProposal(pc).note, "swing on the chandelier", "note kept in the draft");
  await PR.sendProposal(pc);
  assert.deepEqual(PR.getProposal(pc).avoid, pick, "pick kept when sent");
  assert.equal(PR.getProposal(pc).note, "swing on the chandelier", "note kept when sent");
  await PR.acceptProposal(pc);
  assert.deepEqual(pc.getFlag("flight-plan", "plan").avoid, pick, "the plan has the GM's pick, not the player's old one");
  assert.equal(pc.getFlag("flight-plan", "plan").note, "swing on the chandelier");
  // A suggestion with neither replaces the player's old pick and note.
  await pc.setFlag("flight-plan", "plan", { legs: [{ waypoints: [{ x: 0, y: 100 }] }], avoid: { id: "old", label: "Old", kind: "x" }, note: "player note" });
  await PR.saveProposal(pc, [{ waypoints: [{ x: 300, y: 0 }] }], "sent");
  await PR.acceptProposal(pc);
  assert.equal(pc.getFlag("flight-plan", "plan").avoid, null, "no pick in the suggestion: no pick in the plan");
  assert.equal(pc.getFlag("flight-plan", "plan").note, "");
});
await test("B59 GM proposal: Edit loads the pick and the note into the player's plan", async () => {
  const pc = add(makeToken({ id: "pc59b", x: 0, y: 0 }));
  const pick = { id: "disengage", label: "Disengage", cost: "Action", kind: "disengage" };
  await PR.saveProposal(pc, [{ waypoints: [{ x: 300, y: 0 }] }], "sent", { avoid: pick, note: "over the table" });
  await PR.takeProposalForEdit(pc);
  assert.deepEqual(pc.getFlag("flight-plan", "plan").avoid, pick);
  assert.equal(pc.getFlag("flight-plan", "plan").note, "over the table");
  assert.equal(PR.getProposal(pc), null);
});
await test("NPCs never get proposals (GM plans them directly)", async () => {
  const npc = add(makeToken({ id: "npc20", x: 0, y: 0, owner: false, disposition: -1 }));
  assert.equal(PR.plansAsProposal(npc), false);
});

await test("Error/Unclear form sends through usedtp Logger with messageId and ticked lines", async () => {
  const sent = [];
  game.modules.get = id => id === "usedtp-logger"
    ? { api: { register: () => ({ report: async (c, p) => { sent.push([c, p]); return "logged"; }, error() {}, warn() {}, info() {}, guard: async (l, fn) => fn() }) } }
    : { version: "0.4.0" };
  foundry.applications.api.DialogV2 = { prompt: async o => o.ok.callback(null, { form: { elements: { row0: { checked: false }, row1: { checked: true }, comment: { value: "cost looks wrong" } } } }) };
  const { openReport } = await import("../scripts/report.mjs");
  await openReport("error", { source: "card", messageId: "m42", kind: "oa", text: ["line A", "line B"], flags: { planId: "p1" } });
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], "error");
  assert.equal(sent[0][1].comment, "cost looks wrong");
  assert.equal(sent[0][1].context.messageId, "m42");
  assert.deepEqual(sent[0][1].context.rows, ["line B"]);
});

await test("movement log batches are saved as .json files Foundry accepts", async () => {
  const ML = await import("../scripts/movement-log.mjs");
  const now = new Date("2026-11-16T01:21:21.000Z");
  assert.equal(ML.batchFileName(now, 1), "012121-1.json");
  const parsed = JSON.parse(ML.batchText(now, { module: "0.4.1" }, [{ event: "plan.done" }, { event: "card.oa" }]));
  assert.equal(parsed.event, "batch");
  assert.equal(parsed.data.module, "0.4.1");
  assert.deepEqual(parsed.entries.map(e => e.event), ["plan.done", "card.oa"]);
  const uploads = [];
  const FP = foundry.applications.apps.FilePicker.implementation;
  const before = FP.uploadPersistent;
  const made = new Set(["modules", "modules/flight-plan", "modules/flight-plan/storage"]);
  const before2 = { browse: FP.browse, createDirectory: FP.createDirectory };
  FP.browse = async (src, p) => { if (!made.has(p)) throw new Error("does not exist"); return { files: [] }; };
  FP.createDirectory = async (src, p) => { made.add(p); return {}; };
  FP.uploadPersistent = async (id, path, file) => {
    if (!made.has(`modules/${id}/storage/${path}`)) return false; // Foundry: target directory does not exist
    uploads.push({ id, path, name: file.name, text: await file.text() });
    return { path: `modules/${id}/storage/${path}/${file.name}` };
  };
  game.user.isActiveGM = true;
  ML.record("plan.done", { cost: 30 });
  await ML.flush();
  FP.uploadPersistent = before; Object.assign(FP, before2);
  assert.equal(uploads.length, 1, "the day's log folder is created before the upload");
  assert.ok(made.has("modules/flight-plan/storage/logs"));
  assert.equal(uploads[0].id, "flight-plan");
  assert.match(uploads[0].name, /^\d{6}-\d+\.json$/);
  assert.equal(JSON.parse(uploads[0].text).entries.at(-1).event, "plan.done");
});

await test("a refused movement-log upload goes to the logger and keeps the entries", async () => {
  const ML = await import("../scripts/movement-log.mjs");
  const FP = foundry.applications.apps.FilePicker.implementation;
  const { log } = await import("../scripts/diag.mjs");
  const lg = log();
  const saved = { up: FP.uploadPersistent, browse: FP.browse, error: lg.error };
  const errors = [];
  lg.error = (m) => errors.push(m);
  FP.browse = async () => ({ files: [] });
  let calls = 0;
  FP.uploadPersistent = async () => { calls++; return calls === 1 ? false : { path: "x" }; };
  ML.record("plan.done", { cost: 5 });
  await ML.flush();
  assert.ok(errors.includes("movement log write failed"), "refused upload is reported");
  await ML.flush();
  assert.equal(calls, 2, "entries kept and retried");
  Object.assign(FP, { uploadPersistent: saved.up, browse: saved.browse }); lg.error = saved.error;
});

// ---------- dismissing the bar ----------
const D = await import("../scripts/dismiss.mjs");
const store = {};
const settings = { get: game.settings.get, set: game.settings.set, register: game.settings.register };
const gmUser = game.user;
const asPlayer = () => { game.user = { id: "player", isGM: false }; };
game.settings.get = (m, k) => (k === "barHidden" ? store[k] ?? null : settings.get(m, k));
game.settings.set = async (m, k, v) => { store[k] = v; };
const turnOf = (token, id = "c1") => ({ id, combatant: { token } });
const was = { round: 1, combatantId: "a" }, now = { round: 1, combatantId: "b" };

await test("dismiss: hidden in this combat only; the key's restore brings it back", async () => {
  store.barHidden = null;
  assert.equal(D.isDismissed(combat), false);
  await D.dismiss(combat);
  assert.equal(D.isDismissed(combat), true);
  assert.equal(D.isDismissed({ id: "c2" }), false, "a different combat shows the bar");
  await D.restore();
  assert.equal(D.isDismissed(combat), false);
});
await test("dismiss: a player's bar returns on their own turn only", async () => {
  asPlayer();
  await D.dismiss(combat);
  assert.equal(D.turnRestores(turnOf({ isOwner: true, hasPlayerOwner: true }), was, now), true);
  assert.equal(D.turnRestores(turnOf({ isOwner: false, hasPlayerOwner: false }), was, now), false);
  assert.equal(D.turnRestores(turnOf({ isOwner: true }), now, now), false, "turns renumbered, same turn");
  assert.equal(D.turnRestores(turnOf({ isOwner: true }, "c2"), was, now), false, "another combat's turn");
  game.user = gmUser;
});
await test("dismiss: the GM's bar returns on an NPC turn only", async () => {
  await D.dismiss(combat);
  assert.equal(D.turnRestores(turnOf({ isOwner: true, hasPlayerOwner: false }), was, now), true);
  assert.equal(D.turnRestores(turnOf({ isOwner: true, hasPlayerOwner: true }), was, now), false);
});
await test("dismiss: a new GM suggestion shows a player's bar again, one already seen does not", async () => {
  scene.tokens.length = 0; combat.combatants.length = 0;
  const pc = add(makeToken({ id: "pcD", x: 0, y: 0 }));
  pc.isOwner = true;
  canvas.scene.tokens = scene.tokens;
  asPlayer();
  await pc.setFlag("flight-plan", "proposal", { status: "sent", t: 1 });
  await D.dismiss(combat);
  assert.equal(D.isDismissed(combat), true, "suggestion already on screen when hidden");
  await pc.setFlag("flight-plan", "proposal", { status: "draft", t: 2 });
  assert.equal(D.isDismissed(combat), true, "a draft is not shown to the player");
  await pc.setFlag("flight-plan", "proposal", { status: "sent", t: 3 });
  assert.equal(D.isDismissed(combat), false);
  game.user = gmUser;
  assert.equal(D.isDismissed(combat), true, "suggestions do not affect the GM");
  delete canvas.scene.tokens;
});
await test("dismiss: a failing hide from the key reaches the logger", async () => {
  const P = await import("../scripts/panel.mjs");
  const { log } = await import("../scripts/diag.mjs");
  const lg = log();
  const guard = lg.guard;
  const errors = [];
  lg.guard = async (label, fn) => { try { return await fn(); } catch (err) { errors.push([label, err.message]); } };
  store.barHidden = { combatId: "c1", seen: [] };
  game.settings.set = async () => { throw new Error("disk full"); };
  assert.equal(P.onToggleKey(), true, "key consumed");
  await new Promise(r => setTimeout(r, 10));
  assert.deepEqual(errors[0], ["bar show", "disk full"]);
  combat.started = false;
  assert.equal(P.onToggleKey(), false, "no combat: key left alone");
  combat.started = true;
  lg.guard = guard;
});
await test("the bar draws for a token that has a saved plan", async () => {
  const P = await import("../scripts/panel.mjs");
  const { log } = await import("../scripts/diag.mjs");
  const lg = log();
  const saved = { guard: lg.guard, doc: globalThis.document, controlled: canvas.tokens, scene: canvas.scene.tokens };
  const errors = [];
  lg.guard = async (label, fn) => { try { return await fn(); } catch (err) { errors.push([label, err.message]); } };
  let html = "";
  const element = () => ({ style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, querySelector: () => ({ hidden: true, addEventListener() {}, setAttribute() {}, contains: () => false, querySelector: () => null }), querySelectorAll: () => [],
    append() {}, appendChild() {}, prepend() {}, addEventListener() {}, setAttribute() {}, remove() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }),
    set innerHTML(v) { if (v.includes("fp-main")) html = v; } });
  globalThis.document = { createElement: element, body: element(), getElementById: () => null };
  scene.tokens.length = 0; combat.combatants.length = 0;
  const pc = add(makeToken({ id: "pcBar", x: 0, y: 0 }));
  canvas.scene.tokens = scene.tokens;
  canvas.tokens = { controlled: [{ document: pc }] };
  store.barHidden = null;
  await pc.setFlag("flight-plan", "plan", { legs: [{ waypoints: [{ x: 100, y: 0, action: "walk" }] }] });
  await P.renderPanel();
  assert.deepEqual(errors, []);
  assert.ok(html.includes('data-fp="go"'), "Next button drawn");
  // 0.23.0 GM bar: Move and Action rows open; goal rows and the Fix menu in the page, hidden; Reaction chip in the header.
  const flat = html.replace(/\s+/g, " ");
  assert.ok(/data-row="move" data-fp-menu="more" hidden[^>]*>[\s\S]*?data-fp="plan"/.test(flat), `Plan path in the Move row under More: ${flat.slice(0, 2500)}`);
  assert.ok(/data-row="g-hurt"(?! data-fp-menu)(?![^>]*hidden)[^>]*>[\s\S]*?data-fp="goal-attack"/.test(flat), "goal rows open, no menu");
  assert.ok(/data-row="speed" data-fp-menu="fix" hidden[^>]*>[\s\S]*?data-fp="plus"/.test(flat), "5 ft in the hidden Fix menu");
  assert.ok(/fp-head">[\s\S]*?data-fp="reaction"/.test(flat), "Reaction chip in the header");
  // 0.39.3: a title strip like a Foundry window: title, menu and close in the strip, not in the name row.
  assert.ok(/fp-titlebar">\s*<span class="fp-title">Flight Plan<\/span>[\s\S]*?data-fp="menu"[\s\S]*?data-fp="dismiss"/.test(flat), "title strip has the title, the menu and close");
  const mainRow = flat.slice(flat.indexOf('class="fp-main"'), flat.indexOf('class="fp-rows"'));
  assert.ok(!mainRow.includes('data-fp="dismiss"') && !mainRow.includes("fp-report"), "no close button and no report row in the name row");
  assert.ok(!flat.includes("fp-grip"), "no grip dots");
  assert.ok(!flat.includes('data-fp="goals"') && flat.includes('data-fp="fix"') && flat.includes('data-fp="more"'), "GM toggles: More and Fix");
  assert.ok(!/data-fp="switch/.test(flat), "no Switch to buttons");
  lg.guard = saved.guard; globalThis.document = saved.doc; canvas.tokens = saved.controlled; canvas.scene.tokens = saved.scene;
});
Object.assign(game.settings, settings); game.user = gmUser;

await test("reach uses where a moving hostile ends up, not where it is drawn (Foundry v14)", async () => {
  const mover = makeToken({ id: "rmover", x: 0, y: 0 });
  const h = makeToken({ id: "rgob", x: 100, y: 0, disposition: -1, owner: false });
  Object.defineProperty(h, "x", { get: () => 400 }); // drawn 3 squares further, still sliding in
  h.elevation = 20; // drawn elevation mid-animation; saved elevation is 0
  const inReach = T.reachTester(mover);
  assert.equal(inReach({ x: 0, y: 0, elevation: 0 }, h), true, "adjacent at its saved square");
  assert.equal(inReach({ x: 1000, y: 0, elevation: 0 }, h), false);
});

await test("live self-test suite is a function usedtp Logger can register", async () => {
  const { suite, dryRunSetup } = await import("../scripts/selftest.mjs");
  assert.equal(typeof suite, "function");
  assert.equal(typeof dryRunSetup, "function", "the shared dry run (usedtp Logger 1.3.0) needs dryRunSetup");
});

await test("a second dry run in the same page is refused: the first one's hooks are still listening", async () => {
  const { dryRunSetup } = await import("../scripts/selftest.mjs");
  globalThis.flightPlanDryRunHooks = true;
  try {
    await assert.rejects(() => dryRunSetup(), /reload/i);
    assert.equal(globalThis.flightPlanDryRun, undefined, "nothing was set up");
  } finally { delete globalThis.flightPlanDryRunHooks; }
});

/* ---- 0.23.0 bar layout (05 section 17a, 17d, 17e, 17h, 17i) ---- */
const L = await import("../scripts/layout.mjs");
const GT = await import("../scripts/goal-tree.mjs");
const { readFileSync } = await import("node:fs");
const src = f => readFileSync(new URL(`../scripts/${f}`, import.meta.url), "utf8");
await test("layout: every data-fp the bar draws has one place", () => {
  const panel = src("panel.mjs");
  const names = new Set([...panel.matchAll(/\baddButton\(\s*"([a-z]+)"/g), ...panel.matchAll(/data-fp="([a-z]+)"/g)].map(m => m[1]));
  for (const drawnByLayout of ["pick", "wait", "choice", "card", "aoemust", "reopen", "aoeok", "aoeskip", "aoeyou", "aoeallies", "aoeally", "aoespot", "triggertext", "menu", "report-error", "report-unclear", "reset-pos"]) names.delete(drawnByLayout); // choice and card sit in the goal cards (05b 18.0), not in a layout row
  assert.ok(names.size > 50, `found ${names.size} names`);
  const missing = [...names].filter(n => !L.PLACE[n]);
  assert.deepEqual(missing, [], "names with no place");
  assert.ok(!/switch\$\{/.test(panel), "no index-named Switch to buttons (picker instead)");
  const kinds = [...src("hold-bar.mjs").matchAll(/\badd\(\s*"([A-Za-z]+)"/g)].map(m => m[1]);
  assert.equal(kinds.length, 10, `hold kinds: ${kinds}`);
  assert.deepEqual(kinds.filter(k => !L.HOLD_PLACE[k]), [], "hold kinds with no place");
  for (const id of ["fix", "goals", "more"]) assert.ok(!L.PLACE[id], `menu toggle ${id} is drawn by the layout, not placed`);
  assert.equal(L.GOALS, undefined, "the 17i goal list is gone (05b 18.0): goals come from goal-tree.mjs");
  for (const g of GT.GROUPS) assert.ok(L.ROWS[`g-${g.id}`] === g.label, `group row ${g.id} has its label`);
});
const baseSummary = { name: "Test Fighter", kind: "character", conditions: [], spells: [], items: [{ name: "Longsword", kind: "weapon" }], features: [], concentratingOn: null, mount: { near: false, mounted: false }, hazard: false, bonusAttacks: [], allyConditions: [], gear: true, objectNear: false };
const every = [...Object.keys(L.PLACE).filter(fp => L.PLACE[fp] !== "header").map(fp => ({ fp, html: fp })), ...GT.goalItems(GT.goalTree(baseSummary))];
const where = (out, fp) => out.rows.filter(r => r.items.some(i => i.fp === fp));
await test("layout: GM bar puts each button in one row; Fix and Goals are closed but in the page", () => {
  const out = L.layoutBar([...every, { fp: "hold0", place: "now" }, { fp: "reaction" }, { fp: "dismiss" }], { gm: true, planning: false });
  for (const fp of Object.keys(L.PLACE).filter(f => !["what", "target", "travel", "avoid", "edit", "finish", "header", "ask"].includes(L.PLACE[f]))) {
    assert.equal(where(out, fp).length, 1, `${fp} in ${where(out, fp).map(r => r.id)}`);
  }
  assert.deepEqual(out.header.map(i => i.fp), ["reaction", "dismiss"]);
  assert.equal(where(out, "hold0")[0].id, "now");
  const plus = where(out, "plus")[0];
  assert.equal(plus.id, "speed"); assert.equal(plus.menu, "fix"); assert.equal(plus.hidden, true, "Fix closed");
  assert.equal(where(out, "teleport")[0].id, "position");
  assert.equal(where(out, "effects")[0].id, "setup");
  assert.equal(where(out, "goal-attack")[0].hidden, false, "goal rows are never hidden");
  assert.equal(where(out, "goal-attack")[0].menu, null, "goal rows have no menu");
  assert.equal(where(out, "goal-attack")[0].id, "g-hurt");
  assert.equal(`${where(out, "disengage")[0].menu}:${where(out, "disengage")[0].hidden}`, "more:true", "Action row under More");
  assert.equal(`${where(out, "plan")[0].menu}:${where(out, "plan")[0].hidden}`, "more:true", "Move row under More");
  assert.equal(where(out, "go")[0].id, "now");
  assert.deepEqual(out.toggles, ["more", "fix"]);
  const order = out.rows.map(r => r.id);
  assert.deepEqual(order.filter(id => !id.startsWith("g-")), ["now", "move", "action", "speed", "position", "setup"]);
  assert.deepEqual([order[0], order[1].slice(0, 2), order.indexOf("move") > order.lastIndexOf("g-social")], ["now", "g-", true], `goals right after Now: ${order}`);
  assert.ok(!out.rows.some(r => ["what", "target", "travel", "avoid", "edit", "finish", "ask"].includes(r.id) && r.items.length), "no planner or player rows");
  const open = L.layoutBar(every, { gm: true, planning: false, fixOpen: true, moreOpen: true });
  assert.equal(where(open, "plus")[0].hidden, false, "Fix open");
  assert.equal(where(open, "plan")[0].hidden, false, "More open");
  assert.equal(where(open, "goal-hide")[0].id, "g-safe");
});
await test("layout: player bar shows goals; Move, Action and Ask GM stay in the page under More", () => {
  const out = L.layoutBar(every, { gm: false, planning: false });
  assert.deepEqual(out.rows.filter(r => !r.hidden).map(r => r.id), ["now", "g-hurt", "g-hinder", "g-help", "g-away", "g-safe", "g-somewhere", "g-explore", "g-social"]);
  assert.deepEqual(out.rows.filter(r => r.hidden).map(r => `${r.id}:${r.menu}`), ["move:more", "action:more", "ask:more"]);
  assert.equal(where(out, "goal-movement")[0].id, "g-somewhere");
  assert.equal(out.rows.filter(r => r.id === "g-hurt")[0].items.map(i => i.label).join(", "), "Attack");
  assert.equal(out.rows.filter(r => r.id === "g-hurt")[0].label, "Hurt enemies");
  assert.deepEqual(out.toggles, ["more"]);
  assert.equal(where(L.layoutBar(every, { gm: false, planning: false, moreOpen: true }), "back")[0].hidden, false, "More open");
});
await test("layout: planning bar is How, Lower, Raise | Avoid | Set waypoint, Undo ... | Apply last", () => {
  const planned = ["apply", "setpoint", "undo", "how", "avoid", "leg", "raise", "wipe", "lower", "drophere", "bring", "beyond"].map(fp => ({ fp }));
  const out = L.layoutBar(planned, { gm: true, planning: true, fixOpen: true });
  assert.deepEqual(out.rows.map(r => `${r.id}:${r.items.map(i => i.fp).join(",")}`),
    ["now:beyond", "travel:how,raise,lower", "avoid:avoid", "edit:setpoint,undo,leg,wipe,drophere,bring", "finish:apply"]);
  assert.deepEqual(out.rows.map(r => r.label), ["Now", "How", "Avoid", "", ""], "row labels");
  assert.ok(!/<option value="">Auto/.test(src("panel.mjs")), "the travel drop-down is gone (How row instead)");
  assert.ok(out.rows.every(r => !r.hidden), "nothing hidden while planning");
  assert.deepEqual(out.toggles, []);
});
await test("picker: GM rows NPCs and PCs in order; defeated NPCs out; same names numbered; player sees only own", () => {
  const e = [
    { id: "a", name: "Test Goblin", pc: false, owned: true, defeated: false, turn: true },
    { id: "b", name: "Test Fighter", pc: true, owned: true, defeated: false, turn: false },
    { id: "c", name: "Test Goblin", pc: false, owned: true, defeated: false, turn: false },
    { id: "d", name: "Test Wolf", pc: false, owned: true, defeated: true, turn: false },
    { id: "e", name: "Test Rogue", pc: true, owned: true, defeated: true, turn: false }
  ];
  const gm = L.pickerRows(e, { gm: true });
  assert.deepEqual(gm.map(r => `${r.label}: ${r.items.map(i => i.text).join(", ")}`), ["NPCs: Test Goblin, Test Goblin 2", "PCs: Test Fighter, Test Rogue"]);
  assert.equal(gm[0].items[0].turn, true, "whose turn it is is marked");
  const mine = e.map(x => ({ ...x, owned: ["b", "d"].includes(x.id) }));
  assert.deepEqual(L.pickerRows(mine, { gm: false }).map(r => `${r.label}: ${r.items.map(i => i.text).join(", ")}`), ["You run: Test Fighter, Test Wolf"]);
  assert.deepEqual(L.pickerRows(mine.map(x => ({ ...x, owned: x.id === "b" })), { gm: false }), [], "hidden with only one");
});
await test("0.39.3: Error and Unclear are in the title strip menu and the bar is placed after the strip is built", () => {
  const panel = src("panel.mjs");
  assert.ok(/data-fp="report-error"[\s\S]*?Report: Error/.test(panel) && /data-fp="report-unclear"[\s\S]*?Report: Unclear/.test(panel) && /data-fp="reset-pos"[\s\S]*?Reset bar position/.test(panel), "menu items");
  assert.ok(!/reportBar\(/.test(panel) && !/fp-report-slot/.test(panel), "no Error and Unclear row in the name row");
  assert.ok(panel.indexOf("addTitleDrag(el)") > panel.indexOf("el.innerHTML") && panel.indexOf("applyPos(el)") > panel.indexOf("addTitleDrag(el)"), "strip built, then dragged, then placed");
});

/* ---- 0.25.0 How row, Opportunity Attack warning, Avoid row (05 section 17g) ---- */
const AV = await import("../scripts/avoid-core.mjs");
await test("17g.3 Avoid row: only what the creature has, each with its cost; checked names only", () => {
  const ids = c => AV.avoidOptions(c).map(a => a.id);
  assert.deepEqual(ids({ names: [] }), ["disengage"], "everyone can Disengage");
  assert.equal(AV.avoidOptions({}).find(a => a.id === "disengage").cost, "Action");
  // Names that must not match: the Haste spell on the sheet (only the Haste effect counts), an Eagle beast, "Cunning".
  assert.deepEqual(ids({ names: ["Cunning Action", "Haste", "Eagle", "Cunning"] }), ["disengage", "cunning"]);
  assert.equal(AV.avoidOptions({ names: ["Cunning Action"] })[1].cost, "Bonus Action");
  assert.deepEqual(ids({ names: ["Haste"], effects: ["Haste"] }), ["disengage", "haste"], "Haste effect counts");
  assert.deepEqual(ids({ effects: ["Hasted"] }), ["disengage", "haste"], "dnd5e's Haste spell applies an effect named Hasted");
  assert.deepEqual(ids({ names: ["Patient Defense", "Step of the Wind", "Rage of the Wilds", "Evasive Footwork", "Boon of Speed"] }),
    ["disengage", "patient", "wind", "eagle", "footwork", "escape"]);
  assert.equal(AV.avoidOptions({ names: ["Evasive Footwork"] })[1].cost, "Bonus Action, 1 Superiority Die");
  assert.deepEqual(ids({ effects: ["Conjure Woodland Beings"] }), ["disengage", "woodland"]);
  // NPCs (17g.5): Nimble Escape, Flyby (a "(Bat)" suffix is the same trait), Agile Movement is not Flyby or anything.
  assert.deepEqual(ids({ names: ["Nimble Escape", "Flyby (Bat)", "Agile Movement"] }), ["disengage", "nimble", "flyby"]);
  const tp = AV.avoidOptions({ teleports: [{ id: "misty-step", name: "Misty Step", range: 30, cost: "Bonus Action, level 2 spell slot" }, { id: "x", name: "Odd Step", range: 15 }] });
  assert.deepEqual(tp.slice(1), [
    { id: "tp:misty-step", label: "Teleport: Misty Step (30 ft)", cost: "Bonus Action, level 2 spell slot", kind: "teleport", how: "tp:misty-step" },
    { id: "tp:x", label: "Teleport: Odd Step (15 ft)", cost: "see the sheet", kind: "teleport", how: "tp:x" }]);
  assert.equal(AV.activationCost("bonus", 2), "Bonus Action, level 2 spell slot");
  assert.equal(AV.activationCost("action", 0), "Action");
  assert.equal(AV.activationCost("none", 0), null);
  for (const a of AV.AVOID) assert.ok(a.page && a.cost && a.label, `rule ${a.id} cites a page`);
});
await test("17j core: thoughtReachCore gives the picked reach for a kind, 5 ft with no pick", () => {
  assert.equal(AV.thoughtReachCore({}, "ogre"), 5, "no pick");
  assert.equal(AV.thoughtReachCore({ ogre: 10 }, "ogre"), 10, "picked kind");
  assert.equal(AV.thoughtReachCore({ ogre: 10 }, "goblin"), 5, "another kind");
  assert.equal(AV.thoughtReachCore(undefined, "ogre"), 5, "no flag at all");
});
await test("17g.2 and 17g.4: warning and route words", () => {
  assert.equal(AV.PLAYER_REACH, 5, "players assume 5 ft reach");
  assert.equal(AV.warningText(["Test Goblin", "Test Ally"]), "This path provokes an Opportunity Attack: Test Goblin, Test Ally.");
  assert.equal(AV.warningText([]), "");
  const pts = [{ action: "walk" }, { action: "walk" }, { action: "jump", fpJump: "high" }, { action: "blink", fpTeleport: { id: "misty-step" } }, { action: "blink", fpTeleport: { id: "y", name: "Shadow Step" } }];
  assert.equal(AV.howText(pts, id => (id === "misty-step" ? "Misty Step" : "?")), "Walk, High Jump, Teleport: Misty Step, Teleport: Shadow Step");
  assert.equal(AV.routeLine({ how: "Walk" }), "Walk");
  assert.equal(AV.routeLine({ how: "Climb", avoid: { label: "Disengage", cost: "Action" }, note: "rope" }), "Climb · Avoid: Disengage, Action · Note: rope");
});

// ---------- 17i lit squares (0.26.0, B51) ----------
const GC = await import("../scripts/goal-core.mjs");
const weapon = (name, type, range, extra = {}) => ({ id: name, name, type: "weapon", system: { equipped: true, type: { value: type, baseItem: extra.base }, range: { units: "ft", ...range }, activities: [] , ...extra.sys } });
const spell = (name, range, { attack = false, template = "" } = {}) => ({ id: name, name, type: "spell", system: { range, target: { template: { type: template } }, activities: attack ? [{ type: "attack", attack: { type: { value: "ranged" } }, damage: { parts: [{}] } }] : [{ type: "heal" }] } });
const longbow = GC.useOf(weapon("Longbow", "martialR", { value: 150, long: 600 }));
const handXbow = GC.useOf(weapon("Hand Crossbow", "simpleR", { value: 30, long: 120 }, { base: "handcrossbow" }));
const fireBolt = GC.useOf(spell("Fire Bolt", { units: "ft", value: "120" }, { attack: true }));
const cure = GC.useOf(spell("Cure Wounds", { units: "touch" }));
await test("17i range rules: long range, enemy within 5 ft, and the three feats (PHB pp36, 276, 256, 262, 263)", () => {
  const none = new Set();
  const shade = (use, d, o = {}) => GC.shadeFor("range", { use, feet: d, ...o })?.shade ?? null;
  assert.equal(shade(longbow, 100), "green");
  assert.equal(shade(longbow, 300), "amber");
  assert.equal(GC.shadeFor("range", { use: longbow, feet: 300 }).why, "long range: Disadvantage");
  assert.equal(shade(longbow, 700), null);
  assert.equal(shade(longbow, 100, { enemyNear: true }), "amber");
  assert.equal(shade(longbow, 100, { clear: false }), null, "no line of sight: not lit");
  const sharp = GC.featsOf(["Sharpshooter"]);
  assert.equal(shade(longbow, 300, { feats: sharp }), "green", "Sharpshooter: long range");
  assert.equal(shade(longbow, 100, { feats: sharp, enemyNear: true }), "green", "Sharpshooter: within 5 ft");
  const xbow = GC.featsOf(["Crossbow Expert"]);
  assert.equal(shade(handXbow, 20, { enemyNear: true }), "amber", "hand crossbow without the feat");
  assert.equal(shade(handXbow, 20, { feats: xbow, enemyNear: true }), "green", "Crossbow Expert with a crossbow");
  assert.equal(shade(longbow, 20, { feats: xbow, enemyNear: true }), "amber", "Crossbow Expert with a Longbow");
  const sniper = GC.featsOf(["Spell Sniper"]);
  assert.deepEqual(GC.rangeOf(fireBolt, "range", sniper), { max: 180, normal: null });
  assert.deepEqual(GC.rangeOf(fireBolt, "range", none), { max: 120, normal: null });
  assert.equal(shade(fireBolt, 10, { feats: sniper, enemyNear: true }), "green", "Spell Sniper: within 5 ft");
  assert.deepEqual(GC.rangeOf(cure, "next", sniper), { max: 5, normal: null }, "touch stays 5 ft");
  assert.equal(GC.featsOf(["Sharpshooter Training", "Spell Sniperish"]).size, 0, "names that must not match");
  const healWord = GC.useOf(spell("Healing Word", { units: "ft", value: "60" }));
  assert.equal(shade(healWord, 30, { enemyNear: true }), "green", "no attack roll: no Disadvantage within 5 ft");
});
await test("17i uses: melee and touch for Get next to, ranged for Get in range; unequipped and area left out", () => {
  const items = [
    weapon("Longsword", "martialM", { value: null, long: null, reach: 5 }), weapon("Longbow", "martialR", { value: 150, long: 600 }),
    { ...weapon("Dagger", "simpleM", { value: 20, long: 60, reach: 5 }), system: { ...weapon("Dagger", "simpleM", { value: 20, long: 60, reach: 5 }).system, equipped: false } },
    spell("Fire Bolt", { units: "ft", value: "120" }, { attack: true }), spell("Cure Wounds", { units: "touch" }),
    spell("Fireball", { units: "ft", value: "150" }, { template: "sphere" }), spell("Shield", { units: "self" })
  ];
  const uses = items.map(i => GC.useOf(i, { character: true }));
  assert.equal(GC.usesForGoal(uses, "next").map(u => u.name).join(", "), "Longsword", "a healing touch spell is not an attack (05 22.1)");
  assert.equal(GC.usesForGoal(uses, "range").map(u => u.name).join(", "), "Longbow, Fire Bolt");
  const npcDagger = GC.useOf(items[2], { character: false });
  assert.equal(npcDagger.melee && npcDagger.ranged, true, "an NPC's thrown dagger is both");
  assert.equal(GC.useOf(weapon("Glaive", "martialM", { reach: 10 })).reach, 10);
  const bite = { id: "b", name: "Bite", type: "weapon", system: { type: { value: "natural" }, range: { reach: 5 }, activities: [{ type: "attack", attack: { type: { value: "melee" } } }] } };
  assert.equal(GC.useOf(bite, { character: false }).melee, true, "natural weapon read from its attack activity");
});
await test("17i other goals and the goal in words", () => {
  assert.equal(GC.shadeFor("next", { use: { reach: 5 }, feet: 5 }).shade, "lit");
  assert.equal(GC.shadeFor("next", { use: { reach: 5 }, feet: 10 }), null);
  assert.equal(GC.shadeFor("away", { inReach: true }), null);
  assert.equal(GC.shadeFor("away", { inReach: false }).shade, "lit");
  assert.equal(GC.shadeFor("hide", { seen: true }), null);
  assert.equal(GC.shadeFor("hide", { seen: false }).shade, "lit");
  assert.equal(GC.shadeFor("retreat", { seen: true }).shade, "amber");
  assert.equal(GC.shadeFor("retreat", { seen: false }).shade, "green");
  assert.equal(GC.shadeFor("retreat", { inReach: true }), null);
  assert.equal(GC.shadeFor("protect", { feet: 5 }).shade, "lit");
  assert.equal(GC.shadeFor("protect", { feet: 10 }), null);
  assert.equal(GC.shadeFor("there", {}), null, "Go there lights nothing");
  assert.equal(GC.goalLine({ id: "attack", label: "Attack", use: "Longbow", target: "Test Goblin" }), "Goal: Attack Test Goblin with Longbow");
  assert.equal(GC.goalLine({ id: "protect", label: "Protect an ally", target: "Test Ally" }), "Goal: Protect an ally: Test Ally");
  assert.equal(GC.goalLine({ id: "retreat", label: "Retreat" }), "Goal: Retreat");
  assert.equal(GC.goalLine({ id: "next", label: "Get next to", use: "Longsword", target: "Test Goblin" }), "Goal: Get next to Test Goblin with Longsword", "a plan saved by 0.26 still reads");
  assert.equal(GC.goalLine(null), "");
  assert.equal(AV.routeLine({ how: "Walk", goal: "Goal: Break away" }), "Walk · Goal: Break away");
  assert.deepEqual(Object.keys(GC.LIT_GOALS), ["attack", "retreat", "hide", "protect"]);
  assert.equal(GC.modeOf("attack", { melee: true, ranged: false }), "next");
  assert.equal(GC.modeOf("attack", { melee: false, ranged: true }), "range");
  assert.equal(GC.modeOf("attack", { melee: true, ranged: true }), "next", "thrown melee weapon: reach first");
  assert.equal(GC.modeOf("retreat"), "retreat");
  assert.deepEqual(GC.DASH_GOALS, ["attack"], "the With row Dash toggle goes with Attack only: Retreat has its own Dash row (05 22.4)");
  assert.ok(src("panel.mjs").includes("DASH_GOALS.includes(g.id)"), "the bar uses that list");
  assert.equal(GC.modeOf("movement"), null, "Movement lights nothing");
  assert.equal(GC.modeOf("attack", null), null, "Attack lights nothing until a weapon is picked");
});
await test("17i goals.mjs loads; the bar status for lit squares", async () => {
  const GO = await import("../scripts/goals.mjs");
  assert.equal(GO.litText(null), "");
  assert.equal(GO.litText([{ shade: "lit" }]), "1 square lit. Click one.");
  assert.equal(GO.litText([{ shade: "green" }, { shade: "amber", why: "long range: Disadvantage" }]), "2 squares lit (1 amber: long range: Disadvantage). Click one.");
  assert.ok(GO.litText([]).startsWith("No square serves this goal"));
  assert.deepEqual(GO.targetsFor({ parent: { tokens: [] } }, "away"), [], "a goal without a target lists nobody");
});
await test("18.10 planning bar: Set waypoint only with an end square, then Undo, New leg, Start over, Apply (primary)", () => {
  const panel = src("panel.mjs");
  const add = name => panel.indexOf(`addButton("${name}"`);
  assert.ok(add("setpoint") > 0 && add("setpoint") < add("undo") && add("undo") < add("leg") && add("leg") < add("wipe") && add("wipe") < add("apply"), "order in the planning bar");
  assert.match(panel, /if \(endSquare\(\)\) addButton\("setpoint"/, "Set waypoint only while there is an end square");
  assert.match(panel, /addButton\("undo", "[^"]+", "Undo",/, "label Undo");
  assert.match(panel, /addButton\("apply", "[^"]+", "Apply",.*"fp-primary"\)/, "Apply is primary");
  assert.match(panel, /on\("setpoint", \(\) => setPoint\(\)\);/);
  assert.match(panel, /on\("apply", \(\) => stopPlanning\(true, \{ applied: true \}\)\);/);
  assert.ok(!/addButton\("done"|on\("done"/.test(panel), "no Done button");
  assert.ok(panel.includes("Press Apply before you select another token."), "reminder");
  assert.ok(panel.includes("Click a square: end square. Click it again or Set waypoint to lock it. Right-click or Backspace: Undo. Enter: Apply."), "status line");
});
await test("17i bar names: With, Target and Dash each have one place", () => {
  assert.equal(L.PLACE.use, "what");
  assert.equal(L.PLACE.aim, "target");
  assert.equal(L.PLACE.goaldash, "what");
  const lay = L.layoutBar([{ fp: "use" }, { fp: "aim" }, { fp: "goaldash" }, { fp: "apply" }], { gm: false, planning: true });
  assert.deepEqual(lay.rows.map(r => r.id), ["what", "target", "finish"]);
});

// ---------- 05b section 18.0 and 18.1: the goal tree (0.27.0, B74) ----------
const mk = (o = {}) => ({ ...baseSummary, ...o });
const groupOf = (tree, id) => tree.groups.find(g => g.id === id);
const labels = (tree, id) => (groupOf(tree, id)?.goals ?? []).map(g => g.label);
const ids = (tree, id) => (groupOf(tree, id)?.goals ?? []).map(g => g.id);
const allGoals = tree => tree.groups.flatMap(g => g.goals);
const spellOf = (name, level, o = {}) => ({ name, level, tags: ["damage"], scopes: ["single"], action: "Action", concentration: false, effect: "", ...o });
await test("18.0 frame shape: groups in order, every goal has id, label, group; nothing disabled or grey", () => {
  const tree = GT.goalTree(mk());
  assert.deepEqual(tree.groups.map(g => g.id), ["hurt", "hinder", "help", "away", "safe", "somewhere", "explore", "social"]);
  assert.deepEqual(tree.groups.map(g => g.label), ["Hurt enemies", "Hinder enemies", "Help allies", "Get away", "Stay safe", "Get somewhere", "Exploration", "Social interaction"]);
  for (const g of allGoals(tree)) {
    assert.ok(g.id && g.label && g.group, `goal has id, label and group: ${JSON.stringify(g)}`);
    assert.ok(!("disabled" in g) && !("grey" in g) && !("greyed" in g), `${g.id} has no disabled or grey field`);
    assert.equal(groupOf(tree, g.group).goals.includes(g), true, `${g.id} sits in its own group`);
  }
  assert.equal(tree.concentration, null);
});
await test("18.0 not shown, not grey: a fighter with a Longsword and no spells", () => {
  const tree = GT.goalTree(mk());
  const have = allGoals(tree).map(g => g.id);
  for (const gone of ["spellDamage", "control", "debuff", "illusion", "summon", "buff", "healing", "baAttack", "endCondition", "hazard", "escape", "standUp", "mount", "dismount"]) assert.ok(!have.includes(gone), `${gone} not shown (${have})`);
  assert.deepEqual(labels(tree, "hurt"), ["Attack"]);
  assert.deepEqual(labels(tree, "hinder"), ["Grapple", "Shove"]);
  assert.deepEqual(labels(tree, "help"), ["Help", "Protect an ally"]);
  assert.deepEqual(labels(tree, "away"), ["Retreat", "Sneak away"]);
  assert.deepEqual(labels(tree, "safe"), ["Dodge", "Take cover", "Hide", "Drop prone"]);
  assert.deepEqual(labels(tree, "explore"), ["Search", "Study", "Utilize"]);
  assert.deepEqual(labels(tree, "social"), ["Influence"]);
});
await test("18.0 spell goals appear with a spell or item for them, in 18.1 order", () => {
  const caster = mk({ spells: [spellOf("Fire Bolt", 0), spellOf("Cure Wounds", 1, { tags: ["healing"] }), spellOf("Hold Person", 2, { tags: ["control"] }), spellOf("Bane", 1, { tags: ["debuff"], concentration: true }), spellOf("Bless", 1, { tags: ["buff"], concentration: true }), spellOf("Silent Image", 1, { tags: ["illusion"] }), spellOf("Unseen Servant", 1, { tags: [] })] });
  const tree = GT.goalTree(caster);
  assert.deepEqual(ids(tree, "hurt"), ["attack", "spellDamage"]);
  assert.deepEqual(ids(tree, "hinder"), ["grapple", "shove", "control", "debuff", "illusion"]);
  assert.deepEqual(ids(tree, "help"), ["healing", "buff", "help", "protect", "summon"]);
  const bonus = GT.goalTree(mk({ bonusAttacks: ["Martial Arts"] }));
  assert.deepEqual(ids(bonus, "hurt"), ["attack", "baAttack"]);
  assert.deepEqual(ids(GT.goalTree(mk({ items: [{ name: "Potion of Healing", kind: "magic", tags: ["healing"], scopes: ["single"], action: "Bonus Action", quantity: 1 }] })), "help"), ["healing", "help", "protect"], "an item counts as a source");
});
await test("18.0 Concentration line and the warning under a picked spell", () => {
  const cleric = mk({ concentratingOn: "Bless", spells: [spellOf("Shield of Faith", 1, { tags: ["buff"], concentration: true, effect: "+2 AC" }), spellOf("Cure Wounds", 1, { tags: ["healing"] })] });
  assert.equal(GT.goalTree(cleric).concentration, "Concentrating on Bless");
  const sof = GT.spellRow(cleric.spells[0], cleric);
  assert.equal(sof.warning, "Bless will end");
  assert.equal(sof.concentration, true);
  assert.equal(GT.spellRow(cleric.spells[1], cleric).warning, null, "a spell that needs no Concentration does not end it");
  assert.equal(GT.spellRow(cleric.spells[0], mk()).warning, null, "nothing to end when not concentrating");
});
await test("18.0 magic item rows: potion and wand sit in the goal they serve, line 2 names the action and what is left", () => {
  const cleric = mk({ items: [
    { name: "Potion of Healing", kind: "magic", tags: ["healing"], scopes: ["single"], action: "Bonus Action", quantity: 2 },
    { name: "Wand of Magic Missiles", kind: "magic", tags: ["damage"], scopes: ["single", "multiple"], action: "Magic action", charges: 5 }
  ], spells: [spellOf("Cure Wounds", 1, { tags: ["healing"] })] });
  const heal = GT.level3("healing", "single", cleric);
  const potion = heal.find(r => r.name === "Potion of Healing");
  assert.equal(potion.line2, "Bonus Action, 2 left");
  assert.equal(potion.item, true, "magic item flag (blue outline)");
  assert.equal(potion.when, "Bonus Action");
  const wand = GT.level3("spellDamage", "multiple", cleric).find(r => r.name === "Wand of Magic Missiles");
  assert.equal(wand.line2, "Magic action, 5 charges");
  assert.equal(wand.item, true);
  assert.equal(wand.when, "Action", "a Magic action sits under Action");
  assert.equal(GT.level3("spellDamage", "aoe", cleric).some(r => r.name === "Wand of Magic Missiles"), false, "the wand is not an AoE source");
  assert.equal(heal.find(r => r.name === "Cure Wounds").item, false);
  assert.deepEqual(heal.map(r => r.when), ["Action", "Bonus Action"], "Action rows before Bonus Action rows");
});
await test("18.0 spell scope: cantrips and spell levels 1 and 2 only", () => {
  const wiz = mk({ spells: [spellOf("Burning Hands", 1, { scopes: ["aoe"] }), spellOf("Fireball", 3, { scopes: ["aoe"] }), spellOf("Shatter", 2, { scopes: ["aoe"] }), spellOf("Fire Bolt", 0)] });
  assert.deepEqual(GT.level3("spellDamage", "aoe", wiz).map(r => r.name), ["Burning Hands", "Shatter"]);
  assert.deepEqual(GT.level3("spellDamage", "single", wiz).map(r => r.name), ["Fire Bolt"]);
  assert.deepEqual(GT.level2("spellDamage", wiz).map(c => c.id), ["single", "aoe"], "Multiple target is not shown: no spell for it");
  assert.deepEqual(GT.level2("spellDamage", wiz).map(c => c.label), ["Single target", "AoE"]);
  assert.deepEqual(GT.level2("attack", wiz), [], "Attack has no level 2 (18.2)");
});
await test("18.1 Get somewhere is contextual: Movement alone, then Stand up when Prone", () => {
  assert.deepEqual(labels(GT.goalTree(mk()), "somewhere"), ["Movement"]);
  const prone = GT.goalTree(mk({ conditions: ["prone"] }));
  assert.deepEqual(labels(prone, "somewhere"), ["Movement", "Stand up"]);
  assert.ok(!labels(prone, "safe").includes("Drop prone"), "Drop prone not when Prone");
  assert.ok(labels(GT.goalTree(mk()), "safe").includes("Drop prone"));
});
await test("18.1 Mount: a willing creature within 5 ft; Dismount when mounted", () => {
  assert.deepEqual(labels(GT.goalTree(mk({ mount: { near: true, mounted: false } })), "somewhere"), ["Movement", "Mount"]);
  assert.deepEqual(labels(GT.goalTree(mk({ mount: { near: true, mounted: true } })), "somewhere"), ["Movement", "Dismount"], "mounted: Dismount, not Mount");
  assert.deepEqual(labels(GT.goalTree(mk({ mount: { near: false, mounted: false } })), "somewhere"), ["Movement"]);
});
await test("18.1 Grappled shows Escape (Grappled); a hazard shows Leave a hazard", () => {
  assert.deepEqual(labels(GT.goalTree(mk({ conditions: ["grappled"] })), "away"), ["Retreat", "Sneak away", "Escape (Grappled)"]);
  assert.ok(!labels(GT.goalTree(mk()), "away").includes("Escape (Grappled)"));
  assert.deepEqual(labels(GT.goalTree(mk({ hazard: true })), "away"), ["Retreat", "Sneak away", "Leave a hazard"]);
  assert.ok(!labels(GT.goalTree(mk({ hazard: false })), "away").includes("Leave a hazard"), "outside the area: not shown");
});
await test("18.1 End a condition needs an ally with one and a way; Utilize needs gear or an object", () => {
  const cleric = mk({ allyConditions: ["poisoned"], spells: [spellOf("Lesser Restoration", 2, { tags: ["buff"], cures: ["poisoned"] })] });
  assert.ok(ids(GT.goalTree(cleric), "help").includes("endCondition"));
  assert.ok(!ids(GT.goalTree(mk({ allyConditions: ["poisoned"] })), "help").includes("endCondition"), "an ally is poisoned but this fighter has no way");
  assert.ok(!ids(GT.goalTree({ ...cleric, allyConditions: [] }), "help").includes("endCondition"), "no ally has a condition now");
  assert.ok(ids(GT.goalTree(mk({ allyConditions: ["spellbound"] })), "help").includes("endCondition"), "anyone can shake an ally out of a spell sleep (18.4)");
  assert.deepEqual(labels(GT.goalTree(mk({ gear: false, objectNear: false })), "explore"), ["Search", "Study"]);
  assert.deepEqual(labels(GT.goalTree(mk({ gear: false, objectNear: true })), "explore"), ["Search", "Study", "Utilize"]);
});
await test("18.1 old plan goals map to the new ids (goalFromOld)", () => {
  const map = { next: "attack", range: "attack", area: "spellDamage", away: "retreat", free: "escape", protect: "protect", there: "movement", retreat: "retreat", hide: "hide", hazard: "hazard" };
  for (const [old, now] of Object.entries(map)) assert.equal(GT.goalFromOld(old), now, `${old} -> ${now}`);
  assert.equal(GT.goalFromOld("attack"), "attack", "a new id stays");
  assert.equal(GT.goalFromOld("nonsense"), null);
  assert.equal(GT.goalFromOld(null), null);
  assert.deepEqual(GT.goalFromOldPlan({ id: "next", label: "Get next to", use: "Longsword", target: "Test Goblin" }), { id: "attack", label: "Attack", use: "Longsword", target: "Test Goblin" });
  assert.equal(GT.goalFromOldPlan({ id: "attack", label: "Attack" }).label, "Attack");
  assert.equal(GT.goalFromOldPlan(null), null);
  assert.equal(GT.goalLabel("standUp"), "Stand up");
  assert.equal(GT.goalLabel("escape"), "Escape (Grappled)");
});
await test("18.1 stepsFor: the steps each goal asks (18.2), and a lit goal keeps its lit squares", () => {
  assert.deepEqual(GT.stepsFor("attack").map(s => s.id), ["who", "with", "where", "how", "after"]);
  assert.deepEqual(GT.stepsFor("spellDamage", "aoe").map(s => s.id), ["mustHit", "you", "allies", "spots", "path", "rest"]);
  assert.deepEqual(GT.stepsFor("spellDamage", "single").map(s => s.id), ["targets", "range", "movement", "rest"]);
  assert.deepEqual(GT.stepsFor("dodge").map(s => s.id), ["rest"]);
  assert.ok(GT.stepsFor("retreat").map(s => s.id).includes("path") && GT.stepsFor("retreat").at(-1).id === "rest", "every move goal ends with The path, then Rest of turn (18.0)");
  assert.deepEqual(GT.stepsFor("nonsense"), []);
  for (const id of ["attack", "retreat", "hide", "protect"]) assert.ok(GC.litGoal(id), `${id} lights squares`);
  assert.equal(GC.litGoal("movement"), null);
});
await test("18.2 Bonus Action attack list: only what the creature has", () => {
  assert.deepEqual(GT.level2("baAttack", mk({ bonusAttacks: ["Second Light weapon"] })).map(c => c.label), ["Second Light weapon"]);
  assert.deepEqual(GT.level2("baAttack", mk({ bonusAttacks: ["Martial Arts"] })).map(c => c.label), ["Martial Arts"]);
  assert.ok(!allGoals(GT.goalTree(mk())).some(g => g.id === "baAttack"), "a fighter with only a Longsword has none");
});
await test("goal-tree.mjs: every goal id in the tree has a label and a group, and goalItems places each in its group row", () => {
  const tree = GT.goalTree(mk({ conditions: ["prone", "grappled"], hazard: true, mount: { near: true, mounted: false }, bonusAttacks: ["Martial Arts"], allyConditions: ["unconscious"], spells: [spellOf("Fire Bolt", 0)] }));
  const items = GT.goalItems(tree);
  assert.equal(items.length, allGoals(tree).length);
  for (const it of items) {
    assert.match(it.fp, /^goal-[A-Za-z]+$/);
    assert.equal(it.place, `g-${GT.goalById(it.goal).group}`);
    assert.equal(GT.goalLabel(it.goal), it.label);
  }
});
await test("goal-scene.mjs loads and reads a token with no scene facts: nothing mounted, no hazard, no ally conditions", async () => {
  const GS = await import("../scripts/goal-scene.mjs");
  assert.equal(typeof GS.summaryFor, "function");
  assert.equal(GS.inHazard({ _source: { x: 0, y: 0 }, width: 1, height: 1, parent: { regions: [] } }), false);
  // B65/B60: a cast area is a Region (dnd5e 6.1.2 on v14, template-placement.mjs:132-177). A region that holds the token's
  // centre and whose item (flags.dnd5e.item) has a damage activity is a hazard; the activity uuid is not what is read.
  const spike = { system: { activities: [{ damage: { parts: [{}] } }] } };
  const calm = { system: { activities: [{ damage: { parts: [] } }] } };
  globalThis.fromUuidSync = u => ({ "Item.spike": spike, "Item.calm": calm })[u] ?? null;
  const tokenAt = { _source: { x: 0, y: 0, elevation: 0 }, width: 1, height: 1 };
  const region = (item, holds = p => Math.hypot(p.x - 50, p.y - 50) <= 400, flagKey = "item") => ({ flags: { dnd5e: { [flagKey]: item } }, polygonTree: { testPoint: holds } });
  try {
    assert.equal(GS.inHazard({ ...tokenAt, parent: { regions: [region("Item.spike")] } }), true, "inside a damaging area");
    assert.equal(GS.inHazard({ ...tokenAt, parent: { regions: [region("Item.spike", p => p.x > 2000)] } }), false, "outside it");
    assert.equal(GS.inHazard({ ...tokenAt, parent: { regions: [region("Item.calm")] } }), false, "inside an area that does not hurt");
    assert.equal(GS.inHazard({ ...tokenAt, parent: { regions: [region("Item.spike", undefined, "origin")] } }), false, "no item uuid: the activity uuid is not read");
    assert.equal(GS.inHazard({ ...tokenAt, parent: { regions: [{ polygonTree: { testPoint: () => true } }] } }), false, "a region that is not a dnd5e area");
  } finally { delete globalThis.fromUuidSync; }

  const tok = { id: "t1", disposition: 1, actor: { name: "Test Fighter", type: "character", items: [], statuses: new Set(["prone"]), effects: [] }, parent: { tokens: [], regions: [] }, _source: { x: 0, y: 0 }, width: 1, height: 1, getFlag: () => undefined };
  const sum = GS.summaryFor(tok);
  assert.deepEqual(sum.conditions, ["prone"]);
  assert.deepEqual(sum.mount, { near: false, mounted: false });
  assert.equal(sum.hazard, false);
  assert.deepEqual(sum.allyConditions, []);
});
await test("goal-tree.mjs summarise: one summary from plain actor data (conditions, spells, items, Concentration)", () => {
  const actor = {
    type: "character", statuses: new Set(["prone"]),
    items: [
      { name: "Longsword", type: "weapon", system: { equipped: true, type: { value: "martialM" } } },
      { name: "Fire Bolt", type: "spell", system: { level: 0, activities: [{ type: "attack", damage: { parts: [{}] } }], properties: [] } },
      { name: "Cure Wounds", type: "spell", system: { level: 1, activities: [{ type: "heal" }], properties: [] } },
      { name: "Burning Hands", type: "spell", system: { level: 1, target: { template: { type: "cone" } }, activities: [{ type: "save", damage: { parts: [{}] } }], properties: ["concentration"] } },
      { name: "Fireball", type: "spell", system: { level: 3, target: { template: { type: "sphere" } }, activities: [{ type: "save", damage: { parts: [{}] } }], properties: [] } },
      { name: "Potion of Healing", type: "consumable", system: { quantity: 2, type: { value: "potion" }, activities: [{ type: "heal", activation: { type: "bonus" } }], rarity: "common" } },
      // Real pack data (equipment24 wand-of-magic-missiles.yml): an equipment item of type wand with a "cast" activity, uses.max "7".
      { name: "Wand of Magic Missiles", type: "equipment", system: { type: { value: "wand" }, uses: { max: "7", spent: 2 }, activities: [{ type: "cast", activation: { type: "action" }, spell: { uuid: "Compendium.dnd5e.spells24.Item.phbsplMagicMissi" } }] } }
    ],
    effects: [{ name: "Concentrating: Bless", statuses: new Set(["concentrating"]) }]
  };
  const s = GT.summarise(actor, {});
  assert.deepEqual(s.conditions, ["prone"]);
  assert.equal(s.concentratingOn, "Bless");
  const byName = n => s.spells.find(x => x.name === n);
  assert.deepEqual(byName("Fire Bolt").tags, ["damage"]);
  assert.deepEqual(byName("Fire Bolt").scopes, ["single"]);
  assert.deepEqual(byName("Cure Wounds").tags, ["healing"]);
  assert.deepEqual(byName("Burning Hands").scopes, ["aoe"]);
  assert.equal(byName("Burning Hands").concentration, true);
  assert.equal(byName("Fireball").level, 3);
  assert.equal(s.items.find(i => i.name === "Potion of Healing").quantity, 2);
  assert.equal(s.items.find(i => i.name === "Potion of Healing").action, "Bonus Action");
  const wand = s.items.find(i => i.name === "Wand of Magic Missiles");
  assert.equal(wand.action, "Magic action");
  assert.equal(wand.charges, 5, "7 charges, 2 spent");
  assert.deepEqual(wand.tags, [], "the cast spell cannot be read here: no tag, so no row until B60 reads it");
  globalThis.fromUuidSync = () => ({ system: { activities: [{ type: "save", damage: { parts: [{}] } }] } });
  try { assert.deepEqual(GT.summarise(actor, {}).items.find(i => i.name === "Wand of Magic Missiles").tags, ["damage"], "when Foundry can read the spell it casts, its tags count (a compendium uuid may give only an index entry live: checked in the self-test)"); } finally { delete globalThis.fromUuidSync; }
});

/* ---- B60 (05b 18.2, 18.4 as fixed after B65): areas on the grid ---- */
const area = async () => import("../scripts/area-core.mjs");
const key = sq => sq.map(s => `${s.x},${s.y}`).sort();
const SPHERE10 = { type: "sphere", size: 10 };
await test("18.2 half square: a 10 ft Sphere at the intersection (5,5) covers exactly the 12 squares at least half inside (DMG p46)", async () => {
  const A = await area();
  const got = A.coveredSquares(SPHERE10, { origin: { x: 5, y: 5 } });
  const want = [[3,4],[4,3],[4,4],[5,3],[5,4],[6,4],[3,5],[4,5],[4,6],[5,5],[5,6],[6,5]].map(([x, y]) => ({ x, y }));
  assert.deepEqual(key(got), key(want));
});
await test("18.2 shapes: cone, cube and line count the squares at least half inside, the origin outside a cone and a line", async () => {
  const A = await area();
  // A 15 ft cube from the east face of the caster's square (5,5): squares 6 to 8, three rows.
  assert.deepEqual(key(A.coveredSquares({ type: "cube", size: 15 }, { origin: { x: 6, y: 4 } })), key([6, 7, 8].flatMap(x => [4, 5, 6].map(y => ({ x, y })))));
  // Line 30 ft long, 10 ft wide, east from the intersection (6,5): rows 4 and 5, six squares long.
  assert.deepEqual(key(A.coveredSquares({ type: "line", size: 30, width: 10 }, { origin: { x: 6, y: 5 }, direction: 0 })), key([6, 7, 8, 9, 10, 11].flatMap(x => [4, 5].map(y => ({ x, y })))));
  // 15 ft cone east from the middle of the caster's east face (6,5.5): its width equals the distance (PHB p523).
  const cone = key(A.coveredSquares({ type: "cone", size: 15 }, { origin: { x: 6, y: 5.5 }, direction: 0 }));
  for (const k of ["6,5", "7,5", "8,5", "8,4", "8,6"]) assert.ok(cone.includes(k), `${k} in ${cone}`);
  for (const k of ["5,5", "6,3", "6,7", "9,5", "6,4"]) assert.ok(!cone.includes(k), `${k} not in ${cone}`);
  // Emanation 10 ft round a 1x1 creature at (5,5): its own square is not counted (PHB p519, Emanation).
  const em = key(A.coveredSquares({ type: "emanation", size: 10 }, { source: { x: 5, y: 5, width: 1, height: 1 } }));
  assert.ok(em.includes("7,5") && em.includes("3,5") && !em.includes("5,5") && !em.includes("8,5"), `${em}`);
});
await test("18.2 Large creature: any occupied square counted means inside; a Medium goblin just outside is not", async () => {
  const A = await area();
  const sq = A.coveredSquares(SPHERE10, { origin: { x: 5, y: 5 } });
  assert.equal(A.inArea({ x: 6, y: 4, width: 2, height: 2 }, sq), true);
  assert.equal(A.inArea({ x: 8, y: 5, width: 1, height: 1 }, sq), false);
});
await test("18.2 Total Cover cuts: no square behind the wall from (6,3) to (6,8) (PHB p519)", async () => {
  const A = await area();
  const sq = A.coveredSquares(SPHERE10, { origin: { x: 5, y: 5 }, walls: [[6, 3, 6, 8]] });
  assert.ok(sq.length >= 6, `squares left: ${key(sq)}`);
  assert.ok(sq.every(s => s.x < 6), `behind the wall: ${key(sq.filter(s => s.x >= 6))}`);
});
const spellItem = (name, level, system) => ({ name, type: "spell", system: { level, properties: [], activities: [], ...system } });
const act = (o = {}) => ({ type: "utility", activation: { type: "action" }, ...o });
const goblin = (id, x, y) => ({ id, side: "enemy", x, y, width: 1, height: 1, reach: 5 });
const friend = (id, x, y) => ({ id, side: "ally", x, y, width: 1, height: 1 });
const thunder = (o = {}) => ({
  area: { type: "cube", size: 15 }, self: true, caster: { x: 5, y: 5, width: 1, height: 1 }, speed: 30,
  creatures: [goblin("g1", 6, 5), goblin("g2", 7, 5), goblin("g3", 6, 6), friend("a1", 6, 4)], mustHit: ["g2"], you: "any", allies: { mode: "avoid" }, ...o
});
const squareHas = (spot, c) => spot.squares.some(s => s.x === c.x && s.y === c.y);
await test("18.2 spots rank: Thunderwave covers all 3 goblins and not the ally; every spot holds the must-hit goblin, none the ally", async () => {
  const A = await area();
  const spots = A.aoeSpots(thunder());
  assert.ok(spots.length > 1, `spots: ${spots.length}`);
  assert.deepEqual([...spots[0].enemies].sort(), ["g1", "g2", "g3"]);
  assert.deepEqual(spots[0].allies, []);
  assert.equal(spots[0].moved, 0, "the best spot needs no movement");
  assert.deepEqual(spots[0].stand, { x: 5, y: 5 });
  for (const s of spots) {
    assert.ok(squareHas(s, { x: 7, y: 5 }) && s.enemies.includes("g2"), `must hit inside: ${JSON.stringify(s.enemies)}`);
    assert.ok(!squareHas(s, { x: 6, y: 4 }) && !s.allies.includes("a1"), `ally inside: ${JSON.stringify(s)}`);
    assert.ok(!thunder().creatures.some(c => c.x === s.stand.x && c.y === s.stand.y), "never stands in another creature's space");
    assert.ok(s.moved <= 30, `within Speed: ${s.moved}`);
  }
});
await test("18.2 out of reach: with You = Out of enemy reach no spot stands within 5 ft of a goblin", async () => {
  const A = await area();
  const spots = A.aoeSpots(thunder({ you: "safe", mustHit: [] }));
  assert.ok(spots.length > 0, "some spot is left");
  const g = thunder().creatures.filter(c => c.side === "enemy");
  for (const s of spots) for (const c of g) assert.ok(Math.max(Math.abs(s.stand.x - c.x), Math.abs(s.stand.y - c.y)) > 1, `${JSON.stringify(s.stand)} next to ${c.id}`);
});
await test("18.2 max damage ties: with Max damage the spot that hits no ally comes first", async () => {
  const A = await area();
  // Two clusters of 3 goblins; the east one has an ally in its middle that every 3-goblin spot covers.
  const creatures = [goblin("w1", 3, 3), goblin("w2", 5, 3), goblin("w3", 4, 5), goblin("e1", 13, 13), goblin("e2", 15, 13), goblin("e3", 14, 15), friend("ally", 14, 14)];
  const spots = A.aoeSpots({ area: SPHERE10, self: false, range: 60, caster: { x: 8, y: 8, width: 1, height: 1 }, speed: 30, creatures, mustHit: [], you: "any", allies: { mode: "max" }, limit: 500 });
  const three = spots.filter(s => s.enemies.length === 3);
  assert.ok(three.some(s => s.allies.includes("ally")), "a spot with 3 enemies and 1 ally is listed");
  assert.ok(three.some(s => !s.allies.length), "a spot with 3 enemies and no ally is listed");
  assert.equal(spots[0].enemies.length, 3);
  assert.deepEqual(spots[0].allies, []);
  assert.ok(spots.findIndex(s => s.allies.length) > spots.findIndex(s => !s.allies.length));
});
await test("18.2 allies step: avoid only the picked allies; a Careful Spell pick counts as safe; the caster is an ally in a point area", async () => {
  const A = await area();
  const base = thunder({ mustHit: [], creatures: [...thunder().creatures, friend("a2", 7, 6)] });
  const picked = A.aoeSpots({ ...base, allies: { mode: "pick", avoid: ["a1"] } });
  assert.ok(picked.every(s => !s.allies.includes("a1")) && picked.some(s => s.allies.includes("a2")), "a2 may be hit, a1 not");
  const careful = A.aoeSpots({ ...base, allies: { mode: "avoid", safe: ["a1", "a2"] } });
  assert.ok(careful.some(s => squareHas(s, { x: 6, y: 4 }) && !s.allies.includes("a1")), "a safe ally is not counted");
  const point = A.aoeSpots({ area: SPHERE10, self: false, range: 60, caster: { x: 5, y: 5, width: 1, height: 1 }, speed: 0, creatures: [goblin("g", 6, 5)], mustHit: [], you: "any", allies: { mode: "avoid" } });
  assert.ok(point.length > 0 && point.every(s => !squareHas(s, { x: 5, y: 5 })), "the caster stays out of its own Sphere");
});
await test("18.2 speed: 40x40 squares, 12 creatures, Burning Hands and Shatter each under 100 ms (B65 review)", async () => {
  const A = await area();
  const creatures = Array.from({ length: 12 }, (_, i) => (i % 4 === 3 ? friend : goblin)(`c${i}`, 15 + (i % 4) * 3, 15 + Math.floor(i / 4) * 3));
  const common = { caster: { x: 20, y: 25, width: 1, height: 1 }, speed: 30, creatures, mustHit: [], you: "any", allies: { mode: "max" }, bounds: { width: 40, height: 40 } };
  for (const [name, o] of [["Burning Hands", { area: { type: "cone", size: 15 }, self: true }], ["Shatter", { area: SPHERE10, self: false, range: 60 }]]) {
    A.aoeSpots({ ...common, ...o }); // warm up
    const t0 = performance.now();
    const spots = A.aoeSpots({ ...common, ...o });
    const ms = performance.now() - t0;
    console.log(`     ${name}: ${ms.toFixed(1)} ms, ${spots.length} spots`);
    assert.ok(spots.length > 0, `${name} finds spots`);
    assert.ok(ms < 100, `${name}: ${ms.toFixed(1)} ms`);
  }
});
await test("18.2 Careful Spell row: only a creature with Careful Spell gets it", () => {
  const sorc = GT.allyChoices(mk({ features: ["Careful Spell"] }), { save: true });
  assert.deepEqual(sorc.map(c => c.label), ["Avoid all allies", "Pick allies to avoid", "Max damage", "Careful Spell"]);
  assert.deepEqual(GT.allyChoices(mk(), { save: true }).map(c => c.label), ["Avoid all allies", "Pick allies to avoid", "Max damage"]);
  assert.equal(GT.allyChoices(mk({ features: ["Careful Spell"] }), { save: false }).length, 3, "saving throw spells only");
  // From a real actor: the pack feat is named "Careful Spell" (classes24/sorcerer/metamagic-options/careful-spell.yml:2).
  const burning = spellItem("Burning Hands", 1, { target: { template: { type: "cone", size: 15 } }, range: { units: "self" }, activities: [act({ type: "save", damage: { parts: [{}] } })] });
  const who = feats => GT.summarise({ type: "character", statuses: new Set(), effects: [], items: [burning, ...feats.map(name => ({ name, type: "feat", system: {} }))] }, {});
  for (const [feats, n] of [[["Careful Spell"], 4], [[], 3]]) { const sum = who(feats); assert.equal(GT.allyChoices(sum, sum.spells[0]).length, n, `${feats}`); }
});
await test("18.2 thrown flask: Alchemist's Fire is in With what, replaces one attack, 20 ft", () => {
  const uses = GC.attackUses([{ id: "af", name: "Alchemist's Fire", type: "consumable", system: { quantity: 1, activities: [] } }, { id: "p", name: "Potion of Healing", type: "consumable", system: { quantity: 1, activities: [] } }], { character: true });
  assert.deepEqual(uses.map(u => [u.name, u.line2]), [["Alchemist's Fire", "replaces one attack, 20 ft"]]);
});
await test("18.2 chosen creatures: Sleep skips the Allies step unless the setting is on; line 2 says you choose", () => {
  const actor = { type: "character", statuses: new Set(), effects: [], items: [spellItem("Sleep", 1, { target: { template: { type: "sphere", size: 5, units: "ft" }, affects: { choice: true } }, range: { value: 60, units: "ft" }, activities: [act({ type: "save" })] })] };
  // Real pack data: Sleep has target.affects.choice false; "creatures of your choice" is only in the text (sleep.yml:5).
  const text = { ...actor, items: [spellItem("Sleep", 1, { description: { value: "<p>Each creature of your choice in a 5-foot-radius Sphere</p>" }, target: { template: { type: "sphere", size: 5 }, affects: { choice: false } }, activities: [act({ type: "save" })] })] };
  const fromText = GT.summarise(text, {});
  assert.ok(GT.level3("control", "aoe", fromText)[0].line2.includes("You choose who is affected"), "from the text");
  assert.deepEqual(GT.stepsFor("control", "aoe", fromText.spells[0], fromText).map(s => s.id), ["mustHit", "you", "spots", "path", "rest"], "the text alone skips the Allies step");
  const plain = GT.summarise({ ...actor, items: [spellItem("Faerie Fire", 1, { description: { value: "<p>Each object in a 20-foot Cube is outlined</p>" }, target: { template: { type: "cube", size: 20 }, affects: { choice: false } }, activities: [act({ type: "save" })] })] }, {});
  assert.ok(!GT.level3("debuff", "aoe", plain)[0].line2.includes("You choose"), GT.level3("debuff", "aoe", plain)[0].line2);
  assert.ok(GT.stepsFor("debuff", "aoe", plain.spells[0], plain).some(s => s.id === "allies"), "an area that hits everyone keeps the Allies step");
  const off = GT.summarise(actor, {});
  const sleep = off.spells[0];
  assert.deepEqual(sleep.tags, ["control"]);
  assert.deepEqual(sleep.area, { type: "sphere", size: 5, width: null, self: false, range: 60 });
  assert.deepEqual(GT.stepsFor("control", "aoe", sleep, off).map(s => s.id), ["mustHit", "you", "spots", "path", "rest"]);
  const row = GT.level3("control", "aoe", off)[0];
  assert.equal(row.name, "Sleep");
  assert.ok(row.line2.includes("You choose who is affected"), row.line2);
  const on = GT.summarise(actor, { choiceAllies: true });
  assert.deepEqual(GT.stepsFor("control", "aoe", on.spells[0], on).map(s => s.id), ["mustHit", "you", "allies", "spots", "path", "rest"]);
});
await test("18.2, 18.4 Control, Debuff and Buff spells are tagged; their AoE asks the 5 steps, single the Spell damage steps", () => {
  const actor = { type: "character", statuses: new Set(), effects: [], items: [
    spellItem("Hold Person", 2, { activities: [act({ type: "save" })] }), spellItem("Bane", 1, { target: { affects: { count: 3 } }, activities: [act({ type: "save" })] }),
    spellItem("Bless", 1, { target: { affects: { count: 3 } }, activities: [act()] }), spellItem("Faerie Fire", 1, { target: { template: { type: "cube", size: 20, units: "ft" } }, range: { value: 60, units: "ft" }, activities: [act({ type: "save" })] }),
    spellItem("Mage Hand", 0, { activities: [act()] })
  ] };
  const s = GT.summarise(actor, {});
  const tags = Object.fromEntries(s.spells.map(x => [x.name, x.tags]));
  assert.deepEqual([tags["Hold Person"], tags.Bane, tags.Bless, tags["Faerie Fire"], tags["Mage Hand"]], [["control"], ["debuff"], ["buff"], ["debuff"], []]);
  const goals = allGoals(GT.goalTree(s)).map(g => g.id);
  for (const id of ["control", "debuff", "buff"]) assert.ok(goals.includes(id), `${id} in ${goals}`);
  assert.deepEqual(GT.level2("buff", s).map(c => c.id), ["multiple"]);
  assert.deepEqual(GT.stepsFor("debuff", "aoe", s.spells.find(x => x.name === "Faerie Fire"), s).map(x => x.id), ["mustHit", "you", "allies", "spots", "path", "rest"]);
  for (const g of ["control", "debuff", "buff"]) assert.deepEqual(GT.stepsFor(g, "single").map(x => x.id), ["targets", "range", "movement", "rest"], g);
});
await test("18.2 healing no AoE: Prayer of Healing (10 minutes) is never a turn choice", () => {
  const actor = { type: "character", statuses: new Set(), effects: [], items: [
    spellItem("Cure Wounds", 1, { activities: [act({ type: "heal" })] }), spellItem("Healing Word", 1, { activities: [act({ type: "heal", activation: { type: "bonus" } })] }),
    spellItem("Prayer of Healing", 2, { target: { affects: { count: 5 } }, activities: [act({ type: "heal", activation: { type: "minute", value: 10 } })] })
  ] };
  const s = GT.summarise(actor, {});
  assert.deepEqual(GT.level2("healing", s).map(c => c.label), ["Single target"]);
  assert.ok(!GT.level3("healing", "multiple", s).some(r => r.name === "Prayer of Healing"));
});
await test("18.4 Stabilize only at 0 HP", () => {
  const sources = [spellOf("A", 1, { tags: ["healing"] }), spellOf("B", 2, { tags: ["healing"], scopes: ["multiple"] }), spellOf("C", 2, { tags: ["healing"], scopes: ["aoe"] })];
  assert.deepEqual(GT.level2("healing", mk({ spells: sources, downAlly: false })).map(c => c.label), ["Single target", "Multiple target", "AoE"]);
  assert.deepEqual(GT.level2("healing", mk({ spells: sources, downAlly: true })).map(c => c.label), ["Single target", "Multiple target", "AoE", "Stabilize"]);
});
await test("18.4 an ally at 0 HP is read from the scene (summaryFor); above 0 HP is not", async () => {
  const GS = await import("../scripts/goal-scene.mjs");
  const keep = { combat: game.combat };
  const read = hp => {
    const me = makeToken({ id: "dme", x: 0, y: 0 }), friend = makeToken({ id: "dfriend", x: 100, y: 0 });
    friend.actor.system.attributes.hp = { value: hp, max: 10 };
    me.parent = friend.parent = { id: "s1", tokens: [me, friend], regions: [] };
    game.combat = { id: "c9", started: true, scene: null, combatants: [{ tokenId: "dme" }, { tokenId: "dfriend" }] };
    return GS.summaryFor(me);
  };
  try {
    assert.equal(read(0).downAlly, true, "ally at 0 HP");
    assert.equal(read(3).downAlly, false, "ally at 3 HP");
  } finally { game.combat = keep.combat; }
});
await test("18.4 martial healing: Healer feat, Potion of Healing, Second Wind; Stabilize has the Healer's Kit and first aid", () => {
  const actor = { type: "character", statuses: new Set(), effects: [], items: [
    { name: "Healer", type: "feat", system: {} }, { name: "Second Wind", type: "feat", system: {} },
    { name: "Healer's Kit", type: "consumable", system: { quantity: 1, uses: { max: "10", spent: 0 }, activities: [] } },
    { name: "Potion of Healing", type: "consumable", system: { quantity: 1, type: { value: "potion" }, activities: [act({ type: "heal", activation: { type: "bonus" } })] } }
  ] };
  const s = GT.summarise(actor, { downAlly: true });
  const single = GT.level3("healing", "single", s);
  assert.deepEqual(single.map(r => r.name).sort(), ["Battle Medic", "Potion of Healing", "Second Wind"]);
  assert.equal(single.find(r => r.name === "Potion of Healing").line2, "Bonus Action, 1 left");
  assert.ok(single.find(r => r.name === "Second Wind").line2.includes("self"), single.find(r => r.name === "Second Wind").line2);
  const stab = GT.level3("healing", "stabilize", s).map(r => r.name);
  assert.deepEqual(stab.sort(), ["First aid", "Healer's Kit"]);
  assert.ok(allGoals(GT.goalTree(GT.summarise({ type: "character", statuses: new Set(), effects: [], items: [] }, { downAlly: true }))).some(g => g.id === "healing"), "an ally at 0 HP: anyone can give first aid");
});
await test("18.2 AoE card: one step after the other; a new pick drops the chosen spot", async () => {
  const A = await import("../scripts/aoe.mjs");
  const ids = ["mustHit", "you", "allies", "spots", "path", "rest"];
  const a = A.freshAoe();
  assert.equal(A.stepNow(a, ids), "mustHit");
  A.aoePick(a, "must", "g1"); A.aoePick(a, "must", "g2"); A.aoePick(a, "must", "g1");
  assert.equal(A.stepNow(a, ids), "mustHit", "picking does not move on");
  A.aoePick(a, "ok");
  assert.deepEqual(a.must, ["g2"]);
  assert.equal(A.stepNow(a, ids), "you");
  A.aoePick(a, "you", "safe");
  assert.equal(A.stepNow(a, ids), "allies");
  assert.equal(A.stepNow(a, ids.filter(x => x !== "allies")), "spots", "no Allies step: straight to the spots");
  A.aoePick(a, "allies", "pick"); A.aoePick(a, "ally", "a1");
  assert.equal(A.stepNow(a, ids), "allies", "the picks need Done");
  A.aoePick(a, "ok");
  assert.deepEqual([a.allies, a.avoid, A.stepNow(a, ids)], ["pick", ["a1"], "spots"]);
  A.aoePick(a, "spot", "2");
  assert.equal(a.spot, 2);
  A.aoePick(a, "you", "any");
  assert.equal(a.spot, null);
  const c = A.freshAoe(); c.must = []; c.you = "any";
  A.aoePick(c, "allies", "careful"); A.aoePick(c, "ally", "a1"); A.aoePick(c, "ok");
  assert.deepEqual([c.safe, c.allies, A.stepNow(c, ids)], [["a1"], null, "allies"], "Careful Spell protects, then the Allies choice is still asked");
});
// B78 installed run 213/1 (M13): Allow sets the override first and saves the card after a server round trip.
await test("self-test 'Card: Ask to allow' waits for the card, not only for the override", async () => {
  const { cardSteps } = await import("../scripts/selftest-bar.mjs");
  const ft = makeToken({ id: "allowft", x: 0, y: 0 }); docs.set(ft.uuid, ft);
  const steps = {};
  const t = { step: (name, fn) => { steps[name] = fn; }, ok: (v, m) => assert.ok(v, m), equal: (a, b, m) => assert.equal(a, b, m) };
  const until = async (fn, message) => {
    for (let i = 0; i < 100; i++) { if (fn()) return; await new Promise(r => setTimeout(r, 5)); }
    throw new Error(typeof message === "function" ? message() : message);
  };
  const cardButton = async (_t, card, action) => {
    if (action === "fp-allow-no") { card.content += "GM: refused"; return; }
    await ft.setFlag("flight-plan", "override", { allow: true, combat: game.combat.id });
    setTimeout(() => { card.content += "GM: allowed"; }, 30); // the card is saved later
  };
  const create = ChatMessage.create;
  ChatMessage.create = async d => ({ id: "allow" + chat.push(d), content: d.content ?? "" });
  try {
    await cardSteps(t, { ft, fresh: async () => {}, until, cardButton });
    await steps["Card: Ask to allow, Refuse and Allow"]();
  } finally { ChatMessage.create = create; }
});

// Installed 0.29.0 217/1: with "GM can propose paths" on, Apply on the player-owned fighter wrote only a suggestion.
await test("B60 installed fix: the AoE bar step turns GM suggestions off, as every step that applies and reads the plan", async () => {
  const src = (await import("node:fs")).readFileSync(new URL("../scripts/selftest-bar.mjs", import.meta.url), "utf8");
  const steps = src.split(/\n(?= {2}await (?:h\.)?layoutStep\()/).slice(1).map(b => b.slice(0, b.search(/\n {2}\}(?:, \{[^\n]*\})?\);/) + 40));
  const applies = steps.filter(b => /h\.apply\(\)|await apply\(\)|press\(t, "apply"\)/.test(b) && /getPlan\(/.test(b));
  assert.ok(applies.some(b => b.includes('layoutStep("AoE: Burning Hands')), "the AoE step is one of them");
  // B59: one step tests the suggestion itself, so it turns suggestions ON; every other one turns them off.
  const mine = applies.filter(b => b.includes('layoutStep("Avoid row: a GM suggestion keeps'));
  assert.equal(mine.length, 1, "the suggestion step is one of them");
  assert.match(mine[0], /\}, \{ proposals: true \}\);/, "and it turns GM suggestions on");
  for (const b of applies.filter(x => !mine.includes(x))) assert.match(b, /\}, \{ proposals: false \}\);/, b.split("\n")[0]);
});

/* ---- 05b 18.3 Hinder enemies (B75) ---- */
const hinder = () => import("../scripts/hinder-core.mjs");
const sq = (x, y, extra = {}) => ({ x, y, width: 1, height: 1, ...extra });
const has = (cells, c) => cells.some(a => a.x === c.x && a.y === c.y);
const SPIKES = { name: "Spike Growth", squares: [8, 9].flatMap(x => [3, 4, 5, 6, 7].map(y => ({ x, y }))) };

await test("18.3 grapple size: a Medium fighter can grab a Small and a Large enemy within 5 ft, not a Huge one, a far one or an ally", async () => {
  const H = await hinder();
  const you = sq(5, 5, { size: "med" });
  const creatures = [
    sq(6, 5, { id: "goblin", side: "enemy", size: "sm" }),
    { id: "ogre", side: "enemy", size: "lg", x: 3, y: 4, width: 2, height: 2 },
    { id: "giant", side: "enemy", size: "huge", x: 4, y: 2, width: 3, height: 3 },
    sq(9, 5, { id: "far", side: "enemy", size: "sm" }),
    sq(5, 6, { id: "friend", side: "ally", size: "med" })
  ];
  assert.deepEqual(H.grappleTargets(you, creatures).map(c => c.id), ["goblin", "ogre"]);
});
await test("18.3 drag cost: dragging 10 ft takes 20 ft of movement; with no extra cost it takes 10", async () => {
  const H = await hinder();
  assert.equal(H.dragCost(10), 20);
  assert.equal(H.dragCost(10, 0), 10);
});
await test("18.3 drag spot hazard: the best spot pulls the goblin through Spike Growth while you stay out, with the DM call note", async () => {
  const H = await hinder();
  const spots = H.dragSpots({ you: sq(5, 5), target: sq(6, 5), speed: 30, extra: 1, hazards: [SPIKES] });
  const best = spots[0];
  assert.ok(best.dragged.some(c => has(SPIKES.squares, c)), `the goblin's path crosses: ${JSON.stringify(best.dragged)}`);
  assert.ok(!best.path.some(c => has(SPIKES.squares, c)), `you stay out: ${JSON.stringify(best.path)}`);
  assert.equal(best.hazard, "Spike Growth");
  assert.equal(best.note, "DM call: Spike Growth damage");
  assert.equal(best.cost, best.feet * 2);
  assert.ok(best.cost <= 30, `within movement: ${best.cost}`);
  assert.deepEqual(best.stand, best.path.at(-1));
  assert.equal(best.path.length, best.dragged.length);
  assert.deepEqual(best.dragged.at(-1), { x: best.stand.x + best.side.dx, y: best.stand.y + best.side.dy }, "it stays beside you");
  assert.ok(Math.max(Math.abs(best.side.dx), Math.abs(best.side.dy)) === 1);
  const none = H.dragSpots({ you: sq(5, 5), target: sq(6, 5), speed: 30, extra: 1, hazards: [] });
  assert.ok(none.length > 0 && none.every(s => s.hazard === null && s.note === null), `no hazard, no note: ${none.length}`);
  assert.deepEqual(H.dragSpots({ you: sq(5, 5), target: sq(6, 5), speed: 5, extra: 1, hazards: [SPIKES] }), [], "5 ft of movement cannot drag a square (10 ft)");
});
await test("18.3 drag spots: with no hazard an edge comes first, and walls stop both of you", async () => {
  const H = await hinder();
  const drop = c => (c.y <= 3 ? 20 : 0);
  const best = H.dragSpots({ you: sq(5, 5), target: sq(6, 5), speed: 30, extra: 1, ledge: drop })[0];
  assert.equal(best.drop, 20);
  assert.ok(best.path.every(c => !drop(c)), "you stay on the high ground");
  const walled = H.dragSpots({ you: sq(5, 5), target: sq(6, 5), speed: 30, extra: 1, blocked: (a, b) => b.x >= 8 || a.x >= 8 });
  assert.ok(walled.length > 0 && walled.every(s => [...s.path, ...s.dragged].every(c => c.x < 8)), `nobody crosses the wall: ${walled.length}`);
  const ally = sq(6, 3, { id: "a", name: "Cleric" });
  const away = H.dragSpots({ you: sq(5, 5), target: sq(6, 5), speed: 30, extra: 1, allies: [ally] })[0];
  const far = c => Math.max(Math.abs(c.x - ally.x), Math.abs(c.y - ally.y));
  assert.ok(away && far(away.dragged.at(-1)) > far({ x: 6, y: 5 }), `dragged away from your ally: ${JSON.stringify(away)}`);
});
await test("18.3 shove ledge: the first push spot is over the ledge: falls 20 ft, 2d6, Prone", async () => {
  const H = await hinder();
  const drop = c => (c.x >= 7 ? 20 : 0);
  const spots = H.shoveSpots({ you: sq(5, 5), target: sq(6, 5), speed: 30, ledge: drop });
  assert.equal(spots[0].drop, 20);
  assert.ok(spots[0].to.x >= 7, JSON.stringify(spots[0]));
  assert.equal(spots[0].line2, "falls 20 ft, 2d6, Prone");
  assert.deepEqual({ dx: spots[0].to.x - 6, dy: spots[0].to.y - 5 }, { dx: Math.sign(6 - spots[0].stand.x), dy: Math.sign(5 - spots[0].stand.y) }, "5 ft straight away from where you stand");
  assert.ok(Math.max(Math.abs(spots[0].stand.x - 6), Math.abs(spots[0].stand.y - 5)) === 1, "you stand next to it");
});
await test("18.3 shove: into a hazard comes next, then away from an ally; a wall behind it leaves that push out", async () => {
  const H = await hinder();
  const into = H.shoveSpots({ you: sq(5, 5), target: sq(7, 5), speed: 30, hazards: [SPIKES] })[0];
  assert.ok(has(SPIKES.squares, into.to), JSON.stringify(into));
  assert.equal(into.line2, "into Spike Growth");
  const ally = sq(6, 4, { id: "a", name: "Cleric" });
  const away = H.shoveSpots({ you: sq(5, 5), target: sq(6, 5), speed: 30, allies: [ally] })[0];
  assert.ok(Math.max(Math.abs(away.to.x - 6), Math.abs(away.to.y - 4)) === 2, `farther from the ally: ${JSON.stringify(away)}`);
  assert.equal(away.line2, "away from Cleric");
  const walled = H.shoveSpots({ you: sq(5, 5), target: sq(6, 5), speed: 30, blocked: (a, b) => b.x >= 7 });
  assert.ok(walled.length && walled.every(s => s.to.x < 7), "no push through a wall");
});
await test("18.3 OA can be a Shove: shown when the enemy's path beside you passes a ledge, not without one", async () => {
  const H = await hinder();
  const walk = { you: sq(5, 5), path: [{ x: 6, y: 5 }, { x: 6, y: 4 }, { x: 6, y: 2 }] };
  assert.equal(H.oaNote({ ...walk, ledge: c => (c.x >= 7 ? 20 : 0) }), "Your Opportunity Attack can be a Shove");
  assert.equal(H.oaNote({ ...walk, ledge: () => 0 }), null);
  assert.equal(H.oaNote({ ...walk, ledge: c => (c.y <= 0 ? 20 : 0) }), null, "a ledge only far from your reach");
});
await test("18.3 grapple and shove: level 2 choices and their steps", () => {
  const fighter = mk();
  assert.deepEqual(GT.level2("grapple", fighter).map(c => [c.label, c.line2]), [["Unarmed Strike", "One of your attacks, a free hand"]]);
  assert.deepEqual(GT.level2("grapple", mk({ grappleAttacks: ["Tentacle"] })).map(c => c.label), ["Unarmed Strike", "Tentacle"]);
  assert.deepEqual(GT.level2("shove", fighter).map(c => c.label), ["Push 5 ft", "Knock Prone"]);
  assert.deepEqual(GT.stepsFor("grapple", "unarmed").map(s => s.label), ["Who", "The path", "And after"]);
  assert.deepEqual(GT.stepsFor("shove", "push").map(s => s.label), ["Who", "Spots, best first", "The path", "And after"]);
  assert.deepEqual(GT.stepsFor("shove", "prone").map(s => s.label), ["Who", "The path", "And after"]);
  const monster = GT.summarise({ type: "npc", statuses: new Set(), effects: [], items: [
    { name: "Tentacle", type: "feat", system: { description: { value: "<p>Hit: 8 damage, and the target has the Grappled condition (escape DC 14).</p>" }, activities: [{ type: "attack" }] } },
    { name: "Bite", type: "weapon", system: { equipped: true, description: { value: "<p>Hit: 4 Piercing damage.</p>" }, activities: [{ type: "attack" }] } }
  ] }, {});
  assert.deepEqual(monster.grappleAttacks, ["Tentacle"]);
});
await test("18.3 illusion level 2: a wizard with Minor Illusion, Silent Image and Disguise Self sees 5 rows with their spells", () => {
  const ill = name => spellOf(name, name === "Minor Illusion" ? 0 : 1, { tags: ["illusion"], concentration: name === "Silent Image" });
  const wiz = mk({ spells: [ill("Minor Illusion"), ill("Silent Image"), ill("Disguise Self")] });
  assert.deepEqual(GT.level2("illusion", wiz).map(c => c.label), ["Block their sight", "Lure or distract", "Deceive", "Frighten or entrance", "Intimidate"]);
  const names = id => GT.level3("illusion", id, wiz).map(r => r.name);
  assert.deepEqual(names("deceive"), ["Disguise Self"]);
  assert.deepEqual(names("block"), ["Minor Illusion", "Silent Image"]);
  assert.deepEqual(names("lure"), ["Minor Illusion", "Silent Image"]);
  assert.deepEqual(names("frighten"), ["Minor Illusion", "Silent Image"]);
  assert.deepEqual(names("intimidate"), ["Minor Illusion", "Silent Image"]);
  const line = (id, name) => GT.level3("illusion", id, wiz).find(r => r.name === name).line2;
  assert.ok(line("frighten", "Minor Illusion").includes("a sound, such as a roar"), line("frighten", "Minor Illusion"));
  assert.ok(line("frighten", "Silent Image").includes("an image of a creature"), line("frighten", "Silent Image"));
  assert.ok(line("frighten", "Silent Image").includes("the DM decides"), line("frighten", "Silent Image"));
  assert.ok(line("block", "Minor Illusion").includes("an object, 5-foot Cube"), line("block", "Minor Illusion"));
  assert.ok(line("intimidate", "Silent Image").includes("then Influence"), line("intimidate", "Silent Image"));
  assert.deepEqual(GT.stepsFor("illusion", "deceive").map(s => s.label), ["Where it goes", "Rest of turn"]);
  const one = mk({ spells: [ill("Silent Image")] });
  assert.deepEqual(GT.level2("illusion", one).map(c => c.id), ["block", "lure", "frighten", "intimidate"], "no Disguise Self, no Deceive");
  assert.ok(GT.level2("illusion", mk({ spells: [spellOf("Phantasmal Force", 2, { tags: ["illusion"] })] })).map(c => c.id).join() === "frighten");
});
await test("18.3 the Illusion goal is only for those spells: Blur or Invisibility alone does not show it", () => {
  const shows = s => GT.goalTree(s).groups.flatMap(g => g.goals.map(x => x.id)).includes("illusion");
  assert.equal(shows(mk({ spells: [spellOf("Blur", 2, { tags: ["illusion", "buff"] })] })), false);
  assert.equal(shows(mk({ spells: [spellOf("Minor Illusion", 0, { tags: ["illusion"] })] })), true);
});

// ---------- 05b 18.4: Help allies rest (B93) ----------
const featItem = name => ({ name, type: "feat", system: {} });
const sheet = items => GT.summarise({ type: "character", statuses: new Set(), effects: [], items }, {});
const rowNames = rows => rows.map(r => r.name);
const choiceIds = (goal, s) => GT.level2(goal, s).map(c => c.id);
const heal4 = (s, o) => ({ ...s, ...o });

await test("18.4 End a condition: Poisoned ally, Lesser Restoration (Bonus Action) and Lay on Hands", () => {
  const s = heal4(sheet([spellItem("Lesser Restoration", 2, { activities: [act({ activation: { type: "bonus" } })] }), featItem("Lay on Hands"), spellItem("Cure Wounds", 1, { activities: [act({ type: "heal" })] })]), { allyConditions: ["poisoned"] });
  assert.ok(allGoals(GT.goalTree(s)).some(g => g.id === "endCondition"));
  assert.deepEqual(GT.level2("endCondition", s).map(c => [c.id, c.label]), [["poisoned", "Poisoned"]]);
  const rows = GT.level3("endCondition", "poisoned", s);
  assert.deepEqual(rowNames(rows).sort(), ["Lay on Hands", "Lesser Restoration"]);
  assert.equal(rows.find(r => r.name === "Lesser Restoration").when, "Bonus Action");
  assert.ok(rows.find(r => r.name === "Lay on Hands").line2.includes("5 points"), rows.find(r => r.name === "Lay on Hands").line2);
  const none = heal4(sheet([spellItem("Cure Wounds", 1, { activities: [act({ type: "heal" })] })]), { allyConditions: ["poisoned"] });
  assert.ok(!allGoals(GT.goalTree(none)).some(g => g.id === "endCondition"), "no way to end it: no goal");
  assert.deepEqual(GT.stepsFor("endCondition", "poisoned").map(x => x.label), ["The path", "Rest of turn"]);
});
await test("18.4 more conditions: Blinded, Deafened, Paralyzed by Lesser Restoration; Charmed by Calm Emotions; Protection from Poison only Poisoned", () => {
  const s = heal4(sheet([spellItem("Lesser Restoration", 2, {}), spellItem("Calm Emotions", 2, {}), spellItem("Protection from Poison", 2, {})]), { allyConditions: ["charmed", "paralyzed", "deafened", "blinded", "poisoned"] });
  assert.deepEqual(GT.level2("endCondition", s).map(c => c.label), ["Poisoned", "Blinded", "Deafened", "Paralyzed", "Charmed"]);
  assert.deepEqual(rowNames(GT.level3("endCondition", "paralyzed", s)), ["Lesser Restoration"]);
  assert.deepEqual(rowNames(GT.level3("endCondition", "charmed", s)), ["Calm Emotions"]);
  assert.deepEqual(rowNames(GT.level3("endCondition", "poisoned", s)).sort(), ["Lesser Restoration", "Protection from Poison"]);
});
await test("18.4 Grappled ally: shove or drag the grappler, and incapacitating spells only when the creature has them", () => {
  const wiz = heal4(sheet([spellItem("Hold Person", 2, {}), spellItem("Tasha’s Hideous Laughter", 1, {}), spellItem("Fire Bolt", 0, {})]), { allyConditions: ["grappled"] });
  assert.deepEqual(rowNames(GT.level3("endCondition", "grappled", wiz)).sort(), ["Drag the grappler away", "Hold Person", "Shove the grappler away", "Tasha’s Hideous Laughter"]);
  const plainAlly = heal4(sheet([]), { allyConditions: ["grappled"] });
  assert.deepEqual(rowNames(GT.level3("endCondition", "grappled", plainAlly)).sort(), ["Drag the grappler away", "Shove the grappler away"]);
});
await test("18.4 shake awake: for a spell sleep, by a familiar or companion, not a controlled mount; no row deals damage", () => {
  for (const helper of [null, "familiar", "companion"]) {
    const s = heal4(sheet([spellItem("Fire Bolt", 0, { activities: [act({ type: "attack", damage: { parts: [{}] } })] })]), { allyConditions: ["spellbound"], helper });
    assert.deepEqual(GT.level2("endCondition", s).map(c => c.label), ["Unconscious or Incapacitated"], String(helper));
    assert.deepEqual(rowNames(GT.level3("endCondition", "spellbound", s)), ["Shake them awake"], String(helper));
  }
  const mount = heal4(sheet([]), { allyConditions: ["spellbound", "grappled"], helper: "controlledMount" });
  assert.deepEqual(GT.level2("endCondition", mount), [], "a controlled mount only has Dash, Disengage, Dodge");
  assert.ok(!allGoals(GT.goalTree(mount)).some(g => g.id === "endCondition"));
});
await test("18.4 allies' conditions are read from the scene: spell sleep is spellbound; a dying ally and plain Unconscious are not; a controlled mount is told", async () => {
  const GS = await import("../scripts/goal-scene.mjs");
  const keep = { combat: game.combat };
  const read = ({ hp = 7, statuses = [], effects = [], mine = {} }) => {
    const me = makeToken({ id: "dme2", x: 0, y: 0 }), friend = makeToken({ id: "dfriend2", x: 100, y: 0, statuses });
    friend.actor.system.attributes.hp = { value: hp, max: 10 };
    friend.actor.effects = effects;
    Object.assign(me, mine);
    me.parent = friend.parent = { id: "s1", tokens: [me, friend], regions: [] };
    game.combat = { id: "c9b", started: true, scene: null, combatants: [{ tokenId: "dme2" }, { tokenId: "dfriend2" }] };
    return GS.summaryFor(me);
  };
  const sleeping = { name: "Sleeping", statuses: new Set(["incapacitated"]), disabled: false };
  try {
    assert.deepEqual(read({ statuses: ["incapacitated"], effects: [sleeping] }).allyConditions, ["spellbound"]);
    assert.deepEqual(read({ hp: 0, statuses: ["unconscious"], effects: [sleeping] }).allyConditions, [], "at 0 HP: Stabilize, not a shake");
    assert.deepEqual(read({ statuses: ["unconscious"] }).allyConditions, [], "unconscious with no spell: nothing to shake");
    assert.deepEqual(read({ statuses: ["blinded", "poisoned", "prone"] }).allyConditions.sort(), ["blinded", "poisoned"]);
    assert.equal(read({}).helper ?? null, null, "on foot");
    const flagged = control => ({ getFlag: (m, k) => (k === "rider" ? { ids: ["dfriend2"], control, owner: "x" } : undefined) });
    assert.equal(read({ mine: flagged("controlled") }).helper, "controlledMount");
    assert.equal(read({ mine: flagged("independent") }).helper, "beast", "an independent mount acts on its own, from its stat block (18.7)");
  } finally { game.combat = keep.combat; }
});
await test("18.4 Help sources: Distracting Strike only for who has it; Help action and ability check for anyone; no Shared Distraction", () => {
  const master = sheet([featItem("Distracting Strike")]), cleric = sheet([featItem("Shared Distraction")]);
  assert.deepEqual(GT.level2("help", master).map(c => c.label), ["Help action", "Distracting Strike", "Assist an ability check"]);
  assert.deepEqual(GT.level2("help", cleric).map(c => c.label), ["Help action", "Assist an ability check"]);
  assert.deepEqual(GT.stepsFor("help", "attack").map(x => x.label), ["Which ally", "Which enemy", "Spot within 5 ft", "The path", "Rest of turn"]);
  assert.deepEqual(GT.stepsFor("help", "distract").map(x => x.label), ["Which ally", "Which enemy", "Rest of turn"]);
  assert.deepEqual(GT.stepsFor("help", "check").map(x => x.label), ["Which ally", "Spot within 5 ft", "The path", "Rest of turn"]);
});
await test("18.4 Help ally rank: Sneak Attack gains most from Advantage, then the nearest", async () => {
  const H = await import("../scripts/help-core.mjs");
  const out = H.helpAllies([{ id: "f", name: "Fighter", features: [], feet: 5 }, { id: "far", name: "Cleric", features: [], feet: 30 }, { id: "r", name: "Rogue", features: ["Sneak Attack"], feet: 20 }]);
  assert.deepEqual(out.map(a => a.id), ["r", "f", "far"]);
});
await test("18.4 Help spots: within 5 ft of the enemy, beside the ally first, only within movement and free", async () => {
  const H = await import("../scripts/help-core.mjs");
  const you = { x: 0, y: 5 }, ally = { x: 6, y: 4 }, enemy = { x: 5, y: 5 };
  const spots = H.helpSpots({ you, enemy, ally, speed: 30, enemies: [enemy], occupied: [ally, enemy] });
  assert.ok(spots.length, "a spot");
  for (const s of spots) {
    assert.equal(Math.max(Math.abs(s.stand.x - 5), Math.abs(s.stand.y - 5)), 1, `beside the enemy: ${JSON.stringify(s.stand)}`);
    assert.ok(!(s.stand.x === 6 && s.stand.y === 4), "not on the ally");
    assert.ok(Math.max(Math.abs(s.stand.x), Math.abs(s.stand.y - 5)) * 5 <= 30, `within movement: ${JSON.stringify(s.stand)}`);
  }
  assert.ok(Math.max(Math.abs(spots[0].stand.x - 6), Math.abs(spots[0].stand.y - 4)) === 1, `first spot is beside the ally: ${JSON.stringify(spots[0])}`);
  assert.deepEqual(H.helpSpots({ you, enemy, ally, speed: 5, enemies: [enemy], occupied: [ally, enemy] }), [], "out of movement: no spot");
});
await test("18.4 guard spots: between the ally and the enemies, in contact, within 5 ft of the ally with Protection", async () => {
  const H = await import("../scripts/help-core.mjs");
  const ally = { x: 2, y: 5 }, enemies = [{ x: 4, y: 4 }, { x: 4, y: 6 }], you = { x: 0, y: 5 };
  const spots = H.guardSpots({ you, ally, enemies, protection: true, speed: 30, occupied: [ally, ...enemies] });
  const s = spots[0]?.stand;
  assert.deepEqual(s, { x: 3, y: 5 }, JSON.stringify(spots.slice(0, 3)));
  assert.ok(spots[0].line2.includes("Protection"), spots[0].line2);
  const without = H.guardSpots({ you, ally, enemies, protection: false, speed: 30, occupied: [ally, ...enemies] });
  assert.deepEqual(without[0].stand, { x: 3, y: 5 }, "between and touching both enemies");
  assert.ok(!without[0].line2.includes("Protection"), without[0].line2);
  const alone = H.guardSpots({ you, ally, enemies: [], protection: true, speed: 30, occupied: [ally] });
  assert.ok(alone.length && alone.every(s => Math.max(Math.abs(s.stand.x - 2), Math.abs(s.stand.y - 5)) === 1), `Protection alone: beside the ally: ${JSON.stringify(alone)}`);
  assert.deepEqual(H.guardSpots({ you, ally, enemies: [], protection: false, speed: 30, occupied: [ally] }), [], "no enemy, no Protection: nowhere to guard");
});
await test("18.4 Protect an ally: level 2 is the ally; steps are spot, path, then the Attack steps", () => {
  const s = heal4(sheet([]), { allies: [{ id: "a1", name: "Wizard", features: [] }] });
  assert.deepEqual(GT.level2("protect", s).map(c => [c.id, c.label]), [["a1", "Wizard"]]);
  assert.deepEqual(GT.stepsFor("protect", "a1").map(x => x.label), ["Spot within 5 ft or in the way", "The path", "Who", "With what", "And after"]);
  assert.deepEqual(GT.level2("protect", sheet([])), [], "no ally in the fight: nobody to pick");
});
await test("18.4 Summon by name: Mage Hand does not show it; 2024 Find Steed is A steed; Unseen Servant a helper; Find Familiar never", () => {
  const hand = sheet([spellItem("Mage Hand", 0, { activities: [act({ type: "summon" })] })]);
  assert.ok(!allGoals(GT.goalTree(hand)).some(g => g.id === "summon"), "Mage Hand is no summon goal");
  const paladin = sheet([spellItem("Find Steed", 2, { activation: { type: "action" }, activities: [act({ type: "summon" })] })]);
  assert.deepEqual(GT.level2("summon", paladin).map(c => c.label), ["A steed"]);
  const wiz = sheet([spellItem("Find Familiar", 1, { activation: { type: "hour" }, activities: [act({ type: "summon", activation: { type: "hour" } })] }), spellItem("Unseen Servant", 1, {})]);
  assert.deepEqual(GT.level2("summon", wiz).map(c => c.label), ["A helper"]);
  assert.deepEqual(rowNames(GT.level3("summon", "helper", wiz)), ["Unseen Servant"]);
  const beast = sheet([spellItem("Summon Beast", 2, { properties: ["concentration"] })]);
  assert.deepEqual(GT.level2("summon", beast).map(c => c.label), ["Fight beside you"]);
  assert.equal(GT.spellRow(beast.spells[0], { ...beast, concentratingOn: "Bless" }).warning, "Bless will end");
  assert.deepEqual(GT.stepsFor("summon", "helper").map(x => x.label), ["The spell", "Where it appears", "Rest of turn"]);
});
await test("18.4 summon spots: a helper or steed beside you, a fighting summon beside the nearest enemy, within the spell's range", async () => {
  const H = await import("../scripts/help-core.mjs");
  const you = { x: 0, y: 0 }, near = { x: 4, y: 0 }, far = { x: 20, y: 0 };
  const beside = H.summonSpots({ kind: "beside", you, enemies: [far, near], range: 90, occupied: [you, near, far] });
  assert.equal(Math.max(Math.abs(beside[0].stand.x - 4), Math.abs(beside[0].stand.y)), 1, JSON.stringify(beside[0]));
  const helper = H.summonSpots({ kind: "helper", you, enemies: [near], range: 60, occupied: [you, near] });
  assert.equal(Math.max(Math.abs(helper[0].stand.x), Math.abs(helper[0].stand.y)), 1, JSON.stringify(helper[0]));
  const outOfRange = H.summonSpots({ kind: "beside", you, enemies: [far], range: 30, occupied: [you, far] });
  assert.ok(outOfRange.length && outOfRange.every(s => Math.max(Math.abs(s.stand.x), Math.abs(s.stand.y)) === 1), `enemy at 100 ft, range 30: beside you instead: ${JSON.stringify(outOfRange)}`);
  const inRange = H.summonSpots({ kind: "beside", you, enemies: [far], range: 120, occupied: [you, far] });
  assert.equal(Math.max(Math.abs(inRange[0].stand.x - 20), Math.abs(inRange[0].stand.y)), 1, `range 120: beside it: ${JSON.stringify(inRange[0])}`);
});

// ---------- 05b section 18.5: Get away, Stay safe, Get somewhere (0.33.0, B76) ----------
const walker = (o = {}) => mk({ speeds: { walk: 30 }, teleports: [], water: false, climbable: false, holds: [], athlete: false, ...o });
const l2 = (goal, s) => GT.level2(goal, s).map(c => c.label);
await test("18.5 hows apply: Movement shows only the hows this creature has", () => {
  assert.deepEqual(l2("movement", walker()), ["Walk", "Crawl", "Long Jump", "High Jump", "Dash"]);
  assert.deepEqual(l2("movement", walker({ speeds: { walk: 30, fly: 30 } })), ["Walk", "Crawl", "Long Jump", "High Jump", "Fly", "Dash"]);
  assert.deepEqual(l2("movement", walker({ speeds: { walk: 30, climb: 30, swim: 30, burrow: 10 }, teleports: ["Misty Step"] })),
    ["Walk", "Climb", "Swim", "Crawl", "Long Jump", "High Jump", "Burrow", "Dash", "Teleport"]);
  assert.deepEqual(l2("movement", walker({ climbable: true })), ["Walk", "Climb", "Crawl", "Long Jump", "High Jump", "Dash"], "something to climb, no water");
  assert.deepEqual(l2("movement", walker({ water: true })), ["Walk", "Swim", "Crawl", "Long Jump", "High Jump", "Dash"], "water, nothing to climb");
  assert.deepEqual(GT.level2("movement", walker({ teleports: ["Misty Step"] })).find(c => c.id === "teleport").line2, "Misty Step");
});
await test("18.5 Retreat and Leave a hazard hows", () => {
  assert.deepEqual(l2("retreat", walker()), ["Disengage", "Dash"]);
  assert.deepEqual(l2("retreat", walker({ speeds: { walk: 30, fly: 30 }, teleports: ["Misty Step"], water: true, climbable: true })),
    ["Disengage", "Dash", "Teleport", "Climb", "Swim", "Fly"]);
  assert.deepEqual(l2("hazard", walker()), ["Walk", "Long Jump", "High Jump", "Dash"]);
  assert.deepEqual(l2("hazard", walker({ climbable: true, water: true, teleports: ["Misty Step"] })), ["Walk", "Long Jump", "High Jump", "Climb", "Swim", "Dash", "Teleport"]);
});
await test("18.5 Sneak away rows: Hide as a Bonus Action only with a feature for it", () => {
  const rogue = GT.level2("sneakAway", walker({ features: ["Cunning Action"] }));
  assert.deepEqual(rogue.map(c => c.id), ["both", "moveHide", "disengage"]);
  assert.deepEqual(rogue.map(c => c.label), ["Disengage, move, Hide", "Move, Hide", "Disengage, move"]);
  assert.equal(rogue[0].line2, "Hide as a Bonus Action");
  assert.equal(rogue[1].line2, "Opportunity Attack risk");
  assert.equal(rogue[2].line2, "Hide next turn");
  assert.deepEqual(GT.level2("sneakAway", walker()).map(c => c.id), ["moveHide", "disengage"], "a fighter cannot do both this turn");
  assert.deepEqual(GT.level2("sneakAway", walker({ features: ["Nimble Escape"] })).map(c => c.id), ["both", "moveHide", "disengage"]);
});
await test("18.5 Hide, Take cover, Escape and the goals with no level 2", () => {
  assert.deepEqual(l2("hide", walker()), ["Hide action"]);
  assert.deepEqual(l2("hide", walker({ features: ["Cunning Action"] })), ["Hide action", "Hide as a Bonus Action"]);
  assert.deepEqual(l2("cover", walker()), ["Move behind it", "Drop prone behind it"]);
  assert.match(GT.level2("cover", walker())[1].line2, /ranged attacks against you have Disadvantage/);
  const held = walker({ conditions: ["grappled"], holds: [{ skill: "ath", dc: 12 }, { skill: "acr", dc: 12 }] });
  assert.deepEqual(l2("escape", held), ["Strength (Athletics)", "Dexterity (Acrobatics)"]);
  assert.deepEqual(GT.level2("escape", held).map(c => [c.id, c.line2]), [["ath", "escape DC 12"], ["acr", "escape DC 12"]]);
  for (const id of ["dodge", "prone", "standUp", "mount", "dismount"]) assert.deepEqual(GT.level2(id, held), [], `${id} has no level 2`);
});
await test("18.5 steps: moves end with The path and Rest of turn; Stand up and Drop prone", () => {
  const ids = (g, c = null, s = walker()) => GT.stepsFor(g, c, null, s).map(x => x.id);
  assert.deepEqual(ids("retreat"), ["way", "go", "path", "rest"]);
  assert.deepEqual(ids("sneakAway"), ["spot", "path", "roll"]);
  assert.match(GT.stepsFor("sneakAway").at(-1).label, /DC 15 Dexterity \(Stealth\)/);
  assert.deepEqual(ids("hazard"), ["how", "go", "path", "rest"]);
  assert.deepEqual(ids("cover"), ["spot", "path", "rest"]);
  assert.deepEqual(ids("movement"), ["how", "path", "rest"]);
  assert.deepEqual(ids("escape"), ["check"]);
  assert.deepEqual(ids("dodge"), ["rest"]);
  assert.deepEqual(ids("prone"), ["done"]);
  const up = GT.stepsFor("standUp", null, null, walker({ conditions: ["prone"] }));
  assert.equal(up[0].cost, 15, JSON.stringify(up));
  assert.match(up[0].label, /15 ft/);
  assert.equal(GT.stepsFor("standUp", null, null, walker({ athlete: true }))[0].cost, 5, "Athlete");
  assert.equal(GT.stepsFor("standUp", null, null, walker({ speeds: { walk: 25 } }))[0].cost, 12);
});
await test("18.5 the buttons of the goals that need no square: Stand up and Escape; other goals have none", async () => {
  const A = await import("../scripts/away.mjs");
  const up = A.awayInfo({}, "standUp", null, { spot: null }, walker({ conditions: ["prone"] }));
  assert.deepEqual(up.actions.map(a => [a.id, a.line2]), [["standUp", "Stand up: costs 15 ft"]]);
  const held = walker({ holds: [{ skill: "acr", dc: 13, effectId: "eff1" }] });
  const out = A.awayInfo({}, "escape", "acr", { spot: null }, held);
  assert.deepEqual(out.actions.map(a => [a.id, a.label, a.effect, a.skill, a.line2]), [["escape", "Roll Acrobatics", "eff1", "acr", "Uses your action, escape DC 13"]]);
  assert.equal(A.awayInfo({}, "escape", null, { spot: null }, held), null, "nothing until the skill is picked");
  assert.equal(A.awayInfo({}, "attack", null, { spot: null }, held), null);
});
await test("18.5 summarise reads Speeds and Athlete from the actor and the scene facts from the context", () => {
  const actor = { type: "character", system: { attributes: { movement: { speeds: { walk: 25, fly: 10 } } } }, items: [{ type: "feat", name: "Athlete", system: {} }] };
  const s = GT.summarise(actor, { water: true, climbable: false, teleports: ["Misty Step"], holds: [{ skill: "ath", dc: 11 }] });
  assert.equal(s.speeds.walk, 25);
  assert.equal(s.speeds.fly, 10);
  assert.equal(s.athlete, true);
  assert.equal(s.water, true);
  assert.equal(s.climbable, false);
  assert.deepEqual(s.teleports, ["Misty Step"]);
  assert.deepEqual(s.holds, [{ skill: "ath", dc: 11 }]);
});
const dist = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
await test("18.5 hiding spots: only squares no enemy sees, nearest first", async () => {
  const C = await import("../scripts/away-core.mjs");
  const you = { x: 5, y: 5 }, goblins = [{ id: "a", x: 10, y: 5 }, { id: "b", x: 10, y: 8 }];
  const only = C.hideSpots({ you, speed: 30, enemies: goblins, sees: (e, s) => !(s.x === 3 && s.y === 8), occupied: goblins });
  assert.deepEqual(only.map(s => s.stand), [{ x: 3, y: 8 }]);
  // One goblin sees (3,8), the other does not: not a hiding spot.
  const one = C.hideSpots({ you, speed: 30, enemies: goblins, sees: (e, s) => e.id === "a" || !(s.x === 3 && s.y === 8), occupied: goblins });
  assert.deepEqual(one, []);
  const two = C.hideSpots({ you, speed: 30, enemies: goblins, sees: (e, s) => !((s.x === 3 && s.y === 8) || (s.x === 4 && s.y === 5)), occupied: goblins });
  assert.deepEqual(two.map(s => s.stand), [{ x: 4, y: 5 }, { x: 3, y: 8 }], "5 ft before 15 ft");
  assert.match(two[0].line2, /move 5 ft/);
});
const growth = [];
for (let x = 3; x <= 8; x++) for (let y = 3; y <= 7; y++) growth.push({ x, y });
await test("18.5 hazard exit: squares outside the area, nearest first", async () => {
  const C = await import("../scripts/away-core.mjs");
  const you = { x: 7, y: 5 };
  const out = C.hazardSquares({ you, speed: 30, hazards: [{ name: "Spike Growth", squares: growth }] });
  assert.ok(out.length > 0);
  assert.ok(out.every(s => !growth.some(c => c.x === s.stand.x && c.y === s.stand.y)), JSON.stringify(out));
  assert.equal(dist(out[0].stand, you), 2, `nearest outside square is 10 ft east: ${JSON.stringify(out[0])}`);
  assert.equal(out[0].stand.x, 9);
  const costs = out.map(s => dist(s.stand, you));
  assert.deepEqual(costs, [...costs].sort((a, b) => a - b));
  assert.match(out[0].line2, /outside Spike Growth/);
  assert.deepEqual(C.hazardSquares({ you, speed: 5, hazards: [{ name: "Spike Growth", squares: growth }] }), [], "no way out within 5 ft");
  const two = C.hazardSquares({ you, speed: 30, hazards: [{ name: "Spike Growth", squares: growth }, { name: "Fog", squares: [{ x: 9, y: 5 }] }] });
  assert.ok(!two.some(s => s.stand.x === 9 && s.stand.y === 5), "outside every area");
});
await test("18.5 hazard name with time: the area is read by its spell, so a renamed Region gives the same squares", async () => {
  const H = await import("../scripts/hinder.mjs");
  const had = { canvas: globalThis.canvas, from: globalThis.fromUuidSync, game: globalThis.game };
  globalThis.fromUuidSync = u => (u === "Item.spike" ? { name: "Spike Growth", system: { activities: [{ damage: { parts: [{}] } }] } } : null);
  globalThis.canvas = { grid: { size: 100, distance: 5 } };
  globalThis.game = { ...(had.game ?? {}), combats: [], combat: null };
  const region = name => ({ name, flags: { dnd5e: { item: "Item.spike" } }, polygonTree: { testPoint: p => Math.hypot(p.x - 550, p.y - 550) <= 200 } });
  const read = name => H.hinderScene({ id: "t", _source: { x: 500, y: 500, elevation: 0 }, width: 1, height: 1, disposition: 1, parent: { regions: [region(name)], tokens: [] } }).hazards;
  try {
    const plain = read("Spike Growth"), timed = read("Spike Growth [GM]: 9 rounds left");
    assert.ok(plain.length === 1 && plain[0].squares.length > 4, JSON.stringify(plain));
    assert.deepEqual(timed, plain);
    assert.equal(timed[0].name, "Spike Growth", "the label is the spell's name");
    const C = await import("../scripts/away-core.mjs");
    const exits = hazards => C.hazardSquares({ you: { x: 5, y: 5 }, speed: 30, hazards });
    assert.ok(exits(plain).length > 0);
    assert.deepEqual(exits(timed), exits(plain), "the same exit squares with the time in the Region name");
  } finally { globalThis.canvas = had.canvas; globalThis.fromUuidSync = had.from; globalThis.game = had.game; }
});
await test("18.5 retreat spots: out of reach and sight first, then farthest from the nearest enemy; none in reach", async () => {
  const C = await import("../scripts/away-core.mjs");
  const you = { x: 5, y: 5 }, goblin = { id: "a", x: 6, y: 5 };
  const got = C.retreatSpots({ you, speed: 30, enemies: [goblin], reach: 5, sees: (e, s) => !(s.x === 2 && s.y === 5), occupied: [goblin] });
  assert.deepEqual(got[0].stand, { x: 2, y: 5 }, "the only unseen square comes first");
  assert.match(got[0].line2, /out of sight/);
  assert.ok(got.every(s => dist(s.stand, goblin) > 1), "never within the enemy's reach");
  assert.equal(dist(got[1].stand, goblin), 7, `then the farthest: ${JSON.stringify(got[1])}`);
  const long = C.retreatSpots({ you, speed: 30, enemies: [goblin], reach: 10, sees: () => true, occupied: [goblin] });
  assert.ok(long.length && long.every(s => dist(s.stand, goblin) > 2), "a 10 ft reach");
});
await test("18.5 cover spots: behind cover from the most enemies first; no cover, not listed", async () => {
  const C = await import("../scripts/away-core.mjs");
  const you = { x: 5, y: 5 }, goblins = [{ id: "a", x: 10, y: 5 }, { id: "b", x: 10, y: 8 }];
  const level = { "4,5": { a: 1, b: 0 }, "3,8": { a: 2, b: 3 }, "5,2": { a: 3, b: 3 } };
  const got = C.coverSpots({ you, speed: 30, enemies: goblins, cover: (e, s) => level[`${s.x},${s.y}`]?.[e.id] ?? 0, occupied: goblins });
  assert.deepEqual(got.map(s => s.stand), [{ x: 5, y: 2 }, { x: 3, y: 8 }, { x: 4, y: 5 }]);
  assert.match(got[0].line2, /Total Cover from 2/);
  assert.match(got[1].line2, /Three-Quarters Cover from 1/);
  assert.match(got[2].line2, /Half Cover from 1/);
});
await test("18.5 cover lines on a grid (DMG p47): corners of the best attacker corner; 1-2 blocked Half, 3 or 4 Three-Quarters", async () => {
  const C = await import("../scripts/away-core.mjs");
  const e = { x: 10, y: 5 }, s = { x: 2, y: 5 };
  assert.equal(C.coverLevel(e, s, () => false), 0);
  assert.equal(C.coverLevel(e, s, (from, to) => to.y === 5), 1, "two corners blocked from every attacker corner");
  assert.equal(C.coverLevel(e, s, (from, to) => !(to.x === 3 && to.y === 6)), 2, "three blocked");
  assert.equal(C.coverLevel(e, s, () => true), 2, "all four lines blocked is still Three-Quarters here; Total Cover is out of sight");
  // The attacker picks the corner: one clear corner beats three blocked ones.
  assert.equal(C.coverLevel(e, s, (from, to) => !(from.x === 10 && from.y === 5)), 0);
});

// ---------- 05b section 18.6: Exploration and Social interaction (0.34.0, B76) ----------
const critter = (id, name, type, o = {}) => ({ id, name, type, conditions: [], attitude: "hostile", ...o });
const scout = (o = {}) => mk({ creatures: [critter("g", "Goblin", "humanoid")], utility: [], illusions: [], inMaze: false, doorNear: false, ...o });
const rows = (goal, s) => GT.level2(goal, s).map(c => c.label);
await test("18.6 Study type skill: the creature's type picks the skill (PHB Areas of Knowledge)", () => {
  assert.equal(GT.studySkill("undead").label, "Religion");
  assert.equal(GT.studySkill("beast").label, "Nature");
  assert.equal(GT.studySkill("monstrosity").label, "Arcana");
  assert.equal(GT.studySkill("giant").label, "History");
  assert.equal(GT.studySkill("undead").key, "rel");
});
await test("18.6 Study contextual: no illusion and not in Maze shows neither row; with them both show", () => {
  assert.deepEqual(rows("study", scout()), ["Recall a creature", "A trap, magic or other lore"]);
  assert.deepEqual(rows("study", scout({ illusions: ["Silent Image"], inMaze: true })), ["Recall a creature", "Is it an illusion?", "Escape Maze", "A trap, magic or other lore"]);
  assert.deepEqual(rows("study", scout({ creatures: [] })), ["A trap, magic or other lore"], "no creature to recall");
});
await test("18.6 Keen Mind: the check line says Action or Bonus Action (Quick Study); without it, Action", () => {
  const check = s => GT.stepsFor("study", "recall", null, s).find(x => x.id === "check").label;
  assert.match(check(scout({ features: ["Keen Mind"] })), /Action or Bonus Action \(Quick Study\)/);
  assert.equal(check(scout()), "The check: Action");
  assert.deepEqual(GT.stepsFor("study", "recall", null, scout()).map(x => x.id), ["which", "check"], "no move step");
  assert.deepEqual(GT.stepsFor("study", "maze", null, scout()).map(x => x.id), ["check"]);
});
const wand = { name: "Wand of Web", kind: "magic", tags: ["control"], scopes: ["single"], action: "Magic action", charges: 7 };
const bound = () => scout({ utility: ["Caltrops", "Rope"], items: [wand], creatures: [critter("g", "Goblin", "humanoid", { conditions: ["grappled"] })] });
await test("18.6 Utilize gear only: Caltrops slow enemies down, Rope binds; a Wand of Web stays under Control", () => {
  const s = bound();
  assert.deepEqual(GT.level2("utilize", s).map(c => [c.id, c.label, c.line2]), [["slow", "Slow enemies down", "Caltrops"], ["bind", "Bind a creature", "Rope"]]);
  assert.deepEqual(GT.level3("utilize", "slow", s).map(r => r.name), ["Caltrops"]);
  assert.match(GT.level3("utilize", "slow", s)[0].line2, /Utilize action.*5 ft square within 5 ft/);
  assert.match(GT.level3("utilize", "bind", s)[0].line2, /DC 10 Dexterity \(Sleight of Hand\)/);
  assert.deepEqual(GT.level2("control", s).map(c => c.id), ["single"]);
  assert.deepEqual(GT.level3("control", "single", s).map(r => r.name), ["Wand of Web"]);
  assert.ok(!["slow", "bind", "anchor", "way", "signal"].some(c => GT.level3("utilize", c, s).some(r => r.name === "Wand of Web")));
});
await test("18.6 Utilize rows: only for gear carried or a door nearby; the goal follows them", () => {
  assert.deepEqual(rows("utilize", scout({ utility: ["Grappling Hook", "Spikes, Iron", "Bell"] })), ["Climb or anchor", "Block or open the way", "Signal"]);
  assert.deepEqual(rows("utilize", scout({ doorNear: true })), ["Block or open the way"]);
  assert.deepEqual(rows("utilize", scout({ utility: ["Rope"] })), [], "nobody to bind");
  const explore = s => labels(GT.goalTree(s), "explore");
  assert.deepEqual(explore(scout()), ["Search", "Study"]);
  assert.deepEqual(explore(scout({ utility: ["Caltrops"] })), ["Search", "Study", "Utilize"]);
  assert.deepEqual(explore(scout({ doorNear: true })), ["Search", "Study", "Utilize"]);
});
await test("18.6 summarise keeps ordinary gear apart from magic items and reads the scene facts", () => {
  const it = (type, name, system = {}) => ({ type, name, system });
  const actor = { type: "character", system: { attributes: { movement: { speeds: { walk: 30 } } } }, items: [
    it("consumable", "Caltrops"), it("loot", "Spikes, Iron"), it("loot", "Rope"), it("equipment", "Chain Mail", { type: { value: "heavy" } }),
    it("equipment", "Wand of Web", { type: { value: "wand" } }), it("loot", "Rope of Climbing", { properties: ["mgc"] }), it("loot", "Chain", { properties: ["mgc"] }), it("consumable", "Oil of Sharpness")] };
  const s = GT.summarise(actor, { creatures: [critter("g", "Goblin", "humanoid")], illusions: ["Silent Image"], inMaze: true, doorNear: true });
  assert.deepEqual(s.utility, ["Caltrops", "Spikes, Iron", "Rope"]);
  assert.deepEqual(s.creatures.map(c => c.id), ["g"]);
  assert.deepEqual(s.illusions, ["Silent Image"]);
  assert.equal(s.inMaze, true);
  assert.equal(s.doorNear, true);
});
await test("18.6 Bind target: none until the goblin is Grappled, Incapacitated or Restrained", () => {
  assert.deepEqual(GT.bindTargets(scout()), []);
  for (const c of ["grappled", "incapacitated", "restrained"]) {
    assert.deepEqual(GT.bindTargets(scout({ creatures: [critter("g", "Goblin", "humanoid", { conditions: [c] })] })).map(x => x.id), ["g"], c);
  }
});
await test("18.6 Influence DC: 15 or the Intelligence score, the higher, on the GM's card", async () => {
  const M = await import("../scripts/mounts-core.mjs");
  assert.equal(M.influenceDc(5), 15);
  assert.equal(M.influenceDc(19), 19);
  const E = await import("../scripts/explore.mjs");
  const had = { game: globalThis.game, from: globalThis.fromUuid };
  globalThis.game = { ...had.game, users: { get: () => undefined }, time: { worldTime: 0 } };
  try {
    for (const [name, int, dc] of [["Ogre", 5, 15], ["Mind Flayer", 19, 19]]) {
      const target = { id: "t", name, disposition: -1, actor: { system: { abilities: { int: { value: int } } }, getFlag: () => undefined } };
      globalThis.fromUuid = async () => ({ uuid: "r", id: "r", name: "Test Fighter", actor: {}, parent: { tokens: new Map([["t", target]]) } });
      await E.onUrgeMessage({ tokenUuid: "r", targetId: "t", how: "persuade", ask: "let us pass" });
      assert.match(chat.at(-1).content, new RegExp(`DC ${dc} Persuasion`), name);
    }
  } finally { globalThis.game = had.game; globalThis.fromUuid = had.from; }
});
await test("18.6 Influence hows: Calm a Beast or Monstrosity only when one is there", () => {
  const human = scout(), beast = scout({ creatures: [critter("g", "Goblin", "humanoid"), critter("w", "Wolf", "beast")] });
  assert.deepEqual(rows("influence", human), ["Persuade", "Deceive", "Intimidate", "Amuse"]);
  assert.deepEqual(rows("influence", beast), ["Persuade", "Deceive", "Intimidate", "Amuse", "Calm a Beast or Monstrosity"]);
  assert.match(GT.level2("influence", human)[0].line2, /Persuasion.*it must understand you/);
  assert.match(GT.level2("influence", human)[1].line2, /Deception.*it must understand you/);
  assert.doesNotMatch(GT.level2("influence", human)[2].line2, /understand/);
  assert.deepEqual(GT.stepsFor("influence", "persuade", null, human).map(x => x.id), ["who", "ask", "check"], "no move step");
});
await test("18.6 Search: four finds with their skill; the path and the check come last", () => {
  assert.deepEqual(GT.level2("search", scout()).map(c => [c.id, c.line2]),
    [["hidden", "Wisdom (Perception)"], ["mind", "Wisdom (Insight)"], ["ailment", "Wisdom (Medicine)"], ["tracks", "Wisdom (Survival)"]]);
  assert.deepEqual(GT.level2("search", scout({ creatures: [] })).map(c => c.id), ["hidden", "tracks"]);
  assert.deepEqual(GT.stepsFor("search", "mind", null, scout()).map(x => x.id), ["who", "spot", "path", "rest", "check"]);
  assert.deepEqual(GT.stepsFor("search", "hidden", null, scout()).map(x => x.id), ["spot", "path", "rest", "check"]);
  assert.deepEqual(GT.stepsFor("utilize", "slow", null, scout()).map(x => x.id), ["item", "spot", "path", "rest"]);
  assert.deepEqual(GT.stepsFor("utilize", "signal", null, scout()).map(x => x.id), ["item", "rest"]);
});
await test("18.6 who rows and checks without a map: Study recall and maze, Influence by how", async () => {
  const E = await import("../scripts/explore.mjs");
  const s = scout({ creatures: [critter("g", "Goblin", "humanoid"), critter("w", "Wolf", "beast", { attitude: "indifferent" })] });
  const info = (goal, choice, picks = {}) => E.exploreInfo({}, goal, choice, { who: null, spot: null, card: null, ...picks }, s);
  assert.equal(info("study", "recall").step, "who");
  assert.deepEqual(info("study", "recall").rows.map(r => [r.id, r.line2]), [["g", "History"], ["w", "Nature"]]);
  assert.deepEqual(info("study", "recall", { who: "w" }).actions.map(a => [a.id, a.label, a.skill]), [["roll", "Roll Nature", "nat"]]);
  assert.match(info("study", "maze").actions[0].line2, /DC 20/);
  assert.equal(info("study", "maze").actions[0].skill, "inv");
  assert.deepEqual(info("study", "lore", { card: "A trap" }).actions.map(a => a.skill), ["inv"]);
  assert.deepEqual(info("study", "lore").actions, [], "nothing to roll until a lore is picked");
  assert.deepEqual(info("influence", "persuade").rows.map(r => [r.id, r.line2]), [["g", "Hostile"], ["w", "Indifferent"]]);
  assert.deepEqual(info("influence", "calm").rows.map(r => r.id), ["w"]);
  const urge = info("influence", "persuade", { who: "g" }).actions[0];
  assert.deepEqual([urge.id, urge.target, urge.how], ["urge", "g", "persuade"]);
  assert.match(urge.line2, /DC 15 or its Intelligence/);
  assert.equal(E.exploreInfo({}, "attack", null, { who: null, spot: null, card: null }, s), null);
});
await test("18.6 search spots: a clear line to the target, out of enemy reach first", async () => {
  const C = await import("../scripts/explore-core.mjs");
  const you = { x: 5, y: 5 }, goblin = { id: "g", x: 8, y: 5 };
  const out = C.searchSpots({ you, speed: 30, enemies: [goblin], target: goblin, sees: s => s.x <= 6, occupied: [goblin] });
  assert.ok(out.length && out.every(s => s.stand.x <= 6), JSON.stringify(out));
  assert.deepEqual(out[0].stand, you, "out of reach and no move");
  assert.match(out[0].line2, /clear line.*out of enemy reach.*stay here/);
  const blind = C.searchSpots({ you, speed: 30, enemies: [goblin], target: goblin, sees: s => s.y === 3, occupied: [goblin] });
  assert.ok(blind.every(s => s.stand.y === 3) && blind[0].stand.x === 5, JSON.stringify(blind));
  const free = C.searchSpots({ you: { x: 7, y: 5 }, speed: 30, enemies: [goblin], target: null, occupied: [goblin] });
  assert.ok(Math.abs(free[0].stand.x - 8) > 1 || Math.abs(free[0].stand.y - 5) > 1, "first spot is out of reach: " + JSON.stringify(free[0]));
});
await test("18.6 spots within reach of a thing: beside the target, nearest first", async () => {
  const C = await import("../scripts/explore-core.mjs");
  const goblin = { id: "g", x: 9, y: 5 };
  const out = C.nearSpots({ you: { x: 5, y: 5 }, speed: 30, enemies: [goblin], target: goblin, within: 5, occupied: [goblin] });
  assert.ok(out.length && out.every(s => Math.max(Math.abs(s.stand.x - 9), Math.abs(s.stand.y - 5)) === 1), JSON.stringify(out));
  assert.match(out[0].line2, /move 15 ft/);
  assert.deepEqual(C.nearSpots({ you: { x: 0, y: 0 }, speed: 10, enemies: [goblin], target: goblin, within: 5, occupied: [goblin] }), [], "too far");
});

await test("18.6 a check card can be posted with the GM's mode already on it (one write, no race)", async () => {
  const K = await import("../scripts/checks.mjs");
  const had = globalThis.game;
  globalThis.game = { ...had, users: [], settings: { get: () => false } };
  try {
    await K.postCheckCard({ uuid: "t1", name: "Test Fighter", actor: null, testUserPermission: () => false }, { roll: { type: "skill", key: "per" }, dc: 15, title: "Influence", mode: "disadvantage" });
    const sent = chat.at(-1);
    assert.equal(sent.flags["flight-plan"].check.mode, "disadvantage");
    assert.match(sent.content, /GM: Disadvantage/);
  } finally { globalThis.game = had; }
});

// ---------- 05b section 18.7: companions and mounts (0.35.0, B77) ----------
const spellData = (name, level, o = {}) => ({ name, type: "spell", system: { level, properties: [], range: { units: o.units ?? "touch", value: o.range ?? null }, activities: o.activities ?? [act()] } });
const cureWounds = () => spellData("Cure Wounds", 1, { activities: [act({ type: "heal" })] });
const chillTouch = () => spellData("Chill Touch", 0, { activities: [act({ type: "attack", damage: { parts: [{}] } })] });
const eldritchBlast = () => spellData("Eldritch Blast", 0, { units: "ft", range: 120, activities: [act({ type: "attack", damage: { parts: [{}] } })] });
const protPoison = () => spellData("Protection from Poison", 2);
const actorData = (name, items = [], o = {}) => ({ name, type: "npc", statuses: new Set(), effects: [], items, system: { attributes: { movement: { speeds: { walk: 30 } } } }, ...o });
const familiarOf = (spells, ctx = {}, items = []) => GT.summarise(actorData("Test Owl", items), { helper: "familiar", owner: actorData("Test Wizard", spells), ...ctx });
const goalIds = s => allGoals(GT.goalTree(s)).map(g => g.id).sort();
const l2Labels = (goal, s) => GT.level2(goal, s).map(c => c.label);

await test("18.7 familiar never attacks: exactly its list, Healing from the owner's touch spell", () => {
  const s = familiarOf([cureWounds()]);
  for (const gone of ["attack", "grapple", "shove", "spellDamage"]) assert.ok(!goalIds(s).includes(gone), `${gone} shown: ${goalIds(s)}`);
  assert.deepEqual(goalIds(s), ["cover", "dash", "disengage", "dodge", "healing", "help", "hide", "influence", "movement", "search", "seeThrough", "study"]);
  assert.ok(!goalIds(familiarOf([])).includes("healing"), "no touch spell and no ally down: no Healing");
  assert.deepEqual(["disengage", "dash", "seeThrough"].map(GT.goalLabel), ["Disengage", "Dash", "See through its eyes"]);
  assert.deepEqual(GT.stepsFor("seeThrough").map(x => x.label), ["See through its eyes: your Bonus Action"]);
  assert.deepEqual(GT.level2("seeThrough", s), []);
});
await test("18.7 familiar touch damage: only your touch spell, its Reaction", () => {
  const s = familiarOf([chillTouch(), eldritchBlast()]);
  assert.ok(goalIds(s).includes("spellDamage"), `${goalIds(s)}`);
  assert.deepEqual(l2Labels("spellDamage", s), ["Single target"]);
  const rows = GT.level3("spellDamage", "single", s);
  assert.deepEqual(rows.map(r => r.name), ["Chill Touch"], "Eldritch Blast is not a touch spell");
  assert.ok(rows[0].line2.includes("your touch spell, its Reaction"), rows[0].line2);
  assert.ok(!goalIds(familiarOf([eldritchBlast()])).includes("spellDamage"), "no touch damage spell: no Spell damage");
});
await test("18.7 two givers: your touch spell or it does it, each lists its own rows", () => {
  const s = familiarOf([cureWounds()], { downAlly: true });
  assert.deepEqual(l2Labels("healing", s), ["Your touch spell", "It does it"]);
  const [touch, own] = GT.level2("healing", s).map(c => c.id);
  const rows = GT.level3("healing", touch, s);
  assert.deepEqual(rows.map(r => r.name), ["Cure Wounds"]);
  assert.ok(rows[0].line2.includes("1 target"), rows[0].line2);
  assert.deepEqual(GT.level3("healing", own, s).map(r => r.name), ["First aid"], "its own rows: Stabilize only");
});
await test("18.7 one giver: level 2 is the usual one and the row says who", () => {
  const s = familiarOf([cureWounds()]);
  assert.deepEqual(l2Labels("healing", s), ["Single target"]);
  const row = GT.level3("healing", "single", s)[0];
  assert.equal(row?.name, "Cure Wounds");
  assert.ok(row.line2.includes("your touch spell, its Reaction"), row.line2);
  const own = familiarOf([], { downAlly: true });
  assert.deepEqual(l2Labels("healing", own), ["Stabilize"]);
  assert.ok(GT.level3("healing", "stabilize", own)[0].line2.includes("its own action"), GT.level3("healing", "stabilize", own)[0].line2);
});
await test("18.7 wake or cure: Protection from Poison by touch, or it shakes the sleeper awake", () => {
  const s = familiarOf([protPoison()], { allyConditions: ["poisoned", "spellbound"] });
  assert.deepEqual(l2Labels("endCondition", s), ["Your touch spell", "It does it"]);
  const [touch, own] = GT.level2("endCondition", s).map(c => c.id);
  assert.deepEqual(GT.level3("endCondition", touch, s).map(r => r.name), ["Protection from Poison"]);
  assert.deepEqual(GT.level3("endCondition", own, s).map(r => r.name), ["Shake them awake"]);
  const one = familiarOf([], { allyConditions: ["spellbound"] });
  assert.deepEqual(l2Labels("endCondition", one), ["Unconscious or Incapacitated"], "one giver: the usual level 2");
  assert.deepEqual(GT.level3("endCondition", "spellbound", one).map(r => r.name), ["Shake them awake"]);
  assert.ok(!goalIds(familiarOf([], { allyConditions: ["grappled"] })).includes("endCondition"), "a familiar cannot Shove or Grapple the grappler");
});
const beastOfLand = (name = "Beast of the Land", ctx = {}) => GT.summarise(actorData(name), { helper: "primal", ...ctx });
await test("18.7 companion free goals: Dodge needs no order, Attack has two, others say Command it", () => {
  const s = beastOfLand();
  for (const free of ["dodge", "movement"]) assert.ok(!GT.level2(free, s).some(c => /Command|Instead/.test(c.label)), `${free}: ${l2Labels(free, s)}`);
  assert.deepEqual(GT.level2("dodge", s), []);
  assert.deepEqual(l2Labels("attack", s), ["Command it", "Instead of one of your attacks"]);
  assert.deepEqual(l2Labels("shove", s), ["Push 5 ft", "Knock Prone"]);
  assert.ok(GT.level2("shove", s).every(c => c.line2?.includes("Command it: your Bonus Action")), JSON.stringify(GT.level2("shove", s)));
  assert.ok(GT.stepsFor("disengage", null, null, s).some(x => x.label.includes("Command it: your Bonus Action")), JSON.stringify(GT.stepsFor("disengage", null, null, s)));
  assert.ok(!GT.stepsFor("dodge", null, null, s).some(x => x.label.includes("Command it")), "Dodge is free");
  assert.deepEqual(goalIds(s), ["attack", "cover", "dash", "disengage", "dodge", "help", "hide", "influence", "movement", "search", "shove", "study"]);
  assert.ok(goalIds(beastOfLand("Beast of the Sea")).includes("grapple"), "Beast of the Sea can Grapple");
  const down = beastOfLand("Beast of the Land", { downAlly: true });
  assert.deepEqual(l2Labels("healing", down), ["Stabilize"]);
  assert.ok(GT.level3("healing", "stabilize", down)[0].line2.includes("Command it: your Bonus Action"));
  const alone = beastOfLand("Beast of the Land", { ownerIncapacitated: true });
  assert.deepEqual(GT.level2("attack", alone), [], "you Incapacitated: it acts on its own");
  assert.deepEqual(l2Labels("shove", alone), ["Push 5 ft", "Knock Prone"]);
  assert.ok(!JSON.stringify(GT.level2("shove", alone)).includes("Command it"));
});
await test("18.7 controlled mount: exactly Dodge, Disengage, Take cover, Movement, Dash", () => {
  const horse = GT.summarise(actorData("Test Riding Horse"), { helper: "controlledMount", downAlly: true, allyConditions: ["spellbound"], doorNear: true });
  assert.deepEqual(allGoals(GT.goalTree(horse)).map(g => g.label), ["Dodge", "Disengage", "Take cover", "Movement", "Dash"]);
});
await test("18.7 Find Steed: the type adds its goal, its Bonus Action once per Long Rest", () => {
  const feature = (name, spent = 0) => ({ name, type: "feat", system: { uses: { max: "1", spent }, activities: [] } });
  const steed = (name, spent) => GT.summarise(actorData("Test Steed", [feature(name, spent)]), { helper: "controlledMount" });
  for (const [name, goal] of [["Healing Touch", "healing"], ["Fell Glare", "debuff"], ["Fey Step", "teleport"]]) {
    const s = steed(name, 0);
    assert.ok(goalIds(s).includes(goal), `${name}: ${goalIds(s)}`);
    assert.equal(goalIds(s).length, 6, `${name}: only its own goal added: ${goalIds(s)}`);
    assert.deepEqual(l2Labels(goal, s), ["Single target"]);
    const row = GT.level3(goal, "single", s)[0];
    assert.equal(row.name, name);
    assert.ok(row.line2.includes("Bonus Action") && row.line2.includes("1 use per Long Rest"), row.line2);
    assert.equal(goalIds(steed(name, 1)).length, 5, `${name} used up: not shown`);
  }
  assert.equal(GT.goalLabel("teleport"), "Teleport");
});
await test("18.7 beast: Healing only if its stat block has it, even with an ally down", () => {
  const wolf = GT.summarise(actorData("Test Wolf"), { helper: "beast", downAlly: true });
  assert.ok(goalIds(wolf).includes("attack"), `${goalIds(wolf)}`);
  assert.ok(!goalIds(wolf).includes("healing"), `${goalIds(wolf)}`);
  const healer = GT.summarise(actorData("Test Unicorn", [spellData("Healing Word", 1, { units: "ft", range: 60, activities: [act({ type: "heal" })] })]), { helper: "beast" });
  assert.ok(goalIds(healer).includes("healing"), "a healing spell in the stat block");
});
await test("18.7 summaryFor reads who the creature is: familiar and its owner within 100 ft, primal, beast, ridden mount", async () => {
  const GS = await import("../scripts/goal-scene.mjs");
  const had = globalThis.game.settings;
  globalThis.game.settings = { get: (m, k) => ["companions", "mounts"].includes(k) };
  scene.tokens.length = 0; combat.combatants.length = 0;
  try {
    const owner = add(makeToken({ id: "b77own", x: 0, y: 0 }));
    Object.assign(owner.actor, { uuid: "Actor.b77own", name: "Test Wizard", items: [cureWounds()], effects: [] });
    const pet = add(makeToken({ id: "b77pet", x: 20 * GRID, y: 0 }));
    let flag = { owner: "Actor.b77own", type: "familiar" };
    Object.assign(pet.actor, { uuid: "Actor.b77pet", name: "Test Owl", type: "npc", effects: [], getFlag: (m, k) => (k === "companion" ? flag : undefined) });
    const s = GS.summaryFor(pet);
    assert.equal(s.helper, "familiar");
    assert.ok(goalIds(s).includes("healing"), `100 ft: its owner's touch spell: ${goalIds(s)}`);
    pet._source.x = 21 * GRID;
    assert.ok(!goalIds(GS.summaryFor(pet)).includes("healing"), "105 ft: no touch spell");
    pet._source.x = GRID;
    flag = { owner: "Actor.b77own", type: "beast" };
    assert.equal(GS.summaryFor(pet).helper, "primal");
    assert.deepEqual(l2Labels("attack", GS.summaryFor(pet)), ["Command it", "Instead of one of your attacks"]);
    owner.actor.statuses.add("incapacitated");
    assert.deepEqual(GT.level2("attack", GS.summaryFor(pet)), []);
    owner.actor.statuses.delete("incapacitated");
    flag = undefined;
    pet.actor.system.details = { type: { value: "beast" } };
    assert.equal(GS.summaryFor(pet).helper, "beast");
    await pet.setFlag("flight-plan", "rider", { ids: [owner.id], control: "controlled", owner: "Actor.b77own" });
    assert.equal(GS.summaryFor(pet).helper, "controlledMount");
    assert.equal(GS.summaryFor(owner).helper, null, "an ordinary character");
  } finally { globalThis.game.settings = had; scene.tokens.length = 0; combat.combatants.length = 0; }
});

// ---------- 05b section 18.7a: Chain familiar and Bestial Spirit (B73) ----------
const feat = (name, type = null) => ({ name, type: "feat", system: { activities: type ? [act({ type })] : [] } });
const sting = type => ({ name: "Sting", type: "weapon", system: { equipped: true, properties: [], activities: [act({ type })] } });
const chainOf = (items, ctx = {}, spells = []) => familiarOf(spells, { chain: true, ...ctx }, items);
await test("18.7a chain attack: instead of one of your attacks, Chain Master adds Command it, none while you are Incapacitated", () => {
  const s = chainOf([sting("attack")]);
  assert.ok(goalIds(s).includes("attack"), `${goalIds(s)}`);
  assert.deepEqual(l2Labels("attack", s), ["Instead of one of your attacks"]);
  assert.deepEqual(l2Labels("attack", chainOf([sting("attack")], { investment: true })), ["Command it", "Instead of one of your attacks"]);
  assert.ok(!goalIds(chainOf([sting("attack")], { ownerIncapacitated: true })).includes("attack"), "you cannot give up an attack");
});
await test("18.7a chain forms: Scare and a save Sting are Debuff, Invisibility and Burst of Ingenuity are Buff", () => {
  const quasit = chainOf([feat("Scare", "save"), feat("Invisibility"), spellData("Invisibility", 2)]);
  assert.deepEqual(l2Labels("debuff", quasit), ["Single target"]);
  assert.deepEqual(GT.level3("debuff", "single", quasit).map(r => r.name), ["Scare"]);
  assert.deepEqual(l2Labels("buff", quasit), ["Single target"]);
  const inv = GT.level3("buff", "single", quasit);
  assert.deepEqual(inv.map(r => r.name), ["Invisibility"], "one row, though the stat block has it twice");
  assert.ok(inv[0].line2.includes("its own action"), inv[0].line2);
  const dragon = chainOf([sting("save")]);
  assert.deepEqual(GT.level3("debuff", "single", dragon).map(r => r.name), ["Sting"]);
  assert.ok(!goalIds(chainOf([sting("attack")])).includes("debuff"), "an attack-roll Sting is just Attack");
  const sphinx = chainOf([feat("Burst of Ingenuity", "utility")]);
  assert.deepEqual(GT.level3("buff", "single", sphinx).map(r => r.name), ["Burst of Ingenuity"]);
  const both = chainOf([feat("Invisibility")], {}, [spellData("Longstrider", 1)]);
  assert.deepEqual(l2Labels("buff", both), ["Your touch spell", "It does it"]);
  const [touch, own] = GT.level2("buff", both).map(c => c.id);
  assert.deepEqual(GT.level3("buff", touch, both).map(r => r.name), ["Longstrider"]);
  assert.deepEqual(GT.level3("buff", own, both).map(r => r.name), ["Invisibility"]);
});
await test("18.7a plain familiar: the same actions without the pact add no Attack, Debuff or Buff", () => {
  const items = [feat("Scare", "save"), feat("Invisibility"), sting("attack")];
  const plain = familiarOf([], {}, items), chain = chainOf(items);
  for (const id of ["attack", "debuff", "buff"]) {
    assert.ok(goalIds(chain).includes(id), `with the pact ${id}: ${goalIds(chain)}`);
    assert.ok(!goalIds(plain).includes(id), `without the pact ${id}: ${goalIds(plain)}`);
  }
});
const BESTIAL = ["attack", "cover", "dash", "disengage", "dodge", "help", "hide", "influence", "movement", "search", "shove", "study"];
await test("18.7a summaryFor: a Bestial Spirit by mark and spell or by name, a Chain familiar by its owner's feat at any distance", async () => {
  const GS = await import("../scripts/goal-scene.mjs");
  const had = globalThis.game.settings;
  globalThis.game.settings = { get: (m, k) => ["companions", "mounts"].includes(k) };
  scene.tokens.length = 0; combat.combatants.length = 0;
  try {
    const owner = add(makeToken({ id: "b73own", x: 0, y: 0 }));
    Object.assign(owner.actor, { uuid: "Actor.b73own", name: "Test Ranger", items: [spellData("Summon Beast", 2)], effects: [] });
    const pet = add(makeToken({ id: "b73pet", x: GRID, y: 0 }));
    let flag = { owner: "Actor.b73own", type: "summon" };
    Object.assign(pet.actor, { uuid: "Actor.b73pet", name: "Test Spirit", type: "npc", effects: [], items: [], getFlag: (m, k) => (k === "companion" ? flag : undefined) });
    pet.actor.system.details = { type: { value: "beast" } };
    const s = GS.summaryFor(pet);
    assert.equal(s.helper, "bestial");
    assert.deepEqual(goalIds(s), BESTIAL, "no Grapple, no Healing");
    assert.deepEqual(GT.level2("attack", s), [], "commands are free");
    assert.ok(!JSON.stringify(GT.level2("shove", s)).includes("Command it"));
    const fallen = add(makeToken({ id: "b73down", x: 2 * GRID, y: 0 }));
    fallen.actor.system.attributes.hp = { value: 0, max: 10 };
    combat.combatants.push({ tokenId: fallen.id }, { tokenId: pet.id }, { tokenId: owner.id });
    assert.equal(GS.summaryFor(pet).downAlly, true, "an ally at 0 HP");
    assert.ok(goalIds(GS.summaryFor(owner)).includes("healing"), "an ordinary creature gets first aid for it");
    assert.ok(!goalIds(GS.summaryFor(pet)).includes("healing"), "the spirit does not");
    pet.actor.statuses.add("grappled");
    pet.actor.items = [{ name: "Caltrops", type: "loot", system: { properties: [] } }];
    for (const id of ["escape", "utilize"]) assert.ok(goalIds(GS.summaryFor(pet)).includes(id), `${id}: ${goalIds(GS.summaryFor(pet))}`);
    pet.actor.statuses.delete("grappled");
    pet.actor.items = [];
    owner.actor.items = [];
    assert.equal(GS.summaryFor(pet).helper, "beast", "a summon without Summon Beast is not the spirit");
    flag = undefined;
    pet.actor.name = "Bestial Spirit (Land)";
    assert.equal(GS.summaryFor(pet).helper, "bestial", "by name alone");
    flag = { owner: "Actor.b73own", type: "familiar" };
    pet.actor.name = "Test Imp";
    pet.actor.items = [sting("attack")];
    pet._source.x = 40 * GRID;
    assert.ok(!goalIds(GS.summaryFor(pet)).includes("attack"), "no pact");
    owner.actor.items = [{ name: "Pact of the Chain", type: "feat", system: { identifier: "pact-of-the-chain", activities: [] } }];
    assert.deepEqual(l2Labels("attack", GS.summaryFor(pet)), ["Instead of one of your attacks"]);
    owner.actor.items.push({ name: "Investment of the Chain Master", type: "feat", system: { identifier: "investment-of-the-chain-master", activities: [] } });
    assert.deepEqual(l2Labels("attack", GS.summaryFor(pet)), ["Command it", "Instead of one of your attacks"]);
    owner.actor.items.push(cureWounds());
    assert.deepEqual(GS.summaryFor(pet).touch, [], "200 ft: no touch spell, pact or not");
    pet._source.x = GRID;
    assert.deepEqual(GS.summaryFor(pet).touch.map(x => x.name), ["Cure Wounds"], "near: the touch spell");
  } finally { globalThis.game.settings = had; scene.tokens.length = 0; combat.combatants.length = 0; }
});

// ---------- 05a section 17j: reach you think (B52) ----------
await test("17j kind shared by actor, AoE reach and lit squares use the pick for a player, the GM keeps real reach", async () => {
  const RC = await import("../scripts/reach.mjs");
  const AOE = await import("../scripts/aoe.mjs");
  const GO = await import("../scripts/goals.mjs");
  const dims = canvas.dimensions;
  canvas.dimensions = { width: 2000, height: 1200 };
  scene.tokens.length = 0; combat.combatants.length = 0;
  const glaive = { id: "gl", name: "Glaive", type: "weapon", system: { equipped: true, range: { reach: 10 } } };
  try {
    const me = add(makeToken({ id: "b52me", x: 8 * GRID, y: 5 * GRID }));
    const store = {};
    Object.assign(me.actor, { getFlag: (m, k) => store[k], setFlag: async (m, k, v) => { store[k] = { ...(store[k] ?? {}), ...structuredClone(v) }; } });
    const g1 = add(makeToken({ id: "b52g1", x: 5 * GRID, y: 5 * GRID, disposition: -1, owner: false, weapons: [glaive] }));
    const g2 = add(makeToken({ id: "b52g2", x: 5 * GRID, y: 9 * GRID, disposition: -1, owner: false, weapons: [glaive] }));
    const orc = add(makeToken({ id: "b52orc", x: 1 * GRID, y: 1 * GRID, disposition: -1, owner: false, weapons: [glaive] }));
    g1.actorId = g2.actorId = "ga"; orc.actorId = "oa";
    // No pick: 5 ft everywhere, the same as before B52.
    assert.equal(RC.thoughtReach(me, g1, { gm: false }), 5, "no pick");
    assert.equal(AOE.areaCreatures(me, { gm: false }).find(c => c.id === "b52g1").reach, 5, "AoE reach with no pick");
    const lit = () => GO.litSquares(me, { goal: "away", use: null, target: null, budget: 30, gm: false });
    const spot = q => q.x === 7 * GRID && q.y === 5 * GRID; // 10 ft from the goblin at column 5
    assert.ok(lit().some(spot), "10 ft from the goblin is outside an assumed 5 ft reach: lit");
    await RC.setReachPick(me, g1, 10);
    assert.equal(store.knownReach?.ga, 10, `saved on the mover's actor: ${JSON.stringify(store)}`);
    assert.equal(RC.thoughtReach(me, g2, { gm: false }), 10, "another token of the same actor");
    assert.equal(RC.thoughtReach(me, orc, { gm: false }), 5, "another kind");
    assert.equal(AOE.areaCreatures(me, { gm: false }).find(c => c.id === "b52g1").reach, 10, "AoE reach uses the pick");
    assert.ok(!lit().some(spot), "with a 10 ft pick that square is inside the reach: not lit");
    // FP-3: a lighting stops at its time budget, nearest squares first, and says so.
    const cut = GO.litSquares(me, { goal: "away", use: null, target: null, budget: 30, gm: false, timeBudget: -1 });
    assert.ok(cut.stopped > 0 && cut.length === 0, `stopped: ${cut.stopped}`);
    assert.match(GO.litText(cut), /skipped to keep the game responsive/);
    assert.ok(!GO.litText(lit()).includes("skipped"), "a full lighting says nothing about skipping");
    await RC.setReachPick(me, g1, 15);
    assert.equal(RC.thoughtReach(me, g1, { gm: true }), 10, "the GM sees the real reach, the pick is ignored");
    assert.equal(RC.thoughtReach(me, orc, { gm: true }), 10, "the GM: the orc's own real reach");
    assert.equal(AOE.areaCreatures(me, { gm: true }).find(c => c.id === "b52g1").reach, 10, "GM AoE reach is real");
  } finally { canvas.dimensions = dims; scene.tokens.length = 0; combat.combatants.length = 0; }
});

// ---------- 05b section 18.8: Flanking house rule (B77) ----------
const flankScene = async ({ ally, on, weapon, incapacitated = false }) => {
  const GO = await import("../scripts/goals.mjs");
  const GC2 = await import("../scripts/goal-core.mjs");
  const had = globalThis.game.settings, dims = canvas.dimensions;
  globalThis.game.settings = { get: (m, k) => ((k === "flanking" || k === "homebrew") ? on : false) };
  canvas.dimensions = { width: 2000, height: 1200 };
  scene.tokens.length = 0; combat.combatants.length = 0;
  try {
    const me = add(makeToken({ id: "b77me", x: 8 * GRID, y: 5 * GRID }));
    add(makeToken({ id: "b77ally", x: ally[0] * GRID, y: ally[1] * GRID, statuses: incapacitated ? ["incapacitated"] : [] }));
    const gob = add(makeToken({ id: "b77gob", x: 5 * GRID, y: 5 * GRID, disposition: -1, owner: false }));
    const use = GC2.useOf(weapon, { character: true });
    const lit = GO.litSquares(me, { goal: GC2.modeOf("attack", use), use, target: gob, budget: 30, gm: true });
    const at = (x, y) => lit.find(q => q.x === x * GRID && q.y === y * GRID);
    return { lit, at, flanked: lit.filter(q => q.flank).map(q => `${q.x / GRID},${q.y / GRID}`).sort() };
  } finally { globalThis.game.settings = had; canvas.dimensions = dims; scene.tokens.length = 0; combat.combatants.length = 0; }
};
const longsword = { id: "ls", name: "Longsword", type: "weapon", system: { equipped: true, type: { value: "martialM" }, range: { reach: 5 }, activities: [{ type: "attack" }] } };
const shortbow = { id: "sb", name: "Shortbow", type: "weapon", system: { equipped: true, type: { value: "simpleR" }, range: { value: 80, long: 320 }, activities: [{ type: "attack" }] } };
await test("18.8 flanking squares: the square opposite the ally, melee only, off by the setting", async () => {
  const r = await flankScene({ ally: [4, 5], on: true, weapon: longsword });
  for (const [x, y] of [[6, 5], [6, 4], [5, 4]]) assert.ok(r.at(x, y), `${x},${y} is lit`);
  assert.deepEqual(r.flanked, ["6,5"]);
  assert.deepEqual((await flankScene({ ally: [4, 5], on: false, weapon: longsword })).flanked, []);
  const bow = await flankScene({ ally: [4, 5], on: true, weapon: shortbow });
  assert.ok(bow.lit.length, "the bow lights squares");
  assert.deepEqual(bow.flanked, [], "a ranged weapon never flanks");
});
await test("18.8 flanking corner, and an Incapacitated ally does not flank", async () => {
  assert.deepEqual((await flankScene({ ally: [4, 4], on: true, weapon: longsword })).flanked, ["6,6"]);
  const out = await flankScene({ ally: [4, 4], on: true, weapon: longsword, incapacitated: true });
  assert.ok(out.at(6, 6), "6,6 still lit");
  assert.deepEqual(out.flanked, []);
});
await test("18.8 flanking in Help: the flanking spot comes first, from the scene, only with the rule on", async () => {
  const HP = await import("../scripts/help.mjs");
  const had = globalThis.game.settings, dims = canvas.dimensions;
  canvas.dimensions = { width: 2000, height: 1200 };
  let on = true;
  globalThis.game.settings = { get: (m, k) => ((k === "flanking" || k === "homebrew") ? on : false) };
  scene.tokens.length = 0; combat.combatants.length = 0;
  try {
    const me = add(makeToken({ id: "b77h", x: 7 * GRID, y: 5 * GRID }));
    const friend = add(makeToken({ id: "b77f", x: 4 * GRID, y: 5 * GRID }));
    const gob = add(makeToken({ id: "b77g", x: 5 * GRID, y: 5 * GRID, disposition: -1, owner: false }));
    const spots = () => HP.assistInfo(me, "help", "attack", { ally: friend.id, card: null }, { enemy: gob.id, spot: null }, {}).spots;
    assert.deepEqual(spots()[0].stand, { x: 6, y: 5 }, JSON.stringify(spots().slice(0, 3)));
    assert.ok(spots()[0].line2.includes("Flanking (house rule)"), spots()[0].line2);
    on = false;
    assert.ok(spots().length, "spots with the rule off");
    assert.ok(!spots().some(q => q.line2.includes("Flanking")), JSON.stringify(spots()));
    on = true; friend.actor.statuses.add("incapacitated");
    assert.ok(spots().length, "spots with the ally Incapacitated");
    assert.ok(!spots().some(q => q.line2.includes("Flanking")), "an Incapacitated ally");
  } finally { globalThis.game.settings = had; canvas.dimensions = dims; scene.tokens.length = 0; combat.combatants.length = 0; }
});
await test("18.8 flanking in Protect: reorders the guard spots, only with the rule on", async () => {
  const H = await import("../scripts/help-core.mjs");
  const you = { x: 3, y: 7 }, ally = { x: 2, y: 5 }, gob = { x: 5, y: 5 }, other = { x: 6, y: 4 };
  const base = { you, ally, enemies: [gob], speed: 30, occupied: [other, ally, gob] };
  const on = H.guardSpots({ ...base, flankers: [other, ally] });
  assert.deepEqual(on[0].stand, { x: 4, y: 6 }, JSON.stringify(on));
  assert.ok(on[0].line2.includes("Flanking (house rule)"), on[0].line2);
  const off = H.guardSpots(base);
  assert.deepEqual(off[0].stand, { x: 4, y: 5 }, JSON.stringify(off));
  assert.ok(!off.some(q => q.line2.includes("Flanking")), JSON.stringify(off));
  const all = flankers => H.guardSpots({ ...base, flankers, limit: 99 }).map(q => `${q.stand.x},${q.stand.y}`).sort();
  assert.deepEqual(all([other, ally]), all([]), "the same spots, only reordered");
});
await test("18.8 flanking by hand: a Large foe, adjacent sides do not count, and the house rule master switch", async () => {
  const FC = await import("../scripts/flank-core.mjs");
  const FS = await import("../scripts/flank.mjs");
  const big = { x: 5, y: 5, width: 2, height: 2 };
  assert.equal(FC.flanks({ x: 4, y: 5 }, { x: 7, y: 6 }, big), true, "opposite sides of a Large foe");
  assert.equal(FC.flanks({ x: 4, y: 5 }, { x: 5, y: 4 }, big), false, "two adjacent sides");
  assert.equal(FC.flanks({ x: 3, y: 5 }, { x: 7, y: 5 }, big), false, "you are not beside it");
  const had = globalThis.game.settings;
  try {
    for (const [flanking, homebrew, want] of [[true, true, true], [true, false, false], [false, true, false]]) {
      globalThis.game.settings = { get: (m, k) => ({ flanking, homebrew })[k] };
      assert.equal(FS.flankingOn(), want, `flanking ${flanking}, homebrew ${homebrew}`);
    }
  } finally { globalThis.game.settings = had; }
});
await test("18.8 the Where step says Flank when a flanking square is lit", () => {
  const where = s => GT.stepsFor("attack", null, null, s).find(x => x.id === "where").label;
  assert.ok(where({ flank: true }).includes("Flank: Flanking (house rule)"), where({ flank: true }));
  assert.equal(where({}), "Where");
});

// ---------- B61: diagonals follow the grid's rule ----------
const ALT = (dx, dy) => { const a = Math.abs(dx), b = Math.abs(dy); return 5 * (Math.max(a, b) + Math.floor(Math.min(a, b) / 2)); }; // 5/10/5 (DMG 2024 p47)
const at = (x, y, o = {}) => ({ x, y, width: 1, height: 1, size: "med", side: "enemy", ...o });
const find = (list, x, y) => list.find(s => (s.stand ?? s).x === x && (s.stand ?? s).y === y);

await test("B61 help spots: a square 2 diagonals away costs 15 under 5/10/5 and is out of 10 ft; 5 ft diagonals keep it at 10", async () => {
  const H = await import("../scripts/help-core.mjs");
  const you = { x: 0, y: 0 };
  assert.equal(find(H.reachable({ you, speed: 10 }), 2, 2)?.cost, 10);
  const alt = H.reachable({ you, speed: 10, feet: ALT });
  assert.equal(find(alt, 1, 1)?.cost, 5);
  assert.equal(find(alt, 2, 2), undefined);
  assert.equal(find(H.reachable({ you, speed: 15, feet: ALT }), 2, 2)?.cost, 15);
  const enemy = at(3, 2);
  assert.match(find(H.helpSpots({ you, enemy, ally: enemy, speed: 30, enemies: [enemy], feet: ALT }), 2, 2).line2, /move 15 ft/);
  assert.match(find(H.guardSpots({ you, ally: at(3, 3, { side: "ally" }), enemies: [at(0, 3)], protection: true, speed: 30, feet: ALT }), 2, 2).line2, /\S/);
  assert.equal(find(H.guardSpots({ you, ally: at(3, 3, { side: "ally" }), enemies: [at(0, 3)], protection: true, speed: 10, feet: ALT }), 2, 2), undefined);
  assert.equal(find(H.summonSpots({ kind: "beside", you: { x: 0, y: 0 }, enemies: [at(3, 3)], range: 10, feet: ALT }), 2, 2), undefined);
});
await test("B61 grapple and shove: 2 diagonals is 15 ft for reach, shove movement and drag cost under 5/10/5", async () => {
  const H = await hinder();
  const you = at(0, 0, { side: "ally" }), far = at(2, 2);
  assert.equal(H.feetBetween(you, far), 10);
  assert.equal(H.feetBetween(you, far, ALT), 15);
  assert.equal(H.feetBetween(you, at(1, 1), ALT), 5);
  assert.equal(H.grappleTargets(you, [far], 10).length, 1);
  assert.equal(H.grappleTargets(you, [far], 10, ALT).length, 0);
  const shove = o => H.shoveSpots({ you, target: at(3, 3), speed: 30, ...o });
  assert.equal(find(shove({}), 2, 2)?.moved, 10);
  assert.equal(find(shove({ feet: ALT }), 2, 2)?.moved, 15);
  assert.equal(find(shove({ speed: 10, feet: ALT }), 2, 2), undefined);
  const drag = H.dragSpots({ you: at(5, 5), target: at(6, 5), speed: 60, feet: ALT, limit: 500 });
  const diagonals = s => s.path.filter((c, i) => i && c.x !== s.path[i - 1].x && c.y !== s.path[i - 1].y).length;
  assert.ok(drag.some(s => diagonals(s) >= 2), "a drag with 2 diagonals is offered");
  for (const s of drag) {
    const d = diagonals(s), straight = s.path.length - 1 - d;
    assert.equal(s.feet, ALT(d, d) + straight * 5, JSON.stringify(s.path));
    assert.equal(s.cost, s.feet * 2);
    assert.ok(s.cost <= 60, `cost ${s.cost}`);
  }
  assert.equal(H.oaNote({ you, path: [at(2, 2)], ledge: () => 20, reach: 10, feet: ALT }), null);
  assert.ok(H.oaNote({ you, path: [at(2, 2)], ledge: () => 20, reach: 10 }));
});
await test("B61 area spots: movement, enemy reach and spell range follow 5/10/5", async () => {
  const A = await area();
  const caster = { x: 5, y: 5, width: 1, height: 1 };
  const base = { area: SPHERE10, self: false, caster, creatures: [goblin("g", 12, 12)], limit: 500 };
  const walk = A.aoeSpots({ ...base, range: 20, speed: 30, feet: ALT });
  assert.ok(walk.some(s => s.stand.x !== 5 && s.stand.y !== 5), "a diagonal walk is offered");
  for (const s of walk) {
    assert.equal(s.moved, ALT(s.stand.x - 5, s.stand.y - 5), JSON.stringify(s.stand));
    assert.ok(s.moved <= 30, `moved ${s.moved}`);
  }
  const off = o => ALT(Math.max(0, caster.x - o.x, o.x - (caster.x + 1)), Math.max(0, caster.y - o.y, o.y - (caster.y + 1)));
  const still = f => A.aoeSpots({ ...base, creatures: [goblin("g", 8, 8)], range: 10, speed: 0, ...f });
  assert.ok(still({}).some(s => off(s.origin) > 10), "5 ft diagonals offer an origin 5/10/5 puts out of range");
  const near = still({ feet: ALT });
  assert.ok(near.length && near.every(s => off(s.origin) <= 10), JSON.stringify(near.map(s => s.origin)));
  const safe = A.aoeSpots({ ...base, creatures: [{ ...goblin("g", 7, 7), reach: 10 }], range: 60, speed: 0, you: "safe", feet: ALT });
  assert.ok(safe.length, "2 diagonals from a 10 ft reach is safe under 5/10/5");
});
await test("B61 explore and get away spots: reach filters and distance text follow 5/10/5", async () => {
  const E = await import("../scripts/explore-core.mjs");
  const C = await import("../scripts/away-core.mjs");
  const you = { x: 0, y: 0 };
  const near = o => E.nearSpots({ you, speed: 30, target: at(3, 3), within: 10, limit: 500, ...o });
  assert.ok(find(near({}), 1, 1), "2 diagonals is within 10 ft at 5 ft each");
  assert.equal(find(near({ feet: ALT }), 1, 1), undefined);
  const slow = E.slowSpots({ you, speed: 0, enemies: [at(2, 2)], feet: ALT });
  assert.equal(slow[0].line2, "out of enemy reach · 15 ft from the nearest enemy · stay here");
  const search = E.searchSpots({ you, speed: 0, enemies: [at(2, 2, { reach: 10 })], feet: ALT });
  assert.match(search[0].line2, /out of enemy reach/);
  const away = C.retreatSpots({ you, speed: 0, enemies: [at(2, 2)], reach: 10, sees: () => true, feet: ALT });
  assert.equal(away[0]?.line2, "in sight · 15 ft from the nearest enemy · stay here");
  for (const [name, fn] of [["hide", C.hideSpots], ["hazard", C.hazardSquares]]) {
    const out = fn({ you, speed: 10, sees: () => false, hazards: [{ name: "Fire", squares: [you] }], limit: 500, feet: ALT });
    assert.ok(out.length && !find(out, 2, 2), `${name}: ${out.length}`);
  }
});
await test("B61 live wrappers measure squares with Foundry's grid", async () => {
  const T = await import("../scripts/tokens.mjs");
  const had = canvas.grid.measurePath, seen = [];
  canvas.grid.measurePath = pts => { seen.push(pts); return { distance: 15 }; };
  try { assert.equal(T.gridFeet(-2, 2), 15); } finally { canvas.grid.measurePath = had; }
  assert.deepEqual(seen, [[{ x: 0, y: 0 }, { x: 2 * GRID, y: 2 * GRID }]]);
  const fs = await import("node:fs");
  const read = f => fs.readFileSync(new URL(`../scripts/${f}`, import.meta.url), "utf8");
  for (const [f, line] of [
    ["help.mjs", "const base = { you, occupied: s.occupied, blocked: s.blocked, bounds: s.bounds, feet: gridFeet };"],
    ["explore.mjs", "const base = { you: bodyOf(tokenDoc), speed: remainingFor(tokenDoc, [\"walk\"]), occupied: s.occupied, blocked: s.blocked, bounds: s.bounds, enemies: s.enemies, feet: gridFeet };"],
    ["away.mjs", "const base = { you: bodyOf(tokenDoc), speed, occupied: s.occupied, blocked: s.blocked, bounds: s.bounds, enemies: s.enemies, feet: gridFeet };"],
    ["aoe.mjs", "feet: gridFeet,"],
    ["hinder.mjs", "feet: gridFeet"]
  ]) assert.ok(read(f).includes(line), `${f}: ${line}`);
});

// ---------- 05d section 20: see through a familiar's eyes (B72) ----------
const FSC = await import("../scripts/familiar-sight-core.mjs");
const FSV = await import("../scripts/familiar-sight.mjs");
const base20 = { clear: true, inRange: true, needsSight: true, spell: "Mind Spike", youSee: false, mode: "both", looking: false,
  familiar: { feet: 30, awake: true }, familiarSees: true, onTurn: true, bonusFree: true, flagFresh: false };
await test("20 setting default: familiarSightMode is off when nothing is set, and with the master off", () => {
  const had = globalThis.game.settings;
  try {
    globalThis.game.settings = { get: () => { throw new Error("not registered"); } };
    assert.equal(FSV.familiarSightMode(), "off");
    for (const [homebrew, want] of [[true, "both"], [false, "off"]]) {
      globalThis.game.settings = { get: (m, k) => ({ familiarSight: "both", homebrew })[k] };
      assert.equal(FSV.familiarSightMode(), want, `homebrew ${homebrew}`);
    }
  } finally { globalThis.game.settings = had; }
  assert.deepEqual(Object.keys(FSC.FAMILIAR_SIGHT_CHOICES), ["off", "both", "itsEyes"]);
});
await test("20 verdict: you see, rule off, familiar, its eyes only", () => {
  const v = f => FSC.sightVerdict({ ...base20, ...f });
  assert.deepEqual(v({ youSee: true, mode: "off" }), { ok: true, via: "you", why: "" });
  assert.deepEqual(v({ mode: "off" }), { ok: false, via: null, why: "You can't see it" });
  assert.deepEqual(v({}), { ok: true, via: "familiar", why: "" });
  assert.equal(v({ mode: "itsEyes", looking: true, youSee: true, familiarSees: false }).ok, false);
  assert.equal(v({ mode: "itsEyes", looking: true, youSee: true, familiarSees: false }).why, "Neither you nor your familiar sees it");
  const own = v({ mode: "itsEyes", looking: false, youSee: true, familiarSees: false });
  assert.deepEqual([own.ok, own.via], [true, "you"]);
});
await test("20 verdict: clear path kept, 100 ft, Bonus Action spell, off turn, no sight needed, space", () => {
  const v = f => FSC.sightVerdict({ ...base20, ...f });
  assert.equal(v({ clear: false }).why, "No clear path (Total Cover)");
  assert.equal(v({ clear: false, youSee: true }).ok, false, "the clear path comes first");
  assert.equal(v({ familiar: { feet: 110, awake: true } }).why, "You can't see it");
  assert.equal(v({ familiar: { feet: 100, awake: true } }).via, "familiar", "exactly 100 ft counts");
  assert.equal(v({ spell: "Healing Word" }).why, "Seeing through its eyes needs your Bonus Action");
  assert.equal(v({ onTurn: false, flagFresh: true }).via, "familiar");
  assert.equal(v({ onTurn: false, flagFresh: false }).ok, false);
  const fire = v({ needsSight: false, spell: "Fire Bolt", mode: "off" });
  assert.deepEqual([fire.ok, fire.via], [true, null]);
  assert.equal(v({ spell: "Misty Step", needsSight: true }).why, "Seeing through its eyes needs your Bonus Action", "space verdict");
  assert.equal(v({ familiar: null }).why, "You can't see it");
  assert.equal(v({ familiar: { feet: 10, awake: false } }).why, "You can't see it");
});
await test("20 spell list", () => {
  for (const n of ["mind sliver", "healing word", "hold person"]) assert.ok(FSC.SIGHT_SPELLS.has(n), n);
  for (const n of ["fire bolt", "misty step", "heat metal"]) assert.ok(!FSC.SIGHT_SPELLS.has(n), n);
});
await test("20 verdict: Bonus Action already spent, a Bonus Action spell, and the look planned now", () => {
  const v = f => FSC.sightVerdict({ ...base20, ...f });
  assert.equal(v({ bonusFree: false }).why, "Seeing through its eyes needs your Bonus Action");
  assert.equal(v({ bonusFree: false }).ok, false);
  assert.equal(v({ spell: "Shocking Grasp", spellAction: "Bonus Action", needsSight: true }).ok, false, "a Bonus Action spell by its action");
  assert.equal(v({ looking: true, bonusFree: false }).via, "familiar", "the planned look is the Bonus Action");
  assert.equal(v({ looking: true, spell: "Hex" }).why, "Seeing through its eyes needs your Bonus Action", "look and Bonus Action spell: two Bonus Actions");
  assert.equal(v({ onTurn: false, flagFresh: false, looking: true }).via, "familiar");
});
await test("20 the look flag: written on Apply, fresh in the same combat, cleared at the caster's turn start", async () => {
  const flagsOf = new Map();
  const mk = (id, owner) => ({ id, name: id, parent: null, actor: { uuid: `Actor.${id}`, statuses: new Set(), system: { attributes: { hp: { value: 5 } } },
    getFlag: (m, k) => (k === "companion" && owner ? { owner, type: "familiar" } : flagsOf.get(`${id}.${k}`)),
    setFlag: async (m, k, v) => { flagsOf.set(`${id}.${k}`, structuredClone(v)); }, unsetFlag: async (m, k) => { flagsOf.delete(`${id}.${k}`); } } });
  const wiz = mk("wiz"), owl = mk("owl", "Actor.wiz"), other = mk("rat", "Actor.someoneElse");
  const sceneT = { tokens: [wiz, owl, other] }; for (const t of sceneT.tokens) t.parent = sceneT;
  assert.equal(FSV.familiarOf(wiz)?.id, "owl", "the token marked familiar whose owner is the caster");
  assert.equal(FSV.familiarOf(owl), null);
  const had = game.combat;
  game.combat = { id: "c9", started: true, round: 3, turn: 1, scene: null, combatants: [], combatant: null };
  try {
    assert.equal(FSV.fresh(wiz, FSV.lookOf(wiz)), false, "no flag");
    await FSV.writeLook(wiz);
    assert.deepEqual(flagsOf.get("wiz.seeingThrough"), { familiar: "owl", combat: "c9", round: 3, turn: 1 });
    assert.equal(FSV.fresh(wiz, FSV.lookOf(wiz)), true);
    game.combat = { ...game.combat, id: "c10" };
    assert.equal(FSV.fresh(wiz, FSV.lookOf(wiz)), false, "another combat");
    await FSV.clearLook({ actor: wiz.actor });
    assert.equal(flagsOf.has("wiz.seeingThrough"), false, "cleared at turn start");
  } finally { game.combat = had; }
});
await test("20 wiring smoke check (not coverage): the setting, the Table Rules row and the turn-start clear are written in features.mjs", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../scripts/features.mjs", import.meta.url), "utf8");
  assert.ok(src.includes('type: String, default: "both", choices: FAMILIAR_SIGHT_CHOICES,'), "setting: choice, default both, the shared choices");
  assert.ok(src.includes('key: "familiarSight", type: "choice", label: "Seeing through a familiar\'s eyes"'), "Table Rules row");
  assert.ok(src.includes("choices: FAMILIAR_SIGHT_CHOICES\n    }, {\n      key: \"frightenedTeleport\""), "the row uses the same choices object");
  assert.ok(src.includes("await clearLook(cb);"), "the look ends at the caster's turn start");
});
await test("20 wiring smoke check (not coverage): Feather Fall, Attack, Summon and Misty Step call the verdict; live steps prove the behaviour", async () => {
  const { readFileSync } = await import("node:fs");
  const read = f => readFileSync(new URL(`../scripts/${f}`, import.meta.url), "utf8");
  assert.ok(read("spells.mjs").includes("seesFor(caster, faller, { spell: FEATHER_FALL.spell, range: FEATHER_FALL.range }).ok"), "Feather Fall");
  assert.ok(read("goals.mjs").includes("facts.clear = clearPath(from, target, { from: p });"), "Attack clear path");
  assert.ok(read("goals.mjs").includes("facts.unseen = canSee(from, target, { from: p }) === false;"), "Attack unseen");
  assert.ok(read("help.mjs").includes("const v = spaceVerdict(tokenDoc, space,"), "Summon spots");
  assert.ok(read("teleport.mjs").includes('trait.id === "misty-step" && spaceVerdict('), "Misty Step");
});
await test("20 Attack in the dark: an unseen target lights amber with the reason, a blocked one lights nothing", async () => {
  const GCo = await import("../scripts/goal-core.mjs");
  const use = GCo.useOf({ id: "fb", name: "Fire Bolt", type: "spell", system: { level: 0, range: { value: 120, units: "ft" }, activities: [{ type: "attack" }] } }, { character: true });
  const mode = GCo.modeOf("attack", use);
  const sh = o => GCo.shadeFor(mode, { use, feet: 30, ...o });
  assert.deepEqual(sh({ clear: true, unseen: true }), { shade: "amber", why: "can't see it: Disadvantage" });
  assert.equal(sh({ clear: false, unseen: true }), null, "no clear path: not lit");
  assert.equal(sh({ clear: true, unseen: false }).shade, "green");
});

// ---------- 05d section 21: the player's view of familiar sight (B111) ----------
await test("21 player Targets card: the screen rule, the owl's vision switch, and the GM list", () => {
  const saved = { canvas: globalThis.canvas, config: globalThis.CONFIG.Canvas, combat: game.combat, user: game.user, get: game.settings.get };
  const scene = { id: "s1", tokens: [] };
  const pos = (x, y) => ({ x, y, elevation: 0, width: 1, height: 1, shape: 0 });
  const seen = new Set();
  const tok = (id, x, y, { visible = true, companion = null, vision = true } = {}) => {
    const t = { id, name: id, uuid: `Token.${id}`, parent: scene, hidden: false, _source: pos(x, y), width: 1, height: 1, shape: 0, sight: { enabled: vision },
      actor: { uuid: `Actor.${id}`, statuses: new Set(), system: { attributes: { hp: { value: 5 } } }, getFlag: (m, k) => (k === "companion" ? companion : null) },
      getVisionOrigin: p => ({ x: p.x, y: p.y, elevation: p.elevation ?? 0 }), getVisibilityTestPoints: p => [{ x: p.x, y: p.y }] };
    t.object = { id, isVisible: visible, _getVisionBlindedStates: () => ({}), _getVisionSourceData: () => ({}) };
    return t;
  };
  const wiz = tok("wiz", 0, 0), owl = tok("owl", 100, 0, { companion: { owner: "Actor.wiz", type: "familiar" } });
  const gobA = tok("gobA", 600, 0, { visible: false }), gobB = tok("gobB", 0, 600, { visible: true });
  scene.tokens = [wiz, owl, gobA, gobB];
  globalThis.canvas = { ...saved.canvas, ready: true, scene, dimensions: { maxR: 100000 }, visibility: { _createVisibilityTestConfig: (points, o) => ({ points, object: o.object }) } };
  globalThis.CONFIG.Canvas = {
    visionSourceClass: class { constructor(o) { this.object = o.object; this.blinded = {}; } initialize() {} destroy() {} },
    detectionModes: { lightPerception: { testVisibility: (source, m, cfg) => seen.has(`${source.object.id}>${cfg.object?.id}`) } },
    polygonBackends: { sight: { testCollision: () => false } }
  };
  game.combat = { id: "c1", started: true, scene: null, round: 1, turn: 0, combatants: scene.tokens.filter(t => t.id !== "owl").map(t => ({ id: `c-${t.id}`, tokenId: t.id })), // the owl is left out so the rows are the goblins only
    combatant: { id: "c-wiz", tokenId: "wiz" } };
  game.settings.get = (m, k) => ({ homebrew: true, familiarSight: "both" })[k];
  const ids = rows => rows.map(r => r.id);
  try {
    // Ray of Sickness needs no sight: the screen decides for a player.
    seen.add("wiz>gobB");
    const ray = { name: "Ray of Sickness", action: "Action", range: 60 };
    assert.deepEqual(ids(FSV.sightTargets(wiz, ray, { gm: false })), ["gobB"], "player: only what is on the screen");
    assert.deepEqual(ids(FSV.sightTargets(wiz, ray, { gm: true })).sort(), ["gobA", "gobB"], "gm: both goblins, as before");
    // Mind Sliver needs sight: gobA only through the owl.
    const sliver = { name: "Mind Sliver", action: "Action", range: 60 };
    seen.add("owl>gobA");
    const withVision = FSV.sightTargets(wiz, sliver, { gm: false });
    assert.deepEqual(ids(withVision).sort(), ["gobA", "gobB"], "owl vision on: the owl's row is listed");
    const rowA = withVision.find(r => r.id === "gobA");
    assert.equal(rowA.via, "familiar");
    assert.ok(rowA.line2.includes(FSC.FAMILIAR_LINE), "line 2 names the familiar's eyes");
    owl.sight.enabled = false;
    assert.deepEqual(ids(FSV.sightTargets(wiz, sliver, { gm: false })), ["gobB"], "owl vision off: the owl's row is hidden");
    assert.deepEqual(ids(FSV.sightTargets(wiz, sliver, { gm: true })).sort(), ["gobA", "gobB"], "the GM still sees it");
  } finally { Object.assign(globalThis, { canvas: saved.canvas }); globalThis.CONFIG.Canvas = saved.config; game.combat = saved.combat; game.user = saved.user; game.settings.get = saved.get; }
});

/* ---- B114 walk fixes (05 section 22) ---- */
const b114Spell = (name, { damage = false, range = 60 } = {}) => ({ id: name, name, type: "spell", system: { range: { value: range, units: "ft" }, target: {}, activities: [damage ? { type: "save", damage: { parts: [{}] } } : { type: "utility", damage: { parts: [] } }] } });
await test("B114 Attack With: weapons and damage spells only, no heal, buff or control", () => {
  const mace = { id: "Mace", name: "Mace", type: "weapon", system: { equipped: true, type: { value: "simpleM" }, range: { reach: 5, units: "ft" }, activities: [] } };
  const items = [mace, b114Spell("Sacred Flame", { damage: true }), b114Spell("Healing Word"), b114Spell("Bless", { range: 30 }), b114Spell("Command")];
  assert.deepEqual(GC.attackUses(items).map(u => u.name), ["Mace", "Sacred Flame"]);
  const uses = items.map(i => GC.useOf(i));
  assert.deepEqual(GC.usesForGoal(uses, "range").map(u => u.name), ["Sacred Flame"]);
  const touch = [b114Spell("Cure Wounds", { range: null }), b114Spell("Shocking Grasp", { damage: true, range: null })];
  for (const i of touch) i.system.range = { units: "touch" };
  assert.deepEqual(GC.usesForGoal(touch.map(i => GC.useOf(i)), "next").map(u => u.name), ["Shocking Grasp"]);
});
await test("B114 Attack Target side: hostile only; Protect keeps the friendly one only", () => {
  const others = [{ id: "friend", disposition: 1 }, { id: "foe", disposition: -1 }, { id: "neutral", disposition: 0 }];
  const keep = goal => GC.sideFilter(GC.targetSide(goal), 1, others).map(t => t.id);
  assert.deepEqual(keep("attack"), ["foe"]);
  assert.deepEqual(keep("next"), ["foe"]);
  assert.deepEqual(keep("range"), ["foe"]);
  assert.deepEqual(keep("protect"), ["friend"]);
});
await test("B114 Targets card side: Healing and Buff list you and allies, Spell damage, Debuff, Control enemies only", async () => {
  const FS = await import("../scripts/familiar-sight.mjs");
  assert.deepEqual(["healing", "buff", "spellDamage", "debuff", "control"].map(g => FS.sideOf(g)), ["ally", "ally", "enemy", "enemy", "enemy"]);
  const rows = (goal, spell = {}) => FS.sideRows(goal, { id: "me", disposition: 1, name: "Me" }, [{ id: "foe", disposition: -1 }, { id: "friend", disposition: 1 }], spell).map(r => r.id);
  assert.deepEqual(rows("healing"), ["me", "friend"]);
  assert.deepEqual(rows("buff", { otherOnly: true }), ["friend"], "another creature only: no You");
  assert.deepEqual(rows("debuff"), ["foe"]);
});
await test("B114 spells for another creature only are marked", () => {
  // Real pack values (knowledge/dnd5e-api.md, 2026-12-08): Warding Bond, Aura of Life, Healing Word (dnd5e.spells24).
  const actor = (name, type, text) => ({ type: "character", system: { attributes: {} }, statuses: new Set(), items: [{ id: name, name, type: "spell", system: { level: 1, prepared: 1, target: { affects: { type } }, description: { value: text }, range: { value: 30, units: "ft" }, activities: [] } }] });
  const other = (...a) => !!GT.summarise(actor(...a)).spells[0]?.otherOnly;
  assert.equal(other("Warding Bond", "willing", "<p>You touch another creature that is willing and create a mystic connection.</p>"), true);
  assert.equal(other("Aura of Life", "ally", ""), true);
  assert.equal(other("Healing Word", "creature", "<p>A creature of your choice that you can see within range regains Hit Points.</p>"), false);
});
await test("B114 AoE words: the first step is Which enemy must be hit", () => {
  assert.equal(GT.stepsFor("spellDamage", "aoe")[0].label, "Which enemy must be hit");
});
await test("B114 Retreat rows: one Disengage and one Dash, mapped to the old choice ids", () => {
  assert.deepEqual(GT.level2("retreat", { speeds: { walk: 30 } }).map(r => [r.label, r.line2]),
    [["Disengage", "Action: no Opportunity Attacks"], ["Dash", "Action: move your Speed again"]]);
  assert.equal(GT.retreatChoice({ disengage: true, dash: true }), "disengageDash");
  assert.equal(GT.retreatChoice({ dash: true }), "dash");
  assert.equal(GT.retreatChoice({ disengage: true }), "disengageMove");
  assert.equal(GT.retreatChoice({}), null);
});
await test("B114 fold: finished levels fold into one line, no step list, Next once", async () => {
  const P = await import("../scripts/panel.mjs");
  const summary = { speeds: { walk: 30 }, spells: [{ name: "Burning Hands", level: 1, tags: ["damage"], scopes: ["aoe"], range: 0, action: "Action", area: { type: "cone", size: 15, self: true } }], items: [], features: [] };
  const area = { step: "you", picks: { must: [], you: null, allies: null, avoid: [], safe: [], mustSel: [], allySel: [] }, ids: ["mustHit", "you", "allies", "spots"], creatures: [], allyRows: [], spots: [] };
  const html = P.goalCards(GT.goalById("spellDamage"), summary, { choice: "aoe", pick: { card: "Burning Hands" }, area });
  const text = html.replace(/<[^>]*>/g, "|");
  assert.ok(text.includes("Hurt enemies › Spell damage › AoE › Burning Hands"), text);
  assert.ok(!html.includes('data-fp="choice"') && !html.includes('data-fp="card"') && !html.includes("<ol"), html);
  assert.equal(text.split("Next: You").length - 1, 1, text);
  assert.ok(text.includes("Any enemy") && !text.includes("Must hit") && !text.includes("Skip"), text);
  const open = P.goalCards(GT.goalById("spellDamage"), summary, { choice: null, pick: { card: null } });
  assert.ok(open.includes('data-fp="choice"') && !open.includes("Next:"), `the open level 2 card is the next thing, no Next line: ${open}`);
});
await test("B114 heading: What do you want to do? once above the goals, GM and player, not while planning", async () => {
  const P = await import("../scripts/panel.mjs");
  const PL = await import("../scripts/planner.mjs");
  const { log } = await import("../scripts/diag.mjs");
  const lg = log();
  const saved = { guard: lg.guard, doc: globalThis.document, controlled: canvas.tokens, scene: canvas.scene.tokens, user: game.user };
  const errors = [];
  lg.guard = async (label, fn) => { try { return await fn(); } catch (err) { errors.push([label, err.message]); } };
  let html = "";
  const element = () => ({ style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, querySelector: () => ({ hidden: true, addEventListener() {}, setAttribute() {}, contains: () => false, querySelector: () => null }), querySelectorAll: () => [],
    append() {}, appendChild() {}, prepend() {}, addEventListener() {}, setAttribute() {}, remove() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }),
    set innerHTML(v) { if (v.includes("fp-main")) html = v; } });
  try {
    globalThis.document = { createElement: element, body: element(), getElementById: () => null };
    scene.tokens.length = 0; combat.combatants.length = 0;
    canvas.scene.tokens = scene.tokens; canvas.tokens = { controlled: [] };
    await P.renderPanel(); // drop the bar an earlier test left, so this one draws into its own element
    const pc = add(makeToken({ id: "pcAsk", x: 0, y: 0 }));
    pc.isOwner = true;
    canvas.scene.tokens = scene.tokens;
    canvas.tokens = { controlled: [{ document: pc }] };
    store.barHidden = null;
    for (const user of [saved.user, { id: "p1", name: "Player", isGM: false }]) {
      game.user = user; html = "";
      await P.renderPanel();
      assert.deepEqual(errors, []);
      assert.equal(html.split("What do you want to do?").length - 1, 1, `${user.name}: ${html.slice(0, 600)}`);
      assert.ok(html.indexOf("data-fp-ask") > -1 && html.indexOf("data-fp-ask") < html.indexOf('data-row="g-hurt"'), `${user.name}: heading above the goals`);
    }
    game.user = saved.user; html = "";
    // The planner draws on the map: a stand-in whose every drawing call does nothing.
    const noop = () => new Proxy(function () {}, { set: () => true, get: (o, k) => (k === Symbol.toPrimitive ? () => 0 : k === "then" ? undefined : k === "children" ? [] : noop()), apply: () => noop(), construct: () => noop() });
    Object.assign(canvas, { app: { view: noop() }, interface: noop(), stage: noop() });
    globalThis.PIXI = noop();
    window.removeEventListener ??= () => {};
    Object.assign(globalThis.document, { addEventListener() {}, removeEventListener() {} });
    PL.startPlanning(pc, () => {});
    await P.renderPanel();
    assert.ok(html.includes('data-fp="apply"'), "planning bar drawn");
    assert.ok(!html.includes("What do you want to do?"), "no heading while planning");
    await PL.stopPlanning(false);
  } finally { delete globalThis.PIXI; delete canvas.app; delete canvas.interface; delete canvas.stage; lg.guard = saved.guard; globalThis.document = saved.doc; canvas.tokens = saved.controlled; canvas.scene.tokens = saved.scene; game.user = saved.user; }
});

/* ---- 05b 18.11 Most used row (B71) ---- */
const rankUses = { spellDamage: 9, healing: 7, movement: 6, dodge: 4, retreat: 3, attack: 2 };
const rankShown = ["attack", "spellDamage", "healing", "retreat", "dodge", "movement"];
await test("18.11 ranking: the 4 most used goals, most used first", () => {
  assert.deepEqual(GT.mostUsedIds(rankUses, rankShown), ["spellDamage", "healing", "movement", "dodge"]);
});
await test("18.11 tie: the goal earlier in the 18.1 order wins", () => {
  assert.deepEqual(GT.mostUsedIds({ dodge: 4, retreat: 4, attack: 4, healing: 4, movement: 4 }, [...rankShown].reverse()), ["attack", "healing", "retreat", "dodge"]);
});
await test("18.11 a goal not shown now is skipped and the next one fills its place", () => {
  assert.deepEqual(GT.mostUsedIds(rankUses, rankShown.filter(id => id !== "healing")), ["spellDamage", "movement", "dodge", "retreat"]);
});
await test("18.11 the row grows one goal at a time", () => {
  assert.deepEqual(GT.mostUsedIds({ spellDamage: 1 }, rankShown), ["spellDamage"]);
  assert.deepEqual(GT.mostUsedIds({}, rankShown), []);
});
const usedCleric = () => mk({ spells: [spellOf("Fire Bolt", 0), spellOf("Cure Wounds", 1, { tags: ["healing"] })] });
await test("18.11 a Most used goal moves there, never twice; its row is first on the bar", () => {
  const tree = GT.withMostUsed(GT.goalTree(usedCleric()), ["spellDamage", "healing", "movement", "dodge"]);
  assert.deepEqual([tree.groups[0].id, tree.groups[0].label, tree.groups[0].goals.map(g => g.id)], ["used", "Most used", ["spellDamage", "healing", "movement", "dodge"]]);
  const all = allGoals(tree).map(g => g.id);
  assert.equal(all.length, new Set(all).size, `no goal twice: ${all}`);
  assert.equal(all.length, allGoals(GT.goalTree(usedCleric())).length, `no goal lost: ${all}`);
  assert.ok(!ids(tree, "help").includes("healing"), "help has no healing");
  assert.equal(groupOf(tree, "somewhere"), undefined, "an empty group is left out");
  const bar = L.layoutBar(GT.goalItems(tree), { gm: false, planning: false });
  assert.deepEqual([bar.rows[0].id, bar.rows[0].label], ["g-used", "Most used"]);
});
await test("18.11 no uses, no row: the tree is goalTree's", () => {
  assert.deepEqual(GT.withMostUsed(GT.goalTree(usedCleric()), []), GT.goalTree(usedCleric()));
});
const MU = await import("../scripts/most-used.mjs").catch(() => ({}));
const usedActor = (owned, start = {}) => {
  const f = structuredClone(start);
  return { hasPlayerOwner: owned, f, getFlag: (_m, k) => f[k], setFlag: async (_m, k, v) => { f[k] = v && typeof v === "object" && !Array.isArray(v) ? { ...f[k], ...v } : v; } };
};
await test("18.11 the bar's tree: a player character gets the row, a goblin keeps the 18.1 order", () => {
  const flags = { goalUses: { attack: 5 }, mostUsed: ["attack"] };
  assert.equal(MU.barTree(usedActor(true, flags), mk()).groups[0].id, "used");
  assert.deepEqual(MU.barTree(usedActor(false, flags), mk()), GT.goalTree(mk()));
});
await test("18.11 a use counts once per goal per turn, player characters only", async () => {
  const fight = { id: "c", round: 1, started: true, combatant: { id: "a" } };
  const pc = usedActor(true);
  await MU.countUse(pc, "retreat", fight);
  await MU.countUse(pc, "retreat", fight);
  await MU.countUse(pc, "dodge", fight);
  assert.deepEqual(pc.f.goalUses, { retreat: 1, dodge: 1 });
  await MU.countUse(pc, "retreat", { ...fight, round: 2 });
  assert.equal(pc.f.goalUses.retreat, 2, "a new turn counts again");
  await MU.countUse(pc, "retreat", null);
  assert.equal(pc.f.goalUses.retreat, 3, "outside combat each Apply counts");
  const npc = usedActor(false);
  await MU.countUse(npc, "attack", fight);
  assert.deepEqual(npc.f, {});
});
await test("18.11 the row is a snapshot: taken when the bar opens outside combat, not mid-combat", async () => {
  const actor = usedActor(true, { goalUses: { dodge: 4, retreat: 5 }, mostUsed: ["dodge"] });
  const token = { id: "t1", actor, isOwner: true };
  const fight = { started: true, combatants: [{ tokenId: "t1" }] };
  await MU.barOpened(token, mk(), fight);
  assert.deepEqual(actor.f.mostUsed, ["dodge"], "in the combat: the turn start takes it");
  await MU.barOpened({ ...token, isOwner: false }, mk(), null);
  assert.deepEqual(actor.f.mostUsed, ["dodge"], "not the owner: nothing written");
  await MU.barOpened(token, mk(), null);
  assert.deepEqual(actor.f.mostUsed, ["retreat", "dodge"]);
});

// ---- B69 Ready any action (05 section 23) ----
const readyFighter = (o = {}) => ({ canReady: true, spells: [], items: [{ name: "Longsword", kind: "weapon" }], ...o });
await test("B69 When shown: the steps end with When, then The path; rows are Now (picked) and Ready", () => {
  const labels = GT.stepsFor("attack", "single", { name: "Longsword" }, readyFighter()).map(s => s.label);
  assert.deepEqual(labels.slice(-2), ["When", "The path"], labels.join(" | "));
  assert.deepEqual(GT.whenRows().map(r => r.label), ["Now", "Ready"]);
  assert.deepEqual(GT.whenRows().map(r => r.line2), ["your Action this turn", "your Reaction when the trigger happens"]);
  assert.equal(GT.whenRows()[0].id, GT.WHEN_DEFAULT);
});
await test("B69 When not shown: Reaction used, Bonus Action attack, Healing Word, Dodge, Arms of Hadar", () => {
  const ids = (...a) => GT.stepsFor(...a).map(s => s.id);
  const now = { combat: true, ownTurn: true, reactionUsed: null, cantReact: null };
  assert.equal(GT.canReadyNow(now), true);
  assert.equal(GT.canReadyNow({ ...now, reactionUsed: "Shield" }), false);
  assert.equal(GT.canReadyNow({ ...now, cantReact: "Arms of Hadar" }), false);
  assert.equal(GT.canReadyNow({ ...now, combat: false }), false);
  assert.equal(GT.canReadyNow({ ...now, ownTurn: false }), false);
  assert.ok(ids("attack", "single", null, readyFighter()).includes("when"), "control: it is there when allowed");
  assert.ok(!ids("attack", "single", null, readyFighter({ canReady: false })).includes("when"));
  assert.ok(!ids("baAttack", "Shortsword", null, readyFighter()).includes("when"));
  assert.ok(!ids("healing", "single", { name: "Healing Word", action: "Bonus Action" }, readyFighter()).includes("when"));
  assert.ok(!ids("dodge", null, null, readyFighter()).includes("when"));
  for (const g of ["retreat", "sneakAway", "hazard", "escape", "standUp", "mount", "dismount", "hide", "cover"]) assert.ok(!ids(g, null, null, readyFighter()).includes("when"), g);
  assert.deepEqual(ids("movement", "walk", null, readyFighter()), ["how", "when", "path", "rest"]);
  assert.deepEqual(ids("control", "single", { name: "Hold Person", action: "Action" }, readyFighter()), ["targets", "range", "movement", "when", "rest"]);
});
await test("B69 Ready on a spell: it is held with Concentration, and the old Concentration ends", () => {
  assert.deepEqual(GT.readyWarnings("Hold Person", { concentratingOn: "Bless" }),
    ["Ready holds Hold Person with Concentration until your next turn", "Bless will end"]);
  assert.deepEqual(GT.readyWarnings("Hold Person", { concentratingOn: null }), ["Ready holds Hold Person with Concentration until your next turn"]);
});
await test("B69 ready flag: from the picks, and a 0.16.0 flag reads as a move", async () => {
  const R = await import("../scripts/ready-core.mjs");
  const made = R.readyFrom({ goal: "attack", choice: "single", weapon: "Longsword", use: "Item.x", trigger: { type: "reach" } });
  assert.deepEqual({ kind: made.kind, goal: made.goal, label: made.label, use: made.use, trigger: made.trigger },
    { kind: "action", goal: "attack", label: "Longsword attack", use: "Item.x", trigger: { type: "reach" } });
  assert.equal(R.readyFrom({ goal: "control", card: "Hold Person", trigger: { type: "reach" } }).label, "Hold Person");
  assert.equal(R.readyFrom({ goal: "movement", trigger: { type: "reach" } }).label, "move");
  assert.equal(R.readyFrom({ goal: "movement", trigger: { type: "reach" } }).kind, "move");
  assert.equal(R.readyFrom({ goal: "help", choice: "check", trigger: { type: "text", text: "the door opens" } }).label, "Help");
  const a = { x: 1, y: 2 };
  const old = R.normalizeReady({ waypoints: [a], trigger: "door" });
  assert.deepEqual({ kind: old.kind, waypoints: old.waypoints, trigger: old.trigger }, { kind: "move", waypoints: [a], trigger: { type: "text", text: "door" } });
  assert.equal(R.normalizeReady(null), null);
});
await test("B69 enters reach: the first square inside; a teleport's landing; not an ally; not unseen", async () => {
  const R = await import("../scripts/ready-core.mjs");
  const readier = { id: "r", x: 0 };
  const inReach = (step, h) => Math.abs(step.x - h.x) <= 5;
  const walk = [20, 15, 10, 5].map(x => ({ x }));
  const at = (steps, o = {}) => [...R.readyStops(steps, [readier], { inReach, hostile: () => true, sees: () => true, end: steps.length - 1, ...o }).keys()];
  assert.deepEqual(at(walk), [3]);
  assert.deepEqual(at([{ x: 60 }, { x: 5, action: "blink" }]), [1]);
  assert.deepEqual(at(walk, { hostile: () => false }), []);
  assert.deepEqual(at(walk, { sees: () => false }), []);
});

await test("B69 AoE: the When card waits for the picked spot, so the AoE steps keep the bar short", () => {
  assert.equal(GT.whenOpen(null), true, "not an AoE");
  assert.equal(GT.whenOpen({ step: "allies", picks: { spot: null } }), false);
  assert.equal(GT.whenOpen({ step: "spots", picks: { spot: null } }), false);
  assert.equal(GT.whenOpen({ step: "spots", picks: { spot: 0 } }), true);
});

await test("FP-2: bar redraws in one burst share one draw; FP-8: self-test code is not imported at load; FP-9: render guards don't toast", async () => {
  const P = await import("../scripts/panel.mjs");
  const a = P.renderPanel(), b = P.renderPanel(), c = P.renderPanel();
  assert.ok(a === b && b === c, "one pending draw for three calls");
  await a;
  assert.notEqual(P.renderPanel(), a, "a later call schedules a new draw");
  const fs = await import("node:fs");
  const main = fs.readFileSync(new URL("../scripts/main.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(main, /^import .* from "\.\/(selftest|scenarios)\.mjs";$/m, "no static import of the self-test or scenarios");
  const panel = fs.readFileSync(new URL("../scripts/panel.mjs", import.meta.url), "utf8");
  assert.match(panel, /const drawPanel = \(\) => log\(\)\.guard\("panel"[\s\S]*?\n\}, \{ notify: false \}\);/, "bar draw: no toast");
  const cards = fs.readFileSync(new URL("../scripts/cards.mjs", import.meta.url), "utf8");
  assert.match(cards, /guard\("renderCard"[\s\S]*?\}, \{ notify: false \}\)\);/, "card render: no toast");
});

console.log(`\n${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
