/**
 * Live steps for Show from the combat tracker and same-name numbers (B94, 05 26.4 L1 to L6).
 */
import { MODULE_ID } from "./movement-log.mjs";

const BAR = "#flight-plan-panel";

export async function showSteps(t, h) {
  const { SQ, combat, goblin, gt, view, selectToken } = h;
  const row = tokenId => {
    const id = Array.from(combat.combatants).find(c => c.tokenId === tokenId)?.id;
    return ui.combat?.element?.querySelector?.(`[data-combatant-id="${id}"]`) ?? null;
  };
  const drawn = async () => {
    view();
    await ui.combat?.render?.(true);
    await t.until(() => row(gt.id), "the goblin's row on the tracker");
  };
  const press = (node, what) => {
    t.ok(node, what);
    node?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  };
  /** Runs fn with the tracker setting set, the sheet closed and every ping this GM sends counted. */
  const watched = async (mode, fn) => {
    const was = game.settings.get(MODULE_ID, "trackerShow");
    const pings = [];
    const send = game.user.broadcastActivity;
    game.user.broadcastActivity = function (activity, ...rest) {
      if (activity?.ping) pings.push(activity.ping);
      return send.call(this, activity, ...rest);
    };
    try {
      await game.settings.set(MODULE_ID, "trackerShow", mode);
      await gt.actor.sheet.close();
      await drawn();
      await fn(pings);
    } finally {
      delete game.user.broadcastActivity;
      await gt.actor.sheet.close();
      await game.settings.set(MODULE_ID, "trackerShow", was);
      await ui.combat?.render?.(true);
    }
  };
  const centre = () => gt.object.center;
  const off = () => Math.hypot(canvas.stage.pivot.x - centre().x, canvas.stage.pivot.y - centre().y);
  /** Looks away from the goblin, so arriving there is something that happened. */
  const lookAway = async () => {
    await canvas.animatePan({ x: centre().x - 5 * SQ, y: centre().y - 4 * SQ, duration: 0 });
    t.ok(off() > SQ, `looking away from the goblin first, ${Math.round(off())} px`);
  };
  const shown = async () => {
    await t.until(() => gt.actor.sheet.rendered, "the goblin's sheet is open");
    await t.until(() => off() <= SQ, () => `the map is on the goblin, ${Math.round(off())} px off`);
  };

  await t.step("Show: the tracker has one Show button on each row and leaves the name to Foundry", async () => {
    // asserts: scripts/show.mjs addShowControls (icon)
    await watched("icon", async pings => {
      await t.until(() => ui.combat.element.querySelectorAll("button.fp-show").length === combat.combatants.size,
        () => `${ui.combat.element.querySelectorAll("button.fp-show").length} buttons for ${combat.combatants.size} rows`);
      press(row(gt.id).querySelector(".token-name"), "the goblin's name");
      await new Promise(done => setTimeout(done, 500));
      t.equal(gt.actor.sheet.rendered, false, "a click on the name opens nothing with the button setting");
      t.equal(pings.length, 0, "and pings nothing");
    });
  });

  await t.step("Show: the button opens the sheet, moves the map and pings the goblin", async () => {
    // asserts: scripts/show.mjs showToken (visible token)
    await watched("icon", async pings => {
      await lookAway();
      press(row(gt.id).querySelector("button.fp-show"), "the goblin's Show button");
      await shown();
      await t.until(() => pings.length === 1, () => `one ping, got ${pings.length}`);
    });
  });

  await t.step("Show: a hidden goblin is pinged on the GM's screen only, from the tracker and from the bar name", async () => {
    // asserts: scripts/show.mjs showToken (hidden token, local ping), scripts/panel-wire.mjs panel.who
    try {
      await gt.update({ hidden: true });
      await watched("icon", async pings => {
        await lookAway();
        press(row(gt.id).querySelector("button.fp-show"), "the hidden goblin's Show button");
        await shown();
        t.equal(pings.length, 0, `no ping sent to players: ${JSON.stringify(pings)}`);
        if (globalThis.flightPlanDryRun) return;
        await gt.actor.sheet.close();
        await selectToken(gt);
        const name = () => document.querySelector(`${BAR} [data-fp="who"][data-token="${gt.id}"]`);
        await t.until(() => name(), "the bar is about the goblin");
        await lookAway();
        press(name(), "the goblin's name on the bar");
        await shown();
        t.equal(pings.length, 0, `the bar name sends no ping for a hidden token: ${JSON.stringify(pings)}`);
      });
    } finally {
      await gt.update({ hidden: false });
    }
  });

  await t.step("Show: with 'a click on the name' there is no button and the name shows the goblin", async () => {
    // asserts: scripts/show.mjs addShowControls (name)
    await watched("name", async pings => {
      await t.until(() => !ui.combat.element.querySelector("button.fp-show"), "no Show button");
      await lookAway();
      press(row(gt.id).querySelector(".token-name"), "the goblin's name");
      await shown();
      await t.until(() => pings.length === 1, () => `one ping, got ${pings.length}`);
    });
  });

  await t.step("Show: two goblins of one name get numbers on the map and the tracker", async () => {
    // asserts: scripts/show.mjs onCombatantCreated
    const was = game.settings.get(MODULE_ID, "numberSameNames");
    const kept = globalThis.flightPlanKeepNames;
    const tokens = [], entries = [];
    const add = async (...cells) => {
      const made = [];
      for (const [x, y] of cells) made.push(await t.token(goblin, { name: "Test Twin", x: x * SQ, y: y * SQ }));
      tokens.push(...made);
      entries.push(...await combat.createEmbeddedDocuments("Combatant", made.map(d => ({ tokenId: d.id, sceneId: d.parent.id, actorId: d.actor.id, initiative: 1 }))));
      return made;
    };
    const names = docs => JSON.stringify(docs.map(d => d.name).sort());
    const tracked = docs => JSON.stringify(docs.map(d => Array.from(combat.combatants).find(c => c.tokenId === d.id)?.name).sort());
    const want = JSON.stringify(["Test Twin 1", "Test Twin 2"]);
    try {
      delete globalThis.flightPlanKeepNames;
      await game.settings.set(MODULE_ID, "numberSameNames", true);
      const pair = await add([12, 1], [12, 3]);
      await t.until(() => names(pair) === want && tracked(pair) === want, () => `tokens ${names(pair)}, tracker ${tracked(pair)}`);
      await drawn();
      await t.until(() => pair.every(d => row(d.id)?.textContent.includes(d.name)), () => `rows: ${pair.map(d => row(d.id)?.textContent.trim()).join(" | ")}`);
      await game.settings.set(MODULE_ID, "numberSameNames", false);
      const [third] = await add([12, 5]);
      await new Promise(done => setTimeout(done, 1000));
      t.equal(third.name, "Test Twin", "with the setting off a new one keeps its name");
      t.equal(names(pair), want, "and the numbered two are unchanged");
    } finally {
      globalThis.flightPlanKeepNames = kept;
      await game.settings.set(MODULE_ID, "numberSameNames", was);
      for (const c of entries) await combat.combatants.get(c.id)?.delete();
      for (const d of tokens) await d.parent.tokens.get(d.id)?.delete();
      view();
    }
  });
}
