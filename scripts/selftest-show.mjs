/**
 * Live steps for Show from the combat tracker and same-name numbers (B94, 05 26.4 L1 to L6).
 */
import { MODULE_ID } from "./movement-log.mjs";

/**
 * A page that is not painting (a covered or hidden Browser pane) gets no animation frames, so pans, pings and
 * sight checks never finish, even while it still reports "visible" (M76). While the live suite runs, a worker
 * clock (not slowed in the background) drives the canvas whenever the page has stopped doing it.
 */
function workerClock(fn) {
  const url = URL.createObjectURL(new Blob(["setInterval(() => postMessage(0), 50);"], { type: "text/javascript" }));
  const worker = new Worker(url);
  worker.onmessage = () => fn();
  return () => { worker.terminate(); URL.revokeObjectURL(url); };
}

/** Returns the function that stops it. */
export function keepFrames({ ticker = globalThis.canvas?.app?.ticker, now = () => performance.now(), frame = globalThis.requestAnimationFrame?.bind(globalThis), clock = workerClock } = {}) {
  if (!frame) return () => {}; // no page (Node tests): nothing to drive
  let last = now(), live = true;
  const drawn = () => { last = now(); if (live) frame(drawn); };
  frame(drawn);
  const end = clock(() => { if (live && now() - last > 250) ticker?.update(now()); });
  return () => { live = false; end(); };
}

