// 0.67.0: 2024 Monster Manual actions that move a creature outside its own movement, and other monster traits
// (Hide in the dark, Bonus Action Disengage, escape DCs, moving a grappled creature). Real dnd5e 2024 monsters.
// Run: node --test --test-reporter=spec tests/mm-moves.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { dnd5e2024 } from "usedtp-logger/test-kit";
import { flightWorld, GRID, MODULE } from "./support/world.mjs";
import { catchGMRequests } from "./support/foundry.mjs";

const env = flightWorld();
game.settings.register(MODULE, "featureMoves", { scope: "world", config: false, type: Boolean, default: true });
game.settings.register(MODULE, "grapple", { scope: "world", config: false, type: Boolean, default: true });
const X = await import("../scripts/extra.mjs");
const SC = await import("../scripts/spell-core.mjs");
const MT = await import("../scripts/movement-traits.mjs");
const AV = await import("../scripts/avoid-core.mjs");
const HC = await import("../scripts/hide-core.mjs");
const GR = await import("../scripts/grapple.mjs");

let n = 0;
/** A 2024 monster on a fresh scene in a started combat. */
function monster(name, { x = 0, disposition = -1 } = {}) {
  const scene = env.gridScene();
  const t = env.mover(scene, { id: `m${++n}`, x, disposition, owner: false, actor: dnd5e2024("monsters", name) });
  for (const it of t.actor.items) env.liveActivities(it);
  const combat = env.combatOn(scene);
  combat.join(t);
  combat.turnOf(t);
  return { scene, t, actor: t.actor, combat };
}
const ids = list => list.map(e => e.id);
const itemNames = actor => Array.from(actor.items, i => i.name);

test("MM Pounce: an Adult Red Dragon gets an extra move of half its Speed that uses none of its own", async () => {
  const { t, actor } = monster("Adult Red Dragon");
  assert.deepEqual(ids(SC.extrasFor(["Expend Use", "Pounce"], itemNames(actor), { npc: true })), ["npc-pounce"]);
  await X.offerExtra(t, "npc-pounce");
  const x = t.getFlag(MODULE, "extraMove");
  assert.equal(x.feet, 20, "half of its 40 ft Speed");
  assert.equal(x.provokes, "normal");
});

test("MM Charge: a Troll moves half its Speed straight toward the enemy (read from its own text)", async () => {
  const { t, actor } = monster("Troll");
  assert.deepEqual(MT.npcMoveAmount("The troll moves up to half its Speed straight toward an enemy it can see."), { amount: "half", kinds: ["walk"] });
  assert.equal(X.npcMoveOf(actor, MT.EXTRA_MOVES.find(e => e.id === "npc-charge")).amount, "half");
  await X.offerExtra(t, "npc-charge", { toward: "enemy1" });
  const x = t.getFlag(MODULE, "extraMove");
  assert.equal(x.feet, 15);
  assert.equal(x.toward, "enemy1");
});

test("MM Prowl: a Weretiger moves its full Speed with no Opportunity Attacks; a player's Prowl stays half", async () => {
  const { t, actor } = monster("Weretiger");
  const prowl = itemNames(actor).find(nm => nm.startsWith("Prowl"));
  assert.deepEqual(ids(SC.extrasFor([prowl], itemNames(actor), { npc: true })), ["npc-prowl"]);
  assert.deepEqual(ids(SC.extrasFor(["Prowl"], [], { npc: false })), ["prowl"]);
  assert.deepEqual(ids(SC.extrasFor(["Prowl"], [])), ["prowl"], "a player by default");
  assert.deepEqual(ids(SC.extrasFor(["Prowl"], [], { npc: true })), ["npc-prowl"], "the player feature is not an NPC's");
  await X.offerExtra(t, "npc-prowl");
  const x = t.getFlag(MODULE, "extraMove");
  assert.equal(x.feet, 30);
  assert.equal(x.provokes, "never");
});

test("MM Charging Horn: a Unicorn's move provokes no Opportunity Attacks", async () => {
  const { t } = monster("Unicorn");
  await X.offerExtra(t, "npc-charging-horn");
  assert.equal(t.getFlag(MODULE, "extraMove").provokes, "never");
  assert.equal(t.getFlag(MODULE, "extraMove").feet, 25, "half of 50 ft");
});

test("MM Ink Cloud: an Octopus moves its full Swim Speed by Reaction", async () => {
  const { t } = monster("Octopus");
  await X.offerExtra(t, "npc-ink-cloud");
  const x = t.getFlag(MODULE, "extraMove");
  assert.equal(x.feet, 30, "Swim Speed 30 ft");
  assert.equal(x.reaction, true);
});

test("Monster moves are not offered to a player character with an item of the same name", () => {
  assert.deepEqual(ids(SC.extrasFor(["Pounce"], [], { npc: false })), []);
  assert.deepEqual(ids(SC.extrasFor(["Charge"], [], { npc: false })), []);
});

test("MM a text the reader can't read falls back to half Speed", async () => {
  const { t, actor } = monster("Adult Red Dragon");
  const pounce = Array.from(actor.items).find(i => i.name === "Pounce");
  await pounce.update({ "system.description.value": "<p>It pounces.</p>" });
  assert.equal(X.npcMoveOf(actor, MT.EXTRA_MOVES.find(e => e.id === "npc-pounce")), null);
  await X.offerExtra(t, "npc-pounce");
  assert.equal(t.getFlag(MODULE, "extraMove").feet, 20);
});

