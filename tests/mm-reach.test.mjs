// 0.69.0: 2024 Monster Manual teleports the reader missed, pushes and pulls as Forced move presets, charge riders on
// monster attacks and Slowing Breath's lost Reactions. Real dnd5e 2024 monsters where the SRD has them; the wording of
// Monster Manual-only traits is tested as plain text in this test's own words.
// Run: node --test --test-reporter=spec tests/mm-reach.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { dnd5e2024 } from "usedtp-logger/test-kit";
import { flightWorld, GRID, MODULE } from "./support/world.mjs";
import { catchGMRequests } from "./support/foundry.mjs";

const env = flightWorld();
for (const key of ["featureMoves", "movementEffects"]) {
  game.settings.register(MODULE, key, { scope: "world", config: false, type: Boolean, default: true });
}
const TC = await import("../scripts/teleport-core.mjs");
const TP = await import("../scripts/teleport.mjs");
const HC = await import("../scripts/hold-core.mjs");
const B = await import("../scripts/blocks.mjs");
const SP = await import("../scripts/spells.mjs");
const SC = await import("../scripts/spell-core.mjs");

let n = 0;
function monster(scene, name, { x = 0, y = 0, disposition = -1 } = {}) {
  const t = env.mover(scene, { id: `r${++n}`, x: x * GRID, y: y * GRID, disposition, owner: false, actor: dnd5e2024("monsters", name) });
  for (const it of t.actor.items) env.liveActivities(it);
  return t;
}
const ids = list => list.map(t => t.id);

test("MM teleports: Arcane Prowl (Sphinx of Valor), Balor's Teleport and Tree Stride (Dryad) are offered, with their ranges", () => {
  const scene = env.gridScene();
  const sphinx = TP.teleportsOf(monster(scene, "Sphinx of Valor"));
  assert.deepEqual(sphinx.map(t => [t.name, t.range, t.sight]), [["Arcane Prowl", 30, true]]);
  const balor = TP.teleportsOf(monster(scene, "Balor"));
  assert.deepEqual(balor.map(t => [t.name, t.range, t.sight]), [["Teleport", 60, true]]);
  assert.deepEqual(ids(TP.teleportsOf(monster(scene, "Dryad"))), ["tree-stride"]);
  const stride = TC.TELEPORTS.find(t => t.id === "tree-stride");
  assert.deepEqual([stride.range, stride.sight], [70, false], "5 ft from a tree, 60 ft to the next, 5 ft from it; no sight needed");
  assert.equal(TC.TELEPORTS.find(t => t.id === "benign-transposition").sight, true);
  assert.deepEqual(ids(TP.teleportsOf(monster(scene, "Nalfeshnee"))).length, 1, "the teleport read before stays");
  assert.deepEqual(TP.teleportsOf(monster(scene, "Guard")), []);
});

test("MM teleport wordings: with allies, a Reaction's teleport within N feet; moving the target is not its own teleport", () => {
  const lookup = "[[lookup @range.value activity=a]]";
  assert.deepEqual(TC.parseTeleport("Warp Step", `It teleports, along with up to seven willing creatures of its choice within 30 feet of it, up to ${lookup} feet.`),
    { range: null, sight: false, passengers: null });
  assert.deepEqual(TC.parseTeleport("Toxic Escape", "Response: It takes half the damage and teleports to an unoccupied space it can see within 30 feet of itself."),
    { range: 30, sight: true, passengers: null });
  assert.equal(TC.parseTeleport("Arcane Tentacles", "Hit: and it can teleport the target up to 30 feet to a space it can see."), null);
  assert.equal(TC.parseTeleport("Multiattack", "It makes two attacks and teleports up to 30 feet."), null);
  assert.equal(TC.parseTeleport("Arcane Prowl", "It can teleport up to 30 feet to an unoccupied space it can see.").range, 30);
});

