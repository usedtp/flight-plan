// B43 release 2 (05e 28.2): teleports, swaps, gone and back, limits, extra moves, bar cards. Run: node --test tests/b43-release2.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

// Pure rules only: nothing from Foundry is needed.
const TC = await import("../scripts/teleport-core.mjs");
const BT = await import("../scripts/block-traits.mjs");
const MT = await import("../scripts/movement-traits.mjs");
const SC = await import("../scripts/spell-core.mjs");
const G = await import("../scripts/geometry.mjs");
const EF = await import("../scripts/effects.mjs");
const B = await import("../scripts/book-moves-core.mjs");

const row = id => TC.TELEPORTS.find(t => t.id === id);
const feat = (name, description = "") => ({ name, type: "feat", description });

await test("N1 the new teleport rows are listed from their items", () => {
  const list = TC.listTeleports({ name: "Wizard", items: ["Portal Jumper", "Mapping Magic", "Boots of the Winding Path", "Bloodthirst"].map(n => feat(n)) });
  assert.deepEqual(list.map(t => t.id), ["portal-jumper", "portal-jump", "winding-path", "bloodthirst"]);
  assert.deepEqual([row("portal-jumper").range, row("portal-jumper").cost, row("portal-jumper").oncePerTurn], [15, 15, true]);
  assert.deepEqual([row("djinnis-escape").range, row("inspired-eclipse").range, row("benign-transposition").range], [30, 30, 30]);
});

await test("N1 teleport costs: Portal Jumper 15 ft, Portal Jump half Speed, refused without movement, once a turn", () => {
  assert.equal(TC.teleportCostFeet(row("portal-jump"), 30), 15);
  assert.equal(TC.teleportCostFeet(row("portal-jumper"), 30), 15);
  assert.equal(TC.teleportCostFeet(row("clouds-jaunt"), 30), 0);
  assert.equal(TC.costRefusal(row("portal-jumper"), { speed: 30, left: 30, usedTurn: false }), null);
  assert.match(TC.costRefusal(row("portal-jumper"), { speed: 30, left: 10, usedTurn: false }), /15 ft/);
  assert.match(TC.costRefusal(row("portal-jumper"), { speed: 30, left: 30, usedTurn: true }), /once per turn/i);
  assert.match(TC.costRefusal(row("portal-jumper"), { speed: 0, left: 0, usedTurn: false }), /Speed 0/);
});

await test("N1 Winding Path lands only on a square of this turn; Portal Jump may land by a map holder", () => {
  assert.match(TC.placeRefusal(row("winding-path"), { feet: 10, visited: false }), /this turn/);
  assert.equal(TC.placeRefusal(row("winding-path"), { feet: 10, visited: true }), null);
  assert.equal(TC.placeRefusal(row("portal-jump"), { feet: 25, holderNear: true }), null);
  assert.match(TC.placeRefusal(row("portal-jump"), { feet: 25, holderNear: false }), /10 ft/);
  assert.match(TC.placeRefusal(row("bloodthirst"), { feet: 10, besideNear: false }), /within 5 ft/);
  assert.equal(TC.placeRefusal(row("bloodthirst"), { feet: 10, besideNear: true }), null);
});

await test("N2 Bloodthirst is offered only when an enemy becomes Bloodied, in range, with a Reaction and a use", () => {
  const base = { before: 20, after: 9, max: 20, feet: 25, sees: true, hostile: true, reactionUsed: false, uses: 2 };
  assert.equal(B.bloodthirstOffer(base), true);
  assert.equal(B.bloodthirstOffer({ ...base, after: 0 }), false);
  assert.equal(B.bloodthirstOffer({ ...base, feet: 35 }), false);
  assert.equal(B.bloodthirstOffer({ ...base, after: 11 }), false);
  assert.equal(B.bloodthirstOffer({ ...base, before: 9, after: 8 }), true);
  assert.equal(B.bloodthirstOffer({ ...base, before: 9, after: 9 }), false);
  assert.equal(B.bloodthirstOffer({ ...base, reactionUsed: true }), false);
  assert.equal(B.bloodthirstOffer({ ...base, uses: 0 }), false);
  assert.equal(B.bloodthirstOffer({ ...base, sees: false }), false);
});

await test("N3 an antimagic area blocks a teleport into or out of it", () => {
  assert.equal(TC.regionBlock([{ name: "Antimagic Field", antimagic: true, from: false, to: true }]), "Antimagic Field");
  assert.equal(TC.regionBlock([{ name: "Antimagic Field", antimagic: true, from: true, to: false }]), "Antimagic Field");
  assert.equal(TC.regionBlock([{ name: "Antimagic Field", antimagic: true, from: false, to: false }]), null);
  assert.equal(TC.regionBlock([{ name: "Grease", from: true, to: true }]), null);
});