test("MM Hasten and Deathless Agility: Bonus Action Disengage in the Avoid row", () => {
  const golem = monster("Clay Golem").actor;
  assert.ok(ids(AV.avoidOptions({ names: itemNames(golem) })).includes("hasten"));
  const familiar = monster("Vampire Familiar").actor;
  assert.ok(ids(AV.avoidOptions({ names: itemNames(familiar) })).includes("deathless"));
});

test("MM Shadow Stealth: Hide is a Bonus Action in Dim Light or Darkness, an Action in bright light", () => {
  const shadow = monster("Shadow").actor;
  const names = itemNames(shadow);
  assert.ok(names.includes("Shadow Stealth"));
  assert.equal(HC.hideCost(names, [], { dim: true }), "Bonus Action");
  assert.equal(HC.hideCost(names, [], { dim: false }), "Action");
  assert.match(HC.hideCost(names), /Bonus Action in Dim Light or Darkness/);
});

test("MM escape DC written as passive Acrobatics is read", async () => {
  const { scene, t: snake, actor } = monster("Giant Constrictor Snake");
  const bite = Array.from(actor.items).find(i => /grappled/i.test(i.system.description.value));
  await bite.update({ "system.description.value": bite.system.description.value.replace("@skills.ath.passive", "@skills.acr.passive") });
  await actor.update({ "system.skills.acr.passive": 14 }); // derived by dnd5e in Foundry, not by the kit
  const target = env.mover(scene, { id: `v${++n}`, x: GRID, actor: dnd5e2024("monsters", "Guard") });
  const effect = env.effect(target.actor, { name: "Grappled", statuses: ["grappled"], origin: bite.uuid });
  assert.equal(GR.readHold(target, effect).dc, 14);
  assert.equal(snake.actor, actor);
});

test("MM Abduct: a Bugbear Stalker moves a creature it grapples at no extra cost; without Abduct it pays", async () => {
  const { scene, t, actor } = monster("Bugbear Stalker");
  const grab = Array.from(actor.items).find(i => /grappled/i.test(i.system.description?.value ?? ""));
  const held = env.mover(scene, { id: `h${++n}`, x: GRID, actor: dnd5e2024("monsters", "Guard") });
  env.effect(held.actor, { name: "Grappled", statuses: ["grappled"], origin: grab.uuid });
  await t.setFlag(MODULE, "drag", { ids: [held.id] });
  assert.equal(GR.draggedBy(t).length, 1, "it drags the Guard");
  assert.equal(GR.dragSurcharge(t), 0);
  const abduct = Array.from(actor.items).find(i => i.name === "Abduct");
  await actor.deleteEmbeddedDocuments("Item", [abduct.id]);
  assert.equal(GR.dragSurcharge(t), 1, "a Medium creature dragging a Medium one pays 1 extra foot per foot");
});

test("MM each move follows its stat block: straight toward, no Opportunity Attacks, Reaction, allies", () => {
  const e = id => MT.EXTRA_MOVES.find(x => x.id === id);
  assert.deepEqual([e("npc-charge").toward, e("npc-tactical-charge").toward, e("npc-pounce").toward], [true, true, undefined]);
  assert.deepEqual([e("npc-tactical-charge").provokes, e("npc-swoop").provokes, e("npc-rampage").provokes], ["never", "never", "normal"]);
  assert.deepEqual([e("npc-frenzied-rush").ally, e("npc-maneuver").who, e("npc-maneuver").reaction], [true, "choose", true]);
  assert.equal(e("improved-handling").reaction, true, "PHB Improved Handling keeps its Reaction");
});

test("MM using a Troll's Charge from its sheet asks the GM for the extra move", () => {
  const { actor } = monster("Troll");
  const sent = [];
  const undo = catchGMRequests(sent);
  try {
    const charge = Array.from(actor.items).find(i => i.name === "Charge");
    X.onExtraActivity(Array.from(charge.system.activities)[0]);
  } finally { undo(); }
  assert.deepEqual(sent.map(m => [m.type, m.id]), [["extraOffer", "npc-charge"]]);
});

test("MM Engulf: the Gelatinous Cube's move is offered; the Shambling Mound's Engulf, a grab with the same name, is not", () => {
  const used = name => {
    const { actor } = monster(name);
    const sent = [], undo = catchGMRequests(sent);
    try {
      const engulf = Array.from(actor.items).find(i => i.name === "Engulf");
      X.onExtraActivity(Array.from(engulf.system.activities)[0]);
    } finally { undo(); }
    return sent.map(m => m.id);
  };
  assert.deepEqual(used("Gelatinous Cube"), ["npc-engulf"]);
  assert.deepEqual(used("Shambling Mound"), []);
  assert.deepEqual(MT.npcMoveAmount("Each ally within 30 feet can take a Reaction to move up to half the ally’s Speed."), { amount: "half", kinds: ["walk"] }, "Frenzied Rush");
});

test("GM Extra move menu lists a monster move as read from its stat block", async () => {
  const { t } = monster("Adult Red Dragon");
  env.dialogAnswer = null;
  await X.openExtraMenu(t);
  assert.match(env.dialogs.at(-1).content ?? JSON.stringify(env.dialogs.at(-1)), /Pounce \(as its stat block says\)/);
});
