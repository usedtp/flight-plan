/*
 * Flight Plan self-test: Crossing walls: what is beyond, climbing, drops and wall answers.
 * Called by selftest.mjs in the run order; shared helpers come in `h` (built once in selftest.mjs).
 */
import { resolvePause, rollback, running } from "./execute.mjs";
import { dropNow } from "./falls.mjs";
import { MODULE_ID } from "./movement-log.mjs";
import { setOverride } from "./override.mjs";
import { getPlan, savePlan } from "./plan.mjs";
import { pricePlan } from "./pricing.mjs";
import { teleportOn } from "./teleport.mjs";
import { remainingFor } from "./tokens.mjs";
import { sideOf } from "./walls-core.mjs";
import { answeredChains, onWallAsk, setAnswer, wallCrossingOn } from "./walls.mjs";

/** Crossing walls (0.19.0). */
export async function wallSteps(t, h) {
  const { SQ, atXY: at, card, clear, drop, east, fighter, ft, gt, run, side, sits, turnOf, view } = h;
  // Crossing walls (0.19.0). Walls are removed before tokens are placed again.
  if (wallCrossingOn()) {
    const made = [];
    // A north-south wall on the line between two columns, covering one row each piece.
    const fence = async (line, rows = [5], data = {}) => {
      const docs = await ft.parent.createEmbeddedDocuments("Wall", rows.map(row => ({
        c: [line * SQ, row * SQ, line * SQ, (row + 1) * SQ], ...data
      })));
      made.push(...docs.map(w => w.id));
      return docs;
    };
    const unfence = async () => {
      const ids = made.splice(0).filter(id => ft.parent.walls.get(id));
      if (ids.length) await ft.parent.deleteEmbeddedDocuments("Wall", ids);
    };
    // The side a creature west of the line comes from.
    const west = wall => sideOf(Array.from(wall.c), { x: wall.c[0] - SQ / 2, y: (wall.c[1] + wall.c[3]) / 2 });
    const where = () => `at ${ft._source.x / SQ},${ft._source.y / SQ}, ${remainingFor(ft, ["walk"])} ft left, plan ${JSON.stringify(getPlan(ft)?.legs[0]?.waypoints.map(w => [w.x / SQ, w.y / SQ, w.action]))}`;
    const wallStep = (name, fn) => t.step(name, async () => {
      await unfence();
      await clear();
      try { await fn(); }
      finally {
        for (const planId of running.keys()) resolvePause(planId, "stop");
        await unfence();
        await savePlan(ft, []);
      }
    });

    await wallStep("water beyond a wall costs 30 for 20 ft, and the answer covers the whole chain", async () => {
      const [top, middle, bottom] = await fence(4, [4, 5, 6]);
      await setAnswer(ft.parent, middle.id, west(middle), { type: "swim" });
      t.equal(top.getFlag(MODULE_ID, "ground")?.[west(top)]?.type, "swim", "top piece has the answer");
      t.equal(bottom.getFlag(MODULE_ID, "ground")?.[west(bottom)]?.type, "swim", "bottom piece has the answer");
      t.equal(answeredChains(ft.parent).length, 1, "listed once");
      const other = west(bottom) === "left" ? "right" : "left";
      await setAnswer(ft.parent, bottom.id, other, { type: "normal" });
      const plan = pricePlan(ft, [east(5)]);
      t.equal(plan.cost, 30, `cost: ${JSON.stringify(plan.costs)}`);
      await run([east(5)]);
      await sits(ft, 5, 5);
      await t.until(() => remainingFor(ft, ["walk"]) === 0, "no movement left", { timeout: 10000 })
        .catch(err => { throw new Error(`${err.message}; ${where()}`); });
      // Back through another piece of the same wall, on a new turn: Normal ground, no question.
      await turnOf(gt);
      await turnOf(ft);
      await t.until(() => remainingFor(ft, ["walk"]) === 30, "30 ft again", { timeout: 10000 });
      const back = pricePlan(ft, [east(5, 6), east(3, 6)]);
      t.equal(back.wallAsk, null, "no question");
      t.equal(back.cost, 15, `back costs normal ground: ${JSON.stringify(back.costs)}`);
      await run([east(5, 6), east(3, 6)]);
      await sits(ft, 3, 6);
    });

    await wallStep("a 10 ft climb at a wall costs 30 for 10 ft, with no Falling, and rolls back", async () => {
      const [wall] = await fence(3);
      await setAnswer(ft.parent, wall.id, west(wall), { type: "climb", feet: 10 });
      await run([east(3)]);
      await sits(ft, 3, 5);
      await t.until(() => remainingFor(ft, ["walk"]) === 0, "no movement left", { timeout: 10000 })
        .catch(err => { throw new Error(`${err.message}; ${where()}`); });
      t.equal(ft._source.elevation, 0, "elevation unchanged");
      t.ok(!fighter.statuses.has("falling"), "not Falling");
      const last = ft.getFlag(MODULE_ID, "lastMove");
      view();
      await rollback(ft.uuid, last.movementIds, last.waypoints, []);
      await sits(ft, 1, 5);
    });

    await wallStep("a Real wall cuts the plan there", async () => {
      const [wall] = await fence(3);
      await setAnswer(ft.parent, wall.id, west(wall), { type: "real" });
      await run([east(5)]);
      await sits(ft, 2, 5);
      t.ok(!getPlan(ft)?.legs.length, `nothing saved: ${where()}`);
    });

    await wallStep("an unanswered wall stops the move, keeps the rest and the player can ask", async () => {
      const [wall] = await fence(3);
      const plan = pricePlan(ft, [east(5)]);
      t.equal(plan.wallAsk?.wallId, wall.id, "the plan says which wall");
      await run([east(5)]);
      await sits(ft, 2, 5);
      t.equal(getPlan(ft)?.legs[0]?.waypoints.at(-1).x, 5 * SQ, `rest saved: ${where()}`);
      await onWallAsk({ type: "wallAsk", tokenUuid: ft.uuid, wallId: wall.id, side: plan.wallAsk.side, from: game.user.id });
      const msg = await t.until(() => card("wallask"), "request card", { timeout: 10000 });
      t.track(msg); // M13 ok: msg is the card the wait returned; no sandbox speaker, so the run is told
      t.ok(msg.content.includes("fp-wall-answer"), "card has Answer");
    });

    await wallStep("a 20 ft drop posts a 20 ft fall card, clears the plan, and Drop now posts damage", async () => {
      const [wall] = await fence(3);
      await setAnswer(ft.parent, wall.id, west(wall), { type: "drop", feet: 20 });
      const before = card("fall")?.id;
      await run([east(5)]);
      await sits(ft, 3, 5);
      const msg = await t.until(() => (card("fall")?.id !== before ? card("fall") : null), "fall card", { timeout: 10000 });
      t.ok(msg.content.includes("Falls 20 ft"), msg.content); // M13 ok: msg is the new fall card the wait returned
      t.ok(!getPlan(ft)?.legs.length, `plan cleared: ${where()}`);
      const count = game.messages.size;
      await dropNow(msg);
      await t.until(() => game.messages.size > count, "fall damage card", { timeout: 10000 });
    });

    await wallStep("Free move is still stopped by a wall, and the setting off leaves walls alone", async () => {
      await fence(3);
      t.equal(pricePlan(ft, [east(5)], { override: { free: true } }).walls, null, "Free move asks nothing");
      await setOverride(ft, { free: true });
      await run([east(5)]);
      await t.until(() => !running.size, "move finished", { timeout: 10000 });
      t.ok(ft._source.x < 3 * SQ, `Free move stopped: ${where()}`);
      const was = game.settings.get(MODULE_ID, "wallCrossing");
      try {
        await game.settings.set(MODULE_ID, "wallCrossing", false);
        t.equal(pricePlan(ft, [east(5)]).walls, null, "setting off");
      } finally { await game.settings.set(MODULE_ID, "wallCrossing", was); }
    });

    if (teleportOn()) {
      await wallStep("Misty Step passes a Real wall with no question", async () => {
        // Blocks movement only: Misty Step still needs to see the destination.
        const [wall] = await fence(3, [5], { sight: 0, light: 0 });
        await setAnswer(ft.parent, wall.id, west(wall), { type: "real" });
        t.ok(pricePlan(ft, [east(5)]).wall, "walking is stopped");
        const spell = await fighter.createEmbeddedDocuments("Item", [{ name: "Misty Step", type: "spell" }]).then(([i]) => i);
        try {
          const jump = { x: 5 * SQ, y: 5 * SQ, elevation: 0, action: "blink", explicit: true, fpTeleport: { id: "misty-step" } };
          const plan = pricePlan(ft, [jump]);
          t.equal(plan.wallAsk, null, "no question");
          t.equal(plan.why, null, `teleport allowed, got ${plan.why}`);
          await run([jump]);
          await sits(ft, 5, 5);
        } finally { await spell.delete(); }
      });
    }
    await unfence();
    await clear();
  }
}