await test("N4 gone until a turn start, an effect ending, or a turn end", () => {
  const prior = { combatantId: "a", round: 2 };
  const current = { combatantId: "b", round: 2 };
  const turnStart = { until: { at: "turnStart", combatantId: "b", round: 2 } };
  assert.equal(B.goneDue(turnStart, { prior, current }), true);
  assert.equal(B.goneDue(turnStart, { prior, current: { combatantId: "c", round: 2 } }), false);
  assert.equal(B.goneDue({ until: { at: "turnStart", combatantId: "b", round: 3 } }, { prior, current }), false);
  const fx = { until: { at: "effectEnds", effect: "Actor.x.ActiveEffect.y" } };
  assert.equal(B.goneDue(fx, { effect: "Actor.x.ActiveEffect.y" }), true);
  assert.equal(B.goneDue(fx, { effect: "Actor.x.ActiveEffect.z" }), false);
  assert.equal(B.goneDue(fx, { prior, current }), false);
  const end = { until: { combatantId: "a", round: 2 } };
  assert.equal(B.goneDue(end, { prior, current }), true);
  assert.equal(B.goneDue({ until: { combatantId: "a", round: 3 } }, { prior, current }), false);
});

await test("N4 a return lands within the given distance on a free square", () => {
  const from = { x: 500, y: 500 };
  const squares = s => Math.max(Math.abs(s.x - 500), Math.abs(s.y - 500)) / 100;
  const free = s => squares(s) >= 3;
  assert.deepEqual(TC.returnSpot(from, free, 100, 2), from);
  assert.equal(squares(TC.returnSpot(from, free, 100, 3)), 3);
});

await test("N5 Blink: 4 to 6 goes, 1 to 3 stays", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(B.blinkGoes), [false, false, false, true, true, true]);
});

