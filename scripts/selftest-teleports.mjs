/*
 * Flight Plan self-test: Planned teleports, passengers and dnd5e's Teleport card.
 * Called by selftest.mjs in the run order; shared helpers come in `h` (built once in selftest.mjs).
 */
import { MODULE_ID } from "./movement-log.mjs";
import { getOverride } from "./override.mjs";
import { savePlan } from "./plan.mjs";
import { pricePlan } from "./pricing.mjs";
import { onTeleported, teleportOn } from "./teleport.mjs";
import { ledger, origin, remainingFor } from "./tokens.mjs";

/** Teleporting (0.15.0). */
export async function teleportSteps(t, h) {
  const { SQ, atXY: at, clear, feat, fighter, ft, goblin, gt, noPause, place, wallAt } = h;
  await t.step("B96 live probe: rerun after a fix", async () => t.ok(false, "deliberate failure for the B96 live row"));
  // Teleporting (0.15.0). The goblin starts diagonal to the fighter, so a teleport away leaves its reach.
  const port = (col, id, extra = {}) => ({ x: col * SQ, y: 5 * SQ, elevation: 0, action: "blink", explicit: true, fpTeleport: { id, ...extra } });
  if (teleportOn()) {
    await t.step("Cloud's Jaunt: 30 ft with no movement used and no pause; 35 ft and an unseen space are red", async () => {
      await clear();
      await place(gt, 2, 6);
      const jaunt = await feat(fighter, "Cloud's Jaunt");
      try {
        t.ok(/range 30 ft/.test(pricePlan(ft, [port(8, "clouds-jaunt")]).why ?? ""), "35 ft is red");
        const wall = await wallAt(4, 0, 4, 10);
        try {
          await t.waitFor(() => /must see/.test(pricePlan(ft, [port(7, "clouds-jaunt")]).why ?? ""), { message: `unseen space is red, got ${pricePlan(ft, [port(7, "clouds-jaunt")]).why}` });
        } finally { await wall.delete(); }
        await t.waitFor(() => pricePlan(ft, [port(7, "clouds-jaunt")]).why === null, { message: `seen space allowed, got ${pricePlan(ft, [port(7, "clouds-jaunt")]).why}` });
        await noPause([port(7, "clouds-jaunt")], 7, 5);
        t.equal(remainingFor(ft, ["walk"]), 30, "no movement used");
      } finally {
        await jaunt.delete();
        await savePlan(ft, []);
      }
    });

    await t.step("Dimension Door: an unseen space works and brings the creature within 5 ft", async () => {
      await clear();
      await place(gt, 2, 6);
      const door = await feat(fighter, "Dimension Door");
      const wall = await wallAt(4, 0, 4, 10);
      try {
        await noPause([port(9, "dimension-door", { passengers: [{ id: gt.id }] })], 9, 5);
        await t.waitFor(() => gt._source.x > 4 * SQ, { timeout: 10000, message: `passenger arrived, at ${gt._source.x / SQ},${gt._source.y / SQ}` });
        t.ok(Math.abs(gt._source.x - ft._source.x) <= SQ && Math.abs(gt._source.y - ft._source.y) <= SQ, "within 5 ft");
        t.equal(remainingFor(ft, ["walk"]), 30, "no movement used");
      } finally {
        await wall.delete();
        await door.delete();
        await savePlan(ft, []);
        await place(gt, 12, 8);
      }
    });
  }
}

