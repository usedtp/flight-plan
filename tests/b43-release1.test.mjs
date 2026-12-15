// B43 release 1 (05e 28.1): name fixes, book data check, roll options, pushes and Prone, compelled moves. Run: node --test tests/b43-release1.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/logger.mjs";

const logger = { error() {}, warn() {}, info() {}, debug() {}, guard: async (l, fn) => fn() };
globalThis.game = { modules: { get: id => id === "usedtp-logger" ? { api: { register: () => logger } } : null }, settings: { get: () => true } };

const TC = await import("../scripts/teleport-core.mjs");
const BT = await import("../scripts/block-traits.mjs");
const H = await import("../scripts/hold-core.mjs");
const RO = await import("../scripts/roll-options.mjs");
const RT = await import("../scripts/roll-traits.mjs");
const MT = await import("../scripts/movement-traits.mjs");
const MC = await import("../scripts/movement-core.mjs");
const G = await import("../scripts/geometry.mjs");
const DC = await import("../scripts/data-check-core.mjs");

const who = (o = {}) => ({ items: [], effects: [], flags: {}, inspiration: false, near: [], ...o });
const item = (name, max = 0, value = max) => ({ name, uses: { max, value } });
const rolled = (type, success, kept = 5, extra = {}) => ({ roll: { type, key: "wis" }, used: [], result: { total: kept + 3, success, by: "roll", d20: { faces: [kept], kept, mode: null } }, ...extra });
const ids = list => list.map(t => t.id);
const SELF = { self: true, distance: 0, reactionFree: true };
const OTHER = { self: false, distance: 30, reactionFree: true };
const T = id => RT.ROLL_TRAITS.find(x => x.id === id);
const fear = { roll: { type: "save", key: "wis" }, purpose: "fearSave", used: [] };

await test("N1 baseName strips a trailing bracket", () => {
  assert.equal(TC.baseName("Hill's Tumble (Hill Giant)"), "hill's tumble");
  assert.equal(TC.baseName("Gust of Wind (Greater Mark)"), "gust of wind");
  assert.equal(TC.baseName("Net"), "net");
  assert.equal(TC.baseName("Hill’s Tumble"), "hill's tumble");
});

await test("N1b parseTeleport reads any activity whose text says teleports", () => {
  const r = TC.parseTeleport("Temporal Disruption", "<p>The creature teleports up to 30 feet to an unoccupied space it can see.</p>");
  assert.deepEqual([r.range, r.sight], [30, true]);
  assert.equal(TC.parseTeleport("Tear Through Space", "It teleports up to 60 feet to a space.").range, 60);
  assert.equal(TC.parseTeleport("Bite", "It bites."), null);
});

await test("N2 No Reactions and Extinguished stop Reactions", () => {
  assert.equal(BT.noReactionsWhy([{ name: "No Reactions", changes: [] }]), "No Reactions");
  assert.equal(BT.noReactionsWhy([{ name: "Extinguished", changes: [] }]), "Extinguish Undead");
  assert.equal(BT.noReactionsWhy([{ name: "Arms of Hadar", changes: [] }]), "Arms of Hadar");
  assert.equal(BT.noReactionsWhy([{ name: "Blessed", changes: [] }]), null);
});

await test("N3 Ring of Free Action counts only equipped and attuned", () => {
  assert.equal(BT.freedomFromItems([{ name: "Ring of Free Action", equipped: true, attuned: true }]), true);
  assert.equal(BT.freedomFromItems([{ name: "Ring of Free Action", equipped: false, attuned: true }]), false);
  assert.equal(BT.freedomFromItems([{ name: "Ring of Free Action", equipped: true, attuned: false }]), false);
});

await test("N3b restraints: Sticky Net, Earthquake, Freezing Sphere", () => {
  assert.equal(H.restraintFor(["Sticky Net"]).dc, 10);
  assert.equal(H.restraintFor(["Earthquake"]).dc, "spell");
  assert.deepEqual([H.restraintFor(["Otiluke's Freezing Sphere"]).skills, H.restraintFor(["Freezing Sphere"]).dc], [["ath"], "spell"]);
});

