// 0.66.0: 2024 DMG magic items that change a check or save on Flight Plan's check cards, where dnd5e's own data
// applies nothing (an empty or missing effect). Real dnd5e 2024 data from usedtp Logger's test kit.
// Run: node --test --test-reporter=spec tests/dmg-items.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { dnd5e2024 } from "usedtp-logger/test-kit";
import { flightWorld, GRID, MODULE } from "./support/world.mjs";

const env = flightWorld();
game.settings.register(MODULE, "rollOptions", { scope: "world", config: false, type: Boolean, default: true });
const C = await import("../scripts/checks.mjs");
const RO = await import("../scripts/roll-options.mjs");
const { traitById } = await import("../scripts/roll-traits.mjs");
const { registerFeatureHooks } = await import("../scripts/features.mjs");
const { ROLL_PRESETS } = await import("../scripts/block-traits.mjs");
const { addRollEffect } = await import("../scripts/blocks.mjs");

let n = 0;
/** A 2024 Guard on a fresh scene; more creatures join it with at(). */
function guard({ x = 0, disposition = 1, monster = "Guard" } = {}) {
  const scene = env.gridScene();
  const t = env.mover(scene, { id: `g${++n}`, x, disposition, actor: dnd5e2024("monsters", monster) });
  const at = (cols, name = "Knight", d = disposition) => env.mover(scene, { id: `k${++n}`, x: x + cols * GRID, disposition: d, actor: dnd5e2024("monsters", name) });
  return { scene, t, actor: t.actor, at };
}
/** A dnd5e 2024 item, worn: equipped, and attuned when it needs it. */
async function wear(actor, name, pack = "equipment", pick) {
  const item = env.item2024(actor, pack, name, pick ? { pick } : {});
  await item.update({ "system.equipped": true, "system.attuned": true });
  return item;
}
/** The item's own effect (applied on use), put on the creature as the item's activity does. */
const applyItemEffect = (actor, item, name) => env.effect(actor, Array.from(item.effects).find(e => e.name === name).toObject());
const ctx = (type, key, purpose = "test", ability = key) => ({ roll: { type, key }, purpose, ability, used: [] });
const holder = t => C.holderOf(t.actor, t);

test("DMG Candle of Invocation: Advantage on every check while lit, none before", () => {
  const { t, actor } = guard();
  const candle = env.item2024(actor, "equipment", "Candle of Invocation");
  assert.equal(RO.autoAdvantage(ctx("skill", "ath", "climb", "str"), holder(t)), false);
  applyItemEffect(actor, candle, "Lit Candle of Invocation");
  assert.equal(RO.autoAdvantage(ctx("skill", "ath", "climb", "str"), holder(t)), true);
  assert.equal(RO.autoAdvantage(ctx("save", "dex", "fallOff"), holder(t)), true);
});

test("DMG Mantle of Spell Resistance: Advantage on a save against a spell, only worn", async () => {
  const { t, actor } = guard();
  const mantle = env.item2024(actor, "equipment", "Mantle of Spell Resistance");
  assert.equal(RO.autoAdvantage(ctx("save", "wis", "fearSave"), holder(t)), false, "carried, not worn");
  await mantle.update({ "system.equipped": true, "system.attuned": true });
  assert.equal(RO.autoAdvantage(ctx("save", "wis", "fearSave"), holder(t)), true);
  assert.equal(RO.autoAdvantage(ctx("save", "dex", "fallOff"), holder(t)), false, "staying mounted is no spell");
});

test("DMG Spellguard Shield and Ring of Spell Turning: Advantage on area saves", async () => {
  for (const name of ["Spellguard Shield", "Ring of Spell Turning", "Robe of the Archmagi", "Staff of the Magi", "Scarab of Protection"]) {
    const { t, actor } = guard();
    await wear(actor, name, name === "Staff of the Magi" ? "equipment" : "equipment", name === "Staff of the Magi" ? { type: "weapon" } : undefined);
    assert.equal(RO.autoAdvantage(ctx("save", "dex", "areaSave"), holder(t)), true, name);
  }
});