/** Teleporting through cards and the bar. */
export async function teleportUiSteps(t, h) {
  const { SQ, barStep, cardButton, clickMap, dialog, dropEffects, feat, fighter, ft, gt, ids, messages, newCard, pause, place, press, run, scene, selectToken: select, cleanStep: step, until, whereLeft: where } = h;
  /* ---- Teleporting (0.15.0) ---- */

  await step("dnd5e's Teleport card button: refused past range, Allow anyway, then it moves with no movement used", async () => {
    const [spell] = await t.items(fighter, "dnd5e.spells24", ["Misty Step"]);
    const activity = spell.system.activities.find(a => a.type === "teleport");
    t.ok(activity, "Misty Step has a Teleport activity");
    // The map click inside core's movement planning can't be faked: a stand-in returns the chosen space.
    let to = null;
    ft.object.planMovement = async () => ({ id: "fp-selftest", origin: origin(ft), destination: { ...origin(ft), ...to, action: "blink" } });
    ft.startMovement = async () => ft.move([{ ...origin(ft), ...to, action: "blink" }], { constrainOptions: { ignoreWalls: true, ignoreCost: true } });
    try {
      const before = ids();
      await activity.use({ consume: false, concentration: { begin: false } }, { configure: false });
      const usage = await until(() => messages().findLast(m => !before.has(m.id) && m.system?.buttons?.some?.(b => b.action === "planTeleport")), "Misty Step card");
      await select(ft);
      to = { x: 9 * SQ, y: 5 * SQ };
      const middle = ids();
      await cardButton(t, usage, "planTeleport");
      const refused = await newCard(middle, "tprefused");
      t.equal(ft._source.x, SQ, "did not move");
      await cardButton(t, refused, "fp-tp-allow");
      await until(() => getOverride(ft)?.allow, "override set");
      await select(ft);
      await cardButton(t, usage, "planTeleport");
      await until(() => ft._source.x === 9 * SQ, () => where(ft));
      await until(() => remainingFor(ft, ["walk"]) === 30, () => where(ft));
    } finally {
      delete ft.object.planMovement;
      delete ft.startMovement;
      await dropEffects(fighter, e => e.statuses.has("concentrating"));
      await spell.delete();
    }
  }, { on: teleportOn() });

  await step("Passenger card: Bring with a map click", async () => {
    await place(gt, 2, 6);
    const door = await feat(fighter, "Dimension Door");
    const start = { x: SQ, y: 5 * SQ, elevation: 0 };
    try {
      await place(ft, 8, 5);
      const before = ids();
      await onTeleported({ tokenUuid: ft.uuid, traitId: "dimension-door", start, to: { x: 8 * SQ, y: 5 * SQ, elevation: 0 }, from: game.user.id });
      const card = await newCard(before, "passengers");
      await cardButton(t, card, "fp-bring");
      await pause(300);
      await clickMap(9, 5);
      await until(() => gt._source.x === 9 * SQ && gt._source.y === 5 * SQ, () => where(gt));
      await until(() => card.content.includes("Brought 1."), () => card.content);
    } finally { await door.delete(); }
  }, { on: teleportOn() });

  await barStep("Bar: GM Teleport with a map click; Effects 'No teleport' makes a planned teleport red", async () => {
    const jaunt = await feat(fighter, "Cloud's Jaunt");
    const to = { x: 5 * SQ, y: 5 * SQ, elevation: 0, action: "blink", explicit: true, fpTeleport: { id: "clouds-jaunt" } };
    try {
      await press(t, "teleport");
      await pause(300);
      await clickMap(4, 5);
      await until(() => ft._source.x === 4 * SQ, () => where(ft));
      await until(() => remainingFor(ft, ["walk"]) === 30, () => `no movement used: ${where(ft)}; counted ${JSON.stringify(ledger(ft).counted ?? null)}; moves ${JSON.stringify((ft.movementHistory ?? []).map(w => [w.movementId, w.action, w.cost]))}`);
      await select(ft);
      await press(t, "effects");
      await dialog(t, { title: "Effects", fields: { what: "noteleport" } });
      await until(() => /Shackles/.test(pricePlan(ft, [to]).why ?? ""), () => `why: ${pricePlan(ft, [to]).why}`);
      await select(ft);
      await press(t, "effects");
      await dialog(t, { title: "Effects", fields: { what: "clear" } });
      await until(() => pricePlan(ft, [to]).why === null, () => `why: ${pricePlan(ft, [to]).why}`);
      const [region] = await scene.createEmbeddedDocuments("Region", [{ name: "no teleport (test)", shapes: [{ type: "rectangle", x: 5 * SQ, y: 5 * SQ, width: SQ, height: SQ }] }]);
      try { await until(() => /blocked by/.test(pricePlan(ft, [to]).why ?? ""), () => `why: ${pricePlan(ft, [to]).why}`); }
      finally { await region.delete(); }
    } finally {
      await dropEffects(fighter, e => e.name === "Dimensional Shackles");
      await jaunt.delete();
    }
  }, { on: teleportOn() });

  await step("A teleport into the air ends in a fall card", async () => {
    const jaunt = await feat(fighter, "Cloud's Jaunt");
    try {
      if (game.settings.get("dnd5e", "disableFalling")) return;
      const before = ids();
      await run([{ x: 3 * SQ, y: 5 * SQ, elevation: 20, action: "blink", explicit: true, fpTeleport: { id: "clouds-jaunt" } }]);
      await newCard(before, "fall", m => m.getFlag(MODULE_ID, "tokenUuid") === ft.uuid);
    } finally {
      await ft.update({ elevation: 0 }, { animate: false });
      await fighter._falling;
      if (fighter.statuses.has("falling")) await fighter.toggleStatusEffect("falling", { active: false });
      await jaunt.delete();
    }
  }, { on: teleportOn() });
}
