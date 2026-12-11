// Companions (0.17.0). Run: node tests/companions.mjs
import assert from "node:assert/strict";
import { escapeHTML } from "./support/foundry.mjs";
import "./support/logger.mjs";
let pass = 0, failN = 0;
const test = async (name, fn) => { try { await fn(); pass++; console.log("ok  ", name); } catch (e) { failN++; console.log("FAIL", name, "\n   ", e.stack); } };

const errors = [], records = [], settings = new Map();
const logger = { error: (m, e) => errors.push([m, e?.message]), warn() {}, info() {}, debug() {},
  guard: async (label, fn) => { try { return await fn(); } catch (err) { errors.push([label, err.message]); } } };
globalThis.foundry = { utils: { escapeHTML, randomID: () => "x" } };
globalThis.ui = { notifications: { warn() {}, info() {} } };
globalThis.Hooks = { on() {}, once() {} };
globalThis.canvas = { scene: { id: "s1" } };
globalThis.CONFIG = {};
globalThis.game = {
  user: { id: "gm", isGM: true, isActiveGM: true }, users: [], messages: new Map(),
  modules: { get: id => (id === "usedtp-logger" ? { api: { register: () => logger } } : null) },
  settings: { get: (m, k) => settings.get(k) }
};

const core = await import("../scripts/companion-core.mjs");
const { isTurnOf } = await import("../scripts/tokens.mjs");
const { isSkipped, skipEntry, turnGroup, placeCompanions } = await import("../scripts/companions.mjs");

function creature(id, companion = null) {
  const flags = { companion };
  const actor = { uuid: `Actor.${id}`, statuses: new Set(), system: { attributes: { hp: { value: 5 } } }, getFlag: (m, k) => flags[k] };
  return { id: `t-${id}`, uuid: `Token.${id}`, name: id, actor, isOwner: true, parent: { id: "s1" } };
}
const mate = (id, type, owner = "Actor.hero") => creature(id, { type, owner });

function fight(tokens, initiative) {
  const combatants = tokens.map((t, i) => ({ id: `c-${t.name}`, tokenId: t.id, token: t, initiative: initiative[i] }));
  const combat = {
    id: "k", started: true, scene: null, round: 1, turn: 0, combatants, moves: [],
    get turns() { return [...combatants].sort((a, b) => b.initiative - a.initiative); },
    get combatant() { return this.turns[this.turn]; },
    nextTurn: async () => { combat.moves.push("next"); combat.turn++; },
    previousTurn: async () => { combat.moves.push("previous"); combat.turn--; },
    updateEmbeddedDocuments: async (type, updates) => { for (const u of updates) combatants.find(c => c.id === u._id).initiative = u.initiative; },
    update: async c => Object.assign(combat, c)
  };
  game.combat = combat;
  return combat;
}

await test("a beast moves on its owner's turn; a familiar on its own", () => {
  const hero = creature("hero"), wolf = mate("wolf", "beast"), cat = mate("cat", "familiar");
  const combat = fight([hero, wolf, cat], [15, 14.99, 3]);
  assert.equal(isTurnOf(hero), true);
  assert.equal(isTurnOf(wolf), true);
  assert.equal(isTurnOf(cat), false);
  assert.deepEqual(turnGroup(combat, combat.combatant).map(t => t.name), ["hero", "wolf"]);
  combat.turn = 2;
  assert.equal(isTurnOf(cat), true);
  assert.equal(isTurnOf(wolf), false);
});

await test("the beast's own entry is passed over, forwards and backwards", async () => {
  const hero = creature("hero"), wolf = mate("wolf", "beast"), orc = creature("orc");
  const combat = fight([hero, wolf, orc], [15, 14.99, 3]);
  combat.turn = 1;
  assert.equal(isSkipped(combat, combat.combatant), true);
  assert.deepEqual(turnGroup(combat, combat.combatant), []);
  assert.equal(await skipEntry(combat, { round: 1, turn: 0 }, { round: 1, turn: 1 }), true);
  assert.equal(combat.combatant.token.name, "orc");
  combat.turn = 1;
  await skipEntry(combat, { round: 1, turn: 2 }, { round: 1, turn: 1 });
  assert.equal(combat.combatant.token.name, "hero");
  assert.deepEqual(combat.moves, ["next", "previous"]);
});

await test("an Incapacitated owner: not passed over, the GM runs it", () => {
  const hero = creature("hero"), wolf = mate("wolf", "beast");
  const combat = fight([hero, wolf], [15, 14.99]);
  hero.actor.statuses.add("unconscious");
  assert.equal(core.movesWith(combat, wolf), null);
  assert.equal(core.gmRuns(combat, wolf), true);
  combat.turn = 1;
  assert.equal(isSkipped(combat, combat.combatant), false);
  assert.equal(isTurnOf(wolf), true);
});