await test("N4 book data check finds and fixes the wrong effects once", () => {
  const actor = () => ({ flags: {}, effects: [
    { name: "Flustered", changes: [{ key: "system.abilities.str.save.roll.mode", mode: 2, value: 1 }] },
    { name: "Hampered", changes: [{ key: "system.attributes.movement.multiplier", mode: 2, value: 0.5 }] },
    { name: "Courier's Speed", changes: [{ key: "system.attributes.movement.walk", mode: 2, value: 10 }] },
    { name: "Gaseous Form", changes: [{ key: "system.attributes.movement.fly", mode: 5, value: 10 }] }] });
  const a = actor();
  assert.deepEqual(DC.scan(a).filter(f => f.fix).map(f => f.id), ["flustered", "hampered", "couriers-speed", "gaseous-form"]);
  const flustered = DC.scan(a).find(f => f.id === "flustered");
  assert.equal(DC.fixChanges(flustered.id, a.effects[0].changes)[0].value, -1);
  assert.deepEqual(DC.fixChanges("hampered", a.effects[1].changes)[0], { key: "system.attributes.movement.multiplier", mode: 1, value: 0.5 });
  assert.equal(DC.fixChanges("couriers-speed", a.effects[2].changes)[0].value, 5);
  const gas = DC.fixChanges("gaseous-form", a.effects[3].changes);
  assert.deepEqual(gas.filter(c => c.value === 0).map(c => c.key.split(".").pop()).sort(), ["climb", "swim", "walk"]);
  a.flags = { dataCheck: { flustered: "fixed", hampered: "left" } };
  assert.deepEqual(DC.scan(a).map(f => f.id), ["couriers-speed", "gaseous-form"]);
  assert.ok(DC.scan({ flags: {}, effects: [{ name: "Zone of Amicability", changes: [] }] }).some(f => f.id === "zone-note" && !f.fix));
});

