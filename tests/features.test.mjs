// Reactions, overrides, check cards and wiring (0.8.0). Run: node --test tests/features.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import { catchGMRequests } from "./support/foundry.mjs";
import { env, hub, hubCalls, game, scene, combat, chat, F, R, O, C, E, T, TR, makeToken, reset, errors, settingDef, setSetting,
  hooks, oas, tick } from "./support/move-env.mjs";
const notes = env.notes;

await test("settings: Track Reactions on, house rules off", () => {
  assert.equal(game.settings.get("flight-plan", "trackReactions"), true);
  assert.equal(game.settings.get("flight-plan", "homebrew"), false);
});
await test("Table Rules: registered with allow key homebrew, its house rules, only when it is on", () => {
  F.registerHouseRules();
  assert.equal(hubCalls.length, 0);
  hub.active = true; F.registerHouseRules(); hub.active = false;
  assert.deepEqual([hubCalls[0][0], hubCalls[0][1].allowKey, hubCalls[0][1].rules.map(r => r.key)], ["flight-plan", "homebrew", ["unseenHearing", "diagonals", "areaSlow", "pamTrigger", "highJumpDescent", "highJumpRunUp", "proneMount", "multiRider", "mountAfterDismount", "choiceAllies", "flanking", "familiarSight", "frightenedTeleport", "hasteLethargy"]]);
  assert.deepEqual([game.settings.get("flight-plan", "flanking"), game.settings.get("flight-plan", "frightenedTeleport"), game.settings.get("flight-plan", "hasteLethargy"), game.settings.get("flight-plan", "familiarSight")], [false, "block", "manual", "both"], "defaults: Flanking off, Frightened block, Haste manual, familiar sight both");
});
await test("only a Reaction activity marks the Reaction", async () => {
  reset();
  const gob = makeToken({ id: "gob", x: 0, owner: false, disposition: -1 });
  R.onReactionActivity({ activation: { type: "action" }, actor: gob.actor, name: "Bite" });
  assert.equal(R.reactionUsed(gob), null);
  await R.onReactionMessage({ tokenUuid: gob.uuid, what: "Parry", from: "gm" });
  assert.equal(R.reactionUsed(gob).what, "Parry");
  await R.onReactionMessage({ tokenUuid: gob.uuid, what: "x", from: "p1" });
  assert.equal(R.reactionUsed(gob).what, "Parry", "a player can't mark a creature they don't own");
  await R.toggleReaction(gob);
  assert.equal(R.reactionUsed(gob), null);
});
await test("a used Reaction: no pause; tracking off: pause again", async () => {
  reset();
  const pc = makeToken({ id: "pc", x: 0 });
  const gob = makeToken({ id: "gob", x: 100, y: 100, owner: false, disposition: -1 });
  await R.markReaction(gob, "Parry");
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 500, y: 0 }], from: "gm" });
  assert.equal(pc._source.x, 500);
  assert.equal(oas().length, 0);
  setSetting("trackReactions", false);
  pc._source.x = 0; pc.movementHistory = [];
  const run = E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 500, y: 0 }], from: "gm" });
  await tick();
  assert.equal(oas().length, 1);
  E.resolvePause(oas()[0].flags["flight-plan"].planId, "stop");
  await run;
});
await test("two attackers: the card lists the spent one greyed; an attack roll during the pause marks the other", async () => {
  reset();
  const pc = makeToken({ id: "pc", x: 0 });
  const a = makeToken({ id: "orc", x: 100, y: 100, owner: false, disposition: -1 });
  const b = makeToken({ id: "wolf", x: 100, y: 100, owner: false, disposition: -1 });
  await R.markReaction(b, "Parry");
  const run = E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 500, y: 0 }], from: "gm" });
  await tick();
  assert.match(oas()[0].content, /fp-muted">wolf: Reaction used \(Parry\)/);
  assert.deepEqual(oas()[0].flags["flight-plan"].hostiles, [a.uuid]);
  await R.onAttackRoll([], { subject: { actor: a.actor } });
  assert.equal(R.reactionUsed(a).what, "Opportunity Attack");
  E.resolvePause(oas()[0].flags["flight-plan"].planId, "continue");
  await run;
  assert.equal(R.awaiting.size, 0);
});
await test("Free move: whole path, no pause, no movement used, spent after one move", async () => {
  reset();
  const pc = makeToken({ id: "pc", x: 0 });
  makeToken({ id: "gob", x: 100, y: 100, owner: false, disposition: -1 });
  await O.setOverride(pc, { free: true });
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 1200, y: 0 }], from: "gm" });
  assert.equal(pc._source.x, 1200);
  assert.equal(oas().length, 0);
  assert.equal(T.remainingFor(pc, ["walk"]), 30);
  assert.equal(O.getOverride(pc), null);
});
await test("Allow this plan: runs past the limit and still counts", async () => {
  reset();
  const pc = makeToken({ id: "pc", x: 0, speed: 10 });
  await O.setOverride(pc, { allow: true });
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 500, y: 0 }], from: "gm" });
  assert.equal(pc._source.x, 500);
  assert.equal(T.usedThisTurn(pc), 25);
  assert.equal(T.remainingFor(pc, ["walk"]), 0);
});
await test("Ignore terrain: priced and counted by distance", async () => {
  reset();
  const pc = makeToken({ id: "pc", x: 0, speed: 30 });
  pc.perStep = 10;
  await O.setOverride(pc, { terrain: true });
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 600, y: 0 }], from: "gm" });
  assert.equal(pc._source.x, 600);
  assert.equal(T.usedThisTurn(pc), 30);
});
await test("until end of turn lasts over moves and expires with the turn", async () => {
  reset();
  const pc = makeToken({ id: "pc", x: 0 });
  await O.setOverride(pc, { noPause: true }, { untilEnd: true });
  await O.consumeOverride(pc);
  assert.ok(O.getOverride(pc));
  combat.turn = 1;
  assert.equal(O.getOverride(pc), null);
  combat.turn = 0;
});
await test("a GM drag with Free move uses no movement", async () => {
  reset();
  const pc = makeToken({ id: "pc", x: 0 });
  await O.setOverride(pc, { free: true });
  pc.movementHistory.push({ cost: 40, movementId: "drag1" });
  await O.onOtherMove(pc, { id: "undo1", method: "undo" });
  assert.ok(O.getOverride(pc), "an undo does not spend it");
  await O.onOtherMove(pc, { id: "drag1", method: "dragging", passed: { distance: 40 } });
  assert.equal(T.usedThisTurn(pc), 0);
  assert.equal(O.getOverride(pc), null);
});
await test("Set movement left works from any state", async () => {
  reset();
  const pc = makeToken({ id: "pc", x: 0 });
  pc.movementHistory.push({ cost: 45, movementId: "a" });
  await O.setMovementLeft(pc, 20);
  assert.equal(T.remainingFor(pc, ["walk"]), 20);
});
await test("Movement ran out card has a GM-only Allow anyway", async () => {
  reset();
  const pc = makeToken({ id: "pc", x: 0, speed: 10 });
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 500, y: 0 }], from: "gm" });
  assert.match([...chat.values()][0].content, /data-action="fp-allow"\s+data-fp-gm="1"/);
});
// B32 Haste Lethargy and B33 area stop card (05d sections 20.2, 20.3)
const SP = await import("../scripts/spells.mjs");
const HASTE_ORIGIN = "Compendium.dnd5e.spells24.Item.phbsplHaste00000";
function hasted(origin = HASTE_ORIGIN) {
  const made = [];
  const actor = { uuid: "Actor.h", items: [], effects: [], statuses: new Set(), collection: { has: () => true }, id: "h", documentName: "Actor",
    createEmbeddedDocuments: async (type, data) => { made.push(...data); return data; } };
  return { made, actor, effect: { name: "Hasted", origin, parent: actor } };
}
await test("B32 hasteLethargy auto: Hasted from the Haste spell ending applies Lethargy", async () => {
  reset(); setSetting("homebrew", true); setSetting("hasteLethargy", "auto");
  const { made, effect } = hasted();
  await SP.onHasteEnd(effect);
  assert.equal(made.length, 1);
  const l = made[0];
  assert.deepEqual([l.name, l.statuses, l.duration.expiry], ["Lethargy", ["incapacitated"], "targetEnd"]);
  assert.deepEqual([l.system.changes[0].key, l.system.changes[0].type, l.system.changes[0].value], ["system.attributes.movement.multiplier", "override", 0]);
});
await test("B32 hasteLethargy manual, house rules off, Potion of Speed origin and a deleted actor apply nothing", async () => {
  reset();
  setSetting("homebrew", true); setSetting("hasteLethargy", "manual");
  let h = hasted(); await SP.onHasteEnd(h.effect); assert.equal(h.made.length, 0, "manual");
  setSetting("hasteLethargy", "auto"); setSetting("homebrew", false);
  h = hasted(); await SP.onHasteEnd(h.effect); assert.equal(h.made.length, 0, "house rules off");
  setSetting("homebrew", true);
  h = hasted("Compendium.dnd5e.equipment24.Item.dmgPotionOfSpeed"); await SP.onHasteEnd(h.effect); assert.equal(h.made.length, 0, "Potion of Speed");
  h = hasted(); h.actor.collection = { has: () => false }; await SP.onHasteEnd(h.effect); assert.equal(h.made.length, 0, "actor deleted");
});
await test("B32 the Haste item's own Lethargy effect is copied, without its _id", async () => {
  reset(); setSetting("homebrew", true); setSetting("hasteLethargy", "auto");
  const { made, actor, effect } = hasted();
  actor.items = [{ name: "Haste", type: "spell", effects: [{ name: "Lethargy", toObject: () => ({ _id: "x1", name: "Lethargy", flags: { own: true } }) }] }];
  await SP.onHasteEnd(effect);
  assert.equal(made.length, 1);
  assert.deepEqual([made[0].flags?.own, "_id" in made[0]], [true, false]);
});
await test("B32 no second Lethargy while one is on the creature", async () => {
  reset(); setSetting("homebrew", true); setSetting("hasteLethargy", "auto");
  const { made, actor, effect } = hasted();
  actor.effects = [{ name: "Lethargy" }];
  await SP.onHasteEnd(effect);
  assert.equal(made.length, 0);
});
await test("B32 a Haste spell cast from a sheet (world item origin) also counts; another item does not", async () => {
  reset(); setSetting("homebrew", true); setSetting("hasteLethargy", "auto");
  globalThis.fromUuidSync = u => ({ "Actor.c.Item.h1": { name: "Haste", type: "spell" }, "Actor.c.Item.p1": { name: "Potion of Speed", type: "consumable" } })[u];
  try {
    let h = hasted("Actor.c.Item.h1"); await SP.onHasteEnd(h.effect); assert.equal(h.made.length, 1, "Haste on a sheet");
    h = hasted("Actor.c.Item.p1"); await SP.onHasteEnd(h.effect); assert.equal(h.made.length, 0, "Potion of Speed on a sheet");
  } finally { delete globalThis.fromUuidSync; }
});
await test("B32 the deleteActiveEffect hook calls onHasteEnd", () => {
  const src = fs.readFileSync(new URL("../scripts/features.mjs", import.meta.url), "utf8");
  assert.match(src, /hook\("deleteActiveEffect"[^\n]*isActiveGM[^\n]*onHasteEnd\(effect\)/);
});
await test("B33 a stop inside Spirit Guardians names the area on the card", async () => {
  reset();
  // Same side as the mover, so leaving its reach asks nobody for an Opportunity Attack.
  const caster = makeToken({ id: "cleric", x: 100, owner: false, disposition: 1 });
  await caster.setFlag("flight-plan", "aura", { id: "spirit-guardians", excluded: [] });
  const pc = makeToken({ id: "pc", x: 0, speed: 30 });
  // 25 ft is inside Speed 30 unhalved: only the area makes it run out.
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 500, y: 0 }], from: "gm" });
  const card = [...chat.values()].find(m => m.flags["flight-plan"].kind === "overspeed");
  assert.ok(card, "a stop card was posted");
  assert.match(card.content, /Movement ran out in Spirit Guardians/);
  assert.match(card.content, /Spirit Guardians halves Speed here/);
  reset();
  const free = makeToken({ id: "pc", x: 0, speed: 30 });
  await E.executePlan({ tokenUuid: free.uuid, waypoints: [{ x: 500, y: 0 }], from: "gm" });
  assert.equal([...chat.values()].filter(m => m.flags["flight-plan"].kind === "overspeed").length, 0, "the same path with no area does not stop");
  reset();
  const slow = makeToken({ id: "pc", x: 0, speed: 10 });
  await E.executePlan({ tokenUuid: slow.uuid, waypoints: [{ x: 500, y: 0 }], from: "gm" });
  const plain = [...chat.values()].find(m => m.flags["flight-plan"].kind === "overspeed");
  assert.match(plain.content, /Movement ran out/);
  assert.doesNotMatch(plain.content, /halves Speed| in Spirit Guardians/, "a stop with no area keeps the plain title");
});
await test("Ask GM to allow: Allow sets the override, Refuse does not", async () => {
  reset();
  const pc = makeToken({ id: "pc", x: 0 });
  const card = await O.onAllowRequest({ tokenUuid: pc.uuid, from: "p1" });
  await O.answerAllow(card, false);
  assert.equal(O.getOverride(pc), null);
  const card2 = await O.onAllowRequest({ tokenUuid: pc.uuid, from: "p1" });
  await O.answerAllow(card2, true);
  assert.equal(O.getOverride(pc).allow, true);
  assert.match(card2.content, /GM: allowed/);
  assert.doesNotMatch(card2.content, /fp-allow-yes/);
});
await test("Heroic Inspiration rerolls one die", () => {
  assert.equal(C.inspiredTotal(8, { faces: [5], kept: 5, mode: null }, 15), 18);
  // Advantage: kept 14, the 3 is rerolled.
  assert.equal(C.inspiredTotal(17, { faces: [14, 3], kept: 14, mode: "advantage" }, 18), 21);
  assert.equal(C.inspiredTotal(17, { faces: [14, 3], kept: 14, mode: "advantage" }, 2), 17);
  // Disadvantage: the 3 is rerolled, then the lower of the new die and the 14 counts.
  assert.equal(C.inspiredTotal(6, { faces: [14, 3], kept: 3, mode: "disadvantage" }, 18), 17);
});
await test("check card: GM Advantage only is passed; fail, reroll, success, Inspiration spent", async () => {
  reset();
  const pc = makeToken({ id: "pc", x: 0 });
  pc.actor.system.attributes.inspiration = true;
  let config;
  pc.actor.rollAbilityCheck = async c => { config = c; return [{ total: 8, hasAdvantage: false, hasDisadvantage: false, dice: [{ results: [{ result: 5, active: true }] }] }]; };
  const msg = await C.postCheckCard(pc, { roll: { type: "ability", key: "str" }, dc: 15, title: "Test" });
  await C.setMode(msg, "advantage");
  await C.rollCheck(msg);
  assert.equal(config.advantage, true);
  assert.ok(!("disadvantage" in config));
  assert.equal(msg.getFlag("flight-plan", "check").result.success, false);
  assert.match(msg.content, /data-value="inspiration\|Scene\.s1\.Token\.pc"/);
  env.queueRolls(15);
  await C.useInspiration(msg);
  const r = msg.getFlag("flight-plan", "check").result;
  assert.deepEqual([r.total, r.success, r.by], [18, true, "inspiration"]);
  assert.equal(msg.getFlag("flight-plan", "check").resolved, false);
  assert.equal(pc.actor.system.attributes.inspiration, false);
  let heard = 0;
  C.checkHandlers.test = () => heard++;
  assert.equal(heard, 0, "the outcome waits for Accept");
  await C.accept(msg);
  assert.deepEqual([msg.getFlag("flight-plan", "check").resolved, heard], [true, 1]);
  delete C.checkHandlers.test;
  await C.decide(msg, false);
  assert.equal(msg.getFlag("flight-plan", "check").result.success, true, "a resolved card is closed");
});
await test("a stranger's roll result is ignored; Give says when it is already held", async () => {
  reset();
  const npc = makeToken({ id: "npc", x: 0, owner: false });
  const msg = await C.postCheckCard(npc, { roll: { type: "save", key: "str" }, dc: 10, title: "Test" });
  await C.applyResult({ messageId: msg.id, total: 20, by: "roll", from: "p1" });
  assert.equal(msg.getFlag("flight-plan", "check").result, null);
  const pc = makeToken({ id: "pc", x: 0 });
  await C.giveInspiration(msg, pc.uuid);
  assert.equal(pc.actor.system.attributes.inspiration, true);
  await C.giveInspiration(msg, pc.uuid);
  assert.match(notes.at(-1).message, /already has Heroic Inspiration/);
});
await test("movement traits: empty list, lookup by whole name", () => {
  assert.equal(TR.TRAITS.length, 0);
  const list = [{ id: "ff", names: ["Feather Fall"] }];
  assert.equal(TR.traitsFor(["feather fall"], list).length, 1);
  assert.equal(TR.actorTraits({ items: [{ name: "Feather" }] }, list).length, 0);
});
await test("hooks: the turn start gives the Reaction back, and a failing handler reaches the logger", async () => {
  reset();
  const gob = makeToken({ id: "gob", x: 0, owner: false });
  F.registerFeatureHooks();
  await R.markReaction(gob, "Parry");
  combat.current = { combatantId: [...combat.combatants.keys()][0], round: combat.round };
  await hooks.get("combatTurnChange")[0](combat, { round: 1, combatantId: "z" }, { round: 1, combatantId: "cb-gob" });
  assert.equal(R.reactionUsed(gob), null);
  await hooks.get("dnd5e.postUseActivity")[0]({ get activation() { throw new Error("boom"); } });
  assert.deepEqual(errors().at(-1), ["dnd5e.postUseActivity", "boom"]);
});