await test("only a familiar can't attack, and the setting turns companions off", () => {
  const cat = mate("cat", "familiar"), wolf = mate("wolf", "beast");
  assert.equal(core.cantAttack(cat), true);
  assert.equal(core.cantAttack(wolf), false);
  settings.set("companions", false);
  assert.equal(core.cantAttack(cat), false);
  assert.equal(core.companionInfo(wolf), null);
  settings.delete("companions");
});

await test("two creatures marked as each other's companion are never both passed over", () => {
  const a = mate("a", "with", "Actor.b"), b = mate("b", "with", "Actor.a");
  const combat = fight([a, b], [10, 9]);
  assert.equal(core.movesWith(combat, a), null);
  assert.equal(core.movesWith(combat, b), null);
});

await test("Initiative: right after the owner, familiars keep their own, the turn stays put", async () => {
  const orc = creature("orc"), hero = creature("hero"), wolf = mate("wolf", "beast"), imp = mate("imp", "summon"), cat = mate("cat", "familiar");
  const combat = fight([orc, hero, wolf, imp, cat], [12, 15, 20, 1, 8]);
  combat.turn = 1; // the hero
  assert.equal(combat.combatant.token.name, "hero");
  await placeCompanions(combat);
  assert.deepEqual(combat.turns.map(c => c.token.name), ["hero", "wolf", "imp", "orc", "cat"]);
  assert.equal(combat.combatant.token.name, "hero");
  assert.deepEqual(core.placements(combat), []);
});

// ---------- 05d section 21.3: the GM warning when a familiar's vision is off (B111) ----------
await test("21 GM warning: marking a familiar with vision off warns; vision on or the rule off does not", async () => {
  const warns = [];
  const savedWarn = ui.notifications.warn; ui.notifications.warn = m => warns.push(m);
  const mods = await import("../scripts/companions.mjs");
  const hero = creature("hero"), owl = creature("owl");
  owl.testUserPermission = () => true;
  owl.sight = { enabled: false };
  const flagStore = {};
  owl.actor.setFlag = async (m, k, v) => { flagStore[k] = v; }; owl.actor.unsetFlag = async () => {};
  globalThis.fromUuid = async () => hero.actor;
  fight([hero, owl], [15, 3]);
  try {
    settings.set("homebrew", true); settings.set("familiarSight", "both");
    await mods.setCompanion(owl, hero.actor.uuid, "familiar");
    assert.equal(warns.filter(w => w.includes("turn on vision for owl")).length, 1, "vision off: one warning naming the owl");
    warns.length = 0; owl.sight.enabled = true;
    await mods.setCompanion(owl, hero.actor.uuid, "familiar");
    assert.equal(warns.filter(w => w.includes("turn on vision for")).length, 0, "vision on: none");
    owl.sight.enabled = false; settings.set("familiarSight", "off");
    await mods.setCompanion(owl, hero.actor.uuid, "familiar");
    assert.equal(warns.filter(w => w.includes("turn on vision for")).length, 0, "rule off: none");
  } finally { ui.notifications.warn = savedWarn; }
});

await test("21 GM warning on ready: the active GM gets one warning naming only the familiars with vision off", async () => {
  const warns = [];
  const savedWarn = ui.notifications.warn; ui.notifications.warn = m => warns.push(m);
  const { checkFamiliarVision } = await import("../scripts/companions.mjs");
  const hero = creature("hero"), a = mate("owlA", "familiar", hero.actor.uuid), b = mate("owlB", "familiar", hero.actor.uuid), rat = mate("rat", "beast", hero.actor.uuid);
  a.sight = { enabled: false }; b.sight = { enabled: true }; rat.sight = { enabled: false };
  const scene = { id: "s1", tokens: [hero, a, b, rat] };
  const was = game.scenes; game.scenes = { active: scene };
  try {
    settings.set("homebrew", true); settings.set("familiarSight", "both");
    game.user.isActiveGM = true;
    checkFamiliarVision();
    assert.equal(warns.length, 1, "one warning");
    assert.ok(warns[0].includes("turn on vision for owlA") && !warns[0].includes("owlB") && !warns[0].includes("rat"), warns[0]);
    warns.length = 0; game.user.isActiveGM = false;
    checkFamiliarVision();
    assert.equal(warns.length, 0, "not the active GM: none");
  } finally { game.user.isActiveGM = true; game.scenes = was; ui.notifications.warn = savedWarn; }
});

await test("no errors reached the logger", () => assert.deepEqual(errors, []));

console.log(`\n${pass} passed, ${failN} failed`);
process.exit(failN ? 1 : 0);
