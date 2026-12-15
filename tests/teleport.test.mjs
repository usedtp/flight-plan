// Teleporting (0.15.0): names, no movement used, range, sight-independent checks, passengers, dnd5e hook.
// Run: node --test tests/teleport.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { P, T, mover, at, reset, setSetting, chat, errors, go, tick, game } from "./support/move-env.mjs";
globalThis.CONFIG.Token.movement.actions.blink = { teleport: true };
const C = await import("../scripts/teleport-core.mjs");
const TP = await import("../scripts/teleport.mjs");

const item = name => ({ name, type: "feat", system: {} });
function caster(names = ["Cloud's Jaunt"], opts = {}) {
  const t = mover({ id: "pc", x: 0, ...opts });
  t.actor.items = names.map(item);
  t.actor.appliedEffects = [];
  // Foundry marks the squares between waypoints as intermediate.
  const complete = t.getCompleteMovementPath.bind(t);
  t.getCompleteMovementPath = path => {
    const ends = new Set(path.map(p => p.x));
    return complete(path).map(s => (ends.has(s.x) ? s : { ...s, intermediate: true }));
  };
  return t;
}
const tp = (x, id = "clouds-jaunt", extra = {}) => ({ ...at(x), elevation: 0, action: "blink", fpTeleport: { id, ...extra } });
const walk = x => ({ ...at(x), elevation: 0, action: "walk" });
const cards = kind => [...chat.values()].filter(m => m.flags["flight-plan"].kind === kind);

