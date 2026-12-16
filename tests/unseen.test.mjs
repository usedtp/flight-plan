// B67 30D: can't see it now (05f 30.12). Run: node --test --test-reporter=spec tests/unseen.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

const U = await import("../scripts/unseen-core.mjs");

// Description text as the PHB 2024 prints it (rulebooks/phb-2024.txt): Hold Person, Vicious Mockery (line 14329), Fire Bolt.
const TEXT = {
  "Hold Person": "Choose a Humanoid that you can see within range. The target must succeed on a Wisdom saving throw or have the Paralyzed condition for the duration.",
  "Vicious Mockery": "You unleash a string of insults laced with subtle enchantments at one creature you can see or hear within range. The target must succeed on a Wisdom saving throw or take 1d6 Psychic damage.",
  "Fire Bolt": "You hurl a mote of fire at a creature or an object within range. Make a ranged spell attack against the target. On a hit, the target takes 1d10 Fire damage.",
  "Longsword": ""
};

test("30.12 what a use needs of its target: see, hear, or nothing", () => {
  assert.equal(U.sightNeed(TEXT["Hold Person"]), "see");
  assert.equal(U.sightNeed(TEXT["Vicious Mockery"]), "hear", "see or hear is hearing, not sight");
  assert.equal(U.sightNeed(TEXT["Fire Bolt"]), "none");
  assert.equal(U.sightNeed(TEXT.Longsword), "none");
});

test("30.12 unseen goals: weapons, attack spells and heard spells as Single target, areas as AoE; sight spells and Multiple target never", () => {
  const uses = [
    { id: "sword", name: "Longsword", scope: "single", need: "none" },
    { id: "bolt", name: "Fire Bolt", scope: "single", need: "none" },
    { id: "hold", name: "Hold Person", scope: "single", need: "see" },
    { id: "ball", name: "Fireball", scope: "area", need: "none" },
    { id: "mock", name: "Vicious Mockery", scope: "single", need: "hear" },
    { id: "bless", name: "Magic Missile", scope: "multiple", need: "none" }
  ];
  assert.deepEqual(U.unseenChoices(uses, { heard: true }), { single: ["sword", "bolt", "mock"], aoe: ["ball"] });
  assert.deepEqual(U.unseenChoices(uses, { heard: false }), { single: ["sword", "bolt"], aoe: ["ball"] }, "not heard: no Vicious Mockery");
  assert.ok(U.HEAR_SPELLS.includes("Vicious Mockery"));
});

test("30.12 hearing rule: hidden right now or Silence blocks it; magic Invisibility does not; the GM rule always offers", () => {
  assert.equal(U.hearOk({ statuses: ["hiding"] }), false, "hidden (Hide action)");
  assert.equal(U.hearOk({ statuses: ["invisible"] }), true, "magically Invisible still makes noise");
  assert.equal(U.hearOk({ statuses: [] }), true);
  assert.equal(U.hearOk({ statuses: [], inSilence: true }), false, "Silence");
  assert.equal(U.hearOk({ statuses: ["hiding"], rule: "gm" }), true, "gm: offered, the GM is asked on Apply");
  assert.equal(U.hearOk({ statuses: [], inSilence: true, rule: "gm" }), true);
});

test("30.12 resolve a square: Hit only on the right square with a high enough roll; the player sees Hit or Miss only", () => {
  const goblin = { tokenId: "g", name: "Test Goblin", ac: 15, spaces: ["5,5"] };
  const right = U.resolveUnseen({ guess: "5,5", occupants: [goblin], total: 17, natural: 14 });
  assert.deepEqual([right.hit, right.tokenId, right.player], [true, "g", "Hit"]);
  assert.equal(right.gm, "Test Goblin was on that square: Hit (AC 15, roll 17)");
  const low = U.resolveUnseen({ guess: "5,5", occupants: [goblin], total: 12, natural: 9 });
  assert.deepEqual([low.hit, low.player, low.gm], [false, "Miss", "Test Goblin was on that square: Miss (AC 15, roll 12)"]);
  const empty = U.resolveUnseen({ guess: "6,5", occupants: [goblin], total: 25, natural: 20 });
  assert.deepEqual([empty.hit, empty.tokenId, empty.player, empty.gm], [false, null, "Miss", "Nothing on that square: shown as Miss"]);
  assert.ok(!/nothing|empty/i.test(empty.player), "the player never learns the square was empty");
  const one = U.resolveUnseen({ guess: "5,5", occupants: [goblin], total: 20, natural: 1 });
  assert.equal(one.player, "Miss", "natural 1");
  const twenty = U.resolveUnseen({ guess: "5,5", occupants: [goblin], total: 10, natural: 20 });
  assert.equal(twenty.player, "Hit", "natural 20");
  const ogre = { tokenId: "o", name: "Test Ogre", ac: 11, spaces: ["5,5", "6,5", "5,6", "6,6"] };
  assert.deepEqual([U.resolveUnseen({ guess: "6,6", occupants: [ogre], total: 20, natural: 15 }).tokenId], ["o"], "any square of a Large creature");
});

