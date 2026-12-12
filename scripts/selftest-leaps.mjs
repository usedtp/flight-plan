/*
 * Flight Plan self-test: monster leaps (0.50.0, 2024 Monster Manual). Called by selftest.mjs after the jump steps;
 * shared helpers come in `h` (built once in selftest.mjs).
 */
import { jumpingOn, traitsOf } from "./jump.mjs";
import { pricePlan } from "./pricing.mjs";

export async function leapSteps(t, h) {
  const { SQ, east, fighter, ft, gt, place, cleanStep: step } = h;
  // Monster leaps (0.50.0): the 2024 Monster Manual wording, read from the item's description.
  await step("Monster leaps: Leap 30 ft for 10, Running Leap 25 ft, Deadly Leap lands on the goblin for 5 ft", async () => {
    const str = fighter.system.abilities.str.value;
    await fighter.update({ "system.abilities.str.value": 16 });
    const leap = (col, kind = "long", row = 5) => ({ x: col * SQ, y: row * SQ, elevation: 0, action: "jump", explicit: true, fpJump: kind });
    const text = words => ({ description: { value: `<p>${words}</p>` } });
    const made = await fighter.createEmbeddedDocuments("Item", [
      { name: "Leap", type: "feat", system: text("The test creature jumps up to 30 feet by spending 10 feet of movement.") },
      { name: "Running Leap", type: "feat", system: text("With a 10-foot running start, the test creature can Long Jump up to 25 feet.") },
      { name: "Deadly Leap", type: "feat", system: text("The test creature spends 5 feet of movement to jump to a space within 15 feet that contains one or more Large or smaller creatures.") }
    ]);
    try {
      const traits = traitsOf(fighter);
      t.ok(traits.leap?.feet === 30 && traits.leap?.cost === 10, `Leap read from the description: ${JSON.stringify(traits.leap)}`);
      t.equal(traits.deadly?.range, 15, "Deadly Leap range read");
      const big = pricePlan(ft, [leap(7)]);
      t.ok(big.why === null && big.cost === 10 && !!big.jumps[0]?.leap, `30 ft standing uses Leap for 10 ft: ${big.why}, ${big.cost}`);
      const run = pricePlan(ft, [east(3), leap(7)]);
      t.ok(run.why === null && run.jumps[0]?.limit === 25, `Long Jump limit 25 ft after a 10 ft run-up: ${run.why}, limit ${run.jumps[0]?.limit}`);
      await place(gt, 4, 5);
      const land = pricePlan(ft, [leap(4, "deadly")]);
      t.ok(land.why === null && land.cost === 5 && !land.occupied, `lands on the goblin for 5 ft: ${land.why}, ${land.cost}`);
      t.ok(/lands on a creature/.test(pricePlan(ft, [leap(3, "deadly")]).why ?? ""), "an empty square is red");
    } finally {
      for (const item of made) await item.delete();
      await fighter.update({ "system.abilities.str.value": str });
      await place(gt, 12, 8);
    }
  }, { on: jumpingOn() });

  // What dnd5e's own monster data looks like: a Bulette from a dnd5e compendium, if there is one.
  await step("Monster leaps: a dnd5e compendium Bulette's items give Leap and Deadly Leap", async () => {
    let found = null;
    // The 2024 pack (actors24) first: the 2014 Bulette has Standing Leap and an older Deadly Leap, not the 2024 Leap.
    const packs = game.packs.filter(p => p.documentName === "Actor" && p.metadata.packageName === "dnd5e");
    for (const pack of [...packs.filter(p => /24/.test(p.collection)), ...packs.filter(p => !/24/.test(p.collection))]) {
      const entry = (await pack.getIndex()).find(e => e.name === "Bulette");
      if (entry) { found = await pack.getDocument(entry._id); break; }
    }
    if (!found) return t.ok(true, "no Bulette in dnd5e's compendiums: nothing to read");
    const names = found.items.map(i => i.name).filter(n => /leap/i.test(n));
    const traits = traitsOf(found);
    t.ok(!!traits.leap && !!traits.deadly, `Bulette (${found.pack}) items ${JSON.stringify(names)} read as ${JSON.stringify(traits)}`);
    t.equal(`${traits.leap?.feet}/${traits.leap?.cost}`, "30/10", `Leap read from dnd5e's own text and activity (${found.pack})`);
  }, { on: jumpingOn() });
}