test("DMG Holy Avenger, drawn: a friendly creature within 10 ft has Advantage on a spell save; at 15 ft or sheathed it doesn't", async () => {
  const { t, at } = guard();
  const near = at(2);
  const sword = await wear(near.actor, "Holy Avenger", "equipment", { type: "weapon" });
  assert.equal(RO.autoAdvantage(ctx("save", "wis", "fearSave"), holder(t)), true, "10 ft");
  await sword.update({ "system.equipped": false });
  assert.equal(RO.autoAdvantage(ctx("save", "wis", "fearSave"), holder(t)), false, "sheathed");
  const { t: t2, at: at2 } = guard();
  await wear(at2(3).actor, "Holy Avenger", "equipment", { type: "weapon" });
  assert.equal(RO.autoAdvantage(ctx("save", "wis", "fearSave"), holder(t2)), false, "15 ft");
  const { t: t3, at: at3 } = guard();
  await wear(at3(2, "Knight", -1).actor, "Holy Avenger", "equipment", { type: "weapon" });
  assert.equal(RO.autoAdvantage(ctx("save", "wis", "fearSave"), holder(t3)), false, "an enemy's sword");
});

test("DMG Eyes of the Eagle: Advantage on a Perception search, not on Stealth", async () => {
  const { t, actor } = guard();
  await wear(actor, "Eyes of the Eagle");
  assert.equal(RO.autoAdvantage(ctx("skill", "prc", "search", "wis"), holder(t)), true);
  assert.equal(RO.autoAdvantage(ctx("skill", "ste", "hide", "dex"), holder(t)), false);
});

test("DMG Ioun Stone of Awareness: Advantage on Perception (dnd5e sets only its Initiative)", async () => {
  const { t, actor } = guard();
  await wear(actor, "Ioun Stone of Awareness");
  assert.equal(RO.autoAdvantage(ctx("skill", "prc", "search", "wis"), holder(t)), true);
});

test("DMG Quarterstaff of the Acrobat: Advantage on Acrobatics only while held", async () => {
  const { t, actor } = guard();
  const staff = env.item2024(actor, "equipment", "Quarterstaff of the Acrobat");
  await staff.update({ "system.equipped": false });
  assert.equal(RO.autoAdvantage(ctx("skill", "acr", "escape", "dex"), holder(t)), false);
  await staff.update({ "system.equipped": true, "system.attuned": true });
  assert.equal(RO.autoAdvantage(ctx("skill", "acr", "escape", "dex"), holder(t)), true);
  assert.equal(RO.autoAdvantage(ctx("skill", "ath", "escape", "str"), holder(t)), false);
});

test("DMG Staff of Withering: Withered gives Disadvantage on Strength and Constitution, not Dexterity", () => {
  const { t, actor } = guard();
  const staff = env.item2024(actor, "equipment", "Staff of Withering");
  applyItemEffect(actor, staff, "Withered");
  assert.equal(RO.autoDisadvantage(ctx("skill", "ath", "climb", "str"), holder(t)), true);
  assert.equal(RO.autoDisadvantage(ctx("save", "con", "concentration"), holder(t)), true);
  assert.equal(RO.autoDisadvantage(ctx("save", "dex", "fallOff"), holder(t)), false);
});

test("DMG Gloves of Swimming and Climbing: dnd5e's +5 is taken back on an Athletics escape, kept on a climb", async () => {
  const { t, actor } = guard();
  const gloves = env.item2024(actor, "equipment", "Gloves of Swimming and Climbing");
  assert.deepEqual(RO.autoBonusesFor(ctx("skill", "ath", "escape", "str"), holder(t)), [], "not worn: no +5 to take back");
  await gloves.update({ "system.equipped": true, "system.attuned": true });
  assert.deepEqual(RO.autoBonusesFor(ctx("skill", "ath", "escape", "str"), holder(t)).map(b => b.value), [-5]);
  assert.deepEqual(RO.autoBonusesFor(ctx("skill", "ath", "climb", "str"), holder(t)), []);
  assert.deepEqual(RO.autoBonusesFor(ctx("skill", "acr", "escape", "dex"), holder(t)), []);
});