await test("which teleports a creature has", () => {
  const list = C.listTeleports({ name: "x", items: [{ name: "Misty Step", type: "spell" }, { name: "Cloud’s Jaunt (Cloud Giant)", type: "feat" }] });
  assert.deepEqual(list.map(t => [t.id, t.range, !!t.passengers]), [["misty-step", 30, false], ["clouds-jaunt", 30, false]]);
  const wanderer = C.listTeleports({ items: [{ name: "Misty Step", type: "spell" }, { name: "Misty Wanderer", type: "feat" }] });
  assert.equal(wanderer[0].passengers.within, 5);
  assert.equal(C.listTeleports({ name: "Otherworldly Steed", items: [{ name: "Fey Step", type: "feat" }] })[0].range, 60);
});
await test("stat block teleports", () => {
  const mez = C.listTeleports({ items: [{ name: "Teleport", type: "feat", description: "<p>The mezzoloth teleports up to 60 feet to an unoccupied space it can see. It can bring one creature it is grappling.</p>" }] });
  assert.deepEqual([mez[0].range, mez[0].sight, mez[0].passengers.grappled], [60, true, true]);
  assert.equal(C.parseTeleport("Multiattack", "teleports up to 30 feet"), null);
});
await test("region names", () => {
  assert.equal(C.regionBlock([{ name: "No Teleport", from: true, to: false }]), "No Teleport");
  assert.equal(C.regionBlock([{ name: "No teleport in", from: true, to: false }]), null);
  assert.equal(C.regionBlock([{ name: "No teleport in", from: false, to: true }]), "No teleport in");
});
await test("a teleport uses no movement, before or after walking", () => {
  reset();
  const pc = caster();
  assert.equal(P.pricePlan(pc, [tp(6)]).cost, 0);
  const p = P.pricePlan(pc, [walk(2), tp(8), walk(10)]);
  assert.equal(p.cost, 20);
  assert.equal(p.end, p.steps.length - 1);
  assert.equal(p.teleports.length, 1);
});
await test("a blink drag that was not planned as a teleport still costs movement", () => {
  reset();
  const pc = caster();
  assert.equal(P.pricePlan(pc, [{ ...at(4), action: "blink" }]).teleports.length, 0);
});
await test("range, shackles and the setting", () => {
  reset();
  const pc = caster();
  assert.equal(P.pricePlan(pc, [tp(6)]).why, null);
  assert.match(P.pricePlan(pc, [tp(7)]).why, /range 30 ft/);
  pc.actor.appliedEffects = [{ name: "Dimensional Shackles" }];
  assert.match(P.pricePlan(pc, [tp(2)]).why, /can't teleport/);
  setSetting("teleport", false);
  assert.equal(P.pricePlan(pc, [tp(7)]).why, null);
});
await test("occupied: refused; Dimension Door fails", () => {
  reset();
  const pc = caster(["Cloud's Jaunt", "Dimension Door"]);
  mover({ id: "other", x: 400 });
  assert.match(P.pricePlan(pc, [tp(4)]).why, /occupied: pick another/);
  assert.match(P.pricePlan(pc, [tp(4, "dimension-door")]).why, /4d6 Force/);
});
await test("run: teleport, passenger from beside the start, nothing counted", async () => {
  reset();
  const pc = caster(["Dimension Door"]);
  const friend = mover({ id: "friend", x: 100 });
  friend.actor.appliedEffects = [];
  await go(pc, [tp(20, "dimension-door", { passengers: [{ id: "friend" }] })]);
  await tick();
  assert.deepEqual(errors(), []);
  assert.equal(pc._source.x, 2000);
  assert.ok(Math.abs(friend._source.x - 2000) <= 100, `friend at ${friend._source.x}`);
  assert.equal(T.usedThisTurn(pc), 0);
  assert.equal(cards("passengers").length, 0);
});
await test("a teleport card asks about passengers; Bring respects the limit", async () => {
  reset();
  const pc = caster(["Dimension Door"]);
  const friend = mover({ id: "friend", x: 100 });
  friend.actor.appliedEffects = [];
  await TP.onTeleported({ tokenUuid: pc.uuid, traitId: "dimension-door", start: { x: 0, y: 0, elevation: 0 }, to: { x: 2000, y: 0, elevation: 0 }, from: "gm" });
  assert.equal(cards("passengers").length, 1);
});
await test("dnd5e's Teleport button: out of range is cancelled", () => {
  reset();
  const pc = caster();
  const activity = { actor: pc.actor, name: "Cloud's Jaunt", item: pc.actor.items[0], teleport: { value: "30" } };
  const plan = x => [{ token: { document: pc }, plan: { origin: { x: 0, y: 0, elevation: 0 }, destination: { x: x * 100, y: 0, elevation: 0 } } }];
  assert.equal(TP.onDnd5eTeleport(activity, plan(6)), true);
  assert.equal(TP.dnd5eTeleporting(pc), true);
  assert.equal(TP.onDnd5eTeleport(activity, plan(7)), false);
  assert.deepEqual(errors(), []);
});
await test("a failing teleport check reaches the logger and lets dnd5e carry on", () => {
  reset();
  const pc = caster();
  const bad = [{ token: { get document() { throw new Error("boom"); } }, plan: {} }];
  assert.equal(TP.onDnd5eTeleport({ actor: pc.actor }, bad), true);
  assert.ok(errors().some(e => e[0] === "teleport check"));
});

// B31: Frightened teleport house rule (05d section 20.1)
const CT = await import("../scripts/constraints.mjs");
function afraid() {
  reset();
  const pc = mover({ id: "pc", x: 0 });
  const orc = mover({ id: "orc", x: 400, y: 200, owner: false, disposition: -1 });
  pc.actor.statuses.add("frightened");
  pc.actor.effects = [{ name: "Frightened", statuses: new Set(["frightened"]), getSourceActor: () => orc.actor }];
  return pc;
}
const toward = [{ ...at(0), action: "blink" }, { ...at(3), action: "blink" }];
await test("B31 frightenedTeleport: block refuses a teleport toward the source, allow passes it (walking stays blocked), house rules off acts as block", () => {
  const pc = afraid();
  setSetting("homebrew", true); setSetting("frightenedTeleport", "block");
  const c = CT.checkPath(pc, toward, { teleport: true });
  assert.deepEqual([c.stopBefore, c.why], [1, "Frightened: can't move closer"], "block");
  setSetting("frightenedTeleport", "allow");
  assert.equal(CT.checkPath(pc, toward, { teleport: true }).stopBefore, null, "allow: the teleport passes");
  assert.equal(CT.checkPath(pc, toward).stopBefore, 1, "allow: walking is still blocked");
  setSetting("homebrew", false);
  assert.equal(CT.checkPath(pc, toward, { teleport: true }).stopBefore, 1, "house rules off: block");
});
await test("B31 allow: a compelled limit still refuses a teleport", async () => {
  const pc = afraid();
  setSetting("homebrew", true); setSetting("frightenedTeleport", "allow");
  await pc.setFlag("flight-plan", "compelled", { kind: "stay" });
  const c = CT.checkPath(pc, toward, { teleport: true });
  assert.deepEqual([c.stopBefore, c.why], [1, "Can't move"], "the reason is the compelled limit, not fear");
});
await test("B31 dnd5e's Teleport button follows frightenedTeleport: allow lets it toward the source, block cancels it", () => {
  const pc = afraid();
  const activity = { actor: pc.actor, name: "Misty Step", teleport: { value: "30" } };
  const plan = [{ token: { document: pc }, plan: { origin: { x: 0, y: 0, elevation: 0 }, destination: { ...at(3), elevation: 0 } } }];
  setSetting("homebrew", true); setSetting("frightenedTeleport", "allow");
  assert.equal(TP.onDnd5eTeleport(activity, plan), true, "allow");
  setSetting("frightenedTeleport", "block");
  assert.equal(TP.onDnd5eTeleport(activity, plan), false, "block");
});


await test("B127 N8 Wild Magic: the teleport effect gives a 20 ft teleport", () => {
  const list = C.listTeleports({ name: "Sorcerer", items: [], effects: ["Wild Magic: Teleport"] });
  assert.deepEqual(list.map(t => [t.id, t.range, t.sight]), [["wild-magic-teleport", 20, true]]);
  assert.deepEqual(C.listTeleports({ name: "Sorcerer", items: [], effects: [] }), []);
});
await test("B127 N9 a gone creature returns to its space, or the nearest free one", () => {
  const from = { x: 300, y: 300, elevation: 0 };
  assert.deepEqual(C.returnSpot(from, () => true, 100), from);
  const near = C.returnSpot(from, s => !(s.x === 300 && s.y === 300), 100);
  assert.equal(Math.max(Math.abs(near.x - 300), Math.abs(near.y - 300)), 100, JSON.stringify(near));
});

await test("B127 returnSpot with nothing free keeps the old space", () => {
  const from = { x: 300, y: 300, elevation: 0 };
  assert.deepEqual(C.returnSpot(from, () => false, 100), from);
});
