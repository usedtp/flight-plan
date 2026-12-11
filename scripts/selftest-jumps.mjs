/*
 * Flight Plan self-test: Long and High Jump, the Jump spell, jump features and the bar's jump buttons.
 * Called by selftest.mjs in the run order; shared helpers come in `h` (built once in selftest.mjs).
 */
import { decide } from "./checks.mjs";
import { setDisengaged } from "./disengage.mjs";
import { running } from "./execute.mjs";
import { cantJump, jumpingOn, limitFor } from "./jump.mjs";
import { MODULE_ID } from "./movement-log.mjs";
import { savePlan } from "./plan.mjs";
import { pricePlan } from "./pricing.mjs";
import { ledger, remainingFor, turnKey, updateLedger } from "./tokens.mjs";
import { fallSettled } from "./compat.mjs";

/** Jumping (0.14.0). */
export async function jumpSteps(t, h) {
  const { SQ, arrives, card, clear, east, effectOn, feat, fighter, ft, run, upright } = h;

  // Jumping (0.14.0). The fighter has Strength 16: Long Jump 16 ft, High Jump 6 ft; half when standing.
  const leap = (col, kind = "long", elevation = 0) => ({ x: col * SQ, y: 5 * SQ, elevation, action: "jump", explicit: true, fpJump: kind });
  if (jumpingOn()) {
    await fighter.update({ "system.abilities.str.value": 16 });

    await t.step("Long Jump: 15 ft running is fine, 20 ft is red, standing is 8 ft; a high jump reaches 6 ft", async () => {
      await clear();
      const ok = pricePlan(ft, [east(3), leap(6)]);
      t.ok(ok.why === null && ok.jumps[0]?.running, `15 ft running allowed (${ok.why})`);
      t.equal(ok.cost, 25, "each foot jumped costs a foot");
      t.ok(/limit 16 ft/.test(pricePlan(ft, [east(3), leap(7)]).why ?? ""), "20 ft is red");
      t.ok(/limit 8 ft/.test(pricePlan(ft, [leap(3)]).why ?? ""), "standing 10 ft is red");
      t.ok(pricePlan(ft, [east(3), leap(3, "high", 6)]).why === null, "6 ft up running");
      t.ok(/limit 3 ft/.test(pricePlan(ft, [leap(1, "high", 4)]).why ?? ""), "4 ft up standing is red");
    });

    await t.step("a High Jump with no ledge comes back down: no Falling, 16 of 30 ft used", async () => {
      await clear();
      const before = card("fall")?.id;
      await run([east(3), leap(3, "high", 6)]);
      await arrives(3, 5);
      await t.until(() => remainingFor(ft, ["walk"]) === 14, () => `14 ft left, got ${remainingFor(ft, ["walk"])}`, { timeout: 10000 });
      t.equal(ft._source.elevation, 0, "back on the ground");
      await fallSettled(fighter);
      t.ok(!fighter.statuses.has("falling") && card("fall")?.id === before, "no fall");
    });

    await t.step("no jumping while Prone; Athlete stands up for 5 ft", async () => {
      await clear();
      const athlete = await feat(fighter, "Athlete");
      try {
        await fighter.toggleStatusEffect("prone", { active: true });
        t.equal(cantJump(ft, true), "Prone", "picker disabled");
        t.ok(/Prone/.test(pricePlan(ft, [leap(2)]).why ?? ""), "red while Prone");
        t.equal(pricePlan(ft, [east(2, 5, { fpBefore: "stand" })]).standCost, 5, "Athlete");
      } finally {
        await upright();
        await athlete.delete();
      }
    });

    await t.step("the Jump spell: one jump of 30 ft for 10 ft", async () => {
      await clear();
      const spell = await effectOn(fighter, { name: "Jump" });
      try {
        const p = pricePlan(ft, [leap(7)]);
        t.ok(p.why === null, `allowed (${p.why})`);
        t.equal(p.cost, 10, "10 ft");
      } finally { await spell.delete(); }
    });

    await t.step("a Long Jump into Difficult Terrain asks DC 10 Acrobatics; a failure is Prone", async () => {
      await clear();
      t.equal(pricePlan(ft, [leap(2)]).jumps[0]?.difficult, false, "clear ground is not difficult");
      const [region] = await ft.parent.createEmbeddedDocuments("Region", [{
        name: "FP test rubble", shapes: [{ type: "rectangle", x: 2 * SQ, y: 5 * SQ, width: SQ, height: SQ }],
        behaviors: [{ type: "dnd5e.difficultTerrain", system: {} }]
      }]);
      try {
        await t.until(() => pricePlan(ft, [leap(2)]).jumps[0]?.difficult, "landing seen as Difficult Terrain");
        t.equal(pricePlan(ft, [leap(2)]).cost, 5, "the ground under a jump is not priced");
        await run([leap(2)]);
        await arrives(2, 5);
        const msg = await t.until(() => game.messages.contents.findLast(m => m.getFlag(MODULE_ID, "check")?.purpose === "jumpLand"
          && m.getFlag(MODULE_ID, "tokenUuid") === ft.uuid), "landing check card", { timeout: 10000 });
        await decide(msg, false);
        await t.until(() => fighter.statuses.has("prone"), "Prone", { timeout: 10000 });
      } finally {
        await upright();
        await region.delete();
        await savePlan(ft, []);
      }
    });
    await fighter.update({ "system.abilities.str.value": 10 });
  }
}

