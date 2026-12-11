/*
 * Flight Plan self-test: Walking paths, running out of movement, Roll back, GM overrides, the movement core.
 * Called by selftest.mjs in the run order; shared helpers come in `h` (built once in selftest.mjs).
 */
import { rollback } from "./execute.mjs";
import { reachTester, remainingFor, tokenDistance } from "./tokens.mjs";
import { assistInfo, assistLit } from "./help.mjs";
import { onStandUp } from "./features.mjs";
import { MODULE_ID } from "./movement-log.mjs";
import { answerAllow, getOverride, onAllowRequest, setMovementLeft, setOverride } from "./override.mjs";
import { getPlan, savePlan } from "./plan.mjs";
import { pricePlan } from "./pricing.mjs";

/** The table-rules master switch through its API (0.3.0+), which also sets every module's allow key; older hubs get the setting. */
const setMaster = (hub, value) => (typeof hub.setAllowed === "function" ? hub.setAllowed(value, { notice: "none" }) : game.settings.set("table-rules", "allowHouseRules", value));

/** Walking a path, running out of movement, Roll back. */
export async function pathSteps(t, h) {
  const { SQ, atXY: at, card, east, fighter, ft, run, view } = h;
  await t.step("a path inside the fighter's speed is walked to the end", async () => {
    t.equal(remainingFor(ft, ["walk"]), 30, "30 ft at the start of the turn");
    await run([{ x: 4 * SQ, y: 2 * SQ }]);
    await t.waitFor(() => at(4 * SQ, 2 * SQ), { timeout: 10000, message: "token 2 squares east" });
    t.equal(remainingFor(ft, ["walk"]), 20, "20 ft left");
  });

  await t.step("a path longer than movement left stops where movement runs out", async () => {
    await run([{ x: 12 * SQ, y: 2 * SQ }]);
    await t.waitFor(() => at(8 * SQ, 2 * SQ), { timeout: 15000, message: "token stops 4 more squares east (20 ft)" });
    await t.waitFor(() => remainingFor(ft, ["walk"]) === 0, { timeout: 10000, message: "no movement left" });
    const plan = getPlan(ft);
    t.ok(plan, "the rest is saved as a plan");
    const last = plan.legs[0].waypoints.at(-1);
    t.equal(last.x, 12 * SQ, "saved plan ends at the planned point");
    const msg = await t.waitFor(() => { const m = card("overspeed"); return m?.content.includes('data-action="fp-rollback"') ? m : null; }, { message: `Movement ran out card with Roll back; card: ${card("overspeed")?.content}` });
    t.ok(msg.content.includes('data-action="fp-rollback"'), "card has Roll back"); // M13 ok: the wait above waits for this text
  });

  await t.step("Roll back undoes the move and restores the plan", async () => {
    const f = card("overspeed").flags[MODULE_ID];
    view();
    await rollback(f.tokenUuid, f.movementIds, f.original, f.laterLegs);
    await t.waitFor(() => at(4 * SQ, 2 * SQ), { timeout: 15000, message: "token back 2 squares east" });
    await t.waitFor(() => remainingFor(ft, ["walk"]) === 20, { timeout: 10000, message: "movement given back (20 ft)" });
    t.equal(getPlan(ft)?.legs[0].waypoints.at(-1).x, 12 * SQ, "original plan restored");
    await savePlan(ft, []);
  });
}

/** GM Free move, Set movement left and Ask GM to allow. */
export async function overrideSteps(t, h) {
  const { SQ, atXY: at, card, fresh, ft, gt, noPause, place } = h;
  await t.step("GM Free move: 60 ft at Speed 30, no movement used and no pause", async () => {
    await fresh();
    await setOverride(ft, { free: true });
    await noPause([{ x: 13 * SQ, y: 5 * SQ }], 13, 5);
    await t.waitFor(() => remainingFor(ft, ["walk"]) === 30, { message: "still 30 ft left" });
    t.equal(getOverride(ft), null, "the override is spent after one move");
  });

  await t.step("Set movement left, Ask GM to allow, then Allow runs a red path", async () => {
    await fresh();
    await place(gt, 10, 8);
    await setMovementLeft(ft, 5);
    t.equal(remainingFor(ft, ["walk"]), 5, "movement left set to 5 ft");
    const card1 = await onAllowRequest({ tokenUuid: ft.uuid, from: game.user.id });
    t.ok(card1.content.includes("fp-allow-yes"), "request card has Allow");
    await answerAllow(card1, true);
    t.ok(getOverride(ft)?.allow, "Allow this plan is set");
    t.ok(card1.content.includes("GM: allowed"), "card says GM: allowed");
    await noPause([{ x: 4 * SQ, y: 5 * SQ }], 4, 5);
    t.equal(remainingFor(ft, ["walk"]), 0, "movement still counts");
  });
}

