// Monster leaps (0.50.0): Leap, Standing Leap, Running Leap and Deadly Leap from the 2024 Monster Manual.
// Run: node --test --test-reporter=spec tests/leap.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { flightWorld, GRID } from "./support/world.mjs";

const env = flightWorld();
const L = await import("../scripts/leap-core.mjs");
const P = await import("../scripts/pricing.mjs");
const JM = await import("../scripts/jump.mjs");
const LP = await import("../scripts/leaps.mjs");
const { handlers } = await import("../scripts/cards.mjs");
const { registerLeapButtons } = LP;
registerLeapButtons(fn => fn);

// Monster Manual wording, as dnd5e keeps it in the item description.
const TEXT = {
  leap: "<p>The bulette jumps up to 30 feet by spending 10 feet of movement.</p>",
  kreen: "<p>The thri-kreen jumps up to 15 feet by spending 5 feet of movement.</p>",
  frog: "<p>The frog’s Long Jump is up to 10 feet and its High Jump is up to 5 feet with or without a running start.</p>",
  toad: "<p>The toad’s Long Jump is up to 20 feet and its High Jump is up to 10 feet with or without a running start.</p>",
  lion: "<p>With a 10-foot running start, the lion can Long Jump up to 25 feet.</p>",
  deadly: "<p>The bulette spends 5 feet of movement to jump to a space within 15 feet that contains one or more Large or smaller creatures. <em>Dexterity Saving Throw</em>: DC 15, each creature in the bulette’s destination space.</p>"
};
const feat = (name, text = "") => ({ name, type: "feat", system: { description: { value: text } } });

test("reads each leap's numbers from the item's text", () => {
  assert.deepEqual(L.leapTraits([{ name: "Leap", text: TEXT.leap }]).leap, { feet: 30, cost: 10 });
  assert.deepEqual(L.leapTraits([{ name: "Leap", text: TEXT.kreen }]).leap, { feet: 15, cost: 5 });
  assert.deepEqual(L.leapTraits([{ name: "Standing Leap", text: TEXT.frog }]).standing, { long: 10, high: 5 });
  assert.deepEqual(L.leapTraits([{ name: "Running Leap", text: TEXT.lion }]).running, { runUp: 10, long: 25 });
  assert.deepEqual(L.leapTraits([{ name: "Deadly Leap", text: TEXT.deadly }]).deadly, { cost: 5, range: 15, maxSize: "lg" });
});

test("an item with no text gets the Monster Manual's numbers for that creature", () => {
  assert.deepEqual(L.leapTraits([{ name: "Leap" }], "Barlgura").leap, { feet: 40, cost: 10 });
  assert.deepEqual(L.leapTraits([{ name: "Leap" }], "Bullywug Warrior").leap, { feet: 30, cost: 10 });
  assert.deepEqual(L.leapTraits([{ name: "Standing Leap" }], "Frog").standing, { long: 10, high: 5 });
  assert.deepEqual(L.leapTraits([{ name: "Standing Leap" }], "Giant Toad").standing, { long: 20, high: 10 });
  assert.deepEqual(L.leapTraits([{ name: "Deadly Leap (Recharge 5-6)" }]).deadly, { cost: 5, range: 15, maxSize: "lg" });
  assert.deepEqual(L.leapTraits([{ name: "Bite" }]), { leap: null, standing: null, running: null, deadly: null });
});

test("Standing Leap sets both jumps with or without a run-up; Running Leap only after its run-up", () => {
  const standing = { standing: { long: 20, high: 10 } };
  assert.equal(L.leapLimit(4, { kind: "long", ran: 0, traits: standing }), 20);
  assert.equal(L.leapLimit(1, { kind: "high", ran: 0, traits: standing }), 10);
  const running = { running: { runUp: 10, long: 25 } };
  assert.equal(L.leapLimit(17, { kind: "long", ran: 10, traits: running }), 25);
  assert.equal(L.leapLimit(8.5, { kind: "long", ran: 5, traits: running }), 8.5, "standing stays half the Strength score");
  assert.equal(L.leapLimit(6, { kind: "high", ran: 10, traits: running }), 6, "High Jump unchanged");
  assert.equal(L.leapLimit(30, { kind: "long", ran: 0, traits: standing }), 30, "a trait never lowers a limit");
});