/** Jumping through the bar and cards. */
export async function jumpUiSteps(t, h) {
  const { SQ, ally: at, barStep, dialog, dropEffects, east, feat, fighter, ft, ids, key, newCard, press, selectToken: select, cleanStep: step, until, useActivity } = h;
  /* ---- Jumping (0.14.0) ---- */

  await barStep("Bar: Jump x and Obstacle check", async () => {
    await press(t, "jumpx");
    await dialog(t, { title: "Jump distance", fields: { x: 2 } });
    await until(() => ledger(ft).jumpMultiplier === 2, () => `multiplier ${ledger(ft).jumpMultiplier}`);
    await savePlan(ft, [{ waypoints: [{ x: 3 * SQ, y: 5 * SQ, elevation: 0, action: "jump", explicit: true, fpJump: "long" }] }]);
    await select(ft);
    const before = ids();
    await press(t, "obstacle");
    const card = await newCard(before, "check", m => m.getFlag(MODULE_ID, "check")?.purpose === "obstacle");
    t.equal(card.getFlag(MODULE_ID, "check").dc, 10, "DC 10");
    // Leave no multiplier behind for later steps.
    await ft.unsetFlag(MODULE_ID, "ledger");
  }, { on: jumpingOn() });

  await step("A new turn's ledger does not bring back an earlier turn's Jump x", async () => {
    await ft.setFlag(MODULE_ID, "ledger", { key: "earlier-turn", bonus: 0, extra: 0, notes: [], jumpMultiplier: 2, jumpDouble: true });
    t.equal(ft.getFlag(MODULE_ID, "ledger")?.jumpMultiplier, 2, "earlier turn's entry stored");
    await updateLedger(ft, { note: "self-test" });
    const now = ft.getFlag(MODULE_ID, "ledger");
    t.ok(now.key === turnKey() && now.notes.includes("self-test"), `written for this turn: ${JSON.stringify(now)}`);
    t.ok(now.jumpMultiplier === undefined && now.jumpDouble === undefined, `earlier entries gone: ${JSON.stringify(now)}`);
    await ft.unsetFlag(MODULE_ID, "ledger");
  });

  await step("Step of the Wind (Focus Point) doubles the jump; Peerless Athlete adds 10 ft", async () => {
    const str = fighter.system.abilities.str.value;
    await fighter.update({ "system.abilities.str.value": 16 });
    const made = await fighter.createEmbeddedDocuments("Item", [{
      name: "Test Focus", type: "feat",
      system: { activities: { fptestwind000001: { _id: "fptestwind000001", type: "utility", name: "Step of the Wind (Focus Point)", activation: { type: "bonus" },
        consumption: { targets: [{ type: "itemUses", target: "", value: "1" }] } } } }
    }, {
      name: "Peerless Athlete", type: "feat",
      system: { activities: { fptestpeerless01: { _id: "fptestpeerless01", type: "utility", activation: { type: "bonus" } } } }
    }]);
    const use = (name, id) => useActivity(made, name, id);
    try {
      t.equal(limitFor(ft, "long", true), 16, "16 ft before");
      await use("Test Focus", "fptestwind000001");
      await until(() => limitFor(ft, "long", true) === 32, () => `32 ft, got ${limitFor(ft, "long", true)}`);
      await use("Peerless Athlete", "fptestpeerless01");
      await until(() => limitFor(ft, "long", true) === 42, () => `42 ft, got ${limitFor(ft, "long", true)}`);
    } finally {
      await setDisengaged(ft, false, "self-test");
      await dropEffects(fighter, e => e.name === "Peerless Athlete");
      for (const item of made) await item.delete();
      await fighter.update({ "system.abilities.str.value": str });
    }
  }, { on: jumpingOn() });

  await step("Boots of Striding and Springing: 30 ft for 10; a ledge is caught; house rule 'a fall'", async () => {
    const str = fighter.system.abilities.str.value;
    await fighter.update({ "system.abilities.str.value": 16 });
    const was = { homebrew: game.settings.get(MODULE_ID, "homebrew"), highJumpDescent: game.settings.get(MODULE_ID, "highJumpDescent") };
    const leap = (col, kind = "long", elevation = 0) => ({ x: col * SQ, y: 5 * SQ, elevation, action: "jump", explicit: true, fpJump: kind });
    try {
      const [boots] = await t.items(fighter, "dnd5e.equipment24", ["Boots of Striding and Springing"]);
      await boots.update({ "system.equipped": true });
      try {
        const p = pricePlan(ft, [leap(7)]);
        t.equal(p.why, null, "30 ft allowed with the boots");
        t.equal(p.cost, 10, "costs 10 ft");
      } finally { await boots.delete(); }
      const ledge = pricePlan(ft, [east(3), leap(3, "high", 8), east(3, 5, { action: "climb", elevation: 8 })]);
      t.ok(ledge.jumps[0]?.caught && !ledge.jumps[0].why, `ledge caught at 8 ft: ${JSON.stringify(ledge.jumps)}`);
      const down = () => pricePlan(ft, [east(3), leap(3, "high", 6)]).steps.some(w => w.fpDown);
      t.ok(down(), "default: comes back down");
      await game.settings.set(MODULE_ID, "homebrew", true);
      await game.settings.set(MODULE_ID, "highJumpDescent", "fall");
      t.ok(!down(), "house rule: no free way down");
    } finally {
      await game.settings.set(MODULE_ID, "homebrew", was.homebrew);
      await game.settings.set(MODULE_ID, "highJumpDescent", was.highJumpDescent);
      await fighter.update({ "system.abilities.str.value": str });
    }
  }, { on: jumpingOn() });
}