test("DMG Gloves of Swimming and Climbing: the escape card's total is 5 lower and says why", async () => {
  const { t, actor } = guard();
  await wear(actor, "Gloves of Swimming and Climbing");
  const message = await C.postCheckCard(t, { roll: { type: "skill", key: "ath" }, dc: 12, title: "Escape", purpose: "escape" });
  await C.applyResult({ messageId: message.id, total: 14, d20: { faces: [10], kept: 10, mode: null } });
  const check = game.messages.get(message.id).getFlag(MODULE, "check");
  assert.equal(check.result.total, 9);
  assert.equal(check.result.success, false);
  assert.ok(check.notes.some(l => /Gloves of Swimming and Climbing.*-5/.test(l)), check.notes.join(" | "));
});

test("DMG Luck Blade: reroll offered only after a failed roll, once until a new day, never while Incapacitated", async () => {
  const { t, actor } = guard();
  await wear(actor, "Luck Blade", "equipment", { type: "weapon" });
  const rolled = success => ({ ...ctx("save", "wis", "fearSave"), result: { total: 8, success, by: "roll", d20: { faces: [5], kept: 5 } } });
  const offered = success => RO.optionsFor(rolled(success), holder(t), { self: true, distance: 0, reactionFree: true }).some(o => o.id === "luck-blade");
  assert.equal(offered(true), false, "after a success");
  assert.equal(offered(false), true, "after a failure");
  await actor.setFlag(MODULE, "dawnUsed", ["luck-blade"]);
  assert.equal(offered(false), false, "used today");
  await C.onRestCompleted(actor, { newDay: false }, {});
  assert.equal(offered(false), false, "a short rest is no new day");
  await C.onRestCompleted(actor, { newDay: true }, {});
  assert.equal(offered(false), true, "back after a new day");
  actor.statuses = new Set(["stunned"]); // the world helper's mover keeps statuses as a set

  assert.equal(offered(false), false, "Stunned includes Incapacitated");
});

test("DMG Deck of Many Things presets: Jester gives Advantage, Fool Disadvantage, Euryale -2 on saves", async () => {
  const preset = id => ROLL_PRESETS.find(p => p.id === id);
  const a = guard();
  await addRollEffect(a.t, preset("deck-jester"));
  assert.equal(RO.autoAdvantage(ctx("skill", "ath", "climb", "str"), holder(a.t)), true);
  const b = guard();
  await addRollEffect(b.t, preset("deck-fool"));
  assert.equal(RO.autoDisadvantage(ctx("save", "dex", "fallOff"), holder(b.t)), true);
  const c = guard();
  assert.equal((await addRollEffect(c.t, preset("deck-euryale"))).name, "Euryale's Curse");
  await addRollEffect(c.t, preset("deck-euryale"));
  assert.equal(Array.from(c.actor.effects).filter(e => e.name === "Euryale's Curse").length, 1, "one curse, not two");
  assert.deepEqual(RO.autoBonusesFor(ctx("save", "wis", "fearSave"), holder(c.t)).map(b => b.value), [-2]);
  assert.deepEqual(RO.autoBonusesFor(ctx("skill", "ath", "climb", "str"), holder(c.t)), [], "checks are not saves");
});