/** Movement core: climbing, speed switching, terrain, Prone, falls, spaces (0.10.0). */
export async function coreSteps(t, h) {
  const { SQ, arrives, atXY: at, card, clear, drop, east, fighter, ft, gt, noPause, place, run, setSpeeds: speeds, upright } = h;
  await t.step("climbing 10 ft without a Climb Speed costs 20, and height counts as distance", async () => {
    await clear();
    t.equal(pricePlan(ft, [east(3, 5, { action: "climb" })]).cost, 20, "climb");
    await speeds(fighter, { fly: 30 });
    try { t.equal(pricePlan(ft, [east(1, 5, { action: "fly", elevation: 20 })]).cost, 20, "straight up 20 ft"); }
    finally { await speeds(fighter, { fly: 0 }); }
  });

  await t.step("speed switching: after walking 10 ft, a Fly Speed of 30 has 20 ft left", async () => {
    await clear();
    await speeds(fighter, { fly: 30 });
    try {
      await noPause([east(3)], 3, 5);
      const p = pricePlan(ft, [east(9, 5, { action: "fly" })]);
      t.equal(p.costs[p.end], 20, "flies 20 ft");
    } finally { await speeds(fighter, { fly: 0 }); }
  });

  await t.step("5 ft of Difficult Terrain costs 10", async () => {
    await clear();
    const [region] = await ft.parent.createEmbeddedDocuments("Region", [{
      name: "FP test mud", shapes: [{ type: "rectangle", x: 2 * SQ, y: 5 * SQ, width: SQ, height: SQ }],
      behaviors: [{ type: "dnd5e.difficultTerrain", system: {} }]
    }]);
    try { await t.waitFor(() => pricePlan(ft, [east(2)]).cost === 10, { message: `cost 10, got ${pricePlan(ft, [east(2)]).cost}` }); }
    finally { await region.delete(); }
  });

  await t.step("Stand up costs 15 of 30; Drop prone and a 10 ft crawl costs 20 and ends Prone", async () => {
    await clear();
    try {
      await fighter.toggleStatusEffect("prone", { active: true });
      await onStandUp({ tokenUuid: ft.uuid, from: game.user.id });
      await t.waitFor(() => !fighter.statuses.has("prone") && remainingFor(ft, ["walk"]) === 15, { message: "stood up, 15 ft left" });
      await clear();
      const points = [east(3, 5, { fpBefore: "drop" })];
      t.equal(pricePlan(ft, points).cost, 20, "crawl cost");
      await run(points);
      await arrives(3, 5);
      await t.waitFor(() => fighter.statuses.has("prone"), { message: "Prone" });
    } finally { await upright(); }
  });

  await t.step("a move 20 ft up with no Fly Speed warns, sets Falling and posts the fall card", async () => {
    await clear();
    if (game.settings.get("dnd5e", "disableFalling")) return;
    const points = [east(2, 5, { elevation: 20 })];
    t.equal(pricePlan(ft, points).falls, 20, "Falls 20 ft");
    try {
      await run(points);
      await t.waitFor(() => fighter.statuses.has("falling"), { timeout: 10000, message: "Falling" });
      await t.waitFor(() => card("fall"), { timeout: 10000, message: "fall card" });
    } finally {
      // dnd5e removes Falling itself once the token is down; removing it at the same time fails.
      await ft.update({ elevation: 0 }, { animate: false });
      await fighter._falling;
      await t.waitFor(() => !fighter.statuses.has("falling"), { timeout: 5000, message: "Falling removed on landing" });
    }
  });

  await t.step("a move can't end in another creature's space", async () => {
    await clear();
    await place(gt, 3, 5);
    await run([east(3)]);
    t.ok(ft._source.x === SQ, "refused");
    await savePlan(ft, []);
  });
}