await test("N5 Brave and the other Fear options, only on the Fear card", () => {
  const h = who({ items: [item("Brave")] });
  assert.equal(RO.autoAdvantage(fear, h), true);
  assert.equal(RO.autoAdvantage({ ...fear, purpose: "escape", roll: { type: "skill", key: "ath" } }, h), false);
});
await test("N5 aura rows: ally in range, not out of range, not hostile", () => {
  const near = d => who({ near: [{ items: ["Aura of Authority"], effects: [], distance: d, friendly: true }] });
  const save = { roll: { type: "save", key: "str" }, purpose: "test", used: [] };
  assert.equal(RO.autoAdvantage(save, near(10)), true);
  assert.equal(RO.autoAdvantage(save, near(15)), false);
  assert.equal(RO.autoAdvantage(save, who({ near: [{ items: ["Aura of Authority"], effects: [], distance: 5, friendly: false }] })), false);
  assert.equal(RO.autoAdvantage(save, who()), false);
});
await test("N5 Protection from Evil and Good: by the source's type", () => {
  const h = who({ effects: ["Protection from Evil and Good"] });
  assert.equal(RO.autoAdvantage({ ...fear, source: { type: "fiend", items: [], effects: [] } }, h), true);
  assert.equal(RO.autoAdvantage({ ...fear, source: { type: "humanoid", items: [], effects: [] } }, h), false);
});
await test("N5 Focused Strike: only from a caster with the effect", () => {
  const save = { roll: { type: "save", key: "wis" }, purpose: "areaSave", used: [] };
  assert.equal(RO.autoDisadvantage({ ...save, source: { type: "humanoid", items: [], effects: ["Focused Strike"] } }, who()), true);
  assert.equal(RO.autoDisadvantage({ ...save, source: { type: "humanoid", items: [], effects: [] } }, who()), false);
  assert.equal(RO.autoDisadvantage(save, who()), false);
});
await test("N5 Heat Metal gives Disadvantage on checks only", () => {
  const h = who({ effects: ["Heated Metal"] });
  assert.equal(RO.autoDisadvantage({ roll: { type: "skill", key: "ath" }, used: [] }, h), true);
  assert.equal(RO.autoDisadvantage({ roll: { type: "save", key: "con" }, used: [] }, h), false);
});
await test("N5 Flash of Genius adds the Intelligence modifier, at least 1", () => {
  const check = rolled("save", false);
  const genius = who({ items: [item("Flash of Genius", 3)], intMod: 4 });
  assert.deepEqual(ids(RO.optionsFor(check, genius, { ...OTHER, distance: 25 })), ["flash-of-genius"]);
  assert.deepEqual(ids(RO.optionsFor(check, genius, { ...OTHER, distance: 35 })), []);
  assert.equal(RO.addAmount(T("flash-of-genius"), genius), 4);
  assert.equal(RO.addAmount(T("flash-of-genius"), who({ intMod: -1 })), 1);
  assert.equal(RO.applyOption(check.result, T("flash-of-genius"), { value: 4 }, 15).total, 12);
});
await test("N5 Improve Fate lists add and subtract 2d4 within 60 ft", () => {
  const h = who({ items: [item("Improve Fate", 1)] });
  const list = RO.optionsFor(rolled("ability", true), h, { ...OTHER, distance: 60 });
  assert.deepEqual(ids(list).sort(), ["improve-fate-add", "improve-fate-subtract"]);
  assert.deepEqual([T("improve-fate-add").die, T("improve-fate-add").range], ["2d4", 60]);
});
await test("N5 Moment of Prescience sets 20 on a failed check", () => {
  const h = who({ effects: ["Moment of Prescience"] });
  assert.deepEqual(ids(RO.optionsFor(rolled("ability", false), h, SELF)), ["moment-of-prescience"]);
  assert.equal(RO.applyOption(rolled("ability", false).result, T("moment-of-prescience"), {}, 15).d20.kept, 20);
  assert.deepEqual(ids(RO.optionsFor(rolled("ability", true), h, SELF)), []);
});
await test("N5 Lucky Foot rerolls a 1 on checks and saves", () => {
  const h = who({ items: [item("Lucky Foot")] });
  assert.deepEqual(ids(RO.optionsFor(rolled("save", false, 1), h, SELF)), ["halfling-luck"]);
  assert.deepEqual(ids(RO.optionsFor({ ...rolled("save", false, 1), roll: { type: "attack", key: "str" } }, h, SELF)), []);
});
await test("N5 Steel Bond is an automatic bonus equal to proficiency", () => {
  const h = who({ items: [item("Steel Bond")], prof: 3 });
  assert.equal(RO.autoBonusFor({ roll: { type: "save", key: "str" }, used: [] }, h), 3);
  assert.equal(RO.autoBonusFor({ roll: { type: "save", key: "str" }, used: [] }, who({ prof: 3 })), 0);
});
await test("N5 penalties: Tenacious Spell and Cold Caster on saves", () => {
  const h = who({ effects: ["Cold Caster"], numeric: [] });
  assert.deepEqual(ids(RO.penaltiesFor({ roll: { type: "save", key: "con" }, used: [] }, h)), ["cold-caster"]);
  assert.equal(T("cold-caster").die, "1d4");
  assert.equal(T("tenacious-spell").die, "1d6");
});
await test("N5 Magic Resistance only against spells; Fortifying Soul against charm and fear", () => {
  const h = who({ items: [item("Magic Resistance")] });
  assert.equal(RO.autoAdvantage({ roll: { type: "save", key: "dex" }, purpose: "areaSave", used: [] }, h), true);
  assert.equal(RO.autoAdvantage({ roll: { type: "save", key: "dex" }, purpose: "test", used: [] }, h), false);
  assert.equal(RO.autoAdvantage(fear, who({ items: [item("Fortifying Soul")] })), true);
});
await test("N5 every roll row id is unique and has a kind", () => {
  const seen = new Set();
  for (const t of RT.ROLL_TRAITS) { assert.ok(t.kind, t.id); assert.ok(!seen.has(t.id), `dup ${t.id}`); seen.add(t.id); }
  for (const id of ["brave", "fortifying-soul", "prot-evil-good", "aura-of-purity", "magic-resistance", "aura-of-authority", "words-of-reason", "heat-metal", "symbol-discord", "contagion", "focused-strike", "furious-storm", "tenacious-spell", "cold-caster", "improve-fate-add", "improve-fate-subtract", "moment-of-prescience", "reweave-fate", "dream-weaver", "arcane-omens", "spell-resistant", "divination-adept-advantage", "divination-adept-disadvantage", "familiar-friend", "flash-of-genius", "burst-of-ingenuity", "magic-bond", "steel-bond", "shared-resilience", "minor-wish", "mooncloak", "fortunes-favor", "rope-of-climbing", "cloak-of-elvenkind", "winter-camouflage", "wildhunt"]) assert.ok(T(id), id);
});