const B = await import("../scripts/blocks.mjs");
const RO = await import("../scripts/roll-options.mjs");
const RT = await import("../scripts/roll-traits.mjs");
const EF = await import("../scripts/effects.mjs");
const who = (o = {}) => ({ items: [], effects: [], flags: {}, inspiration: false, ...o });
const item = (name, max = 0, value = max) => ({ name, uses: { max, value } });
const rolled = (type, success, kept = 5, key = "str") => ({ roll: { type, key }, used: [], result: { total: kept + 3, success, by: "roll", d20: { faces: [kept], kept, mode: null } } });
const ids = list => list.map(t => t.id);
const SELF = { self: true, distance: 0, reactionFree: true };
const OTHER = { self: false, distance: 30, reactionFree: true };

await test("Halfling Luck only on a 1, and never when dnd5e already applies it", () => {
  const h = who({ items: [item("Luck")] });
  assert.deepEqual(ids(RO.optionsFor(rolled("save", false, 1), h, SELF)), ["halfling-luck"]);
  assert.deepEqual(ids(RO.optionsFor(rolled("save", false, 2), h, SELF)), []);
  assert.deepEqual(ids(RO.optionsFor(rolled("save", false, 1), { ...h, flags: { halflingLucky: true } }, SELF)), []);
});
await test("Indomitable: failed saves only, with uses left, adds the Fighter level", () => {
  const h = who({ items: [item("Indomitable", 1)] });
  assert.deepEqual(ids(RO.optionsFor(rolled("save", false), h, SELF)), ["indomitable"]);
  assert.deepEqual(ids(RO.optionsFor(rolled("save", true), h, SELF)), []);
  assert.deepEqual(ids(RO.optionsFor(rolled("ability", false), h, SELF)), []);
  assert.deepEqual(ids(RO.optionsFor(rolled("save", false), who({ items: [item("Indomitable", 1, 0)] }), SELF)), []);
  const t = RT.ROLL_TRAITS.find(x => x.id === "indomitable");
  const r = RO.applyOption(rolled("save", false).result, t, { value: 4, bonus: 9 }, 15);
  assert.deepEqual([r.total, r.success], [16, true]);
});
await test("Reliable Talent: floor only on proficient checks; set, add and subtract change the total", () => {
  const h = who({ items: [item("Reliable Talent")] });
  assert.equal(RO.floorFor({ roll: { type: "skill", key: "ath" }, proficient: true }, h).min, 10);
  assert.equal(RO.floorFor({ roll: { type: "skill", key: "ath" }, proficient: false }, h), null);
  const base = rolled("save", false, 5).result;
  const T2 = id => RT.ROLL_TRAITS.find(x => x.id === id);
  assert.equal(RO.applyOption(base, T2("stroke-of-luck"), {}, 20).total, 23);
  assert.equal(RO.applyOption(base, T2("guarded-mind"), {}, 20).success, true);
  assert.equal(RO.applyOption(base, T2("tactical-mind"), { value: 7 }, 15).success, true);
  assert.equal(RO.applyOption({ ...base, total: 16 }, T2("cutting-words"), { value: 2 }, 15).success, false);
});
await test("other creatures: in range, Reaction free, and each option once", () => {
  const bard = who({ items: [item("Cutting Words"), item("Bardic Inspiration", 3)] });
  const check = rolled("ability", true);
  assert.deepEqual(ids(RO.optionsFor(check, bard, OTHER)), ["cutting-words"]);
  assert.deepEqual(ids(RO.optionsFor(check, bard, { ...OTHER, distance: 65 })), []);
  assert.deepEqual(ids(RO.optionsFor(check, bard, { ...OTHER, reactionFree: false })), []);
  assert.deepEqual(ids(RO.optionsFor({ ...check, used: ["cutting-words"] }, bard, OTHER)), []);
  assert.deepEqual(ids(RO.optionsFor(check, bard, SELF)), []);
});
await test("a card with another creature's option stays open on Accept until the GM resolves", async () => {
  reset();
  const pc = makeToken({ id: "pc", x: 0 });
  const bard = makeToken({ id: "bard", x: 200, owner: false, disposition: -1 });
  bard.actor.items = [{ id: "cw", name: "Cutting Words", system: {} }];
  pc.actor.rollAbilityCheck = async () => [{ total: 18, dice: [{ results: [{ result: 15, active: true }] }] }];
  const msg = await C.postCheckCard(pc, { roll: { type: "ability", key: "str" }, dc: 15, title: "Test" });
  await C.rollCheck(msg);
  assert.match(msg.content, /cutting-words\|Scene\.s1\.Token\.bard/);
  await C.accept(msg);
  assert.equal(msg.getFlag("flight-plan", "check").resolved, false);
  await C.resolveNow(msg);
  assert.equal(msg.getFlag("flight-plan", "check").resolved, true);
});
await test("Shocked: no Opportunity Attack pause, listed on the card; Slow blocks Reactions, other Slowed does not", async () => {
  reset();
  const pc = makeToken({ id: "pc", x: 0 });
  const gob = makeToken({ id: "gob", x: 100, y: 100, owner: false, disposition: -1 });
  gob.actor.effects = [{ name: "Shocked" }];
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 500, y: 0 }], from: "gm" });
  assert.equal(oas().length, 0);
  assert.equal(B.cantOpportunityAttack(gob), "Can't make Opportunity Attacks (Shocking Grasp)");
  gob.actor.effects = [{ name: "Slowed", system: { changes: [{ key: "system.attributes.movement.multiplier" }] } }];
  assert.equal(B.cantReact(gob), null, "Stunning Strike's Slowed");
  gob.actor.effects[0].system.changes.push({ key: "system.attributes.ac.bonus" });
  assert.equal(B.cantReact(gob), "Slow");
  setSetting("movementEffects", false);
  assert.equal(B.cantReact(gob), null);
});
await test("a flag block ends at the start of the target's next turn", async () => {
  reset();
  const pc = makeToken({ id: "pc", x: 0 });
  const gob = makeToken({ id: "gob", x: 100, owner: false });
  await B.addBlock(gob, "oa", "Shocking Grasp", B.timing(gob, "targetStart"));
  await B.expireEffects(combat, { round: 1, turn: 0, combatantId: "cb-pc" }, { round: 1, turn: 1, combatantId: "cb-gob" });
  assert.equal(B.cantOpportunityAttack(gob), null);
});
await test("hit result: natural 20 and 1, AC, and unknown", () => {
  assert.equal(B.hitResult({ isCritical: true, total: 2, options: { target: 30 } }), true);
  assert.equal(B.hitResult({ isFumble: true, total: 30, options: { target: 5 } }), false);
  assert.equal(B.hitResult({ total: 12, options: { target: 12 } }), true);
  assert.equal(B.hitResult({ total: 12, options: {} }), null);
});
await test("expiry times", () => {
  const t = { target: "a", source: "b", round: 1, turn: 0, rounds: 1 };
  const at = (round, turn, tokenId) => ({ round, turn, tokenId });
  const x = (until, p, c) => EF.isExpired({ ...t, until }, p, c);
  assert.equal(x("turnEnd", at(1, 0, "b"), at(1, 1, "a")), true);
  assert.equal(x("sourceStart", at(1, 0, "b"), at(1, 1, "a")), false);
  assert.equal(x("sourceStart", at(1, 1, "a"), at(2, 0, "b")), true);
  assert.equal(x("targetEnd", at(1, 0, "a"), at(1, 1, "b")), false, "not the turn it was set in");
  assert.equal(x("targetEnd", at(2, 0, "a"), at(2, 1, "b")), true);
  assert.equal(x("rounds", at(1, 0, "a"), at(1, 1, "b")), false);
  assert.equal(x("rounds", at(1, 1, "b"), at(2, 0, "a")), true);
  assert.equal(x("removed", at(1, 0, "a"), at(5, 0, "b")), false);
});
await test("Speed changes and which changes count as slowing", () => {
  assert.deepEqual(EF.speedChanges("minus", 15), [{ key: "system.attributes.movement.bonus", type: "add", value: -15 }]);
  for (const k of ["zero", "half", "minus"]) assert.equal(EF.reducesSpeed(EF.speedChanges(k, 10)[0]), true, k);
  assert.equal(EF.reducesSpeed(EF.speedChanges("plus", 10)[0]), false);
  assert.equal(EF.reducesSpeed({ key: "system.attributes.ac.bonus", type: "add", value: -2 }), false);
});
await test("halving area: 10 ft moved then entering leaves 5 ft; doubling charges each foot inside", () => {
  const costs = [0, 5, 10, 15, 20, 25, 30];
  const inside = [false, false, false, true, true, true, true];
  assert.equal(EF.areaReach(costs, inside, { speed: 30 }).end, 3);
  assert.equal(EF.areaReach(costs, inside, { speed: 30, mode: "doubleCost" }).end, 4);
  assert.deepEqual(EF.areaReach(costs, inside, { speed: 30, mode: "doubleCost" }).costs.slice(2, 5), [10, 20, 30]);
});
await test("Spirit Guardians stops the mover, spares a designated creature", async () => {
  reset();
  const pc = makeToken({ id: "pc", x: 0 });
  const cleric = makeToken({ id: "cleric", x: 600, owner: false, disposition: -1 });
  await B.setAura(cleric, "spirit-guardians", []);
  assert.equal(B.slowingAreas(pc).length, 1);
  await E.executePlan({ tokenUuid: pc.uuid, waypoints: [{ x: 600, y: 0 }], from: "gm" });
  assert.equal(pc._source.x, 300, "entering at 15 ft stops at 15 ft");
  assert.equal(T.remainingFor(pc, ["walk"]), 0);
  await B.setAura(cleric, "spirit-guardians", ["pc"]);
  assert.equal(B.slowingAreas(pc).length, 0);
});