export async function showSteps(t, h) {
  const { SQ, BAR, combat, goblin, gt, view, selectToken } = h;
  const row = tokenId => {
    const id = Array.from(combat.combatants).find(c => c.tokenId === tokenId)?.id;
    return ui.combat?.element?.querySelector?.(`[data-combatant-id="${id}"]`) ?? null;
  };
  const drawn = async () => {
    view();
    ui.sidebar?.expand?.();
    ui.combat?.activate?.();
    await ui.combat?.render?.(true);
    await t.until(() => row(gt.id), "the goblin's row on the tracker");
  };
  const press = (node, what) => {
    t.ok(node?.offsetParent, `${what} is on screen`);
    node?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  };
  // Someone clicking, scrolling or typing in the tab during a run moves the map (M76): a failure says so.
  let touched = 0;
  const TOUCHES = ["pointerdown", "wheel", "keydown"];
  const touch = e => { if (e.isTrusted) touched++; };
  /** Runs fn with the tracker setting set, the sheet closed and every ping this GM sends counted. */
  const watched = async (mode, fn) => {
    const was = game.settings.get(MODULE_ID, "trackerShow");
    const pings = [], local = [];
    const tab = ui.sidebar?.tabGroups?.primary, open = ui.sidebar?.expanded;
    const draw = canvas.controls.drawPing;
    canvas.controls.drawPing = function (...args) { local.push(args[0]); return draw.apply(this, args); };
    const send = game.user.broadcastActivity;
    game.user.broadcastActivity = function (activity, ...rest) {
      if (activity?.ping) pings.push(activity.ping);
      return send.call(this, activity, ...rest);
    };
    touched = 0;
    for (const type of TOUCHES) window.addEventListener(type, touch, true);
    try {
      await game.settings.set(MODULE_ID, "trackerShow", mode);
      await gt.actor.sheet.close();
      await drawn();
      await fn(pings, local);
    } finally {
      for (const type of TOUCHES) window.removeEventListener(type, touch, true);
      delete game.user.broadcastActivity;
      delete canvas.controls.drawPing;
      if (tab) ui.sidebar.changeTab(tab, "primary");
      if (open === false) ui.sidebar.collapse();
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
    await t.until(() => off() <= SQ, () => `the map is on the goblin, ${Math.round(off())} px off (clicks or keys in the tab: ${touched}, page ${document.visibilityState})`);
  };

  await t.step("Show: the Foundry page is on screen (a hidden page does not move the map)", async () => {
    // Title kept from the step this replaced (M60): it now pans the map, drawn by the page or by the run's clock.
    // asserts: scripts/selftest-show.mjs:24 (M76: the pan steps below need the canvas drawn)
    await lookAway();
    canvas.animatePan({ ...centre(), duration: 250 });
    await t.until(() => off() <= SQ, () => `the pan ends, ${Math.round(off())} px off, page ${document.visibilityState}`);
  });

  await t.step("Show: the tracker has one Show button on each row and leaves the name to Foundry", async () => {
    // asserts: scripts/show.mjs:60 addShowControls (icon), scripts/show.mjs:43 the name is left alone
    await watched("icon", async pings => {
      await t.until(() => ui.combat.element.querySelectorAll("button.fp-show").length === combat.combatants.size,
        () => `${ui.combat.element.querySelectorAll("button.fp-show").length} buttons for ${combat.combatants.size} rows`);
      press(row(gt.id).querySelector(".token-name"), "the goblin's name");
      await t.never(() => gt.actor.sheet.rendered || pings.length > 0,
        () => `a click on the name opens nothing with the button setting (sheet open ${gt.actor.sheet.rendered}) and pings nothing (${pings.length} pings)`, { ms: 500 });
    });
  });

  /** A hidden token: the ping is drawn here (it did happen) and none is sent to the players. */
  const localOnly = async (pings, local) => {
    await t.until(() => local.length === 1, () => `one ping drawn on this screen, got ${local.length}`);
    t.equal(pings.length, 0, `no ping sent to players: ${JSON.stringify(pings)}`);
  };
  await t.step("Show: the button opens the sheet, moves the map and pings the goblin", async () => {
    // asserts: scripts/show.mjs:17 sheet, scripts/show.mjs:21 map, scripts/show.mjs:24 ping
    await watched("icon", async (pings, local) => {
      await lookAway();
      press(row(gt.id).querySelector("button.fp-show"), "the goblin's Show button");
      await shown();
      await localOnly(pings, local); // 0.71.0: the GM's Show pings on the GM's screen only
    });
  });

  /** The goblin hidden for one step, shown again after it. */
  const unseen = async fn => {
    try {
      await gt.update({ hidden: true });
      await fn();
    } finally {
      await gt.update({ hidden: false });
    }
  };


  await t.step("Show: a hidden goblin is pinged on the GM's screen only, from the tracker", async () => {
    // asserts: scripts/show.mjs:23 the local ping of a hidden token
    await unseen(() => watched("icon", async (pings, local) => {
      await lookAway();
      press(row(gt.id).querySelector("button.fp-show"), "the hidden goblin's Show button");
      await shown();
      await localOnly(pings, local);
    }));
  });

  await t.step("Show: a hidden goblin is pinged on the GM's screen only, from the bar name", async () => {
    // asserts: scripts/panel-wire.mjs:126 the bar name calls showCreature, scripts/show.mjs:23 local ping
    if (globalThis.flightPlanDryRun) t.notRun("dry run: the installed bar is on screen");
    await unseen(() => watched("icon", async (pings, local) => {
      await selectToken(gt);
      const name = () => document.querySelector(`${BAR} [data-fp="who"][data-token="${gt.id}"]`);
      await t.until(() => name(), "the bar is about the goblin");
      await lookAway();
      press(name(), "the goblin's name on the bar");
      await shown();
      await localOnly(pings, local);
    }));
  });

  await t.step("Show: with 'a click on the name' there is no button and the name shows the goblin", async () => {
    // asserts: scripts/show.mjs:42 the name click, scripts/show.mjs:50 control
    await watched("name", async (pings, local) => {
      await t.until(() => !ui.combat.element.querySelector("button.fp-show"), "no Show button");
      await lookAway();
      canvas.tokens.activate();
      canvas.tokens.releaseAll();
      press(row(gt.id).querySelector(".token-name"), "the goblin's name");
      await shown();
      t.equal(gt.object.controlled, true, "and the goblin is controlled");
      await localOnly(pings, local); // 0.71.0: the GM's Show pings on the GM's screen only
    });
  });

  await t.step("Show: two goblins of one name get numbers on the map and the tracker", async () => {
    // asserts: scripts/show.mjs:81 token name, scripts/show.mjs:84 combatant name
    const was = game.settings.get(MODULE_ID, "numberSameNames");
    const kept = globalThis.flightPlanKeepNames;
    const tokens = [], entries = [];
    const add = async (...cells) => {
      const made = [];
      // t.token takes no name: rename before the combatant exists, so only these twins are ever numbered.
      for (const [x, y] of cells) {
        const doc = await t.token(goblin, { x: x * SQ, y: y * SQ });
        await doc.update({ name: "Test Twin" });
        made.push(doc);
      }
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
      await t.never(() => third.name !== "Test Twin" || names(pair) !== want,
        () => `with the setting off a new one keeps its name (${third.name}) and the numbered two are unchanged (${names(pair)})`, { ms: 1000 });
    } finally {
      globalThis.flightPlanKeepNames = kept;
      await game.settings.set(MODULE_ID, "numberSameNames", was);
      for (const c of entries) await combat.combatants.get(c.id)?.delete();
      for (const d of tokens) await d.parent.tokens.get(d.id)?.delete();
      view();
    }
  });
}