/** Movement ran out card: Allow anyway. */
export async function ranOutCardStep(t, h) {
  const { SQ, cardButton, east, ft, ids, newCard, run, cleanStep: step, until, whereLeft: where } = h;
  await step("Movement ran out card: Allow anyway runs the rest", async () => {
    const before = ids();
    await run([east(9)]);
    const card = await newCard(before, "overspeed");
    await cardButton(t, card, "fp-allow");
    await until(() => ft._source.x === 9 * SQ, () => where(ft));
    await until(() => card.content.includes("GM: allowed"), () => `card says allowed; card: ${card.content}`);
  });
}

/** Run `body` under a grid diagonal rule, then put the world's own rule back. The scene is rebuilt: Foundry reads the rule when it builds a grid. */
export async function withDiagonals(t, h, rule, body) {
  const was = game.settings.get("core", "gridDiagonals");
  const apply = async value => {
    await game.settings.set("core", "gridDiagonals", value);
    h.scene.reset();
    await t.waitFor(() => canvas.scene?.id === h.scene.id && canvas.grid.diagonals === value, { timeout: 10000, message: `grid diagonal rule ${value}; the grid has ${canvas.grid?.diagonals}` });
  };
  try {
    await apply(rule);
    await body();
  } finally {
    await apply(was);
    t.equal(game.settings.get("core", "gridDiagonals"), was, "diagonal rule put back");
  }
}

/** B61: path cost, reach, distance and a lit spot on a diagonal, under 5 ft diagonals and under 5/10/5. */
export async function diagonalSteps(t, h) {
  const { SQ, clear, east, ft, gt, place, run, sits } = h;
  const rules = [
    { name: "every diagonal 5 ft", rule: CONST.GRID_DIAGONALS.EQUIDISTANT, three: 15, dmg: 25, two: 10, reaches: true },
    { name: "diagonals 5, 10, 5 ft", rule: CONST.GRID_DIAGONALS.ALTERNATING_1, three: 20, dmg: 30, two: 15, reaches: false }
  ];
  for (const r of rules) {
    // asserts: scripts/help-core.mjs:30 (spot cost), scripts/help.mjs:41 (passes the grid's measure), scripts/tokens.mjs:206 (reach)
    await h.freshStep(`B61 ${r.name}: path cost, reach, distance and the lit Help spot on a diagonal`, async make => {
      await withDiagonals(t, h, r.rule, async () => {
        const left = want => t.waitFor(() => remainingFor(ft, ["walk"]) === want, { timeout: 10000, message: `${want} ft left; ${remainingFor(ft, ["walk"])} ft is left` });
        await clear();
        await run([east(4, 2)]);
        await sits(ft, 4, 2);
        await left(30 - r.three);
        // DMG 2024 p47: the count of diagonals runs on across the whole path.
        await clear();
        await run([east(2, 4), east(5, 4), east(6, 3)]);
        await sits(ft, 6, 3);
        await left(30 - r.dmg);

        await clear();
        await place(gt, 2, 4);
        t.equal(reachTester(ft, () => 5)(ft._source, gt), true, "1 diagonal is inside 5 ft reach");
        await place(gt, 3, 3);
        t.equal(tokenDistance(ft, gt), r.two, "distance over 2 diagonals");
        t.equal(reachTester(ft, () => 10)(ft._source, gt), r.reaches, "2 diagonals inside 10 ft reach");

        await place(gt, 12, 8);
        const ally = await make({ name: "B61 Ally", at: [4, 2], prototypeToken: { disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY } });
        const info = spot => assistInfo(ft, "help", "check", { ally: ally.id, card: null }, { spot, enemy: null }, null);
        const first = info(0);
        const seen = JSON.stringify(first?.spots);
        t.equal(JSON.stringify(first.spots[0]?.stand), JSON.stringify({ x: 3, y: 3 }), `first spot beside the ally: ${seen}`);
        t.equal(first.spots[0].line2, `move ${r.two} ft`, `spot text: ${seen}`);
        t.equal(JSON.stringify(assistLit(first)?.map(c => [c.x, c.y])), JSON.stringify([[3 * SQ, 3 * SQ]]), "the lit square is 2 diagonals away");
      });
    });
  }
}

