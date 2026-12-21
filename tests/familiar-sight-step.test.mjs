// The live familiar sight Apply step (selftest-goals-views.mjs sightApplyStep), run here on the real planner and real
// dnd5e 2024 data before it goes to a live run. Run: node --test --test-reporter=spec tests/familiar-sight-step.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { dnd5e2024 } from "usedtp-logger/test-kit";
import { flightWorld } from "./support/world.mjs";

const env = flightWorld();
const M = "flight-plan";
const SQ = 100;
for (const [key, type, value] of [["enabled", Boolean, true], ["homebrew", Boolean, false], ["familiarSight", String, "off"],
  ["rollOptions", Boolean, true], ["gmProposals", Boolean, true]]) {
  // gmProposals as main.mjs registers it: on by default, as in a new world.
  if (!game.settings.settings.has(`${M}.${key}`)) game.settings.register(M, key, { scope: "world", config: true, type, default: value });
}
const P = await import("../scripts/planner.mjs");
const { sightApplyStep } = await import("../scripts/selftest-goals-views.mjs");

/**
 * A dark scene on the wizard's turn: the wizard (a 2024 Mage, owned by a player, with Mind Spike) sees no one, its Owl
 * familiar (Darkvision 120 ft) sees the Goblin Warrior. The darkWith the step gets puts the rules back as the live one does.
 */
async function world() {
  const scene = env.gridScene();
  env.plannerCanvas();
  const mage = dnd5e2024("monsters", "Mage");
  const spike = dnd5e2024("spells", "Mind Spike");
  spike.system.prepared = 1; // prepared, as the live step's update does
  const ft = env.mover(scene, { id: "wizard", x: 1 * SQ, y: 5 * SQ,
    actor: { ...mage, _id: "a-wizard", items: [...mage.items, spike] } });
  const fighter = ft.actor;
  const gt = env.mover(scene, { id: "goblin", name: "Test Goblin", x: 7 * SQ, y: 5 * SQ, disposition: -1, owner: false, actor: { ...dnd5e2024("monsters", "Goblin Warrior"), _id: "a-goblin" } });
  const owl = env.mover(scene, { id: "owl", x: 6 * SQ, y: 5 * SQ, owner: false, actor: { ...dnd5e2024("monsters", "Owl"), _id: "a-owl",
    flags: { [M]: { companion: { owner: fighter.uuid, type: "familiar" } } } } });
  env.darkSight([owl], ft, gt, owl);
  env.livePage(env.trackerHeader(), { onBar: () => null }); // the page the planner listens on
  const combat = env.combatOn(scene);
  for (const d of [ft, gt, owl]) combat.join(d);
  combat.turnOf(ft);
  const darkWith = async fn => {
    const rules = { homebrew: game.settings.get(M, "homebrew"), sight: game.settings.get(M, "familiarSight") };
    try {
      await game.settings.set(M, "homebrew", true);
      await fn({ owl, setRule: r => game.settings.set(M, "familiarSight", r) });
    } finally {
      await P.stopPlanning(false);
      await game.settings.set(M, "homebrew", rules.homebrew);
      await game.settings.set(M, "familiarSight", rules.sight);
    }
  };
  // A click on a square, as the planner hears it from the canvas.
  const input = await import("../scripts/planner-input.mjs");
  globalThis.canvas.canvasCoordinatesFromClient = p => p;
  const clickMap = async (col, row) => {
    const ev = { clientX: (col + 0.5) * SQ, clientY: (row + 0.5) * SQ, button: 0, pointerType: "mouse", stopPropagation() {}, preventDefault() {} };
    input.onPointerDown(ev); input.onPointerUp(ev);
    await env.settle?.();
  };
  const until = async (fn, message) => {
    for (let i = 0; i < 20 && !fn(); i++) await new Promise(r => setImmediate(r));
    if (!fn()) throw new Error(typeof message === "function" ? message() : message);
  };
  return { g: { clickMap, fighter, ft, gt, until }, darkWith, fighter };
}

/** A t that runs the step's do and expect lists as the logger does, and keeps what each expect said. */
function liveT() {
  const t = { results: [], notRun: reason => { throw new Error(`not run: ${reason}`); },
    async check(name, { do: actions, expect }) {
      for (const a of actions) await a();
      for (const [ok, what] of expect) t.results.push([!!ok(), what()]);
    } };
  return t;
}

test("the live familiar sight Apply step writes the flag naming the owl, with GM can propose paths on (as in a new world)", async () => {
  const { g, darkWith, fighter } = await world();
  assert.equal(game.settings.get(M, "gmProposals"), true, "the world default");
  const t = liveT();
  await sightApplyStep(t, g, darkWith);
  assert.deepEqual(t.results.filter(([ok]) => !ok), [], JSON.stringify(t.results));
  assert.equal(t.results.length, 3);
  assert.equal(game.settings.get(M, "gmProposals"), true, "the step puts GM can propose paths back");
  assert.equal(P.isPlanning(), false, "the planner is closed after");
  assert.ok(fighter, "wizard");
});