/** Crossing walls through the planner, the bar and cards. */
export async function wallUiSteps(t, h) {
  const { SQ, barStep, cardButton, clickMap, closePlanner, dialog, east, ft, ids, newCard, plan, press, saved, scene, selectToken: select, until } = h;
  /* ---- Crossing walls (0.19.0) ---- */

  if (wallCrossingOn()) {
    const made = [];
    const fence = async () => {
      const [w] = await scene.createEmbeddedDocuments("Wall", [{ c: [3 * SQ, 5 * SQ, 3 * SQ, 6 * SQ] }]);
      made.push(w.id);
      return w;
    };
    const unfence = async () => {
      const found = made.splice(0).filter(id => scene.walls.get(id));
      if (found.length) await scene.deleteEmbeddedDocuments("Wall", found);
    };
    const west = w => sideOf(Array.from(w.c), { x: w.c[0] - SQ / 2, y: (w.c[1] + w.c[3]) / 2 });
    const answerOn = w => w.getFlag(MODULE_ID, "ground")?.[west(w)]?.type ?? null;
    const wallStep = (name, fn) => barStep(name, async () => {
      try { await fn(await fence()); }
      finally { await closePlanner(); await unfence(); }
    }, { on: wallCrossingOn() });

    await wallStep("Planning past a wall opens 'What is beyond the wall?'", async wall => {
      await plan();
      await clickMap(5, 5);
      await dialog(t, { title: "What is beyond the wall?", fields: { type: "swim" } });
      await until(() => answerOn(wall) === "swim", () => `answer: ${answerOn(wall)}`);
    });

    await wallStep("Bar: What is beyond? answers for a saved path", async wall => {
      await savePlan(ft, [{ waypoints: [east(5)] }]);
      await select(ft);
      await press(t, "beyond");
      await dialog(t, { title: "What is beyond the wall?", fields: { type: "difficult" } });
      await until(() => answerOn(wall) === "difficult", () => `answer: ${answerOn(wall)}`);
    });

    await wallStep("A player's wall request card: Answer", async wall => {
      const before = ids();
      await onWallAsk({ tokenUuid: ft.uuid, wallId: wall.id, side: west(wall), from: game.user.id });
      const card = await newCard(before, "wallask");
      t.track(card); // M13 ok: card is what the wait returned; no sandbox speaker
      await cardButton(t, card, "fp-wall-answer");
      await dialog(t, { title: "What is beyond the wall?", fields: { type: "normal" } });
      await until(() => card.content.includes("GM:"), () => card.content);
      t.equal(answerOn(wall), "normal", "stored on the wall");
    });

    await wallStep("Override, Wall answers: Forget", async wall => {
      await setAnswer(scene, wall.id, west(wall), { type: "real" });
      t.equal(answeredChains(scene).length, 1, "one answer listed");
      await select(ft);
      await press(t, "override");
      await dialog(t, { title: "Override", button: "walls" });
      await dialog(t, { title: "Wall answers", button: "forget", fields: { entry: "0" } });
      await until(() => answeredChains(scene).length === 0, () => `${answeredChains(scene).length} left`);
    });
  }
}