await test("N6 new presets exist with mode, feet and size", () => {
  const P = id => H.PRESETS.find(p => p.id === id);
  assert.deepEqual([P("telekinetic-shove-away").mode, P("telekinetic-shove-away").feet], ["away", 5]);
  assert.deepEqual([P("telekinetic-shove-toward").mode, P("telekinetic-shove-toward").feet], ["toward", 5]);
  assert.deepEqual([P("shield-bash-prone").feet, P("shield-bash-prone").prone], [0, true]);
  assert.equal(P("hills-tumble").maxSize, "lg");
  assert.equal(P("thorn-whip").maxSize, "lg");
  assert.deepEqual([P("telekinesis").maxSize, P("telekinesis").restrain], ["huge", "sourceEnd"]);
  assert.deepEqual([P("yolande").feet, P("yolande").prone], [10, true]);
  assert.deepEqual([P("knock-prone-med").maxSize, P("knock-prone-lg").maxSize], ["med", "lg"]);
  assert.deepEqual(["charge-prone-med", "charge-prone-lg", "charge-prone-huge"].map(i => P(i).maxSize), ["med", "lg", "huge"]);
  assert.deepEqual([P("energy-pulse").maxSize, !!P("erupting-spellpower").prone, !!P("marids-surge")], ["med", true, true]);
  assert.deepEqual([P("tramontane").mode, P("tramontane").feet, P("tramontane").grapple.dc], ["toward", 20, 15]);
  assert.equal(P("dissuader-repel").feet, 30);
  assert.deepEqual([P("force-demolisher-away").smallerThanSource, P("force-demolisher-toward").mode], [true, "toward"]);
  assert.deepEqual([P("guardian-pull").maxSize, P("guardian-pull").feet], ["huge", 25]);
  assert.deepEqual([P("repulsion-shield").maxSize, P("repulsion-shield").feet], ["lg", 15]);
  assert.equal(P("force-ballista").origin, "pick");
});
await test("N6 Force Demolisher: the target must be smaller than the user", () => {
  const p = H.PRESETS.find(x => x.id === "force-demolisher-away");
  assert.ok(H.presetRefusal(p, { userSize: "med", targetSize: "med" }).includes("Too big for"));
  assert.equal(H.presetRefusal(p, { userSize: "med", targetSize: "sm" }), null);
  const t = H.PRESETS.find(x => x.id === "telekinesis");
  assert.ok(H.presetRefusal(t, { userSize: "med", targetSize: "grg" }));
  assert.equal(H.presetRefusal(t, { userSize: "med", targetSize: "huge" }), null);
});
await test("N6 Groundling Claw: no grab above Medium", () => {
  assert.equal(H.grabSizeOk({ maxSize: "med" }, "lg"), false);
  assert.equal(H.grabSizeOk({ maxSize: "med" }, "sm"), true);
});
await test("N6b Stand as One: a friend within 5 ft with the feat and a free Reaction", () => {
  const helpers = [{ name: "Ally", items: ["Stand as One"], reactionUsed: false, distance: 5, friendly: true },
    { name: "Used", items: ["Stand as One"], reactionUsed: true, distance: 5, friendly: true },
    { name: "Far", items: ["Stand as One"], reactionUsed: false, distance: 10, friendly: true },
    { name: "Foe", items: ["Stand as One"], reactionUsed: false, distance: 5, friendly: false }];
  assert.deepEqual(H.standAsOne(helpers).map(h => h.name), ["Ally"]);
});

await test("N7 compelled moves: transfix, luring song, primal fear, compelled duel", () => {
  const C = id => MT.COMPEL.find(c => c.id === id);
  assert.deepEqual([C("transfix").kind, C("transfix").stop5], ["toward", true]);
  assert.deepEqual([C("luring-song").kind, C("luring-song").item, C("luring-song").stop5], ["toward", "Luring Song", true]);
  assert.equal(C("primal-fear").kind, "note");
  assert.deepEqual([C("compelled-duel").kind, C("compelled-duel").feet], ["tether", 30]);
});
await test("N7 tether: 30 ft is fine, 35 ft is not", () => {
  const duel = MT.COMPEL.find(c => c.id === "compelled-duel");
  assert.equal(MC.tetherOk(duel, 35), false);
  assert.equal(MC.tetherOk(duel, 30), true);
});
await test("N7 Hideous Laughter: no standing up", () => {
  assert.equal(G.standUpAllowed(["Tasha's Hideous Laughter"]), false);
  assert.equal(G.standUpAllowed(["Hideous Laughter"]), false);
  assert.equal(G.standUpAllowed(["Blessed"]), true);
});
await test("N7 Boon of Terror: a hostile owner within 60 ft with a free Reaction", () => {
  const watchers = [{ name: "A", items: ["Boon of Terror"], reactionUsed: false, distance: 60, friendly: false },
    { name: "B", items: ["Boon of Terror"], reactionUsed: false, distance: 65, friendly: false },
    { name: "C", items: ["Boon of Terror"], reactionUsed: false, distance: 10, friendly: true }];
  assert.deepEqual(MC.terrorWatchers(watchers).map(w => w.name), ["A"]);
});