await test("PHB: Mage Slayer grants the save success, the Psi Warrior's Guarded Mind does not", () => {
  const check = rolled("save", false, 5, "wis");
  assert.deepEqual(ids(RO.optionsFor(check, who({ items: [item("Mage Slayer", 1)] }), SELF)), ["guarded-mind"]);
  assert.deepEqual(ids(RO.optionsFor(check, who({ items: [item("Guarded Mind")] }), SELF)), []);
});
await test("PHB: Cosmic Omen before the roll only; Bend Luck at any range; Knack needs proficiency", () => {
  const druid = who({ items: [item("Cosmic Omen", 3)] });
  const before = { roll: { type: "save", key: "str" }, used: [], result: null };
  assert.deepEqual(ids(RO.optionsFor(before, druid, OTHER)), ["cosmic-omen-add", "cosmic-omen-sub"]);
  assert.deepEqual(ids(RO.optionsFor(rolled("save", false), druid, OTHER)), []);
  assert.deepEqual(ids(RO.optionsFor(rolled("save", true), who({ items: [item("Bend Luck")] }), { ...OTHER, distance: 200 })), ["bend-luck-add", "bend-luck-sub"]);
  const rogue = who({ items: [item("Psi-Bolstered Knack")] });
  assert.deepEqual(ids(RO.optionsFor({ ...rolled("skill", false, 5, "ste"), proficient: true }, rogue, SELF)), ["psi-knack"]);
  assert.deepEqual(ids(RO.optionsFor(rolled("skill", false, 5, "ste"), rogue, SELF)), []);
});
await test("PHB: penalties apply by themselves, Starry Dragon covers Int and Wis checks only", () => {
  const target = who({ effects: ["Mind Sliver"] });
  const save = { roll: { type: "save", key: "wis" } };
  assert.deepEqual(ids(RO.penaltiesFor(save, target)), ["mind-sliver"]);
  assert.deepEqual(ids(RO.penaltiesFor(save, { ...target, numeric: ["Mind Sliver"] })), []);
  assert.deepEqual(ids(RO.optionsFor(rolled("save", false), target, SELF)), []);
  const dragon = who({ effects: ["Starry Form: Dragon"] });
  assert.equal(RO.floorFor({ roll: { type: "ability", key: "wis" } }, dragon).min, 10);
  assert.equal(RO.floorFor({ roll: { type: "save", key: "wis" } }, dragon), null);
});

/* ---- 0.24.0 route approval, Waiting for you, player Dash (05 section 17b) ---- */
const A = await import("../scripts/approval.mjs");
const { handlers: H } = await import("../scripts/cards.mjs");
const S2 = await import("../scripts/spells.mjs");
const P2 = await import("../scripts/plan.mjs");
const T2 = await import("../scripts/tokens.mjs");
F.registerFeatureSettings();
A.registerApprovalSetting();
A.registerApprovalButtons();
F.registerFeatureButtons();
(await import("../scripts/requests.mjs")).registerRequestButtons();
const asPlayer = async fn => {
  const sent = [];
  env.setUser("p1");
  // Module messages only; the movement log goes to the GM as its own request.
  const undo = catchGMRequests(sent);
  try { await fn(sent); } finally { env.setUser("gm"); undo(); }
};
const turnOf = t => { combat.turnOf(t); setSetting("enabled", true); setSetting("gmProposals", true); };
const routeCards = () => [...chat.values()].filter(m => m.flags["flight-plan"]?.kind === "route");

await test("17b.1 approval on: a player's drag on their turn is saved and sent to the GM, not run", async () => {
  reset();
  const pc = makeToken({ id: "ap1", x: 0 });
  turnOf(pc);
  assert.equal(settingDef("routeApproval").default, true, "routeApproval defaults to on (every move)");
  await asPlayer(async sent => {
    const out = P2.onPreMoveToken(pc, { method: "dragging", pending: { waypoints: [{ x: 300, y: 0 }] } });
    for (let i = 0; i < 3; i++) await tick();
    assert.equal(out, false, "Foundry's own move is stopped");
    assert.deepEqual(sent.map(m => m.type), ["routeRequest"], `messages sent: ${JSON.stringify(sent)}`);
    assert.deepEqual(sent[0].waypoints, [{ x: 300, y: 0 }], "the route travels with the request");
    assert.deepEqual(P2.getPlan(pc)?.legs[0].waypoints, [{ x: 300, y: 0 }], "the drag is kept as the plan");
    assert.equal(A.getRequest(pc)?.id, sent[0].requestId, `request flag waits: ${JSON.stringify(A.getRequest(pc))}`);
  });
  assert.equal(pc._source.x, 0, "not moved");
});

await test("17b.1 approval off: the same drag runs at once (submit), no request", async () => {
  reset();
  const pc = makeToken({ id: "ap2", x: 0 });
  turnOf(pc);
  setSetting("routeApproval", false);
  await asPlayer(async sent => {
    P2.onPreMoveToken(pc, { method: "dragging", pending: { waypoints: [{ x: 300, y: 0 }] } });
    await tick();
    assert.deepEqual(sent.map(m => m.type), ["submit"], `messages sent: ${JSON.stringify(sent)}`);
    assert.equal(A.getRequest(pc), undefined, "no request flag");
  });
});

await test("17b.1 Send to GM (go) asks; Take it back withdraws the request", async () => {
  reset();
  const pc = makeToken({ id: "ap3", x: 0 });
  turnOf(pc);
  await P2.savePlan(pc, [{ waypoints: [{ x: 200, y: 0 }] }]);
  await asPlayer(async sent => {
    await P2.submit(pc);
    assert.deepEqual(sent.map(m => [m.type, m.fromPlan]), [["routeRequest", true]], `sent: ${JSON.stringify(sent)}`);
    const id = A.getRequest(pc)?.id;
    assert.ok(id, "waiting for the GM");
    await A.takeBack(pc);
    assert.equal(A.getRequest(pc), undefined, "request flag gone after Take it back");
    assert.deepEqual(sent.at(-1), { type: "routeWithdraw", tokenUuid: pc.uuid, requestId: id }, "no from: the GM takes the sender from Foundry");
    assert.deepEqual(P2.getPlan(pc)?.legs[0].waypoints, [{ x: 200, y: 0 }], "plan kept");
  });
});

await test("17b.1 GM: route card; Approve runs the leg and closes it; Refuse keeps token and plan", async () => {
  reset();
  const pc = makeToken({ id: "ap4", x: 0 });
  turnOf(pc);
  await P2.savePlan(pc, [{ waypoints: [{ x: 200, y: 0 }] }]);
  const yes = await A.onRouteRequest({ type: "routeRequest", tokenUuid: pc.uuid, waypoints: [{ x: 200, y: 0 }], fromPlan: true, requestId: "r1", from: "p1" });
  assert.equal(yes?.flags["flight-plan"].kind, "route", "route card posted");
  assert.equal(A.getRequest(pc)?.id, "r1", "request flag set by the GM too");
  await H["fp-route-yes"](yes);
  for (let i = 0; i < 5; i++) await tick();
  assert.equal(pc._source.x, 200, `moved after Approve, errors: ${JSON.stringify(errors())}`);
  assert.ok(yes.content.includes("Approved") && !yes.content.includes('data-action="fp-route-yes"'), `card closed: ${yes.content}`);
  assert.equal(A.getRequest(pc), undefined, "request flag cleared");
  await P2.savePlan(pc, [{ waypoints: [{ x: 500, y: 0 }] }]);
  const no = await A.onRouteRequest({ type: "routeRequest", tokenUuid: pc.uuid, waypoints: [{ x: 500, y: 0 }], fromPlan: true, requestId: "r2", from: "p1" });
  await H["fp-route-no"](no);
  await tick();
  assert.equal(pc._source.x, 200, "not moved after Refuse");
  assert.ok(no.content.includes("Refused"), `card says Refused: ${no.content}`);
  assert.deepEqual(P2.getPlan(pc)?.legs[0].waypoints, [{ x: 500, y: 0 }], "plan kept after Refuse");
  assert.equal(A.getRequest(pc), undefined, "request flag cleared after Refuse");
});

await test("17b.1 GM: a request from a user who does not own the token posts nothing", async () => {
  reset();
  const npc = makeToken({ id: "ap5", x: 0, owner: false });
  const out = await A.onRouteRequest({ type: "routeRequest", tokenUuid: npc.uuid, waypoints: [{ x: 100, y: 0 }], requestId: "r3", from: "p1" });
  assert.equal(out, undefined);
  assert.equal(routeCards().length, 0, "no card");
});

await test("17b.1 GM: Change turns the request into a suggestion; Taken back closes the card", async () => {
  reset();
  const pc = makeToken({ id: "ap6", x: 0 });
  turnOf(pc);
  const m = await A.onRouteRequest({ type: "routeRequest", tokenUuid: pc.uuid, waypoints: [{ x: 300, y: 0 }], fromPlan: true, requestId: "r4", from: "p1" });
  await A.changeRoute(m, { open: false });
  assert.deepEqual(pc.getFlag("flight-plan", "proposal")?.legs?.[0]?.waypoints, [{ x: 300, y: 0 }], `proposal: ${JSON.stringify(pc.getFlag("flight-plan", "proposal"))}`);
  assert.ok(!m.content.includes('data-action="fp-route-yes"'), "card closed after Change");
  assert.equal(A.getRequest(pc), undefined, "request flag cleared after Change");
  const m2 = await A.onRouteRequest({ type: "routeRequest", tokenUuid: pc.uuid, waypoints: [{ x: 100, y: 0 }], requestId: "r5", from: "p1" });
  await A.onRouteWithdraw({ type: "routeWithdraw", tokenUuid: pc.uuid, requestId: "r5", from: "p1" });
  assert.ok(m2.content.includes("Taken back"), `card says Taken back: ${m2.content}`);
  assert.equal(pc._source.x, 0, "never moved");
});

await test("24 Change keeps Avoid and note", async () => {
  for (const suggestions of [true, false]) {
    reset();
    try {
      const pc = makeToken({ id: `ap24${suggestions}`, x: 0 });
      turnOf(pc);
      setSetting("gmProposals", suggestions); // after turnOf, which turns suggestions on
      const avoid = { id: "cunning", label: "Disengage (Cunning Action)", cost: "Bonus Action", kind: "disengage" };
      const waypoints = [{ x: 300, y: 0 }];
      await P2.savePlan(pc, [{ waypoints: [{ x: 200, y: 0 }] }], { avoid, note: "over the table" });
      const m = await A.onRouteRequest({ type: "routeRequest", tokenUuid: pc.uuid, waypoints, fromPlan: true, requestId: "r24", from: "p1" });
      await A.changeRoute(m, { open: false });
      const saved = pc.getFlag("flight-plan", suggestions ? "proposal" : "plan");
      assert.deepEqual(saved?.legs?.[0]?.waypoints, waypoints, `suggestions ${suggestions}: the route is saved`);
      assert.deepEqual(saved.avoid, avoid, `suggestions ${suggestions}: Avoid kept`);
      assert.equal(saved.note, "over the table", `suggestions ${suggestions}: note kept`);
      if (!suggestions) assert.equal(pc.getFlag("flight-plan", "proposal"), undefined, "suggestions off: no proposal");
    } finally { setSetting("gmProposals", true); } // as turnOf leaves it
  }
});