test("MM pushes and pulls are Forced move presets, each with its own id and the stat block's distance and size limit", () => {
  const all = HC.PRESETS.map(p => p.id);
  assert.equal(new Set(all).size, all.length, "ids are unique");
  const mm = HC.PRESETS.filter(p => p.id.startsWith("mm-"));
  assert.equal(mm.length, 25);
  const by = id => mm.find(p => p.id === id);
  assert.deepEqual([by("mm-repulsion-60").feet, by("mm-repulsion-60").mode, by("mm-repulsion-60").prone], [60, "away", true]);
  assert.deepEqual([by("mm-flame-whip").feet, by("mm-flame-whip").mode, by("mm-flame-whip").maxSize], [25, "toward", "huge"]);
  assert.deepEqual(by("mm-grasping-root").grapple, { dc: 16 });
  // Each label says exactly what the preset does.
  const SIZE = { med: "Medium", lg: "Large", huge: "Huge" };
  for (const p of mm) {
    const said = /: (push|pull) (\d+) ft( and Prone)?( and Grappled)?(?: \((Medium|Large|Huge) or smaller\))?$/.exec(p.label);
    assert.ok(said, p.label);
    assert.deepEqual([said[1] === "push" ? "away" : "toward", Number(said[2]), !!said[3], !!said[4], said[5] ?? null],
      [p.mode, p.feet, !!p.prone, !!p.grapple, SIZE[p.maxSize] ?? null], p.label);
  }
  assert.equal(HC.presetRefusal(by("mm-satyr-hooves"), { userSize: "med", targetSize: "lg" }), `Too big for ${by("mm-satyr-hooves").label}`);
  assert.equal(HC.presetRefusal(by("mm-satyr-hooves"), { userSize: "med", targetSize: "med" }), null);
});

test("MM Slowing Breath: a creature with dnd5e's breath effect can't take Reactions", () => {
  const scene = env.gridScene();
  const dragon = dnd5e2024("monsters", "Adult Copper Dragon");
  const breath = dragon.items.find(i => i.name.startsWith("Slowing Breath")).effects[0];
  const guard = monster(scene, "Guard");
  assert.equal(B.cantReact(guard), null);
  env.effect(guard.actor, breath);
  assert.equal(B.cantReact(guard), "Slowing Breath");
});

test("MM charge riders: the moved-straight distance is read from the attack's text", () => {
  const gore = dnd5e2024("monsters", "Giant Boar").items.find(i => i.name === "Gore");
  assert.equal(SC.chargeNeed(gore.system.description.value), 20);
  const claws = dnd5e2024("monsters", "Allosaurus").items.find(i => i.name === "Claws");
  assert.equal(SC.chargeNeed(claws.system.description.value), 30);
  assert.equal(SC.chargeNeed("Hit: 7 Piercing damage."), null);
});

/** A Giant Boar that moved `squares` straight east toward a Guard, then its Gore hit. */
async function boarCharge(squares, { roll = { total: 20, options: { target: 11 } } } = {}) {
  const scene = env.gridScene();
  const boar = monster(scene, "Giant Boar");
  const guard = monster(scene, "Guard", { x: squares + 1, disposition: 1 });
  const combat = env.combatOn(scene);
  combat.join(boar); combat.turnOf(boar);
  const steps = Array.from({ length: squares + 1 }, (_, i) => ({ x: i * GRID, y: 0, elevation: 0 }));
  boar.x = squares * GRID;
  await SP.noteStraight(boar, steps);
  game.user.updateTokenTargets([guard.id]);
  const gore = Array.from(boar.actor.items).find(i => i.name === "Gore");
  const sent = [], undo = catchGMRequests(sent);
  try { SP.onChargeAttack([roll], { subject: { actor: boar.actor, item: gore, attack: { type: { value: "melee" } } } }); } finally { undo(); }
  return { boar, guard, sent };
}

test("MM charge: a Giant Boar that moved 25 ft straight toward the Guard before its Gore hit gets a GM card", async () => {
  const { sent } = await boarCharge(5);
  assert.equal(sent.length, 1);
  assert.deepEqual([sent[0].type, sent[0].need, sent[0].item], ["charge", 20, "Gore"]);
  const before = game.messages.size;
  await SP.onChargeMessage({ ...sent[0], from: "gm" });
  const card = game.messages.contents.at(-1);
  assert.equal(game.messages.size, before + 1);
  assert.match(card.content, /Charge: Gore/);
  assert.match(card.content, /moved 25 ft straight toward/);
});