test("Leap is used only when a normal jump can't reach and the leap can", () => {
  const leap = { feet: 30, cost: 10 };
  assert.equal(L.useLeap(leap, { length: 15, limit: 17 }), false);
  assert.equal(L.useLeap(leap, { length: 25, limit: 9.5 }), true);
  assert.equal(L.useLeap(leap, { length: 35, limit: 9.5 }), false);
  assert.equal(L.useLeap(null, { length: 25, limit: 9.5 }), false);
});

test("Deadly Leap: range, once a turn, and a Large or smaller creature to land on", () => {
  const d = { cost: 5, range: 15, maxSize: "lg" };
  assert.equal(L.deadlyWhy(d, { length: 15, occupants: ["med"] }), null);
  assert.equal(L.deadlyWhy(d, { length: 15, occupants: null }), null, "occupants not known yet");
  assert.equal(L.deadlyWhy(d, { length: 20, occupants: ["med"] }), "Deadly Leap 20 ft: limit 15 ft");
  assert.equal(L.deadlyWhy(d, { length: 15, occupants: ["med"], used: true }), "Deadly Leap: already used this turn");
  assert.match(L.deadlyWhy(d, { length: 15, occupants: [] }), /lands on a creature \(Large or smaller\)/);
  assert.match(L.deadlyWhy(d, { length: 15, occupants: ["huge"] }), /lands on a creature/);
  assert.equal(L.deadlyWhy(null, { length: 5 }), "No Deadly Leap");
});

// The planner on a 5 ft grid (100 px squares).
const at = (x, y = 0) => ({ x: x * GRID, y: y * GRID, elevation: 0 });
const walk = x => ({ ...at(x), action: "walk" });
const jump = (x, kind = "long") => ({ ...at(x), action: "jump", fpJump: kind });
function creature(scene, id, { str = 10, items = [], name = id, size = "med", x = 0, y = 0, width = 1, speed = 30 } = {}) {
  const t = env.mover(scene, {
    id, x: x * GRID, y: y * GRID, width, height: width, owner: false, speed,
    actor: { name, items, system: { abilities: { str: { value: str, mod: Math.floor((str - 10) / 2) } }, traits: { size } } }
  });
  t._findSupportingSurface = () => ({ elevation: 0 });
  return t;
}

test("Running Leap: a lion long jumps 25 ft after 10 ft, and only 8.5 ft standing", () => {
  const scene = env.gridScene();
  const lion = creature(scene, "lion", { str: 17, name: "Lion", speed: 50, items: [feat("Running Leap", TEXT.lion)] });
  const run = P.pricePlan(lion, [walk(2), jump(7)]);
  assert.equal(run.why, null, run.why);
  assert.equal(run.marks[1].text, "25 ft long jump, running (limit 25)");
  assert.match(P.pricePlan(lion, [jump(2)]).why, /Long Jump 10 ft: limit 8\.5 ft/);
});

test("Standing Leap: a giant toad long jumps 20 ft with no run-up", () => {
  const scene = env.gridScene();
  const toad = creature(scene, "toad", { str: 15, name: "Giant Toad", items: [feat("Standing Leap", TEXT.toad)] });
  const p = P.pricePlan(toad, [jump(4)]);
  assert.equal(p.why, null, p.why);
  assert.equal(p.marks[0].text, "20 ft long jump, standing (limit 20)");
});