await test("17b.1 armed plan at turn start: with approval it becomes a request; without, it runs", async () => {
  reset();
  const pc = makeToken({ id: "ap7", x: 0 });
  turnOf(pc);
  await pc.setFlag("flight-plan", "plan", { legs: [{ waypoints: [{ x: 200, y: 0 }] }], armed: true, by: "p1" });
  await A.runArmed(pc, P2.getPlan(pc));
  for (let i = 0; i < 3; i++) await tick();
  assert.equal(routeCards().length, 1, "route card posted");
  assert.equal(pc._source.x, 0, "not moved yet");
  setSetting("routeApproval", false);
  await A.runArmed(pc, P2.getPlan(pc));
  for (let i = 0; i < 5; i++) await tick();
  assert.equal(pc._source.x, 200, "runs at once when approval is off");
  setSetting("routeApproval", settingDef("routeApproval").default);
  await pc.setFlag("flight-plan", "plan", { legs: [{ waypoints: [{ x: 300, y: 0 }] }], armed: true, by: "gm" });
  await A.runArmed(pc, P2.getPlan(pc));
  for (let i = 0; i < 5; i++) await tick();
  assert.equal(pc._source.x, 300, "a plan the GM made runs without asking");
});

await test("17b.2 Waiting for you: open request cards of every kind, answered ones dropped", () => {
  const card = (id, kind, actions, extra = {}) => ({ id, flags: { "flight-plan": { kind, tokenUuid: `Token.${id}`, ...extra } },
    content: `<div class="fp-buttons">${actions.map(a => `<button type="button" data-action="${a}">x</button>`).join("")}</div>` });
  const msgs = [
    card("a", "route", ["fp-route-show", "fp-route-yes", "fp-route-change", "fp-route-no"]),
    card("b", "extra", ["fp-extra-yes", "fp-extra-no"], { amount: 10 }),
    card("c", "allow", ["fp-allow-yes", "fp-allow-no"]),
    card("d", "wallask", ["fp-wall-answer"]),
    card("e", "back", ["fp-back-yes", "fp-back-no"]),
    { ...card("f", "allow", []), content: "<p><b>GM: refused</b></p>" },
    card("g", "oa", ["fp-continue", "fp-stop"])
  ];
  const list = A.waitingList(msgs, uuid => uuid.replace("Token.", "Tok "));
  assert.deepEqual(list.map(w => w.id), ["a", "b", "c", "d", "e"], `listed: ${JSON.stringify(list)}`);
  assert.deepEqual(list[0].buttons.map(b => b.action), ["fp-route-show", "fp-route-yes", "fp-route-change", "fp-route-no"]);
  assert.ok(list[1].text.includes("Tok b") && list[1].text.includes("10 ft"), `extra line: ${list[1].text}`);
  assert.deepEqual(list[3].buttons.map(b => b.action), ["fp-wall-answer"]);
  assert.equal(A.waitingCount(msgs, "Token.a"), 1, "count per token for the picker");
});

await test("17b.2 answering from the bar closes the card (same handler as the card)", async () => {
  reset();
  const pc = makeToken({ id: "ap8", x: 0 });
  turnOf(pc);
  const m = await A.onRouteRequest({ type: "routeRequest", tokenUuid: pc.uuid, waypoints: [{ x: 100, y: 0 }], requestId: "r6", from: "p1" });
  assert.deepEqual(A.waitingList([...chat.values()]).map(w => w.id), [m.id]);
  await A.answerWaiting(m.id, "fp-route-no");
  assert.deepEqual(A.waitingList([...chat.values()]), [], "gone from Waiting for you");
  assert.ok(m.content.includes("Refused"), "card closed too");
  assert.ok(H["fp-extra-yes"] && H["fp-back-yes"] && H["fp-allow-yes"] && H["fp-wall-answer"], "every Waiting kind has a handler outside main.mjs");
});

await test("17g.4 a route request carries how it is travelled and what is used; Waiting for you shows it", async () => {
  reset();
  const pc = makeToken({ id: "ap10", x: 0 });
  turnOf(pc);
  const avoid = { id: "cunning", label: "Disengage (Cunning Action)", cost: "Bonus Action", kind: "disengage" };
  const waypoints = [{ x: 100, y: 0, action: "walk" }, { x: 300, y: 0, action: "blink", fpTeleport: { id: "misty-step" } }];
  await P2.savePlan(pc, [{ waypoints }], { avoid, note: "over the table" });
  assert.deepEqual(P2.getPlan(pc).avoid, avoid, "the Avoid pick is saved with the plan");
  const m = await A.onRouteRequest({ type: "routeRequest", tokenUuid: pc.uuid, waypoints, requestId: "r7", from: "p1" });
  const want = "Walk, Teleport: Misty Step · Avoid: Disengage (Cunning Action), Bonus Action · Note: over the table";
  assert.equal(m.flags["flight-plan"].how, want, `card flag: ${JSON.stringify(m.flags)}`);
  assert.ok(m.content.includes(`How: ${want}`), `card line: ${m.content}`);
  const line = A.waitingList([...chat.values()], () => "Test Fighter").find(w => w.id === m.id);
  assert.equal(line?.text, `Route: Test Fighter. ${want}`, `Waiting for you: ${JSON.stringify(line)}`);
  // A later save that does not name them keeps them; one that does replaces them.
  await P2.savePlan(pc, [{ waypoints: [{ x: 200, y: 0, action: "walk" }] }]);
  assert.equal(P2.getPlan(pc).note, "over the table", "kept by a save that does not name it");
  await P2.savePlan(pc, [{ waypoints: [{ x: 200, y: 0, action: "walk" }] }], { avoid: null, note: "" });
  assert.equal(A.routeHow(pc, [{ x: 200, y: 0, action: "climb" }]), "Climb", "nothing picked: only how");
  // The player's own Send to GM: the words go on the request flag and in the message, and the GM card uses them.
  await P2.savePlan(pc, [{ waypoints }], { avoid, note: "over the table" });
  await asPlayer(async sent => {
    await A.sendRoute(pc, waypoints);
    assert.equal(sent[0]?.how, want, `message: ${JSON.stringify(sent)}`);
    assert.equal(pc.getFlag("flight-plan", "request")?.how, want, "request flag");
  });
  const m2 = await A.onRouteRequest({ type: "routeRequest", tokenUuid: pc.uuid, waypoints, requestId: "r8", from: "p1", how: "sent words" });
  assert.equal(m2.flags["flight-plan"].how, "sent words", "the GM card uses the words the player sent");
});

await test("17b.3 Dash: button then sheet is one Dash; a second sheet Dash adds; Remove takes one back", async () => {
  reset();
  const pc = makeToken({ id: "ap9", x: 0 });
  turnOf(pc);
  const left = () => T2.remainingFor(pc, ["walk"]);
  assert.equal(left(), 30);
  await S2.onDashMessage({ type: "dash", tokenUuid: pc.uuid, speed: "walk", source: "button", from: "p1" });
  assert.equal(left(), 60, `button Dash adds 30, ledger ${JSON.stringify(T2.ledger(pc))}`);
  await S2.onDashMessage({ type: "dash", tokenUuid: pc.uuid, source: "sheet", from: "p1" });
  assert.equal(left(), 60, `the sheet use of the same Dash adds nothing, ledger ${JSON.stringify(T2.ledger(pc))}`);
  await S2.onDashMessage({ type: "dash", tokenUuid: pc.uuid, source: "sheet", from: "p1" });
  assert.equal(left(), 90, "a second Dash from the sheet (Cunning Action) adds");
  assert.equal(T2.ledger(pc).dashed, true, "marked Dashed");
  await S2.onUndashMessage({ type: "undash", tokenUuid: pc.uuid, from: "p1" });
  assert.equal(left(), 60, "Remove Dash takes one back");
  await S2.onUndashMessage({ type: "undash", tokenUuid: pc.uuid, from: "p1" });
  assert.equal(left(), 30);
  assert.equal(T2.ledger(pc).dashed, false, "no Dash left");
  assert.deepEqual(S2.dashPair([], "sheet", 30), { add: true, dashes: [{ feet: 30, sheet: true }] });
  assert.deepEqual(S2.dashPair([{ feet: 30, sheet: true }], "button", 30), { add: false, dashes: [{ feet: 30, sheet: true, button: true }] });
  assert.deepEqual(S2.dashPair([{ feet: 30, gm: true }], "sheet", 30).add, true, "a GM fix Dash never pairs");
});

await test("17b.3 Dash used on the sheet sends a sheet Dash with the Speed; Disengage sends nothing", async () => {
  reset();
  const pc = makeToken({ id: "ap10", x: 0 });
  turnOf(pc);
  await asPlayer(async sent => {
    await S2.onDashActivity({ name: "Dash", item: { name: "Cunning Action" }, actor: pc.actor });
    assert.deepEqual(sent.map(m => [m.type, m.source, m.speed]), [["dash", "sheet", "walk"]], `sent: ${JSON.stringify(sent)}`);
    sent.length = 0;
    await S2.onDashActivity({ name: "Disengage", item: { name: "Cunning Action" }, actor: pc.actor });
    assert.equal(sent.length, 0, "Disengage is not Dash");
  });
});

