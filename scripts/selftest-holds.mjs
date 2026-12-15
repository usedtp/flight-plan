/*
 * Flight Plan self-test: Forced movement, Grappled and Restrained, dragging, Escape Artist.
 * Called by selftest.mjs in the run order; shared helpers come in `h` (built once in selftest.mjs).
 */
import { accept, rollCheck } from "./checks.mjs";
import { suggestPath } from "./compel.mjs";
import { isDisengaged, setDisengaged } from "./disengage.mjs";
import { forcedMove, swapPlaces, usePreset } from "./forced.mjs";
import { PRESETS } from "./hold-core.mjs";
import { reactionUsed } from "./reaction.mjs";
import { grappleOn, holdsOn, keepHold, onDragMessage, onEscapeMessage } from "./grapple.mjs";
import { MODULE_ID } from "./movement-log.mjs";
import { pricePlan } from "./pricing.mjs";
import { remainingFor, speedFor } from "./tokens.mjs";
import { withDiagonals } from "./selftest-movement.mjs";

/** Forced movement, Grappled and Restrained, dragging (0.11.0). */
export async function holdSteps(t, h) {
  const { SQ, atXY: at, card, drop, east, effectOn, fighter, ft, goblin, grappled, gt, held, noPause, oaCards, place, side, sits, turnOf } = h;
  await t.step("a push of 10 ft uses no movement and provokes nothing; a pull stops next to the source", async () => {
    await side();
    const before = oaCards();
    await forcedMove(ft, { from: gt, feet: 10 });
    await sits(ft, 5, 5);
    t.equal(remainingFor(ft, ["walk"]), 30, "still 30 ft");
    t.equal(oaCards(), before, "no Opportunity Attack card");
    await forcedMove(ft, { from: gt, feet: 30, direction: "toward" });
    await sits(ft, 3, 5);
  });

  await t.step("a push stops at a wall", async () => {
    await side();
    const [wall] = await ft.parent.createEmbeddedDocuments("Wall", [{ c: [6 * SQ, 4 * SQ, 6 * SQ, 7 * SQ] }]);
    try {
      const r = await forcedMove(ft, { from: gt, feet: 20 });
      t.equal(r.stoppedBy, "wall", "stopped by the wall");
      await sits(ft, 5, 5);
    } finally { await wall.delete(); }
  });

  // asserts: scripts/hold-core.mjs:144 (stop square), scripts/forced.mjs:114 (moved), scripts/compel.mjs:58 (compelled end), scripts/forced.mjs:54 (displace, no movement used)
  await t.step("B110 diagonal push and compelled path follow the grid's rule: 5 ft diagonals and 5, 10, 5", async () => {
    // The goblin is north-west of the fighter at column 3 row 3. `to` is the column and row the fighter ends on.
    const rules = [
      { rule: CONST.GRID_DIAGONALS.EQUIDISTANT, rows: [{ push: 10, to: 5, moved: 10, path: 15, pathTo: 6 }, { push: 30, to: 9, moved: 30, path: 30, pathTo: 9 }] },
      { rule: CONST.GRID_DIAGONALS.ALTERNATING_1, rows: [{ push: 10, to: 5, moved: 15, path: 15, pathTo: 5 }, { push: 30, to: 7, moved: 30, path: 30, pathTo: 7 }] }
    ];
    for (const r of rules) {
      await withDiagonals(t, h, r.rule, async () => {
        for (const row of r.rows) {
          // Placed on the goblin's turn, so no movement is used.
          await side();
          await turnOf(gt);
          await place(gt, 2, 2);
          await place(ft, 3, 3);
          await turnOf(ft);
          await t.until(() => remainingFor(ft, ["walk"]) === 30, () => `30 ft at the start of the turn; ${remainingFor(ft, ["walk"])} ft is left`, { timeout: 10000 });
          const path = suggestPath(ft, { kind: "away", source: gt.id }, row.path);
          t.equal(JSON.stringify(path.map(p => [p.x / SQ, p.y / SQ])), JSON.stringify([[row.pathTo, row.pathTo]]), `rule ${r.rule}: compelled path of ${row.path} ft`);
          const got = await forcedMove(ft, { from: gt, feet: row.push, noAsk: true });
          t.equal(JSON.stringify([got.moved, got.stoppedBy]), JSON.stringify([row.moved, null]), `rule ${r.rule}: ${row.push} ft push: ${JSON.stringify(got)}`);
          await sits(ft, row.to, row.to);
          t.equal(remainingFor(ft, ["walk"]), 30, `rule ${r.rule}: a push uses no movement`);
        }
      });
    }
  });

  await t.step("swapping places costs the mover 5 ft", async () => {
    await side();
    await swapPlaces(ft, gt, { cost: true });
    await sits(ft, 2, 5);
    await sits(gt, 3, 5);
    t.equal(remainingFor(ft, ["walk"]), 25, "25 ft left");
  });

  await t.step("Grappled: the holder and DC are read, and an Escape success ends it", async () => {
    await side();
    t.fixDice(0.53);
    const effect = await grappled(fighter, goblin, 10);
    await t.until(() => holdsOn(ft)[0]?.source === gt.id && holdsOn(ft)[0]?.dc === 10, "held by the goblin, DC 10");
    t.equal(speedFor(fighter, ["walk"]), 0, "Speed 0");
    const msg = await onEscapeMessage({ tokenUuid: ft.uuid, effectId: effect.id, skill: "ath", from: game.user.id });
    await rollCheck(msg, { dialog: { configure: false } });
    await t.until(() => msg.getFlag(MODULE_ID, "check").result, "roll recorded", { timeout: 10000 });
    await accept(msg);
    await t.until(() => !held(ft), "grapple ended", { timeout: 10000 });
  });

  await t.step("a grapple ends when the grappler is out of range, and the GM can keep it", async () => {
    await side();
    await grappled(fighter, goblin);
    await t.until(() => holdsOn(ft)[0]?.range === 5 && fighter.effects.contents.some(e => e.getFlag(MODULE_ID, "hold")), "hold stored, range 5 ft");
    await gt.update({ x: 8 * SQ }, { animate: false });
    await t.until(() => !held(ft), "grapple ended", { timeout: 10000 });
    const msg = await t.until(() => card("holdend"), "ended card");
    await keepHold(msg);
    await t.until(() => held(ft), "grapple kept");
    await drop(fighter);
  });

  await t.step("Drag: 10 ft costs 20, the grappled goblin follows, and Over capacity caps Speed at 5", async () => {
    await side();
    await grappled(goblin, fighter);
    await t.until(() => holdsOn(gt)[0]?.source === ft.id, "held by the fighter");
    await onDragMessage({ tokenUuid: ft.uuid, targetId: gt.id, on: true, from: game.user.id });
    t.equal(pricePlan(ft, [east(5)]).cost, 20, "cost");
    await noPause([east(5)], 5, 5);
    await sits(gt, 4, 5);
    await t.until(() => remainingFor(ft, ["walk"]) === 10, () => `10 ft left, got ${remainingFor(ft, ["walk"])}`, { timeout: 10000 });
    t.ok(held(gt), "still grappled");
    await onDragMessage({ tokenUuid: ft.uuid, over: true, from: game.user.id });
    t.equal(remainingFor(ft, ["walk"]), 0, "over capacity: nothing left of 5 ft");
    await onDragMessage({ tokenUuid: ft.uuid, over: false, from: game.user.id });
    await onDragMessage({ tokenUuid: ft.uuid, targetId: gt.id, on: false, from: game.user.id });
  });

  await t.step("an Incapacitated grappler lets go", async () => {
    await side();
    await grappled(goblin, fighter);
    await t.until(() => held(gt), "goblin grappled");
    try {
      await fighter.toggleStatusEffect("incapacitated", { active: true });
      await t.until(() => !held(gt), "grapple ended", { timeout: 10000 });
    } finally { await fighter.toggleStatusEffect("incapacitated", { active: false }); }
  });

  await t.step("a Net restraint is DC 10 Athletics and another creature may help", async () => {
    await side();
    const effect = await effectOn(fighter, { name: "Net", statuses: ["restrained"] });
    try {
      await t.until(() => holdsOn(ft)[0]?.dc === 10, "DC 10");
      const h = holdsOn(ft)[0];
      t.ok(h.skills.includes("ath") && h.helper, "Athletics, with help");
    } finally { await effect.delete(); }
  });

  // B43 28.1 L5: a preset with a size limit refuses a bigger creature and knocks a smaller one Prone in place.
  // asserts: scripts/forced.mjs usePreset (presetRefusal), scripts/hold-core.mjs knock-prone-med
  await h.freshStep("B43 L5 knock-prone-med: a Large creature is refused, a Medium one falls Prone and stays put", async make => {
    const source = await make({ name: "B43 Source", at: [1, 9] });
    const big = await make({ name: "B43 Large", at: [3, 9], system: { traits: { size: "lg" } } });
    const small = await make({ name: "B43 Medium", at: [5, 9], system: { traits: { size: "med" } } });
    const preset = PRESETS.find(p => p.id === "knock-prone-med");
    const warned = [];
    const warn = ui.notifications.warn;
    ui.notifications.warn = text => { warned.push(String(text)); };
    try { t.ok(!(await usePreset(big, preset, { from: source })), "refused"); } finally { ui.notifications.warn = warn; }
    t.ok(warned.some(w => w.includes("Too big for")), `the reason is Too big for: ${warned.join("; ")}`);
    t.ok(!big.actor.statuses.has("prone"), "the Large creature is not Prone");
    const was = [small._source.x, small._source.y].join();
    await usePreset(small, preset, { from: source });
    await t.until(() => small.actor.statuses.has("prone"), "the Medium creature is Prone");
    t.equal([small._source.x, small._source.y].join(), was, "it did not move");
  });

  // B43 28.1 L6: Grasping Tendrils pulls the creature next to the source and Grapples it at DC 15.
  // asserts: scripts/forced.mjs usePreset (grapple), scripts/grapple.mjs holdsOn
  await h.freshStep("B43 L6 Tramontane: pulled to 5 ft and Grappled, escape DC 15", async make => {
    const { SQ } = h;
    const source = await make({ name: "B43 Wearer", at: [1, 9] });
    const target = await make({ name: "B43 Pulled", at: [6, 9] });
    await usePreset(target, PRESETS.find(p => p.id === "tramontane"), { from: source });
    await t.until(() => target._source.x === 2 * SQ && target._source.y === 9 * SQ, "5 ft from the wearer");
    await t.until(() => holdsOn(target).some(x => x.kind === "grappled" && x.dc === 15 && x.source === source.id), "Grappled by the wearer, DC 15");
  });

  // B43 28.1 L7: Stand as One lets a friend with the feat stop a forced move.
  // asserts: scripts/forced.mjs forcedMove (Stand as One card), answerStandOne
  await h.freshStep("B43 L7 Stand as One: Stop keeps the creature in place and uses the friend's Reaction", async make => {
    const shover = await make({ name: "B43 Shover", at: [1, 9] });
    const target = await make({ name: "B43 Shoved", at: [3, 9], prototypeToken: { disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY } });
    const ally = await make({ name: "B43 Stander", at: [3, 10], prototypeToken: { disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY } });
    await ally.actor.createEmbeddedDocuments("Item", [{ name: "Stand as One", type: "feat" }]);
    const was = [target._source.x, target._source.y].join();
    await forcedMove(target, { from: shover, feet: 10 });
    const msg = await t.until(() => game.messages.contents.findLast(m => m.getFlag(MODULE_ID, "kind") === "standone"), "the Stand as One card");
    await h.cardButton(t, msg, "fp-standone");
    await t.until(() => reactionUsed(ally), "the friend's Reaction is used");
    t.equal([target._source.x, target._source.y].join(), was, "the creature did not move");
  });
}

/** Escape Artist sets Disengaged. */
export async function escapeArtistStep(t, h) {
  const { feat, fighter, ft, cleanStep: step, until } = h;
  await step("Escape Artist sets Disengaged with Grappling on and with it off", async () => {
    const was = game.settings.get(MODULE_ID, "grapple");
    const [item] = await fighter.createEmbeddedDocuments("Item", [{
      name: "Boon of Speed", type: "feat",
      system: { activities: { fptestescape0001: { _id: "fptestescape0001", type: "utility", name: "Escape Artist", activation: { type: "bonus" } } } }
    }]);
    try {
      for (const on of [true, false]) {
        await game.settings.set(MODULE_ID, "grapple", on);
        t.equal(grappleOn(), on, "setting applied");
        await item.system.activities.get("fptestescape0001").use({ subsequentActions: false, consume: false }, { configure: false });
        await until(() => isDisengaged(ft), `Disengaged with Grappling ${on ? "on" : "off"}`);
        await setDisengaged(ft, false, "self-test");
      }
    } finally {
      await game.settings.set(MODULE_ID, "grapple", was);
      await item.delete();
    }
  });
}