test("Leap (Bonus Action): a 30 ft standing jump costs 10 ft, once a leg; a short jump doesn't use it", () => {
  const scene = env.gridScene();
  const bulette = creature(scene, "bul", { str: 19, name: "Bulette", items: [feat("Leap", TEXT.leap)] });
  const p = P.pricePlan(bulette, [jump(6)]);
  assert.equal(p.why, null, p.why);
  assert.equal(p.cost, 10);
  assert.equal(p.marks[0].text, "30 ft Leap (Bonus Action) for 10 ft");
  assert.ok(p.jumps[0].leap, "the jump records the leap");
  const short = P.pricePlan(bulette, [jump(1)]);
  assert.equal(short.jumps[0].leap, null, "a 5 ft jump is a normal jump");
  const twice = P.pricePlan(bulette, [jump(6), jump(12)]);
  assert.equal(twice.jumps[1].leap, null, "the Bonus Action is spent on the first");
  assert.match(twice.why, /Long Jump 30 ft: limit 19 ft/);
});

test("Leap is not offered once the Bonus Action leap is used this turn", async () => {
  const scene = env.gridScene();
  const bulette = creature(scene, "bul2", { str: 19, name: "Bulette", items: [feat("Leap", TEXT.leap)] });
  const { updateLedger } = await import("../scripts/tokens.mjs");
  await updateLedger(bulette, { set: { leapUsed: true } });
  assert.match(P.pricePlan(bulette, [jump(6)]).why, /limit 9\.5 ft/);
  assert.doesNotMatch(JM.limitText(bulette, "long"), /Leap \(Bonus Action\)/);
});

test("Deadly Leap: lands in a goblin's space 15 ft away for 5 ft; an empty square or 20 ft is red", () => {
  const scene = env.gridScene();
  const bulette = creature(scene, "bul3", { str: 19, name: "Bulette", size: "lg", width: 2, items: [feat("Deadly Leap", TEXT.deadly)] });
  creature(scene, "gob", { x: 3, y: 0, name: "Goblin", size: "sm" });
  const p = P.pricePlan(bulette, [jump(3, "deadly")]);
  assert.equal(p.why, null, p.why);
  assert.equal(p.occupied, null, "landing on creatures is the point");
  assert.equal(p.cost, 5);
  assert.equal(p.marks[0].text, "15 ft Deadly Leap (Action) for 5 ft");
  assert.match(P.pricePlan(bulette, [{ ...jump(3, "deadly"), y: 3 * GRID }]).why, /lands on a creature/);
  assert.match(P.pricePlan(bulette, [jump(4, "deadly")]).why, /Deadly Leap 20 ft: limit 15 ft/);
});

test("Deadly Leap can't land on a Huge creature", () => {
  const scene = env.gridScene();
  const bulette = creature(scene, "bul4", { str: 19, size: "lg", width: 2, items: [feat("Deadly Leap", TEXT.deadly)] });
  creature(scene, "giant", { x: 3, y: 0, size: "huge", width: 3 });
  assert.match(P.pricePlan(bulette, [jump(3, "deadly")]).why, /Large or smaller/);
});

test("after a Deadly Leap the GM card offers a 5 ft push for each creature landed on; the push moves it away", async () => {
  const scene = env.gridScene();
  const bulette = creature(scene, "bul5", { str: 19, name: "Bulette", size: "lg", width: 2, items: [feat("Deadly Leap", TEXT.deadly)] });
  const gob = creature(scene, "gob5", { x: 3, y: 0, name: "Goblin", size: "sm" });
  bulette.x = 3 * GRID;
  const steps = [at(0), at(3)];
  const jumps = [{ from: 0, to: 1, deadly: { cost: 5, range: 15, maxSize: "lg" }, leap: null }];
  const card = await LP.afterLeaps(bulette, jumps, 1, steps);
  assert.ok(card, "a card is posted");
  assert.match(card.content, /landed on gob5/);
  assert.match(card.content, /data-action="fp-deadly-push"/);
  const { ledger } = await import("../scripts/tokens.mjs");
  assert.equal(ledger(bulette).deadlyUsed, true, "the Action is marked used");
  const button = { dataset: { value: gob.uuid } };
  const result = await handlers["fp-deadly-push"](card, button);
  assert.ok(result && !result.pending, `pushed: ${JSON.stringify(result)}`);
  // The bulette's centre is down and right of the goblin's: away is up and left.
  assert.ok(gob.x < 3 * GRID && gob.y < 0, `goblin moved away from the bulette: ${gob.x}, ${gob.y}`);
  assert.doesNotMatch(card.content, /data-action="fp-deadly-push"/, "its button is gone");
});