test("MM charge: 15 ft is too short for the Gore's 20+ ft, and a miss sends nothing", async () => {
  const short = await boarCharge(3);
  const before = game.messages.size;
  await SP.onChargeMessage({ ...short.sent[0], from: "gm" });
  assert.equal(game.messages.size, before, "no card");
  const missed = await boarCharge(5, { roll: { total: 5, options: { target: 11 } } });
  assert.equal(missed.sent.length, 0);
  // No target: nothing to say.
  game.user.updateTokenTargets([]);
  const none = [], undoNone = catchGMRequests(none);
  const gore = Array.from(missed.boar.actor.items).find(i => i.name === "Gore");
  try { SP.onChargeAttack([{ total: 20, options: { target: 11 } }], { subject: { actor: missed.boar.actor, item: gore, attack: { type: { value: "melee" } } } }); } finally { undoNone(); }
  assert.equal(none.length, 0);
  // An attack with no charge rider, by a creature without Charger: nothing.
  const { guard } = missed;
  const spear = Array.from(guard.actor.items).find(i => i.name === "Spear");
  const sent = [], undo = catchGMRequests(sent);
  try { SP.onChargeAttack([{ total: 20, options: { target: 11 } }], { subject: { actor: guard.actor, item: spear, attack: { type: { value: "melee" } } } }); } finally { undo(); }
  assert.equal(sent.length, 0);
});

test("the live Monster Manual teleport step reads each creature's teleports and says plainly when one is missing", async () => {
  const { mmTeleportStep } = await import("../scripts/selftest-mm.mjs");
  const scene = env.gridScene();
  const sphinx = monster(scene, "Sphinx of Valor").actor;
  const run = async find => {
    const results = [];
    const t = {
      find2024: async (type, name) => find(name),
      check: async (name, { do: actions, expect }) => {
        for (const a of actions) await a();
        for (const [ok, what] of expect) results.push([ok(), what()]);
      }
    };
    await mmTeleportStep(t);
    return results;
  };
  assert.deepEqual(await run(() => null), [
    [false, "no Dire Worg in the Monster Manual module or dnd5e's 2024 compendiums"],
    [false, "no Yochlol in the Monster Manual module or dnd5e's 2024 compendiums"]
  ]);
  // Any creature without those traits: the step fails and lists what it has.
  assert.deepEqual(await run(() => sphinx), [
    [false, "Dire Worg teleports: Arcane Prowl 30 ft"],
    [false, "Yochlol teleports: Arcane Prowl 30 ft"]
  ]);
});

test("with feature moves off, a monster's straight line is not remembered", async () => {
  env.setSetting("featureMoves", false);
  try {
    const scene = env.gridScene();
    const boar = monster(scene, "Giant Boar");
    env.combatOn(scene).join(boar);
    await SP.noteStraight(boar, [0, 1, 2, 3].map(i => ({ x: i * GRID, y: 0, elevation: 0 })));
    assert.equal(boar.getFlag(MODULE, "straight"), undefined);
  } finally { env.setSetting("featureMoves", true); }
  const scene = env.gridScene();
  const boar = monster(scene, "Giant Boar");
  const combat = env.combatOn(scene); combat.join(boar); combat.turnOf(boar);
  await SP.noteStraight(boar, [0, 1, 2, 3].map(i => ({ x: i * GRID, y: 0, elevation: 0 })));
  assert.equal(boar.getFlag(MODULE, "straight")?.feet, 15, "control: on, it is");
});

test("the live part mm holds both Monster Manual steps", async () => {
  const { mmSteps } = await import("../scripts/selftest-mm.mjs");
  const names = [];
  await mmSteps({ check: async name => { names.push(name); } }, { SQ: GRID });
  assert.deepEqual(names, ["MM Web Walker: a dnd5e 2024 Spider crosses a Web area at no extra cost", "MM teleports: the Dire Worg's Warp Step and the Yochlol's Toxic Escape are offered"]);
});