await test("B80: every feature file's calls sit in one t.feature that starts with the reset step", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../scripts/selftest.mjs", import.meta.url), "utf8");
  const ids = ["movement", "reactions", "bar", "checks", "holds", "jumps", "teleports", "spells", "mounts", "walls", "mm", "items"];
  const blocks = new Map([...src.matchAll(/^ {2}await t\.feature\("([^"]+)", async \(\) => \{\n([\s\S]*?)^ {2}\}\);$/gm)].map(m => [m[1], m[2]]));
  assert.deepEqual([...blocks.keys()].sort(), [...ids, "scenarios"].sort(), "one block per feature file, plus the scenario builds");
  assert.equal((src.match(/t\.feature\(/g) ?? []).length, ids.length + 1, "no second block for a feature");
  for (const id of ids) assert.ok(blocks.get(id).startsWith(`    await h.resetStep("${id}");\n`), `${id} starts with its reset step: ${blocks.get(id).slice(0, 80)}`);
  let calls = 0;
  for (const id of ids) {
    const imported = src.match(new RegExp(`import \\{([^}]*)\\} from "\\./selftest-${id}\\.mjs"`))?.[1].split(",").map(x => x.trim()) ?? [];
    assert.ok(imported.length, `selftest-${id}.mjs imported`);
    for (const fn of imported) {
      const call = `await ${fn}(t, h);`;
      assert.equal(src.split(call).length - 1, 1, `${fn} called once`);
      assert.ok(blocks.get(id).includes(call), `${fn} is called inside t.feature("${id}")`);
      calls++;
    }
  }
  assert.ok(calls >= 35, `calls checked: ${calls}`);
  assert.ok(blocks.get("scenarios").includes("Scenario builds:"), "the scenario builds are their own feature, so a single-feature run skips them");
  assert.ok(src.indexOf("h.ally = await t.token") < src.indexOf('t.feature('), "the ally is made at setup, not by a feature");
});

await test("B85: in a dry run every bar layout step is not run; asked for layout, they run", async () => {
  const { layoutSteps, hideBarStep, barDrawStep } = await import("../scripts/selftest-bar.mjs");
  const run = async layout => {
    const steps = [];
    const t = {
      layout, notRun: reason => { throw Object.assign(new Error(reason), { notRun: true }); },
      step: async (name, fn) => { steps.push({ name, fn }); }
    };
    const ran = [];
    const h = new Proxy({ barStep: async name => { ran.push(name); } }, { get: (o, k) => k in o ? o[k] : () => {} });
    await layoutSteps(t, h);
    const bar = { name: "x" };
    await hideBarStep(t, { ...bar });
    await barDrawStep(t, { ...bar });
    const outcomes = [];
    for (const st of steps) {
      try { await st.fn(); outcomes.push("ran"); } catch (err) { outcomes.push(err.notRun ? `not run: ${err.message}` : `error: ${err.message}`); }
    }
    return { steps, ran, outcomes };
  };
  globalThis.flightPlanDryRun = true;
  try {
    const off = await run(false);
    assert.equal(off.steps.length, 19, `16 layout steps and 3 bar steps are plain steps in a dry run: ${off.steps.map(st => st.name)}`);
    assert.deepEqual([...new Set(off.outcomes)], ["not run: dry run: bar layout, installed run only"], JSON.stringify(off.outcomes));
    assert.deepEqual(off.ran, [], "no bar step set up");
    globalThis.location = { origin: "file:///no-such-origin" };
    const on = await run(true);
    assert.equal(on.ran.length, 16, `layout: true runs the 16 layout steps (0.49.0 adds the bar name, B124 five readied list steps): ${on.ran}`);
    assert.deepEqual(on.outcomes.filter(o => o.startsWith("not run")), [], JSON.stringify(on.outcomes));
    // title strip, hide bar and bar draws go on to the installed panel, never the branch one (it would draw a second bar).
    const installed = on.outcomes.filter(o => o.includes("no-such-origin/modules/flight-plan/scripts/panel.mjs"));
    assert.equal(installed.length, 3, JSON.stringify(on.outcomes));
    const { readFileSync } = await import("node:fs");
    const read = f => readFileSync(new URL(`../scripts/${f}`, import.meta.url), "utf8");
    // The nine goal bar steps use the same wrapper (not callable here without a world).
    // FP-6: the goal steps moved to selftest-goals*.mjs; the count is over every bar self-test file.
    const barFiles = ["selftest-bar.mjs", "selftest-goals.mjs", "selftest-goals-hinder.mjs", "selftest-goals-allies.mjs", "selftest-goals-views.mjs", "selftest-familiar-view.mjs"];
    assert.equal(barFiles.map(read).join("\n").split("await h.layoutStep(").length - 1, 54, "the 54 goal bar steps are layout steps (0.75.2 moved the familiar sight Apply step to the list form, which reports a dry run as not run itself; B68 adds the mastery and Extra Attack step and the turn row step, B67 three coaching steps six creature window steps and the card and tracker steps, 30D six can't-see-it-now steps, 30E the Sneak Attack reason step, 30F two NPC suggestion steps)");
    assert.equal(read("selftest-bar.mjs").split("assertOneBar(t);").length - 1, 2, "both installed-panel steps check there is one bar");
    assert.ok(read("selftest.mjs").includes("if (dry() && !t.layout && !document.querySelector"), "asked for layout, the picker is pressed: no select fallback");
  } finally { delete globalThis.flightPlanDryRun; delete globalThis.location; }
});

await test("B124: every panel function a bar step calls is one the panel helper hands out", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../scripts/selftest-bar.mjs", import.meta.url), "utf8");
  const given = src.match(/const panelInUse = async [\s\S]*?: \{ ([\w, ]+) \}\);/)[1].split(",").map(n => n.trim());
  const called = [...new Set([...src.matchAll(/\bpanel\.(\w+)\(/g)].map(m => m[1]))];
  assert.ok(called.includes("showBar"), `control: the steps call showBar: ${called}`);
  assert.deepEqual(called.filter(n => !given.includes(n)), [], `handed out: ${given}`);
});

await test("B85: leftBehind lists what differs from setup, and nothing when nothing does", async () => {
  const { leftBehind } = await import("../scripts/selftest.mjs");
  const doc = (name, source, effects = [], items = []) => ({ name, _source: source, actor: { effects: effects.map(n => ({ name: n })), items: items.map(n => ({ name: n })) } });
  const entry = d => ({ doc: d, x: 100, y: 200, elevation: 0, effectNames: "", itemNames: "Dagger" });
  const clean = [doc("Test Fighter", { x: 100, y: 200, elevation: 0 }, [], ["Dagger"]), doc("Test Goblin", { x: 100, y: 200 }, [], ["Dagger"])];
  const cast = clean.map(entry);
  const scene = { tokens: { size: 3 }, drawings: { size: 0 } };
  const setup = { tokens: 3, drawings: 0 };
  assert.deepEqual(leftBehind({ cast, scene, setup, getPlan: () => null }), []);
  clean[0]._source.x = 300;
  clean[1]._source.elevation = 10;
  clean[0].actor.effects.push({ name: "Prone" });
  clean[1].actor.items.length = 0;
  scene.tokens.size = 4; scene.drawings.size = 1;
  const list = leftBehind({ cast, scene, setup, getPlan: d => (d === clean[1] ? {} : null) });
  const text = list.join("; ");
  for (const want of ["Test Fighter x 300 (setup 100)", "Test Goblin elevation 10 (setup 0)", "Prone", "Test Goblin items", "Test Goblin has a plan", "tokens 4 (setup 3)", "drawings 1 (setup 0)"]) {
    assert.ok(text.includes(want), `${want} in: ${text}`);
  }
  assert.equal(list.length, 7, text);
});

/* B101: moving the world clock from a self-test goes through one guard. A day of 24 h, sunrise 6, sunset 18. */
const calendar = { days: { minutesPerHour: 60, secondsPerMinute: 60 }, sunrise: () => 6, sunset: () => 18,
  timeToComponents: s => ({ year: 0, day: Math.floor(s / 86400), hour: Math.floor(s % 86400 / 3600), minute: Math.floor(s % 3600 / 60), second: s % 60 }) };
const NOON = 12 * 3600;
const timed = (name, { trackable = true, ends = true, expired = false, value = Infinity, secondsRemaining } = {}) => ({
  name, isExpiryTrackable: trackable, duration: { expired, value, secondsRemaining },
  isExpiryEvent: event => { assert.equal(event, "updateWorldTime", name); return ends; } });
const holder = (name, effects = [], items = []) => ({ name, effects, items });
const listOf = (tokens, extra = {}) => ({ name: "Map", active: false, isView: false, tokens, ...extra });
const worldOf = ({ actors = [], scenes = [], items = [], now = NOON } = {}) => ({ actors, scenes, items, time: { worldTime: now, calendar } });

await test("B101: timeRisks lists exactly the effects that passing time would end", async () => {
  const { timeRisks } = await import("../scripts/selftest.mjs");
  const hero = holder("Hero", [
    timed("Ends at the limit", { value: 2, secondsRemaining: 120 }),
    timed("Lasts one second more", { value: 3, secondsRemaining: 121 }),
    timed("Counted in turns", { value: 2 }),
    timed("Ends on an event", {}),
    timed("Event that time does not satisfy", { ends: false }),
    timed("Short but time does not end it", { value: 1, secondsRemaining: 6, ends: false }),
    timed("Switched off", { value: 1, secondsRemaining: 6, trackable: false }),
    timed("Already over", { value: 1, secondsRemaining: 0, expired: true })
  ], [{ name: "Ring", effects: [timed("On an item", { value: 1, secondsRemaining: 60 })] }]);
  const loose = holder("Loose Wolf", [timed("Wolf effect", { value: 1, secondsRemaining: 60 })]);
  const linked = holder("Linked", [timed("Never seen through a linked token", {})]);
  const scenes = [listOf([{ name: "Wolf", actorLink: false, actor: loose }, { name: "Linked", actorLink: true, actor: linked }, { name: "Marker", actorLink: false, actor: null }])];
  const items = [{ name: "Loose Potion", effects: [timed("In the sidebar", { value: 1, secondsRemaining: 60 })] }];
  const risks = timeRisks(120, worldOf({ actors: [hero], scenes, items }));
  assert.deepEqual(risks, ["Hero: Ends at the limit", "Hero: Counted in turns", "Hero: Ends on an event", "Hero, Ring: On an item",
    "Loose Wolf: Wolf effect", "Loose Potion: In the sidebar"]);
});

await test("B101: timeRisks refuses to pass sunrise, sunset or midnight (dnd5e gives uses back), and nothing else", async () => {
  const { timeRisks } = await import("../scripts/selftest.mjs");
  const at = (h, m) => timeRisks(120, worldOf({ now: h * 3600 + m * 60 }));
  assert.deepEqual(at(5, 59), ["the clock would pass sunrise"]);
  assert.deepEqual(at(5, 58), ["the clock would pass sunrise"], "landing on it counts");
  assert.deepEqual(at(6, 0), [], "already past it");
  assert.deepEqual(at(17, 59), ["the clock would pass sunset"]);
  assert.deepEqual(at(23, 59), ["the clock would pass midnight"]);
  assert.deepEqual(at(12, 0), []);
});

await test("B101: timeRisks lists a Dark Vision Check light that would burn out", async () => {
  const { timeRisks } = await import("../scripts/selftest.mjs");
  const lit = (name, burn) => ({ name, actorLink: true, flags: { "dark-vision-check": { lit: { name: "Torch", litAt: NOON - 3500, burn } } } });
  const tokens = [lit("Short", 3600), lit("Long", 7200), lit("No end", null), { name: "Dark", actorLink: true, flags: {} }];
  assert.deepEqual(timeRisks(120, worldOf({ scenes: [listOf(tokens, { active: true })] })), ["Short: Torch burns out"]);
  assert.deepEqual(timeRisks(120, worldOf({ scenes: [listOf(tokens, { isView: true })] })), ["Short: Torch burns out"]);
  assert.deepEqual(timeRisks(120, worldOf({ scenes: [listOf(tokens)] })), [], "Dark Vision Check only burns the active or viewed scene");
});

await test("B101: safeAdvance moves the clock and puts it back, uses the last minutes when the next ones would end something, or does not run the step", async () => {
  const { safeAdvance } = await import("../scripts/selftest.mjs");
  const moves = [], saved = { time: game.time, actors: game.actors, scenes: game.scenes, items: game.items };
  const world = worldOf();
  world.time.advance = async s => { moves.push(s); world.time.worldTime += s; };
  Object.assign(game, world);
  const t = { notRun: reason => { throw new Error("NOT RUN " + reason); }, until: async fn => { assert.ok(fn(), "the clock moved"); } };
  try {
    let seen = null;
    await safeAdvance(t, 120, async () => { seen = game.time.worldTime; });
    assert.equal(seen, NOON + 120, "the body runs with the clock moved");
    assert.deepEqual(moves, [120, -120]);
    moves.length = 0;
    await assert.rejects(safeAdvance(t, 120, async () => { throw new Error("boom"); }), /boom/);
    assert.deepEqual(moves, [120, -120], "put back after a failed body");
    moves.length = 0;
    // 0.64.3: when the next 120 s would end something, the last 120 s are used: back, then forward to the present.
    game.actors = [holder("Hero", [timed("Haste", { value: 1, secondsRemaining: 60 })])];
    seen = null;
    await safeAdvance(t, 120, async () => { seen = game.time.worldTime; });
    assert.deepEqual([moves, seen], [[-120, 120], NOON], "Haste is not ended: the clock never passes the present");
    moves.length = 0;
    game.actors = [];
    game.time.worldTime = 23 * 3600 + 59 * 60;
    await safeAdvance(t, 120, async () => { seen = game.time.worldTime; });
    assert.deepEqual([moves, seen], [[-120, 120], 23 * 3600 + 59 * 60], "a minute before midnight: the last 2 minutes, not past midnight");
    moves.length = 0;
    game.time.worldTime = 6 * 3600 + 60;
    await safeAdvance(t, 120, async () => {});
    assert.deepEqual(moves, [120, -120], "a minute after sunrise: forward as usual");
    moves.length = 0;
    game.time.worldTime = 6 * 3600 + 60;
    game.actors = [holder("Hero", [timed("Ends on an event", {})])];
    let ran = false;
    await assert.rejects(safeAdvance(t, 120, async () => { ran = true; }), /NOT RUN world time not advanced, it would end: Hero: Ends on an event; going back first would end: Hero: Ends on an event/);
    assert.deepEqual([moves, ran], [[], false]);
    game.time.worldTime = 6 * 3600 + 60;
    game.actors = [holder("Hero", [timed("Haste", { value: 1, secondsRemaining: 60 })])];
    await assert.rejects(safeAdvance(t, 120, async () => {}), /going back first would end: the clock would pass sunrise/);
    assert.deepEqual(moves, [], "a minute after sunrise with Haste ending: neither window, not run");
    game.time.worldTime = 6 * 3600 + 60;
    game.actors = [];
    await assert.rejects(safeAdvance(t, 120, async () => { throw new Error("boom"); }), /boom/);
    assert.equal(game.time.worldTime, 6 * 3600 + 60, "back where it was after a failed body");
    game.time.worldTime = 5 * 3600 + 59 * 60;
    moves.length = 0;
    await assert.rejects(safeAdvance(t, 120, async () => { throw new Error("boom"); }), /boom/);
    assert.deepEqual([moves, game.time.worldTime], [[-120, 120], 5 * 3600 + 59 * 60], "back path: at the present after a failed body");
    moves.length = 0;
    for (const bad of [0, -60]) await assert.rejects(safeAdvance(t, bad, async () => {}), /forward/);
    assert.deepEqual(moves, []);
  } finally { Object.assign(game, saved); }
});

/** Runs the real suite on a world that accepts anything; features and steps are recorded, their bodies not run. */
async function suiteFeatures(only) {
  const { suite } = await import("../scripts/selftest.mjs");
  const anything = () => {
    const kept = new Map();
    return new Proxy(function () {}, {
      get: (_, k) => {
        if (k === "then") return undefined;
        if (k === Symbol.toPrimitive) return () => 0;
        if (k === Symbol.iterator) return function* () {};
        if (!kept.has(k)) kept.set(k, anything());
        return kept.get(k);
      },
      apply: () => anything()
    });
  };
  const features = [];
  const base = { only, feature: async id => { features.push(id); }, step: async () => {} };
  const t = new Proxy(base, { get: (o, k) => k in o ? o[k] : k === "then" ? undefined : (o[k] = anything()) });
  const names = ["game", "canvas", "CONFIG", "CONST", "foundry", "ui", "Hooks"];
  const had = names.map(n => [n, Object.getOwnPropertyDescriptor(globalThis, n)]);
  try {
    // The kit's own settings store stays, so the GM's setting "Self-test: run every part next time" is read and cleared for real.
    const settings = game.settings;
    const world = anything();
    for (const n of names) Object.defineProperty(globalThis, n, { configurable: true, writable: true, value: n === "game" ? new Proxy(world, { get: (o, k) => (k === "settings" ? settings : o[k]) }) : anything() });
    await suite(t);
  } finally {
    for (const [n, d] of had) { if (d) Object.defineProperty(globalThis, n, d); else delete globalThis[n]; }
  }
  return features;
}
const EVERY_RUN = ["bar", "spells", "jumps", "mm", "items", "scenarios"];

await test("B103: the rare list in the suite is the features marked rare in tests/features.json", async () => {
  const { readFileSync } = await import("node:fs");
  const { RARE } = await import("../scripts/selftest.mjs");
  const map = JSON.parse(readFileSync(new URL("./features.json", import.meta.url), "utf8"));
  const marked = Object.values(map).filter(f => f.rare === true).map(f => f.live);
  assert.deepEqual([...marked].sort(), ["checks", "holds", "mounts", "movement", "reactions", "teleports", "walls"], "marked rare");
  assert.deepEqual([...(RARE ?? [])].sort(), [...marked].sort(), "RARE in selftest.mjs");
});

await test("B103: a run with no part list (the run after a release) leaves the rare parts out", async () => {
  assert.deepEqual((await suiteFeatures(null)).sort(), [...EVERY_RUN].sort());
  assert.deepEqual((await suiteFeatures(undefined)).sort(), [...EVERY_RUN].sort());
});

await test("0.69.2: every self-test file with list-form steps (t.check) is a part that runs in the run after a release", async () => {
  // 0.68.0 and 0.69.0 put their new Monster Manual steps inside the rare parts movement and teleports, so the run after
  // the release left them out and the whisper still read 0 not run.
  const { readdirSync, readFileSync } = await import("node:fs");
  const dir = new URL("../scripts/", import.meta.url);
  // Files whose steps run inside another file's part, as selftest.mjs calls them.
  const PART_OF = { "goals-views": "bar", goals: "bar" };
  const withChecks = readdirSync(dir).filter(f => /^selftest-[\w-]+\.mjs$/.test(f) && readFileSync(new URL(f, dir), "utf8").includes("t.check("))
    .map(f => f.slice("selftest-".length, -".mjs".length)).map(id => PART_OF[id] ?? id);
  assert.ok(withChecks.includes("mm"), `control: the Monster Manual steps are list-form steps: ${withChecks}`);
  const ran = await suiteFeatures(null);
  assert.deepEqual(withChecks.filter(id => !ran.includes(id)), [], `parts run after a release: ${ran}`);
});

await test("0.69.3: with the setting Self-test: run every part next time, the run takes the rare parts too and clears it", async () => {
  const { RARE } = await import("../scripts/selftest.mjs");
  setSetting("selfTestEveryPart", true);
  assert.deepEqual((await suiteFeatures(null)).sort(), [...EVERY_RUN, ...RARE].sort());
  assert.equal(game.settings.get("flight-plan", "selfTestEveryPart"), false, "the run unticks it");
  assert.deepEqual((await suiteFeatures(null)).sort(), [...EVERY_RUN].sort(), "unticked: the rare parts stay out");
});

await test("B103: a run that names a rare part runs it, and no other rare part", async () => {
  // The runner itself skips what only leaves out; the suite only decides about the rare ones.
  assert.deepEqual((await suiteFeatures(["walls"])).sort(), [...EVERY_RUN, "walls"].sort());
  assert.deepEqual((await suiteFeatures(["holds", "bar"])).sort(), [...EVERY_RUN, "holds"].sort());
});

/* ---- B104: fresh creatures per step and waits on the asserted thing (selftest.mjs). ---- */

/** The parts of the runner the helpers use. until() has the shape of usedtp Logger's t.until, with turns instead of time. */
function stepRunner() {
  const world = { SQ: 100, actors: new Map(), scene: { id: "s9", tokens: new Map() }, combat: { combatants: new Map() } };
  const steps = [], log = [];
  let n = 0;
  world.combat.createEmbeddedDocuments = async (type, list) => list.map(d => {
    const c = { id: "c" + ++n, ...d };
    world.combat.combatants.set(c.id, c); log.push(`+${type} ${d.tokenId}`); return c;
  });
  world.combat.deleteEmbeddedDocuments = async (type, ids) => { for (const id of ids) { world.combat.combatants.delete(id); log.push(`-${type}`); } };
  world.scene.deleteEmbeddedDocuments = async (type, ids) => { for (const id of ids) { world.scene.tokens.delete(id); log.push(`-${type}`); } };
  const t = {
    step: async (name, fn) => { steps.push({ name, fn }); },
    actor: async data => {
      const a = { id: "a" + ++n, ...data, delete: async () => { world.actors.delete(a.id); log.push("-Actor"); } };
      world.actors.set(a.id, a); return a;
    },
    token: async (actor, { x, y }) => {
      const d = { id: "t" + ++n, name: actor.name, actorId: actor.id, actor, _source: { x, y } };
      world.scene.tokens.set(d.id, d); return d;
    },
    until: async (fn, message) => {
      for (let i = 0; i < 20; i++) { const v = await fn(); if (v) return v; await tick(); }
      throw new Error(`timed out waiting for ${typeof message === "function" ? message() : message}`);
    }
  };
  const sizes = () => [world.actors.size, world.scene.tokens.size, world.combat.combatants.size];
  return { t, world, steps, log, sizes };
}

await test("B104: a fresh step makes its creatures, with a combatant, and removes them afterwards: combatants, then tokens, then actors", async () => {
  const { freshStep } = await import("../scripts/selftest.mjs");
  const r = stepRunner();
  const own = await r.t.actor({ name: "Shared" });
  await r.t.token(own, { x: 0, y: 0 });
  let inside = null;
  await freshStep(r.t, r.world, "probe", async make => {
    const a = await make({ name: "Fresh A", type: "npc", at: [6, 1] });
    const b = await make({ name: "Fresh B", type: "npc", at: [7, 1], combat: false });
    inside = { sizes: r.sizes(), a: [a._source.x, a._source.y], actorA: a.actor.name, linked: a.actor.prototypeToken?.actorLink, own: b.actor.id !== a.actor.id, extra: "at" in a.actor || "combat" in a.actor,
      fighting: [...r.world.combat.combatants.values()].map(c => [c.tokenId === a.id, c.sceneId, c.actorId === a.actorId, c.initiative]) };
  });
  assert.equal(r.steps[0].name, "probe");
  await r.steps[0].fn();
  assert.deepEqual(inside, { sizes: [3, 3, 1], a: [600, 100], actorA: "Fresh A", linked: true, own: true, extra: false, fighting: [[true, "s9", true, 1]] });
  assert.deepEqual(r.sizes(), [1, 1, 0], "only the shared creature is left");
  assert.deepEqual(r.log.filter(l => l.startsWith("-")), ["-Combatant", "-Token", "-Token", "-Actor", "-Actor"]);
});

await test("B104: every run of a fresh step gets new creatures", async () => {
  const { freshStep } = await import("../scripts/selftest.mjs");
  const r = stepRunner();
  const seen = [];
  const body = async make => { seen.push((await make({ name: "F", at: [1, 1] })).actor.id); };
  await freshStep(r.t, r.world, "one", body);
  await freshStep(r.t, r.world, "two", body);
  for (const s of r.steps) await s.fn();
  assert.equal(new Set(seen).size, 2, `two actors: ${seen}`);
  assert.deepEqual(r.sizes(), [0, 0, 0]);
});

await test("B104: a fresh step that fails still removes its creatures and fails with its own error", async () => {
  const { freshStep } = await import("../scripts/selftest.mjs");
  const r = stepRunner();
  const boom = new Error("boom");
  await freshStep(r.t, r.world, "fails", async make => { await make({ name: "F", at: [1, 1] }); throw boom; });
  await assert.rejects(r.steps[0].fn(), e => e === boom);
  assert.deepEqual(r.sizes(), [0, 0, 0]);
});

await test("B104: a creature that cannot be removed fails the step by name, and the others are still removed", async () => {
  const { freshStep } = await import("../scripts/selftest.mjs");
  const r = stepRunner();
  const body = fail => async make => {
    const a = await make({ name: "Stuck", at: [1, 1] });
    await make({ name: "Loose", at: [2, 1] });
    a.actor.delete = async () => {};
    if (fail) throw new Error("boom");
  };
  await freshStep(r.t, r.world, "stuck", body(false));
  await assert.rejects(r.steps[0].fn(), /left behind: actor Stuck$/);
  assert.deepEqual(r.sizes(), [1, 0, 0]);
  r.world.actors.clear();
  await freshStep(r.t, r.world, "stuck and fails", body(true));
  await assert.rejects(r.steps[1].fn(), /boom; also left behind: actor Stuck$/);
});

await test("B104: a delete that throws is reported with its reason", async () => {
  const { freshStep } = await import("../scripts/selftest.mjs");
  const r = stepRunner();
  await freshStep(r.t, r.world, "refused", async make => {
    const a = await make({ name: "Held", at: [1, 1] });
    a.actor.delete = async () => { throw new Error("no permission"); };
  });
  await assert.rejects(r.steps[0].fn(), /left behind: actor Held \(no permission\)$/);
  assert.deepEqual(r.sizes(), [1, 0, 0]);
});

await test("B104: an actor whose token cannot be made is removed too", async () => {
  const { freshStep } = await import("../scripts/selftest.mjs");
  const r = stepRunner();
  r.t.token = async () => { throw new Error("no token"); };
  await freshStep(r.t, r.world, "half made", async make => { await make({ name: "F", at: [1, 1] }); });
  await assert.rejects(r.steps[0].fn(), /^Error: no token$/);
  assert.deepEqual(r.sizes(), [0, 0, 0]);
  assert.ok(r.log.includes("-Actor"), `the actor was made and deleted: ${r.log}`);
});

await test("B104: waitIs waits for the asserted value itself and says what it saw", async () => {
  const { waitIs } = await import("../scripts/selftest.mjs");
  const { t } = stepRunner();
  let reads = 0;
  await waitIs(t, "speed", () => (++reads < 4 ? 30 : 15), 15);
  assert.equal(reads, 4, "it kept reading until the value came");
  await waitIs(t, "square", () => ({ x: 1, y: 2 }), { x: 1, y: 2 });
  await waitIs(t, "nothing left", () => 0, 0);
  await assert.rejects(waitIs(t, "speed", () => 30, 15), /speed: expected 15, got 30$/);
  await assert.rejects(waitIs(t, "plan", () => undefined, null), /plan: expected null, got undefined$/);
});

await test("B104: waitHas waits until the text has every part", async () => {
  const { waitHas } = await import("../scripts/selftest.mjs");
  const { t } = stepRunner();
  let reads = 0;
  const text = await waitHas(t, "bar", () => (++reads < 3 ? "15 ft left" : "15 ft left, Prone"), ["15 ft", "Prone"]);
  assert.equal(text, "15 ft left, Prone");
  assert.equal(reads, 3);
  await assert.rejects(waitHas(t, "bar", () => "15 ft left", ["15 ft", "Prone"]), /bar: no "Prone" in "15 ft left"$/);
  await assert.rejects(waitHas(t, "bar", () => undefined, ["Prone"]), /bar: no "Prone" in ""$/);
  await assert.rejects(waitHas(t, "bar", () => "anything", []), /bar: no text asked for/);
});

await test("B104: cardSays waits for a new card whose own text is there, not an old or an unfinished one", async () => {
  const { cardSays } = await import("../scripts/selftest.mjs");
  const { t } = stepRunner();
  const old = { id: "old", kind: "check", content: "Allowed" };
  const unfinished = { id: "new", kind: "check", content: "Waiting" };
  const other = { id: "other", kind: "oa", content: "Allowed" };
  const messages = [old, unfinished, other];
  let reads = 0;
  const list = () => { if (++reads === 3) unfinished.content = "Allowed by the GM"; return messages; };
  const found = await cardSays(t, new Set(["old"]), m => m.kind === "check", ["Allowed"], list);
  assert.equal(found, unfinished);
  assert.equal(reads, 3);
  await assert.rejects(cardSays(t, new Set(["old", "new"]), m => m.kind === "check", ["Allowed"], () => messages), /new card saying "Allowed"; new cards that match: none$/);
  await assert.rejects(cardSays(t, new Set(["old"]), m => m.kind === "check", ["Refused"], () => messages), /new card saying "Refused"; new cards that match: "Allowed by the GM"$/);
});

await test("B104: the suite hands the helpers to the feature files", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../scripts/selftest.mjs", import.meta.url), "utf8");
  // The wiring line itself: comments and the probe steps name the helpers too.
  const wired = src.match(/Object\.assign\(h, \{ waitIs,.*\);/)?.[0] ?? "";
  assert.match(wired, /\{ waitIs, waitHas, cardSays, freshStep: \(name, fn\) => freshStep\(t, \{ SQ, scene, combat, actors: game\.actors \}, name, fn\) \}/, `wiring line: ${wired || "none"}`);
});

await test("B104: waitIs refuses a Set or a Map, which compare equal whatever they hold, and tells NaN from null", async () => {
  const { waitIs } = await import("../scripts/selftest.mjs");
  const { t } = stepRunner();
  await assert.rejects(waitIs(t, "statuses", () => new Set(["dead"]), new Set(["prone"])), /statuses: compare a list, not a Set/);
  await assert.rejects(waitIs(t, "flags", () => ({ held: new Map() }), { held: {} }), /flags: compare a list, not a Map/);
  await assert.rejects(waitIs(t, "left", () => NaN, null), /left: expected null, got NaN$/);
  await assert.rejects(waitIs(t, "left", () => null, NaN), /left: expected NaN, got null$/);
  await waitIs(t, "left", () => NaN, NaN);
});

// Last on purpose: dryRunSetup replaces the local message handler and adds a second set of hooks.
await test("dry run: the branch copy hears dnd5e.postUseActivity and records Disengage from Patient Defense (B47)", async () => {
  reset();
  const ft = makeToken({ id: "dfit", x: 0 });
  combat.current = { combatantId: [...combat.combatants.keys()][0], round: combat.round };
  const before = (hooks.get("dnd5e.postUseActivity") ?? []).length;
  const counts = new Map([...hooks].map(([n, fns]) => [n, fns.length]));
  const { dryRunSetup } = await import("../scripts/selftest.mjs");
  try {
    await dryRunSetup();
    // Every handler main.mjs registers is either registered by dryRunSetup or listed here with the reason it is not.
    // Counted per handler, not per name: features.mjs also uses dnd5e.postUseActivity, which hid main's own handler (B47).
    const NOT_IN_DRY_RUN = {
      init: "startup", setup: "startup", ready: "startup",
      canvasReady: "redraws the bar and plan drawings: branch drawing changes are untested in a dry run",
      updateToken: "redraws the bar, plan drawings and the planner: branch drawing changes are untested in a dry run",
      drawToken: "puts the screen-view override on a drawn token (B122): needs the branch install",
      controlToken: "redraws the bar", deleteCombat: "redraws the bar", updateActor: "redraws the bar",
      createChatMessage: "redraws the GM bar's Waiting for you rows (17b.2)", updateChatMessage: "redraws the GM bar's Waiting for you rows (17b.2)",
      deleteChatMessage: "redraws the GM bar's Waiting for you rows (17b.2)",
      updateCombat: "redraws the bar and plan drawings: branch drawing changes are untested in a dry run",
      preMoveToken: "player browsers only: it returns at once for a GM, so no GM run (dry or installed) exercises it",
      combatTurnChange: "turn start runs armed plans: a second copy would run them twice; branch changes here are untested until the installed run"
    };
    const { readFileSync } = await import("node:fs");
    const main = readFileSync(new URL("../scripts/main.mjs", import.meta.url), "utf8");
    const inMain = new Map();
    for (const m of main.matchAll(/\b(?:hook|Hooks\.on|Hooks\.once)\("([^"]+)"/g)) inMain.set(m[1], (inMain.get(m[1]) ?? 0) + 1);
    // What main.mjs registers through shared functions, measured in a separate Hooks mock.
    const shared = new Map(), realHooks = globalThis.Hooks;
    let withoutAreas;
    globalThis.Hooks = { on: n => shared.set(n, (shared.get(n) ?? 0) + 1), once: n => shared.set(n, (shared.get(n) ?? 0) + 1) };
    try {
      F.registerFeatureHooks();
      (await import("../scripts/companions.mjs")).registerCompanionHooks();
      withoutAreas = new Map(shared);
      (await import("../scripts/areas.mjs")).registerAreaHooks();
    } finally { globalThis.Hooks = realHooks; }
    const addedBy = n => (hooks.get(n) ?? []).length - (counts.get(n) ?? 0);
    const short = [...inMain].filter(([n, k]) => !NOT_IN_DRY_RUN[n] && addedBy(n) < k + (shared.get(n) ?? 0))
      .map(([n, k]) => `${n}: main ${k} + shared ${shared.get(n) ?? 0}, dry run added ${addedBy(n)}`);
    assert.deepEqual(short, [], "main.mjs handlers that dryRunSetup neither registers nor lists with a reason");
    // B97: the area hooks are the branch's own in a dry run (main.mjs's combatTurnChange stays out).
    for (const n of ["dnd5e.createMeasuredTemplate", "createRegion", "combatTurnChange", "deleteActiveEffect"]) {
      // features.mjs listens to some of these too: the area handler is the one more.
      const others = withoutAreas.get(n) ?? 0;
      assert.ok(addedBy(n) >= others + 1, `dryRunSetup adds an area handler for ${n}: added ${addedBy(n)}, without areas ${others}`);
    }
    const added = (hooks.get("dnd5e.postUseActivity") ?? []).slice(before);
    assert.ok(added.length > 0, "dryRunSetup registers dnd5e.postUseActivity handlers");
    const activity = { name: "Patient Defense", item: { name: "Monk's Focus" }, actor: ft.actor, consumption: { targets: [] } };
    for (const fn of added) await fn(activity);
    for (let i = 0; i < 5; i++) await tick();
    assert.equal(T.ledger(ft).disengaged, true, `Patient Defense sets disengaged, ledger: ${JSON.stringify(T.ledger(ft))}, errors: ${JSON.stringify(errors())}`);
  } finally { delete globalThis.flightPlanDryRunHooks; delete globalThis.flightPlanDryRun; }
});

await test("B76: a bar step starts clean after an earlier one left a Speed effect: the effect is gone before the fresh turn waits for 30 ft", async () => {
  const { buttonSteps } = await import("../scripts/selftest-bar.mjs");
  const left = { id: "slow", getFlag: (m, k) => k === "speed" };
  const other = { id: "own", getFlag: () => undefined };
  const effects = [left, other];
  const ft = { getFlag: () => undefined, unsetFlag: async () => {}, actor: { effects, deleteEmbeddedDocuments: async (type, ids) => { for (const id of ids) effects.splice(effects.findIndex(e => e.id === id), 1); } } };
  const gt = { getFlag: () => undefined, unsetFlag: async () => {}, actor: { effects: [] } };
  const steps = [];
  const t = { step: async (name, fn) => { steps.push({ name, fn }); } };
  let seen = null;
  const stop = new Error("stop after the fresh turn");
  const h = new Proxy({ ft, gt, SQ: 100, fresh: async () => { seen = effects.map(e => e.id); throw stop; } }, { get: (o, k) => k in o ? o[k] : () => {} });
  const had = globalThis.game;
  globalThis.game = { ...(had ?? {}), settings: { get: () => true } };
  try {
    await buttonSteps(t, h);
    await assert.rejects(steps[0].fn(), stop);
  } finally { globalThis.game = had; }
  assert.deepEqual(seen, ["own"], "only the creature's own effect is left when the fresh turn starts");
});

/* B62: the Table Rules diagonal row. 0 is every diagonal 5 ft, 4 is 5, 10, 5, 5 is 10, 5, 10. */
const settingsWrites = async (world, act) => {
  const writes = [], had = { set: game.settings.set, user: game.user, scenes: game.scenes };
  const resets = [];
  env.resetSettings();
  F.registerFeatureSettings();
  for (const [k, v] of Object.entries(world.settings)) env.store.set(k === "gridDiagonals" ? "core.gridDiagonals" : `flight-plan.${k}`, v);
  game.user = Object.create(had.user, { isActiveGM: { value: world.activeGM ?? true } });
  game.scenes = ["a", "b"].map(id => ({ reset: () => resets.push(id) }));
  game.settings.set = async (m, k, v) => { writes.push(`${m}.${k}=${v}`); env.store.set(`${m}.${k}`, v); };
  try { await act(); } finally { game.settings.set = had.set; game.user = had.user; game.scenes = had.scenes; }
  return { writes, resets };
};
const changed = key => settingDef(key).onChange;

await test("B62 diagonals: what the row writes to Foundry's rule, with the house rule switch on and off", async () => {
  const D = await import("../scripts/diagonals.mjs");
  const want = [["phb", true, 0], ["dmg", true, 4], ["foundry", true, null], ["dmg", false, 0], ["phb", false, null], ["foundry", false, null]];
  for (const [row, homebrew, value] of want) assert.equal(D.coreFor(row, homebrew), value, `row ${row}, switch ${homebrew}`);
});
await test("B62 diagonals: a change in Foundry's own settings moves the row; As set in Foundry never moves", async () => {
  const D = await import("../scripts/diagonals.mjs");
  const want = [["phb", true, 4, "dmg"], ["dmg", true, 0, "phb"], ["dmg", true, 5, "foundry"], ["phb", true, 0, "phb"],
    ["foundry", true, 4, "foundry"], ["foundry", false, 0, "foundry"], ["dmg", false, 0, "dmg"], ["dmg", false, 5, "foundry"], ["phb", false, 4, "foundry"]];
  for (const [row, homebrew, value, next] of want) assert.equal(D.rowAfterCore(row, homebrew, value), next, `row ${row}, switch ${homebrew}, Foundry ${value}`);
});
await test("B62 diagonals: the row is registered As set in Foundry and listed in Table Rules with three choices", async () => {
  env.resetSettings();
  F.registerFeatureSettings();
  const data = settingDef("diagonals");
  assert.deepEqual([data.default, data.scope, Object.keys(data.choices)], ["foundry", "world", ["foundry", "phb", "dmg"]]);
  hubCalls.length = 0; hub.active = true;
  try { F.registerHouseRules(); } finally { hub.active = false; }
  const rule = hubCalls[0][1].rules.find(r => r.key === "diagonals");
  assert.deepEqual([rule.type, rule.label, rule.choices], ["choice", "Diagonal movement", { foundry: "As set in Foundry (default)", phb: "5 ft each", dmg: "Alternate 5 and 10" }]);
});
await test("B62 diagonals: choosing the row writes Foundry's rule only for the active GM with house rules on, and only a change", async () => {
  const run = async world => (await settingsWrites(world, () => changed("diagonals")())).writes;
  assert.deepEqual(await run({ settings: { homebrew: true, diagonals: "dmg", gridDiagonals: 0 } }), ["core.gridDiagonals=4"]);
  assert.deepEqual(await run({ settings: { homebrew: true, diagonals: "phb", gridDiagonals: 4 } }), ["core.gridDiagonals=0"]);
  assert.deepEqual(await run({ settings: { homebrew: true, diagonals: "dmg", gridDiagonals: 4 } }), [], "already so");
  assert.deepEqual(await run({ settings: { homebrew: true, diagonals: "foundry", gridDiagonals: 5 } }), [], "As set in Foundry");
  assert.deepEqual(await run({ settings: { homebrew: false, diagonals: "dmg", gridDiagonals: 5 } }), [], "switch off");
  assert.deepEqual(await run({ settings: { homebrew: true, diagonals: "dmg", gridDiagonals: 0 }, activeGM: false }), [], "another browser");
});
await test("B62 diagonals: the switch going off returns to 5 ft only when the row set 5, 10, 5; going on puts the row back", async () => {
  const run = async world => (await settingsWrites(world, () => changed("homebrew")())).writes;
  assert.deepEqual(await run({ settings: { homebrew: false, diagonals: "dmg", gridDiagonals: 4 } }), ["core.gridDiagonals=0"]);
  assert.deepEqual(await run({ settings: { homebrew: true, diagonals: "dmg", gridDiagonals: 0 } }), ["core.gridDiagonals=4"]);
  assert.deepEqual(await run({ settings: { homebrew: false, diagonals: "foundry", gridDiagonals: 4 } }), [], "your own Foundry choice");
  assert.deepEqual(await run({ settings: { homebrew: false, diagonals: "dmg", gridDiagonals: 5 } }), [], "not the row's value");
  assert.deepEqual(await run({ settings: { homebrew: true, diagonals: "foundry", gridDiagonals: 4 } }), [], "first load");
  assert.deepEqual(await run({ settings: { homebrew: false, diagonals: "dmg", gridDiagonals: 4 }, activeGM: false }), [], "another browser");
});
await test("B62 diagonals: a new Foundry rule rebuilds every scene in every browser; only the active GM moves the row", async () => {
  hooks.drop("createSetting"); hooks.drop("updateSetting");
  F.registerFeatureHooks();
  const fire = (name, key) => Promise.all((hooks.get(name) ?? []).map(f => f({ key })));
  for (const name of ["createSetting", "updateSetting"]) {
    const gm = await settingsWrites({ settings: { homebrew: true, diagonals: "phb", gridDiagonals: 4 } }, () => fire(name, "core.gridDiagonals"));
    assert.deepEqual(gm, { writes: ["flight-plan.diagonals=dmg"], resets: ["a", "b"] }, name);
    const player = await settingsWrites({ settings: { homebrew: true, diagonals: "phb", gridDiagonals: 4 }, activeGM: false }, () => fire(name, "core.gridDiagonals"));
    assert.deepEqual(player, { writes: [], resets: ["a", "b"] }, `${name} in a player's browser`);
    const other = await settingsWrites({ settings: { homebrew: true, diagonals: "phb", gridDiagonals: 4 } }, () => fire(name, "core.time"));
    assert.deepEqual(other, { writes: [], resets: [] }, `${name} of another setting`);
  }
});

await test("B83: the bar redraws when an item is added to, changed on or removed from a creature, not for a world item", async () => {
  for (const n of ["createItem", "updateItem", "deleteItem"]) hooks.drop(n);
  let draws = 0;
  F.registerFeatureHooks(() => { draws++; });
  const onActor = { documentName: "Item", parent: { documentName: "Actor" } };
  const inWorld = { documentName: "Item", parent: null };
  for (const name of ["createItem", "updateItem", "deleteItem"]) {
    assert.ok((hooks.get(name) ?? []).length > 0, `${name} is hooked`);
    draws = 0;
    for (const f of hooks.get(name)) await f(onActor);
    assert.equal(draws, 1, `${name} on a creature's item redraws once`);
    draws = 0;
    for (const f of hooks.get(name)) await f(inWorld);
    assert.equal(draws, 0, `${name} on a world item does not redraw`);
  }
});

await test("Self-tests set the table-rules master switch only through its API, and ask for notices with notice", async () => {
  for (const name of ["selftest-movement.mjs", "selftest-bar.mjs", "selftest-goals.mjs", "selftest-goals-allies.mjs", "selftest-master.mjs"]) {
    const src = fs.readFileSync(new URL(`../scripts/${name}`, import.meta.url), "utf8").replace(/^(export )?const setMaster = .*$/m, "");
    assert.doesNotMatch(src, /settings\.set\("table-rules", "allowHouseRules"/, `${name} writes the master directly`);
    assert.doesNotMatch(src, /whisper: true/, `${name} uses the old whisper option`);
  }
});

await test("FP-2: open requests counted per token in one pass; FP-4: combat-end flags go in one write per scene", async () => {
  const card = (uuid, open = true) => ({ flags: { "flight-plan": { kind: "extra", tokenUuid: uuid } }, content: open ? 'data-action="fp-extra-yes"' : "" });
  const kind = A.waitingList([card("T.a")]).length ? "extra" : null;
  if (kind) {
    const m = A.waitingByToken([card("T.a"), card("T.a"), card("T.b"), card("T.b", false)]);
    assert.deepEqual([...m], [["T.a", 2], ["T.b", 1]]);
    assert.equal(A.waitingCount([card("T.a"), card("T.a")], "T.a"), m.get("T.a"), "same as the per-token count");
  }
  const writes = [];
  const scene = { updateEmbeddedDocuments: async (type, rows) => writes.push([type, rows]) };
  const tok = (id, f) => ({ id, parent: scene, getFlag: (mod, k) => f[k], unsetFlag: async () => { throw new Error("not one at a time"); } });
  await F.dropFlags([tok("a", { drag: { x: 1 }, ready: 1 }), tok("b", {}), tok("c", { wallOnce: { w: 1 } })], ["drag", "ready", "wallOnce"]);
  // Foundry v14's deletion value (_del), not "-=key" keys, which v16 removes.
  assert.deepEqual(writes, [["Token", [
    { _id: "a", "flags.flight-plan.drag": _del, "flags.flight-plan.ready": _del },
    { _id: "c", "flags.flight-plan.wallOnce": _del }
  ]]]);
});
await test("combat-end flags are really gone from the tokens after dropFlags, other flags stay (the _del removal on the kit's documents)", async () => {
  reset();
  const a = makeToken({ id: "fa", x: 0 });
  const b = makeToken({ id: "fb", x: 100 });
  await a.setFlag("flight-plan", "drag", { ids: ["fb"] });
  await a.setFlag("flight-plan", "ready", { trigger: "x" });
  await a.setFlag("flight-plan", "plan", { legs: [] });
  await b.setFlag("flight-plan", "wallOnce", { w: 1 });
  let updates = 0;
  const update = scene.updateEmbeddedDocuments.bind(scene);
  scene.updateEmbeddedDocuments = async (...args) => { updates++; return update(...args); };
  try {
    await F.dropFlags([a, b], ["drag", "ready", "wallOnce"]);
  } finally { delete scene.updateEmbeddedDocuments; }
  assert.equal(updates, 1, "one write for the scene");
  assert.deepEqual([a.getFlag("flight-plan", "drag"), a.getFlag("flight-plan", "ready"), b.getFlag("flight-plan", "wallOnce")], [undefined, undefined, undefined]);
  assert.deepEqual(a.getFlag("flight-plan", "plan"), { legs: [] }, "a flag not in the list stays");
});


/* B127: class features missing after the B43 classes read (05 section 27). */
const CF = await import("../scripts/class-features-core.mjs");
const save = (key = "str", extra = {}) => ({ roll: { type: "save", key }, ability: key, used: [], ...extra });
await test("B127 N1 Indomitable Might: a Strength total below the score is raised to it; other rolls are not", () => {
  const h = C.holderOf({ items: [{ id: "im", name: "Indomitable Might", system: {} }], effects: [], flags: {}, system: { abilities: { str: { value: 20 } } } });
  assert.deepEqual(RO.raiseTotal(save(), h, 14), { total: 20, line: "Indomitable Might: total raised to 20" });
  assert.deepEqual(RO.raiseTotal(save(), h, 22), { total: 22, line: null });
  assert.deepEqual(RO.raiseTotal(save("dex"), h, 14), { total: 14, line: null });
  assert.deepEqual(RO.raiseTotal({ roll: { type: "skill", key: "ath" }, ability: "str", used: [] }, h, 14), { total: 20, line: "Indomitable Might: total raised to 20" });
});
await test("B127 N2 Living Legend: a reroll on a failed save only", () => {
  const h = who({ effects: ["Living Legend"] });
  assert.ok(ids(RO.optionsFor(rolled("save", false), h, SELF)).includes("living-legend"));
  assert.ok(!ids(RO.optionsFor(rolled("save", true), h, SELF)).includes("living-legend"));
  assert.ok(!ids(RO.optionsFor(rolled("ability", false), h, SELF)).includes("living-legend"));
});
await test("B127 N3 Tides of Chaos: offered before the roll while it has a use", () => {
  const before = { roll: { type: "save", key: "str" }, used: [] };
  assert.deepEqual(ids(RO.optionsFor(before, who({ items: [item("Tides of Chaos", 1)] }), SELF)), ["tides-of-chaos"]);
  assert.deepEqual(ids(RO.optionsFor(before, who({ items: [item("Tides of Chaos", 1, 0)] }), SELF)), []);
});
await test("B127 N4 Psychic Defenses and Beguiling Twist: Advantage on a Charmed or Frightened save only", () => {
  for (const name of ["Psychic Defenses", "Beguiling Twist"]) {
    const h = who({ items: [item(name)] });
    assert.equal(RO.autoAdvantage(save("wis", { purpose: "fearSave" }), h), true, name);
    assert.equal(RO.autoAdvantage(save("wis", { purpose: "escape" }), h), false, name);
  }
});
await test("B127 N5 Staggered: Disadvantage on the next save only", () => {
  const actor = used => ({ items: [], flags: {}, effects: [{ name: "Staggered", flags: used ? { "flight-plan": { saveUsed: true } } : {} }] });
  assert.equal(RO.autoDisadvantage(save(), C.holderOf(actor(false))), true);
  assert.equal(RO.autoDisadvantage(save(), C.holderOf(actor(true))), false);
  assert.equal(RO.autoDisadvantage({ roll: { type: "ability", key: "str" }, used: [] }, C.holderOf(actor(false))), false);
});
await test("B127 Fleet Step: a Bonus Action that is not Step of the Wind offers Step of the Wind", () => {
  const items = ["Fleet Step", "Step of the Wind"];
  assert.equal(CF.fleetStepFits(items, { type: "bonus", names: ["Patient Defense"] }), true);
  assert.equal(CF.fleetStepFits(items, { type: "bonus", names: ["Step of the Wind"] }), false);
  assert.equal(CF.fleetStepFits(items, { type: "action", names: ["Attack"] }), false);
  assert.equal(CF.fleetStepFits(["Step of the Wind"], { type: "bonus", names: ["Patient Defense"] }), false);
});
await test("B127 Trickster's Transposition: only Invoke Duplicity of a creature that has it", () => {
  assert.equal(CF.transpositionFits(["Trickster's Transposition"], ["Invoke Duplicity"]), true);
  assert.equal(CF.transpositionFits(["Trickster's Transposition"], ["Turn Undead"]), false);
  assert.equal(CF.transpositionFits([], ["Invoke Duplicity"]), false);
});
await test("B127 Slow Fall: a line on the fall card while the Reaction is unused", () => {
  const h = { items: ["Slow Fall"], monkLevel: 6, reactionUsed: false };
  assert.equal(CF.slowFallLine(h), "Slow Fall: Reaction, use it on the sheet to cut the damage by 30");
  assert.equal(CF.slowFallLine({ ...h, reactionUsed: true }), null);
  assert.equal(CF.slowFallLine({ ...h, items: [] }), null);
});
await test("B127 Dread Ambusher: +10 ft on the first turn only", () => {
  assert.deepEqual(CF.ambushBonus(["Dread Ambusher"], false), { feet: 10, note: "Ambusher's Leap +10 ft" });
  assert.deepEqual(CF.ambushBonus(["Ambusher's Leap"], false), { feet: 10, note: "Ambusher's Leap +10 ft" });
  assert.equal(CF.ambushBonus(["Dread Ambusher"], true), null);
  assert.equal(CF.ambushBonus(["Lucky"], false), null);
});
await test("B127 Steady Aim: a moved rogue is warned; Roving Aim keeps its Speed", () => {
  assert.deepEqual(CF.steadyAim({ moved: 0, roving: false }), { warn: false, slow: true });
  assert.deepEqual(CF.steadyAim({ moved: 5, roving: false }), { warn: true, slow: true });
  assert.deepEqual(CF.steadyAim({ moved: 5, roving: true }), { warn: true, slow: false });
});
await test("B127 Branches of the Tree: raging, can react, within 30 ft, seen, not refused", () => {
  const ok = { has: true, raging: true, incapacitated: false, reactionUsed: false, feet: 25, visible: true, refused: false };
  assert.equal(CF.branchesFit(ok), true);
  for (const bad of [{ has: false }, { raging: false }, { incapacitated: true }, { reactionUsed: true }, { feet: 35 }, { visible: false }, { refused: true }]) {
    assert.equal(CF.branchesFit({ ...ok, ...bad }), false, JSON.stringify(bad));
  }
});
await test("B127 Cloak of Shadows: a turn that ends in a creature's space goes back to the last free one", () => {
  const at = x => ({ x: x * 100, y: 0, elevation: 0 });
  const taken = p => p.x === 100 || p.x === 200;
  assert.deepEqual(CF.cloakReturn([at(0), at(1), at(2)], taken), at(0));
  assert.equal(CF.cloakReturn([at(0), at(1), at(3)], taken), null, "it ends in a free space");
});
const CL = await import("../scripts/class-features.mjs");
await test("B127 N10 Cloak of Shadows: a creature's square does not block and is Difficult Terrain; without it nothing changes", () => {
  reset();
  const monk = makeToken({ id: "cm", x: 0 });
  const gob = makeToken({ id: "cg", x: 100 });
  const space = { i: 0, j: 1, k: 0 };
  const run = () => {
    const block = new Set([{ document: gob }]), rough = new Set();
    CL.cloakBlocking(space, { document: monk }, {}, block);
    CL.cloakDifficult(space, { document: monk }, {}, rough);
    return [block.size, rough.size];
  };
  monk.actor.appliedEffects = [];
  assert.deepEqual(run(), [1, 0], "without the effect");
  monk.actor.appliedEffects = [{ name: "Cloak of Shadows" }];
  assert.deepEqual(run(), [0, 1], "with the effect");
});
await test("B127 a Prone-only preset knocks Prone without moving, and a size limit refuses a bigger creature", async () => {
  reset();
  const { forcedMove } = await import("../scripts/forced.mjs");
  const gob = makeToken({ id: "pg", x: 100 });
  const toggled = [];
  gob.actor.toggleStatusEffect = async (id, o) => { toggled.push([id, o.active]); };
  gob.actor.system.traits = { size: "grg" };
  assert.equal(await forcedMove(gob, { feet: 0, prone: true, maxSize: "huge", label: "Eldritch Smite" }), null);
  assert.deepEqual(toggled, []);
  assert.ok(notes.some(n => JSON.stringify(n).includes("Too big for Eldritch Smite")), JSON.stringify(notes));
  gob.actor.system.traits = { size: "huge" };
  assert.deepEqual(await forcedMove(gob, { feet: 0, prone: true, maxSize: "huge" }), { moved: 0, stoppedBy: null });
  assert.deepEqual(toggled, [["prone", true]]);
  assert.equal(gob._source.x, 100);
});

await test("B127 the Override menu offers Wild Magic Surge only to a creature that has it, and opens it", async () => {
  reset();
  const pc = makeToken({ id: "wm", x: 0 });
  const was = [O.surge.has, O.surge.open, foundry.applications.api.DialogV2.prompt];
  const seen = [], opened = [];
  O.surge.open = async t => { opened.push(t.id); };
  foundry.applications.api.DialogV2.prompt = async o => { seen.push(o.buttons.map(b => b.action)); return o.buttons.some(b => b.action === "surge") ? "surge" : null; };
  try {
    O.surge.has = () => false;
    await O.openOverrideMenu(pc);
    O.surge.has = () => true;
    await O.openOverrideMenu(pc);
  } finally { [O.surge.has, O.surge.open, foundry.applications.api.DialogV2.prompt] = was; }
  assert.equal(seen[0].includes("surge"), false);
  assert.equal(seen[1].includes("surge"), true);
  assert.deepEqual(opened, ["wm"]);
});