test("no card when nothing was landed on, and Leap marks the Bonus Action", async () => {
  const scene = env.gridScene();
  const bulette = creature(scene, "bul6", { str: 19, size: "lg", width: 2 });
  const jumps = [{ from: 0, to: 1, leap: { feet: 30, cost: 10 } }, { from: 1, to: 2, deadly: { cost: 5, range: 15, maxSize: "lg" } }];
  assert.equal(await LP.afterLeaps(bulette, jumps, 2, [at(0), at(6), at(9)]), null);
  const { ledger } = await import("../scripts/tokens.mjs");
  assert.equal(ledger(bulette).leapUsed, true);
});

test("the How row offers Deadly Leap only to a creature that has it", async () => {
  const PE = await import("../scripts/planner-edit.mjs");
  const scene = env.gridScene();
  const bulette = creature(scene, "bul7", { items: [feat("Deadly Leap", TEXT.deadly)] });
  const goblin = creature(scene, "gob7");
  assert.ok(PE.howChoices(bulette, { jumping: true }).some(([v]) => v === "deadlyjump"));
  assert.ok(!PE.howChoices(goblin, { jumping: true }).some(([v]) => v === "deadlyjump"));
  assert.match(JM.limitText(bulette, "deadly"), /Deadly Leap \(Action\): 5 ft of movement to land on creatures up to 15 ft away/);
});

// dnd5e 6.1.2's own Bulettes (packs/_source/actors24 and monsters, monstrosity/bulette.yml): the numbers sit in enrichers.
const DND5E = {
  leap24: "<p>The [[lookup @name lowercase]]{monster} jumps up to [[lookup @range.value activity=C28C43DeD8iFtZMe]] feet by [[lookup @activation.condition activity=C28C43DeD8iFtZMe]].</p>",
  standing14: "<p>The [[lookup @name lowercase]]{monster}'s &amp;reference[long jump] is up to 30 feet and its &amp;reference[high jump] is up to 15 feet, with or without a running start.</p>"
};

test("dnd5e's enriched text: lookups and references resolve to plain words", () => {
  const acts = { C28C43DeD8iFtZMe: { range: { value: "30" }, activation: { condition: "spending 10 feet of movement" } } };
  const lookup = (path, id) => path.split(".").reduce((o, k) => o?.[k], acts[id]);
  assert.equal(L.resolveText(DND5E.leap24, lookup), "<p>The monster jumps up to 30 feet by spending 10 feet of movement.</p>");
  assert.match(L.resolveText(DND5E.standing14), /long jump is up to 30 feet and its high jump is up to 15 feet/);
});

test("traitsOf reads dnd5e's 2024 Leap from its activity and the 2014 Standing Leap from its references", async () => {
  const actor = env.actor({ id: "dnd5eBulette", name: "Bulette", type: "npc" });
  await actor.createEmbeddedDocuments("Item", [
    { name: "Leap", type: "feat", system: { description: { value: DND5E.leap24 },
      // Not the default 30 and 10, so the numbers can only come from the activity.
      activities: { C28C43DeD8iFtZMe: { range: { value: "40" }, activation: { condition: "spending 15 feet of movement" } } } } },
    { name: "Standing Leap", type: "feat", system: { description: { value: DND5E.standing14 } } }
  ]);
  const traits = JM.traitsOf(actor);
  assert.deepEqual(traits.leap, { feet: 40, cost: 15 });
  assert.deepEqual(traits.standing, { long: 30, high: 15 });
});