test("30.12 Disadvantage is always added and kept beside any Advantage (dnd5e then rolls one d20)", () => {
  assert.deepEqual(U.unseenRollConfig({ advantage: true }), { advantage: true, disadvantage: true }, "Reckless Attack and unseen");
  assert.deepEqual(U.unseenRollConfig({}), { disadvantage: true });
  const config = { advantage: false, rolls: [{ parts: ["@mod"] }] };
  assert.equal(U.unseenRollConfig(config).rolls, config.rolls, "the rest of the config is kept");
});

test("30.12 the bar line says who and how long ago", () => {
  assert.equal(U.unseenLine({ name: "Test Goblin", round: 3, lastRound: 3 }), "Test Goblin: can't see it now · last seen this round");
  assert.equal(U.unseenLine({ name: "Test Goblin", round: 4, lastRound: 2 }), "Test Goblin: can't see it now · last seen 2 rounds ago");
  assert.equal(U.unseenLine({ name: "Test Goblin", round: 3, lastRound: 2 }), "Test Goblin: can't see it now · last seen 1 round ago");
});

// Found by hand on the build (2026-12-16): the With list offered Vicious Mockery as something to aim at a square.
test("30.12 the With row keeps only weapons and attack spells that can be aimed at a square", async () => {
  const { goalState } = await import("../scripts/planner-view.mjs");
  const { setSession } = await import("../scripts/planner-state.mjs");
  globalThis.game ??= { user: { isGM: false, targets: new Set() } };
  const spell = (id, name, text, kind) => ({ id, name, type: "spell", system: { level: 0, range: { value: 60, units: "ft" },
    description: { value: text }, activities: [{ type: kind, damage: { parts: [{}] } }] } });
  const items = [
    { id: "sword", name: "Longsword", type: "weapon", system: { equipped: true, type: { value: "martialM" }, range: { reach: 5, units: "ft" }, description: { value: "" }, activities: [{ type: "attack" }] } },
    spell("bolt", "Fire Bolt", TEXT["Fire Bolt"], "attack"), spell("mock", "Vicious Mockery", TEXT["Vicious Mockery"], "save")];
  items.get = id => items.find(i => i.id === id);
  const tokenDoc = { id: "f", actor: { type: "character", items }, parent: { tokens: new Map() } };
  const open = unseen => { setSession({ tokenDoc, goal: "attack", choice: null, pick: { use: null }, unseen, legs: [{ waypoints: [] }], when: "now" });
    try { return goalState().uses.map(u => u.id); } finally { setSession(null); } };
  assert.ok(open(null).includes("mock"), "seen: the usual list has Vicious Mockery");
  assert.deepEqual(open({ target: "g", guess: "2,5" }), ["sword", "bolt"]);
});

test("30.12 no next-step line once the weapon is picked for a creature you can't see", async () => {
  globalThis.foundry ??= { utils: { escapeHTML: s => s } };
  const { goalCards } = await import("../scripts/panel-cards.mjs");
  const { goalById } = await import("../scripts/goal-tree.mjs");
  const state = { id: "attack", choice: null, pick: { use: "sword" }, unseen: { kind: "square", guess: "2,5" } };
  const html = goalCards(goalById("attack"), null, state);
  assert.ok(html.includes('data-fp="guess">2,5<'), html);
  assert.ok(!html.includes("Next:"), html);
  assert.ok(goalCards(goalById("attack"), null, { ...state, pick: {} }).includes("Next:"), "nothing picked yet: the next step is still said");
});