await test("N6 Hampered refuses Dash, a Rimed Hunter's Mark refuses Disengage", () => {
  assert.match(B.dashRefusal(["Hampered"]), /Uncertain Footing: can't take the Dash action/);
  assert.equal(B.dashRefusal(["Blessed"]), null);
  assert.match(B.disengageRefusal(["Rimed Hunter's Mark"]), /Hunter's Rime: can't Disengage/);
  assert.equal(B.disengageRefusal(["Blessed"]), null);
});

await test("N6 stand-up cost 5 ft, and which items count for Hustle and Faerie Trod (their effect is live-tested)", () => {
  assert.equal(B.quickStand(["Order's Resilience"]), true);
  assert.equal(B.quickStand(["Athlete"]), true);
  assert.equal(B.quickStand(["Alert"]), false);
  assert.equal(G.standUpCost(30, B.quickStand(["Order's Resilience"])), 5);
  assert.equal(B.hustlePasses(["Hustle"], "med", "lg"), true);
  assert.equal(B.hustlePasses(["Hustle"], "med", "med"), false);
  assert.equal(B.hustlePasses([], "med", "lg"), false);
  assert.equal(B.easyGround(["Fairy Trickster"]), true);
  assert.equal(B.easyGround(["Faerie Trod Trotter"]), true);
  assert.equal(B.easyGround(["Alert"]), false);
});

await test("N6 Phase Walk and Frozen Haunt pass through creatures", () => {
  assert.equal(B.passesAll({ effects: ["Cloak of Shadows"], items: [] }), true);
  assert.equal(B.passesAll({ effects: ["Otherworldly Familiar"], items: [] }), true);
  assert.equal(B.passesAll({ effects: ["Frozen Haunt (Active)"], items: [] }), true);
  assert.equal(B.passesAll({ effects: ["Blessed"], items: ["Alert"] }), false);
});

await test("N7 new extra moves: amounts, speeds and provoking", () => {
  const x = id => MT.EXTRA_MOVES.find(e => e.id === id);
  assert.deepEqual([x("swiftstride").amount, x("swiftstride").provokes, x("swiftstride").reaction], [10, "never", true]);
  assert.deepEqual([x("aquatic-charge").amount, x("aquatic-charge").speedKind, x("aquatic-charge").provokes], ["full", "swim", "normal"]);
  assert.deepEqual(["masterful-shots", "prowl", "rallying-surge", "spur-beast"].map(id => x(id).amount), ["half", "half", "half", "half"]);
  assert.equal(x("improved-handling").amount, "full");
  assert.equal(SC.extraFeet(10, 30), 10);
  assert.equal(SC.extraFeet("half", 25), 12);
  assert.equal(SC.extraFeet("full", 25), 25);
  assert.deepEqual(SC.extrasFor(["Action Surge"], ["Rallying Surge"]).map(e => e.id), ["rallying-surge"]);
  assert.deepEqual(SC.extrasFor(["Action Surge"], []).map(e => e.id), []);
});

await test("N8 presets: Speed, Reactions and the Bone Whip", () => {
  const p = id => BT.SPEED_PRESETS.find(x => x.id === id);
  assert.deepEqual([p("word-of-stasis").kind, p("word-of-stasis").until], ["zero", "sourceStart"]);
  assert.deepEqual([p("shadow-knife").kind, p("shadow-knife").feet, p("shadow-knife").until], ["minus", 10, "targetEnd"]);
  assert.deepEqual([p("temporal-disruption").kind, p("temporal-disruption").until], ["half", "sourceStart"]);
  const cage = BT.BLOCK_PRESETS.find(x => x.id === "lightning-cage");
  assert.deepEqual([cage.block, cage.until], ["reactions", "sourceEnd"]);
  const whip = BT.ON_HIT.find(e => e.names.includes("Bone Whip"));
  assert.deepEqual([whip.block, whip.until], ["oa", "sourceStart"]);
  assert.equal(EF.isExpired({ until: "sourceEnd", source: "s", target: "t", round: 1, turn: 0 }, { round: 2, turn: 0, tokenId: "s" }, { round: 2, turn: 1, tokenId: "t" }), true);
  assert.equal(EF.isExpired({ until: "sourceEnd", source: "s", target: "t", round: 1, turn: 0 }, { round: 1, turn: 0, tokenId: "s" }, { round: 1, turn: 1, tokenId: "t" }), false);
});

await test("N8 Safe Haven fits a map holder at 0 HP with a Superior Atlas in the scene", () => {
  assert.equal(B.safeHavenFits({ hp: 0, holds: true, cartographer: true }), true);
  assert.equal(B.safeHavenFits({ hp: 1, holds: true, cartographer: true }), false);
  assert.equal(B.safeHavenFits({ hp: 0, holds: false, cartographer: true }), false);
  assert.equal(B.safeHavenFits({ hp: 0, holds: true, cartographer: false }), false);
});

await test("N8 War Caster and Vigilant Guardian fits", () => {
  assert.equal(B.warCasterFits(["War Caster"]), true);
  assert.equal(B.warCasterFits(["Alert"]), false);
  const g = { items: ["Mark of Sentinel"], reactionUsed: false, feet: 5, friendly: true, self: false, attacker: false };
  assert.equal(B.guardianFits(g), true);
  assert.equal(B.guardianFits({ ...g, feet: 10 }), false);
  assert.equal(B.guardianFits({ ...g, reactionUsed: true }), false);
  assert.equal(B.guardianFits({ ...g, friendly: false }), false);
  assert.equal(B.guardianFits({ ...g, self: true }), false);
});

const MC = await import("../scripts/movement-core.mjs");

await test("N9 Enervation and Hypnotic Presence warn past their distance and never refuse", () => {
  const rows = ["enervation", "hypnotic-presence"].map(id => MT.COMPEL.find(c => c.id === id));
  assert.deepEqual(rows.map(r => [r?.kind, r?.feet]), [["tetherWarn", 60], ["tetherWarn", 10]]);
  assert.equal(MC.tetherWarning(rows[0], 60), null);
  assert.equal(MC.tetherWarning(rows[0], 65), "Enervation ends at this distance");
  assert.equal(MC.tetherWarning(rows[1], 15), "Hypnotic Presence ends at this distance");
  assert.equal(MC.tetherWarning({ kind: "tether", feet: 30, effect: "Compelled" }, 40), null);
  assert.equal(MC.compelViolation(rows[0], { steps: [{ x: 0, y: 0 }, { x: 100, y: 0 }], distances: [5, 90] }), null);
});

// The live run of a745c89 found disengage.mjs using MODULE_ID without importing it (Faerie Trod Trotter).
const { readdirSync, readFileSync } = await import("node:fs");

await test("every script that uses MODULE_ID imports or declares it", () => {
  const dir = new URL("../scripts/", import.meta.url);
  const missing = readdirSync(dir).filter(f => f.endsWith(".mjs")).filter(f => {
    const source = readFileSync(new URL(f, dir), "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
    if (!/\bMODULE_ID\b/.test(source)) return false;
    return !/import\s*\{[^}]*\bMODULE_ID\b[^}]*\}\s*from|\b(const|let)\s+MODULE_ID\b/.test(source);
  });
  assert.deepEqual(missing, []);
});