test("DMG Bastion Theater: the Theater die is offered after the roll and is a d6, d8 at level 13, d10 at level 17", async () => {
  const { t, actor } = guard();
  await addRollEffect(t, ROLL_PRESETS.find(p => p.id === "theater-die"));
  const after = { ...ctx("skill", "ath", "climb", "str"), result: { total: 8, success: false, by: "roll", d20: { faces: [5], kept: 5 } } };
  assert.ok(RO.optionsFor(after, holder(t), { self: true, distance: 0, reactionFree: true }).some(o => o.id === "theater-die"));
  assert.equal(C.theaterDie(actor), "1d6");
  await actor.update({ "system.details.level": 13 });
  assert.equal(C.theaterDie(actor), "1d8");
  await actor.update({ "system.details.level": 17 });
  assert.equal(C.theaterDie(actor), "1d10");
});

test("DMG Luck Blade: using the reroll on a card marks it used until a new day", async () => {
  const { t, actor } = guard();
  await wear(actor, "Luck Blade", "equipment", { type: "weapon" });
  const message = await C.postCheckCard(t, { roll: { type: "save", key: "wis" }, dc: 15, title: "Fear", purpose: "fearSave" });
  await C.applyResult({ messageId: message.id, total: 8, d20: { faces: [5], kept: 5, mode: null } });
  env.dialogAnswer = true; // "Use Luck Blade? Mark any cost on the sheet yourself."
  await C.useOption(game.messages.get(message.id), "luck-blade", t.uuid);
  assert.deepEqual(actor.getFlag(MODULE, "dawnUsed"), ["luck-blade"]);
  assert.ok(game.messages.get(message.id).getFlag(MODULE, "check").used.includes("luck-blade"));
});

test("DMG Bastion Theater: adding the Theater die rolls the creature's die and spends it", async () => {
  const { t, actor } = guard();
  await actor.update({ "system.details.level": 17 });
  await addRollEffect(t, ROLL_PRESETS.find(p => p.id === "theater-die"));
  const message = await C.postCheckCard(t, { roll: { type: "skill", key: "ath" }, dc: 15, title: "Climb", purpose: "climb" });
  await C.applyResult({ messageId: message.id, total: 8, d20: { faces: [5], kept: 5, mode: null } });
  await C.useOption(game.messages.get(message.id), "theater-die", t.uuid);
  const check = game.messages.get(message.id).getFlag(MODULE, "check");
  const rolled = check.result.total - 8;
  assert.ok(rolled >= 1 && rolled <= 10, `a d10 added ${rolled}`);
  assert.equal(Array.from(actor.effects).some(e => e.name === "Theater Die"), false, "spent");
});

test("DMG Gloves of Swimming and Climbing: nothing is taken back with check card roll options off", async () => {
  const { t, actor } = guard();
  await wear(actor, "Gloves of Swimming and Climbing");
  env.setSetting("rollOptions", false);
  try {
    const message = await C.postCheckCard(t, { roll: { type: "skill", key: "ath" }, dc: 12, title: "Escape", purpose: "escape" });
    await C.applyResult({ messageId: message.id, total: 14, d20: { faces: [10], kept: 10, mode: null } });
    assert.equal(game.messages.get(message.id).getFlag(MODULE, "check").result.total, 14);
  } finally { env.setSetting("rollOptions", true); }
});

test("A carried item with no worn rule still counts: Rope of Climbing unequipped is offered on a climb", () => {
  const { t, actor } = guard();
  env.item2024(actor, "equipment", "Rope of Climbing");
  assert.equal(traitById("rope-of-climbing").worn, undefined);
  const before = { ...ctx("skill", "ath", "climb", "str") };
  assert.ok(RO.optionsFor(before, holder(t), { self: true, distance: 0, reactionFree: true }).some(o => o.id === "rope-of-climbing"));
});

test("A rest that starts a new day clears what lasts until dawn, through dnd5e's restCompleted hook", async () => {
  registerFeatureHooks();
  const { actor } = guard();
  await actor.setFlag(MODULE, "dawnUsed", ["luck-blade"]);
  Hooks.callAll("dnd5e.restCompleted", actor, { newDay: true }, {});
  for (let i = 0; i < 5; i++) await Promise.resolve(); // the guarded handler is async
  assert.equal(actor.getFlag(MODULE, "dawnUsed"), undefined);
});
