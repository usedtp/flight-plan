/*
 * Flight Plan self-test: the screen shows what the familiar sees (05d section 24, B122).
 * Run by viewSteps (selftest-goals-views.mjs), which hands over its dark scene and Targets card helpers.
 */
import { MODULE_ID } from "./movement-log.mjs";
import { stopPlanning } from "./planner.mjs";

export async function familiarViewSteps(t, h, g, { darkWith, openTargets, row }) {
  const { clickMap, fighter, ft, gt, press } = g;

  /* ---- 05d section 24 (B122): the screen shows what the familiar sees ---- */

  /** darkWith, with token vision on for the wizard and the owl. `errors` holds what the familiar view logged as an error. */
  const viewWith = async fn => {
    const was = { enabled: ft.sight.enabled, range: ft.sight.range };
    const errors = [];
    const real = console.error;
    console.error = (...args) => { if (String(args[0]).includes("familiar view")) errors.push(args.map(String).join(" ")); real.apply(console, args); };
    try {
      await darkWith(async ctx => {
        await ft.update({ "sight.enabled": true, "sight.range": 0 });
        await ctx.owl.update({ "sight.enabled": true, "sight.range": 120 });
        await h.selectToken(ft);
        await fn({ ...ctx, errors });
      });
    } finally {
      console.error = real;
      await ft.update({ "sight.enabled": was.enabled, "sight.range": was.range });
    }
  };
  const sees = token => !!token.object?.vision?.active;
  const gobShown = () => !!gt.object?.isVisible;

  /** Mind Spike on the goblin and Apply: the look flag is on the wizard and the Targets step is closed. */
  const look = async owl => {
    await openTargets("Mind Spike");
    await h.waitIs(t, "the goblin row is listed", () => !!row()?.offsetParent, true);
    await press(t, "sight", `[data-fp="sight"][data-token="${gt.id}"]`);
    await clickMap(2, 5);
    await press(t, "apply");
    await h.waitIs(t, "the look flag names the owl", () => fighter.getFlag(MODULE_ID, "seeingThrough")?.familiar, owl.id);
    await h.waitIs(t, "the Targets step is closed", () => !!row(), false);
  };

  await h.layoutStep("Familiar view: Targets step: the owl's sight is on the screen and the goblin shows", async () => {
    // asserts: scripts/familiar-view.mjs:72 (refreshView), scripts/familiar-sight-core.mjs:104 (viewWanted)
    await viewWith(async ({ owl, setRule }) => {
      await setRule("both");
      await h.waitIs(t, "before: the owl's vision is off", () => sees(owl), false);
      await h.waitIs(t, "before: the goblin is not on the screen", gobShown, false);
      await openTargets("Mind Spike");
      await h.waitIs(t, "Targets step: the owl's vision", () => sees(owl), true);
      await h.waitIs(t, "Targets step: the goblin shows", gobShown, true);
      t.equal(sees(ft), true, "the wizard's own vision stays on");
    });
  }, { proposals: false });

  await h.layoutStep("Familiar view: the look lasts after Apply and ends at the wizard's next turn", async () => {
    // asserts: scripts/familiar-view.mjs:72 (refreshView), scripts/familiar-sight.mjs:147 (clearLook)
    await viewWith(async ({ owl, setRule }) => {
      await setRule("both");
      await look(owl);
      await h.waitIs(t, "the bar's step closed: the owl's vision stays", () => sees(owl), true);
      await h.waitIs(t, "the goblin still shows", gobShown, true);
      await h.turnOf(gt);
      await h.selectToken(ft);
      t.equal(fighter.getFlag(MODULE_ID, "seeingThrough")?.familiar, owl.id, "goblin's turn: the look flag is still set");
      await h.waitIs(t, "goblin's turn: the owl's vision stays", () => sees(owl), true);
      await h.waitIs(t, "goblin's turn: the goblin still shows", gobShown, true);
      await h.turnOf(ft);
      await h.selectToken(ft);
      await h.waitIs(t, "next turn: the flag is cleared", () => !!fighter.getFlag(MODULE_ID, "seeingThrough"), false);
      await h.waitIs(t, "next turn: the owl's vision is off", () => sees(owl), false);
      await h.waitIs(t, "next turn: the goblin is gone", gobShown, false);
      t.equal(sees(ft), true, "the wizard's own vision is on");
    });
  }, { proposals: false });

  await h.layoutStep("Familiar view: release: with the wizard released the owl's vision goes off", async () => {
    // asserts: scripts/familiar-view.mjs:72 (refreshView on controlToken)
    await viewWith(async ({ owl, setRule }) => {
      await setRule("both");
      await look(owl);
      await h.waitIs(t, "looking: the owl's vision", () => sees(owl), true);
      ft.object.release();
      await h.waitIs(t, "released: the owl's vision is off", () => sees(owl), false);
      await h.selectToken(ft);
      await h.waitIs(t, "selected again: the look is still there", () => sees(owl), true);
    });
  }, { proposals: false });

  await h.layoutStep("Familiar view: its eyes only: the wizard's own sight is dark during the look", async () => {
    // asserts: scripts/familiar-view.mjs:25 (own off)
    const hub = game.modules.get("table-rules")?.active ? game.modules.get("table-rules").api : null;
    if (typeof hub?.applyChanges !== "function") t.notRun("Table Rules 0.2.0 is not active in this world");
    const set = value => hub.applyChanges([{ moduleId: MODULE_ID, key: "familiarSight", value }], { notice: "gm" });
    await viewWith(async ({ owl, setRule }) => {
      await setRule("both");
      await look(owl);
      await set("itsEyes");
      await h.waitIs(t, "its eyes only: the wizard's vision is off", () => sees(ft), false);
      await h.waitIs(t, "the owl's vision is on", () => sees(owl), true);
      await set("both");
      await h.waitIs(t, "put back: the wizard's vision is on again", () => sees(ft), true);
      t.equal(sees(owl), true, "both: the owl's too");
    });
  }, { proposals: false });

  await h.layoutStep("Familiar view: owl vision off: nothing extra on the screen and no error", async () => {
    // asserts: scripts/familiar-view.mjs:50 (famHasSight)
    await viewWith(async ({ owl, setRule, errors }) => {
      await setRule("both");
      await openTargets("Mind Spike");
      await h.waitIs(t, "control: the owl's vision is on first", () => sees(owl), true);
      await stopPlanning(false);
      await owl.update({ "sight.enabled": false });
      await h.selectToken(ft);
      await openTargets("Mind Spike");
      await h.waitIs(t, "owl vision off: no vision source", () => sees(owl), false);
      await h.waitIs(t, "the goblin is not on the screen", gobShown, false);
      t.equal(sees(ft), true, "the wizard's own vision is on");
      t.equal(errors.length, 0, `no error logged: ${errors.join(" | ")}`);
    });
  }, { proposals: false });
}