/** B62: the Table Rules diagonal row writes Foundry's rule, the open map follows it, and Flight Plan prices a path with it. */
export async function diagonalRowStep(t, h) {
  const { clear, east, ft, run, sits } = h;
  // asserts: scripts/diagonals.mjs:38 (row written), :46 (switch), :52 (scenes rebuilt), :56 (row follows), scripts/features.mjs:208 (Table Rules row)
  await h.freshStep("B62 diagonal row: set in Table Rules it writes Foundry's rule and the path cost, switch off goes back to 5 ft, a Foundry change moves the row, put back", async () => {
    if (!game.modules.get("table-rules")?.active) t.notRun("Table Rules is not active in this world");
    const hub = game.modules.get("table-rules").api;
    const { EQUIDISTANT: FIVE, ALTERNATING_1: ALT, ALTERNATING_2: OTHER } = CONST.GRID_DIAGONALS;
    const core = () => game.settings.get("core", "gridDiagonals");
    const row = () => game.settings.get(MODULE_ID, "diagonals");
    const was = { core: core(), row: row(), master: game.settings.get("table-rules", "allowHouseRules"), allow: hub.rules().map(m => [m.moduleId, m.allowKey, m.allowed]) };
    const win = () => foundry.applications.instances.get("table-rules")?.element;
    const box = () => win()?.querySelector(`[name="rule:${MODULE_ID}:diagonals"]`);
    const wait = (pred, what) => t.waitFor(pred, { timeout: 10000, message: `${what}; Foundry ${core()}, map ${canvas.grid?.diagonals}, row ${row()}` });
    // Nothing here rebuilds the scene itself: the map must follow on its own.
    const follows = (rule, what) => wait(() => core() === rule && canvas.grid.diagonals === rule, `${what}: rule ${rule}`);
    const open = async () => {
      await foundry.applications.instances.get("table-rules")?.close();
      hub.open();
      await wait(box, `Table Rules lists Diagonal movement: ${win()?.textContent}`);
    };
    const save = async (master, value) => {
      await open();
      const tick = win().querySelector('[name="master"]');
      t.ok(tick.offsetParent && win().querySelector('button[type="submit"]').offsetParent, "the master switch and Save are visible");
      if (tick.checked !== master) tick.click();
      if (value) {
        await wait(() => !box().disabled, "rule row enabled");
        box().value = value;
      }
      win().querySelector('button[type="submit"]').click();
      await wait(() => !win(), "Table Rules saved and closed");
    };
    // Three diagonals: 15 ft at 5 each, 20 ft at 5, 10, 5.
    const costs = async feet => {
      await clear();
      await run([east(4, 2)]);
      await sits(ft, 4, 2);
      await wait(() => remainingFor(ft, ["walk"]) === 30 - feet, `${30 - feet} ft left, ${remainingFor(ft, ["walk"])} are`);
    };
    try {
      await game.settings.set(MODULE_ID, "diagonals", "foundry");
      await setMaster(hub, false);
      await game.settings.set(MODULE_ID, "homebrew", false);
      await game.settings.set("core", "gridDiagonals", FIVE);
      await follows(FIVE, "start");
      await open();
      t.equal(box().value, "foundry", "shown As set in Foundry");

      await save(true, "dmg");
      await follows(ALT, "Alternate 5 and 10 saved in Table Rules");
      await costs(20);

      await save(false);
      await follows(FIVE, "house rules switched off");
      t.equal(row(), "dmg", "the row keeps its value");
      await costs(15);

      await save(true);
      await follows(ALT, "house rules switched on again");

      await game.settings.set("core", "gridDiagonals", OTHER);
      await wait(() => row() === "foundry", "10, 5, 10 chosen in Foundry: row As set in Foundry");
      await follows(OTHER, "Foundry's own choice stays");

      await game.settings.set(MODULE_ID, "diagonals", "dmg");
      await follows(ALT, "row set again");
      await game.settings.set("core", "gridDiagonals", FIVE);
      await wait(() => row() === "phb", "5 ft chosen in Foundry: row 5 ft each");
      await follows(FIVE, "5 ft stays");
    } finally {
      await foundry.applications.instances.get("table-rules")?.close();
      await game.settings.set(MODULE_ID, "diagonals", "foundry");
      await setMaster(hub, was.master);
      for (const [id, key, value] of was.allow) await game.settings.set(id, key, value);
      await game.settings.set("core", "gridDiagonals", was.core);
      await game.settings.set(MODULE_ID, "diagonals", was.row);
    }
    t.equal(core(), was.core, "diagonal rule put back");
    t.equal(row(), was.row, "row put back");
  });
}
